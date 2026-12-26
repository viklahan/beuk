/* BEUK:docx — the Word export's package: the document's structure (its title lines, each section's heading, its
   front and back matter, the endnotes, the wrapper), its lists' numbering, its styles, its relationships and the
   package's file set, and the paragraph look and spacing the book gives Word.

   Engine extraction, step 3 (docs/engine-extraction-plan.md). THIS FILE IS THE SOURCE. `npm run engine` compiles it
   and writes the result into the generated block BEUK:generated:docx of client/index.html, where 1.0's page runs it
   and from where every closure lifts it by name, as it lifts any other engine declaration (the 2.0 studio's main
   closure, studio/scripts/extract-closure.mjs; the tests' own modules). Never edit that block: edit this file and run
   `npm run engine`. tests/engine-generated.test.ts fails while the block is stale.

   Reads nothing but what it is handed: no globals, no state, no imports. 1.0's builders stay the entry points every
   caller uses, under their own names and signatures: buildDocxFiles(look, made), buildDocxDocumentXml() and its three
   steps (docxDocumentStart, docxDocumentSection, docxDocumentEnd, which docxDocumentXmlMade also runs a section at a
   time), buildDocxNumberingXml(), buildDocxStylesXml(look), docxDocumentRelsXml() and docxParaLook() read the page's
   state and helpers as they always have and hand the functions here the results. docxBookSpacing() read nothing of
   the page, so it moved whole, under its own name.

   What stays in the page, and why. The runs and paragraphs (docxRun, docxInlineRuns, docxLinkWordRuns, docxPara,
   docxPageBreak, docxContentParas, collectDocxNotesFrom, docxColumnBreak, the redaction runs): the container kinds,
   the submission manuscript, the ACX scripts and the server's EPUB closure call them too, and they write into the
   export's three collectors (docxNums, docxLinks, docxHadColumns), page-level `let`s a generated block cannot hold
   (the generator lets a module carry nothing but its exported functions). They are handed in here as functions, so
   they run exactly where and when they always ran. The page's constants DOCX_PAGE_PROPS (docxColumnBreak's too) and
   DOCX_PLAIN_LOOK (the ACX scripts'), and docxTitleRunProps (Fine-tune's helpers, shared with the book's stylesheet).
   And the zip, the job and the download (buildDocxBlob, docxDocumentXmlMade, downloadDocx): JSZip, the task's slicer
   and the page's Blob.

   Moved verbatim from main ac9ad4b1 (2026-12-02): every string, its order and every branch are byte for byte what
   they were; only the reads of the page's state, helpers and constants became the inputs below. Held there by
   studio/test/docx-standard.test.ts (every Word part of 27 books, the fixtures, 1.0's sample and a made book, as stored
   and under 29 variants, and every other way in, recorded before the move) and tools/golden. */

/** A paragraph look for Word's Normal: indented (its first line by firstLine twips, nothing after) or not (after
 *  twips after each paragraph). docxParaLookOf's shape, and DOCX_PLAIN_LOOK's (the ACX scripts'). */
export type DocxLook = { indent: boolean; firstLine: number; after: number };

/** The theme fields the Word export reads (state.theme). */
export type DocxThemeFields = { paraMode?: string; indentDepth?: unknown };
export type DocxTheme = DocxThemeFields | null | undefined;

/** The space the book sets around the lines it sets apart, in twips (docxBookSpacing). */
export type DocxSpacing = { scene: { before: number; after: number }; copyright: number; toc: number; endnote: number };

/** One of the document's Word lists (docxNums, filled by docxContentParas): one of the three definitions always there
 *  (abs 0 the book's bullet, 1 "1.", 2 "1)") or a further kind of mark (fmt, text), and the number it starts at. */
export type DocxNum = { abs?: number; fmt?: string; text?: string; start?: number; own?: boolean };

/** The page's esc (XML/HTML escaping of a value's text). */
export type DocxEsc = (s: unknown) => string;

export type DocxNumberingInput = { nums: readonly DocxNum[]; esc: DocxEsc };

/** A section as far as the Word document reads it. */
export type DocxSection = {
  type?: string;
  kind?: string;
  content?: unknown;
  title?: string;
  number?: string;
  subtitle?: string;
  epigraph?: { text?: string; attributedTo?: string } | null;
};

/** docxContentParas' `book` (BEUK:wordparas: the section's paragraph look in an indented book, else null) and `word`
 *  (BEUK:wordspacing: the section's spacing). */
export type DocxParaFlow = { first: boolean; flat: boolean } | null;
export type DocxWord = { scene: { before: number; after: number }; after: number | null; center: boolean };

/** The document being written, between its three steps. */
export type DocxDocument = {
  parts: string[];
  notes: { label: string; n: unknown; text: string }[];
  firstSection: boolean;
  ap: { setApart?: boolean };
  lookOf: (s: DocxSection) => DocxParaFlow;
  sp: DocxSpacing;
  wordOf: (s: DocxSection) => DocxWord;
  sections: DocxSection[];
  /** BEUK:toclinks — each section the Contents page lists, and its bookmark's number (named _BeukSec + number); null
   *  when no Contents page is in the book, so such a book's document is written as before */
  marks: Map<DocxSection, number> | null;
};

export type DocxOpts = Record<string, unknown>;

/** What the document's three steps read: the book (state.meta, state.sections, state.theme), the page's columns flag
 *  (docxHadColumns, as it stands when the step is called) and page size (DOCX_PAGE_PROPS), and the page's own Word
 *  helpers, which stay in the page (see the header). */
