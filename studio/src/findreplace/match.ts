import type { Mark, Node } from 'prosemirror-model';
import { DELIMITED_MARKS, LINE_BLOCKS, textblockPrefix, toDoc } from '@book/editor/index.js';
import { closeOf, escapeTags, inlinePlan, openOf, openingOrder } from '@book/editor/convert.js';

/* BEUK:findreplace — what Find and Replace may read and change in a chapter's text, and how a change is checked.

   A chapter is held as 1.0's `content` (the TEXT, with its markup: "*" "**" around italic and bold, "[words](address)"
   around a link, "<sup>" "<sub>" "<s>" around raised, lowered and struck words, "[^1]" for a note's mark, "::: kind"
   lines around a block, "# " before a heading, and the rest) and, read by the book's own converter (toDoc), as a
   document of runs of text that each carry their marks.

   WHAT IS SEARCHED: the writer's words, and nothing of the markup. A RUN is one text node of a textblock (a
   paragraph, a heading, a note's own text, a quote's line, a list item): its characters are exactly characters of the
   text, with no markup between them, but one: BEUK:supsubs, a tag the writer typed as words ("<s>") is written with the
   escape's backslash before it ("\<s>"). That backslash is the run's (inside [start, end), listed in `esc`), never
   the writer's: never searched, and a change writes the run's words again with every such tag escaped, so it is never
   left behind nor missing (escapeTags, the converter's own). A run is searched when it is prose: in one of those blocks, and not a note's mark
   ([^1], footnoteRef) nor source the editor keeps as written (a redaction ||x||, a note link: rawInline). Never
   searched: the markup itself (delimiters, a link's address, list marks, a heading's "#", a note's "[^1]: " label),
   pictures, scene breaks, and the fences and own syntax of a ":::" block the editor keeps as its source (a rawBlock:
   a verse, a letter, a margin note, a log...; the words inside one ARE searched, see INSIDE A BLOCK below; fix
   2026-12-03, V: a "tide" in a verse block was left behind by a replace over the book). A raw block that is no
   ":::" block (text the converter keeps as written for another reason) is not searched.

   A MATCH lies inside ONE run. So a word half in italic ("Ele*na*") is not found as "Elena": the Rename engine
   (generators/rename.ts) does not find it either, as it searches the text, where the "*" stands between the halves.
   Nor is "10<sup>3</sup>" found as "103" (BEUK:supsubs, the same rule): "3" is found, in its raised run.
   A match inside one run takes that run's marks with it: the replacement keeps them.

   WHOLE WORD: no letter, combining mark, digit, underscore, zero-width joiner or non-joiner (of any script) stands just
   before or just after the match, read in the block's own words (the markup left out: "*Elena*'s" has "Elena"
   followed by "'"). This is the Rename engine's rule, plus the two joiners, which sit inside Devanagari, Arabic and
   Persian words. Said plainly: in a script that writes spaces between words (Latin, Greek, Cyrillic, Devanagari,
   Arabic...) a whole word is what the spaces and punctuation bound; an Arabic word with a letter attached in front
   ("و", "ال") is a longer word, not a match. In a script without spaces (Japanese, Chinese) whole word finds only a
   term that punctuation or a space bounds.
   MATCH CASE off: JavaScript's case-insensitive Unicode match (simple case folding: "é" finds "É"; "ß" does not find
   "SS"). Accents always count ("cafe" never finds "café"), and no Unicode normalisation is made: a letter typed as one
   character does not find the same letter stored as two.

   A CHANGE IS CHECKED. applyEdits writes the new text and reads it back with the book's converter: every run must come
   back with the same marks and in the same block, holding exactly its old text with the replacements made, every
   character of markup between the runs must be as it was, and every other node of the document too. One leeway: a
   space a change leaves at the very start or end of a block (deleting a paragraph's last word leaves the space before
   it) is kept by the converter beside the block (its pre or post) rather than in it; the text is the same, the reader
   sees the same, and that is accepted. Anything else (a replacement holding "*" that would open an
   italic, a run emptied so that its bold goes with it, two lines read as a list) is refused: null, nothing written. */

