import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import type { Request, Response } from 'express';
import {
  acceptedTags,
  escAttr,
  escText,
  htmlLangAttrs,
  jsString,
  matchLang,
  pickLang,
  RTL_LANGS,
  setSiteStrings,
  SiteStrings,
  SITE_FILES,
  siteStrings,
  translate as serverTranslate,
  tText,
  UI_LANG_COOKIE,
  type SiteFile,
  type Tables,
} from '../src/i18n/server.js';
import { translate as studioTranslate } from '../studio/src/i18n/translate.js';
import { createTestDb, startTestServer } from './helpers.js';

/* BEUK:site-strings — the server pages' strings (src/i18n/site/*.json) and
   their t() (src/i18n/server.ts):
   - t() gives the studio's t() answer on the same inputs (it is a port);
   - the files are whole: every key in one file, namespaced, none shared
     with the studio's keys, every key the code names present, none unused;
     a translation (none yet) keeps the keys, placeholders and tags;
   - pickLang chooses ?lang= (sticky), the beuk.uiLang.v1 cookie,
     Accept-Language, English — among the languages a page's features carry
     in full. Only English exists, so this is proven with a FAKE second
     language: fixture strings made here from the real English ("[fr] …",
     "[ar] …"), never shipped, and a half-done "de" that must not count. */

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');

/* ------------------------------------------------ t(): the studio's semantics */

const TABLES: Tables = {
  packs: {
    en: { plain: 'Export', named: 'Hello {name}, {n} left', words: '{n} word', wordsPlural: '{n} words', onlyEn: 'English only', lessons: '{n} lessons', pages: '~{n} page', pagesPlural: '~{n} pages' },
    pl: { plain: 'Eksport', named: 'Cześć {name}, zostało {n}', words: '{n} słowo', wordsPlural: '{n} słowa', lessons: '{n} lekcji', pages: '~{n} strona', pagesPlural: '~{n} strony' },
    ru: { plain: 'Экспорт', words: '{n} слово', wordsPlural: '{n} слов' },
    ar: { plain: 'تصدير', words: '{n} كلمة', wordsPlural: '{n} كلمات' },
  },
  pluralForms: {
    pl: { words: { many: '{n} słów' }, pages: { many: '~{n} stron' } },
    ru: { words: { few: '{n} слова' } },
    ar: { words: { two: 'كلمتان', few: '{n} كلمات', zero: 'لا كلمات' } },
  },
};
const CASES: [string, Record<string, unknown> | undefined][] = [
  ['plain', undefined],
  ['named', { name: 'Ada', n: 3 }],
  ['named', { name: 'Ada' }],
  ['named', undefined],
  ['named', { name: '{n}', n: 2 }],
  ['words', { n: 1 }],
  ['words', { n: 0 }],
  ['words', { n: 5 }],
  ['words', { n: '1,234' }],
  ['words', { count: 1, n: 1 }],
  ['words', { count: 2, n: 2 }],
  ['words', { count: 3, n: 3 }],
  ['words', { count: 5, n: '5' }],
  ['words', { count: 22, n: 22 }],
  ['words', { count: 0, n: 0 }],
  ['words', { count: 1.5, n: 1.5 }],
  ['pages', { count: 12, n: 12 }],
  ['pages', { n: 2 }],
  ['lessons', { count: 1, n: 1 }],
  ['lessons', { count: 7, n: 7 }],
  ['onlyEn', { n: 2 }],
  ['no.such.key', { n: 2 }],
  ['no.such.key', { count: 2 }],
];

test("t(): the server's translate answers as the studio's translate does, on every case and language", () => {
  let n = 0;
  for (const lang of ['en', 'pl', 'ru', 'ar', 'xx', '']) {
    for (const [key, params] of CASES) {
      assert.equal(serverTranslate(TABLES, lang, key, params), studioTranslate(TABLES as never, lang, key, params), `${lang} ${key} ${JSON.stringify(params)}`);
      n++;
    }
  }
  // And on the real site packs, every key.
  const real = siteStrings().tables;
  for (const key of Object.keys(real.packs.en)) {
    for (const params of [undefined, { count: 1, n: '1' }, { count: 7, n: '7' }, { n: 2, name: 'A', email: 'a@b' }]) {
      assert.equal(serverTranslate(real, 'en', key, params), studioTranslate(real as never, 'en', key, params), key);
      n++;
    }
  }
  assert.ok(n > 500, `${n} cases`);
  // The rules themselves, spelled out once.
  assert.equal(serverTranslate(TABLES, 'pl', 'words', { count: 5, n: 5 }), '5 słów');
  assert.equal(serverTranslate(TABLES, 'pl', 'onlyEn'), 'English only', 'English is the fallback');
  assert.equal(serverTranslate(TABLES, 'pl', 'no.such.key'), 'no.such.key', 'a key found nowhere is the key');
  assert.equal(serverTranslate(TABLES, 'en', 'named', { name: 'Ada' }), 'Hello Ada, {n} left', 'a placeholder with no value stays as written');
});

