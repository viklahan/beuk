import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SITE_FILES } from '../src/i18n/server.js';
import { LIMITS } from '../src/routes/old-fonts-page.js';
import { createTestDb, startTestServer } from './helpers.js';

/* /old-fonts, the page that rescues books typed in old Indian fonts (src/routes/old-fonts-page.ts). How the books are
   read is tests/legacy-*.test.ts; the page in a real browser is tests/old-fonts-browser.test.ts. */

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');
type Data = { lang: string; words: Record<string, string>; reader: string; sample: string; root: string; limits: { mb: number; pages: number }; trialDays: number };
const dataOf = (html: string) => JSON.parse(/<script type="application\/json" id="old-fonts-data">([\s\S]*?)<\/script>/.exec(html)![1]!) as Data;

test('/old-fonts: the page, its rules against sending anything, and every file it names', async () => {
  const server = await startTestServer(await createTestDb());
  try {
    const page = await fetch(`${server.base}/old-fonts`);
    assert.equal(page.status, 200);
    const csp = page.headers.get('content-security-policy') ?? '';
    for (const rule of ["default-src 'none'", "script-src 'self'", "connect-src 'none'", "form-action 'none'", "worker-src 'self'"]) assert.ok(csp.includes(rule), rule);
    assert.doesNotMatch(csp, /unsafe|https?:|\*/);
    const html = await page.text();
    // the policy has no 'unsafe-inline', so an inline script, handler or style would silently do nothing
    assert.doesNotMatch(html, /<script(?![^>]*(?:src=|type="application\/json"))|\son[a-z]+="|<style|\sstyle="/);
    assert.match(html, /<label class="btn" for="file">/);

    // the worker, which holds the file, may fetch the reader's three data files and nothing else on this site either
    const data = dataOf(html), worker = await fetch(server.base + data.reader), host = new URL(server.base).host;
    assert.equal(worker.status, 200);
    assert.match(worker.headers.get('content-type') ?? '', /javascript/);
    assert.equal(worker.headers.get('content-security-policy'),
      `default-src 'none'; script-src 'self'; font-src 'self'; connect-src ${['shapes.net', 'hi.lm', 'mr.lm'].map((f) => `${host}/assets/legacy/${f}`).join(' ')}`);
    assert.equal(await worker.text(), read('client', 'assets', 'legacyrescue.js'), "the studio's own reader, byte for byte");
    // what is loaded before anyone chooses a file
    assert.doesNotMatch(html, /reader\.js"[^,]|rel="(?:preload|modulepreload|prefetch)"/);

    for (const f of ['/old-fonts/old-fonts.css', '/old-fonts/old-fonts.js']) {
      assert.equal((await fetch(`${server.base}${f}`)).status, 200, f);
      assert.match(html, new RegExp(`"${f.replace('.', '\\.')}\\?v=[0-9a-f]{10}"`), `${f} is named by its hash`);
    }
    for (const f of [data.reader, data.sample]) assert.match(f, /\?v=[0-9a-f]{10}$/);
    assert.equal((await fetch(server.base + data.sample)).status, 200);

    // the script asks for no word the page does not carry, and the page carries none the script never says
    const js = read('client', 'old-fonts', 'old-fonts.js');
    const asked = new Set([...js.matchAll(/'([a-zA-Z.]+)'/g)].map((m) => m[1]!));
    for (const m of js.matchAll(/(?<!\w)say\('([a-zA-Z.]+)'/g)) assert.ok(m[1]! in data.words, `the script says ${m[1]}`);
    const whys = new Set(Object.keys(data.words).filter((k) => k.startsWith('no.')).map((k) => k.split('.')[1]!));
    for (const why of whys) {
      assert.ok(`no.${why}.h` in data.words && `no.${why}.p` in data.words, why);
      assert.ok(asked.has(why), `the script never says why: ${why}`);
    }
    for (const k of Object.keys(data.words)) if (!k.startsWith('no.')) assert.ok(asked.has(k), `no code says ${k}`);
    for (const m of js.matchAll(/why: '(\w+)'|trouble\('(\w+)'/g)) assert.ok(whys.has((m[1] ?? m[2])!), `a reason with no words: ${m[1] ?? m[2]}`);
  } finally {
    await server.close();
  }
});

test('/old-fonts: the page and its worker agree on how much a file may hold', () => {
  assert.equal(/const PAGES = (\d+)/.exec(read('src', 'legacy-import', 'worker.ts'))![1], String(LIMITS.pages));
});

test("/old-fonts: its menu and foot say what the site's say", () => {
  const en = (f: string) => SITE_FILES.find((s) => s.feature === f)!.strings.en!;
  const site = en('site'), own = en('oldfonts');
  const twin: Record<string, string> = { site: 'site.navAria', foot: 'site.footAria', homeAria: 'site.shell.homeAria', tagline: 'site.shell.tagline', blurb: 'site.shell.footBlurb' };
  const keys = Object.keys(own).filter((k) => k.startsWith('oldfonts.nav.'));
  assert.ok(keys.length > 10);
  for (const k of keys) { const name = k.slice('oldfonts.nav.'.length), s = twin[name] ?? `site.link.${name}`; assert.equal(own[k], site[s], `${k} says what ${s} says`); }
});

test('/old-fonts: the front server hands it to the app, and the old worker leaves it alone', () => {
  assert.match(read('Caddyfile'), /@oldfonts path \/old-fonts \/old-fonts\/\*\s+handle @oldfonts \{\s*reverse_proxy app:3000/);
  assert.match(read('client', 'assets', 'sw.js'), /\|old-fonts\|/);
});

test("/old-fonts: the script puts a stranger's words on the page as text, and calls nothing out", () => {
  const js = read('client', 'old-fonts', 'old-fonts.js');
  assert.doesNotMatch(js, /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|eval\(|new Function/);
  assert.doesNotMatch(js, /\bfetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource/);
  // the only things it loads: the reader and the sample, both named by the server
  assert.deepEqual([...js.matchAll(/\bimport\(([^)]*)\)|new Worker\(([^)]*)\)/g)].map((m) => m[1] ?? m[2]).sort(), ['DATA.reader', 'DATA.sample']);
});
