// BEUK:scriptfonts — the book's script faces: Amiri (Arabic script) and
// Noto Serif Devanagari (Hindi), self-hosted for the preview, installed in
// the print renderer, embedded in an EPUB that needs them. Every file is
// on disk with the sha256 MANIFEST.tsv records, its SIL OFL 1.1 licence
// beside it, and the renderer lock pins the same bytes.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { loadEpubClosure } from '../src/book/epub/closure.js';
import { epubState } from '../src/book/epub/state.js';
import { readBook } from '../src/book/read.js';
import { SELF_CHECK_CASES } from '../src/housekeeping/registry.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FONTS = path.join(ROOT, 'client', 'assets', 'fonts');
const GF_COMMIT = 'e7db6ca603fd4862010383ff17ffd6cc4ffac1c0';
const sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');

/** The faces in the default script stack, in its order after the first two (Amiri, Devanagari as listed here). */
const STACK_FACES = [
  {
    family: 'Amiri',
    dir: 'amiri',
    script: 'arabic',
    // regular + bold TrueType for the EPUB; the renderer also has the slanted styles
    epub: ['Amiri-normal-400.ttf', 'Amiri-normal-700.ttf'],
    lock: ['Amiri-italic-400.ttf', 'Amiri-italic-700.ttf', 'Amiri-normal-400.ttf', 'Amiri-normal-700.ttf'],
    webFaces: ['italic 400', 'italic 700', 'normal 400', 'normal 700'],
    sample: 0x0627, // ARABIC LETTER ALEF
  },
  {
    family: 'Noto Serif Devanagari',
    dir: 'notoserifdevanagari',
    script: 'devanagari',
    epub: ['Noto_Serif_Devanagari-normal-400.ttf', 'Noto_Serif_Devanagari-normal-700.ttf'],
    lock: [
      'Noto_Serif_Devanagari-normal-400.ttf',
      'Noto_Serif_Devanagari-normal-500.ttf',
      'Noto_Serif_Devanagari-normal-600.ttf',
      'Noto_Serif_Devanagari-normal-700.ttf',
    ],
    webFaces: ['normal 400', 'normal 500', 'normal 600', 'normal 700'],
    sample: 0x0915, // DEVANAGARI LETTER KA
  },
  // The Indic script faces (V, 2026-11-28): vendored as Noto Serif
  // Devanagari is — the script subset for the preview, 400–700 for the
  // renderer, regular and bold TrueType for the EPUB; no italic.
  ...([
    ['Noto Serif Bengali', 'bengali', 0x0995], // BENGALI LETTER KA
    ['Noto Serif Tamil', 'tamil', 0x0b95], // TAMIL LETTER KA
    ['Noto Serif Telugu', 'telugu', 0x0c15], // TELUGU LETTER KA
    ['Noto Serif Gujarati', 'gujarati', 0x0a95], // GUJARATI LETTER KA
    ['Noto Serif Kannada', 'kannada', 0x0c95], // KANNADA LETTER KA
    ['Noto Serif Oriya', 'oriya', 0x0b15], // ORIYA LETTER KA
    ['Noto Serif Malayalam', 'malayalam', 0x0d15], // MALAYALAM LETTER KA
    ['Noto Serif Gurmukhi', 'gurmukhi', 0x0a15], // GURMUKHI LETTER KA
  ] as const).map(([family, script, sample]) => {
    const file = (w: number) => `${family.replace(/ /g, '_')}-normal-${w}.ttf`;
    return {
      family,
      dir: family.toLowerCase().replace(/[^a-z0-9]/g, ''),
      script,
      epub: [file(400), file(700)],
      lock: [400, 500, 600, 700].map(file),
      webFaces: ['normal 400', 'normal 500', 'normal 600', 'normal 700'],
      sample,
    };
  }),
];
/* Noto Nastaliq Urdu (V, 2026-11-28): Urdu's own face, chosen by the book's LANGUAGE (ur), not by its letters —
   Arabic and Persian share the script and stay on Amiri. Not in the default stack: only an Urdu book names it. */
const NASTALIQ = {
  family: 'Noto Nastaliq Urdu',
  dir: 'notonastaliqurdu',
  script: 'arabic',
  epub: ['Noto_Nastaliq_Urdu-normal-400.ttf', 'Noto_Nastaliq_Urdu-normal-700.ttf'],
  lock: [400, 500, 600, 700].map((w) => `Noto_Nastaliq_Urdu-normal-${w}.ttf`),
  webFaces: ['normal 400', 'normal 500', 'normal 600', 'normal 700'],
  sample: 0x06a9, // ARABIC LETTER KEHEH (Urdu kaf)
};
/* Meetei Mayek and Ol Chiki (BEUK:nineindic, V, 2026-12-25): each script is one book language's, so its face is chosen by
   the LANGUAGE too, and only that language's book names it. Google Fonts has no serif for either: Noto Sans. */
const OWN_LANG_FACES = ([
  ['Noto Sans Meetei Mayek', 'meetei-mayek', 0xabc0], // MEETEI MAYEK LETTER KOK
  ['Noto Sans Ol Chiki', 'ol-chiki', 0x1c5a], // OL CHIKI LETTER LA
] as const).map(([family, script, sample]) => ({
  family, dir: family.toLowerCase().replace(/[^a-z0-9]/g, ''), script, sample,
  epub: [400, 700].map((w) => `${family.replace(/ /g, '_')}-normal-${w}.ttf`),
  lock: [400, 500, 600, 700].map((w) => `${family.replace(/ /g, '_')}-normal-${w}.ttf`),
  webFaces: ['normal 400', 'normal 500', 'normal 600', 'normal 700'],
}));
const BY_LANGUAGE = ['aran', 'mtei', 'olck'];
const FACES = [...STACK_FACES, NASTALIQ, ...OWN_LANG_FACES];

