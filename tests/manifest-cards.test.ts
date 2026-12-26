import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

/* BEUK:manifest-cards — the landing page's manifest items open into cards
   (client/site/index.html, section #manifest). The lists on those cards are
   the studio's own tables, so they are pinned here to client/index.html
   (1.0's single page, which 2.0 lifts its tables from at build time):

   - the book languages = LANG_PACKS, each with its name, native name,
     smart quotes, right-to-left flag, counting unit, embedded script face
     (SCRIPT_FONTS) and whether detectLanguageInText can name it;
   - the studio's own languages = UI_LANG_ORDER / UI_LANG_NAMES, with the
     packs docs/strings-pending-signoff.md lists as whole unsigned drafts
     marked "translation in review";
   - the typefaces = BODY_FONTS, HEAD_FONTS and DISPLAY_FONTS; the themes =
     PRESETS;
   - the trims = TRIM_SIZES in TRIM_GROUPS order, each with the stores whose
     size lists in STORE_RULES (the Store-ready? check's sourced tables) carry it.

   A 55th book language, a new trim, font, theme or interface pack turns this
   red until the landing page says so too. The tables are read by evaluating
   their literal source from client/index.html (our own file, no network). */

const root = path.resolve(import.meta.dirname, '..');
const read = (...p: string[]) => readFileSync(path.join(root, ...p), 'utf8');
const studio = read('client', 'index.html');
const html = read('client', 'site', 'index.html');

function slice(start: string, end: string): string {
  const i = studio.indexOf(start);
  assert.ok(i >= 0, `client/index.html has ${start}`);
  const j = studio.indexOf(end, i + start.length);
  assert.ok(j >= 0, `client/index.html closes ${start}`);
  return studio.slice(i, j + end.length);
}
function literal<T>(start: string, end: string): T {
  const s = slice(start, end);
  return new Function(`return ${s.slice(s.indexOf('=') + 1).replace(/;\s*$/, '')}`)() as T;
}

type Pack = { name: string; native: string; dq: [string, string]; count: string; rtl?: boolean };
const LANG_PACKS = literal<Record<string, Pack>>('const LANG_PACKS = {', '\n      };');
const UI_LANG_ORDER = literal<string[]>('const UI_LANG_ORDER = [', '];');
const UI_LANG_NAMES = literal<Record<string, string>>('const UI_LANG_NAMES = {', '};');
const BODY_FONTS = literal<string[]>('const BODY_FONTS = [', '];');
const HEAD_FONTS = literal<string[]>('const HEAD_FONTS = [', '];'); // before the display faces are pushed onto it
const DISPLAY_FONTS = literal<{ family: string }[]>('const DISPLAY_FONTS = [', '\n      ];');
const PRESETS = literal<{ id: string; genre: string; name: string; theme: { bodyFont: string; headFont: string } }[]>('const PRESETS = [', '\n      ];');
const TRIM_GROUPS = literal<string[]>('const TRIM_GROUPS = [', '];');
const TRIM_SIZES = literal<{ id: string; label: string; w: number; h: number; group: string; note: string }[]>('const TRIM_SIZES = [', '\n      ];');
const TRIM_CUSTOM_UNITS = literal<Record<string, number>>('const TRIM_CUSTOM_UNITS = {', '};');
const TRIM_CUSTOM = new Function(`${slice('const TRIM_CUSTOM_MIN_IN', ';')} return { min: TRIM_CUSTOM_MIN_IN, max: TRIM_CUSTOM_MAX_IN };`)() as { min: number; max: number };
const SCRIPT_FONTS = literal<Record<string, { family: string; langs: string[] }>>('const SCRIPT_FONTS = {', '\n      };');
type Trim = { w: number; h: number; avail?: Record<string, boolean> };
type Range = { w: [number, number]; h: [number, number] };
type Binding = { trims: Trim[]; custom?: Record<string, Range> };
/* STORE_RULES.kdp.inks reads its spine factors from KDP_SPINE_IN (the print wrap's table, which the wrap's WRAP_PAPERS
   reads too: fix/wrap-spine-factors). Both are lifted from the page here, never copied. */
