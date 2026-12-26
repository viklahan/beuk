import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CHANGES, DEFAULT_CHECKS, effectiveChecksForSkills, PASSAGE_KINDS, tasksForChecks } from '../src/houseEditor/events';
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
  encodeWithFocus,
  markFilterVerb,
  type ModelRunInputs,
  type ModelRunOutputs,
  type OnnxSessionLike,
  type TokenizerLike,
} from '../src/houseEditor/model/runner';
import { readBookWithEngine } from '../src/houseEditor/engine';
import { ModelStartupError } from '../src/houseEditor/events';
import { sceneFingerprint } from '../src/houseEditor/sceneCache';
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
  made: '2026-12-25 00:00',
  rehearsal: false,
  base: 'answerdotai/ModernBERT-base',
  skills: ['change', 'passage', 'filter'],
  license: 'Apache-2.0',
  credit: 'Training text includes LitBank (github.com/dbamman/litbank), CC BY 4.0.',
  max_tokens: 512,
  cut_line: 0.83,
  outputs: ['change', 'kind', 'weather', 'verdict', 'when', 'spans'],
  labels: {
    change: [...CHANGES],
    kind: [...PASSAGE_KINDS],
    weather: [...KNOWN_WEATHER],
    verdict: [...KNOWN_VERDICTS],
    when: [...KNOWN_WHEN],
    parts: ['who', 'what', 'to'],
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

  it('parseModelCard reads snake_case card fields (cut_line, max_tokens, skills), supports cut_line: null, and refuses missing/impossible values', () => {
    const ok = parseModelCard(VALID_CARD);
    expect(ok.cutLine).toBe(0.83);
    expect(ok.maxTokens).toBe(512);
    expect(ok.skills).toEqual(['change', 'passage', 'filter']);

    const nullCut = parseModelCard({ ...VALID_CARD, cut_line: null });
    expect(nullCut.cutLine).toBeNull();

    // Rehearsal, unknown labels, unknown skills, missing or impossible cut_line / max_tokens -> refused!
    expect(() => parseModelCard({ ...VALID_CARD, rehearsal: true })).toThrow(ModelValidationError);
    expect(() =>
      parseModelCard({ ...VALID_CARD, labels: { ...VALID_CARD.labels, when: ['now', 'earlier', 'future'] } }),
    ).toThrow(ModelValidationError);
    expect(() => parseModelCard({ ...VALID_CARD, skills: ['filter', 'bogus'] })).toThrow(ModelValidationError);
    expect(() => parseModelCard({ ...VALID_CARD, skills: [] })).toThrow(ModelValidationError);
    const noCut = { ...VALID_CARD } as Record<string, unknown>;
    delete noCut.cut_line;
    expect(() => parseModelCard(noCut)).toThrow(ModelValidationError);
    expect(() => parseModelCard({ ...VALID_CARD, cut_line: 1.5 })).toThrow(ModelValidationError);
    expect(() => parseModelCard({ ...VALID_CARD, cut_line: -0.1 })).toThrow(ModelValidationError);
    const noMax = { ...VALID_CARD } as Record<string, unknown>;
    delete noMax.max_tokens;
    expect(() => parseModelCard(noMax)).toThrow(ModelValidationError);
    expect(() => parseModelCard({ ...VALID_CARD, max_tokens: 0 })).toThrow(ModelValidationError);
    expect(() => parseModelCard({ ...VALID_CARD, max_tokens: 1024 })).toThrow(ModelValidationError);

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
      cut_line: 0.6,
      labels: {
        ...VALID_CARD.labels,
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

  it('Commit 1 fixes: worker imports onnxruntime-web/webgpu, filter-only card runs only filter targets, cut_line: null never cuts, longest_first preserves focus & special tokens, markFilterVerb skips speech, and startup failure stops immediately', async () => {
    // 1. Worker imports onnxruntime-web/webgpu so WebGPU uses the asyncify/webgpu build instead of failing on JSEP
    const workerSrc = fs.readFileSync(path.resolve(__dirname, '../src/houseEditor/model/worker.ts'), 'utf8');
    expect(workerSrc).toContain("from 'onnxruntime-web/webgpu'");

    // 2 & 3. Filter-only card: untrained skills (change, passage) NEVER run; untrained checks treated as off;
    // fingerprint changes when tasks change; cut_line: null never answers "cut"
    const filterOnlyCard = parseModelCard({ ...VALID_CARD, skills: ['filter'], cut_line: 0.83 });
    const filterNullCard = parseModelCard({ ...VALID_CARD, skills: ['filter'], cut_line: null });
    const calls: ModelRunInputs[] = [];
    const cutOnlySession: OnnxSessionLike = {
      async run(inputs) {
        calls.push(inputs);
        return {
          change: { data: new Float32Array(12).fill(5), dims: [1, 12] },
          kind: { data: new Float32Array(7).fill(5), dims: [1, 7] },
          weather: { data: new Float32Array([0, 5]), dims: [1, 2] },
          verdict: { data: new Float32Array([5, -5, -5]), dims: [1, 3] }, // strongly "cut"
          when: { data: new Float32Array([5, -5, -5]), dims: [1, 3] },
          spans: { data: new Float32Array(inputs.length * 6), dims: [1, inputs.length, 6] },
        };
      },
    };

    const scene = 'Rain poured. Bram sat down. Bram sat down again. Nora saw that the lamp flickered.';
    const fIdx = scene.indexOf('Nora saw');
    const filterReader = createModelSceneReader({
      revision: 'f-only',
      card: filterOnlyCard,
      session: cutOnlySession,
      tokenizer: fakeTokenizer,
      // Even though object/position/opening are requested true, only filter is trained!
      checks: { object: true, position: true, opening: true, filter: true },
    });
    expect(filterReader.checks).toEqual({
      object: false,
      injury: false,
      position: false,
      secret: false,
      voice: false,
      pacing: false,
      opening: false,
      filter: true,
    });
    const rFilter = await filterReader.readScene({
      text: scene,
      secId: 's1',
      at: 0,
      people: [],
      filterTargets: [{ s: fIdx, e: scene.length, verb: 'saw' }],
    });
    // ONLY 1 model call (the single filter sentence) — zero passage/change/details calls!
    expect(calls).toHaveLength(1);
    expect(rFilter.events).toEqual([]);
    expect(rFilter.passages).toEqual([]);
    expect(rFilter.filters).toHaveLength(1);
    expect(rFilter.filters![0]!.cutLine).toBe(0.83);

    // cut_line: null -> NEVER answers "cut"
    const nullReader = createModelSceneReader({
      revision: 'f-null',
      card: filterNullCard,
      session: cutOnlySession,
      tokenizer: fakeTokenizer,
      checks: { filter: true },
    });
    const rNull = await nullReader.readScene({
      text: scene,
      secId: 's1',
      at: 0,
      people: [],
      filterTargets: [{ s: fIdx, e: scene.length, verb: 'saw' }],
    });
    expect(rNull.filters![0]!.verdict).not.toBe('cut');
    expect(rNull.filters![0]!.cutLine).toBeNull();

    // Fingerprint changes when a new task/check is switched on
    const fpFilter = await sceneFingerprint(scene, [], 'f-only', ['filter']);
    const fpBoth = await sceneFingerprint(scene, [], 'f-only', ['change', 'filter']);
    expect(fpFilter.fp).not.toBe(fpBoth.fp);

    // 5. longest_first trims the very long preceding sentence, keeps special tokens AND keeps judged sentence in focus!
    const hugeBefore = Array.from({ length: 600 }, (_, i) => `word${i}`).join(' ') + '.';
    const judged = 'Nora saw the lantern.';
    const enc = encodeWithFocus(fakeTokenizer, judged, hugeBefore, 512);
    expect(enc.tokens.length).toBeLessThanOrEqual(512);
    expect(enc.tokens[0]).toBe('[CLS]');
    expect(enc.tokens[enc.tokens.length - 1]).toBe('[SEP]');
    expect(enc.hasFocus).toBe(true);
    // All 4 tokens of the judged sentence must stay in focus!
    expect(enc.focus.filter((v) => v === 1)).toHaveLength(4);

    // Empty judged text -> hasFocus === false, never invokes session.run
    const emptyEnc = encodeWithFocus(fakeTokenizer, '', 'Before sentence.', 512);
    expect(emptyEnc.hasFocus).toBe(false);

    // 6. markFilterVerb marks first occurrence OUTSIDE quotation marks, falling back to inside speech only if none outside
    expect(markFilterVerb('“I saw the boat,” Nora saw that he hesitated.', 'saw')).toBe(
      '“I saw the boat,” Nora <<saw>> that he hesitated.',
    );
    expect(markFilterVerb('"She noticed him," Bram noticed the door.', 'noticed')).toBe(
      '"She noticed him," Bram <<noticed>> the door.',
    );
    expect(markFilterVerb('“I saw the boat.”', 'saw')).toBe('“I <<saw>> the boat.”');

    // 4. Fatal ModelStartupError stops on scene 1 instead of retrying every scene
    let attempts = 0;
    const brokenReader = {
      revision: 'broken-1',
      checks: { position: true },
      async readScene() {
        attempts++;
        throw new ModelStartupError('Model weights missing');
      },
    };
    const engRes = await readBookWithEngine({
      bookId: 'startup-fail-book',
      input: {
        sections: [
          { id: 's1', label: 'Ch 1', content: 'Nora waited.' },
          { id: 's2', label: 'Ch 2', content: 'Bram waited.' },
          { id: 's3', label: 'Ch 3', content: 'Sera waited.' },
        ],
        lang: 'en',
        people: [],
        names: [],
        secrets: [],
        stop: new Set(),
      },
      reader: brokenReader,
    });
    expect(attempts).toBe(1);
    expect(engRes.stats.startupError).toBe('Model weights missing');
    expect(engRes.stats.failed).toBe(3);
  });

  it('does not treat coref or speaker in card.skills as making secret or voice available while link is unread', () => {
    const allOn = {
      object: true,
      injury: true,
      position: true,
      secret: true,
      voice: true,
      pacing: true,
      opening: true,
      filter: true,
    };
    const eff = effectiveChecksForSkills(allOn, ['change', 'passage', 'filter', 'coref', 'speaker']);
    expect(eff.secret).toBe(false);
    expect(eff.voice).toBe(false);
    expect(eff.object).toBe(true);
    expect(eff.pacing).toBe(true);
    expect(eff.filter).toBe(true);
    expect(tasksForChecks(allOn, ['change', 'passage', 'filter', 'coref', 'speaker'])).toEqual([
      'change',
      'filter',
      'passage',
    ]);
    expect(effectiveChecksForSkills(allOn, ['coref', 'speaker'])).toEqual({
      object: false,
      injury: false,
      position: false,
      secret: false,
      voice: false,
      pacing: false,
      opening: false,
      filter: false,
    });
    expect(tasksForChecks(allOn, ['coref', 'speaker'])).toEqual([]);
  });
});