type Row = { family: string; file: string; bytes: number; sha256: string; source: string; note: string };
const manifest = (): Row[] =>
  readFileSync(path.join(FONTS, 'MANIFEST.tsv'), 'utf8')
    .trim()
    .split('\n')
    .slice(1)
    .map((l) => l.split('\t'))
    .map(([family, file, bytes, sha256, source, note]) => ({ family, file, bytes: Number(bytes), sha256, source, note: note || '' }));
type LockLine = { sha256: string; dest: string; url: string };
const lockLines = (): LockLine[] =>
  readFileSync(path.join(ROOT, 'deploy', 'renderer', 'fonts.lock'), 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const m = /^([0-9a-f]{64}) {2}([a-z0-9]+\/[A-Za-z0-9_.-]+) {2}(\S+)$/.exec(l);
      assert.ok(m, `fonts.lock line reads: ${l}`);
      return { sha256: m[1], dest: m[2], url: m[3] };
    });

/** unicode-range → [lo, hi] pairs */
function ranges(r: string): Array<[number, number]> {
  return r.split(',').map((p) => {
    const [a, b] = p.trim().replace(/^U\+/i, '').split('-');
    return [parseInt(a, 16), parseInt(b ?? a, 16)] as [number, number];
  });
}

test('every script-face file is on disk with the size and sha256 MANIFEST.tsv records, from Google Fonts / google-fonts at the pinned commit', () => {
  const rows = manifest();
  for (const F of FACES) {
    const mine = rows.filter((r) => r.family === F.family);
    const files = mine.map((r) => r.file).sort();
    assert.ok(files.includes(`${F.dir}/OFL.txt`), `${F.family}: OFL.txt row`);
    for (const t of F.epub) assert.ok(files.includes(`${F.dir}/${t}`), `${F.family}: ${t} row`);
    assert.ok(files.some((f) => f.endsWith('.woff2')), `${F.family}: web rows`);
    for (const r of mine) {
      const body = readFileSync(path.join(FONTS, r.file));
      assert.equal(body.length, r.bytes, `${r.file} size`);
      assert.equal(sha(body), r.sha256, `${r.file} sha256`);
      if (r.file.endsWith('.woff2')) {
        assert.equal(body.subarray(0, 4).toString('latin1'), 'wOF2', `${r.file} is WOFF2`);
        assert.match(r.source, new RegExp(`^https://fonts\\.gstatic\\.com/s/${F.dir}/v\\d+/`), `${r.file} source`);
      } else if (r.file.endsWith('.ttf')) {
        assert.equal(body.subarray(0, 4).toString('hex'), '00010000', `${r.file} is TrueType`);
        assert.match(r.source, new RegExp(`^https://fonts\\.gstatic\\.com/s/${F.dir}/v\\d+/.+\\.ttf$`), `${r.file} source`);
      } else {
        assert.equal(r.source, `https://raw.githubusercontent.com/google/fonts/${GF_COMMIT}/ofl/${F.dir}/OFL.txt`);
      }
    }
  }
});

test('each script face carries the SIL OFL 1.1 with no Reserved Font Name, and its TrueType files name the copyright and the licence', () => {
  const rows = manifest();
  for (const F of FACES) {
    const lic = readFileSync(path.join(FONTS, F.dir, 'OFL.txt'), 'utf8');
    assert.match(lic, /SIL OPEN FONT LICENSE Version 1\.1/i, `${F.family} is OFL 1.1`);
    assert.doesNotMatch(lic.split(/PREAMBLE/)[0], /Reserved Font Name/i, `${F.family}: no Reserved Font Name`);
    const row = rows.find((r) => r.file === `${F.dir}/OFL.txt`);
    assert.equal(row?.note, 'METADATA.pb license: OFL; no Reserved Font Name');
    for (const t of F.epub) {
      // name table, as UTF-16BE: the copyright line of OFL.txt and the licence URL
      const ttf = readFileSync(path.join(FONTS, F.dir, t));
      let firstLine = lic.split(/\r?\n/)[0].replace(/ \(https?:[^)]+\)\.?$/, '');
      const utf16 = (s: string) => Buffer.from(s, 'utf16le').swap16();
      /* Upstream, as found 2026-11-28: the Noto Serif Bengali Google Fonts
         serves (v31) names "Copyright 2025 The Noto Project Authors" in its
         name table, while ofl/notoserifbengali/OFL.txt — at the pinned
         commit and on google/fonts main alike — still opens "Copyright 2022".
         Same holder, same licence text; recorded, not hidden: any other
         difference stays red. */
      if (t.startsWith('Noto_Serif_Bengali-')) {
        assert.equal(firstLine, 'Copyright 2022 The Noto Project Authors', 'the known Bengali OFL.txt line, unchanged');
        firstLine = 'Copyright 2025 The Noto Project Authors';
      }
      assert.ok(ttf.includes(utf16(firstLine)), `${t} names "${firstLine}"`);
      assert.ok(ttf.includes(utf16('openfontlicense.org')) || ttf.includes(utf16('scripts.sil.org/OFL')), `${t} names the licence`);
    }
  }
});

