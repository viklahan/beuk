// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type PluralForms, type Tables } from '../src/i18n/translate';

/* Every t("…") key studio/src uses must exist in 1.0's English pack. The
   UiKey type already makes tsc (and so the build) fail on a renamed or
   removed key; this scan also covers a call that slips past the type (a
   cast, a plain JS file). */
const SRC = path.join(import.meta.dirname, '..', 'src');
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) return f === 'generated' ? [] : files(p);
    return /\.(tsx?|jsx?)$/.test(f) ? [p] : [];
  });

describe("t() keys are 1.0's", () => {
  it('every t("…") literal in studio/src is a key of the English pack', () => {
    const used: string[] = [];
    const missing: string[] = [];
    for (const f of files(SRC)) {
      for (const m of readFileSync(f, 'utf8').matchAll(/\bt\(\s*(['"`])([^'"`]+)\1/g)) {
        used.push(m[2]!);
        if (!(m[2]! in en)) missing.push(`${path.relative(SRC, f)}: ${m[2]}`);
      }
    }
    expect(used.length).toBeGreaterThan(15);
    expect(missing).toEqual([]);
  });
});


/* The 22 keys 2.0 once kept in an overlay (i18n/next-strings.ts) now live in 1.0's catalog (client/index.html
   UI_STRINGS, the BEUK:next-strings block) and so in every generated pack. Their non-English text is a DRAFT:
   nothing here is approved; V signs off each translation (docs/strings-pending-signoff.md lists them). */
const NEXT_KEYS = [
  'next.textWarning', 'next.textWarningPlural', 'next.markRefused', 'next.snapshotGone', 'next.bookReplaced',
  'next.themes.everyH', 'next.themes.everySub', 'next.themes.account', 'next.themes.deviceOnly', 'next.themes.empty',
  'next.themes.keep', 'next.themes.kept', 'next.themes.removed', 'next.themes.offer', 'next.themes.offerYes',
  'next.themes.offerNo', 'next.themes.moveOffer', 'next.themes.moveYes', 'next.themes.deviceSuffix',
  'next.themes.conflict', 'next.themes.full', 'next.themes.refused',
] as const;
/** The 15 keys Agora Part 0B added (a chapter or picture not arrived in this tab, the waits it causes, a panel's calm
 *  failure note, a chapter whose text never reached the device: R62), each listed for V's sign-off in
 *  docs/strings-pending-signoff.md §15 and its fix rounds. */
const AGORA_0B_KEYS = [
  'next.bodyNotArrived', 'next.notArrived', 'next.notArrivedStamp', 'next.notArrivedPicture', 'next.arriving',
  'next.arrivingShort', 'next.partial', 'next.notArrivedWait', 'next.shelfWaits', 'next.panelFailed', 'next.panelRetry',
  'next.compareWaits', 'next.goalsWait', 'next.goalsNotSaved', 'next.neverStored',
] as const;
/** The 19 keys of Gemini's drop (2026-12-09): the writer's toolbar kerning switch, the Outline's search, add-chapter and
 *  totals, and the Workshop prompt generators' image mood and use-the-book switch; listed for V's sign-off in
 *  docs/strings-pending-signoff.md section 51. */
const DROP_1209_KEYS = [
  'next.kerning.title', 'next.kerning.sampleLabel', 'next.kerning.settingToggle', 'next.kerning.settingDesc',
  'next.ol.searchPh', 'next.ol.searchAria', 'next.ol.addChapter', 'next.ol.wordsTotal', 'next.ol.progressAria',
  'next.ws.imageMood', 'next.ws.mood.auto', 'next.ws.mood.atmospheric', 'next.ws.mood.dramatic', 'next.ws.mood.quiet',
  'next.ws.mood.luminous', 'next.ws.mood.noir', 'next.ws.useBook', 'next.ws.useBookTip', 'next.ws.noBookContext',
] as const;
/** The 80 keys of the Editorial Revision Studio (2026-12-10): Gemini's 74 for Suggest mode, comments, the split view
 *  (`next.rev.*`) and the selection toolbar's name (`next.selBar.aria`), in their own source
 *  src/i18n/strings/revision.json, less the one summary line and plus 7 of the fix pass (the counts in plural forms, the
 *  Suggest-mode refusal); listed for V's sign-off in docs/strings-pending-signoff.md section 53.
 *  2026-12-11 (Suggest anchors, Task 7): `next.rev.waiting`, added by re-check 8 and never counted here (CI red on
 *  #237 at 72b505f3: 105 keys against 104), is removed with the pending rule it named; the set is 104 again.
 *  2026-12-22: 2 for the side pane's Research tab (`next.rev.tabFiles`, `next.rev.tabFilesTip`; sign-off section 81): 106. */
const REVISION_KEYS = Object.keys(
  (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'i18n', 'strings', 'revision.json'), 'utf8')) as { strings: { en: Record<string, string> } }).strings.en,
);
/** The 17 keys of letter spacing on chosen words (BEUK:tracking, 2026-12-10): 14 of Gemini's 17 new `next.kerning.*`
 *  keys as received (the Kerning popover's heading spacing, specimen and selected text) and 3 of Claude's (the
 *  selection bar's Spacing button, its tooltip, the refusal); listed for V's sign-off in
 *  docs/strings-pending-signoff.md section 54. */
const TRACKING_1210_KEYS = [
  'next.kerning.popTitle', 'next.kerning.close', 'next.kerning.specimenLabel', 'next.kerning.specimenReadout', 'next.kerning.fallbackTitle',
  'next.kerning.opticalLabel', 'next.kerning.opticalDesc', 'next.kerning.headingsLabel', 'next.kerning.selectedLabel', 'next.kerning.highlightHint',
  'next.kerning.trackedState', 'next.kerning.stepSnug', 'next.kerning.stepDisplay', 'next.kerning.clear',
  'next.kerning.selBtn', 'next.kerning.selBtnTitle', 'next.kerning.refused',
] as const;
/** Drafts that are the English text: "{label} · {em}" holds no words; Gemini kept "Kern {state} · {em}" and "Display"
 *  in these packs (flagged for V in section 54, not changed). */
const TRACKING_SAME_AS_ENGLISH = new Set([
  ...['es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'mr', 'ja', 'zh-Hans'].map((c) => c + ' next.kerning.trackedState'),
  ...['es', 'de', 'it', 'pt', 'nl', 'pl', 'tr'].map((c) => c + ' next.kerning.specimenReadout'),
  ...['de', 'it', 'nl'].map((c) => c + ' next.kerning.stepDisplay'),
]);
/** The 3 new keys of the spacing controls (2026-12-12): the toolbar button's label, Reset to default and its tooltip;
 *  listed for V's sign-off in docs/strings-pending-signoff.md section 59 (spacing-strings.test.ts). */
const SPACING_1212_KEYS = ['next.kerning.btn', 'next.kerning.reset', 'next.kerning.resetTitle'] as const;
/** The 92 keys of the guided tour (2026-12-12, `next.tour.*`): Gemini's, in their own source
 *  src/i18n/strings/guidedtour.json; listed for V's sign-off in docs/strings-pending-signoff.md section 65
 *  (guided-tour-strings.test.ts). */
const GUIDEDTOUR_KEYS = Object.keys(
  (JSON.parse(readFileSync(path.join(import.meta.dirname, '..', '..', 'src', 'i18n', 'strings', 'guidedtour.json'), 'utf8')) as { strings: { en: Record<string, string> } }).strings.en,
);
const PACKS = path.join(import.meta.dirname, '..', 'src', 'generated', 'packs');
const pack = (code: string): Record<string, string> => JSON.parse(readFileSync(path.join(PACKS, `${code}.json`), 'utf8'));
const holes = (s: string): string[] => [...s.matchAll(/\{[A-Za-z]+\}/g)].map((m) => m[0]).sort();

describe('the next.* keys are in the catalog (step 6)', () => {
  it('there are 22, plus the 15 Agora 0B added, plus the 19 of 2026-12-09, plus the 80 of the revision studio and the 23 of its split pass (2026-12-10: tips, the Delete toast, two lines for the held mode) and 1 of the Suggest rework (2026-12-11: next.rev.rejectAllConfirm, Reject all asks first; unsigned, sign-off section 64) and the 2 of the Research tab (2026-12-22), plus the 17 of letter spacing (2026-12-10), plus the 92 of the guided tour (2026-12-12), and en.json has exactly them under next.', () => {
    expect(NEXT_KEYS.length).toBe(22);
    expect(AGORA_0B_KEYS.length).toBe(15);
    expect(DROP_1209_KEYS.length).toBe(19);
    expect(REVISION_KEYS.length).toBe(106);
    expect(TRACKING_1210_KEYS.length).toBe(17);
    expect(SPACING_1212_KEYS.length).toBe(3);
    expect(GUIDEDTOUR_KEYS.length).toBe(92);
    expect(GUIDEDTOUR_KEYS.every((k) => k.startsWith('next.tour.'))).toBe(true);
    expect(REVISION_KEYS.every((k) => k.startsWith('next.rev.') || k === 'next.selBar.aria')).toBe(true);
    expect(Object.keys(en).filter((k) => k.startsWith('next.')).sort()).toEqual([...NEXT_KEYS, ...AGORA_0B_KEYS, ...DROP_1209_KEYS, ...REVISION_KEYS, ...TRACKING_1210_KEYS, ...SPACING_1212_KEYS, ...GUIDEDTOUR_KEYS].sort());
  });
  it('letter spacing\'s 17: every interface language has each, as non-empty text with the English placeholders, its own text but where named', () => {
    const e = pack('en');
    for (const code of meta.order) {
      const p = pack(code);
      for (const k of TRACKING_1210_KEYS) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(e[k]!));
        if (code !== 'en') expect(p[k] === e[k], `${code} ${k} is the English text`).toBe(TRACKING_SAME_AS_ENGLISH.has(code + ' ' + k));
      }
    }
  });
  it('the refusal says what blocks spacing: a "{", a "}" or text kept as typed, and no longer a line break (review fix pass, 2026-12-11: spacing over a line break is set line by line)', () => {
    const lineBreak: Record<string, string> = { en: 'line break', es: 'salto de línea', fr: 'saut de ligne', de: 'Zeilenumbruch', it: 'a capo', pt: 'quebra de linha', nl: 'regeleinde', pl: 'podział wiersza', ru: 'перенос строки', tr: 'satır sonu', ar: 'فاصل سطر', hi: 'पंक्ति-विराम', mr: 'ओळ-खंड', ja: '改行', 'zh-Hans': '换行' };
    for (const code of meta.order) {
      const r = pack(code)['next.kerning.refused']!;
      expect(lineBreak[code], code).toBeTruthy();
      expect(r.includes(lineBreak[code]!), `${code}: ${r}`).toBe(false);
      expect(r.includes('{') && r.includes('}'), `${code}: ${r}`).toBe(true);
    }
  });
  it('every interface language has every key, as non-empty text, with the English placeholders byte for byte', () => {
    const e = pack('en');
    for (const code of meta.order) {
      const p = pack(code);
      // (the revision studio's keys: editorial-revision.test.tsx, which names the four that are the same word in English)
      for (const k of [...NEXT_KEYS, ...DROP_1209_KEYS]) {
        expect(typeof p[k] === 'string' && p[k] !== '', `${code} ${k}`).toBe(true);
        expect(holes(p[k]!), `${code} ${k}`).toEqual(holes(e[k]!));
        if (code !== 'en') expect(p[k], `${code} ${k} is still the English placeholder`).not.toBe(e[k]);
      }
    }
  });
  it('the "this device" name in the conflict text is the suffix (trimmed), in every language', () => {
    for (const code of meta.order) {
      const p = pack(code);
      expect(p['next.themes.conflict'], code).toContain(p['next.themes.deviceSuffix']!.trim());
    }
  });
  it('the overlay is gone: no next-strings.ts, and nothing imports it', () => {
    expect(existsSync(path.join(SRC, 'i18n', 'next-strings.ts'))).toBe(false);
    const users = files(SRC).filter((f) => /next-strings/.test(readFileSync(f, 'utf8')));
    expect(users.map((f) => path.relative(SRC, f))).toEqual([]);
  });
  it('docs/strings-pending-signoff.md lists every key as a draft, and approves none of them', () => {
    const doc = readFileSync(path.join(import.meta.dirname, '..', '..', 'docs', 'strings-pending-signoff.md'), 'utf8');
    expect(doc.toLowerCase()).toContain('not approved');
    for (const k of [...NEXT_KEYS, ...DROP_1209_KEYS, ...TRACKING_1210_KEYS]) expect(doc, k).toContain('`' + k + '`');
    expect(doc.toLowerCase()).not.toMatch(/\bapproved by\b|\bsigned off by v\b/);
  });
});

