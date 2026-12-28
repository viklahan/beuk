// @vitest-environment node
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { extractStudioSource } from '../../src/book/studio/closure';
import { CLOSURE_NAMES, CLOSURE_ROOTS, CLOSURE_SUPPLIED } from '../src/generated/closure.js';
import { studioHtml } from './one-source';

/* Wave 5a, task 1 — constraint 52 (review focus #1): ONE BUILDER. The browser's buildEpubBlob (and the package code
   under it: epubFiles, the accessibility audit and stamp, the manifest properties) is 1.0's code lifted from the same
   source as the server's EPUB_CLOSURE (src/book/epub/closure.ts): every name the server lifts for the EPUB is lifted
   into the browser closure too (bar the string tables, the interface language and `$`, which the browser studio
   supplies), and each declaration's text there equals the server's extraction of it, character for character (as
   wave 4c's test does for WRAP_CLOSURE). tests/book-epub-closure.test.ts and book-epub-parity.test.ts stay as they are. */

const EPUB_TS = fileURLToPath(new URL('../../src/book/epub/closure.ts', import.meta.url));
const CLOSURE_JS = fileURLToPath(new URL('../src/generated/closure.js', import.meta.url));

/** EPUB_CLOSURE, EPUB_ROOTS and EPUB_SUPPLIED, read out of the server's source (no import: it loads node workers). */
function epubList(name: 'EPUB_CLOSURE' | 'EPUB_ROOTS' | 'EPUB_SUPPLIED'): string[] {
  const src = readFileSync(EPUB_TS, 'utf8');
  const m = new RegExp('export const ' + name + ': readonly string\\[\\] = \\[([\\s\\S]*?)\\];').exec(src);
  if (!m) throw new Error(`src/book/epub/closure.ts no longer declares ${name}`);
  return [...m[1]!.matchAll(/'([^']+)'/g)].map((x) => x[1]!);
}
/** The browser studio's own names (never lifted: it supplies them) — the string tables, t() and its plural helpers,
 *  the interface language, and `$` (1.0's getElementById, 2.0's page: src/environment/page.ts). */
const SUPPLIED_BY_BROWSER = /^(UI_STRINGS|UI_PLURAL_FORMS|uiLangState|tCountForm|uiPluralCategory|uiPluralRulesCache|t|\$)$/;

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