test('fonts-scripts.css: only each face\'s own script subset, local files, swap, and its ranges cover the script and no Latin letter', () => {
  const css = readFileSync(path.join(FONTS, 'fonts-scripts.css'), 'utf8');
  assert.doesNotMatch(css, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
  const blocks = [...css.matchAll(/\/\* ([a-z-]+) \*\/\s*@font-face \{([^}]*)\}/g)];
  assert.equal(blocks.length, (css.match(/@font-face/g) || []).length, 'every face is labelled with its subset');
  for (const F of FACES) {
    const mine = blocks.filter((b) => b[2].includes(`font-family: '${F.family}';`));
    assert.ok(mine.length > 0, `${F.family} declared`);
    const keys = mine.map((b) => `${/font-style: (\w+)/.exec(b[2])![1]} ${/font-weight: (\d+)/.exec(b[2])![1]}`).sort();
    assert.deepEqual(keys, F.webFaces, `${F.family}: the weights/styles the renderer installs`);
    for (const b of mine) {
      assert.equal(b[1], F.script, `${F.family}: ${F.script} subset only`);
      assert.match(b[2], /font-display: swap;/);
      const url = /src: url\(([^)]+)\) format\('woff2'\);/.exec(b[2])![1];
      assert.match(url, new RegExp(`^${F.dir}/[a-z0-9_-]+\\.woff2$`));
      assert.ok(existsSync(path.join(FONTS, url)), url);
      const rs = ranges(/unicode-range: ([^;]+);/.exec(b[2])![1]);
      assert.ok(rs.some(([lo, hi]) => F.sample >= lo && F.sample <= hi), `${F.family} covers U+${F.sample.toString(16)}`);
      for (const c of [0x41, 0x61, 0x30, 0xe9]) assert.ok(!rs.some(([lo, hi]) => c >= lo && c <= hi), `${F.family} never draws U+${c.toString(16)}`);
    }
  }
});

test('the print renderer pins the same faces: every weight/style, the EPUB files byte-identical, each OFL.txt, from the allowed hosts', () => {
  const lines = lockLines();
  const rows = manifest();
  for (const F of FACES) {
    const mine = lines.filter((l) => l.dest.startsWith(`${F.dir}/`));
    assert.deepEqual(mine.map((l) => l.dest.slice(F.dir.length + 1)).sort(), [...F.lock, 'OFL.txt'].sort(), `${F.family} lock lines`);
    for (const l of mine) {
      assert.ok(l.url.startsWith('https://fonts.gstatic.com/') || l.url.startsWith(`https://raw.githubusercontent.com/google/fonts/${GF_COMMIT}/`), l.url);
      const row = rows.find((r) => r.file === l.dest);
      if (row) {
        assert.equal(l.sha256, row.sha256, `${l.dest}: the renderer and the studio pin the same bytes`);
        assert.equal(l.url, row.source, `${l.dest}: same source`);
      }
    }
    for (const t of F.epub) assert.ok(mine.some((l) => l.dest === `${F.dir}/${t}`), `${t} in the lock`);
  }
  // the build-time fetcher accepts these lines as they are (same pattern, same hosts)
  const fetcher = readFileSync(path.join(ROOT, 'deploy', 'renderer', 'fetch-fonts.mjs'), 'utf8');
  assert.ok(fetcher.includes("'https://fonts.gstatic.com/', 'https://raw.githubusercontent.com/google/fonts/'"));
});

test('the studio links fonts-scripts.css, names the faces in its font stacks, embeds them in EPUBs, and registers its self-checks', () => {
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  assert.ok(html.includes('<link rel="stylesheet" href="assets/fonts/fonts-scripts.css" />'));
  const stack = ['Noto Serif Devanagari', 'Amiri', ...STACK_FACES.slice(2).map((F) => F.family)];
  assert.ok(html.includes(`const SCRIPT_STACK = "${stack.map((f) => `'${f}'`).join(', ')}";`), 'every script face is in the stack, Devanagari and Amiri first as before');
  // the stacks take the script faces from scriptStack(): SCRIPT_STACK, or its order with the book's own Indic face first
  assert.ok(html.includes(`const SERIF_STACK = (f) => "'" + f + "', " + scriptStack() + ", Georgia, 'Times New Roman', serif";`));
  assert.ok(html.includes(`const SANS_STACK = (f) => "'" + f + "', " + scriptStack() + ", 'Helvetica Neue', Helvetica, Arial, sans-serif";`));
  // the EPUB code pins the same sha256 as MANIFEST.tsv
  const rows = manifest();
  for (const F of FACES) {
    for (const t of F.epub) {
      const row = rows.find((r) => r.file === `${F.dir}/${t}`)!;
      assert.ok(html.includes(`file: "${t}", sha256: "${row.sha256}"`), `${t}: the studio checks the same sha256`);
    }
  }
  for (const id of ['fonts.script.preview-faces', 'epub.fonts.script-embedded']) {
    assert.ok(html.includes(`{ id: "${id}"`), `${id} in the client self-checks`);
    const c = SELF_CHECK_CASES.find((x) => x.id === id);
    assert.ok(c, `${id} registered`);
    assert.equal(c.kind, 'client-only');
  }
});

