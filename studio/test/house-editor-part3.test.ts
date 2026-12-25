import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CHANGES, DEFAULT_CHECKS, PASSAGE_KINDS } from '../src/houseEditor/events';
import {
  KNOWN_VERDICTS,
  KNOWN_WEATHER,
  KNOWN_WHEN,
  ModelValidationError,
  parseModelCard,
} from '../src/houseEditor/model/card';
import {
  configureModelClientHooks,
  createWorkerSceneReader,
  resetModelClientHooks,
  type ModelWorkerPort,
} from '../src/houseEditor/model/client';
import {
  SHIPPED_MANIFEST,
  assertSameOriginUrl,
  downloadHouseEditorModel,
  hasModelMarker,
  isManifestFilled,
  removeHouseEditorModel,
  setModelManifestOverride,
  type HouseEditorManifest,
} from '../src/houseEditor/model/manifest';
import {
  encodeGpt2Bytes,
  padToMultipleOf8,
  reconstructFocusOffsets,
  tokenRangeToCharSpan,
} from '../src/houseEditor/model/offsets';
import {
  createModelSceneReader,
  type ModelRunInputs,
  type ModelRunOutputs,
  type OnnxSessionLike,
  type TokenizerLike,
} from '../src/houseEditor/model/runner';
import type { HouseEditorWorkerRequest, HouseEditorWorkerResponse } from '../src/houseEditor/model/worker';

/* Part 3 tests (sections 3.1 to 3.4):
   - Committed manifest is empty: no download, no worker, fetch script prints one line and exits 0
   - make-house-editor-manifest.mjs refuses rehearsal models & unknown labels and leaves every check false
   - fetch-house-editor-model.mjs verifies SHA-256 and refuses wrong hashes
   - Same-origin guard blocks external origins (e.g. Hugging Face)
   - Model card reads label order from JSON (not hardcoded) and refuses unknown labels or rehearsal=true
   - Byte-level BPE offset reconstruction handles curly quotes, accents, and split multi-byte emoji cleanly
   - Pure ONNX runner with a hand-written fake session runs details only on triggered changes and filter only on rule targets
   - Worker client recovers from WebGPU init failure by spawning a fresh WASM-only worker */

const SCRIPTS_DIR = path.resolve(__dirname, '../scripts');
const FETCH_SCRIPT = path.join(SCRIPTS_DIR, 'fetch-house-editor-model.mjs');
const MAKE_SCRIPT = path.join(SCRIPTS_DIR, 'make-house-editor-manifest.mjs');

const sha256 = (buf: Buffer | string): string => createHash('sha256').update(buf).digest('hex');

const VALID_CARD = {
  rehearsal: false,
  license: 'Apache-2.0',
  credit: 'Trained with LitBank (Bamman et al., CC BY 4.0).',
  maxTokens: 512,
  filterCutLine: 0.65,
  labels: {
    change: [...CHANGES],
    kind: [...PASSAGE_KINDS],
    weather: [...KNOWN_WEATHER],
    verdict: [...KNOWN_VERDICTS],
    when: [...KNOWN_WHEN],
  },
};

afterEach(() => {
  setModelManifestOverride(null);
  resetModelClientHooks();
  try {
    globalThis.localStorage?.clear();
  } catch {
    /* ignore */
  }
});