/** One text node of a textblock. */
export type Run = {
  /** [start, end): its characters in the text */
  start: number;
  end: number;
  /** the ProseMirror position before its first character */
  pos: number;
  /** its textblock (an index into Reading.blocks), and its place in that block's words */
  block: number;
  at: number;
  /** searched (see the header) */
  prose: boolean;
  /** its marks (with their attributes), and its block's type: what a change must keep */
  marks: string;
  type: string;
  /** a log's line: its characters as typed (no markup is read in it), never tidied: the em-dash preset leaves it */
  verbatim?: boolean;
  /** BEUK:supsubs: the indices of its characters written with the escape's backslash before them (a tag typed as
   *  words); [start, end) holds those backslashes too. Absent: none (end - start is then its length). */
  esc?: readonly number[];
};
/** A chapter's text as Find reads it: the runs in text order, each textblock's words (its runs' text joined) and what
 *  it is (`kinds`: its type and attributes, pre and post left out; `members`: its runs), and the document's other
 *  nodes (`shape`). */
export type Reading = { text: string; runs: Run[]; blocks: string[]; kinds: string[]; members: number[][]; shape: string };

const PROSE_BLOCKS = new Set(['paragraph', 'heading', 'footnoteDef', 'quoteLine', 'listItem']);
const NOT_PROSE_MARKS = new Set(['footnoteRef', 'rawInline']);
const DELIM = new Set<string>(DELIMITED_MARKS);
// openOf / closeOf / inlinePlan / escapeTags: the converter's own, so what is counted here is what is written

/** A run's own characters (the writer's: an escape's backslash left out). */
export const runText = (r: Reading, run: Run): string => r.blocks[run.block]!.slice(run.at, run.at + run.end - run.start - (run.esc?.length ?? 0));
/** Where a run's character `i` (0..its length) starts in the text: an escaped tag's "<" starts at its backslash. */
export function textAt(run: Run, i: number): number {
  let o = run.start + i;
  for (const e of run.esc ?? []) if (e < i) o++; else break;
  return o;
}
/** The run's character at text offset `o` (inside [start, end]): the escape's backslash is its tag's "<". */
export function charIndex(run: Run, o: number): number {
  const d = o - run.start;
  let k = 0;
  for (const e of run.esc ?? []) if (e + k < d) k++; else break;
  return d - k;
}
const preOf = (b: Node, i: number): string => {
  const pre = b.attrs.pre;
  return pre === null || pre === undefined ? (i === 0 ? '' : '\n\n') : String(pre);
};
const marksSig = (ms: readonly Mark[]): string =>
  ms
    .map((m) => m.type.name + (Object.keys(m.attrs).length ? JSON.stringify(m.attrs) : ''))
    .sort()
    .join('+');

/** A node's attributes without `pre` and `post` (the whitespace around a block: a change at a block's edge moves a
 *  space between its text and these, which the reader sees as the same). */
const attrsOf = (n: Node): string => JSON.stringify(Object.entries(n.attrs).filter(([k]) => k !== 'pre' && k !== 'post'));
/** The structure of a document apart from its words: every node's type and attributes (a picture, a scene break's
 *  source, a container's lines, a list item's mark, a heading's level...), in document order. */
function shapeOf(doc: Node): string {
  const out: string[] = [];
  doc.descendants((n) => {
    if (n.isText) return false;
    // (a raw block's source is the runs read inside it and the frames between them: applyEdits compares both)
    out.push(n.type.name + attrsOf(n));
    return true;
  });
  return out.join('|');
}

/** Read `doc` (a document of the book's schema whose text is `text`) into runs: positions.ts's walk (the offsets of
 *  toText, delimiters and prefixes counted as they are written), keeping each text node's place. Null when the walk
 *  and the text disagree anywhere (never expected: the caller then refuses, rather than guess). */
