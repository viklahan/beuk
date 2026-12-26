import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';
import { loadConfig, type Config } from '../src/config.js';
import { inspectPdf } from '../src/jobs/pdfinspect.js';
import { failureCause } from '../src/jobs/runner.js';
import { ghostscriptPdfxPagesArgs, ghostscriptSkippedMessage, pdfxProblem } from '../src/jobs/tools.js';
import { runPressWriter, type PressOutcome } from '../src/press/run.js';
import { Client, createTestDb, registerUser, startTestServer, testConfig } from './helpers.js';
import { book, buildPdf, plainPressProfile, type PageSpec } from './press-fixtures.js';

/**
 * The pdfx job with Beuk's own press writer (PDFX_ENGINE=beuk): the
 * writer runs in a process of its own, Ghostscript converts only the
 * pages it hands back, and the job's result names them with the reason.
 * Ghostscript is a stub: it logs its arguments and answers with a
 * one-page-per-page PDF, or a CMYK raster when asked for one.
 */

const stubSkip = process.platform === 'win32' ? 'the Ghostscript stub is a shebang script Windows cannot execute' : false;
const dirs: string[] = [];
after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

const PLAIN: PageSpec = { content: '0 0 0 rg 0 0 9 9 re f' };
const SHADOW: PageSpec = { content: '/G1 gs 0 0 9 9 re f', resources: '/ExtGState <</G1 <</ca .12>>>>' };

function setup(over: Partial<Config> = {}): { dir: string; config: Config; calls: () => string[][]; say: (s: string) => void } {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'beuk-press-'));
  dirs.push(dir);
  const icc = path.join(dir, 'press.icc');
  writeFileSync(icc, plainPressProfile());
  const def = path.join(dir, 'PDFX_def.ps');
  writeFileSync(def, `%!PS\n/BeukICCPath (${icc}) def\n`);
  // The page Ghostscript "converts" to: what it looks like is not the
  // point, that it lands at the right place is.
  const answer = (n: number): string =>
    buildPdf([
      '<</Type /Catalog /Pages 2 0 R>>',
      `<</Type /Pages /Count ${n} /Kids [${Array.from({ length: n }, (_, i) => `${i + 4} 0 R`).join(' ')}]>>`,
      { dict: '', data: '0 0 0 .12 k 0 0 9 9 re f % flattened by the stub' },
      ...Array<string>(n).fill('<</Type /Page /Parent 2 0 R /MediaBox [0 0 432 648] /Resources <<>> /Contents 3 0 R>>'),
    ]).toString('latin1');
  writeFileSync(path.join(dir, 'answers.json'), JSON.stringify([1, 2, 3].map(answer)));
  const gs = path.join(dir, 'gs.cjs');
  writeFileSync(
    gs,
    `#!${process.execPath}
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2);
if (args[0] === '--version') { console.log('10.99-stub'); process.exit(0); }
fs.appendFileSync(path.join(__dirname, 'calls.log'), JSON.stringify(args) + '\\n');
const out = args.find((a) => a.startsWith('-sOutputFile=')).slice(13);
if (args.includes('-sDEVICE=pdfwrite')) {
  const list = args.find((a) => a.startsWith('-sPageList='));
  const n = list ? list.split(',').length : 1;
  fs.writeFileSync(out, Buffer.from(JSON.parse(fs.readFileSync(path.join(__dirname, 'answers.json')))[n - 1], 'latin1'));
} else {
  const pam = Buffer.concat([Buffer.from('P7\\nWIDTH 1\\nHEIGHT 1\\nDEPTH 4\\nMAXVAL 255\\nTUPLTYPE CMYK\\nENDHDR\\n'), Buffer.from([255, 255, 51, 0])]);
  const pdf = fs.readFileSync(args.at(-1), 'latin1');
  for (let i = 1; i <= Number(/\\/Count (\\d+)/.exec(pdf)[1]); i += 1) fs.writeFileSync(out.replace(/%0?(\\d*)d/, (_, w) => String(i).padStart(Number(w || 1), '0')), pam);
}
const say = path.join(__dirname, 'say');
if (fs.existsSync(say)) process.stdout.write(fs.readFileSync(say));
`,
  );
  chmodSync(gs, 0o755);
  const log = path.join(dir, 'calls.log');
  return {
    dir,
    config: testConfig({ pdfxEngine: 'beuk', gsBin: gs, pdfxDefPath: def, pdfxTimeoutMs: 60_000, ...over }),
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').map((l) => JSON.parse(l) as string[]) : []),
    say: (s) => writeFileSync(path.join(dir, 'say'), s),
  };
}

async function run(s: ReturnType<typeof setup>, pdf: Buffer): Promise<{ outcome: PressOutcome; output: string }> {
  const work = path.join(s.dir, 'work');
  mkdirSync(work, { recursive: true });
  const input = path.join(work, 'rendered.pdf');
  const output = path.join(work, 'converted.pdf');
  writeFileSync(input, pdf);
  return { outcome: await runPressWriter(s.config, input, output, work), output };
}