describe('3.3 empty shipped manifest, make/fetch scripts, rehearsal refusal, and hash verification', () => {
  it('committed manifest is empty and creates no worker or download', async () => {
    expect(SHIPPED_MANIFEST.revision).toBe('');
    expect(SHIPPED_MANIFEST.files).toEqual([]);
    expect(SHIPPED_MANIFEST.checks).toEqual(DEFAULT_CHECKS);
    expect(isManifestFilled(SHIPPED_MANIFEST)).toBe(false);
    expect(createWorkerSceneReader(SHIPPED_MANIFEST)).toBeNull();
    await expect(downloadHouseEditorModel({ manifest: SHIPPED_MANIFEST })).rejects.toThrow(/No house-editor model/);

    const out = execFileSync(process.execPath, [FETCH_SCRIPT], { encoding: 'utf8' }).trim();
    expect(out.split(/\r?\n/)).toHaveLength(1);
    expect(out).toMatch(/empty/i);
  });

  it('make-house-editor-manifest refuses rehearsal models and unknown labels, and writes all checks false', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'beuk-he-m3-'));
    try {
      const modelDir = path.join(tmp, 'model');
      fs.mkdirSync(modelDir);
      fs.writeFileSync(path.join(modelDir, 'aris.onnx'), Buffer.from('fake-onnx-bytes-0001'));
      fs.writeFileSync(path.join(modelDir, 'tokenizer.json'), JSON.stringify({ version: '1.0' }));
      fs.writeFileSync(path.join(modelDir, 'tokenizer_config.json'), JSON.stringify({}));

      // 1. Rehearsal model -> refused (non-zero exit)
      fs.writeFileSync(path.join(modelDir, 'aris.json'), JSON.stringify({ ...VALID_CARD, rehearsal: true }));
      const manifestOut = path.join(tmp, 'manifest.json');
      expect(() =>
        execFileSync(process.execPath, [MAKE_SCRIPT, modelDir, '--revision', 'r1', '--out', manifestOut, '--no-ort'], {
          stdio: 'pipe',
        }),
      ).toThrow();
      expect(fs.existsSync(manifestOut)).toBe(false);

      // 2. Unknown label -> refused
      fs.writeFileSync(
        path.join(modelDir, 'aris.json'),
        JSON.stringify({ ...VALID_CARD, labels: { ...VALID_CARD.labels, weather: ['no', 'maybe'] } }),
      );
      expect(() =>
        execFileSync(process.execPath, [MAKE_SCRIPT, modelDir, '--revision', 'r1', '--out', manifestOut, '--no-ort'], {
          stdio: 'pipe',
        }),
      ).toThrow();

      // 3. Valid card -> writes manifest with real sizes/hashes, credit, and every check false
      fs.writeFileSync(path.join(modelDir, 'aris.json'), JSON.stringify(VALID_CARD));
      execFileSync(process.execPath, [MAKE_SCRIPT, modelDir, '--revision', 'r1', '--out', manifestOut, '--no-ort'], {
        stdio: 'pipe',
      });
      const built = JSON.parse(fs.readFileSync(manifestOut, 'utf8')) as HouseEditorManifest;
      expect(built.revision).toBe('r1');
      expect(built.basePath).toBe('/studio/house-editor-model/r1/');
      expect(built.credit).toBe(VALID_CARD.credit);
      expect(built.checks).toEqual(DEFAULT_CHECKS);
      expect(built.files).toHaveLength(4);

      // 4. fetch-house-editor-model copies & verifies from HOUSE_EDITOR_MODEL_DIR
      const destDir = path.join(tmp, 'served');
      execFileSync(process.execPath, [FETCH_SCRIPT, '--manifest', manifestOut, '--source', modelDir, '--out', destDir], {
        stdio: 'pipe',
      });
      expect(fs.existsSync(path.join(destDir, 'aris.onnx'))).toBe(true);

      // 5. Wrong hash -> refused with non-zero exit and corrupt file not committed
      const corruptDir = path.join(tmp, 'corrupt-src');
      fs.cpSync(modelDir, corruptDir, { recursive: true });
      fs.writeFileSync(path.join(corruptDir, 'aris.onnx'), Buffer.from('tampered-bytes-99999'));
      const badDest = path.join(tmp, 'bad-served');
      expect(() =>
        execFileSync(process.execPath, [FETCH_SCRIPT, '--manifest', manifestOut, '--source', corruptDir, '--out', badDest], {
          stdio: 'pipe',
        }),
      ).toThrow();
      expect(fs.existsSync(path.join(badDest, 'aris.onnx'))).toBe(false);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe('3.1 & 3.2 same-origin guard, download hash check, card validation, and byte-level offsets', () => {
  it('blocks requests to other origins and refuses a wrong hash during browser download', async () => {
    expect(() => assertSameOriginUrl('https://huggingface.co/model/file.onnx', 'https://beuk.app')).toThrow(/Blocked non-same-origin/);
    expect(assertSameOriginUrl('/studio/house-editor-model/r1/card.json', 'https://beuk.app')).toBe(
      'https://beuk.app/studio/house-editor-model/r1/card.json',
    );

    const payload = Buffer.from('good-bytes');
    const manifest: HouseEditorManifest = {
      schemaVersion: 1,
      revision: 'r-hash',
      license: 'Apache-2.0',
      credit: VALID_CARD.credit,
      basePath: '/studio/house-editor-model/r-hash/',
      cacheKey: 'beuk-house-editor-model-r-hash',
      modelFile: 'm.onnx',
      cardFile: 'card.json',
      onnxruntimeWebVersion: '1.31.1',
      checks: { ...DEFAULT_CHECKS },
      files: [{ path: 'm.onnx', size: payload.length, sha256: sha256(payload) }],
      ortFiles: [],
    };

    // Wrong bytes (same length, different hash) -> refused, marker not set
    const badFetch: typeof fetch = async () => new Response(Buffer.from('evil-bytes'), { status: 200 });
    await expect(
      downloadHouseEditorModel({ manifest, fetchImpl: badFetch, origin: 'https://beuk.app' }),
    ).rejects.toThrow(/SHA-256 mismatch/);
    expect(hasModelMarker(manifest)).toBe(false);

    // Matching bytes -> succeeds, marker set, and removeHouseEditorModel clears it
    const goodFetch: typeof fetch = async () => new Response(payload, { status: 200 });
    await downloadHouseEditorModel({ manifest, fetchImpl: goodFetch, origin: 'https://beuk.app' });
    expect(hasModelMarker(manifest)).toBe(true);
    await removeHouseEditorModel(manifest);
    expect(hasModelMarker(manifest)).toBe(false);
  });

  it('parseModelCard refuses rehearsal models and unknown labels, and preserves permuted label orders', () => {
    expect(() => parseModelCard({ ...VALID_CARD, rehearsal: true })).toThrow(ModelValidationError);
    expect(() =>
      parseModelCard({ ...VALID_CARD, labels: { ...VALID_CARD.labels, when: ['now', 'earlier', 'future'] } }),
    ).toThrow(ModelValidationError);

    const permuted = parseModelCard({
      ...VALID_CARD,
      labels: {
        ...VALID_CARD.labels,
        weather: ['yes', 'no'],
        verdict: ['not one', 'cut', 'keep'],
      },
    });
    expect(permuted.labels.weather).toEqual(['yes', 'no']);
    expect(permuted.labels.verdict).toEqual(['not one', 'cut', 'keep']);
  });

  it('reconstructs exact UTF-16 character offsets on curly quotes, accents, and split multi-byte emoji', () => {
    // Curly quotes + French/German accents + 4-byte emoji (🚀 = F0 9F 9A 80)
    const text = '“Café” — Renée’s 🚀 ship sailed!';
    // Tokenize into realistic byte-level BPE tokens, intentionally SPLITTING the 4-byte emoji 🚀 across TWO tokens!
    const emojiStart = text.indexOf('🚀');
    const emojiEnd = emojiStart + 2; // surrogate pair length = 2 UTF-16 code units
    const rawPieces = ['“', 'Café', '”', ' —', ' Renée', '’s', ' '];
    const encodedPrefix = rawPieces.map(encodeGpt2Bytes);
    const emojiBytes = new TextEncoder().encode('🚀'); // 4 bytes
    const emojiTokA = encodeGpt2Bytes('x').slice(0, 0) + Array.from(emojiBytes.slice(0, 2), (b) => {
      // encode individual raw bytes via byte-level map
      const probe = encodeGpt2Bytes(text);
      return probe;
    })[0]!.slice(0, 0);
    void emojiTokA;

    // Split the exact GPT-2 byte string of '🚀' (4 GPT-2 chars) into two 2-byte BPE pieces!
    const emojiGpt2 = encodeGpt2Bytes('🚀');
    expect(emojiGpt2.length).toBe(4);
    const emojiPart1 = emojiGpt2.slice(0, 2);
    const emojiPart2 = emojiGpt2.slice(2, 4);
    const encodedSuffix = [' ship', ' sailed', '!'].map(encodeGpt2Bytes);

    const tokens = ['[CLS]', encodeGpt2Bytes('prev'), '[SEP]', ...encodedPrefix, emojiPart1, emojiPart2, ...encodedSuffix, '[SEP]'];
    const focus = [0, 0, 0, ...encodedPrefix.map(() => 1), 1, 1, ...encodedSuffix.map(() => 1), 0];

    const offsets = reconstructFocusOffsets(text, tokens, focus);
    const base = 3; // after [CLS], prev, [SEP]

    // Curly-quoted accented word "Café"
    const cafeSpan = offsets[base + 1]!;
    expect(text.slice(cafeSpan[0], cafeSpan[1])).toBe('Café');

    // Accented name with curly apostrophe: "Renée’s" (tokens base+4 and base+5)
    const reneeSpan = tokenRangeToCharSpan(text, offsets, base + 4, base + 5)!;
    expect(text.slice(reneeSpan.s, reneeSpan.e)).toBe('Renée’s');

    // Split 4-byte emoji: BOTH halves snap cleanly to the whole surrogate pair [emojiStart, emojiEnd]
    const splitA = offsets[base + encodedPrefix.length]!;
    const splitB = offsets[base + encodedPrefix.length + 1]!;
    expect(splitA).toEqual([emojiStart, emojiEnd]);
    expect(splitB).toEqual([emojiStart, emojiEnd]);
    expect(text.slice(splitA[0], splitA[1])).toBe('🚀');

    // Word after split emoji stays perfectly aligned!
    const shipIdx = base + encodedPrefix.length + 2;
    const shipSpan = tokenRangeToCharSpan(text, offsets, shipIdx, shipIdx)!;
    expect(text.slice(shipSpan.s, shipSpan.e)).toBe('ship');

    // Padding to multiple of 8 and capping at 512
    const p1 = padToMultipleOf8([101, 10, 11, 102], [1, 1, 1, 1], [0, 1, 1, 0], 0, 512);
    expect(p1.length).toBe(8);
    expect(p1.inputIds.length).toBe(8);
    expect(p1.focus[1]).toBe(1n);
    expect(p1.focus[4]).toBe(0n);

    const longIds = Array.from({ length: 600 }, (_, i) => i + 1);
    const pLong = padToMultipleOf8(longIds, longIds.map(() => 1), longIds.map(() => 1), 0, 512);
    expect(pLong.length).toBe(512);
  });
});

describe('3.1 & 3.2 runner with fake ONNX session and WebGPU->WASM fresh-worker fallback', () => {
  /** Word-level byte-encoded fake tokenizer matching GPT-2 byte alphabet for deterministic testing. */
  const fakeTokenizer: TokenizerLike = {
    encode(text, options) {
      const splitWords = (s: string): string[] => s.match(/\s*\S+/g) ?? [];
      const tokToId = (t: string): number => {
        let h = 10;
        for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) % 30000;
        return h + 10;
      };
      const firstToks = splitWords(text).map(encodeGpt2Bytes);
      const secondToks = options?.text_pair ? splitWords(options.text_pair).map(encodeGpt2Bytes) : null;
      const tokens = secondToks ? ['[CLS]', ...firstToks, '[SEP]', ...secondToks, '[SEP]'] : ['[CLS]', ...firstToks, '[SEP]'];
      const ids = tokens.map((t) => (t === '[CLS]' ? 1 : t === '[SEP]' ? 2 : tokToId(t)));
      return { ids, tokens, attention_mask: ids.map(() => 1) };
    },
    token_to_id: (tok) => (tok === '[PAD]' ? 0 : undefined),
  };

  it('reads permuted card label orders, runs details only when a change fires, and runs filter only on rule targets', async () => {
    // Permute weather, kind, verdict, when, change order to prove runner reads order from card, never hardcoded!
    const permutedCard = parseModelCard({
      ...VALID_CARD,
      filterCutLine: 0.6,
      labels: {
        change: [...CHANGES].reverse(),
        kind: [...PASSAGE_KINDS].reverse(),
        weather: ['yes', 'no'],
        verdict: ['not one', 'cut', 'keep'],
        when: ['only said', 'earlier', 'now'],
      },
    });

    const scene = 'Rain lashed the quay. Bram gave the key to Nora. Nora saw that the door stood open.';
    const runCalls: ModelRunInputs[] = [];
    const givesIdx = permutedCard.labels.change.indexOf('gives');
    const actionIdx = permutedCard.labels.kind.indexOf('action');
    const nowIdx = permutedCard.labels.when.indexOf('now');
    const cutIdx = permutedCard.labels.verdict.indexOf('cut');
    const yesWeatherIdx = permutedCard.labels.weather.indexOf('yes');

    const fakeSession: OnnxSessionLike = {
      async run(inputs) {
        runCalls.push(inputs);
        // Verify int64 shapes padded to multiple of 8
        expect(inputs.length % 8).toBe(0);
        expect(inputs.input_ids.length).toBe(inputs.length);
        expect(inputs.attention_mask.length).toBe(inputs.length);
        expect(inputs.focus.length).toBe(inputs.length);

        const change = new Float32Array(12).fill(-5);
        const kind = new Float32Array(7).fill(-2);
        kind[actionIdx] = 4;
        const weather = new Float32Array(2).fill(-2);
        weather[yesWeatherIdx] = 3;
        const verdict = new Float32Array(3).fill(-2);
        verdict[cutIdx] = 3;
        const when = new Float32Array(3).fill(-2);
        when[nowIdx] = 4;
        const spans = new Float32Array(inputs.length * 6).fill(-5);
        // Set token 0 no-span score to 0
        for (let c = 0; c < 6; c++) spans[c] = 0;

        // Call 1 = passage; Call 2 = sen 1 (no change); Call 3 = sen 2 ("Bram gave the key to Nora." -> gives!);
        // Call 4 = details for sen 2; Call 5 = sen 3 (no change); Call 6 = filter target for sen 3!
        if (runCalls.length === 3) {
          change[givesIdx] = 4; // sigmoid(4) > 0.98
        }
        if (runCalls.length === 4) {
          // Focus tokens for "Bram gave the key to Nora." start at index 3:
          // [CLS]=0, "gives"=1, [SEP]=2, "Bram"=3, " gave"=4, " the"=5, " key"=6, " to"=7, " Nora."=8, [SEP]=9
          spans[3 * 6 + 0] = 5; spans[3 * 6 + 1] = 5; // who = "Bram"
          spans[5 * 6 + 2] = 5; spans[6 * 6 + 3] = 5; // what = "the key"
          spans[8 * 6 + 4] = 5; spans[8 * 6 + 5] = 5; // to = "Nora."
        }
        return {
          change: { data: change, dims: [1, 12] },
          kind: { data: kind, dims: [1, 7] },
          weather: { data: weather, dims: [1, 2] },
          verdict: { data: verdict, dims: [1, 3] },
          when: { data: when, dims: [1, 3] },
          spans: { data: spans, dims: [1, inputs.length, 6] },
        };
      },
    };

    const reader = createModelSceneReader({
      revision: 'fake-r1',
      card: permutedCard,
      session: fakeSession,
      tokenizer: fakeTokenizer,
      checks: { object: true, opening: true, filter: true },
    });

    const filterStart = scene.indexOf('Nora saw');
    const reading = await reader.readScene({
      text: scene,
      secId: 's1',
      at: 0,
      people: [
        { id: 'c1', name: 'Nora Vale', names: ['Nora Vale', 'Nora'] },
        { id: 'c2', name: 'Bram Holt', names: ['Bram Holt', 'Bram'] },
      ],
      filterTargets: [{ s: filterStart, e: scene.length, verb: 'saw' }],
    });

    // Exactly 6 calls: 1 passage + 3 change + 1 details (ONLY on sen 2!) + 1 filter (ONLY on rule target!)
    expect(runCalls).toHaveLength(6);
    expect(reading.passages).toHaveLength(1);
    expect(reading.passages[0]!.kind).toBe('action');
    expect(reading.passages[0]!.weather).toBe(true);

    expect(reading.events).toHaveLength(1);
    expect(reading.events[0]!.change).toBe('gives');
    expect(reading.events[0]!.when).toBe('now');
    expect(reading.events[0]!.who?.text).toBe('Bram');
    expect(reading.events[0]!.who?.person).toBe('c2');
    expect(reading.events[0]!.what?.text).toBe('the key');
    expect(reading.events[0]!.to?.text).toBe('Nora.');

    expect(reading.filters).toHaveLength(1);
    expect(reading.filters![0]!.verdict).toBe('cut');
    expect(reading.filters![0]!.cutLine).toBe(0.6);
  });

  it('recovers from WebGPU init failure by terminating the failed worker and starting a fresh wasmOnly worker', async () => {
    const manifest: HouseEditorManifest = {
      schemaVersion: 1,
      revision: 'r-fb',
      license: 'Apache-2.0',
      credit: VALID_CARD.credit,
      basePath: '/studio/house-editor-model/r-fb/',
      cacheKey: 'beuk-house-editor-model-r-fb',
      modelFile: 'm.onnx',
      cardFile: 'card.json',
      onnxruntimeWebVersion: '1.31.1',
      checks: { ...DEFAULT_CHECKS, position: true },
      files: [{ path: 'm.onnx', size: 10, sha256: 'abc' }],
      ortFiles: [],
    };

    const workersCreated: { wasmOnly: boolean; terminated: boolean }[] = [];
    configureModelClientHooks({
      createWorker(): ModelWorkerPort {
        const idx = workersCreated.length;
        const state = { wasmOnly: false, terminated: false };
        workersCreated.push(state);
        const port: ModelWorkerPort = {
          onmessage: null,
          onerror: null,
          terminate() {
            state.terminated = true;
          },
          postMessage(msg: HouseEditorWorkerRequest) {
            if (msg.type === 'config') {
              state.wasmOnly = msg.wasmOnly;
              return;
            }
            const send = (resp: HouseEditorWorkerResponse) =>
              queueMicrotask(() => port.onmessage?.({ data: resp } as MessageEvent<HouseEditorWorkerResponse>));
            if (msg.type === 'init') {
              if (idx === 0) {
                send({ type: 'error', id: msg.id, message: 'WebGPU init failed', webgpuFailed: true });
              } else {
                send({ type: 'ready', id: msg.id, device: 'wasm' });
              }
            } else if (msg.type === 'readScene') {
              send({ type: 'scene', id: msg.id, reading: { events: [], passages: [], speakers: [] } });
            }
          },
        };
        return port;
      },
    });

    const reader = createWorkerSceneReader(manifest);
    expect(reader).not.toBeNull();
    const res = await reader!.readScene({ text: 'Nora waited.', secId: 's1', at: 0, people: [], filterTargets: [] });
    expect(res).toEqual({ events: [], passages: [], speakers: [] });
    expect(workersCreated).toEqual([
      { wasmOnly: false, terminated: true },
      { wasmOnly: true, terminated: false },
    ]);
    reader!.dispose();
    expect(workersCreated[1]!.terminated).toBe(true);
  });
});