export type DocxDocumentInput = {
  meta: { title?: string; subtitle?: string; author?: string; publisher?: string };
  sections: DocxSection[];
  theme: DocxTheme;
  hadColumns: boolean;
  pageProps: string;
  docxPara: (text: unknown, style?: string, opts?: DocxOpts) => string;
  docxRun: (text: unknown, opts?: DocxOpts) => string;
  docxInlineRuns: (text: unknown, inh?: DocxOpts) => string;
  docxPageBreak: () => string;
  docxContentParas: (raw: unknown, section: DocxSection, book: DocxParaFlow, word: DocxWord) => string[];
  collectDocxNotesFrom: (content: unknown) => { n: unknown; text: string }[];
  notesAsShown: (s: DocxSection) => unknown;
  sectionLabel: (s: DocxSection) => string;
  /** BEUK:firstlines — a section's name on the Contents page: sectionLabel's, but a poem by its title. */
  contentsLabel: (s: DocxSection) => string;
  /** BEUK:firstlines — the Index of First Lines' entries, in its order. */
  firstLineEntries: () => { s: DocxSection; line: string; title: string }[];
  halfTitleLine1: (s: DocxSection) => string;
  halfTitleLine2: (s: DocxSection) => string;
  copyrightPageParas: () => string[];
  tocHeadingOf: (s: DocxSection) => string;
  inBook: (s: DocxSection) => boolean;
  noteMarkShown: (n: unknown) => string;
  /** BEUK:nineindic — the word a chapter's heading opens with: "Chapter", or the book's language's own (printedWord). */
  chapterWord?: string;
  /** BEUK:signatures — the title page's signature: the run holding its picture and where it goes (below the author's
   *  name, above it, or in its place), or null. Absent or null: the title page is as it was. */
  titleSignature?: (() => { runs: string; placement: string } | null) | null;
};

/** What the styles read: the theme's two faces, the paragraph look to write (the book's own, or the one a caller
 *  hands buildDocxStylesXml), Heading 1's run properties (docxTitleRunProps: the book's Fine-tune for its own look,
 *  Standard's for a look handed in), and esc. */
export type DocxStylesInput = { bodyFont?: string; headFont?: string; look: DocxLook; titleRunProps: string; esc: DocxEsc;
  /** BEUK:nineindic — the book's language, said to Word, and whether it reads from the right; no lang, no word of either. */
  lang?: string; rtl?: boolean };

/** The document's hyperlinks, in the order the text carried them (docxLinks), and esc. */
/** media (BEUK:signatures): the pictures' file names under word/media/, each related as rIdSig1, rIdSig2, … in order. */
export type DocxRelsInput = { links: readonly string[]; media?: readonly string[]; esc: DocxEsc };

/** The package's file set: the book's title and author (state.meta), its four written parts and esc. */
export type DocxFilesInput = { meta: { title?: string; author?: string }; document: string; numbering: string; styles: string; rels: string;
  /** BEUK:signatures — the pictures (a signature's outline, PNG), base64; none, and the package is as it was. */
  media?: readonly { name: string; data: string }[]; esc: DocxEsc };
/** base64 (BEUK:signatures): content is a picture's bytes in base64 (the zip writes them decoded). */
export type DocxFile = { path: string; content: string; base64?: boolean };

/** word/numbering.xml: the three list definitions every document has, a definition for each further kind of mark
 *  the document's lists hold (in the order met), and one numbering instance per list (docxNums). Was
 *  buildDocxNumberingXml's body; that stays the page's entry point and hands this the document's lists. */
export function composeDocxNumberingXml(input: DocxNumberingInput): string {
  const docxNums = input.nums, esc = input.esc;
  const lvl = (fmt: string | undefined, text: string | undefined) => '<w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="' + fmt + '"/><w:lvlText w:val="' + text + '"/><w:lvlJc w:val="left"/><w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl>';
  const more: { fmt?: string; text?: string }[] = [];
  const absOf = (n: DocxNum) => { if (n.abs != null) return n.abs; let i = more.findIndex((d) => d.fmt === n.fmt && d.text === n.text); if (i < 0) i = more.push({ fmt: n.fmt, text: n.text }) - 1; return 3 + i; };
  docxNums.forEach(absOf);
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:abstractNum w:abstractNumId="0"><w:multiLevelType w:val="singleLevel"/>' + lvl("bullet", "\u2022") + "</w:abstractNum>" +
    '<w:abstractNum w:abstractNumId="1"><w:multiLevelType w:val="singleLevel"/>' + lvl("decimal", "%1.") + "</w:abstractNum>" +
    '<w:abstractNum w:abstractNumId="2"><w:multiLevelType w:val="singleLevel"/>' + lvl("decimal", "%1)") + "</w:abstractNum>" + /* BEUK:listmarksgiven — a number the writer closed with a bracket, "1)" */
    /* BEUK:listmarkstyped — a definition for each further kind of mark the document's lists hold (a lettered or Roman
       numbering, one in brackets, a bullet of the writer's own), in the order met, after the three that are always there */
    more.map((d, i) => '<w:abstractNum w:abstractNumId="' + (3 + i) + '"><w:multiLevelType w:val="singleLevel"/>' + lvl(d.fmt, esc(d.text)) + "</w:abstractNum>").join("") +
    docxNums.map((n, i) => '<w:num w:numId="' + (i + 1) + '"><w:abstractNumId w:val="' + absOf(n) + '"/>' +
      (n.abs !== 0 && n.fmt !== "bullet" ? '<w:lvlOverride w:ilvl="0"><w:startOverride w:val="' + n.start + '"/></w:lvlOverride>' : "") + "</w:num>").join("") +
    "</w:numbering>";
}
/** The Word document's first step (BEUK:taskbusy: start, one section at a time, end): the title lines, and the
 *  state the other two steps carry on. Was docxDocumentStart's body. */