test('an embedded script face carries its script\'s unicode-range (the preview\'s), so an EPUB\'s Latin text never falls to it', () => {
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  const css = readFileSync(path.join(FONTS, 'fonts-scripts.css'), 'utf8');
  for (const F of FACES) {
    const webRanges = new Set(
      [...css.matchAll(/@font-face \{([^}]*)\}/g)].filter((b) => b[1].includes(`font-family: '${F.family}';`)).map((b) => /unicode-range: ([^;]+);/.exec(b[1])![1]),
    );
    assert.equal(webRanges.size, 1, `${F.family}: one range in fonts-scripts.css`);
    const [range] = [...webRanges];
    assert.ok(html.includes(`family: "${F.family}", dir: "${F.dir}"`), `${F.family} in SCRIPT_FONTS`);
    assert.ok(html.includes(`range: "${range}",`), `${F.family}: the EPUB face uses the preview's range`);
    for (const c of [0x41, 0x61, 0x30, 0xe9, 0x2019]) assert.ok(!ranges(range).some(([lo, hi]) => c >= lo && c <= hi), `${F.family} range excludes U+${c.toString(16)}`);
  }
  // fontFaceCss writes it, scriptFontsFor passes it, and the self-check asserts it
  assert.ok(html.includes(`(f.range ? " unicode-range: " + f.range + ";" : "") + " }"`));
  assert.ok(html.includes('weight: fc.weight, range: sf.range, data: data'));
  assert.ok(html.includes(`"; font-style: normal; unicode-range: " + sf.range + "; }"`));
});

test('the Print Interior View sets the book\'s direction on its page flow and turns right-to-left columns the other way', () => {
  const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
  const fn = /function pivSectionFlow\(s, g, run\) \{([\s\S]*?)\n      \}/.exec(html)![1];
  assert.ok(fn.includes('flow.dir = isRtlLang(bookLang()) ? "rtl" : "ltr";'));
  assert.ok(html.includes('flow.style.transform = "translateX(" + ((flow.dir === "rtl" ? 1 : -1) * page.col * (g.contentW + PIV_GAP)) + "px)";'));
  // the uploaded-font self-check no longer counts the script faces as an unused uploaded face
  assert.ok(html.includes('!Object.keys(SCRIPT_FONTS).some((k) => SCRIPT_FONTS[k].faces.some((fc) => f.path === "OEBPS/Fonts/" + fc.file))'));
});

/* ---- the Indic script faces (V, 2026-11-28): SCRIPT_FONTS, the server's EPUB, the README ---- */

const HTML = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
type ScriptFont = { family: string; dir: string; langs: string[]; range: string; re: RegExp; faces: { weight: number; file: string; sha256: string }[] };
/** SCRIPT_FONTS and SCRIPT_MIN_CHARS as the studio declares them (evaluated on their own, regexes kept). */
const studioScriptFonts = (() => {
  const decl = /\n {6}const SCRIPT_MIN_CHARS = \d+;\n {6}const SCRIPT_FONTS = \{[\s\S]*?\n {6}\};\n/.exec(HTML);
  assert.ok(decl, 'client/index.html declares SCRIPT_MIN_CHARS and SCRIPT_FONTS together');
  const ctx = vm.createContext({});
  vm.runInContext(decl[0].replace(/const /g, 'var '), ctx);
  // copied into this realm (plain values for deepEqual; each pattern rebuilt from its source and flags)
  const raw = ctx.SCRIPT_FONTS as Record<string, ScriptFont>;
  const fonts = Object.fromEntries(Object.entries(raw).map(([k, f]) => [k, { ...(JSON.parse(JSON.stringify(f)) as ScriptFont), re: f.re ? new RegExp(f.re.source, f.re.flags) : (undefined as unknown as RegExp) }]));
  return { fonts, min: ctx.SCRIPT_MIN_CHARS as number };
})();

/* Sample lines: gflanguages sample_text "tester" (google/fonts at the
   pinned commit, lang/Lib/gflanguages/data/languages/<id>.textproto;
   Apache License 2.0) — excerpts of the Universal Declaration of Human
   Rights in each language. */
const TESTER = {
  telu: 'మానవజాతి అంతఃకరణమును క్షోభపెట్టిన ఘోరచర్యలు, మానవస్వత్వములయెడ గలిగిన అవజ్ఞా నిరసన భావముల',
  mlym: 'മനുഷ്യാവകാശങ്ങളെ കുറിക്കുന്ന ഈ പൊതുപ്രഖ്യാപനത്തെ ഒരു പ്രമാണമായി കരുതി ഏതൊരു വ്യക്തിക്കും സംഘടനക്കും',
};

test('an Indic face\'s range declares no general-purpose code point, so a Latin book\'s decomposed accents never fetch one', () => {
  /* Google's malayalam subset listed U+0307 and U+0323 (combining dot above/below): a Latin book with m + U+0307
     made the studio preview fetch the Malayalam WOFF2 (Chromium, 2026-11-28). Below U+0900, Latin Extended
     Additional and General Punctuation (but ZWNJ/ZWJ, which the scripts join with) stay out of every Indic range. */
  const css = readFileSync(path.join(FONTS, 'fonts-scripts.css'), 'utf8');
  const general = (lo: number, hi: number) => lo < 0x0900 || (hi >= 0x1e00 && lo <= 0x1eff) || (hi >= 0x2000 && lo <= 0x206f && !(lo >= 0x200c && hi <= 0x200d));
  for (const F of STACK_FACES.slice(2)) {
    const declared = [...css.matchAll(/@font-face \{([^}]*)\}/g)].filter((b) => b[1].includes(`font-family: '${F.family}';`)).map((b) => /unicode-range: ([^;]+);/.exec(b[1])![1]);
    const sf = Object.values(studioScriptFonts.fonts).find((x) => x.family === F.family)!;
    for (const r of [...declared, sf.range]) {
      const bad = ranges(r).filter(([lo, hi]) => general(lo, hi)).map(([lo, hi]) => `U+${lo.toString(16)}-${hi.toString(16)}`);
      assert.deepEqual(bad, [], `${F.family}: ${r}`);
    }
  }
});