export function readDoc(doc: Node, text: string): Reading | null {
  const runs: Run[] = [];
  const blocks: string[] = [];
  const kinds: string[] = [];
  const members: number[][] = [];
  let at = 0;
  let bad = false;

  /** The words inside a ":::" block the editor keeps as its source (a rawBlock): its parts (see INSIDE A BLOCK), each
   *  read as runs of its own, `s0` its first character in the text, `p0` its first position in the document. */
  const inBlock = (src: string, s0: number, p0: number): void => {
    for (const part of containerParts(src)) {
      if (part.plain) {
        const b = blocks.length;
        blocks.push(part.text);
        kinds.push('in:' + part.kind + ':plain');
        members.push([runs.length]);
        runs.push({ start: s0 + part.start, end: s0 + part.start + part.text.length, pos: p0 + part.start, block: b, at: 0, prose: true, marks: '', type: 'in:' + part.kind, verbatim: true });
        continue;
      }
      const sub = readText(part.text);
      if (!sub) continue; // (never seen: the part is left unsearched rather than guessed)
      const base = blocks.length;
      sub.blocks.forEach((w, i) => {
        blocks.push(w);
        kinds.push('in:' + part.kind + ':' + sub.kinds[i]);
        members.push([]);
      });
      for (const r of sub.runs) {
        members[base + r.block]!.push(runs.length);
        const o = part.start + r.start;
        runs.push({ ...r, start: s0 + o, end: s0 + o + (r.end - r.start), pos: p0 + o, block: base + r.block, type: 'in:' + part.kind + ':' + r.type });
      }
    }
  };
  const inline = (node: Node, pos: number): void => {
    if (node.type.spec.code) {
      // a rawBlock: its source as written; only a ":::" block's words inside it are read (INSIDE A BLOCK)
      const src = node.textContent;
      if (text.slice(at, at + src.length) !== src) bad = true;
      else inBlock(src, at, pos);
      at += node.content.size;
      return;
    }
    const b = blocks.length;
    blocks.push('');
    kinds.push(node.type.name + attrsOf(node));
    members.push([]);
    const kids: Node[] = [];
    node.forEach((k) => {
      kids.push(k);
    });
    const plan = inlinePlan(kids); // what the converter writes for each child (I1: a backslash run before a form after it)
    const stack: Mark[] = [];
    let p = pos;
    for (let j = 0; j < kids.length; j++) {
      const kid = kids[j]!;
      const ms = kid.marks.filter((m) => DELIM.has(m.type.name));
      let k = 0;
      while (k < stack.length && stack[k]!.isInSet(ms)) k++;
      for (let x = stack.length - 1; x >= k; x--) at += closeOf(stack[x]!).length;
      stack.length = k;
      for (const m of openingOrder(kids, j, ms.filter((x) => !x.isInSet(stack)))) {
        at += openOf(m).length;
        stack.push(m);
      }
      if (!kid.isText) {
        bad = true; // the schema's textblocks hold text only
        return;
      }
      const t = kid.text!;
      const w = plan.out[j]!; // as written: a typed tag with the escape's backslash (BEUK:supsubs)
      if (text.slice(at, at + w.length) !== w) bad = true;
      members[b]!.push(runs.length);
      runs.push({
        start: at, end: at + w.length, pos: p, block: b, at: blocks[b]!.length,
        prose: PROSE_BLOCKS.has(node.type.name) && !kid.marks.some((m) => NOT_PROSE_MARKS.has(m.type.name)),
        marks: marksSig(kid.marks), type: node.type.name,
        ...(w.length !== t.length && { esc: plan.esc[j]! }),
      });
      blocks[b] += t;
      at += w.length;
      p += t.length;
    }
    for (let x = stack.length - 1; x >= 0; x--) at += closeOf(stack[x]!).length;
  };
  const lines = (node: Node, pos: number): void => {
    let q = pos;
    node.forEach((line, _o, i) => {
      if (i > 0) at += 1;
      at += textblockPrefix(line).length;
      inline(line, q + 1);
      q += line.nodeSize;
    });
  };
  const blocksOf = (parent: Node, pos: number): void => {
    let p = pos;
    const n = parent.childCount;
    for (let i = 0; i < n; i++) {
      const b = parent.child(i);
      at += preOf(b, i).length;
      if (b.type.name === 'container') {
        at += String(b.attrs.open).length + String(b.attrs.openEol).length;
        blocksOf(b, p + 1);
        if (b.attrs.close !== null) at += String(b.attrs.close).length;
      } else if (LINE_BLOCKS.has(b.type.name)) lines(b, p + 1);
      else if (b.isTextblock) {
        at += textblockPrefix(b).length;
        inline(b, p + 1);
      } else at += atomLength(b);
      if (i === n - 1) at += String(b.attrs.post ?? '').length;
      p += b.nodeSize;
    }
  };
  blocksOf(doc, 0);
  if (bad || at !== text.length) return null;
  return { text, runs, blocks, kinds, members, shape: shapeOf(doc) };
}