export function composeDocxDocumentStart(input: DocxDocumentInput): DocxDocument {
  const inBook = input.inBook;
  const parts: string[] = [];
  /* (the columns flag, docxHadColumns, is the page's: its docxDocumentStart clears it before it calls this) */
  /* BEUK:wordparas — the book's paragraph look (docxParaLook). In an indented book every Normal line that is not
     running prose is set apart (flush, the space after it had: ap), and each section's text is read with its
     look (lookOf: docxContentParas' `book`); a "block" book's document is written exactly as it was. */
  const indented = docxParaLookOf(input.theme).indent;
  const ap = indented ? { setApart: true } : {};
  const lookOf = (s: DocxSection) => (indented ? { first: s.kind === "body" && s.type !== "part", flat: s.type === "copyright" || s.type === "dedication" } : null);
  /* BEUK:wordspacing — the book's own spacing for the lines buildBookCss sets apart, in either mode (docxBookSpacing) */
  const sp = docxBookSpacing();
  const wordOf = (s: DocxSection) => ({ scene: sp.scene, after: s.type === "copyright" ? sp.copyright : null, center: s.type === "dedication" });
  const inBookSecs = input.sections.filter(inBook);
  const d: DocxDocument = { parts: parts, notes: [], firstSection: true, ap: ap, lookOf: lookOf, sp: sp, wordOf: wordOf, sections: inBookSecs, marks: docxTocMarks(inBookSecs) };
  /* BEUK:wordtitle — the title page is written where the book has it (composeDocxDocumentSection); a book without
     one in its pages still opens with it, as every Word export always has */
  if (!d.sections.some((s) => s.type === "titlepage")) composeDocxTitlePage(d, input);
  return d;
}
/** The Word document's title page (BEUK:wordtitle, V 2026-12-03: "yes, fix the title page bug"): the book's title,
 *  subtitle, author and publisher, on a page of their own. It was written first, ahead of every section, and the
 *  section after it took no page break, so the title page shared page 1 with the half title (after it, the reverse
 *  of the book's order) or with whatever came first: a dedication, a preface, the first chapter. */
export function composeDocxTitlePage(d: DocxDocument, input: DocxDocumentInput): void {
  const docxPara = input.docxPara, m = input.meta, parts = d.parts, ap = d.ap;
  if (!d.firstSection) parts.push(input.docxPageBreak());
  d.firstSection = false;
  parts.push(docxPara(m.title || "Untitled Book", "Title", { align: "center" }));
  if (m.subtitle) parts.push(docxPara(m.subtitle, "Subtitle", { align: "center" }));
  /* BEUK:signatures — the title page's signature, a picture of its outline: below the author's name, above it, or in
     its place ("replace-author"; the name stays in the document's properties and the picture's alt text). With none,
     or none that could be drawn, the author's line is as it was. */
  const sig = input.titleSignature ? input.titleSignature() : null;
  const author = m.author ? docxPara(m.author, "Normal", Object.assign({ align: "center" }, ap)) : "";
  const sigP = sig ? docxPara("", "Normal", Object.assign({ align: "center", rawRuns: sig.runs }, ap)) : "";
  if (!sig) { if (author) parts.push(author); }
  else if (sig.placement === "replace-author") parts.push(sigP);
  else if (sig.placement === "above-author") { parts.push(sigP); if (author) parts.push(author); }
  else { if (author) parts.push(author); parts.push(sigP); }
  if (m.publisher) parts.push(docxPara(m.publisher, "Normal", Object.assign({ align: "center" }, ap)));
}
/** BEUK:toclinks (V, 2026-12-08: the Contents page links to its sections in Word too). The sections Word's Contents page
 *  lists (every section in the book but the Contents page, the half title and the cover), numbered from 1 in that
 *  order; null when no Contents page is in the book. */
export function docxTocListed(sections: DocxSection[]): DocxSection[] {
  return sections.filter((x) => x.type !== "toc" && x.type !== "halftitle" && x.type !== "cover");
}
export function docxTocMarks(inBookSecs: DocxSection[]): Map<DocxSection, number> | null {
  if (!inBookSecs.some((s) => s.type === "toc" || s.type === "firstlines")) return null; /* BEUK:firstlines — its entries link as the Contents' do */
  const marks: Map<DocxSection, number> = new Map();
  docxTocListed(inBookSecs).forEach((s, k) => marks.set(s, k + 1));
  return marks;
}
/** The bookmark a Contents entry links to: a point at the start of its section's first paragraph (after the paragraph's
 *  properties). Hidden from Word's bookmark list, its name beginning with "_". */
export function docxMarkSection(d: DocxDocument, s: DocxSection, at: number): void {
  const n = d.marks ? d.marks.get(s) : undefined;
  if (n === undefined) return;
  for (let i = at; i < d.parts.length; i++) {
    const p = String(d.parts[i]);
    if (p.startsWith("<w:p><w:pPr>")) {
      d.parts[i] = p.replace("</w:pPr>", '</w:pPr><w:bookmarkStart w:id="' + n + '" w:name="_BeukSec' + n + '"/><w:bookmarkEnd w:id="' + n + '"/>');
      return;
    }
  }
}
/** One section of the Word document, and the bookmark its Contents entry links to (BEUK:toclinks). */
export function composeDocxDocumentSection(d: DocxDocument, s: DocxSection, input: DocxDocumentInput): void {
  const at = d.parts.length;
  composeDocxSectionBody(d, s, input);
  docxMarkSection(d, s, at);
}
/** One section of the Word document: its heading, its matter or its text, its notes collected for the end. Was
 *  docxDocumentSection's body. */
