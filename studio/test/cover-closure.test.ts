// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { extractStudioSource } from '../../src/book/studio/closure';
import { CLOSURE_NAMES, CLOSURE_SUPPLIED } from '../src/generated/closure.js';
import { studioHtml } from './one-source';

/* Wave 4c, task 1 — constraint 40 (review focus #1): the painters are 1.0's code, and the browser closure's wrap names
   and the server's WRAP_CLOSURE (src/book/wrap/closure.ts) are the same source text. Every name the server lifts for
   the wrap is lifted into the browser closure too (bar the string tables and the interface language, which the browser
   studio supplies: `t`, UI_STRINGS, uiLangState and t()'s plural helpers), and each declaration's text there equals
   the server's extraction of it, character for character. tests/book-wrap-closure.test.ts and
   book-wrap-parity.test.ts stay as they are (the server side is not touched). */

const WRAP_TS = fileURLToPath(new URL('../../src/book/wrap/closure.ts', import.meta.url));
const CLOSURE_JS = fileURLToPath(new URL('../src/generated/closure.js', import.meta.url));

/** WRAP_CLOSURE and WRAP_ROOTS, read out of the server's source (importing it would load @napi-rs/canvas). */
function wrapList(name: 'WRAP_CLOSURE' | 'WRAP_ROOTS'): string[] {
  const src = readFileSync(WRAP_TS, 'utf8');
  const m = new RegExp('export const ' + name + ': readonly string\\[\\] = \\[([\\s\\S]*?)\\];').exec(src);
  if (!m) throw new Error(`src/book/wrap/closure.ts no longer declares ${name}`);
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
}
/** The browser studio's own names (never lifted: the studio supplies them). */
const SUPPLIED_BY_BROWSER = /^(UI_STRINGS|UI_PLURAL_FORMS|uiLangState|tCountForm|uiPluralCategory|uiPluralRulesCache|t|printCounts)$/;

const declNames = (st: ts.Statement): string[] => {
  if ((ts.isFunctionDeclaration(st) || ts.isClassDeclaration(st)) && st.name) return [st.name.text];
  if (ts.isVariableStatement(st)) return st.declarationList.declarations.flatMap((d) => (ts.isIdentifier(d.name) ? [d.name.text] : []));
  return [];
};
function byName(statements: readonly ts.Statement[], sf: ts.SourceFile): Map<string, string> {
  const out = new Map<string, string>();
  for (const st of statements) for (const n of declNames(st)) out.set(n, st.getText(sf));
  return out;
}