test('SCRIPT_FONTS: every script face, its languages, the preview\'s range, a letters pattern for its block alone, and the pinned TrueType', () => {
  const { fonts, min } = studioScriptFonts;
  assert.equal(min, 20);
  assert.deepEqual(Object.keys(fonts), ['deva', 'arab', 'beng', 'taml', 'telu', 'gujr', 'knda', 'orya', 'mlym', 'guru', 'aran', 'mtei', 'olck']);
  const langs = Object.fromEntries(Object.entries(fonts).map(([k, f]) => [k, f.langs]));
  assert.deepEqual(langs, {
    deva: ['hi', 'mr', 'ne', 'sa', 'mai', 'kok', 'doi', 'brx'], arab: ['ar', 'fa', 'ks', 'sd'],
    beng: ['bn', 'as'], taml: ['ta'], telu: ['te'], gujr: ['gu'], knda: ['kn'], orya: ['or'], mlym: ['ml'], guru: ['pa'],
    aran: ['ur'], mtei: ['mni'], olck: ['sat'],
  });
  const rows = manifest();
  const keys = Object.keys(fonts);
  for (const [k, sf] of Object.entries(fonts)) {
    const F = FACES.find((x) => x.family === sf.family);
    assert.ok(F, `${k}: ${sf.family} is a vendored script face`);
    assert.equal(sf.dir, F.dir);
    assert.deepEqual(sf.faces.map((fc) => fc.file), F.epub, `${k}: regular and bold`);
    assert.deepEqual(sf.faces.map((fc) => fc.weight), [400, 700]);
    for (const fc of sf.faces) assert.equal(fc.sha256, rows.find((r) => r.file === `${F.dir}/${fc.file}`)?.sha256, `${fc.file}: the MANIFEST.tsv sha256`);
    // Urdu's face is chosen by language alone: no letters pattern (its letters are Arabic script's), and it stands in for Amiri
    if (k === 'aran') { assert.equal(sf.re, undefined); assert.equal((sf as unknown as { replaces: string }).replaces, 'arab'); continue; }
    if (BY_LANGUAGE.includes(k)) { assert.equal(sf.re, undefined, `${k}: chosen by language alone`); assert.equal((sf as unknown as { replaces?: string }).replaces, undefined); continue; }
    // the pattern finds its own script's letter and no other script's, no Latin
    const hit = (re: RegExp, cp: number) => { re.lastIndex = 0; return re.test(String.fromCodePoint(cp)); };
    assert.ok(hit(sf.re, F.sample), `${k} finds U+${F.sample.toString(16)}`);
    assert.equal(sf.re.flags, 'g');
    for (const other of keys.filter((x) => x !== k && !BY_LANGUAGE.includes(x))) {
      const O = FACES.find((x) => x.family === fonts[other]!.family)!;
      assert.ok(!hit(sf.re, O.sample), `${k} does not count ${other}'s U+${O.sample.toString(16)}`);
    }
    // nor the danda and double danda: shared sentence punctuation (Bengali, Gurmukhi, Odia… and Devanagari), they decide no script
    for (const c of [0x41, 0x61, 0x30, 0xe9, 0x2019, 0x200c, 0x25cc, 0x0964, 0x0965]) assert.ok(!hit(sf.re, c), `${k} does not count U+${c.toString(16)}`);
  }
});