export function composeDocxSectionBody(d: DocxDocument, s: DocxSection, input: DocxDocumentInput): void {
  const { docxPara, docxRun, docxPageBreak, docxContentParas, collectDocxNotesFrom, notesAsShown, sectionLabel, contentsLabel, firstLineEntries, halfTitleLine1, halfTitleLine2, copyrightPageParas, tocHeadingOf, inBook } = input;
  const parts = d.parts, notes = d.notes, ap = d.ap, lookOf = d.lookOf, sp = d.sp, wordOf = d.wordOf;
  if (s.type === "cover") return;
  if (s.type === "titlepage") { composeDocxTitlePage(d, input); return; } /* BEUK:wordtitle — in the book's order, a page of its own */
  const shown = notesAsShown(s); /* BEUK:notelabels — each note under the number it shows in the book */
  collectDocxNotesFrom(shown).forEach((nt) => notes.push({ label: sectionLabel(s), n: nt.n, text: nt.text }));
  if (!d.firstSection) parts.push(docxPageBreak());
  d.firstSection = false;
  if (s.type === "halftitle") { parts.push(docxPara(halfTitleLine1(s) || "", "Title", { align: "center" })); if (halfTitleLine2(s)) parts.push(docxPara(halfTitleLine2(s), "Subtitle", { align: "center" })); return; }
  if (s.type === "copyright") {
    parts.push(docxPara("Copyright", "Heading1"));
    /* A copyright page that brought its own words is those words, as every other export sets it (sectionHtml,
       sectionToMarkdown); the generated page stands otherwise. Word printed the generated page in their place. */
    if (String(s.content || "").trim()) docxContentParas(shown, s, lookOf(s), wordOf(s)).forEach((p) => parts.push(p));
    else copyrightPageParas().forEach((p) => parts.push(docxPara(p, "Normal", Object.assign({ after: sp.copyright }, ap)))); /* BEUK:rights; BEUK:wordspacing */
    return;
  }
  if (s.type === "toc") {
    parts.push(docxPara(tocHeadingOf(s), "Heading1"));
    /* BEUK:wordspacing; BEUK:toclinks — each entry, its run as it was, inside a link to its section's bookmark */
    docxTocListed(input.sections.filter(inBook)).forEach((x) => {
      const n = d.marks ? d.marks.get(x) : undefined;
      const look = Object.assign({ after: sp.toc }, ap);
      // an entry with no words (an untitled title page) is no link: a hyperlink with nothing to read (V, 2026-12-09)
      const words = contentsLabel(x); /* BEUK:firstlines — a poem by its title */
      parts.push(n === undefined || !String(words).trim() ? docxPara(words, "Normal", look)
        : docxPara(words, "Normal", Object.assign(look, { rawRuns: '<w:hyperlink w:anchor="_BeukSec' + n + '">' + input.docxInlineRuns(words) + "</w:hyperlink>" })));
    });
    return;
  }
  /* BEUK:firstlines — the Index of First Lines: each poem's first line, linked to the poem, then its title in italic */
  if (s.type === "firstlines") {
    parts.push(docxPara(tocHeadingOf(s), "Heading1"));
    firstLineEntries().forEach((e) => {
      const n = d.marks ? d.marks.get(e.s) : undefined;
      const line = docxRun(e.line, {});
      parts.push(docxPara(e.line, "Normal", Object.assign({ after: sp.toc }, ap, {
        rawRuns: (n === undefined ? line : '<w:hyperlink w:anchor="_BeukSec' + n + '">' + line + "</w:hyperlink>") + (e.title ? docxRun("  " + e.title, { i: true }) : ""),
      })));
    });
    return;
  }
  /* BEUK:wordback — a numbered Part is written "Part One: Ebb", as its chapters are, so the Word import reads it back as a Part */
  const chapterWord = input.chapterWord || "Chapter";
  const heading = s.type === "chapter" ? ((chapterNumShown(s, chapterWord) ? headNumLine(chapterWord, s.number) + ": " : "") + (s.title || "Untitled Chapter")) /* BEUK:barechapter */
    : s.type === "part" && s.number ? headNumLine("Part", s.number) + (s.title ? ": " + s.title : "") : (s.title || "");
  parts.push(docxPara(heading, "Heading1"));
  if (s.subtitle) parts.push(docxPara(s.subtitle, "Normal", Object.assign({ align: "center", rawRuns: docxRun(s.subtitle, { i: true }) }, ap)));
  if (s.epigraph && s.epigraph.text) { /* BEUK:generators — a chapter epigraph the Workshop attached */
    parts.push(docxPara(s.epigraph.text, "Quote"));
    if (s.epigraph.attributedTo) parts.push(docxPara("— " + s.epigraph.attributedTo, "QuoteAttribution"));
  }
  docxContentParas(shown, s, lookOf(s), wordOf(s)).forEach((p) => parts.push(p)); /* BEUK:poemmode — the section says whether its text is a poem */
}
/** The Word document's last step: the endnotes, under their heading, and the document's wrapper with its last
 *  section's properties (continuous after a run of columns). Was docxDocumentEnd's body. */
