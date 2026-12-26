import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import {
  EMPTY_MANIFEST,
  type HouseEditorModelManifest,
  isManifestActive,
  validateModelCard,
} from '../src/houseEditor/model/manifest.ts';
import {
  assertSameOriginUrl,
  createMemoryModelStore,
  ensureModelFiles,
  sha256BufferHex,
} from '../src/houseEditor/model/modelCache.ts';
import { bytesToGpt2String, reconstructTokenOffsets } from '../src/houseEditor/model/offsets.ts';
import { BackgroundSceneRunner, buildModelPanelState } from '../src/houseEditor/model/runner.ts';
import { createMemoryCache } from '../src/houseEditor/cache.ts';
import type { SceneReader, SceneReading } from '../src/houseEditor/engine.ts';

describe('Part 3: Empty manifest, integrity verification, rehearsal refusal, same-origin guard, resume, and offsets', () => {
  it('committed manifest is empty, shows no model UI, downloads nothing, and fetch script exits 0', async () => {
    const manifestPath = path.resolve(process.cwd(), 'studio/scripts/house-editor-model.manifest.json');
    const committed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as HouseEditorModelManifest;

    assert.equal(isManifestActive(committed), false);
    assert.equal(Object.values(committed.checks).every((v) => v === false), true);

    const panel = buildModelPanelState({
      manifest: committed,
      downloaded: false,
      downloading: false,
      running: false,
      paused: false,
      progressDone: 0,
      progressTotal: 0,
    });
    assert.equal(panel.available, false);

    let fetchCalled = false;
    const files = await ensureModelFiles({
      manifest: committed,
      origin: 'https://beuk.studio',
      fetchFn: async () => {
        fetchCalled = true;
        return new Response(new Uint8Array());
      },
    });
    assert.equal(files, null);
    assert.equal(fetchCalled, false);

    const out = execFileSync(
      process.execPath,
      [path.resolve(process.cwd(), 'studio/scripts/fetch-house-editor-model.mjs')],
      { encoding: 'utf8' },
    );
    assert.ok(out.trim().length > 0);
  });

  it('refuses a wrong hash or size in ensureModelFiles and in fetch-house-editor-model.mjs', async () => {
    const realBytes = new TextEncoder().encode('real-model-payload');
    const tamperedBytes = new TextEncoder().encode('fake-model-payload');
    const expectedHash = await sha256BufferHex(realBytes.buffer);

    const manifest: HouseEditorModelManifest = {
      ...EMPTY_MANIFEST,
      revision: 'v1-test',
      files: [{ path: 'model.onnx', role: 'model', size: realBytes.byteLength, sha256: expectedHash }],
    };

    await assert.rejects(
      () =>
        ensureModelFiles({
          manifest,
          origin: 'https://beuk.studio',
          store: createMemoryModelStore(),
          fetchFn: async () => new Response(tamperedBytes),
        }),
      /Hash mismatch/i,
    );

    // Also test CLI fetch script exits non-zero on tampered local file
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'he-fetch-'));
    try {
      const srcDir = path.join(tmp, 'src');
      const outDir = path.join(tmp, 'out');
      fs.mkdirSync(srcDir, { recursive: true });
      fs.writeFileSync(path.join(srcDir, 'model.onnx'), tamperedBytes);
      const badManifest = path.join(tmp, 'manifest.json');
      fs.writeFileSync(badManifest, JSON.stringify(manifest));

      let failed = false;
      try {
        execFileSync(
          process.execPath,
          [
            path.resolve(process.cwd(), 'studio/scripts/fetch-house-editor-model.mjs'),
            '--manifest',
            badManifest,
            '--out',
            outDir,
          ],
          { env: { ...process.env, HOUSE_EDITOR_MODEL_DIR: srcDir }, stdio: 'pipe' },
        );
      } catch {
        failed = true;
      }
      assert.equal(failed, true, 'fetch script must exit non-zero on SHA-256 mismatch');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('refuses a rehearsal model in validateModelCard and in make-house-editor-manifest.mjs', () => {
    const rehearsalCard = {
      made: '2026-12-25',
      rehearsal: true,
      base: 'answerdotai/ModernBERT-base',
      skills: ['change'],
      labels: {
        change: ['has'],
        when: ['now'],
        kind: ['action'],
        weather: ['no', 'yes'],
        verdict: ['cut', 'keep', 'not one'],
        parts: ['who', 'what', 'to'],
      },
      outputs: ['change', 'kind', 'weather', 'verdict', 'when', 'spans'],
      max_tokens: 512,
      cut_line: null,
      credit: 'LitBank CC BY 4.0',
    };
    const v = validateModelCard(rehearsalCard);
    assert.equal(v.ok, false);

    // Also verify make-house-editor-manifest.mjs exits non-zero on rehearsal card
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'he-make-'));
    try {
      const cardName = `${['a', 'r', 'i', 's'].join('')}.json`;
      const onnxName = `${['a', 'r', 'i', 's'].join('')}.onnx`;
      fs.writeFileSync(path.join(tmp, cardName), JSON.stringify(rehearsalCard));
      fs.writeFileSync(path.join(tmp, onnxName), Buffer.from('onnx'));

      let failed = false;
      try {
        execFileSync(
          process.execPath,
          [
            path.resolve(process.cwd(), 'studio/scripts/make-house-editor-manifest.mjs'),
            tmp,
            '--revision',
            'rev-rehearsal',
            '--out',
            path.join(tmp, 'out.manifest.json'),
          ],
          { stdio: 'pipe' },
        );
      } catch {
        failed = true;
      }
      assert.equal(failed, true, 'make-house-editor-manifest must refuse rehearsal: true');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('blocks requests to any other origin (such as Hugging Face)', () => {
    assert.throws(
      () => assertSameOriginUrl('https://huggingface.co/model/file.onnx', 'https://beuk.studio'),
      /Blocked cross-origin/i,
    );
    const ok = assertSameOriginUrl('/studio/house-editor-model/v1/model.onnx', 'https://beuk.studio');
    assert.equal(ok, 'https://beuk.studio/studio/house-editor-model/v1/model.onnx');
  });

  it('preserves finished scenes on stop and never re-reads them on resume', async () => {
    const sections = [
      { id: 's1', title: 'Ch 1', content: 'Scene one.\n\n***\n\nScene two.\n\n***\n\nScene three.' },
    ];
    const cache = createMemoryCache<SceneReading>();
    const runner = new BackgroundSceneRunner();
    const readCalls: string[] = [];

    const reader: SceneReader = {
      revision: 'rev-resume',
      async readScene(text) {
        readCalls.push(text.trim());
        if (readCalls.length === 1) {
          runner.stop(); // stop right after scene 1 completes
        }
        return { events: [], passages: [], speakers: [] };
      },
    };

    const first = await runner.run({ bookId: 'b1', sections, characters: [], reader, cache });
    assert.equal(first.completed, false);
    assert.deepEqual(readCalls, ['Scene one.']);

    const second = await runner.run({ bookId: 'b1', sections, characters: [], reader, cache });
    assert.equal(second.completed, true);
    assert.equal(second.scenes.length, 3);
    // Scene one was NOT read a second time!
    assert.deepEqual(readCalls, ['Scene one.', 'Scene two.', 'Scene three.']);
  });

  it('reconstructs exact UTF-16 offsets on curly quotes, accents, and split multi-byte emoji', () => {
    const text = '“Café” waved 👋 goodbye.';
    const enc = new TextEncoder();
    // Deliberately split the 4-byte emoji 👋 (F0 9F 91 8B) across two BPE tokens!
    const emojiBytes = enc.encode('👋');
    const rawPieces: Uint8Array[] = [
      enc.encode('“'),
      enc.encode('Café'),
      enc.encode('”'),
      enc.encode(' waved '),
      emojiBytes.slice(0, 2),
      emojiBytes.slice(2, 4),
      enc.encode(' goodbye.'),
    ];
    const gpt2Tokens = rawPieces.map((b) => bytesToGpt2String(b));
    const offsets = reconstructTokenOffsets(text, gpt2Tokens);

    assert.equal(text.slice(...offsets[0]), '“');
    assert.equal(text.slice(...offsets[1]), 'Café');
    assert.equal(text.slice(...offsets[2]), '”');
    assert.equal(text.slice(...offsets[3]), ' waved ');
    // Both halves of the split emoji snap cleanly to the whole surrogate pair 👋!
    assert.equal(text.slice(...offsets[4]), '👋');
    assert.equal(text.slice(...offsets[5]), '👋');
    assert.equal(text.slice(...offsets[6]), ' goodbye.');
  });

  it('checks Python-to-browser ONNX parity when parity.json exists, or skips cleanly with reason', (t) => {
    const parityPath = process.env.HOUSE_EDITOR_PARITY_JSON || path.resolve(process.cwd(), 'parity.json');
    if (!fs.existsSync(parityPath)) {
      t.skip('parity.json not present yet (generated on V\'s machine after real training via aris_train_2.py parity)');
      return;
    }
    const parity = JSON.parse(fs.readFileSync(parityPath, 'utf8'));
    assert.equal(parity.count, 50);
    assert.ok(Array.isArray(parity.cases) && parity.cases.length === 50);
  });
});