/* The server's EPUB (the studio's own code, src/book/epub/closure.ts) of a book built from the Hindi fixture. */
const fixtureBook = (name: string) => JSON.parse(readFileSync(path.join(ROOT, 'tests', 'fixtures', 'epub-parity', 'books', name), 'utf8')).book;
/** The two sample lines a constructed fixture book's chapters carry ("tester\n\nstyles"). */
const samplesOf = (b: { sections: { content: string }[] }) => {
  const [tester, styles] = b.sections.find((s) => s.content)!.content.split('\n\n');
  return { tester: tester!, styles: styles! };
};
function englishBook(passage: string) {
  const b = fixtureBook('hindi.json');
  b.meta.title = 'A Book';
  b.meta.language = 'en';
  for (const s of b.sections) if (s.content) s.content = 'The keeper climbed the stone steps every morning and looked at the sea.';
  b.sections.find((s: { type: string }) => s.type === 'chapter').content += '\n\nHe read the inscription aloud: ' + passage;
  return b;
}
async function serverEpub(book: unknown) {
  const read = readBook(book);
  assert.equal(read.status, 'ok');
  return loadEpubClosure(HTML, path.join(ROOT, 'client')).files(epubState(read.book, 'generic'), { lang: 'en' });
}
const SCRIPT_FILES = new Set(FACES.flatMap((F) => F.epub));
function embedded(files: { path: string; content: string; binary: boolean }[]) {
  return files.filter((f) => f.path.startsWith('OEBPS/Fonts/') && SCRIPT_FILES.has(f.path.slice('OEBPS/Fonts/'.length)));
}
/** The package embeds exactly this face: both files, byte-identical to MANIFEST.tsv, font/ttf, @font-face with the script's range, the OFL. */
function assertEmbeds(files: { path: string; content: string; binary: boolean }[], key: string, label: string) {
  const sf = studioScriptFonts.fonts[key]!;
  const rows = manifest();
  const got = embedded(files);
  assert.deepEqual(got.map((f) => f.path).sort(), sf.faces.map((fc) => 'OEBPS/Fonts/' + fc.file).sort(), `${label}: ${sf.family} and no other script face`);
  const opf = files.find((f) => f.path === 'OEBPS/package.opf')!.content;
  const css = files.find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content;
  for (const fc of sf.faces) {
    const f = got.find((x) => x.path === 'OEBPS/Fonts/' + fc.file)!;
    assert.ok(f.binary, `${fc.file} is binary`);
    assert.equal(sha(Buffer.from(f.content, 'base64')), rows.find((r) => r.file === `${sf.dir}/${fc.file}`)!.sha256, `${label}: ${fc.file} is the vendored file`);
    assert.ok(opf.includes(`href="Fonts/${fc.file}" media-type="font/ttf"`), `${label}: ${fc.file} is font/ttf in the manifest`);
    assert.ok(css.includes(`@font-face { font-family: "${sf.family}"; src: url("../Fonts/${fc.file}") format("truetype"); font-weight: ${fc.weight}; font-style: normal; unicode-range: ${sf.range}; }`), `${label}: @font-face for ${fc.file}`);
  }
  const lic = readFileSync(path.join(FONTS, sf.dir, 'OFL.txt'), 'utf8');
  assert.ok(css.includes(`/* ${sf.family} is embedded under the SIL Open Font License 1.1:\n`), `${label}: the licence note`);
  assert.ok(css.includes(lic.replace(/\*\//g, '* /').split(/\r?\n/).find((l) => l.trim())!), `${label}: the family's own OFL.txt text`);
  assert.ok(css.includes(`'${sf.family}'`), `${label}: the book's font stacks name ${sf.family}`);
}

for (const [name, key] of [['bengali.json', 'beng'], ['tamil.json', 'taml']] as const) {
  test(`server EPUB: the ${name.replace('.json', '')} book embeds its face (sha256-checked) with its OFL`, async () => {
    const { files, notes } = await serverEpub(fixtureBook(name));
    assert.deepEqual(notes, [], 'no face failed to load or failed its sha256 check');
    assertEmbeds(files, key, name);
  });
}

test('server EPUB: an English book with a Telugu or a Malayalam passage (at least SCRIPT_MIN_CHARS letters) embeds that face; one stray word does not', async () => {
  for (const [key, passage] of Object.entries(TESTER)) {
    const sf = studioScriptFonts.fonts[key]!;
    sf.re.lastIndex = 0;
    assert.ok((passage.match(sf.re) || []).length >= studioScriptFonts.min, `${key}: the passage has enough letters`);
    const { files, notes } = await serverEpub(englishBook(passage));
    assert.deepEqual(notes, []);
    assertEmbeds(files, key, `en + ${key}`);
  }
  const { files } = await serverEpub(englishBook(TESTER.telu.split(' ')[0]!));
  assert.deepEqual(embedded(files).map((f) => f.path), [], 'one Telugu word is not a Telugu book');
});

test('server EPUB: a Bengali book full of dandas embeds Noto Serif Bengali and not Noto Serif Devanagari; a Hindi book still embeds Devanagari', async () => {
  const b = fixtureBook('bengali.json');
  const t = samplesOf(b);
  for (const s of b.sections) if (s.content) s.content = `${t.tester}। ${t.styles}।\n\n${t.styles}॥`;
  const dandas = b.sections.map((s: { content: string }) => (s.content.match(/[।॥]/g) || []).length).reduce((x: number, y: number) => x + y, 0);
  assert.ok(dandas >= studioScriptFonts.min, `${dandas} dandas: enough to have counted as Devanagari letters`);
  const bn = await serverEpub(b);
  assert.deepEqual(bn.notes, []);
  assertEmbeds(bn.files, 'beng', 'bn + dandas');
  const hi = await serverEpub(fixtureBook('hindi.json'));
  assert.deepEqual(hi.notes, []);
  assertEmbeds(hi.files, 'deva', 'hi');
  /* every Indic face's range (the preview's, and the embedded face's) carries the danda, so that face draws it;
     each TTF and WOFF2 maps U+0964/U+0965 to a glyph (cmap read 2026-11-28, .superpowers/script-fonts-report.md) */
  for (const F of STACK_FACES.slice(1)) {
    const sf = Object.values(studioScriptFonts.fonts).find((x) => x.family === F.family)!;
    assert.ok(ranges(sf.range).some(([lo, hi2]) => lo <= 0x0964 && hi2 >= 0x0965), `${F.family}: its range carries U+0964–0965`);
  }
});

/* The script faces in the stack follow the book: its own Indic script's face first, the rest in the default order
   (so a Bengali danda, which Devanagari and Bengali both cover, is drawn by Noto Serif Bengali). */
const DEFAULT_SCRIPTS = ['Noto Serif Devanagari', 'Amiri', ...STACK_FACES.slice(2).map((F) => F.family)];
const stackOf = (fams: string[]) => fams.map((f) => `'${f}'`).join(', ');
/** Every font-family list in a stylesheet that names the script faces, as written. */
const scriptStacksIn = (css: string) => [...css.matchAll(/font-family: ([^;}]*'Noto Serif Devanagari'[^;}]*)/g)].map((m) => m[1]!);
test('server EPUB: the stylesheet\'s script faces follow the book — Bengali first for a Bengali book, Amiri first for Arabic and Persian, the default for Hindi and Latin books', async () => {
  const lead = (fam: string) => stackOf([fam, ...DEFAULT_SCRIPTS.filter((f) => f !== fam)]);
  const cases: [string, unknown, string][] = [
    ['bn', fixtureBook('bengali.json'), lead('Noto Serif Bengali')],
    ['ta', fixtureBook('tamil.json'), lead('Noto Serif Tamil')],
    ['hi', fixtureBook('hindi.json'), stackOf(DEFAULT_SCRIPTS)],
    ['en', englishBook('nothing but English here.'), stackOf(DEFAULT_SCRIPTS)],
    ['ar', fixtureBook('rtl-arabic.json'), lead('Amiri')],
    ['fa', { ...fixtureBook('rtl-arabic.json'), meta: { ...fixtureBook('rtl-arabic.json').meta, language: 'fa' } }, lead('Amiri')],
  ];
  for (const [lang, book, want] of cases) {
    const { files } = await serverEpub(book);
    const css = files.find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content;
    const stacks = scriptStacksIn(css);
    assert.ok(stacks.length > 0, `${lang}: the stylesheet names the script faces`);
    for (const s of stacks) assert.ok(s.includes(want), `${lang}: ${s}`);
  }
});

/* Urdu's own face (V, 2026-11-28). Arabic, Persian and Urdu share one script, so the face is the LANGUAGE's choice:
   an Urdu book (tests/fixtures/epub-parity/books/urdu.json: four couplets of Ghalib's ghazal 161, from Urdu
   Wikisource rev 142; the poem is public domain, the page's transcription CC BY-SA 4.0) is set in Noto Nastaliq Urdu and carries it instead of Amiri; an Arabic or Persian book, and a
   Latin book with an Arabic-script passage, keep Amiri and never name Nastaliq. */
test('server EPUB: an Urdu book embeds Noto Nastaliq Urdu instead of Amiri and its stacks lead with it; Arabic, Persian and Latin books never name it', async () => {
  const ur = await serverEpub(fixtureBook('urdu.json'));
  assert.deepEqual(ur.notes, []);
  assertEmbeds(ur.files, 'aran', 'ur');
  const urCss = ur.files.find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content;
  const urStacks = [...urCss.matchAll(/font-family: ([^;}]*'Noto Nastaliq Urdu'[^;}]*)/g)].map((m) => m[1]!);
  assert.ok(urStacks.length > 0, 'ur: the stylesheet names Noto Nastaliq Urdu');
  for (const s of urStacks) assert.ok(s.includes(stackOf(['Noto Nastaliq Urdu', ...DEFAULT_SCRIPTS])), `ur: ${s}`);
  const fa = { ...fixtureBook('rtl-arabic.json'), meta: { ...fixtureBook('rtl-arabic.json').meta, language: 'fa' } };
  for (const [lang, book, key] of [['ar', fixtureBook('rtl-arabic.json'), 'arab'], ['fa', fa, 'arab'], ['en', englishBook('كان حارس المنارة العجوز يصعد كل صباح الدرجات الحجرية'), 'arab']] as const) {
    const { files, notes } = await serverEpub(book);
    assert.deepEqual(notes, []);
    assertEmbeds(files, key, lang);
    assert.ok(!files.find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content.includes('Nastaliq'), `${lang}: never names Nastaliq`);
  }
});