function atomLength(node: Node): number {
  const a = node.attrs;
  if (node.type.name === 'image')
    return ('![' + String(a.alt) + '](img:' + String(a.id) + (a.full ? '|full' : '') + (a.caption !== null ? String(a.capGap) + String(a.q1) + String(a.caption) + String(a.q2) : '') + ')').length;
  if (node.type.name === 'sceneBreak') return String(a.raw).length;
  return node.textContent.length;
}

/** A chapter's text read through the book's converter. */
export function readText(text: string): Reading | null {
  return readDoc(toDoc(text) as unknown as Node, text);
}

/* ---- INSIDE A BLOCK ----

   The editor reads "::: center" and "::: right" as ordinary blocks (their words are runs like any paragraph's). Every
   other ":::" block it keeps as its source, verbatim (a rawBlock): the fence lines, the kind and its argument, and the
   lines between. Find reads the WORDS of those lines too, by the rules 1.0 sets each kind with (client/index.html
   CONTAINER_KINDS and their helpers, read 2026-12-03), and never:
   - a fence line ("::: kind argument", ":::"): so never the kind, nor what the fence carries (a margin note's name,
     an insert's title, the "me" of a texts block, "dark", "header", "hanging");
   - anything a kind reads as its own syntax, listed per kind below;
   - inside a part, the markup the book reads anywhere (emphasis marks, a link's address, a note's mark, a
     redaction): a part is read by the same converter as a chapter's text, its runs then as any run.

   Per kind (1.0's own reading of its lines):
   - verse, letter, insert, hanging, columns hanging: line by line (each line is set on its own, cx.inline of the
     trimmed line); the indent before a line is kept, never searched.
   - texts: a line "Name: message" (TEXTS_LINE_RE): the message only. The name and its colon are the block's own
     syntax (who sent it; the fence's "me" names one of them): protected, so a replace never makes a sent message a
     received one. Any other line (a time, "Read 9:41") whole.
   - transcript: a line "SPEAKER: words" (TRANSCRIPT_LINE_RE, with 1.0's even-redaction-bars rule): the words only, the
     speaker and the colon protected (the turn's head, set in small capitals); a line wholly in [brackets] (a stage
     direction, TRANSCRIPT_DIR_RE): the words inside, the brackets protected; any other line whole.
   - table: a row ("|" first, tableRowCells): each cell's words, every cell's bar protected (a redaction's bars are no
     cell edges, as in 1.0); a caption or a line after the rows whole.
   - log: every line exactly as typed (1.0 reads no markup in a log: "*" is a character), the redactions ("||…||")
     protected; read as plain characters (verbatim: the em-dash preset leaves a log alone, as Auto-Format does).
   - center, right (when kept as source), margin, sideways, upside-down, columns, and a kind 1.0 does not know: the
     lines between the fences as ordinary text, paragraphs and all (1.0 sets them through cx.blocks or joins a
     stanza's lines as a margin note does).
   A change inside a block is checked as every change is (applyEdits): the block read again must hold the same parts,
   with the same protected text around them; a replacement that would make a line a fence, a speaker, a cell or a
   stage direction, or empty a part, is refused. */