export function composeDocxDocumentEnd(d: DocxDocument, input: DocxDocumentInput): string {
  const { docxPara, docxRun, docxInlineRuns, docxPageBreak, noteMarkShown } = input;
  const docxHadColumns = input.hadColumns, DOCX_PAGE_PROPS = input.pageProps;
  const parts = d.parts, notes = d.notes, ap = d.ap, sp = d.sp;
  if (notes.length) {
    parts.push(docxPageBreak());
    parts.push(docxPara("Endnotes", "Heading1"));
    notes.forEach((nt) => parts.push(docxPara("", "Normal", Object.assign({ rawRuns: docxRun("[" + noteMarkShown(nt.n) + "] ", { b: true }) /* BEUK:notemarks */ + docxRun("(" + nt.label + ") ", { i: true }) + docxInlineRuns(nt.text), after: sp.endnote }, ap)))); /* BEUK:wordspacing */
  }
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:body>\n' +
    parts.join("\n") +
    "\n<w:sectPr>" + (docxHadColumns ? '<w:type w:val="continuous"/>' : "") + DOCX_PAGE_PROPS + "</w:sectPr></w:body></w:document>";
}
/** BEUK:wordparas — the Word export follows the book's paragraph style (V, 2026-11-30): the look buildBookCss gives
 *  the EPUB and print, from the theme's paraMode and indentDepth. "indent": no space between paragraphs and a
 *  first-line indent of indentDepth; any other mode is "block", as buildBookCss reads it: no indent and 0.85em after
 *  each paragraph. Word's body is 12 pt (Normal's w:sz 24, in half-points), so an em is 240 twips, and a rem too (the
 *  document's root is that same body); a pt is 20 twips, a CSS px three quarters of a point (15); a % is of the
 *  measure, as text-indent's is (the 12240-twip page less its two 1440 margins: 9360). A depth CSS would drop (a
 *  number with no unit, or no length at all) indents nothing, as the stylesheet then does; no depth at all is
 *  buildBookCss's 1.5em. Was docxParaLook's body; docxParaLook() stays the page's, reading state.theme. */
export function docxParaLookOf(theme: DocxTheme): DocxLook {
  const t: DocxThemeFields = theme || {};
  if (t.paraMode !== "indent") return { indent: false, firstLine: 0, after: Math.round(0.85 * 240) };
  const m = /^\s*(\d*\.?\d+)\s*(em|rem|pt|px|%)?\s*$/i.exec(String(t.indentDepth || "1.5em"));
  const per: Record<string, number> = { em: 240, rem: 240, pt: 20, px: 15, "%": 93.6 };
  return { indent: true, firstLine: m && m[2] ? Math.round(parseFloat(m[1]) * per[m[2].toLowerCase()]) : 0, after: 0 };
}
/** BEUK:wordspacing (V, 2026-12-01: "YES") — the lines the book sets apart take the book's own spacing in Word, in
 *  both paragraph modes, from buildBookCss's numbers (an em is 240 twips, as above; a line inside a smaller-set block
 *  is reckoned at that block's size, so the space is the book's own on the page):
 *    scene break  ".scene-break { margin: 1.5em auto }"                       360 above and 360 below;
 *    copyright    ".copyright { font-size: 0.82em }", ".copyright p { margin: 0 0 0.9em 0 }"   0.9 × 0.82 em = 177 after;
 *    contents     ".toc-list li { margin: 0 0 0.7em 0 }"                       168 after;
 *    endnote      ".endnotes { font-size: 0.85em }", ".endnote { margin: 0 0 0.4em 0 }"        0.4 × 0.85 em = 82 after;
 *    dedication   ".dedication p { text-align: center }"                       centred (docxContentParas' word.center).
 *  The scene break's 1.5em is written as it stands, above and below, in both modes. In a block book the paragraph
 *  before it has 0.85em after: CSS collapses the two margins into the larger, 1.5em. Word's default is reported to
 *  use the larger of a paragraph's space after and the next one's space before as well, unless "Don't use HTML
 *  paragraph auto spacing" is set — reported by Microsoft's forum and typographyforlawyers.com, not tried in Word
 *  here. The ACX scripts' document is their own (acxDocxFiles), never this. Moved whole from the page, under its
 *  own name: it read nothing of it. */
export function docxBookSpacing(): DocxSpacing {
  const EM = 240, scene = Math.round(1.5 * EM);
  return { scene: { before: scene, after: scene }, copyright: Math.round(0.9 * 0.82 * EM), toc: Math.round(0.7 * EM), endnote: Math.round(0.4 * 0.85 * EM) };
}
/** word/styles.xml: Normal in the paragraph look handed in, and every paragraph and character style the document's
 *  paragraphs and runs name. Was buildDocxStylesXml's body; buildDocxStylesXml(look) stays the page's entry point
 *  (look: the paragraph look to write, docxParaLook's shape; the book's own when none is given, and then its title
 *  steps too). */
