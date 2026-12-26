import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { renderPrintPdf } from '../src/jobs/tools.js';
import { testConfig } from './helpers.js';

test('the renderer is waited for JOB_TIMEOUT_MS, and 2.4 times that for a book the typesetting engine sets', async () => {
  const silent = http.createServer((req) => req.resume());
  await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(path.join(tmpdir(), 'beuk-wait-'));
  try {
    const config = testConfig({ jobTimeoutMs: 400, rendererUrl: `http://127.0.0.1:${(silent.address() as AddressInfo).port}/render` });
    const file = path.join(dir, 'book.html');
    for (const [head, ms] of [['', 400], ['<meta name="beuk-typeset" content="{}">', 960]] as const) {
      writeFileSync(file, `<!DOCTYPE html><html><head>${head}</head><body><p>A page.</p></body></html>`);
      const out = await renderPrintPdf(config, file, path.join(dir, 'book.pdf'));
      assert.equal(out.ok, false);
      if (!out.ok) assert.match(out.error, new RegExp(`did not finish within ${ms} ms`));
    }
  } finally {
    silent.closeAllConnections();
    silent.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the app waits longer than the renderer may take, and no longer than Node lets it', () => {
  const read = (f: string) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
  const number = (f: string, re: RegExp) => { const m = re.exec(read(f)); assert.ok(m, `${f}: ${re}`); return Number(m[1].replaceAll('_', '')); };
  const job = number('deploy/renderer/server.mjs', /RENDER_TIMEOUT_MS \?\? ([\d_]+)/), grace = number('deploy/renderer/server.mjs', /RENDER_TYPESET_GRACE \?\? ([\d.]+)/);
  const wait = number('src/config.ts', /JOB_TIMEOUT_MS \?\? ([\d_]+)/) * number('src/jobs/tools.ts', /TYPESET_WAIT = ([\d.]+)/);
  assert.equal(number('deploy/docker-compose.tools.yml', /RENDER_TIMEOUT_MS:-(\d+)/), job);
  assert.ok(wait > job * (1 + grace) + 10_000 && wait < 300_000, `${wait} ms for ${job * (1 + grace)}`);
});