const { STORE_RULES, STORE_TRIM_TOL, WRAP_PAPERS } = new Function(
  `${slice('const KDP_SPINE_IN = ', ';')}\n${slice('const WRAP_PAPERS = ', ';')}\n${slice('function storeIsTrim(d) {', '\n      }')}\n${slice('const STORE_TRIM_TOL', 'const STORE_IDS').replace(/const STORE_IDS$/, '')}\nreturn { STORE_RULES, STORE_TRIM_TOL, WRAP_PAPERS };`,
)() as { WRAP_PAPERS: Record<string, number>; STORE_RULES: Record<'kdp' | 'ingramspark', { sources: string[]; inks: { id: string; spine?: number | null }[]; bindings: Record<'paperback' | 'hardcover', Binding> }>; STORE_TRIM_TOL: number };

/** The codes detectLanguageInText (and its Arabic-script and Cyrillic helpers) can return. */
const DETECTED = new Set(
  [...slice('function arabicScriptLang(', 'function normalizeDocxLang(').matchAll(/"([A-Za-z]{2,3}(?:-[A-Za-z]+)?)"/g)].map((m) => m[1]).filter((c) => c in LANG_PACKS),
);

const unesc = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const attr = (tag: string, name: string): string | null => {
  const m = new RegExp(`\\s${name}(?:="([^"]*)")?[\\s>]`).exec(tag);
  return m ? unesc(m[1] ?? '') : null;
};
const span = (li: string, cls: string): string[] => [...li.matchAll(new RegExp(`<(?:span|bdi) class="${cls}"[^>]*>([^<]*)<`, 'g'))].map((m) => unesc(m[1]));
/** Every <li> of every list carrying data-pin="<pin>" (several lists may share one pin: the groups). */
function items(pin: string): { open: string; li: string; group: string | null }[] {
  const out: { open: string; li: string; group: string | null }[] = [];
  for (const ul of html.matchAll(new RegExp(`(<ul class="mf-grid" data-pin="${pin}"[^>]*>)([\\s\\S]*?)</ul>`, 'g'))) {
    const group = attr(ul[1], 'data-group') ?? attr(ul[1], 'data-script');
    for (const li of ul[2].matchAll(/(<li\b[^>]*>)([\s\S]*?)<\/li>/g)) out.push({ open: li[1], li: li[2], group });
  }
  assert.ok(out.length > 0, `the landing page has a ${pin} list`);
  return out;
}
const card = (id: string): string => {
  const m = new RegExp(`<div class="mf-card" data-card="${id}">([\\s\\S]*?)\\n              </div>\\n            </details>`).exec(html);
  assert.ok(m, `the ${id} card is there`);
  return m[1];
};

test('manifest: fourteen items, each a <details> card in one group, its summary the stamped one-liner', () => {
  const block = /<div class="manifest">([\s\S]*?)\n {10}<\/div>\n {8}<\/div>\n {6}<\/section>/.exec(html)?.[1] ?? '';
  const details = [...block.matchAll(/<details class="mf reveal(?: d1)?" name="manifest" id="mf-([a-z]+)">\s*<summary><span class="stamp(?: amber)?">([^<]+)<\/span><h3>[^<]+<\/h3><span class="mf-line">[^<]+<\/span><\/summary>\s*<div class="mf-card" data-card="\1">/g)];
  assert.deepEqual(
    details.map((d) => d[2]),
    ['21 DAYS', 'EPUB', 'WRAP', 'PRINT', String(Object.keys(LANG_PACKS).length), 'DOC', 'TYPE', 'ZEN', 'LOOK', 'SAFE', 'READ', 'AUDIO', 'ARIS', 'DESK'],
  );
  assert.equal((block.match(/<details\b/g) ?? []).length, 14, 'nothing else in the manifest');
  // The cards read without script, and a click inside one never moves the tour on; Space on a summary opens it, not the next scene.
  assert.match(html, /var CLICK_SKIP = "[^"]*\bsummary, details\b/);
  assert.match(html, /e\.target\.closest\("button, a, summary, \[tabindex\]"\)/);
});