export function composeDocxStylesXml(input: DocxStylesInput): string {
  const bodyF = input.bodyFont || "Georgia", headF = input.headFont || "Georgia";
  const look = input.look, esc = input.esc;
  /* BEUK:wordparas — an indented book's Normal carries the indent, and every style based on it would take it: each
     paragraph style that says no first-line indent of its own says 0 (its look as it was); one that hangs its
     lines keeps its hang */
  const ownIndent = (pPr: string) => (!look.indent || /w:(?:firstLine|hanging)=/.test(pPr) ? pPr
    : /<w:ind /.test(pPr) ? pPr.replace(/<w:ind ([^>]*?)\/>/, '<w:ind $1 w:firstLine="0"/>') : pPr.replace(/<w:jc |<w:outlineLvl |<\/w:pPr>/, '<w:ind w:firstLine="0"/>$&'));
  const style = (id: string, name: string, based: string, rPr: string, pPr?: string) =>
    '<w:style w:type="paragraph" w:styleId="' + id + '"><w:name w:val="' + name + '"/><w:basedOn w:val="' + based + '"/><w:next w:val="Normal"/>' + ownIndent(pPr || "") + "<w:rPr>" + rPr + "</w:rPr></w:style>";
  const fonts = (f: string) => '<w:rFonts w:ascii="' + esc(f) + '" w:hAnsi="' + esc(f) + '" w:cs="' + esc(f) + '"/>';
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    '<w:docDefaults><w:rPrDefault><w:rPr>' + fonts(bodyF) + '<w:sz w:val="24"/><w:szCs w:val="24"/>' + (input.lang ? '<w:lang w:val="' + esc(input.lang) + '" w:bidi="' + esc(input.lang) + '"/>' : "") + '</w:rPr></w:rPrDefault></w:docDefaults>' +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/><w:pPr>' + (input.lang && input.rtl ? "<w:bidi/>" : "") + '<w:spacing w:after="' + look.after + '" w:line="360" w:lineRule="auto"/>' + (look.indent ? '<w:ind w:firstLine="' + look.firstLine + '"/>' : "") + '</w:pPr><w:rPr>' + fonts(bodyF) + '<w:sz w:val="24"/></w:rPr></w:style>' +
    /* BEUK:wordparas — a paragraph the book sets flush in an indented book (docxContentParas): Normal with no first-line indent */
    (look.indent ? style("FirstParagraph", "First Paragraph", "Normal", fonts(bodyF) + '<w:sz w:val="24"/>', '<w:pPr><w:ind w:firstLine="0"/></w:pPr>') : "") +
    style("Title", "Title", "Normal", fonts(headF) + '<w:b/><w:sz w:val="52"/>', '<w:pPr><w:spacing w:before="480" w:after="240"/></w:pPr>') +
    style("Subtitle", "Subtitle", "Normal", fonts(bodyF) + '<w:i/><w:sz w:val="28"/>', '<w:pPr><w:spacing w:after="240"/></w:pPr>') +
    style("Heading1", "heading 1", "Normal", fonts(headF) + "<w:b/>" + input.titleRunProps,'<w:pPr><w:keepNext/><w:spacing w:before="360" w:after="200"/><w:outlineLvl w:val="0"/></w:pPr>') +
    style("Heading2", "heading 2", "Normal", fonts(headF) + '<w:b/><w:sz w:val="28"/>', '<w:pPr><w:keepNext/><w:spacing w:before="280" w:after="160"/><w:outlineLvl w:val="1"/></w:pPr>') +
    style("Heading3", "heading 3", "Normal", fonts(headF) + '<w:b/><w:i/><w:sz w:val="26"/>', '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="140"/><w:outlineLvl w:val="2"/></w:pPr>') +
    /* BEUK:headdepths — Word's own Heading 4 to Heading 6, for a section's headings at the third to the fifth depth: the text's size, told apart by their cut (bold, bold italic, italic), as on the page */
    style("Heading4", "heading 4", "Normal", fonts(headF) + '<w:b/><w:sz w:val="24"/>', '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="3"/></w:pPr>') +
    style("Heading5", "heading 5", "Normal", fonts(headF) + '<w:b/><w:i/><w:sz w:val="24"/>', '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="4"/></w:pPr>') +
    style("Heading6", "heading 6", "Normal", fonts(headF) + '<w:i/><w:sz w:val="24"/>', '<w:pPr><w:keepNext/><w:spacing w:before="240" w:after="120"/><w:outlineLvl w:val="5"/></w:pPr>') +
    style("Quote", "Quote", "Normal", fonts(bodyF) + '<w:i/><w:sz w:val="24"/>', '<w:pPr><w:ind w:left="720" w:right="720"/><w:spacing w:after="160"/></w:pPr>') +
    /* A verse stanza: one paragraph, its lines real line breaks, set ragged and kept whole. */
    style("Verse", "Verse", "Normal", fonts(bodyF) + '<w:sz w:val="24"/>', '<w:pPr><w:keepLines/><w:spacing w:after="240"/><w:ind w:left="720"/><w:jc w:val="left"/></w:pPr>') +
    /* A letter's paragraph: italic, indented both sides, its lines real line breaks. */
    style("Letter", "Letter", "Normal", fonts(bodyF) + '<w:i/><w:sz w:val="24"/>', '<w:pPr><w:spacing w:after="160"/><w:ind w:left="720" w:right="720"/><w:jc w:val="left"/></w:pPr>') +
    /* Text messages: sent set right and shaded, received set left with a bar; a time line centred and small. */
    style("TextSent", "Text Sent", "Normal", fonts(bodyF) + '<w:sz w:val="22"/>', '<w:pPr><w:keepLines/><w:shd w:val="clear" w:color="auto" w:fill="E6E6E6"/><w:spacing w:after="80"/><w:ind w:left="2880"/><w:jc w:val="right"/></w:pPr>') +
    style("TextReceived", "Text Received", "Normal", fonts(bodyF) + '<w:sz w:val="22"/>', '<w:pPr><w:keepLines/><w:pBdr><w:left w:val="single" w:sz="6" w:space="6" w:color="auto"/></w:pBdr><w:spacing w:after="80"/><w:ind w:right="2880"/><w:jc w:val="left"/></w:pPr>') +
    style("TextNote", "Text Note", "Normal", fonts(bodyF) + '<w:sz w:val="18"/>', '<w:pPr><w:spacing w:before="120" w:after="80"/><w:jc w:val="center"/></w:pPr>') +
    /* BEUK:documents — a transcript's turn (the speaker's run in
       bold small capitals, the words hung under it) and its stage
       directions in italic; a log line in a monospace face, kept
       whole and hung, the dark one light on a near-black shading;
       an insert's paragraphs in a shaded box, its title small. */
    style("Transcript", "Transcript", "Normal", fonts(bodyF) + '<w:sz w:val="23"/>', '<w:pPr><w:spacing w:after="60"/><w:ind w:left="720" w:hanging="720"/><w:jc w:val="left"/></w:pPr>') +
    style("TranscriptDirection", "Transcript Direction", "Normal", fonts(bodyF) + '<w:i/><w:sz w:val="23"/>', '<w:pPr><w:spacing w:after="60"/><w:ind w:left="720"/><w:jc w:val="left"/></w:pPr>') +
    style("Log", "Log", "Normal", fonts("Courier New") + '<w:noProof/><w:sz w:val="18"/>', '<w:pPr><w:pBdr><w:left w:val="single" w:sz="8" w:space="6" w:color="auto"/></w:pBdr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="720" w:hanging="360"/><w:jc w:val="left"/></w:pPr>') +
    style("LogDark", "Log Dark", "Normal", fonts("Courier New") + '<w:noProof/><w:color w:val="F2F2F2"/><w:sz w:val="18"/>', '<w:pPr><w:shd w:val="clear" w:color="auto" w:fill="161616"/><w:spacing w:after="0" w:line="240" w:lineRule="auto"/><w:ind w:left="720" w:hanging="360"/><w:jc w:val="left"/></w:pPr>') +
    style("Insert", "Insert", "Normal", fonts(bodyF) + '<w:sz w:val="22"/>', '<w:pPr><w:keepLines/><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="6" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="6" w:color="auto"/></w:pBdr><w:shd w:val="clear" w:color="auto" w:fill="FCFAF3"/><w:spacing w:after="0"/><w:ind w:left="720" w:right="720"/><w:jc w:val="left"/></w:pPr>') +
    style("InsertTitle", "Insert Title", "Insert", fonts(bodyF) + '<w:b/><w:caps/><w:spacing w:val="20"/><w:sz w:val="16"/>', '<w:pPr><w:keepNext/><w:spacing w:after="0"/></w:pPr>') +
    style("Caption", "Caption", "Normal", fonts(bodyF) + '<w:i/><w:sz w:val="20"/>', '<w:pPr><w:spacing w:after="160"/></w:pPr>') +
    /* BEUK:layout — a margin note: small italic, set in from the left with a rule (its writer's name in their ink, bold);
       a sideways block in a ruled box; an upside-down block named so (Word turns neither). */
    style("MarginNote", "Margin Note", "Normal", fonts(bodyF) + '<w:i/><w:sz w:val="19"/>', '<w:pPr><w:keepLines/><w:pBdr><w:left w:val="single" w:sz="8" w:space="6" w:color="auto"/></w:pBdr><w:spacing w:before="40" w:after="120" w:line="264" w:lineRule="auto"/><w:ind w:left="4320"/><w:jc w:val="left"/></w:pPr>') +
    style("Sideways", "Sideways", "Normal", fonts(bodyF) + '<w:sz w:val="22"/>', '<w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="auto"/><w:left w:val="single" w:sz="4" w:space="4" w:color="auto"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="auto"/><w:right w:val="single" w:sz="4" w:space="4" w:color="auto"/></w:pBdr><w:spacing w:after="120"/><w:ind w:left="240" w:right="240"/></w:pPr>') +
    style("UpsideDown", "Upside Down", "Normal", fonts(bodyF) + '<w:sz w:val="24"/>', '<w:pPr><w:spacing w:after="160"/></w:pPr>') +
    /* Back matter: a hanging entry (bibliography, chronology) — its
       turn-over lines hung half an inch; a paragraph of the two-
       column run; an index entry hung inside the columns. */
    style("Hanging", "Hanging", "Normal", fonts(bodyF) + '<w:sz w:val="22"/>', '<w:pPr><w:spacing w:after="40"/><w:ind w:left="720" w:hanging="720"/><w:jc w:val="left"/></w:pPr>') +
    style("Columns", "Columns", "Normal", fonts(bodyF) + '<w:sz w:val="20"/>', '<w:pPr><w:spacing w:after="100" w:line="276" w:lineRule="auto"/><w:jc w:val="left"/></w:pPr>') +
    style("ColumnsHanging", "Columns Hanging", "Hanging", fonts(bodyF) + '<w:sz w:val="20"/>', '<w:pPr><w:spacing w:after="20" w:line="276" w:lineRule="auto"/><w:ind w:left="360" w:hanging="360"/></w:pPr>') +
    /* A quote's attribution line: ranged right under the Quote, upright. */
    style("QuoteAttribution", "Quote Attribution", "Quote", fonts(bodyF) + '<w:i w:val="0"/><w:sz w:val="22"/>', '<w:pPr><w:ind w:left="720" w:right="720"/><w:spacing w:before="0" w:after="200"/><w:jc w:val="right"/></w:pPr>') +
    /* BEUK:wordparas — in an indented book the list's own hang (its numbering's: left 720, hanging 360) is said here too, so the item never takes Normal's first-line indent */
    style("ListParagraph", "List Paragraph", "Normal", fonts(bodyF) + '<w:sz w:val="24"/>', '<w:pPr><w:spacing w:after="80"/><w:ind w:left="720"' + (look.indent ? ' w:hanging="360"' : "") + "/></w:pPr>") +
    /* Word's own character style for a link: blue, underlined. */
    '<w:style w:type="character" w:styleId="Hyperlink"><w:name w:val="Hyperlink"/><w:uiPriority w:val="99"/><w:unhideWhenUsed/><w:rPr><w:color w:val="0563C1"/><w:u w:val="single"/></w:rPr></w:style>' +
    "</w:styles>";
}
/** word/_rels/document.xml.rels: styles, numbering, and one External hyperlink relationship per link the text
 *  carried. Was docxDocumentRelsXml's body; docxDocumentRelsXml() stays the page's, reading the links' collector
 *  once document.xml is built and closing it. */
