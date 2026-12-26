/* BEUK:bookcss — the book's stylesheet: one generator for every surface that sets the book (the EPUB's blitz.css,
   print, the standalone page, the studio's preview, the print view, Zen).

   Engine extraction, step 2 (docs/engine-extraction-plan.md). THIS FILE IS THE SOURCE. `npm run engine` compiles it
   and writes the result into the generated block BEUK:generated:bookcss of client/index.html, where 1.0's page runs it
   and from where every closure lifts it as it lifts any other engine declaration: the server's EPUB build
   (src/book/epub/closure.ts) and the 2.0 studio's main, preview and print closures (studio/scripts/extract-closure.mjs).
   Never edit that block: edit this file and run `npm run engine`. tests/engine-generated.test.ts fails while the block
   is stale (`npm run engine -- --check` says the same).

   Pure: no globals, no state, no imports. Everything it reads it is handed. 1.0's buildBookCss(scope)
   (client/index.html) stays the one entry point every caller uses: it reads the page's state and helpers (the book's
   theme and sections, the font stacks, the header design, the book colour, the direction, the KDP backdrop switch) and
   calls composeBookCss with them.

   Moved verbatim from main dca9b7a4 (2026-12-02): the rules, their text and their order are byte for byte what they
   were; only the reads of the page's state and helpers became the inputs below. Held there by
   studio/test/book-css-standard.test.ts (10,560 stylesheets recorded before the move) and tools/golden. */

/** The theme fields the stylesheet reads (state.theme). */
export type BookCssTheme = {
  fontSize?: number | string;
  paraMode?: string;
  indentDepth?: string;
  justify?: unknown;
  hyphens?: unknown;
  dropDepth: number;
};

/** A section as far as the stylesheet looks at it: an epigraph switches its rule on, a heading below h3 its depths. */
export type BookCssSection = { epigraph?: { text?: unknown } | null; content?: unknown } | null | undefined;

/** BEUK:poemmode — one of the poem papers a book uses (POEM_BG_SPEC, with its id). */
export type BookCssPoemBg = { id: string; ink: string; bg: string; bg2: string; rule: string; framed?: boolean };
/** BEUK:poemmode — what the book's poems use beyond what a poem always could (poemCssUse): a right-set poem, a stanza
 *  gap, a stanza that may break, a paper. */
export type BookCssPoemLooks = { right: boolean; gaps: readonly string[]; breakOk: boolean; bgs: readonly BookCssPoemBg[] };

/** One of the margin note inks (MARGIN_INKS). */
export type BookCssInk = { hex: string; dark: string; rule: string };

export type BookCssInput = {
  /** "" (or absent) for a file of the book (EPUB, print, the standalone page), else the studio surface's selector
   *  (".fc-page", ".piv-book", ".zen-book"): every rule is prefixed with it. */
  scope?: string;
  theme: BookCssTheme;
  /** state.sections and state.boxSetVolumes, as stored (anything that is not an array reads as none). */
  sections?: unknown;
  boxSetVolumes?: unknown;
  /** The body and heading font stacks: fontStack(bodyFaceOf(theme.bodyFont)), fontStack(theme.headFont). */
  bodyFf: string;
  headFf: string;
  /** The line-height: bookLeading(theme.lineHeight). */
  leading: unknown;
  /** The least line-height the book's script can be set at (Nastaliq: 2), 0 for every other: bookMinLeading(). A title or a
   *  block that sets its own, closer leading keeps at least this. */
  minLeading?: number;
  /** The book's language reads right to left: isRtlLang(bookLang()). */
  rtl: boolean;
  /** BEUK:nineindic — the language's letters join in a word (LANG_PACKS joined): the labels Beuk spaces out stand unspaced. */
  joined?: boolean;
  /** A plate is shown whole (or across): bookHasWholePlate(). */
  wholePlate: boolean;
  /** A KDP package is being built (epubNoBackdrops): a file leaves the backdrop rules out. */
  noBackdrops: boolean;
  /** INSERT_CARD_LOOK, MARGIN_INKS and CHAPTER_TITLE_EM, as the page declares them. */
  insertCardLook: string;
  marginInks: readonly BookCssInk[];
  chapterTitleEm: { base: number; small: number; editorial: number };
  /** The rules the page's helpers make, placed where the stylesheet has always placed them:
   *  marginColumn — marginColumnRules(root + ".lay-wide ", rtl), for a scope only (else []);
   *  headerRules — headerDesignRules(S, header design) when the theme has a header design (else []);
   *  fineTuneRules — titleFineTuneRules(S, theme, header design);
   *  displayRules — displayFaceRules(S, theme, header design, bodyFf);
   *  colourRules — bookColourRules(S, root, scope). */
  marginColumn: readonly string[];
  headerRules: readonly string[];
  fineTuneRules: readonly string[];
  displayRules: readonly string[];
  colourRules: readonly string[];
  /** BEUK:poemmode — poemCssUse(state.sections, state.boxSetVolumes); absent reads as none. */
  poemLooks?: BookCssPoemLooks;
  /** BEUK:dropcapheight — the faces the drop cap is sized from, as the page reads them from the font files
   *  (dropcapFacesOf(theme)): [ascent, descent, cap height] per em of the text's face at 400 (body) and of the cap's
   *  face at the cap's weight (cap). Absent, or either face null (no metrics to read), the drop cap keeps the size it
   *  had: it is not guessed. */
  dropcapFaces?: BookCssDropcapFaces | null;
};

/** BEUK:dropcapheight — [ascent, descent, cap height], per em. */
export type DropcapFaceMetrics = readonly [number, number, number];
export type BookCssDropcapFaces = { body: DropcapFaceMetrics | null; cap: DropcapFaceMetrics | null };

/* ==== BEUK:dropcapheight ====
   The Style tab's "2 / 3 / 4 lines tall" is what the drop cap draws (V, 2026-12-01: "yes fix the drop cap height").
   It was a fixed 0.92 x depth em at line-height 0.82, which drew about half the depth: 1.01 lines at depth 2, 1.57 at
   3, 2.16 at 4 (measured on the sample, every theme, e2e/themes.mjs). Now, for depth N:
   - the cap's height (its font's cap height x its size) runs from the top of the capitals on the paragraph's first
     line to the baseline of its Nth line: (N - 1) line pitches + the text face's cap height;
   - the float's own line box is set so the cap's baseline sits on the Nth line's baseline (a line's baseline stands
     half its leading plus its face's ascent below its top: L/2 + (ascent - descent)/2, in its em);
   - a margin at its foot makes the float's box end just inside the Nth line (N line pitches less 0.05em), so exactly
     N lines are set beside it, whatever the cap's glyph does below its baseline.
   It stays the float (BEUK:dropcapfloat). The metrics are the font files' own, read by the page (client/index.html's
   DROPCAP_METRICS, from the files client/assets/fonts serves, by tools/fonts/dropcap-metrics.mjs; an uploaded face
   from its own bytes) and handed in (dropcapFaces). The size and place for depth `depth` at the text's leading `lh`
   (unitless), set from the line's start (right in a right-to-left book): the declarations, or null when a face has no
   metrics. Also called by the print stylesheet's Large Print, at its own leading. */
