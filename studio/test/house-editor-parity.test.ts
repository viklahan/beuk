import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { Tokenizer } from '@huggingface/tokenizers';
import { encodeWithFocus } from '../src/houseEditor/model/runner';

/* Part 4.2 — Browser parity test against a generated `parity.json` file.
   Reads `parity.json` when provided via `HOUSE_EDITOR_PARITY_FILE` (or found alongside a local model export)
   and checks that the JavaScript tokenizer + `encodeWithFocus` match Python's token ids, attention masks, and
   focus masks identically, and (when an ONNX runtime session is available) raw outputs stay within tolerance.
   When no `parity.json` file is present, the live parity test is skipped and prints why. */

export type ParityCase = {
  task: string;
  first: string | null;
  text: string;
  input_ids: number[];
  attention_mask: number[];
  focus: number[];
  outputs?: Record<string, number[]>;
};

export type ParityFile = {
  model_dir?: string;
  max_tokens?: number;
  tolerance?: number;
  cases: ParityCase[];
};

export function compareArraysWithin(actual: ArrayLike<number>, expected: readonly number[], tol: number): { ok: boolean; maxDiff: number } {
  if (actual.length !== expected.length) return { ok: false, maxDiff: Infinity };
  let maxDiff = 0;
  for (let i = 0; i < expected.length; i++) {
    const diff = Math.abs((actual[i] ?? 0) - expected[i]!);
    if (diff > maxDiff) maxDiff = diff;
  }
  return { ok: maxDiff <= tol, maxDiff };
}

const PARITY_ENV = process.env.HOUSE_EDITOR_PARITY_FILE || '';
const HAS_PARITY_FILE = Boolean(PARITY_ENV && fs.existsSync(PARITY_ENV));

describe('4.2 Python-to-browser parity check', () => {
  it('compareArraysWithin enforces exact length and numerical tolerance', () => {
    expect(compareArraysWithin([1.0, 2.005], [1.0, 2.0], 0.01).ok).toBe(true);
    expect(compareArraysWithin([1.0, 2.05], [1.0, 2.0], 0.01).ok).toBe(false);
    expect(compareArraysWithin([1.0], [1.0, 2.0], 0.01).ok).toBe(false);
  });

  if (!HAS_PARITY_FILE) {
    it.skip('parity.json not provided — set HOUSE_EDITOR_PARITY_FILE=<path to parity.json> to run live parity comparison', () => {
      // Skipped cleanly when no parity.json file is supplied
    });
  } else {
    it(`matches Python token ids, focus masks, and raw ONNX outputs in ${PARITY_ENV}`, async () => {
      const parity = JSON.parse(fs.readFileSync(PARITY_ENV, 'utf8')) as ParityFile;
      expect(Array.isArray(parity.cases) && parity.cases.length > 0).toBe(true);

      const modelDir = parity.model_dir
        ? path.isAbsolute(parity.model_dir)
          ? parity.model_dir
          : path.resolve(path.dirname(PARITY_ENV), parity.model_dir)
        : path.dirname(PARITY_ENV);
      const tokJson = JSON.parse(fs.readFileSync(path.join(modelDir, 'tokenizer.json'), 'utf8'));
      const tokCfg = JSON.parse(fs.readFileSync(path.join(modelDir, 'tokenizer_config.json'), 'utf8'));
      const tokenizer = new Tokenizer(tokJson, tokCfg);
      const maxTokens = parity.max_tokens ?? 512;

      for (const c of parity.cases) {
        const enc = encodeWithFocus(tokenizer, c.text, c.first, maxTokens);
        const gotIds = Array.from(enc.padded.inputIds, Number);
        const gotMask = Array.from(enc.padded.attentionMask, Number);
        const gotFocus = Array.from(enc.padded.focus, Number);
        expect(gotIds, `input_ids mismatch on task=${c.task}`).toEqual(c.input_ids);
        expect(gotMask, `attention_mask mismatch on task=${c.task}`).toEqual(c.attention_mask);
        expect(gotFocus, `focus mismatch on task=${c.task}`).toEqual(c.focus);
      }

      // If `aris.onnx` is present and cases include expected raw outputs, run ONNX Runtime Web (WASM)
      // and compare every output tensor within tolerance.
      const modelPath = path.join(modelDir, 'aris.onnx');
      const hasOutputs = parity.cases.some((c) => c.outputs && Object.keys(c.outputs).length > 0);
      if (hasOutputs && fs.existsSync(modelPath)) {
        const ort = await import('onnxruntime-web');
        const distUrl = pathToFileURL(path.resolve(__dirname, '../node_modules/onnxruntime-web/dist')).href;
        ort.env.wasm.numThreads = 1;
        ort.env.wasm.proxy = false;
        ort.env.wasm.wasmPaths = distUrl.endsWith('/') ? distUrl : `${distUrl}/`;
        const modelBytes = new Uint8Array(fs.readFileSync(modelPath));
        const session = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });
        const tol = parity.tolerance ?? 1e-2;
        try {
          for (const c of parity.cases) {
            if (!c.outputs) continue;
            const len = c.input_ids.length;
            const feeds: Record<string, InstanceType<typeof ort.Tensor>> = {
              input_ids: new ort.Tensor('int64', BigInt64Array.from(c.input_ids.map(BigInt)), [1, len]),
              attention_mask: new ort.Tensor('int64', BigInt64Array.from(c.attention_mask.map(BigInt)), [1, len]),
              focus: new ort.Tensor('int64', BigInt64Array.from(c.focus.map(BigInt)), [1, len]),
            };
            const out = await session.run(feeds);
            for (const [name, expected] of Object.entries(c.outputs)) {
              const tensor = out[name];
              expect(tensor, `missing output tensor "${name}" on task=${c.task}`).toBeDefined();
              const cmp = compareArraysWithin(tensor!.data as Float32Array, expected, tol);
              expect(cmp.ok, `output "${name}" maxDiff=${cmp.maxDiff} > ${tol} on task=${c.task}`).toBe(true);
            }
          }
        } finally {
          await session.release();
        }
      }
    });
  }
});