export function composeDocxDocumentRelsXml(input: DocxRelsInput): string {
  const links = input.links, esc = input.esc;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
    links.map((u, i) => '<Relationship Id="rIdLink' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="' + esc(u) + '" TargetMode="External"/>').join("") +
    (input.media || []).map((n, i) => '<Relationship Id="rIdSig' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/' + esc(n) + '"/>').join("") +
    "</Relationships>";
}
/** The Word package's file set, in the order it is zipped. Was buildDocxFiles' body; buildDocxFiles(look, made)
 *  stays the page's entry point and writes the four parts in the order it always has (the document first: it fills
 *  the numbering and the links), then hands them here. */
export function composeDocxFiles(input: DocxFilesInput): DocxFile[] {
  const m = input.meta, esc = input.esc, media = input.media || [];
  return [
    { path: "[Content_Types].xml", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>' + (media.length ? '<Default Extension="png" ContentType="image/png"/>' : "") + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>' },
    { path: "_rels/.rels", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>' },
    { path: "word/document.xml", content: input.document },
    { path: "word/numbering.xml", content: input.numbering },
    { path: "word/styles.xml", content: input.styles },
    { path: "word/_rels/document.xml.rels", content: input.rels },
    { path: "docProps/core.xml", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + esc(m.title || "") + "</dc:title>" + (m.author ? "<dc:creator>" + esc(m.author) + "</dc:creator>" : "") + "<cp:lastModifiedBy>Beuk</cp:lastModifiedBy></cp:coreProperties>" },
    { path: "docProps/app.xml", content: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Beuk</Application></Properties>' }
  ].concat(media.map((x) => ({ path: "word/media/" + x.name, content: x.data, base64: true }))); /* BEUK:signatures */
}

export function indicHeadWords(): { chapter: string[]; part: string[] } {
  /* the words the import reads as "Chapter" and as "Part" in the languages of India: its INDIC_CHAPTER and INDIC_PART (tests/chapter-num-shown.test.ts keeps the lists one) */
  return { chapter: 'अध्याय अध्यायः अध्यायम् प्रकरण प्रकरणम् परिच्छेद परिच्छेदः অধ্যায় পরিচ্ছেদ প্রকরণ পৰিচ্ছেদ પ્રકરણ અધ્યાય ਅਧਿਆਇ ਅਧਿਆਏ ਕਾਂਡ ଅଧ୍ୟାୟ ପରିଚ୍ଛେଦ அத்தியாயம் అధ్యాయం అధ్యాయము ప్రకరణం ಅಧ್ಯಾಯ ಪ್ರಕರಣ അധ്യായം അദ്ധ്യായം باب ꯄꯟꯗꯨꯞ ᱦᱟᱹᱴᱤᱧ'.normalize('NFC').split(' '),
    part: 'भाग खंड खण्ड भागः खण्डः ভাগ খণ্ড পর্ব ભાગ ખંડ ਭਾਗ ਖੰਡ ଭାଗ ଖଣ୍ଡ பாகம் பகுதி భాగం భాగము ಭಾಗ ഭാഗം حصہ حصو'.normalize('NFC').split(' ') };
}
/* BEUK:indicheads — the line that names a chapter or a Part by its number: the book's word and the number ("Chapter 2"),
   or, where the writer set the number before a word of their own ("మొదటి అధ్యాయం", "पहिला भाग": first chapter, first part),
   that label as it is, which the import keeps as the number. "Chapter మొదటి" is right in no language. */
export function headNumLine(word: string, number: unknown): string {
  const n = String(number == null ? '' : number), [first, last, more] = n.trim().normalize('NFC').split(/\s+/), words = indicHeadWords();
  return first && last && !more && (words.chapter.includes(last) || words.part.includes(last)) ? n.trim() : word + ' ' + n;
}
/* BEUK:barechapter (V, 2026-12-20) — a chapter whose heading was only its label and number ("Chapter One") holds that
   heading as its title and the number as its number (the import's parseChapterHeading), and every place that set the
   number before the title said it twice: "Ch. One — Chapter One" in the outline, "Chapter One" over "Chapter One" on its
   opening page, "Chapter One: Chapter One" in the exports. Where the title is the label and the number again, the number
   is not set before it: the heading stands once, as the writer typed it, and the book still holds both (a later title,
   or another numbering, sets them apart again). One rule for the whole page: `npm run engine` writes it there as a
   top-level function, and the chapter opening, the outline's labels and every export call it. `word`: the book's own
   word for a chapter, where the caller prints it (BEUK:nineindic). */
export function chapterNumShown(s: { number?: unknown; title?: unknown }, word?: string): string {
  const n = String((s && s.number) || '').trim();
  if (!n) return '';
  const ti = String((s && s.title) || '').trim().replace(/\s+/g, ' ').toLowerCase();
  if (headNumLine('Chapter', n) === n && ti.normalize('NFC') === n.normalize('NFC').replace(/\s+/g, ' ').toLowerCase()) return ''; /* "पहिले प्रकरण", the number and the title alike */
  if (ti === ('chapter ' + n).toLowerCase() || (!!word && ti === (word + ' ' + n).toLowerCase())) return '';
  /* BEUK:indicheads — the same for a label in a language of India ("प्रकरण २", "पहिले प्रकरण"): the words the import reads
     as "Chapter" (its INDIC_CHAPTER; tests/chapter-num-shown.test.ts keeps the two lists one) */
  const words = indicHeadWords().chapter;
  const at = ti.normalize('NFC').replace(/[\u200B-\u200D\u2060]/g, '').split(/\s*[-–—:]\s*|\s+/), num = n.normalize('NFC').toLowerCase();
  return at.length === 2 && ((at[1] === num && words.includes(at[0])) || (at[0] === num && words.includes(at[1]))) ? '' : String(s.number);
}