test('the server t() is a port: its translate function is the studio file\'s, line for line', () => {
  const body = (src: string) => src.slice(src.indexOf('const pluralRules'), src.indexOf('return String(s).replace'));
  assert.equal(body(read('src', 'i18n', 'server.ts')), body(read('studio', 'src', 'i18n', 'translate.ts')));
});

test('writing strings into a page: escText, escAttr, jsString and tText', () => {
  assert.equal(escText(`a & b < c > d "e" 'f'`), `a &amp; b &lt; c &gt; d "e" 'f'`);
  assert.equal(escAttr(`a & "b" 'c'`), `a &amp; &quot;b&quot; 'c'`);
  assert.equal(jsString('Add their name.'), "'Add their name.'");
  assert.equal(jsString(`it's \\ </script>\n`), "'it\\'s \\\\ \\x3c/script>\\n'");
  const sep = String.fromCharCode(0x2028);
  assert.equal(jsString(sep), "'\\u2028'");
  // tText: the line's text escaped as text, each value with the escaper given (here a full one).
  const full = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  const prev = setSiteStrings(new SiteStrings([{ feature: 'x', strings: { en: { 'x.a': "It's {who} & co", 'x.n': '{n} day', 'x.nPlural': '{n} days' } } }]));
  try {
    assert.equal(tText('en', 'x.a', { who: `<O'Brien>` }, full), 'It\'s &lt;O&#39;Brien&gt; &amp; co');
    assert.equal(tText('en', 'x.n', { count: 1, n: 1 }), '1 day');
    assert.equal(tText('en', 'x.n', { count: 1234, n: '1,234' }), '1,234 days');
  } finally {
    setSiteStrings(prev);
  }
});

/* ------------------------------------------------ the files */

const SITE_DIR = path.join(root, 'src', 'i18n', 'site');
const PREFIX: Record<string, string> = {
  site: 'site.', account: 'account.', email: 'email.layout.', 'email-invite': 'email.invite.', invite: 'invite.',
  help: 'help.', legal: 'legal.', oauth: 'oauth.', reader: 'reader.', school: 'school.', blog: 'blog.', grade: 'grade.', oldfonts: 'oldfonts.', door: 'door.', arispage: 'arispage.',
};
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const tags = (s: string) => [...s.matchAll(/<\/?([a-z][a-z0-9]*)\b[^>]*>/gi)].map((m) => m[0].startsWith('</') ? `/${m[1]}` : m[1]).sort();