test('PDFX_ENGINE chooses; Ghostscript stays the default, and a typo is no choice', () => {
  assert.equal(loadConfig({}).pdfxEngine, 'ghostscript');
  assert.equal(loadConfig({ PDFX_ENGINE: '' }).pdfxEngine, 'ghostscript');
  assert.equal(loadConfig({ PDFX_ENGINE: 'Beuk' }).pdfxEngine, 'beuk');
  const said: string[] = [];
  const error = console.error;
  console.error = (m: string) => void said.push(m);
  try {
    assert.equal(loadConfig({ PDFX_ENGINE: 'boek' }).pdfxEngine, 'ghostscript');
  } finally {
    console.error = error;
  }
  assert.match(said.join(), /PDFX_ENGINE="boek" is neither/);
});

test('the press writer needs the definition and its profile, not Ghostscript', () => {
  const s = setup({ gsBin: null });
  assert.equal(pdfxProblem(s.config), null);
  assert.match(String(pdfxProblem({ ...s.config, pdfxEngine: 'ghostscript' })), /GS_BIN is not set/);
  rmSync(path.join(s.dir, 'press.icc'));
  const problem = String(pdfxProblem(s.config));
  assert.match(problem, /press\.icc/);
  assert.equal(failureCause({ configured: false, error: problem }), 'setup');
});

test('a book it can convert whole never starts Ghostscript', { skip: stubSkip }, async () => {
  const s = setup();
  const { outcome, output } = await run(s, book([PLAIN, { content: '1 0 0 rg 0 0 9 9 re f' }]));
  assert.equal(outcome.kind, 'done', JSON.stringify(outcome));
  if (outcome.kind !== 'done') return;
  assert.deepEqual(outcome.run.ghostscriptPages, []);
  assert.equal(outcome.run.gsVersion, null);
  assert.equal(outcome.run.pageCount, 2);
  assert.ok(outcome.ink.ok);
  if (outcome.ink.ok) {
    assert.equal(outcome.ink.value.method, 'colours');
    assert.equal(outcome.ink.value.dpi, null, 'nothing was rastered, so no resolution is claimed');
    assert.equal(outcome.ink.value.perPagePct[0], 100);
  }
  assert.deepEqual(s.calls(), []);
  assert.equal(inspectPdf(readFileSync(output)).pdfx.conformance, 'PDF/X-1a:2001');
});

test('only the pages it refuses go to Ghostscript, and come back at their places with their measured ink', { skip: stubSkip }, async () => {
  const s = setup();
  const { outcome, output } = await run(s, book([PLAIN, SHADOW, PLAIN, SHADOW]));
  assert.equal(outcome.kind, 'done', JSON.stringify(outcome));
  if (outcome.kind !== 'done') return;
  const reason = 'it has see-through colour (live transparency, 12% opaque)';
  assert.deepEqual(outcome.run.ghostscriptPages, [{ page: 2, reason }, { page: 4, reason }]);
  assert.equal(outcome.run.gsVersion, '10.99-stub');
  const convert = s.calls().filter((c) => c.includes('-sDEVICE=pdfwrite'));
  assert.equal(convert.length, 1);
  assert.ok(convert[0].includes('-sPageList=2,4'));
  assert.ok(convert[0].includes('-dPDFX') && convert[0].includes('-dSAFER') && convert[0].includes('-sColorConversionStrategy=CMYK'));
  assert.ok(outcome.ink.ok);
  if (outcome.ink.ok) {
    assert.deepEqual(outcome.ink.value.perPagePct, [100, 220, 100, 220]);
    assert.equal(outcome.ink.value.dpi, s.config.pdfxInkDpi);
  }
  const x = inspectPdf(readFileSync(output));
  assert.equal(x.pageCount, 4);
});