test('manifest 45: the book languages are LANG_PACKS, with what the studio knows of each', () => {
  const list = items('book-languages');
  const codes = list.map((x) => attr(x.open, 'data-code')!);
  assert.deepEqual([...codes].sort(), Object.keys(LANG_PACKS).sort(), 'every book language once, and nothing else');
  assert.equal(new Set(codes).size, codes.length, 'no language twice');
  for (const { open, li } of list) {
    const c = attr(open, 'data-code')!;
    const p = LANG_PACKS[c];
    assert.deepEqual(span(li, 'ln'), [p.name], `${c}: name`);
    assert.deepEqual(span(li, 'nn'), [p.native], `${c}: native name`);
    assert.equal(attr(open, 'data-dq'), p.dq.join(''), `${c}: smart quotes`);
    assert.equal(attr(open, 'data-count'), p.count, `${c}: counted in`);
    assert.equal(attr(open, 'data-rtl') !== null, !!p.rtl, `${c}: right to left`);
    const face = Object.values(SCRIPT_FONTS).find((f) => f.langs.includes(c.split('-')[0]))?.family ?? null;
    assert.equal(attr(open, 'data-face'), face, `${c}: the script face its EPUB carries`);
    assert.equal(attr(open, 'data-detect'), DETECTED.has(c) ? 'text' : 'hand', `${c}: recognised from the text`);
    const facts = span(li, 'lf')[0] ?? '';
    assert.equal(facts.includes('right to left'), !!p.rtl, `${c}: the visible line says right to left`);
    if (face) assert.ok(facts.includes(face), `${c}: the visible line names ${face}`);
    assert.equal(facts.includes('chosen by hand'), !DETECTED.has(c), `${c}: the visible line says chosen by hand`);
  }
  const text = card('languages');
  assert.ok(text.includes(`${DETECTED.size} of the ${Object.keys(LANG_PACKS).length} are recognised from the text`), 'the detected count');
  assert.match(html, new RegExp(`<h3>${Object.keys(LANG_PACKS).length} book languages</h3>`));
});

