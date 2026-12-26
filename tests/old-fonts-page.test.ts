import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { SITE_FILES, siteStrings } from '../src/i18n/server.js';
import { LIMITS, OLD_FONTS_FEATURES, OLD_FONTS_OPEN, oldFontsLangs } from '../src/routes/old-fonts-page.js';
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

test('/old-fonts: one address for each language, and every one of them says where the others are', async () => {
  const server = await startTestServer(await createTestDb());
  try {
    const langs = oldFontsLangs(), get = async (p: string, accept?: string) => (await fetch(server.base + p, { headers: accept ? { 'accept-language': accept } : {} })).text();
    const map = await get('/sitemap.xml');
    for (const l of langs) {
      const html = await get(`/old-fonts/${l}`), canon = l === 'en' ? '/old-fonts' : `/old-fonts/${l}`;
      assert.match(html, new RegExp(`<html lang="${l}"${l === 'ar' ? ' dir="rtl"' : ''}`), l);
      assert.match(html, new RegExp(`rel="canonical" href="[^"]*${canon}"`), l);
      for (const other of langs) assert.match(html, new RegExp(`rel="alternate" hreflang="${other}" href="[^"]*/old-fonts${other === 'en' ? '' : `/${other}`}"`), `${l} names ${other}`);
      assert.equal(html.match(/aria-current="page"/g)?.length, ['hi', 'mr', 'en'].includes(l) ? 2 : 1, `${l} is marked where it is listed`);
      assert.equal(dataOf(html).lang, l);
      assert.match(map, new RegExp(`<loc>[^<]*${canon}</loc>`), l);
    }
    // the bare address speaks the visitor's language, and tells search that page's own address
    assert.match(await get('/old-fonts', 'mr-IN,mr;q=0.9,en;q=0.8'), /<html lang="mr"[\s\S]*rel="canonical" href="[^"]*\/old-fonts\/mr"/);
    assert.equal((await fetch(`${server.base}/old-fonts/xx`)).status, 404);
  } finally {
    await server.close();
  }
});

/** What a visitor or a search engine is told of: every language the page or the sitemap names. */
async function told(base: string) {
  const at = async (p: string, headers: Record<string, string> = {}) => (await fetch(base + p, { headers })).text();
  const html = await at('/old-fonts/en'), all = (re: RegExp, s = html) => [...new Set([...s.matchAll(re)].map((m) => m[1]!))].sort();
  return {
    menu: all(/<a href="\/old-fonts\/([\w-]+)"/g),
    alternates: all(/rel="alternate" hreflang="([\w-]+)"/g).filter((l) => l !== 'x-default'),
    sitemap: ['en', ...all(/<loc>[^<]*\/old-fonts\/([\w-]+)<\/loc>/g, await at('/sitemap.xml'))].sort(),
  };
}

test('/old-fonts: open in English, Hindi and Marathi; a parked language is named nowhere, chosen by nothing, and its address leads to the English page', async () => {
  const server = await startTestServer(await createTestDb());
  try {
    const open = ['en', 'hi', 'mr'], parked = siteStrings().langsOf(OLD_FONTS_FEATURES).filter((l) => !open.includes(l));
    assert.deepEqual([...oldFontsLangs()].sort(), open);
    assert.equal(parked.length, 12, 'the parked translations are kept');
    assert.deepEqual(await told(server.base), { menu: open, alternates: open, sitemap: open });
    for (const l of parked) {
      const r = await fetch(`${server.base}/old-fonts/${l}`, { redirect: 'manual' });
      assert.equal(r.status, 302, `${l}: for now, not for good`);
      assert.equal(r.headers.get('location'), '/old-fonts/en', l);
      // by the browser's language, by ?lang=, by the language chosen in the studio
      for (const [p, headers] of [['/old-fonts', { 'accept-language': l }], [`/old-fonts?lang=${l}`, {}], ['/old-fonts', { cookie: `beuk.uiLang.v1=${l}` }]] as const) {
        assert.match(await (await fetch(server.base + p, { headers })).text(), /<html lang="en"/, `${l} ${p}`);
      }
    }
    // a visitor who reads a parked language first and Hindi next gets Hindi
    assert.match(await (await fetch(`${server.base}/old-fonts`, { headers: { 'accept-language': 'de,hi;q=0.8,en;q=0.5' } })).text(), /<html lang="hi"/);
    // nor does any page of the site link one
    const files = ['client', 'content', 'src'].flatMap((d) => readdirSync(path.join(root, d), { recursive: true, encoding: 'utf8' }).map((f) => path.join(d, f)));
    for (const f of files.filter((n) => /\.(html|js|md|ts)$/.test(n) && !n.startsWith(path.join('client', 'next')))) {
      for (const m of read(f).matchAll(/["'(]\/old-fonts\/([a-z]{2}(?:-\w+)?)(?=["')?#])/g)) assert.ok(open.includes(m[1]!), `${f} links ${m[0]}`);
    }
  } finally {
    await server.close();
  }
});

test('/old-fonts: one entry in one list opens a parked language everywhere', async () => {
  const server = await startTestServer(await createTestDb());
  OLD_FONTS_OPEN.push('ar');
  try {
    const open = ['ar', 'en', 'hi', 'mr'];
    assert.deepEqual(await told(server.base), { menu: open, alternates: open, sitemap: open });
    const r = await fetch(`${server.base}/old-fonts/ar`, { redirect: 'manual' });
    assert.equal(r.status, 200);
    assert.match(await r.text(), /<html lang="ar" dir="rtl"[\s\S]*rel="canonical" href="[^"]*\/old-fonts\/ar"/);
    assert.match(await (await fetch(`${server.base}/old-fonts`, { headers: { 'accept-language': 'ar' } })).text(), /<html lang="ar"/);
  } finally {
    OLD_FONTS_OPEN.pop();
    await server.close();
  }
});

test('/old-fonts: no translation changes a number, a placeholder, or the names people search for', () => {
  const { strings } = SITE_FILES.find((s) => s.feature === 'oldfonts')!;
  const numbers = (s: string) => [...s.matchAll(/\d+[.,]\d+/g)].map((m) => m[0].replace(',', '.')).sort();
  for (const [lang, pack] of Object.entries(strings)) {
    for (const k of ['oldfonts.ask.good.p', 'oldfonts.footline', 'oldfonts.app.credit']) assert.deepEqual(numbers(pack[k]!), numbers(strings.en![k]!), `${lang} ${k}`);
    for (const word of ['Shree-Lipi', 'Kruti Dev', 'DV-TTSurekh', 'PDF', '.docx']) assert.ok(pack['oldfonts.ask.fonts.p']!.includes(word), `${lang} names ${word}`);
    assert.ok(pack['oldfonts.app.missing']!.includes('[…]'), lang);
  }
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

test('/old-fonts: the page keeps a book where the studio looks for it, for as long as the studio does', () => {
  const page = read('client', 'old-fonts', 'old-fonts.js'), studio = read('studio', 'src', 'import', 'bring.ts');
  const m = /BRING_DB = '([^']+)', BRING_STORE = '([^']+)', BRING_KEY = '([^']+)'/.exec(studio)!, day = /BRING_DAY = ([\d_]+)/.exec(studio)![1]!;
  assert.ok(page.includes(`{ db: '${m[1]}', store: '${m[2]}', line: '${m[3]}', day: ${day} }`));
  assert.ok(page.includes("'/studio?signup&then=bring'"));
});