describe("wave 4c: the wrap painters are 1.0's, the same text as the server's WRAP_CLOSURE (constraint 40)", () => {
  it('every WRAP_CLOSURE name the browser does not supply is lifted into the browser closure', () => {
    const wrap = wrapList('WRAP_CLOSURE');
    expect(wrap.length).toBe(164); // 160 + hcSignature, printCountKnown, printCounts and printPageCount (BEUK:typeset, 2026-12-25: the spine follows the counted pages when the desk has counted the book; printCounts is the studio's one record, supplied to the browser's closure; every other name checked lifted, its text equal to the server's, before this count moved). Before: 157 + dropWriterNotes, CONTAINER_OPEN_RE and CONTAINER_CLOSE_RE (BEUK:writernote, 2026-12-11: countWordsRaw takes a writer's note out of the word count, and the wrap's spine estimate reads countWords; every name checked lifted, its text equal to the server's, before this count moved). Before: 154 + POEM_ALIGNS, POEM_BGS and POEM_GAPS (BEUK:poemmode, second round, 2026-12-11: normalizeSection keeps verseAlign, stanzaGap and poemBg only from them; every name checked lifted, its text equal to the server's, before this count moved). Before: 152 + inlineEscRead and TRK_STRIP_RE (BEUK:tracking, 2026-12-11: the one reading of the escapes and of a span's syntax under inlineTagsStrip; every name checked lifted, its text equal to the server's, before this count moved). Before: 150 + normalizeSceneCard and SC_TITLE_MAX (what normalizeSceneCards reads, 2026-12-09). Before: 149 + normalizeSceneCards (scene cards: the book's normalize reads them, 2026-12-09). Before: 146 + inlineBalanced, inlineMarksRead and inlineTagsStrip (BEUK:supsubs, the three marks read and taken off, 2026-12-09). Before: 144 + sectionWordsById, sectionWordsRecounts (BEUK:typingperf, fix/e2e-wave6: a section's word count is found again by its id across the 2.0 studio's new copies of the book, as the import card draws); 143 + KDP_SPINE_IN (fix/wrap-spine-factors: WRAP_PAPERS reads KDP's published spine factors from the one table Store-ready cites); 137 + TRIM_CUSTOM_MAX_IN, TRIM_CUSTOM_MIN_IN, TRIM_CUSTOM_RE, TRIM_CUSTOM_UNITS, trimCustomOf, trimNum (BEUK:customtrim: trimSize reads the writer's own size, printTrim "custom-<w>x<h><unit>"); 135 + SCRIPT_FONTS, scriptStack (BEUK:scriptfonts: the font stack puts the book's own Indic script face first, read from SCRIPT_FONTS); 132 + COVER_ZOOM_MAX, coverArtPlace, coverArtRect (BEUK:coverpan: the cover picture's move and zoom, which the wrap's front panel paints); 130 + noteLeadRe, noteMarkRe (BEUK:notelabels: countWordsClean takes a note's mark out under any label the writer typed); 127 + PLATE_FITS (BEUK:platefit: normalizeSection keeps plateFit only from it) + countWordsClean, wordsOfClean (BEUK:importtally: countWordsRaw split, its result unchanged)
    const browserOwn = wrap.filter((n) => SUPPLIED_BY_BROWSER.test(n));
    expect(browserOwn.sort()).toEqual(['UI_PLURAL_FORMS', 'UI_STRINGS', 'printCounts', 't', 'tCountForm', 'uiLangState', 'uiPluralCategory', 'uiPluralRulesCache'].sort());
    expect(CLOSURE_SUPPLIED).toEqual(expect.arrayContaining(['t', 'UI_STRINGS', 'uiLangState', 'printCounts']));
    const missing = wrap.filter((n) => !SUPPLIED_BY_BROWSER.test(n) && !CLOSURE_NAMES.includes(n));
    expect(missing).toEqual([]);
    for (const r of wrapList('WRAP_ROOTS')) expect(CLOSURE_NAMES).toContain(r);
  });

  it("each wrap declaration's text in the browser closure equals the server's extraction of it", () => {
    const wrap = wrapList('WRAP_CLOSURE').filter((n) => !SUPPLIED_BY_BROWSER.test(n));
    const server = extractStudioSource(studioHtml(), wrap, { listRef: 'studio/test/cover-closure.test.ts', api: '', stringTables: false });
    const sfS = ts.createSourceFile('wrap.js', server.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const s = byName(sfS.statements, sfS);
    const gen = readFileSync(CLOSURE_JS, 'utf8');
    const sfB = ts.createSourceFile('closure.js', gen, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const create = sfB.statements.find((st): st is ts.FunctionDeclaration => ts.isFunctionDeclaration(st) && st.name?.text === 'createClosure');
    expect(create?.body).toBeTruthy();
    const b = byName(create!.body!.statements, sfB);
    const unequal: string[] = [];
    for (const n of wrap) {
      expect(s.has(n), `the server lifts ${n}`).toBe(true);
      expect(b.has(n), `the browser lifts ${n}`).toBe(true);
      if (s.get(n) !== b.get(n)) unequal.push(n);
    }
    expect(unequal).toEqual([]);
    expect(wrap.length).toBe(156); // 153 + hcSignature, printCountKnown and printPageCount (BEUK:typeset, 2026-12-25). Before: 150 + dropWriterNotes, CONTAINER_OPEN_RE and CONTAINER_CLOSE_RE (BEUK:writernote, 2026-12-11: countWordsRaw takes a writer's note out of the word count, and the wrap's spine estimate reads countWords; every name checked lifted, its text equal to the server's, before this count moved). Before: 147 + POEM_ALIGNS, POEM_BGS and POEM_GAPS (BEUK:poemmode, second round, 2026-12-11: normalizeSection keeps verseAlign, stanzaGap and poemBg only from them; every name checked lifted, its text equal to the server's, before this count moved). Before: 145 + inlineEscRead and TRK_STRIP_RE (BEUK:tracking, 2026-12-11: the one reading of the escapes and of a span's syntax under inlineTagsStrip; every name checked lifted, its text equal to the server's, before this count moved). Before: 143 + normalizeSceneCard and SC_TITLE_MAX (what normalizeSceneCards reads, 2026-12-09). Before: 142 + normalizeSceneCards (scene cards: the book's normalize reads them, 2026-12-09). Before: 139 + inlineBalanced, inlineMarksRead and inlineTagsStrip (BEUK:supsubs, the three marks read and taken off, 2026-12-09). Before: 137 + sectionWordsById, sectionWordsRecounts (BEUK:typingperf, fix/e2e-wave6); 136 + KDP_SPINE_IN (fix/wrap-spine-factors); 130 + the six of BEUK:customtrim; 128 + SCRIPT_FONTS, scriptStack (BEUK:scriptfonts); 125 + COVER_ZOOM_MAX, coverArtPlace, coverArtRect (BEUK:coverpan); 123 + noteLeadRe, noteMarkRe (BEUK:notelabels); 120 + PLATE_FITS (BEUK:platefit) + countWordsClean, wordsOfClean (BEUK:importtally)
  });
});