describe("wave 5a: the browser's EPUB code is 1.0's, the same text as the server's EPUB_CLOSURE (constraint 52)", () => {
  it('every EPUB_CLOSURE name the browser does not supply is lifted, and every EPUB_ROOT is a root of the browser closure', () => {
    const epub = epubList('EPUB_CLOSURE');
    expect(epub.length).toBe(430); // 428 + printContentsCss and printFolioPos (BEUK:tocnumbers, 2026-12-26); before that 426 + headNumLine and indicHeadWords (BEUK:indicheads, 2026-12-26: "మొదటి అధ్యాయం" is printed as written, not "Chapter మొదటి"; lifted, their text equal to the server's by the checks here). Before: 425 + bookMinLeading (BEUK:scriptfonts, 2026-12-26: Nastaliq's leading in titles and tables). Before: 424 + printedWord (BEUK:nineindic, 2026-12-25: the chapter and contents words of the nine Indian languages; lifted, its text equal to the server's by the checks here). Before: 422 + typesetDrawn and typesetSt (BEUK:typeset, 2026-12-25: the drawn pages name the print files of the faces; each lifted and its text equal to the server's by the checks here). Before: 413 + the nine of Poem Mode v1.1 (POEM_LINE_ENTITIES, POEM_PRINT_STARTS, contentsLabel, firstLineEntries, poemFirstLine, poemLineText, printPoemStartCss, printPoemStartOf, tocHeadingDefault; 2026-12-22, each lifted and its text equal to the server's by the checks here). Before: 412 + chapterNumShown (BEUK:barechapter, 2026-12-20: chapterOpeningHtml sets a bare "Chapter One" once; checked lifted, its text equal to the server's, before this count moved). Before: 403 + the nine of BEUK:signatures (signatureArgs, signatureCaptionLines, signatureCssRules, signatureFontClass, signatureFontOf, signatureFonts, signatureFontsUsed, signatureGlyphHtml, titlePageSignatureOf: a `::: signature` block and the title page's signature, set in the signature's own font; every name checked lifted, its text equal to the server's, before this count moved). Before: 397 + the six of BEUK:dropcapheight (DROPCAP_METRICS, dropcapFaceMetrics, dropcapFacesOf, dropcapSfntCache, dropcapSfntMetrics, dropcapSize: the drop cap is sized from its faces' metrics to span its setting's lines). Before: 392 + the five names of the small accent lines' derived shade (2026-12-12): COLOUR_KICKER_FADE, COLOUR_KICKER_TARGETS, colourKickerOnPage, colourKickerRatio, colourKickerShade -- // 383 + POEM_ALIGNS, POEM_BGS, POEM_BG_SPEC, POEM_GAPS, poemBgOf, poemCssUse, poemGapOf, poemKeepOf and printPoemUse (BEUK:poemmode, second round, 2026-12-11: right, stanza spacing, keep whole and a paper; poemSeg reads them, buildBookCss and printLayoutCss ask what the book uses; every name checked lifted, its text equal to the server's, before this count moved). Before: 382 + dropWriterNotes (2026-12-11: a `::: note` block, the writer's own, is left out of every output; checked lifted, its text equal to the server's, before this count moved). Before: 379 + inlineTrackRead, inlineEscRead and TRK_STRIP_RE (BEUK:tracking, 2026-12-10/11: the spaced span inlineMd sets, and the one reading of the escapes and of a span's syntax under inlineTagsStrip; every name checked lifted, its text equal to the server's, before this count moved). Before: 377 + normalizeSceneCard and SC_TITLE_MAX (what normalizeSceneCards reads, 2026-12-09). Before: 376 + normalizeSceneCards (scene cards: the book's normalize reads them, 2026-12-09). Before: 373 + inlineBalanced, inlineMarksRead and inlineTagsStrip (BEUK:supsubs, the three marks read and taken off, 2026-12-09). Before: 371 + KERNINGS and kerningOf (BEUK:finetune, the book's kerning, 2026-12-08). Before: 370 + composeBookCss (engine extraction step 2, BEUK:bookcss: buildBookCss's stylesheet is src/book/css/bookCss.ts, generated into the page; buildBookCss calls it). Before: 362 + CHAPTER_TITLE_EM, TITLE_SCALES, TITLE_TRACKINGS, fineStep, titleFineTuneRules, titleScaleOf, titleScaledEm, titleTrackingOf (BEUK:finetune: the chapter title's size and spacing steps). Before: 360 + epubPlanPage, epubTocHrefOf (BEUK:taskbusy: epubFiles writes each section page through epubPlanPage, which a task's build calls ahead, a slice at a time). Before: 358 + epubFilesOf, epubNoBackdrops (BEUK:kindlebackdrop: the KDP preset's file leaves chapter backdrops out). Before: 356 + sectionWordsById, sectionWordsRecounts (BEUK:typingperf, fix/e2e-wave6: a section's word count is found again by its id across the 2.0 studio's new copies of the book, as the import card draws). Before: 350 + TRIM_CUSTOM_MAX_IN, TRIM_CUSTOM_MIN_IN, TRIM_CUSTOM_RE, TRIM_CUSTOM_UNITS, trimCustomOf, trimNum (BEUK:customtrim: trimSize reads the writer's own size, printTrim "custom-<w>x<h><unit>"). Before: 349 + bookLeading (BEUK:scriptfonts: an Urdu book's Nastaliq needs a line-height of at least 2; every other book keeps its theme's). Before: 348 + scriptStack (BEUK:scriptfonts: the script faces in the font stack follow the book, its own Indic face first). Before: 345 + ARC_META_PROPERTY, ARC_OPF_PREFIX, ARC_PUBLIC_ID_RE (ARC copy import: an imported ARC copy's reader id written back into its package). Before: 343 + acrossSetsBackdropAside, backdropInEffect (Across both pages, bb31253: an across chapter's backdrop is set aside on one-page views). Before: 342 + COVER_ZOOM_MAX (BEUK:coverpan: normalizeCoverRecipe holds a cover picture's zoom to it). Before: 340 + poemAlignOf, poemSeg (BEUK:poemmode: a poem chapter's running text is set by the verse block's renderer). Before: 339 + noteAsTyped (BEUK:noteletters: a sign or one letter is shown as typed). Before: 335 + the note marks' 4 (BEUK:notemarks: NOTE_KEY, noteIsMark, noteMarkShown, noteIdOf: a note under a mark of the writer's, "*", is shown under that mark). Before: the lists' six and the note labels' twelve together. Lists: + LIST_TYPED, listTypedOf, listSeriesOf, listRoman, listToRoman, listMarkShown (BEUK:listmarkstyped: a list holds the mark the writer typed) + looseListBlocks ( … Notes: 317 + the note labels' 12 (BEUK:notelabels: NOTE_DEF_RE, NOTE_NAMED_RE, noteBookShown, noteDefLabel, noteDefOf, noteLabelOf, noteLeadRe, noteMarkRe, noteMarksIn, noteNumberRe, notesAsShown, notesShownCache: a note is read by the label the writer typed, and the typeset page shows the number worked out from it); + looseListBlocks (BEUK:looselists: a list parted by blank lines is read as one list); 301 + picDataSrc (wave 7b, 1.0 fix 3d34720) + PLATE_FITS, plateFitOf, bookHasWholePlate (BEUK:platefit) + the table block's 9 (BEUK:table: TABLE_BAR_RE, TABLE_NUM_RE, tableCellBare, tableCellHtml, tableCellShort, tableHasHeader, tableNumericCols, tableParts, tableRowCells) + countWordsClean, wordsOfClean (BEUK:importtally: countWordsRaw split, its result unchanged)
    const browserOwn = epub.filter((n) => SUPPLIED_BY_BROWSER.test(n));
    expect(browserOwn.sort()).toEqual(['$', 'UI_PLURAL_FORMS', 'UI_STRINGS', 't', 'tCountForm', 'uiLangState', 'uiPluralCategory', 'uiPluralRulesCache'].sort());
    expect(CLOSURE_SUPPLIED).toEqual(expect.arrayContaining(['t', 'UI_STRINGS', 'uiLangState', '$']));
    // the EPUB build's own supplied names are the browser's too (state, toast, samplePicsRequire, JSZip)
    expect(CLOSURE_SUPPLIED).toEqual(expect.arrayContaining(epubList('EPUB_SUPPLIED')));
    const missing = epub.filter((n) => !SUPPLIED_BY_BROWSER.test(n) && !CLOSURE_NAMES.includes(n));
    expect(missing).toEqual([]);
    for (const r of epubList('EPUB_ROOTS')) expect(CLOSURE_ROOTS).toContain(r);
    // what the export modal runs (wave 5a): lifted, never supplied
    for (const n of ['buildEpubBlob', 'epubFiles', 'buildEpub', 'buildMarkdown', 'buildStandaloneHtml', 'validateEpubPackage', 'auditAccessibility', 'refreshExportTree', 'initExport']) {
      expect(CLOSURE_NAMES, n).toContain(n);
      expect(CLOSURE_SUPPLIED, n).not.toContain(n);
    }
  });

  it("each EPUB declaration's text in the browser closure equals the server's extraction of it (buildEpubBlob included)", () => {
    const epub = epubList('EPUB_CLOSURE').filter((n) => !SUPPLIED_BY_BROWSER.test(n));
    const server = extractStudioSource(studioHtml(), epub, { listRef: 'studio/test/export-closure.test.ts', api: '', stringTables: false });
    const sfS = ts.createSourceFile('epub.js', server.code, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const s = byName(sfS.statements, sfS);
    const gen = readFileSync(CLOSURE_JS, 'utf8');
    const sfB = ts.createSourceFile('closure.js', gen, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const create = sfB.statements.find((st): st is ts.FunctionDeclaration => ts.isFunctionDeclaration(st) && st.name?.text === 'createClosure');
    expect(create?.body).toBeTruthy();
    const b = byName(create!.body!.statements, sfB);
    const unequal: string[] = [];
    for (const n of epub) {
      expect(s.has(n), `the server lifts ${n}`).toBe(true);
      expect(b.has(n), `the browser lifts ${n}`).toBe(true);
      if (s.get(n) !== b.get(n)) unequal.push(n);
    }
    expect(unequal).toEqual([]);
    expect(epub.length).toBe(422); // 420 + printContentsCss and printFolioPos (BEUK:tocnumbers, 2026-12-26); before that 418 + headNumLine and indicHeadWords (BEUK:indicheads, 2026-12-26: "మొదటి అధ్యాయం" is printed as written, not "Chapter మొదటి"). Before: 417 + bookMinLeading (BEUK:scriptfonts, 2026-12-26). Before: 416 + printedWord (BEUK:nineindic, 2026-12-25). Before: 414 + typesetDrawn and typesetSt (BEUK:typeset, 2026-12-25). Before: 405 + the nine of Poem Mode v1.1 (POEM_LINE_ENTITIES, POEM_PRINT_STARTS, contentsLabel, firstLineEntries, poemFirstLine, poemLineText, printPoemStartCss, printPoemStartOf, tocHeadingDefault; 2026-12-22, each lifted and its text equal to the server's by the checks here). Before: 404 + chapterNumShown (BEUK:barechapter, 2026-12-20). Before: 395 + the nine of BEUK:signatures (signatureArgs, signatureCaptionLines, signatureCssRules, signatureFontClass, signatureFontOf, signatureFonts, signatureFontsUsed, signatureGlyphHtml, titlePageSignatureOf; every name checked lifted, its text equal to the server's, before this count moved). Before: 389 + the six of BEUK:dropcapheight. Before: 384 + the five names of the small accent lines' derived shade (2026-12-12), before that: 375 + POEM_ALIGNS, POEM_BGS, POEM_BG_SPEC, POEM_GAPS, poemBgOf, poemCssUse, poemGapOf, poemKeepOf and printPoemUse (BEUK:poemmode, second round, 2026-12-11: right, stanza spacing, keep whole and a paper; poemSeg reads them, buildBookCss and printLayoutCss ask what the book uses; every name checked lifted, its text equal to the server's, before this count moved). Before: 374 + dropWriterNotes (2026-12-11, the writer's notes left out). Before: 371 + inlineTrackRead, inlineEscRead and TRK_STRIP_RE (BEUK:tracking, 2026-12-10/11: the spaced span inlineMd sets, and the one reading of the escapes and of a span's syntax under inlineTagsStrip; every name checked lifted, its text equal to the server's, before this count moved). Before: 369 + normalizeSceneCard and SC_TITLE_MAX (what normalizeSceneCards reads, 2026-12-09). Before: 368 + normalizeSceneCards (scene cards: the book's normalize reads them, 2026-12-09). Before: 365 + inlineBalanced, inlineMarksRead and inlineTagsStrip (BEUK:supsubs, the three marks read and taken off, 2026-12-09). Before: 363 + KERNINGS and kerningOf (BEUK:finetune, the book's kerning, 2026-12-08). Before: 362 + composeBookCss (engine extraction step 2, BEUK:bookcss). Before: 354 + the 8 BEUK:finetune declarations (CHAPTER_TITLE_EM, TITLE_SCALES, TITLE_TRACKINGS, fineStep, titleFineTuneRules, titleScaleOf, titleScaledEm, titleTrackingOf). Before: 352 + epubPlanPage, epubTocHrefOf (BEUK:taskbusy). Before: 350 + epubFilesOf, epubNoBackdrops (BEUK:kindlebackdrop). Before: 348 + sectionWordsById, sectionWordsRecounts (BEUK:typingperf, fix/e2e-wave6). Before: 342 + the six of BEUK:customtrim. Before: 341 + bookLeading (BEUK:scriptfonts: Nastaliq's leading floor). Before: 340 + scriptStack (BEUK:scriptfonts: the stack follows the book). Before: 337 + ARC_META_PROPERTY, ARC_OPF_PREFIX, ARC_PUBLIC_ID_RE (ARC copy import, the reader id in the package). Before: 335 + acrossSetsBackdropAside, backdropInEffect (Across both pages, bb31253: an across chapter's backdrop is set aside on one-page views). Before: 334 + COVER_ZOOM_MAX (BEUK:coverpan). Before: 332 + poemAlignOf, poemSeg (BEUK:poemmode). Before: 331 + noteAsTyped (BEUK:noteletters). Before: 327 + the note marks' 4 (BEUK:notemarks). Before: the lists' six and the note labels' twelve together. Lists: + the six of BEUK:listmarkstyped + looseListBlocks (BEUK:looselists); 293 + picDataSrc (wave 7b, 1.0 fix 3d34720) + PLATE_FITS, plateFitOf, bookHasWholePlate (B … Notes: 309 + the note labels' 12 (BEUK:notelabels); + looseListBlocks (BEUK:looselists); 293 + picDataSrc (wave 7b, 1.0 fix 3d34720) + PLATE_FITS, plateFitOf, bookHasWholePlate (BEUK:platefit) + the table block's 9 (BEUK:table: TABLE_BAR_RE, TABLE_NUM_RE, tableCellBare, tableCellHtml, tableCellShort, tableHasHeader, tableNumericCols, tableParts, tableRowCells) + countWordsClean, wordsOfClean (BEUK:importtally)
    expect(b.get('buildEpubBlob')).toBe(s.get('buildEpubBlob'));
    expect(b.get('buildEpubBlob')).toMatch(/new JSZip\(\)/);
  });
});

/* Locked review copy (design 2026-11-06), task 1 — global constraint 5 (one source): 1.0's PDF lock (BEUK:lockcopy) is
   lifted into the main closure, never supplied and never copied: each of its declarations' text there equals 1.0's.
   Task 2: and the DOCX lock (lockDocxBytes), in the same block. The EPUB counts above do not move (the lock is no part
   of the EPUB build). */
describe('locked review copy: the PDF and DOCX locks are 1.0\'s, lifted (constraint 5)', () => {
  it('lockPdfBytes, lockSaslPrep and lockDocxBytes are roots of the main closure, and the whole BEUK:lockcopy block is 1.0\'s text', () => {
    for (const n of ['lockPdfBytes', 'lockSaslPrep', 'lockDocxBytes']) {
      expect(CLOSURE_ROOTS, n).toContain(n);
      expect(CLOSURE_SUPPLIED, n).not.toContain(n);
    }
    const html = studioHtml();
    const block = html.slice(html.indexOf('/* ==== BEUK:lockcopy ===='), html.indexOf('/* ==== /BEUK:lockcopy ==== */'));
    const sfH = ts.createSourceFile('lock.js', block, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const one = byName(sfH.statements, sfH);
    expect(one.size).toBe(68); // every top-level declaration of the block: task 1's 32, task 2's 15, task 3's 17, task 4's 2 (lockAccessNote, lockAccessRefresh), the fix wave's 2 (lockSha512Compress, lockSha512Js)
    const gen = readFileSync(CLOSURE_JS, 'utf8');
    const sfB = ts.createSourceFile('closure.js', gen, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const create = sfB.statements.find((st): st is ts.FunctionDeclaration => ts.isFunctionDeclaration(st) && st.name?.text === 'createClosure');
    const b = byName(create!.body!.statements, sfB);
    for (const [n, text] of one) expect(b.get(n), n).toBe(text);
  });

  /* Task 3: the controls and the download points' halves. The Word file and the manuscript reach them through 1.0's
     downloadDocx / msDownload (main closure); the print-ready panel (print's module) lifts the PDF dialog and the PDF
     lock with it, and the plan line (the shelf's module) the day-22 note: each module's copy is 1.0's text, never a
     second version. */
  it("task 3: the lock controls are roots of the main closure, and the print and shelf modules' lifted copies of the block are 1.0's text", () => {
    for (const n of ['lockFieldsRead', 'lockFieldsClear', 'lockCopyAllowed', 'lockFieldsRender', 'lockPlanNote', 'lockPdfOpen', 'lockedPdfDownload']) {
      expect(CLOSURE_ROOTS, n).toContain(n);
      expect(CLOSURE_SUPPLIED, n).not.toContain(n);
    }
    const html = studioHtml();
    const block = html.slice(html.indexOf('/* ==== BEUK:lockcopy ===='), html.indexOf('/* ==== /BEUK:lockcopy ==== */'));
    const sfH = ts.createSourceFile('lock.js', block, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const one = byName(sfH.statements, sfH);
    const lifted = (file: string, fn: string) => {
      const gen = readFileSync(fileURLToPath(new URL('../src/generated/' + file, import.meta.url)), 'utf8');
      const sf = ts.createSourceFile(file, gen, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
      const create = sf.statements.find((st): st is ts.FunctionDeclaration => ts.isFunctionDeclaration(st) && st.name?.text === fn);
      expect(create?.body, fn).toBeTruthy();
      return byName(create!.body!.statements, sf);
    };
    const print = lifted('closure-print.js', 'createPrintClosure');
    const shelf = lifted('closure-cloud.js', 'createCloudClosure');
    // what each reaches: the print panel the PDF dialog and the PDF lock; the plan line the day-22 note
    for (const n of ['lockPdfOpen', 'lockPdfDialog', 'lockedPdfDownload', 'lockPdfBytes', 'lockCopyAllowed']) expect(print.has(n), 'print lifts ' + n).toBe(true);
    for (const n of ['lockPlanNote', 'lockAccessNote', 'lockAccessRefresh', 'lockFieldsRender', 'lockCopyAllowed']) expect(shelf.has(n), 'the shelf lifts ' + n).toBe(true);
    let compared = 0;
    for (const [n, text] of one) {
      for (const [where, m] of [['print', print], ['shelf', shelf]] as const) {
        if (!m.has(n)) continue;
        compared++;
        expect(m.get(n), where + ' ' + n).toBe(text);
      }
    }
    expect(compared).toBeGreaterThan(8);
  });
});
