import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createTestDb, startTestServer } from './helpers.js';

/* /grade, the typesetting grader's public page (src/routes/grade-page.ts). What it measures is tests/grader.test.ts. */

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');

test('/grade: the page, its rules against sending anything, and every file it names', async () => {
  const server = await startTestServer(await createTestDb());
  try {
    const page = await fetch(`${server.base}/grade`);
    assert.equal(page.status, 200);
    const csp = page.headers.get('content-security-policy') ?? '';
    for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "form-action 'none'", "worker-src 'self'"]) assert.ok(csp.includes(rule), rule);
    assert.doesNotMatch(csp, /unsafe|https?:|\*/);
    const html = await page.text();
    // the policy has no 'unsafe-inline', so an inline script, handler or style would silently do nothing
    assert.doesNotMatch(html, /<script(?![^>]*(?:src=|type="application\/json"))|\son[a-z]+="|<style|\sstyle="/);
    assert.match(html, /<label class="btn" for="file">/);

    const data = JSON.parse(/<script type="application\/json" id="grade-data">([\s\S]*?)<\/script>/.exec(html)![1]!) as { words: Record<string, string>; core: string; pdfjs: string; worker: string };
    for (const f of [data.pdfjs, data.worker]) assert.ok(read('client', ...f.slice(1).split('/')).length > 100_000, f);

    // every module of the core arrives, and imports only its own neighbours
    const dir = data.core.replace(/[^/]+$/, '');
    for (const ts of readdirSync(path.join(root, 'src', 'grader'))) {
      const name = ts.replace(/\.ts$/, '.js');
      const r = await fetch(`${server.base}${dir}${name}`);
      assert.equal(r.status, 200, name);
      assert.match(r.headers.get('content-type') ?? '', /javascript/);
      assert.match(r.headers.get('cache-control') ?? '', /immutable/);
      const js = await r.text();
      for (const m of js.matchAll(/^(?:import|export)[^;]*? from '([^']+)'/gm)) assert.match(m[1]!, /^\.\/[a-z]+\.js$/, `${name} imports ${m[1]}`);
    }
    // another hash is another version: never answered with this one's code, which would be kept for a year
    assert.equal((await fetch(`${server.base}/grade/core/000000000000/index.js`)).status, 404);
    assert.equal((await fetch(`${server.base}${dir}..%2F..%2Fpackage.json`)).status, 404);

    // the script asks for no word the page does not carry, and the page carries none the script never says
    const js = read('client', 'grade', 'grade.js');
    const families = [...js.matchAll(/say\(`([a-z.]+)\$\{/g)].map((m) => m[1]!);
    const asked = new Set([...js.matchAll(/'([a-zA-Z.]+)'/g)].map((m) => m[1]!));
    for (const m of js.matchAll(/(?<!\w)say\('([a-zA-Z.]+)'/g)) assert.ok(m[1]! in data.words, `the script says ${m[1]}`);
    for (const k of Object.keys(data.words)) {
      const base = k.replace(/Plural$/, '');
      assert.ok(asked.has(base) || families.some((f) => base.startsWith(f)), `no code says ${k}`);
    }
    // every reason the core can give has its line
    const reasons = [...read('src', 'grader', 'types.ts').split('export type Refusal =')[1]!.split(';')[0]!.matchAll(/'([a-z-]+)'/g)].map((m) => m[1]!);
    assert.ok(reasons.length >= 10);
    for (const r of reasons) assert.ok(`no.${r.replace(/-(\w)/g, (_m, c: string) => c.toUpperCase())}` in data.words, r);

    for (const f of ['/grade/grade.css', '/grade/grade.js']) {
      assert.equal((await fetch(`${server.base}${f}`)).status, 200, f);
      assert.match(html, new RegExp(`"${f.replace('.', '\\.')}\\?v=[0-9a-f]{10}"`), `${f} is named by its hash`);
    }
    assert.match(await (await fetch(`${server.base}/sitemap.xml`)).text(), /\/grade</);
  } finally {
    await server.close();
  }
});

test('/grade: the front server hands it to the app, and the old worker leaves it alone', () => {
  assert.match(read('Caddyfile'), /@grade path \/grade \/grade\/\*\s+handle @grade \{\s*reverse_proxy app:3000/);
  assert.match(read('client', 'assets', 'sw.js'), /\|grade\|/);
});

test('/grade: the script puts text on the page as text, and calls nothing out', () => {
  const js = read('client', 'grade', 'grade.js');
  // a PDF's title and words come from a stranger's file
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write/);
  assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|sessionStorage/);
});