/** What is wrong with these site files, for the checks below and for any translation that arrives later. */
function problems(files: readonly SiteFile[]): string[] {
  const out: string[] = [];
  const seen = new Map<string, string>();
  for (const f of files) {
    const en = f.strings.en ?? {};
    if (!Object.keys(en).length) out.push(`${f.feature}: no English strings`);
    for (const [k, v] of Object.entries(en)) {
      if (seen.has(k)) out.push(`${k}: in ${seen.get(k)} and ${f.feature}`);
      seen.set(k, f.feature);
      if (!v.trim()) out.push(`${k}: empty`);
      if (k.endsWith('Plural') && !(k.slice(0, -6) in en)) out.push(`${k}: a Plural twin with no base key`);
      if (!k.endsWith('Html') && /<[a-z/!]|&[a-z#][a-z0-9]*;/i.test(v)) out.push(`${k}: holds markup, so its key must end in Html`);
    }
    for (const [lang, pack] of Object.entries(f.strings)) {
      if (lang === 'en') continue;
      for (const [k, v] of Object.entries(pack)) {
        if (!(k in en)) { out.push(`${f.feature} ${lang}: ${k} is not an English key`); continue; }
        if (typeof v !== 'string' || !v.trim()) { out.push(`${f.feature} ${lang}: ${k} is empty`); continue; }
        if (placeholders(v).join() !== placeholders(en[k]!).join()) out.push(`${f.feature} ${lang}: ${k} has {${placeholders(v)}}, English {${placeholders(en[k]!)}}`);
        if (k.endsWith('Html') && tags(v).join() !== tags(en[k]!).join()) out.push(`${f.feature} ${lang}: ${k} has tags ${tags(v)}, English ${tags(en[k]!)}`);
      }
    }
    for (const [lang, forms] of Object.entries(f.plurals ?? {})) for (const k of Object.keys(forms)) if (!(k in en)) out.push(`${f.feature} plurals ${lang}: ${k} is not an English key`);
    for (const k of Object.keys(f.notes ?? {})) if (!(k in en)) out.push(`${f.feature} notes: ${k} is not an English key`);
  }
  return out;
}

test('site strings: one file per feature, all of them loaded, keys namespaced and whole', () => {
  const onDisk = readdirSync(SITE_DIR).filter((f) => f.endsWith('.json')).sort();
  assert.deepEqual(SITE_FILES.map((f) => `${f.feature}.json`).sort(), onDisk, 'src/i18n/server.ts imports every file in src/i18n/site, and only those');
  for (const name of onDisk) {
    const f = JSON.parse(read('src', 'i18n', 'site', name)) as SiteFile;
    assert.equal(`${f.feature}.json`, name, `${name}: "feature" is the file's name`);
    assert.deepEqual(Object.keys(f).filter((k) => !['feature', 'strings', 'plurals', 'notes'].includes(k)), [], `${name}: only feature, strings, plurals and notes`);
    const prefix = PREFIX[f.feature];
    assert.ok(prefix, `${f.feature}: give it its key prefix here`);
    for (const k of Object.keys(f.strings.en)) {
      assert.ok(k.startsWith(prefix), `${name}: ${k} starts with ${prefix}`);
      assert.match(k, /^[a-z]+(\.[A-Za-z0-9]+)+$/, `${name}: ${k} is dotted camelCase, like the studio's keys`);
    }
  }
  assert.deepEqual(problems(SITE_FILES), []);
});

test('site strings: no key is also a studio key (the two tables are translated side by side)', () => {
  const studio = new Set<string>();
  for (const name of readdirSync(path.join(root, 'src', 'i18n', 'strings')).filter((f) => f.endsWith('.json'))) {
    const j = JSON.parse(read('src', 'i18n', 'strings', name)) as { strings?: Record<string, Record<string, string>> };
    for (const k of Object.keys(j.strings?.en ?? {})) studio.add(k);
  }
  assert.ok(studio.size > 1000, `${studio.size} studio keys read`);
  assert.deepEqual(Object.keys(siteStrings().tables.packs.en).filter((k) => studio.has(k)), []);
});

/** Every .ts file under src/. */
function tsFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = path.join(dir, n);
    return statSync(p).isDirectory() ? tsFiles(p) : n.endsWith('.ts') ? [p] : [];
  });
}
/* Keys the code builds from a family name and an id (help.category.<id>, …): each family is listed, with the
   file that builds it, so a key of it counts as used. */
const FAMILIES: [string, string][] = [
  ['help.category.', 'src/help/render.ts'], ['help.group.', 'src/help/render.ts'], ['help.status.k.', 'src/help/render.ts'], ['help.severity.', 'src/help/render.ts'],
  ['school.level.', 'src/school/render.ts'], ['school.stage.', 'src/school/render.ts'], ['school.fmt.', 'src/school/render.ts'], ['legal.description.', 'src/legal/render.ts'],
  ['grade.app.', 'src/routes/grade-page.ts'], ['arispage.app.', 'src/routes/aris-page.ts'],
  ['oldfonts.app.', 'src/routes/old-fonts-page.ts'], ['oldfonts.nav.', 'src/routes/old-fonts-page.ts'],
];