/* Nastaliq needs more leading than a Latin theme gives: in Chromium, the Urdu fixture's print interior at the theme's
   1.55 put ink of one line into the next (7 device px overlapping over 7 lines; 2 px at 1.8; none from 1.9; 2.0 leaves
   clear air: .superpowers report). An Urdu book's leading is at least 2; every other book keeps its theme's. */
test('server EPUB: an Urdu book\'s running text has a line-height of at least 2; Arabic and Hindi books keep the theme\'s', async () => {
  const bodyLh = async (book: unknown) => {
    const { files } = await serverEpub(book);
    const css = files.find((f) => f.path === 'OEBPS/Styles/blitz.css')!.content;
    const m = /font-family: [^;]*; font-size: [^;]*; line-height: ([0-9.]+);/.exec(css);
    assert.ok(m, 'the body rule carries a line-height');
    return Number(m[1]);
  };
  const ur = fixtureBook('urdu.json');
  assert.equal(ur.theme.lineHeight, 1.55);
  assert.equal(await bodyLh(ur), 2);
  const tall = fixtureBook('urdu.json');
  tall.theme.lineHeight = 2.3;
  assert.equal(await bodyLh(tall), 2.3, 'a theme already looser than 2 is kept');
  assert.equal(await bodyLh(fixtureBook('rtl-arabic.json')), 1.55);
  assert.equal(await bodyLh(fixtureBook('hindi.json')), 1.55);
});

test('server EPUB: a Latin-only book embeds no script face', async () => {
  const { files, notes } = await serverEpub(englishBook('nothing but English here.'));
  assert.deepEqual(notes, []);
  assert.deepEqual(embedded(files).map((f) => f.path), []);
});

test('README: the script-face section names every script face and its EPUB TrueType count and bytes match MANIFEST.tsv', () => {
  const readme = readFileSync(path.join(FONTS, 'README.md'), 'utf8');
  const section = /\n## Script faces[^\n]*\n([\s\S]*?)\n## /.exec(readme);
  assert.ok(section, 'README has a Script faces section');
  const rows = manifest();
  const ttfs = rows.filter((r) => r.file.endsWith('.ttf') && FACES.some((F) => F.family === r.family));
  assert.equal(ttfs.length, FACES.length * 2);
  assert.ok(section[1].includes(`${ttfs.length} static TrueType files (${ttfs.reduce((a, r) => a + r.bytes, 0)} bytes`), 'the TrueType count and bytes');
  for (const F of FACES) assert.ok(section[1].includes(F.family), `the section names ${F.family}`);
  assert.ok(readme.includes(`fonts-scripts.css\` (${readFileSync(path.join(FONTS, 'fonts-scripts.css')).length} bytes)`), 'the stylesheet size');
});