export function dropcapSize(depth: unknown, lh: unknown, rtl: boolean, body: DropcapFaceMetrics | null | undefined, cap: DropcapFaceMetrics | null | undefined): string | null {
  const N = Number(depth), L = Number(lh);
  if (!(N >= 1) || !(L > 0) || !body || !cap) return null;
  const num = (x: number) => String(Math.round(x * 10000) / 10000);
  const B1 = L / 2 + (body[0] - body[1]) / 2;            /* the first line's baseline, from the paragraph's top */
  const F = ((N - 1) * L + body[2]) / cap[2];           /* the cap's size: its cap height spans line 1's capitals to line N's baseline */
  const h = 2 * ((N - 1) * L + B1) - (cap[0] - cap[1]) * F; /* the float's line box: its baseline on line N's */
  const foot = N * L - 0.05 - h;                         /* the float ends just inside line N */
  const gap = 0.14 * 0.92 * N;                           /* the space after the cap, as it was */
  return "font-size: " + num(F) + "em; line-height: " + num(h / F) + "; margin: 0 0 " + num(foot / F) + "em 0; padding: " +
    (rtl ? "0 0 0 " + num(gap / F) + "em" : "0 " + num(gap / F) + "em 0 0") + ";";
}
/* ==== /BEUK:dropcapheight ==== */