test('without Ghostscript a refused page fails the job, naming the page and the reason', { skip: stubSkip }, async () => {
  const s = setup({ gsBin: null });
  const { outcome, output } = await run(s, book([PLAIN, SHADOW]));
  assert.equal(outcome.kind, 'failed');
  if (outcome.kind !== 'failed') return;
  assert.match(outcome.error, /does not convert page 2 itself \(page 2: it has see-through colour/);
  assert.equal(failureCause({ error: outcome.error }), 'setup');
  assert.equal(existsSync(output), false);
});

test('a folder that cannot be made for the handed-over pages fails the job, never the server', { skip: stubSkip }, async () => {
  const s = setup();
  mkdirSync(path.join(s.dir, 'work'), { recursive: true });
  writeFileSync(path.join(s.dir, 'work', 'pdfx-pages'), 'a file where the folder belongs');
  const { outcome, output } = await run(s, book([PLAIN, SHADOW]));
  assert.equal(outcome.kind, 'failed', JSON.stringify(outcome));
  if (outcome.kind === 'failed') assert.match(outcome.error, /could not be converted by Ghostscript \(E/);
  assert.equal(existsSync(output), false);
});

test('a page Ghostscript left something out of is no result', { skip: stubSkip }, async () => {
  const s = setup();
  s.say('The following warnings were encountered at least once while processing this file:\n\terror in pattern\n\n   **** This file had errors that were repaired or ignored.\n');
  const { outcome } = await run(s, book([PLAIN, SHADOW]));
  assert.equal(outcome.kind, 'failed');
  if (outcome.kind === 'failed') {
    assert.match(outcome.error, /left something out while converting page 2/);
    assert.match(outcome.error, /error in pattern/);
    assert.match(outcome.error, /12% opaque/);
  }
  assert.equal(ghostscriptSkippedMessage('GPL Ghostscript 10\nProcessing pages 1.\nPage 1\n'), null);
  const args = ghostscriptPdfxPagesArgs(s.config, '/in.pdf', '/out.pdf', [3, 9]);
  assert.ok(args.includes('-sPageList=3,9') && args.at(-1) === '/in.pdf');
});

test('a file it cannot read is refused whole; an overrun is stopped and says so', { skip: stubSkip }, async () => {
  const s = setup();
  const refused = await run(s, Buffer.from('%PDF-1.4\nnot a PDF at all\n%%EOF\n'));
  assert.equal(refused.outcome.kind, 'refused');
  const slow = setup({ pdfxTimeoutMs: 1 });
  const { outcome } = await run(slow, book([PLAIN]));
  assert.equal(outcome.kind, 'failed');
  if (outcome.kind === 'failed') {
    assert.match(outcome.error, /did not finish within 1 ms \(PDFX_TIMEOUT_MS\)/);
    assert.equal(failureCause({ error: outcome.error }), 'timeout');
  }
});

test('the pdfx job end to end: the result says which engine made the file and which pages Ghostscript made, and why', { skip: stubSkip }, async () => {
  const s = setup();
  let rendered = book([PLAIN, SHADOW]);
  const renderer = http.createServer((req, res) => {
    req.resume().on('end', () => {
      res.writeHead(200, { 'content-type': 'application/pdf' });
      res.end(rendered);
    });
  });
  await new Promise<void>((resolve) => renderer.listen(0, '127.0.0.1', resolve));
  const server = await startTestServer(await createTestDb(), undefined, {
    ...s.config,
    rendererUrl: `http://127.0.0.1:${(renderer.address() as AddressInfo).port}/render`,
  });
  try {
    const writer = new Client(server.base);
    await registerUser(writer, 'press@example.com');
    const ms = await writer.post('/api/manuscripts', { doc: { title: 'Press', sections: { frontMatter: [], body: [], backMatter: [] } } });
    const up = await writer.upload(`/api/exports?manuscriptId=${(ms.body.manuscript as { id: string }).id}&format=print-html&filename=press.html`, Buffer.from('<html></html>'));
    const exportId = (up.body.export as { id: string }).id;
    const job = async (): Promise<{ status: string; artifactExportId: string | null; result: Record<string, never> }> => {
      const id = ((await writer.post('/api/jobs/pdfx', { exportId })).body.job as { id: string }).id;
      for (const until = Date.now() + 20_000; ; ) {
        const j = (await writer.get(`/api/jobs/${id}`)).body.job as Awaited<ReturnType<typeof job>>;
        if (j.status === 'done' || j.status === 'failed') return j;
        assert.ok(Date.now() < until, 'the job never finished');
        await new Promise((r) => setTimeout(r, 25));
      }
    };
    const first = await job();
    assert.equal(first.status, 'done', JSON.stringify(first.result));
    const r = first.result as unknown as {
      tool: string;
      conversion: { ghostscriptPages: { page: number; reason: string }[] };
      inspection: { pageCount: number; pdfx: { conformance: string } };
      press: { ink: { method: string; maxTacPct: number }; pressWriterRefused?: string; colourConversion: { through: string; ghostscriptPages?: string } };
    };
    assert.equal(r.tool, 'beuk');
    assert.deepEqual(r.conversion.ghostscriptPages.map((p) => p.page), [2]);
    assert.match(r.conversion.ghostscriptPages[0].reason, /live transparency/);
    assert.deepEqual([r.inspection.pageCount, r.inspection.pdfx.conformance], [2, 'PDF/X-1a:2001']);
    assert.deepEqual([r.press.ink.method, r.press.ink.maxTacPct], ['colours', 220]);
    assert.match(String(r.press.colourConversion.ghostscriptPages), /NOT the declared profile/);
    const file = await writer.download(`/api/exports/${first.artifactExportId}/download`);
    assert.ok(file.bytes.toString('latin1').startsWith('%PDF-1.3'));

    // A file the writer will not take at all goes the old way, and says so.
    rendered = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n', 'latin1');
    const second = await job();
    assert.equal(second.status, 'done', JSON.stringify(second.result));
    const old = second.result as unknown as typeof r;
    assert.equal(old.tool, 'ghostscript');
    assert.ok(old.press.pressWriterRefused, 'the reason is in the report');
  } finally {
    await server.close();
    await new Promise<void>((resolve) => renderer.close(() => resolve()));
  }
});
