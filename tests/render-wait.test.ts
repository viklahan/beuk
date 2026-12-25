import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { renderPrintPdf } from '../src/jobs/tools.js';
import { testConfig } from './helpers.js';

test('the renderer is waited for JOB_TIMEOUT_MS, and a quarter longer for a book the typesetting engine sets', async () => {
  const silent = http.createServer((req) => req.resume());
  await new Promise<void>((r) => silent.listen(0, '127.0.0.1', r));
  const dir = mkdtempSync(path.join(tmpdir(), 'beuk-wait-'));
  try {
    const config = testConfig({ jobTimeoutMs: 400, rendererUrl: `http://127.0.0.1:${(silent.address() as AddressInfo).port}/render` });
    const file = path.join(dir, 'book.html');
    for (const [head, ms] of [['', 400], ['<meta name="beuk-typeset" content="{}">', 500]] as const) {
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