/** A ":::" block's parts that Find reads: [start, start + text.length) of `src`. `plain`: read as characters. */
export type Part = { start: number; text: string; kind: string; plain: boolean };

/* 1.0's own expressions (client/index.html; test/findreplace.test.ts checks each against the page) */
const CONTAINER_OPEN_RE = /^[ \t]*:::[ \t]+([A-Za-z][A-Za-z0-9-]*)(?:[ \t]+(.*?))?[ \t]*$/;
const CONTAINER_CLOSE_RE = /^[ \t]*:::[ \t]*$/;
const TEXTS_LINE_RE = /^([\p{L}\p{M}][\p{L}\p{M} .'’・-]{0,39}?)[ \t]*(?::[ \t]+|[：﹕][ \t]*)(\S.*)$/u;
const TRANSCRIPT_LINE_RE = /^([\p{L}\p{N}|][\p{L}\p{M}\p{N}| .'’()&-]{0,39}?)[ \t]*(:[ \t]+|[：﹕][ \t]*)(\S.*)$/u;
const TRANSCRIPT_DIR_RE = /^\[[^\[\]\n]+\]$/;
const REDACT_RE = /\|\|(?=[^|\s])([^|\n]*?[^|\s])\|\|/g;
export const FIND_RES = { CONTAINER_OPEN_RE, CONTAINER_CLOSE_RE, TEXTS_LINE_RE, TRANSCRIPT_LINE_RE, TRANSCRIPT_DIR_RE, REDACT_RE };

const BY_LINE = new Set(['verse', 'letter', 'insert', 'hanging']);

export function containerParts(src: string): Part[] {
  const lines: { start: number; text: string }[] = [];
  for (let i = 0; ; ) {
    const nl = src.indexOf('\n', i);
    const end = nl < 0 ? src.length : nl;
    const e = end > i && src.charCodeAt(end - 1) === 13 ? end - 1 : end;
    lines.push({ start: i, text: src.slice(i, e) });
    if (nl < 0) break;
    i = nl + 1;
  }
  const om = CONTAINER_OPEN_RE.exec(lines[0]!.text);
  if (!om) return []; // a raw block that is no ":::" block (kept as source for another reason): never read
  const kind = om[1]!.toLowerCase();
  const arg = (om[2] ?? '').trim();
  let body = lines.slice(1);
  if (body.length && CONTAINER_CLOSE_RE.test(body[body.length - 1]!.text)) body = body.slice(0, -1);
  if (!body.length) return [];
  const out: Part[] = [];
  const md = (start: number, text: string) => {
    if (text.trim()) out.push({ start, text, kind, plain: false });
  };
  /** A line's trimmed words and where they start. */
  const trimmed = (l: { start: number; text: string }) => {
    const lead = l.text.length - l.text.trimStart().length;
    return { at: l.start + lead, t: l.text.trim() };
  };
  if (BY_LINE.has(kind) || (kind === 'columns' && /^hanging$/i.test(arg))) {
    for (const l of body) md(l.start, l.text);
  } else if (kind === 'texts') {
    for (const l of body) {
      const { at, t } = trimmed(l);
      const m = TEXTS_LINE_RE.exec(t);
      if (m) md(at + t.length - m[2]!.length, m[2]!); // (the colon's group is not captured here: the message is the 2nd)
      else md(l.start, l.text);
    }
  } else if (kind === 'transcript') {
    for (const l of body) {
      const { at, t } = trimmed(l);
      if (TRANSCRIPT_DIR_RE.test(t)) {
        md(at + 1, t.slice(1, -1));
        continue;
      }
      const m = TRANSCRIPT_LINE_RE.exec(t);
      if (m && (m[1]!.match(/\|/g) || []).length % 4 === 0) md(at + t.length - m[3]!.length, m[3]!);
      else md(l.start, l.text);
    }
  } else if (kind === 'table') {
    for (const l of body) {
      const { at, t } = trimmed(l);
      // redactions first, as tableRowCells reads them: their bars are never cell edges
      const masked = t.replace(new RegExp(REDACT_RE.source, 'g'), (m0) => '\u0000'.repeat(m0.length));
      if (masked[0] !== '|') {
        md(l.start, l.text);
        continue;
      }
      // cells: between bars that are not escaped ("\|" is a bar in the words); the bars themselves protected
      let from = 1;
      for (let i = 1; i <= masked.length; i++) {
        if (i === masked.length || (masked[i] === '|' && masked[i - 1] !== '\\')) {
          const cell = t.slice(from, i);
          const lead = cell.length - cell.trimStart().length;
          md(at + from + lead, cell.trim());
          from = i + 1;
        }
      }
    }
  } else if (kind === 'log') {
    for (const l of body) {
      let last = 0;
      const re = new RegExp(REDACT_RE.source, 'g');
      for (let m = re.exec(l.text); m; m = re.exec(l.text)) {
        if (m.index > last) out.push({ start: l.start + last, text: l.text.slice(last, m.index), kind, plain: true });
        last = m.index + m[0].length;
      }
      if (l.text.length > last) out.push({ start: l.start + last, text: l.text.slice(last), kind, plain: true });
    }
  } else {
    // ordinary text: the lines between the fences, as one text
    const a = body[0]!.start;
    const last = body[body.length - 1]!;
    md(a, src.slice(a, last.start + last.text.length));
  }
  return out;
}

/* ---- finding ---- */

export type FindOpts = { query: string; matchCase: boolean; wholeWord: boolean };
export type Match = {
  /** [start, end): in the text */
  start: number;
  end: number;
  /** [from, to): ProseMirror positions in the document read */
  from: number;
  to: number;
  found: string;
  /** its run */
  run: Run;
};

const WORD = /[\p{L}\p{M}\p{N}_\u200C\u200D]/u;
const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The character (code point) just before `i` in `s`, or ''. */
export function charBefore(s: string, i: number): string {
  if (i <= 0) return '';
  const c = s.charCodeAt(i - 1);
  return c >= 0xdc00 && c <= 0xdfff && i >= 2 ? s.slice(i - 2, i) : s.charAt(i - 1);
}
/** The character (code point) at `i` in `s`, or ''. */
export function charAt(s: string, i: number): string {
  if (i >= s.length) return '';
  const cp = s.codePointAt(i)!;
  return String.fromCodePoint(cp);
}
export const isWordChar = (ch: string): boolean => ch !== '' && WORD.test(ch);

/** Every match of `o.query` in the prose of `r`, in text order. An empty query finds nothing. */
export function findIn(r: Reading, o: FindOpts): Match[] {
  if (!o.query) return [];
  const re = new RegExp(esc(o.query), o.matchCase ? 'gu' : 'giu');
  const out: Match[] = [];
  for (const run of r.runs) {
    if (!run.prose) continue;
    const s = runText(r, run);
    const words = r.blocks[run.block]!;
    for (const m of s.matchAll(re)) {
      if (!m[0]) continue;
      const i = m.index!;
      if (o.wholeWord) {
        const b = run.at + i;
        if (isWordChar(charBefore(words, b)) || isWordChar(charAt(words, b + m[0].length))) continue;
      }
      out.push({ start: textAt(run, i), end: textAt(run, i + m[0].length), from: run.pos + i, to: run.pos + i + m[0].length, found: m[0], run });
    }
  }
  return out;
}

/** The words around [start, end) of the text, read in its block (the markup left out), up to `n` characters each side,
 *  with "…" where the block goes on beyond them. */
export function contextOf(r: Reading, run: Run, start: number, end: number, n = 40): { before: string; after: string } {
  const words = r.blocks[run.block]!;
  const a = run.at + charIndex(run, start);
  const b = run.at + charIndex(run, end);
  // an ellipsis where the words go on beyond what is shown
  return { before: (a > n ? '…' : '') + words.slice(Math.max(0, a - n), a), after: words.slice(b, b + n) + (b + n < words.length ? '…' : '') };
}

/* ---- changing ---- */

/** One change: [start, end) of the text becomes `to`. It must lie inside one prose run. */
export type Edit = { start: number; end: number; to: string };

/** The text with `edits` made (they may not overlap), checked as the header says: null when the result would change
 *  anything but those characters (the edits are then refused, all of them). */
export function applyEdits(r: Reading, edits: readonly Edit[]): string | null {
  if (!edits.length) return r.text;
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  // each edit inside one prose run; no two overlapping
  const owner: number[] = [];
  let runAt = 0;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i]!;
    if (e.end < e.start || (i && e.start < sorted[i - 1]!.end)) return null;
    while (runAt < r.runs.length && r.runs[runAt]!.end < e.end) runAt++;
    const run = r.runs[runAt];
    if (!run || !run.prose || e.start < run.start || e.end > run.end) return null;
    owner.push(runAt);
  }
  // what each run must hold afterwards: its own characters (the writer's), the edits made in them
  const want = r.runs.map((run) => runText(r, run));
  const edited: number[] = [];
  for (let i = 0; i < sorted.length; ) {
    const ri = owner[i]!, run = r.runs[ri]!, t = want[ri]!;
    let s = '', a = 0;
    for (; i < sorted.length && owner[i] === ri; i++) {
      const e = sorted[i]!;
      s += t.slice(a, charIndex(run, e.start)) + e.to;
      a = charIndex(run, e.end);
    }
    want[ri] = s + t.slice(a);
    edited.push(ri);
  }
  // the text: each edited run written again as the converter writes words (BEUK:supsubs: a tag in them escaped,
  // one the change completes too; a log's line as typed), everything else as it was
  let out = '';
  let at = 0;
  for (const ri of edited) {
    const run = r.runs[ri]!;
    out += r.text.slice(at, run.start) + (run.verbatim ? want[ri]! : escapeTags(want[ri]!, r.text.slice(run.end, run.end + 16))); // I1: what follows, for a trailing backslash
    at = run.end;
  }
  out += r.text.slice(at);
  const back = readText(out);
  if (!back) return null;
  const got = back.runs.map((run) => runText(back, run));
  // every block as it should read: its kind, and its runs' marks and words (a block's edge spaces aside: the converter
  // keeps a space a change leaves at a block's start or end beside the block, in its pre or post, read the same)
  if (blocksOf(r, want) !== blocksOf(back, got)) return null;
  // every character of markup as it was (spaces aside, as above); the document's other nodes the same
  if (frames(r.text, r.runs) !== frames(out, back.runs)) return null;
  // (r may have been read from the open editor's document: the text read again is the converter's own reading of it)
  return back.shape === r.shape || back.shape === readText(r.text)?.shape ? out : null;
}

function blocksOf(r: Reading, texts: readonly string[]): string {
  return r.kinds
    .map((kind, b) => {
      const ids = r.members[b]!;
      const parts = ids.map((i, j) => {
        let t = texts[i]!;
        if (j === 0) t = t.replace(/^\s+/u, '');
        if (j === ids.length - 1) t = t.replace(/\s+$/u, '');
        return t ? r.runs[i]!.marks + (r.runs[i]!.prose ? '' : '!') + '\u0001' + t : '';
      });
      return kind + '{' + parts.filter(Boolean).join('\u0002') + '}';
    })
    .join('\u0003');
}
/** The text outside every run (the markup and the space between blocks), its whitespace left out. */
function frames(text: string, runs: readonly Run[]): string {
  let out = '';
  let at = 0;
  for (const run of runs) {
    out += text.slice(at, run.start);
    at = run.end;
  }
  return (out + text.slice(at)).replace(/\s+/gu, '');
}