test('site strings: every key the code names exists in English, and every English key is used', () => {
  const src = tsFiles(path.join(root, 'src')).map((f) => readFileSync(f, 'utf8')).join('\n');
  const en = siteStrings().tables.packs.en;
  const named = new Set<string>();
  for (const m of src.matchAll(/['`]((?:site|account|email|invite|help|legal|oauth|reader|school|blog|grade|oldfonts|door|arispage)\.[A-Za-z0-9_.-]+)['`]/g)) {
    // Not string keys: file names (help.css), other modules' email.* names, and Housekeeping's self-check ids (dashed).
    if (/^[a-z]+\.(ts|js|json|css|html)$/.test(m[1]) || m[1].includes('-') || (m[1].startsWith('email.') && !m[1].startsWith('email.layout.') && !m[1].startsWith('email.invite.'))) continue;
    named.add(m[1]);
  }
  const missing = [...named].filter((k) => !(k in en) && !FAMILIES.some(([f]) => k === f));
  assert.deepEqual(missing, [], 'keys the code names that src/i18n/site does not have');
  for (const [family, file] of FAMILIES) assert.ok(read(...file.split('/')).includes(`'${family}`) || read(...file.split('/')).includes(`\`${family}`), `${file} builds ${family}…`);
  const unused = Object.keys(en).filter((k) => {
    const base = k.endsWith('Plural') ? k.slice(0, -6) : k;
    return !named.has(base) && !FAMILIES.some(([f]) => base.startsWith(f));
  });
  assert.deepEqual(unused, [], 'English keys no code reads');
});

test('site strings: the right-to-left languages are the book languages the studio marks rtl', () => {
  const html = read('client', 'index.html');
  const packs = /const LANG_PACKS = \{([\s\S]*?)\n {6}\};/.exec(html)?.[1] ?? '';
  const rtl = [...packs.matchAll(/^\s+"([A-Za-z-]+)":\s+\{[^\n]*\brtl: true/gm)].map((m) => m[1]).sort();
  assert.ok(rtl.length >= 1, 'LANG_PACKS read');
  assert.deepEqual([...RTL_LANGS].sort(), rtl);
  assert.equal(htmlLangAttrs('en'), 'lang="en"');
  assert.equal(htmlLangAttrs('ar'), 'lang="ar" dir="rtl"');
  assert.equal(htmlLangAttrs('fa-IR'), 'lang="fa-IR" dir="rtl"');
  assert.equal(htmlLangAttrs('"><script>'), 'lang="en"', 'never writes a tag it did not check');
});

/* ------------------------------------------------ choosing the language, with a fake second language */

/** The real files, plus fake translations made from their English: fr and ar complete for site and account,
 *  ar complete for reader, de only half done for account. Fake: never shipped, only to prove the mechanism. */
function fakeStrings(): SiteStrings {
  const files = SITE_FILES.map((f) => structuredClone(f) as SiteFile);
  const fake = (f: SiteFile, lang: string, keep: (i: number) => boolean = () => true) => {
    f.strings[lang] = Object.fromEntries(Object.entries(f.strings.en).filter((_e, i) => keep(i)).map(([k, v]) => [k, k.endsWith('Html') ? v : `[${lang}] ${v}`]));
  };
  for (const f of files) {
    if (f.feature === 'site' || f.feature === 'account') {
      fake(f, 'fr');
      fake(f, 'ar');
    }
    if (f.feature === 'reader') fake(f, 'ar');
    if (f.feature === 'account') fake(f, 'de', (i) => i % 2 === 0);
  }
  return new SiteStrings(files);
}

type FakeRes = { cookies: [string, string, Record<string, unknown>][]; varies: string[] };
function fakeReqRes(opts: { query?: Record<string, unknown>; cookie?: string; acceptLanguage?: string }): { req: Request; res: Response; seen: FakeRes } {
  const seen: FakeRes = { cookies: [], varies: [] };
  const req = { query: opts.query ?? {}, headers: { cookie: opts.cookie, 'accept-language': opts.acceptLanguage } } as unknown as Request;
  const res = {
    cookie(name: string, value: string, o: Record<string, unknown>) {
      seen.cookies.push([name, value, o]);
      return res;
    },
    vary(h: string) {
      seen.varies.push(h);
      return res;
    },
  } as unknown as Response;
  return { req, res, seen };
}

test('pickLang: English for everyone while English is the only language (today)', () => {
  for (const o of [{ query: { lang: 'fr' } }, { cookie: `${UI_LANG_COOKIE}=ar` }, { acceptLanguage: 'de-DE,de;q=0.9' }, {}]) {
    const { req, res, seen } = fakeReqRes(o);
    assert.deepEqual(pickLang(req, res, ['site', 'account']), { lang: 'en', dir: 'ltr' });
    assert.deepEqual(seen.varies, [], 'no Vary while a page has one language');
    assert.deepEqual(seen.cookies, [], '?lang=fr names no language any page has: nothing is made sticky');
  }
  // No language cookie at all while English is the only language: the privacy page names every cookie Beuk sets
  // (beuk_session, beuk_reader), and this one would have nothing to choose between. It starts with the first translation.
  const { req, res, seen } = fakeReqRes({ query: { lang: 'en' } });
  assert.equal(pickLang(req, res, ['site']).lang, 'en');
  assert.deepEqual(seen.cookies, [], '?lang=en sets no cookie while English is the only language');
});

test('pickLang with a fake second language: ?lang= (sticky), then the cookie, then Accept-Language, then English', () => {
  const prev = setSiteStrings(fakeStrings());
  try {
    const pick = (features: string[], o: Parameters<typeof fakeReqRes>[0], secure = false) => {
      const { req, res, seen } = fakeReqRes(o);
      return { ...pickLang(req, res, features, { secure }), seen };
    };
    const page = ['site', 'account'];
    assert.deepEqual(siteStrings().langsOf(page).sort(), ['ar', 'en', 'fr'], 'de is half done: it does not count');
    assert.deepEqual(siteStrings().langsOf(['site', 'help']), ['en'], 'help has no fr: a page is only as translated as all its features');

    // 1. ?lang= wins, and sticks.
    const q = pick(page, { query: { lang: 'FR' }, cookie: `${UI_LANG_COOKIE}=ar`, acceptLanguage: 'ar' }, true);
    assert.equal(q.lang, 'fr');
    assert.equal(q.seen.cookies.length, 1);
    const [name, value, o] = q.seen.cookies[0]!;
    assert.equal(name, UI_LANG_COOKIE);
    assert.equal(value, 'fr');
    assert.deepEqual(o, { path: '/', sameSite: 'lax', secure: true, maxAge: 365 * 86_400_000, httpOnly: false });
    assert.deepEqual(q.seen.varies, ['Accept-Language', 'Cookie']);
    // ?lang= naming a language this page lacks: still sticky (another page has it), this page falls through.
    const help = pick(['site', 'help'], { query: { lang: 'fr' } });
    assert.equal(help.lang, 'en');
    assert.deepEqual(help.seen.cookies.map((c) => c[1]), ['fr']);
    assert.deepEqual(help.seen.varies, [], 'help has one language');
    // ?lang= naming no language at all: not sticky, falls through to the cookie.
    const junk = pick(page, { query: { lang: 'xx' }, cookie: `${UI_LANG_COOKIE}=ar` });
    assert.equal(junk.lang, 'ar');
    assert.deepEqual(junk.seen.cookies, []);
    assert.deepEqual(pick(page, { query: { lang: ['fr', 'ar'] } }).lang, 'en', 'a repeated ?lang= is ignored');
    assert.equal(pick(page, { query: { lang: 'de' } }).lang, 'en', 'the half-done language is never shown');

    // 2. The cookie.
    const c = pick(page, { cookie: `beuk_session=x; ${UI_LANG_COOKIE}=ar`, acceptLanguage: 'fr' });
    assert.deepEqual([c.lang, c.dir], ['ar', 'rtl']);
    assert.deepEqual(c.seen.cookies, [], 'the cookie is read, not written again');
    assert.equal(pick(page, { cookie: `${UI_LANG_COOKIE}=de`, acceptLanguage: 'fr' }).lang, 'fr', 'a cookie for a language this page lacks: on to Accept-Language');
    assert.equal(pick(page, { cookie: `${UI_LANG_COOKIE}=%E0%A4` }).lang, 'en', 'a broken cookie is ignored');

    // 3. Accept-Language: best supported match, by weight then order.
    assert.equal(pick(page, { acceptLanguage: 'de-DE,de;q=0.9,fr;q=0.8,ar;q=0.7' }).lang, 'fr');
    assert.equal(pick(page, { acceptLanguage: 'ar;q=0.5, fr-CA;q=0.9' }).lang, 'fr', 'fr-CA matches fr');
    assert.equal(pick(page, { acceptLanguage: 'fr;q=0, ar' }).lang, 'ar', 'q=0 means not wanted');
    assert.equal(pick(page, { acceptLanguage: 'zh-TW, ja, *' }).lang, 'en');
    // 4. English.
    assert.deepEqual(pick(page, {}).lang, 'en');
  } finally {
    setSiteStrings(prev);
  }
});

test('matchLang and acceptedTags', () => {
  assert.equal(matchLang('zh-TW', ['en', 'zh-Hans']), 'zh-Hans', 'any Chinese tag is zh-Hans, as the studio reads it');
  assert.equal(matchLang('ZH-hans', ['en', 'zh-Hans']), 'zh-Hans');
  assert.equal(matchLang('pt_BR', ['en', 'pt']), 'pt');
  assert.equal(matchLang('en-GB', ['en']), 'en');
  assert.equal(matchLang('x"y', ['en']), null);
  assert.deepEqual(acceptedTags('da, en-gb;q=0.8, en;q=0.7, *;q=0.1, fr;q=0'), ['da', 'en-gb', 'en']);
  assert.deepEqual(acceptedTags(undefined), []);
});

/* ------------------------------------------------ the same, through the real app */

describe('the app with a fake second language', () => {
  let server: Awaited<ReturnType<typeof startTestServer>>;
  let restore: SiteStrings;
  before(async () => {
    restore = setSiteStrings(fakeStrings());
    server = await startTestServer(await createTestDb());
  });
  after(async () => {
    await server.close();
    setSiteStrings(restore);
  });
  const get = async (p: string, headers: Record<string, string> = {}) => {
    const r = await fetch(`${server.base}${p}`, { headers: { accept: 'text/html', ...headers }, redirect: 'manual' });
    return { status: r.status, html: await r.text(), cookies: r.headers.getSetCookie?.() ?? [], vary: r.headers.get('vary') ?? '' };
  };

  test('the app with a fake second language: the account page, the 404 page and Help each choose as pickLang says', async () => {
    const fr = await get('/account?lang=fr');
    assert.equal(fr.status, 200);
    assert.match(fr.html, /^<!doctype html>\n<html lang="fr">/);
    assert.match(fr.html, /<title>\[fr\] Your account — Beuk<\/title>/);
    assert.match(fr.html, /<a href="\/features">\[fr\] Features<\/a>/, 'the site chrome follows');
    assert.ok(fr.cookies.some((c) => c.startsWith(`${UI_LANG_COOKIE}=fr;`) && /Path=\//.test(c) && /SameSite=Lax/i.test(c) && !/HttpOnly/i.test(c)), fr.cookies.join(' | '));
    assert.match(fr.vary, /Accept-Language/);
    assert.match(fr.vary, /Cookie/);

    const sticky = await get('/account', { cookie: `${UI_LANG_COOKIE}=fr` });
    assert.match(sticky.html, /<html lang="fr">/, 'the cookie carries it to the next page');

    const ar = await get('/account', { 'accept-language': 'ar-EG,ar;q=0.9,en;q=0.5' });
    assert.match(ar.html, /<html lang="ar" dir="rtl">/);
    assert.match(ar.html, /\[ar\] Sign in to see your shelf/);

    const none = await get('/nothing-here', { 'accept-language': 'fr' });
    assert.equal(none.status, 404);
    assert.match(none.html, /<html lang="fr">/);
    assert.match(none.html, /<h1>\[fr\] That page isn't on the shelf<\/h1>/);

    const help = await get('/help/', { cookie: `${UI_LANG_COOKIE}=fr`, 'accept-language': 'fr' });
    assert.equal(help.status, 200);
    assert.match(help.html, /<html lang="en">/, 'Help has no fr: English, not half French');
    assert.doesNotMatch(help.html, /\[fr\]/);
    assert.doesNotMatch(help.vary, /Accept-Language/);

    const english = await get('/account', { 'accept-language': 'de' });
    assert.match(english.html, /<html lang="en">/, 'the half-done de is never shown');
    assert.doesNotMatch(english.html, /\[de\]/);
  });

  test('the app with a fake second language: a closed reading copy speaks the reader\'s language', async () => {
    const r = await get('/read/no-such-token-0123456789', { 'accept-language': 'ar' });
    assert.equal(r.status, 404);
    assert.match(r.html, /<html lang="ar" dir="rtl">/);
    assert.match(r.html, /\[ar\] We couldn’t find this reading copy/);
  });
});