/* The revision studio's counts read right in every language (fix pass, 2026-12-10): t's count picks the CLDR
   category (UI_PLURAL_FORMS' extra forms for Polish, Russian and Arabic), then the key for "one", then its Plural twin. */
describe("the revision studio's counts are in each language's plural forms", () => {
  const tr = (code: string, key: string, count: number) =>
    translate({ packs: { en: pack('en'), [code]: pack(code) } as Tables['packs'], pluralForms: meta.pluralForms as PluralForms }, code, key, { count, n: count });
  it.each([
    ['en', 'next.rev.summarySug', 1, '1 suggestion'],
    ['en', 'next.rev.summarySug', 2, '2 suggestions'],
    ['en', 'next.rev.summaryCom', 1, '1 comment'],
    ['en', 'next.rev.summaryCom', 0, '0 comments'],
    ['en', 'next.rev.acceptedToast', 1, 'Accepted 1 suggestion'],
    ['en', 'next.rev.rejectedToast', 3, 'Dismissed 3 suggestions'],
    ['fr', 'next.rev.summaryCom', 0, '0 commentaire'],
    ['fr', 'next.rev.summaryCom', 2, '2 commentaires'],
    ['de', 'next.rev.summarySug', 2, '2 Vorschläge'],
    ['pl', 'next.rev.summarySug', 1, '1 sugestia'],
    ['pl', 'next.rev.summarySug', 3, '3 sugestie'],
    ['pl', 'next.rev.summarySug', 5, '5 sugestii'],
    ['pl', 'next.rev.summaryCom', 22, '22 komentarze'],
    ['pl', 'next.rev.summaryCom', 25, '25 komentarzy'],
    ['ru', 'next.rev.summarySug', 1, '1 предложение'],
    ['ru', 'next.rev.summarySug', 3, '3 предложения'],
    ['ru', 'next.rev.summarySug', 5, '5 предложений'],
    ['ru', 'next.rev.summaryCom', 21, '21 комментарий'],
    ['ar', 'next.rev.summarySug', 2, 'مقترحان'],
    ['ar', 'next.rev.summarySug', 4, '4 مقترحات'],
    ['ar', 'next.rev.summaryCom', 11, '11 تعليقًا'],
  ] as const)('%s %s × %d → %s', (code, key, count, want) => {
    expect(tr(code, key, count)).toBe(want);
  });
});