test('the print renderer has a face for quoted Chinese and Japanese, with its licence, and it is kept from what other faces draw', () => {
  const mine = lockLines().filter((l) => l.dest.startsWith('notoserifsc/'));
  assert.deepEqual(mine.map((l) => l.dest), ['notoserifsc/Noto_Serif_SC-normal-400.ttf', 'notoserifsc/OFL.txt']);
  assert.ok(mine[0].url.startsWith('https://fonts.gstatic.com/s/notoserifsc/'), mine[0].url);
  assert.equal(mine[1].url, `https://raw.githubusercontent.com/google/fonts/${GF_COMMIT}/ofl/notoserifsc/OFL.txt`);
  const conf = readFileSync(path.join(ROOT, 'deploy', 'renderer', 'chinese-japanese.conf'), 'utf8');
  assert.match(conf, /<match target="scan">\s*<test name="family"><string>Noto Serif SC<\/string><\/test>\s*<edit name="charset" mode="assign">\s*<minus>\s*<name>charset<\/name>/);
  const set = conf.slice(conf.indexOf('<charset>'), conf.indexOf('</charset>'));
  const out = [...set.matchAll(/<range><int>(0x[0-9a-f]+)<\/int><int>(0x[0-9a-f]+)<\/int><\/range>|<int>(0x[0-9a-f]+)<\/int>/g)].map((m) => [Number(m[1] ?? m[3]), Number(m[2] ?? m[3])]);
  const kept = (c: string) => !out.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b);
  for (const c of 'Aé\u0416\u03a9\u2014\u201c\u2192\u2211\u2713\u2460\u2474\u25c6\u2605\ufb01') assert.ok(!kept(c), `${c} keeps the face it had`);
  for (const c of '\u5b50\u7ebf\u5f55\u56f3\u9a13\u3068\u30ab\u3002\u3001\u300c\uff08\uff11\u{20000}') assert.ok(kept(c), `${c} is drawn`);
  // the rule is in place when fontconfig reads the fonts
  const docker = readFileSync(path.join(ROOT, 'deploy', 'renderer', 'Dockerfile'), 'utf8');
  const at = docker.indexOf('COPY chinese-japanese.conf /etc/fonts/conf.d/');
  assert.ok(at > 0 && at < docker.indexOf('fc-cache -f'));
});

test('the print renderer has faces for signs no other face has, with their licences, and they are kept from what others draw', () => {
  const conf = readFileSync(path.join(ROOT, 'deploy', 'renderer', 'signs.conf'), 'utf8');
  const kept = (family: string) => {
    const at = conf.indexOf(`<match target="scan">\n    <test name="family"><string>${family}</string></test>\n    <edit name="charset" mode="assign">\n      <minus>\n        <name>charset</name>`);
    assert.ok(at > 0, `a rule for ${family}`);
    const set = conf.slice(conf.indexOf('<charset>', at), conf.indexOf('</charset>', at));
    const out = [...set.matchAll(/<range><int>(0x[0-9a-f]+)<\/int><int>(0x[0-9a-f]+)<\/int><\/range>|<int>(0x[0-9a-f]+)<\/int>/g)].map((m) => [Number(m[1] ?? m[3]), Number(m[2] ?? m[3])]);
    assert.ok(out.length > 0, `what ${family} is kept from`);
    return (c: string) => !out.some(([a, b]) => c.codePointAt(0)! >= a && c.codePointAt(0)! <= b);
  };
  const FACE = [['notosanssymbols', 'Noto Sans Symbols', '\u{1f701}\u{1f702}\u{1f703}\u{1f704}', '\u2460\u2609\u2605'], ['notomusic', 'Noto Music', '\u{1d11e}', '\u266d\u266f'], ['notosansmath', 'Noto Sans Math', '\u{1d49c}\u{1d49e}\u{1d56c}\u{1d56d}\u{1d56e}\u{1d57d}', '\u2211\u221e\u2264\u2605\u2713']];
  for (const [dir, family, own, others] of FACE) {
    const mine = lockLines().filter((l) => l.dest.startsWith(`${dir}/`));
    assert.deepEqual(mine.map((l) => l.dest), [`${dir}/${family.replaceAll(' ', '_')}-normal-400.ttf`, `${dir}/OFL.txt`]);
    assert.ok(mine[0].url.startsWith(`https://fonts.gstatic.com/s/${dir}/`), mine[0].url);
    assert.equal(mine[1].url, `https://raw.githubusercontent.com/google/fonts/${GF_COMMIT}/ofl/${dir}/OFL.txt`);
    const has = kept(family);
    for (const c of own) assert.ok(has(c), `${c} is drawn in ${family}`);
    for (const c of 'Aé\u0416\u03a9\u2014\u201c\u2192' + others) assert.ok(!has(c), `${c} keeps the face it had`);
  }
  const docker = readFileSync(path.join(ROOT, 'deploy', 'renderer', 'Dockerfile'), 'utf8');
  const at = docker.indexOf('COPY signs.conf /etc/fonts/conf.d/');
  assert.ok(at > 0 && at < docker.indexOf('fc-cache -f'));
});