/* ---- Blitz CSS normalizer: one generator for preview + EPUB ---- */
export function composeBookCss(input: BookCssInput): string {
  const scope = input.scope;
  const t = input.theme;
  const S = scope ? scope + " " : "";
  const root = scope || "body";
  const { bodyFf, headFf, leading, rtl, wholePlate, noBackdrops, marginColumn, headerRules, fineTuneRules, displayRules, colourRules } = input;
  const sections = input.sections as readonly BookCssSection[] | null | undefined;
  const boxSetVolumes = input.boxSetVolumes as readonly ({ sections?: unknown } | null | undefined)[] | null | undefined;
  const INSERT_CARD_LOOK = input.insertCardLook, MARGIN_INKS = input.marginInks, CHAPTER_TITLE_EM = input.chapterTitleEm;
  const poemLooks: BookCssPoemLooks = input.poemLooks || { right: false, gaps: [], breakOk: false, bgs: [] };
  /* BEUK:scriptfonts — a rule's own leading, and in a script that needs more room between its lines, that much: a title of two
     lines, or a cell of a table, printed over itself in Nastaliq */
  const lead = (own: number): number => Math.max(own, input.minLeading || 0);
  /* BEUK:dropcapheight — the drop cap's size, from its faces' metrics (null: none to read, the size it had) */
  const dropFaces = input.dropcapFaces;
  const dropSize = dropFaces ? dropcapSize(t.dropDepth, leading, rtl, dropFaces.body, dropFaces.cap) : null;
  /* BEUK:tracking, review fix pass (2026-12-11) — whether a section's stored text holds a span the page sets, read as
     inlineMd reads it: a log's lines left out (M2: a log is as typed, holdRawContainers); a span after an even run of
     backslashes (I1: each two are one the writer typed, an odd one over is the escape); a line break inside one (C1:
     an older text, the page joins a paragraph's lines), never a blank line. inlineMd also leaves as text a span whose
     words would cross bold or italic: such a book carries the rules too (five lines more), never the other way round. */
  const holdsTrackSpan = (content: unknown): boolean => {
    const s = String(content || "");
    if (s.indexOf("{trk:") === -1) return false;
    const span = /(?<!\\)(?:\\\\)*\{trk:(?:tight|snug|open|wide|display)\|(?:[^{}\n]|\n(?![ \t]*\n))+\}/;
    if (s.indexOf(":::") === -1) return span.test(s);
    let raw = false;
    return span.test(s.split("\n").map((l) => {
      const om = /^[ \t]*:::[ \t]+([A-Za-z][A-Za-z0-9-]*)(?:[ \t]+.*)?$/.exec(l);
      if (om || /^[ \t]*:::[ \t]*$/.test(l)) { raw = !!om && String(om[1]).toLowerCase() === "log"; return ""; }
      return raw ? "" : l;
    }).join("\n"));
  };
  const para = t.paraMode === "indent"
    ? S + "p { margin: 0; text-indent: " + (t.indentDepth || "1.5em") + "; }\n" + S + "p.first, " + S + "blockquote + p, " + S + ".scene-break + p, " + S + "h2 + p, " + S + "h3 + p { text-indent: 0; }"
    : S + "p { margin: 0 0 0.85em 0; text-indent: 0; }";
  const css = [
    root + " { font-family: " + bodyFf + "; font-size: " + (scope ? t.fontSize + "px" : "100%") + "; line-height: " + leading + "; " +
      "text-align: " + (t.justify ? "justify" : "left") + "; hyphens: " + (t.hyphens ? "auto" : "manual") + "; -webkit-hyphens: " + (t.hyphens ? "auto" : "manual") + "; }",
    S + "p { orphans: 2; widows: 2; }",
    para,
    S + "blockquote { margin: 1.1em 1.6em; font-style: italic; }",
    S + "blockquote p { text-indent: 0; }",
    /* A quote's attribution: its own line, ranged right, upright. */
    S + "blockquote p.attribution { margin: 0.35em 0 0 0; text-align: right; font-style: normal; font-size: 0.92em; hyphens: manual; -webkit-hyphens: manual; }",
    S + "blockquote.has-attribution { page-break-inside: avoid; break-inside: avoid; }",
    /* BEUK:generators — a chapter epigraph the Workshop attached; only a book that has one carries the rule, so every
       other book's stylesheet stays byte for byte what it was */
    ...((sections || []).some((x) => x && x.epigraph && x.epigraph.text) ? [S + "blockquote.chapter-epigraph { margin: 0.9em 2.2em 1.4em; font-style: italic; font-size: 0.94em; }"] : []),
    /* Lists: hung markers, the items set flush, a breath above and below. */
    /* The marker hangs on the line's start side: logical padding, so a
       right-to-left book's markers stay inside the page (with physical
       padding-left they hung past it and Chromium shifted the whole
       printed page 13.5pt into the gutter); the physical value first
       for readers without logical properties. */
    S + ".book-list { margin: 0.55em 0 0.85em 0; padding: 0 0 0 1.5em; padding-inline-start: 1.5em; padding-inline-end: 0; text-indent: 0; }",
    S + "ul.book-list { list-style: disc outside; }",
    S + "ol.book-list { list-style: decimal outside; }",
    S + ".book-list li { margin: 0 0 0.3em 0; padding-left: 0.15em; padding-inline-start: 0.15em; padding-inline-end: 0; text-indent: 0; text-align: left; text-align: start; hyphens: manual; }",
    S + ".book-list li::marker { color: currentColor; }",
    /* BEUK:listmarkstyped — a list set under the marks the writer typed: its own marker is off and each item's
       mark (li-mark, the item's first characters) hangs in the list's margin where the marker stood, ranged to
       the text; a mark wider than the margin pushes its first line along, never over it */
    S + "ol.book-list-typed, " + S + "ul.book-list-typed { list-style: none; }", /* named with its element, as the two rules above are: a class alone is the weaker rule, and the list's own marker stayed on beside the typed mark (seen in a real browser) */
    S + ".book-list-typed li { text-indent: -1.65em; }",
    S + ".book-list-typed .li-mark { display: inline-block; min-width: 1.65em; box-sizing: border-box; padding-right: 0.4em; padding-inline-end: 0.4em; padding-inline-start: 0; text-indent: 0; text-align: right; text-align: end; white-space: nowrap; }",
    /* Containers. Verse: set flush left and ragged whatever the
       book's justification, no first-line indent, a line's turn-
       over hung under it, a stanza kept whole on its page when it
       fits; the <br/> between lines is for stylesheet-less readers. */
    S + ".verse { margin: 1em 0 1em 1.5em; text-align: left; }",
    S + ".verse p.stanza { margin: 0 0 0.9em 0; text-indent: 0; text-align: left; hyphens: manual; -webkit-hyphens: manual; break-inside: avoid; page-break-inside: avoid; }",
    S + ".verse p.stanza:last-child { margin-bottom: 0; }",
    S + ".verse .vl { display: block; padding-left: 1.5em; text-indent: -1.5em; }",
    S + ".verse br { display: none; }",
    /* BEUK:poemmode — a chapter that is a poem (the verse block as the chapter's own text). It stands at the
       page's own margin: the 1.5em a verse block is set in by, to part it from the prose around it, has no
       prose to part it from here. "poem-left" is then the verse block exactly: the lines flush, a line's
       turn-over hung 1.5em, ragged, no first-line indent, a stanza kept whole where it fits.
       "poem-center": every line centred, and no hung turn-over (a centred line that turns over is centred
       on both of its lines). Named with both classes, so these win over the right-to-left rules below
       whichever comes first: a right-to-left book's "left" poem ranges right, as its verse does. */
    S + ".verse.poem { margin: 1em 0; }",
    S + ".verse.poem-center, " + S + ".verse.poem-center p.stanza { text-align: center; }",
    S + ".verse.poem-center .vl { padding-left: 0; padding-right: 0; text-indent: 0; }",
    /* The studio's preview (a scope) sets a "left" poem as print does (printLayoutCss): the block only as wide
       as its longest line and centred on the page as a whole. The EPUB and the standalone page (scope "")
       keep it at the margin: an e-reader cannot be relied on to shrink a block to its lines. */
    ...(scope ? [S + ".verse.poem-left { width: -moz-fit-content; width: fit-content; max-width: 100%; margin-left: auto; margin-right: auto; }"] : []),
    /* BEUK:poemmode — the poem's look (section.verseAlign "right", stanzaGap, stanzaKeep, poemBg), written only for a
       book whose poems use it (input.poemLooks), so every other book's stylesheet is byte for byte what it was.
       "poem-right": every line ranged to the end edge (the right; in a right-to-left book, the left), no hung
       turn-over; in the preview it stands as a "left" poem does, only as wide as its longest line. The stanza gap:
       tight or airy in place of the verse block's 0.9em. "poem-break-ok": a stanza may break across a page. A paper:
       the chapter's opening and poem on a light page of its own ink, printed in its colours. */
    ...(poemLooks.right ? [
      S + ".verse.poem-right, " + S + ".verse.poem-right p.stanza { text-align: " + (rtl ? "left" : "right") + "; }",
      S + ".verse.poem-right .vl { padding-left: 0; padding-right: 0; text-indent: 0; }",
      ...(scope ? [S + ".verse.poem-right { width: -moz-fit-content; width: fit-content; max-width: 100%; margin-left: auto; margin-right: auto; }"] : [])
    ] : []),
    ...(poemLooks.gaps.indexOf("tight") !== -1 ? [S + ".verse.poem-gap-tight p.stanza { margin-bottom: 0.48em; }"] : []),
    ...(poemLooks.gaps.indexOf("airy") !== -1 ? [S + ".verse.poem-gap-airy p.stanza { margin-bottom: 1.65em; }"] : []),
    ...(poemLooks.gaps.length ? [S + ".verse.poem p.stanza:last-child { margin-bottom: 0; }"] : []),
    ...(poemLooks.breakOk ? [S + ".verse.poem-break-ok p.stanza { break-inside: auto; page-break-inside: auto; }"] : []),
    ...(poemLooks.bgs.length ? [S + ".poem-page { padding: 1.75em 1.5em 2.2em; border-radius: 3px; box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }"] : []),
    ...poemLooks.bgs.map((sp) => S + ".poem-page.poem-bg-" + sp.id + ", " + S + ".print-sec.poem-bg-" + sp.id + " { background-color: " + sp.bg + "; background-image: radial-gradient(120% 85% at 50% 0%, " + sp.bg + " 0%, " + sp.bg2 + " 100%); color: " + sp.ink + ";" +
      (sp.framed ? " border: 1px solid " + sp.rule + "; box-shadow: inset 0 0 0 5px " + sp.bg + ", inset 0 0 0 6px " + sp.rule + ";" : "") + " -webkit-print-color-adjust: exact; print-color-adjust: exact; }"),
    /* Centre / right: signs, notes, sign-offs, with a breath around them. */
    S + ".align-center, " + S + ".align-right { margin: 0.85em 0; }",
    S + ".align-center, " + S + ".align-center p, " + S + ".align-center h2, " + S + ".align-center h3 { text-align: center; text-indent: 0; hyphens: manual; -webkit-hyphens: manual; }",
    S + ".align-right, " + S + ".align-right p, " + S + ".align-right h2, " + S + ".align-right h3 { text-align: right; text-indent: 0; hyphens: manual; -webkit-hyphens: manual; }",
    S + ".verse + p, " + S + ".align-center + p, " + S + ".align-right + p { text-indent: 0; }",
    /* Letter: a written note in a hairline box, the body face in
       italic (emphasis inside it turns upright), set ragged with
       its line breaks; the sign-off flush right. A letter that
       runs over a page closes its box on each (clone). */
    S + ".letter { margin: 1.2em 0.8em; padding: 0.85em 1.1em; border: 0.75px solid currentColor; font-style: italic; text-align: left; hyphens: manual; -webkit-hyphens: manual; -webkit-box-decoration-break: clone; box-decoration-break: clone; }",
    S + ".letter p { margin: 0 0 0.7em 0; text-indent: 0; text-align: left; orphans: 2; widows: 2; }",
    S + ".letter p:last-child { margin-bottom: 0; }",
    S + ".letter p.salute { margin-bottom: 0.85em; }",
    S + ".letter p.signoff { text-align: right; margin-top: 1em; break-inside: avoid; page-break-inside: avoid; }",
    S + ".letter p.ps { font-size: 0.94em; }",
    S + ".letter em, " + S + ".letter i { font-style: normal; }",
    /* Texts: bubbles as inline blocks on a left- or right-set line
       (no flex, so older reading systems keep the two sides). Sent
       is tinted, received outlined: apart in black ink alone. */
    S + ".texts { margin: 1.1em 0.4em; text-indent: 0; hyphens: manual; -webkit-hyphens: manual; }",
    S + ".texts p { margin: 0; text-indent: 0; }",
    S + ".texts .tx { margin: 0.2em 0 0 0; break-inside: avoid; page-break-inside: avoid; }",
    S + ".texts .tx-first { margin-top: 0.65em; }",
    S + ".texts .tx-gap { margin-top: 0.5em; }",
    S + ".texts .tx-sent { text-align: right; }",
    S + ".texts .tx-recv { text-align: left; }",
    S + ".texts .tx-b { display: inline-block; max-width: 74%; padding: 0.28em 0.75em 0.32em 0.75em; border: 0.75px solid currentColor; border-radius: 0.95em; font-size: 0.92em; line-height: " + lead(1.32) + "; text-align: left; }",
    S + ".texts .tx-sent .tx-b { border-color: transparent; background: rgba(128, 128, 128, 0.2); border-bottom-right-radius: 0.25em; }",
    S + ".texts .tx-recv .tx-b { border-bottom-left-radius: 0.25em; }",
    S + ".texts .tx-who { font-size: 0.7em; letter-spacing: 0.06em; margin: 0 0.95em 0.12em 0.95em; opacity: 0.72; }",
    S + ".texts .tx-meta { text-align: center; font-size: 0.7em; letter-spacing: 0.06em; margin: 0.8em 0 0.2em 0; opacity: 0.72; }",
    S + ".texts > .tx-meta:first-child, " + S + ".texts > .tx:first-child { margin-top: 0; }",
    S + ".letter + p, " + S + ".texts + p { text-indent: 0; }",
    /* BEUK:documents — Transcript: the speaker in small capitals,
       each turn hung under it, set ragged; a stage direction in
       italic; a breath before each new exchange. */
    S + ".transcript { margin: 1em 0; text-align: left; hyphens: manual; -webkit-hyphens: manual; }",
    S + ".transcript p { margin: 0 0 0.3em 0; padding-left: 2em; padding-right: 0; text-indent: -2em; text-align: left; }",
    S + ".transcript p.tr-gap { margin-top: 0.85em; }",
    S + ".transcript p:first-child { margin-top: 0; }",
    S + ".transcript .tr-who { font-variant: small-caps; font-variant: all-small-caps; font-weight: 600; letter-spacing: 0.05em; }",
    S + ".transcript p.tr-dir { font-style: italic; }",
    S + ".transcript p.tr-dir em, " + S + ".transcript p.tr-dir i { font-style: normal; }",
    /* Log: monospace, every line as typed (white space kept, no
       hyphenation, no ligatures), a long line wrapped under a
       hanging indent; a hairline down its start edge. Dark: light
       type on a solid near-black panel (#f2f2f2 on #161616, a
       contrast of about 16:1), the panel inside the text block,
       closed on each page it runs over. */
    S + ".log { margin: 1em 0; padding: 0.15em 0 0.15em 0.85em; border-left: 1.5px solid currentColor; font-family: 'Courier New', 'Liberation Mono', 'DejaVu Sans Mono', Menlo, Consolas, monospace; font-size: 0.78em; line-height: " + lead(1.45) + "; text-align: left; text-indent: 0; hyphens: none; -webkit-hyphens: none; font-variant-ligatures: none; letter-spacing: 0; word-spacing: 0; -webkit-box-decoration-break: clone; box-decoration-break: clone; }",
    S + ".log p.lg { margin: 0; padding-left: 2em; padding-right: 0; text-indent: -2em; text-align: left; white-space: pre-wrap; overflow-wrap: anywhere; word-wrap: break-word; hyphens: none; -webkit-hyphens: none; orphans: 1; widows: 1; }",
    S + ".log.log-dark { border-left: 0; padding: 0.8em 1em; background: #161616; background-color: #161616; color: #f2f2f2; }",
    S + ".log.log-dark p.lg { color: #f2f2f2; }",
    /* a right-to-left line (dir="rtl", logLineDir) hangs from the right */
    S + ".log p.lg[dir=\"rtl\"] { padding-left: 0; padding-right: 2em; text-align: right; }",
    /* Insert: a paper card set apart, ragged, its line breaks kept,
       its title small above. Here square and boxed (the EPUB); the
       preview and the print turn it and soften its edge. */
    S + ".insert { margin: 1.4em 1.2em; padding: 0.9em 1.15em; border: 0.75px solid currentColor; font-size: 0.95em; text-align: left; text-indent: 0; hyphens: manual; -webkit-hyphens: manual; break-inside: avoid; page-break-inside: avoid; }",
    S + ".insert p { margin: 0 0 0.6em 0; text-indent: 0; text-align: left; }",
    S + ".insert p:last-child { margin-bottom: 0; }",
    S + ".insert p.ins-title { font-size: 0.72em; letter-spacing: 0.14em; text-transform: uppercase; font-weight: 600; margin-bottom: 0.75em; }",
    ...(scope ? [S + ".insert { " + INSERT_CARD_LOOK + " }"] : []),
    /* a card too tall for a page (insertIsLong) is set square and breaks, each piece closed */
    S + ".insert.ins-long { transform: none; break-inside: auto; page-break-inside: auto; -webkit-box-decoration-break: clone; box-decoration-break: clone; }",
    /* Redaction: a solid bar in the ink, a bar per word (so a long
       one still wraps), the words themselves never written. */
    S + ".redact { white-space: normal; }",
    S + ".redact .rd-w { display: inline-block; height: 0.95em; vertical-align: -0.17em; background: currentColor; -webkit-print-color-adjust: exact; print-color-adjust: exact; }",
    /* A hard (unblurred) shadow laps each bar over the next, so no
       hairline seam shows between the words of one redaction. */
    S + ".redact .rd-w:not(:last-child) { box-shadow: 0.1em 0 0 currentColor; }",
    S + ".transcript + p, " + S + ".log + p, " + S + ".insert + p { text-indent: 0; }",
    /* BEUK:layout — a margin note, as the EPUB and a narrow preview
       set it: an indented, ruled aside after its paragraph, smaller,
       in italic (the studio's surfaces in a handwriting face), the
       name above it in its ink. The floated copy (.mn-float) shows
       only where a margin column is open (marginColumnRules). */
    S + ".mnote { display: block; margin: 0.45em 0 0.85em 1.6em; padding: 0.1em 0 0.1em 0.75em; border-left: 1.5px solid currentColor; font-style: italic; font-size: 0.86em; line-height: " + lead(1.35) + "; text-align: left; text-indent: 0; hyphens: manual; -webkit-hyphens: manual; break-inside: avoid; page-break-inside: avoid; }",
    ...(scope ? [S + ".mnote { font-family: 'Patrick Hand', " + bodyFf + "; }"] : []),
    S + ".mnote p { margin: 0 0 0.3em 0; text-indent: 0; text-align: left; orphans: 1; widows: 1; }",
    S + ".mnote p:last-child { margin-bottom: 0; }",
    S + ".mnote .mn-who { display: block; font-style: normal; font-weight: 700; font-size: 0.8em; letter-spacing: 0.06em; margin: 0 0 0.15em 0; text-decoration-line: underline; text-underline-offset: 0.18em; text-decoration-thickness: 1px; }",
    S + ".mnote.mn-float { display: none; }",
    S + ".mnote em, " + S + ".mnote i { font-style: normal; }",
    ...(scope ? MARGIN_INKS.map((k, i) => root + ".pv-dark .mnote.mn-ink-" + (i + 1) + " { color: " + k.dark + "; }") : []),
    ...MARGIN_INKS.map((k, i) => S + ".mnote.mn-ink-" + (i + 1) + " { color: " + k.hex + "; border-left-style: " + k.rule + ";" + (k.rule === "double" ? " border-left-width: 3px;" : k.rule === "dotted" ? " border-left-width: 2px;" : "") + " } " + S + ".mn-ink-" + (i + 1) + " .mn-who { text-decoration-style: " + k.rule + "; }"),
    /* Sideways, upside-down: set upright in the EPUB and a narrow
       preview, the turned content in a ruled box like a figure. */
    S + ".sideways { margin: 1.2em 0; padding: 0.75em 0.9em; border: 0.75px solid currentColor; break-inside: avoid; page-break-inside: avoid; text-indent: 0; }",
    S + ".sideways p:first-child, " + S + ".upside-down p:first-child { text-indent: 0; }",
    S + ".upside-down { margin: 1em 0; break-inside: avoid; page-break-inside: avoid; }",
    ...(scope ? [S + ".upside-down .ud-in { transform: rotate(180deg); }"] : []),
    S + ".sideways + p, " + S + ".upside-down + p, " + S + "p.mn-ni { text-indent: 0; }",
    /* A wide preview opens the margin column and turns a sideways
       block on a page of its own (--pv-w / --pv-h: the page's
       column, set by measurePages). */
    ...(scope ? marginColumn.concat([
      root + ".lay-wide .sideways { break-before: column; break-after: column; break-inside: avoid; position: relative; width: var(--pv-w, 100%); height: var(--pv-h, 30em); margin: 0; padding: 0; border: 0; overflow: hidden; display: flex; flex-direction: column; justify-content: flex-end; }",
      root + ".lay-wide .sideways .sw-in { position: absolute; top: 0; left: var(--pv-w, 100%); width: var(--pv-h, 30em); height: var(--pv-w, 100%); box-sizing: border-box; padding: 0 1em; transform-origin: 0 0; transform: rotate(90deg); display: flex; flex-direction: column; justify-content: center; overflow: hidden; }"
    ]) : []),
    /* Back matter. Hanging: one entry per line, flush, its turn-
       over hung 1.5em (logical, so a right-to-left book hangs at
       the right), ragged, no first-line indent; a blank line is a
       breath. Columns: compact type, block paragraphs, ragged. The
       EPUB and print documents (scope "") set one column here —
       print adds its two in printTypeCss; the studio's preview
       (a scope) sets two when the page is wide enough for two
       13em columns, one when it is narrow. */
    S + ".hanging { margin: 0.9em 0; text-indent: 0; text-align: left; hyphens: manual; -webkit-hyphens: manual; }",
    S + ".hanging p.hg, " + S + ".cols-hanging p.hg { margin: 0 0 0.28em 0; padding: 0 0 0 1.5em; padding-inline-start: 1.5em; padding-inline-end: 0; text-indent: -1.5em; text-align: left; orphans: 2; widows: 2; }",
    S + ".hanging p.hg-gap, " + S + ".cols-hanging p.hg-gap { margin-top: 0.85em; }",
    S + ".columns { margin: 0.9em 0; font-size: 0.9em; text-indent: 0; text-align: left; }",
    S + ".columns p { margin: 0 0 0.5em 0; text-indent: 0; text-align: left; }",
    S + ".cols-hanging p.hg { margin-bottom: 0.12em; padding-left: 1em; padding-inline-start: 1em; padding-inline-end: 0; text-indent: -1em; }",
    S + ".columns h2, " + S + ".columns h3 { break-after: avoid; page-break-after: avoid; }",
    S + ".columns > :first-child, " + S + ".hanging > :first-child { margin-top: 0; }",
    S + ".hanging + p, " + S + ".columns + p { text-indent: 0; }",
    ...(scope ? [S + ".columns { columns: 2 13em; -webkit-columns: 2 13em; column-gap: 1.6em; column-fill: balance; }"] : []),
    /* BEUK:table — a table as a book sets one: as wide as its
       words need, never under half the measure (so a caption is
       not squeezed into a narrow table's width) and never over
       it, centred as a figure is;
       a rule above and below and one under the header row, no
       upright rules and no boxes; the caption above, in italic;
       cells set from the line's start, ragged, never indented,
       their words on lining, even-width figures; a column of
       figures (.num) set to the line's end, each figure whole on
       its line. Padding is logical (the physical value first for
       readers without logical properties), so a right-to-left
       book mirrors by its direction alone. A row is never split
       between pages; the caption and the header row stay with
       the row after them. A cell breaks at its spaces first,
       then hyphenates as the book's prose does (the hyphens the
       book sets are inherited; a caption and a header never
       hyphenate), and only a string with neither is broken where
       it must be, rather than run off the page or screen (there
       is no sideways scroll: a scrolling box cannot be broken
       between pages, and no e-reader scrolls one); a figure and
       a short cell (.nb) never break. Tables of five, seven and
       nine columns and more step their type down. */
    S + ".tbl { margin: 1.15em 0; text-indent: 0; }",
    S + ".tbl table { width: auto; min-width: 50%; max-width: 100%; margin: 0 auto; border-collapse: collapse; border-spacing: 0; border-top: 1px solid currentColor; border-bottom: 1px solid currentColor; font-size: 0.92em; line-height: " + lead(1.35) + "; text-indent: 0; font-variant-numeric: lining-nums tabular-nums; }",
    S + ".tbl caption { caption-side: top; padding: 0 0 0.5em 0; font-style: italic; line-height: " + lead(1.35) + "; text-align: left; text-align: start; text-indent: 0; hyphens: manual; -webkit-hyphens: manual; page-break-after: avoid; break-after: avoid; }",
    S + ".tbl caption em, " + S + ".tbl caption i { font-style: normal; }",
    S + ".tbl th, " + S + ".tbl td { padding: 0.34em 1.5em 0.34em 0; padding-inline-start: 0; padding-inline-end: 1.5em; border: 0; vertical-align: top; text-align: left; text-align: start; text-indent: 0; font-weight: inherit; overflow-wrap: anywhere; }",
    S + ".tbl thead th { vertical-align: bottom; font-weight: 600; border-bottom: 0.75px solid currentColor; }",
    S + ".tbl .num { text-align: right; text-align: end; }",
    S + ".tbl td.num, " + S + ".tbl .nb { white-space: nowrap; }",
    /* a header word is kept whole (the column is never narrower
       than its longest header word) up to eight columns; past
       that nothing is promised but that it all stays on the page */
    S + ".tbl th { overflow-wrap: break-word; hyphens: manual; -webkit-hyphens: manual; }",
    /* the steps are set on the cells (of the table's 0.92em), so
       the caption keeps its size: 0.84, 0.77 and 0.7 of the text */
    S + ".tbl.tbl-w1 th, " + S + ".tbl.tbl-w1 td { font-size: 0.913em; padding-inline-end: 1em; }",
    S + ".tbl.tbl-w2 th, " + S + ".tbl.tbl-w2 td { font-size: 0.837em; padding-inline-end: 0.55em; }",
    S + ".tbl.tbl-w3 th, " + S + ".tbl.tbl-w3 td { font-size: 0.761em; padding-inline-end: 0.45em; overflow-wrap: anywhere; }",
    S + ".tbl th:last-child, " + S + ".tbl td:last-child { padding-right: 0; padding-inline-end: 0; }",
    S + ".tbl tr { page-break-inside: avoid; break-inside: avoid; }",
    S + ".tbl thead { page-break-after: avoid; break-after: avoid; }",
    S + ".tbl + p { text-indent: 0; }",
    S + ".chapter-opening { text-align: center; margin: 2.2em 0 1.6em 0; page-break-after: avoid; }",
    S + ".chapter-number { font-family: " + headFf + "; font-size: 0.78em; letter-spacing: 0.32em; text-transform: uppercase; text-indent: 0; margin: 0 0 0.9em 0; opacity: 0.75; }",
    S + ".chapter-title { font-family: " + headFf + "; font-weight: 600; font-size: " + CHAPTER_TITLE_EM.base + "em; line-height: " + lead(1.2) + "; margin: 0; text-align: center; }",
    S + ".chapter-title.small { font-size: " + CHAPTER_TITLE_EM.small + "em; }",
    S + ".chapter-subtitle { font-style: italic; font-size: 1.02em; margin: 0.55em 0 0 0; text-indent: 0; opacity: 0.85; }",
    S + ".chapter-rule { margin: 1.1em auto 0 auto; width: 7.5em; max-width: 60%; }",
    /* Chapter header styles */
    S + ".ch-modern_stacked { text-align: left; margin-top: 1.6em; }",
    S + ".ch-modern_stacked .chapter-title { text-align: left; }",
    S + ".ch-modern_stacked .chapter-number { margin-bottom: 0.5em; }",
    S + ".ch-modern_stacked .chapter-subtitle { text-align: left; }",
    S + ".ch-modern_stacked .chapter-rule { margin: 1.2em 0 0 0; width: 3.2em; max-width: 40%; border-top: 2px solid currentColor; padding-top: 0; }",
    S + ".ch-modern_stacked .chapter-rule svg { display: none; }",
    S + ".ch-editorial_left { text-align: left; margin-top: 2em; }",
    S + ".ch-editorial_left .chapter-title { text-align: left; font-size: " + CHAPTER_TITLE_EM.editorial + "em; }",
    S + ".ch-editorial_left .chapter-number { border-left: 0.22em solid currentColor; padding-left: 0.6em; margin-bottom: 0.7em; opacity: 0.85; }",
    S + ".ch-editorial_left .chapter-subtitle { text-align: left; }",
    S + ".ch-editorial_left .chapter-rule { margin: 1.1em 0 0 0; }",
    S + ".ch-ornate_framed { border: 3px double currentColor; padding: 1.7em 1.2em 1.5em 1.2em; margin-top: 1.8em; }",
    /* The chapter header, designed element by element (a
       custom theme): these rules follow the header-style
       rules and are scoped through the opening, so the
       writer's number, title and subtitle stand exactly as
       designed — font, size, alignment, casing, spacing. */
    ...headerRules,
    /* BEUK:finetune — the title's size and spacing steps, after the rules they refine (nothing for standard) */
    ...fineTuneRules,
    S + ".dedication { text-align: center; padding-top: 20%; font-style: italic; }",
    S + ".dedication p { text-indent: 0; margin: 0 0 0.6em 0; text-align: center; }",
    S + "svg.ornament { display: block; width: 100%; height: auto; }",
    /* A writer's own flourish, standing where an ornament
       stands: a small centred device at an em-based height —
       the same composed size on a phone, on paper, and in the
       package — never a full-page picture. object-fit keeps
       the device's own proportions whatever its shape. */
    S + "img.ornament-img { display: inline-block; height: 1.5em; width: auto; max-width: 100%; object-fit: contain; vertical-align: middle; }",
    S + ".tp-top img.ornament-img { display: block; margin: 0 auto; }",
    S + "img.head-flourish { display: block; height: 1.7em; width: auto; max-width: 62%; object-fit: contain; margin: 0.5em auto; }",
    S + ".ch-modern_stacked img.head-flourish, " + S + ".ch-editorial_left img.head-flourish { margin-left: 0; margin-right: 0; }",
    /* A scene-break ornament is glued to the words on BOTH
       sides: never the first thing on a page, never the last.
       A figure beside a break may take a page of its own, but
       it can no longer evict the ornament onto a page alone —
       the break before and the break after the ornament are
       both forbidden, so it always shares its page with the
       neighbouring text. */
    S + ".scene-break { text-align: center; margin: 1.5em auto; width: 7.5em; max-width: 55%; page-break-inside: avoid; break-inside: avoid; page-break-before: avoid; break-before: avoid; page-break-after: avoid; break-after: avoid; }",
    /* The other side of the same glue: the block standing just
       before a scene break carries this class (the renderer
       marks it), so the break after it is forbidden too — the
       ornament is held to its neighbours from both directions. */
    S + ".pre-break { page-break-after: avoid; break-after: avoid; }",
    /* BEUK:dropcapfloat — the drop cap is the float, in every engine. It had an `@supports (initial-letter: N)` path
       that took the float off: measured 2026-12-01 on V's KDP EPUB page itself (Playwright, unpaged and paged), only
       Chromium takes that path (WebKit 26.5 answers no to the unprefixed test, so it floats). Chromium 149 applies
       initial-letter to a ::first-letter only, not to an element: on Beuk's .dropcap span it did nothing, so the
       path took the float off and left a large inline letter on the first line, RAISED, not dropped (the bug V
       saw in Beuk's preview, and what a Blink reader of the EPUB would draw). WebKit 26.5 does the same with a
       span, which it never met for the same @supports reason. Kindle Previewer 4.0.5 and WebKit draw the float.
       One rule now, the float, in every engine.
       BEUK:dropcapheight — sized to span the depth's lines (dropcapSize), and set from the line's start: floated right
       in a right-to-left book (a paragraph there opening on a Latin letter takes one). A face with no metrics keeps the
       size it had, mirrored the same way. */
    dropSize
      ? S + ".dropcap { float: " + (rtl ? "right" : "left") + "; font-family: " + headFf + "; font-weight: 600; " + dropSize + " }"
      : S + ".dropcap { float: " + (rtl ? "right" : "left") + "; font-family: " + headFf + "; font-weight: 600; font-size: " + Math.round(t.dropDepth * 920) / 1000 + "em; line-height: 0.82; padding: " + (rtl ? "0.06em 0 0 0.14em" : "0.06em 0.14em 0 0") + "; }",
    S + ".leadin { font-variant: small-caps; -webkit-font-variant: small-caps; letter-spacing: 0.045em; font-weight: 600; }",
    /* A link wears the text's own ink, underlined; in print it is
       a plain span (printUnlink) and reads as the words alone. */
    S + "a.ext-link { color: inherit; text-decoration: underline; text-underline-offset: 0.15em; }",
    S + "span.ext-link { color: inherit; text-decoration: none; }",
    /* BEUK:supsubs (V, 2026-12-09) — a raised or lowered figure the writer set: small, and out of the line's spacing
       so a line holding one is no taller than its neighbours (class "wmark": a note's own <sup> keeps its look); a
       struck word, struck. */
    S + "sup.wmark, " + S + "sub.wmark { font-size: 0.72em; line-height: 0; }",
    S + "s { text-decoration: line-through; }",
    /* BEUK:tracking (V, 2026-12-10) — a span of words the writer spaced ("{trk:STEP|WORDS}", inlineMd's
       <span class="trk trk-STEP">): the step's em added to its letter-spacing. In a file made of the book (no scope)
       written only for a book that holds a span, so every other book's stylesheet is byte for byte what it was; on the
       studio's own page (a scope) always there, as the depths below are, since its stylesheet is not written again
       each time the text changes. */
    ...(scope || (Array.isArray(sections) ? sections : []).concat(...(Array.isArray(boxSetVolumes) ? boxSetVolumes : []).map((v) => (v && Array.isArray(v.sections) ? v.sections : []))).some((s) => s && holdsTrackSpan(s.content))
      ? [S + ".trk-tight { letter-spacing: -0.02em; }", S + ".trk-snug { letter-spacing: -0.01em; }", S + ".trk-open { letter-spacing: 0.05em; }", S + ".trk-wide { letter-spacing: 0.12em; }", S + ".trk-display { letter-spacing: 0.2em; }"] : []),
    S + ".endnote-ref { font-size: 0.72em; line-height: 0; }",
    S + ".endnotes { margin-top: 2em; border-top: 1px solid currentColor; padding-top: 0.8em; font-size: 0.85em; }",
    S + ".endnotes-h { text-indent: 0; font-family: " + headFf + "; letter-spacing: 0.2em; text-transform: uppercase; font-size: 0.8em; }",
    S + ".endnote { text-indent: 0; margin: 0 0 0.4em 0; }",
    S + ".noteref { text-decoration: none; color: inherit; }",
    S + ".note-back { text-decoration: none; color: inherit; }",
    S + "figure.book-img { margin: 1.4em auto; text-align: center; text-indent: 0; page-break-inside: avoid; break-inside: avoid; }",
    S + "figure.book-img img { display: block; margin: 0 auto; max-width: 88%; height: auto; }",
    S + "figure.book-img figcaption { font-size: 0.85em; font-style: italic; text-align: center; margin-top: 0.55em; text-indent: 0; opacity: 0.85; }",
    S + "figure.book-img figcaption em { font-style: normal; }", /* emphasis inside an italic caption turns roman */
    /* A scene image stands full-width in the flow at its break. */
    S + "figure.scene-img { margin: 1.6em 0; page-break-inside: avoid; break-inside: avoid; }",
    S + "figure.scene-img img { max-width: 100%; width: 100%; }",
    S + "figure.book-img.full-bleed { margin: 1.4em 0; }",
    S + "figure.book-img.full-bleed img { max-width: 100%; width: 100%; }",
    S + ".img-missing { border: 1px dashed currentColor; padding: 0.5em 1em; }",
    S + ".inhead { font-family: " + headFf + "; margin: 1.3em 0 0.6em 0; text-align: left; }",
    /* BEUK:headdepths — the three depths below a section's h2 and h3 (h4, h5, h6: "### ", "#### ", "##### "). Left to
       a reader's own stylesheet, an h5 and an h6 are set smaller than the text they head; here each is the text's
       size and told from the next by its cut: h4 bold, h5 bold italic, h6 italic. In a file made of the book (the
       EPUB's stylesheet, the web page's, the print interior's: no scope) they are written only for a book that
       holds such a heading, so every other book's stylesheet is byte for byte what it was; on the studio's own
       page (a scope: the preview, the print view) they are always there, since its stylesheet is not written
       again each time the text changes. */
    ...(scope || (Array.isArray(sections) ? sections : []).concat(...(Array.isArray(boxSetVolumes) ? boxSetVolumes : []).map((v) => (v && Array.isArray(v.sections) ? v.sections : []))).some((s) => s && /^[ \t]*#{3,5} /m.test(String(s.content || "")))
      ? [S + "h4.inhead, " + S + "h5.inhead, " + S + "h6.inhead { font-size: 1em; }", S + "h5.inhead, " + S + "h6.inhead { font-style: italic; }", S + "h6.inhead { font-weight: 400; }"] : []),
    S + ".empty-note { text-indent: 0; font-style: italic; opacity: 0.6; text-align: center; margin-top: 3em; }",
    S + ".plate-page { margin: 0; height: 100%; text-indent: 0; page-break-after: always; break-after: page; -webkit-column-break-after: always; break-inside: avoid; }",
    S + ".plate-page img { display: block; width: 100%; height: 100%; object-fit: cover; }",
    /* BEUK:platefit — shown whole: the same box (the page area, inside the margins), the picture fitted in it and centred.
       Written only for a book that has a whole plate, so every other book's stylesheet is byte for byte what it was. */
    ...(wholePlate ? [S + ".plate-page.plate-whole img { object-fit: contain; object-position: center center; }"] : []),
    /* Chapter backdrops: the art layer sits behind the opening,
       sized to the first page or so and dissolving at its foot so
       it never ends in a hard edge; the words ride above it. The
       strengths are whispers by design — the type always wins.
       BEUK:kindlebackdrop — none of them in the KDP file (epubNoBackdrops): the package carries no backdrop. */
    ...(scope || !noBackdrops ? [
    S + ".ch-wrap { position: relative; }",
    S + ".ch-wrap > :not(.bd-layer) { position: relative; }",
    S + ".chapter-opening.has-bd { position: relative; }",
    S + ".bd-layer { position: absolute; top: 0; left: 0; right: 0; height: 32em; max-height: 120%; background-size: cover; background-position: center 28%; background-repeat: no-repeat; pointer-events: none; -webkit-mask-image: linear-gradient(to bottom, #000 50%, rgba(0,0,0,0) 97%); mask-image: linear-gradient(to bottom, #000 50%, rgba(0,0,0,0) 97%); }",
    S + ".bd-whisper { opacity: 0.13; }",
    S + ".bd-soft { opacity: 0.22; }",
    S + ".bd-strong { opacity: 0.34; }",
    /* Spread: on a screen there is no facing page, so the art
       leans in from the binding edge and is gone a third of the
       way across — under the first letters it is a trace. */
    S + ".bd-spread { opacity: 1; -webkit-mask-image: linear-gradient(to bottom, #000 50%, rgba(0,0,0,0) 97%), linear-gradient(to right, rgba(0,0,0,.34) 0%, rgba(0,0,0,.14) 8%, rgba(0,0,0,.04) 20%, rgba(0,0,0,0) 36%); -webkit-mask-composite: source-in; mask-image: linear-gradient(to bottom, #000 50%, rgba(0,0,0,0) 97%), linear-gradient(to right, rgba(0,0,0,.34) 0%, rgba(0,0,0,.14) 8%, rgba(0,0,0,.04) 20%, rgba(0,0,0,0) 36%); mask-composite: intersect; }",
    '[dir="rtl"] ' + S + ".bd-spread, " + S + '[dir="rtl"] .bd-spread { -webkit-mask-image: linear-gradient(to bottom, #000 50%, rgba(0,0,0,0) 97%), linear-gradient(to left, rgba(0,0,0,.34) 0%, rgba(0,0,0,.14) 8%, rgba(0,0,0,.04) 20%, rgba(0,0,0,0) 36%); mask-image: linear-gradient(to bottom, #000 50%, rgba(0,0,0,0) 97%), linear-gradient(to left, rgba(0,0,0,.34) 0%, rgba(0,0,0,.14) 8%, rgba(0,0,0,.04) 20%, rgba(0,0,0,0) 36%); }'
    ] : []),
    S + ".plate-full { margin: 0; text-align: center; text-indent: 0; }",
    S + ".plate-full img { display: block; width: 100%; height: auto; margin: 0 auto; }",
    /* BEUK:platefit — shown whole in the ebook: its own proportions
       (width and height both auto), held inside the screen both
       ways so a tall picture neither overflows nor splits. */
    ...(wholePlate ? [S + ".plate-full.plate-whole img { width: auto; height: auto; max-width: 100%; max-height: 94vh; }"] : []),
    /* A captioned frontispiece: the picture held short enough for
       its caption to stay on the plate, the caption set as a
       figure's is (print holds the picture to the page area). */
    S + ".plate-full.has-caption img { width: auto; max-width: 100%; max-height: 82vh; }",
    S + ".plate-full .plate-caption { font-size: 0.85em; font-style: italic; text-align: center; text-indent: 0; margin: 0.6em 0 0 0; opacity: 0.85; }",
    S + ".plate-full .plate-caption em { font-style: normal; }",
    S + ".halftitle { text-align: center; padding-top: 22%; }",
    S + ".cover-page { text-align: center; margin: 0; }",
    S + ".cover-page img.cover-img { display: block; width: 100%; height: auto; margin: 0 auto; }",
    S + ".ht-title { font-family: " + headFf + "; font-size: 1.5em; text-indent: 0; }",
    S + ".ht-line2 { font-family: " + bodyFf + "; font-size: 1.02em; font-style: italic; text-indent: 0; margin-top: 0.7em; opacity: 0.85; }",
    S + ".titlepage { text-align: center; height: 100%; }",
    S + ".titlepage .tp-top { width: 6em; margin: 12% auto 0 auto; }",
    S + ".tp-title { font-family: " + headFf + "; font-size: 2.5em; line-height: " + lead(1.15) + "; margin: 0.7em 0 0 0; }",
    S + ".tp-subtitle { font-style: italic; font-size: 1.12em; text-indent: 0; margin-top: 0.7em; opacity: 0.88; }",
    S + ".tp-author { font-family: " + headFf + "; font-size: 1.15em; letter-spacing: 0.14em; text-transform: uppercase; text-indent: 0; margin-top: 1.6em; }",
    S + ".tp-publisher { text-indent: 0; margin-top: 34%; font-size: 0.95em; letter-spacing: 0.08em; }",
    S + ".copyright { font-size: 0.82em; line-height: " + lead(1.5) + "; padding-top: 16%; }",
    S + ".copyright p { text-indent: 0; margin: 0 0 0.9em 0; text-align: left; }",
    S + ".toc-title { font-family: " + headFf + "; font-size: 1.6em; text-align: center; margin: 1.4em 0 1.2em 0; }",
    S + ".toc-list { list-style: none; margin: 0; padding: 0; }",
    S + ".toc-list li { display: flex; align-items: baseline; gap: 0.5em; margin: 0 0 0.7em 0; }",
    S + ".toc-dots { flex: 1; border-bottom: 1px dotted currentColor; opacity: 0.5; transform: translateY(-0.25em); }",
    /* BEUK:toclinks — an EPUB contents entry is a link; it wears the entry's own colour and no underline */
    S + ".toc-link { color: inherit; text-decoration: none; }",
    S + ".part-divider { text-align: center; padding-top: 26%; page-break-inside: avoid; }",
    S + ".part-kicker { font-family: " + headFf + "; font-size: 0.8em; letter-spacing: 0.32em; text-transform: uppercase; text-indent: 0; margin: 0 0 1em 0; opacity: 0.75; }",
    S + ".part-title { font-family: " + headFf + "; font-weight: 600; font-size: 2.1em; line-height: " + lead(1.18) + "; margin: 0; text-align: center; }",
    S + ".part-subtitle { font-style: italic; font-size: 1.05em; text-indent: 0; margin-top: 0.7em; opacity: 0.88; }",
    S + ".part-rule { margin: 1.4em auto 0 auto; width: 7.5em; max-width: 60%; }",
    S + ".part-body { margin-top: 2em; text-align: left; }",
    S + ".toc-part { font-weight: 600; margin-top: 0.9em; }",
    S + ".toc-child { margin-left: 1.4em; }",
    S + ".vol-divider { text-align: center; padding-top: 26%; }",
    S + ".vol-kicker { font-family: " + headFf + "; font-size: 0.8em; letter-spacing: 0.32em; text-transform: uppercase; text-indent: 0; margin: 0 0 1em 0; opacity: 0.75; }",
    S + ".vol-title { font-family: " + headFf + "; font-weight: 600; font-size: 2.1em; line-height: " + lead(1.18) + "; margin: 0; text-align: center; }",
    S + ".vol-author { font-family: " + headFf + "; font-size: 1.02em; letter-spacing: 0.14em; text-transform: uppercase; text-indent: 0; margin-top: 1.2em; opacity: 0.85; }",
    S + ".vol-rule { margin: 1.4em auto 0 auto; width: 7.5em; max-width: 60%; }",
    /* BEUK:wholetitles — a title or a head is never divided: the text's hyphens (inherited from the body) stop at it, and only
       a soft hyphen the writer typed still counts. A single word wider than its line has no other place to break: it is
       broken at the line's edge, with no hyphen, rather than run off the page (in print Chromium would shrink the whole
       book to fit it). */
    [".chapter-title", ".chapter-subtitle", ".part-title", ".part-subtitle", ".vol-title", ".tp-title", ".tp-subtitle", ".ht-title", ".toc-title", ".inhead"].map((x) => S + x).join(", ") + " { hyphens: manual; -webkit-hyphens: manual; overflow-wrap: break-word; }"
  ];
  /* BEUK:nineindic — letter-spacing pulls joined letters apart (Devanagari's headline breaks between them), so a book in a
     language whose pack says its letters join has none on the labels Beuk spaces out itself. Every other book: no rule. */
  if (input.joined) {
    css.push([".chapter-number", ".part-kicker", ".vol-kicker", ".endnotes-h", ".leadin", ".tp-author", ".tp-publisher", ".vol-author", ".texts .tx-who", ".texts .tx-meta",
      ".transcript .tr-who", ".insert p.ins-title", ".mnote .mn-who"].map((x) => S + x).join(", ") + " { letter-spacing: normal; }");
  }
  /* BEUK:scriptfonts — a right-to-left book (dir="rtl" on its
     documents and preview): what the rules above set flush left
     is set flush right, the editorial bar and the contents
     indent move to the right edge. Left-to-right books get
     exactly the CSS they always had. */
  if (rtl) {
    if (!t.justify) css.push(root + " { text-align: right; }");
    css.push(
      S + ".ch-modern_stacked, " + S + ".ch-modern_stacked .chapter-title, " + S + ".ch-modern_stacked .chapter-subtitle, " +
        S + ".ch-editorial_left, " + S + ".ch-editorial_left .chapter-title, " + S + ".ch-editorial_left .chapter-subtitle, " +
        S + ".copyright p, " + S + ".inhead, " + S + ".part-body { text-align: right; }",
      S + ".ch-editorial_left .chapter-number { border-left: 0; padding-left: 0; border-right: 0.22em solid currentColor; padding-right: 0.6em; }",
      S + ".toc-child { margin-left: 0; margin-right: 1.4em; }",
      /* Verse: flush right, its inset and a line's hung turn-over
         on the right edge (text-indent already follows the line's
         direction). */
      S + ".verse { margin: 1em 1.5em 1em 0; text-align: right; }",
      S + ".verse p.stanza { text-align: right; }",
      S + ".verse .vl { padding-left: 0; padding-right: 1.5em; }",
      /* Letters and texts mirror: the letter reads from the right
         and signs off at the left; sent bubbles stand at the left
         (the closing side), received at the right, tails turned. */
      S + ".letter, " + S + ".letter p, " + S + ".texts .tx-b, " + S + ".texts .tx-recv { text-align: right; }",
      S + ".letter p.signoff, " + S + ".texts .tx-sent { text-align: left; }",
      S + ".texts .tx-sent .tx-b { border-bottom-right-radius: 0.95em; border-bottom-left-radius: 0.25em; }",
      S + ".texts .tx-recv .tx-b { border-bottom-left-radius: 0.95em; border-bottom-right-radius: 0.25em; }",
      /* A quote's attribution stands at the line's end: the left. */
      S + "blockquote p.attribution { text-align: left; }",
      /* BEUK:documents — a transcript and a log hang their turn-overs
         from the right edge, the log's rule on the right; an insert
         is set from the right and turned the other way. */
      /* a log line keeps its own direction (dir, logLineDir): only the panel is mirrored */
      S + ".transcript, " + S + ".transcript p, " + S + ".log, " + S + ".insert, " + S + ".insert p { text-align: right; }",
      S + ".transcript p { padding-left: 0; padding-right: 2em; }",
      S + ".log { padding: 0.15em 0.85em 0.15em 0; border-left: 0; border-right: 1.5px solid currentColor; }",
      S + ".log.log-dark { border-right: 0; padding: 0.8em 1em; }",
      ...(scope ? [S + ".insert { transform: rotate(1.5deg); }"] : []),
      /* BEUK:layout — a margin note's inset and rule on the right
         (its floated copy goes to the left column: marginColumnRules). */
      S + ".mnote { margin: 0.45em 1.6em 0.85em 0; padding: 0.1em 0.75em 0.1em 0; border-left: 0; border-right: 1.5px solid currentColor; text-align: right; }",
      S + ".mnote p { text-align: right; }",
      ...MARGIN_INKS.map((k, i) => S + ".mnote.mn-ink-" + (i + 1) + " { border-left-style: none; border-right-style: " + k.rule + ";" + (k.rule === "double" ? " border-right-width: 3px;" : k.rule === "dotted" ? " border-right-width: 2px;" : "") + " }"),
      /* Back matter reads from the right: hanging entries flush right
         (their turn-over hung at the right, by the logical padding). */
      S + ".hanging, " + S + ".hanging p.hg, " + S + ".columns, " + S + ".columns p { text-align: right; }",
      /* BEUK:table — a table reads from the right (its columns run
         right to left by the direction alone): cells flush right,
         their gap on the left, a column of figures at the line's
         end, the left. Each figure reads in its own direction by
         the span dir="auto" round its words (CONTAINER_KINDS.table), never by
         unicode-bidi here: EPUB 3.3 forbids it and direction in a
         style sheet (EPUBCheck CSS-001). The physical values are
         for readers without logical properties. */
      S + ".tbl caption, " + S + ".tbl th, " + S + ".tbl td { text-align: right; text-align: start; }",
      S + ".tbl th, " + S + ".tbl td { padding-right: 0; padding-left: 1.5em; padding-inline-start: 0; padding-inline-end: 1.5em; }",
      S + ".tbl th:last-child, " + S + ".tbl td:last-child { padding-left: 0; padding-inline-end: 0; }",
      S + ".tbl .num { text-align: left; }");
  }
  /* BEUK:displayfaces + BEUK:bookcolour — nothing at all unless the
     book wears a display face or a colour. */
  css.push(...displayRules, ...colourRules);
  return css.join("\n");
}