test('manifest 45: the studio languages are UI_LANG_ORDER, and whole unsigned packs say "translation in review"', () => {
  const list = items('ui-languages');
  assert.deepEqual(list.map((x) => attr(x.open, 'data-code')), UI_LANG_ORDER, 'the interface packs, in the studio menu order');
  for (const { open, li } of list) assert.deepEqual(span(li, 'nn'), [UI_LANG_NAMES[attr(open, 'data-code')!]], 'the menu name');
  const text = card('languages');
  assert.ok(text.includes(`<h4>The studio's own languages: ${UI_LANG_ORDER.length}</h4>`), 'the count');
  assert.match(html, new RegExp(`the studio itself speaks ${UI_LANG_ORDER.length} languages`));
  // docs/strings-pending-signoff.md names the packs that are drafts from end to end ("two whole interface packs").
  const pending = read('docs', 'strings-pending-signoff.md');
  const whole = [...pending.matchAll(/^## \d+\. (.+?) — [^\n]*whole interface packs?/gm)].map((m) => m[1]).join(' ');
  const wantDraft = UI_LANG_ORDER.filter((c) => new RegExp(`\\b${LANG_PACKS[c].name}\\b`).test(whole));
  assert.ok(wantDraft.length > 0 || !/whole interface pack/.test(pending), 'the whole-pack drafts were read from the sign-off list');
  const marked = list.filter((x) => attr(x.open, 'data-review') === 'whole');
  assert.deepEqual(marked.map((x) => attr(x.open, 'data-code')), wantDraft, 'exactly the unsigned whole packs are marked');
  for (const x of marked) assert.ok(x.li.includes('<span class="mf-tag">translation in review</span>'));
});

test('manifest TYPE: the typefaces and themes are the studio\'s lists', () => {
  const textFaces = HEAD_FONTS.concat(BODY_FONTS.filter((f) => !HEAD_FONTS.includes(f)));
  const faces = items('text-faces');
  assert.deepEqual(faces.map((x) => attr(x.open, 'data-face')), textFaces);
  for (const { open, li } of faces) {
    const f = attr(open, 'data-face')!;
    const uses = [BODY_FONTS.includes(f) ? 'body' : '', HEAD_FONTS.includes(f) ? 'headings' : ''].filter(Boolean);
    assert.equal(attr(open, 'data-uses'), uses.join(' '), f);
    assert.deepEqual(span(li, 'ln'), [f]);
  }
  assert.deepEqual(items('display-faces').map((x) => attr(x.open, 'data-face')), DISPLAY_FONTS.map((d) => d.family));
  const themes = items('themes');
  assert.deepEqual(themes.map((x) => attr(x.open, 'data-theme')), PRESETS.map((p) => p.id));
  themes.forEach(({ li }, i) => {
    assert.deepEqual(span(li, 'ln'), [PRESETS[i].name]);
    assert.deepEqual(span(li, 'lf'), [`${PRESETS[i].genre} · ${PRESETS[i].theme.bodyFont} / ${PRESETS[i].theme.headFont}`]);
  });
  const t = card('type');
  assert.ok(t.includes(`<h4>Text faces: ${textFaces.length}</h4>`) && t.includes(`<p>${BODY_FONTS.length} for body text and ${HEAD_FONTS.length} for headings`));
  assert.ok(t.includes(`<h4>Display faces: ${DISPLAY_FONTS.length}</h4>`) && t.includes(`<h4>Book themes: ${PRESETS.length}</h4>`));
  const words: Record<number, string> = { 15: 'fifteen', 23: 'Twenty-three' };
  assert.match(html, new RegExp(`${words[textFaces.length + DISPLAY_FONTS.length]} studio typefaces and ${words[PRESETS.length]} named book themes`));
});

test('manifest PRINT: the trims are TRIM_SIZES in its groups, each with the stores Store-ready? finds it in', () => {
  const near = (list: Trim[], t: { w: number; h: number }) => list.find((x) => Math.abs(x.w - t.w) <= STORE_TRIM_TOL && Math.abs(x.h - t.h) <= STORE_TRIM_TOL) ?? null;
  const fits = (r: Range | undefined, t: { w: number; h: number }) => !!r && t.w >= r.w[0] && t.w <= r.w[1] && t.h >= r.h[0] && t.h <= r.h[1];
  const kdp = STORE_RULES.kdp.bindings;
  const is = STORE_RULES.ingramspark.bindings;
  const list = items('trims');
  assert.deepEqual(list.map((x) => attr(x.open, 'data-trim')), TRIM_GROUPS.flatMap((g) => TRIM_SIZES.filter((t) => t.group === g).map((t) => t.id)), 'every trim once, in the studio\'s groups');
  for (const { open, li, group } of list) {
    const t = TRIM_SIZES.find((x) => x.id === attr(open, 'data-trim'))!;
    assert.equal(group, t.group, `${t.id}: its group`);
    assert.deepEqual(span(li, 'ln'), [t.label], `${t.id}: label`);
    // the note's store clause (BEUK:kdpcustom wording) is said beside it, as the stores Store-ready? finds below
    const desc = t.note.replace(/ · (?:IngramSpark(?: · KDP paperback as a custom size)?|a custom size at IngramSpark and KDP \(paperback\)|not printed by KDP or IngramSpark)$/, '');
    assert.equal(span(li, 'lf')[0], desc, `${t.id}: the studio's note (the store is said beside it)`);
    const want: string[] = [];
    if (near(kdp.paperback.trims, t) || near(kdp.hardcover.trims, t)) want.push('KDP');
    else if (Object.values(kdp.paperback.custom ?? {}).some((r) => fits(r, t))) want.push('KDP custom trim');
    const hit = near(is.paperback.trims, t) ?? near(is.hardcover.trims, t);
    if (hit) {
      const papers = Object.keys(hit.avail ?? {}).filter((k) => hit.avail![k]);
      want.push(papers.length === 1 && papers[0] === 'premium_color' ? 'IngramSpark, premium colour only' : 'IngramSpark');
    } else if ((['paperback', 'hardcover'] as const).some((b) => Object.values(is[b].custom ?? {}).some((r) => fits(r, t)))) want.push('IngramSpark custom trim');
    assert.equal(attr(open, 'data-stores'), want.join('|'), `${t.id}: stores`);
    assert.equal(span(li, 'lf mf-st')[0], want.length ? want.join(' · ') : 'Not a standard KDP or IngramSpark size', `${t.id}: the visible stores`);
  }
  for (const g of TRIM_GROUPS) {
    const label = new RegExp(`"print\\.group\\.${g}": "([^"]+)"`).exec(studio)![1];
    assert.ok(card('print').includes(`<h5 class="mf-sub">${label.replace(/&/g, '&amp;')} <span>${TRIM_SIZES.filter((t) => t.group === g).length}</span></h5>`), `group ${g}`);
  }
  assert.match(html, new RegExp(`<span class="mf-line">${TRIM_SIZES.length} trim sizes`));
});

test("manifest PRINT: your own size and KDP paperback's custom range are the code's", () => {
  const units = Object.keys(TRIM_CUSTOM_UNITS);
  const p = /<p data-custom-trim data-min="([^"]+)" data-max="([^"]+)" data-units="([^"]+)">([^<]+)<\/p>/.exec(card('print'));
  assert.ok(p, 'the card says what your own size is');
  assert.deepEqual([Number(p[1]), Number(p[2]), p[3]], [TRIM_CUSTOM.min, TRIM_CUSTOM.max, units.join(' ')]);
  assert.ok(p[4].includes(`from ${TRIM_CUSTOM.min} to ${TRIM_CUSTOM.max} in on a side`), 'the visible bounds');
  for (const u of units) assert.ok(new RegExp(`\\b${u}\\b`).test(p[4]), `the visible units name ${u}`);
  const ranges = Object.values(STORE_RULES.kdp.bindings.paperback.custom ?? {});
  assert.ok(ranges.length > 0, 'KDP paperback has a custom range in STORE_RULES');
  for (const r of ranges) assert.deepEqual(r, ranges[0], 'one KDP paperback range for every paper');
  assert.equal(STORE_RULES.kdp.bindings.hardcover.custom, undefined, 'no KDP hardcover custom range');
  assert.ok(STORE_RULES.kdp.sources.includes('https://kdp.amazon.com/en_US/help/topic/G201834180'), 'the code cites G201834180');
  const k = /<p data-kdp-custom data-w="([^"]+)" data-h="([^"]+)">([^<]+)<\/p>/.exec(card('print'));
  assert.ok(k, "the card states KDP paperback's custom range");
  const [w, h] = [ranges[0].w, ranges[0].h];
  assert.deepEqual([k[1], k[2]], [w.join('-'), h.join('-')]);
  assert.ok(k[3].includes(`${w[0]}–${w[1]} in wide × ${h[0]}–${h[1]} in high`) && k[3].includes('G201834180'), 'the visible range and its source');
});

test("the helm's spine lab uses KDP's own per-page factors, the ones Store-ready? cites", () => {
  const ink = (id: string) => STORE_RULES.kdp.inks.find((i) => i.id === id)!.spine!;
  const [white, cream] = [ink('bw_white'), ink('bw_cream')];
  assert.deepEqual([WRAP_PAPERS.white, WRAP_PAPERS.cream], [white, cream], "the studio's wrap computes with the factors the lab shows");
  assert.ok(STORE_RULES.kdp.sources.includes('https://kdp.amazon.com/en_US/help/topic/G201953020'), 'the factors are cited');
  assert.ok(html.includes(`var FACTOR = {white:${white}, cream:${cream}};`), 'the lab computes with them');
  assert.ok(html.includes(`on KDP's own factors: White ${white}″, Cream ${cream}″ per page.`), 'the lab says them');
  assert.ok(html.includes(`"KDP Cream · ${cream}″/page" : "KDP White · ${white}″/page"`), 'the readout says them');
  const spine = 216 * cream;
  assert.ok(html.includes(`Spine&nbsp;&nbsp;<b>${spine.toFixed(2)}″</b> · ${(spine * 25.4).toFixed(2)} mm</div>`), 'the page before script shows the same 216-page cream spine');
});
