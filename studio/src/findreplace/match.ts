import type { Mark, Node } from 'prosemirror-model';
import { DELIMITED_MARKS, LINE_BLOCKS, textblockPrefix, toDoc } from '@book/editor/index.js';
import { openingOrder } from '@book/editor/convert.js';

/* BEUK:findreplace — what Find and Replace may read and change in a chapter's text, and how a change is checked.

   A chapter is held as 1.0's `content` (the TEXT, with its markup: "*" "**" around italic and bold, "[words](address)"
   around a link, "[^1]" for a note's mark, "::: kind" lines around a block, "# " before a heading, and the rest) and,
   read by the book's own converter (toDoc), as a document of runs of text that each carry their marks.

   WHAT IS SEARCHED: the writer's words, and nothing of the markup. A RUN is one text node of a textblock (a
   paragraph, a heading, a note's own text, a quote's line, a list item): its characters are exactly characters of the
   text, with no markup between them. A run is searched when it is prose: in one of those blocks, and not a note's mark
   ([^1], footnoteRef) nor source the editor keeps as written (a redaction ||x||, a note link: rawInline). Never
   searched: the markup itself (delimiters, a link's address, list marks, a heading's "#", a note's "[^1]: " label),
   pictures, scene breaks, and every block the editor keeps as source (rawBlock: a ":::" container other than centre
   and right, which holds a margin note, a letter, a log...).

   A MATCH lies inside ONE run. So a word half in italic ("Ele*na*") is not found as "Elena": the Rename engine
   (generators/rename.ts) does not find it either, as it searches the text, where the "*" stands between the halves.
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
};
/** A chapter's text as Find reads it: the runs in text order, each textblock's words (its runs' text joined) and what
 *  it is (`kinds`: its type and attributes, pre and post left out; `members`: its runs), and the document's other
 *  nodes (`shape`). */
export type Reading = { text: string; runs: Run[]; blocks: string[]; kinds: string[]; members: number[][]; shape: string };

const PROSE_BLOCKS = new Set(['paragraph', 'heading', 'footnoteDef', 'quoteLine', 'listItem']);
const NOT_PROSE_MARKS = new Set(['footnoteRef', 'rawInline']);
const DELIM = new Set<string>(DELIMITED_MARKS);
const openOf = (m: Mark): string => (m.type.name === 'link' ? '[' : m.type.name === 'em' ? '*' : '**');
const closeOf = (m: Mark): string => (m.type.name === 'link' ? '](' + String(m.attrs.href) + ')' : m.type.name === 'em' ? '*' : '**');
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
 *  source, a container's lines, a list item's mark, a heading's level...), a raw block's source, in document order. */
function shapeOf(doc: Node): string {
  const out: string[] = [];
  doc.descendants((n) => {
    if (n.isText) return false;
    out.push(n.type.name + attrsOf(n) + (n.type.spec.code ? '=' + n.textContent : ''));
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

  const inline = (node: Node, pos: number): void => {
    if (node.type.spec.code) {
      at += node.content.size; // a rawBlock: its source, never searched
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
      if (text.slice(at, at + t.length) !== t) bad = true;
      members[b]!.push(runs.length);
      runs.push({
        start: at, end: at + t.length, pos: p, block: b, at: blocks[b]!.length,
        prose: PROSE_BLOCKS.has(node.type.name) && !kid.marks.some((m) => NOT_PROSE_MARKS.has(m.type.name)),
        marks: marksSig(kid.marks), type: node.type.name,
      });
      blocks[b] += t;
      at += t.length;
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

const WORD = /[\p{L}\p{M}\p{N}_‌‍]/u;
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
    const s = r.text.slice(run.start, run.end);
    const words = r.blocks[run.block]!;
    for (const m of s.matchAll(re)) {
      if (!m[0]) continue;
      const i = m.index!;
      if (o.wholeWord) {
        const b = run.at + i;
        if (isWordChar(charBefore(words, b)) || isWordChar(charAt(words, b + m[0].length))) continue;
      }
      out.push({ start: run.start + i, end: run.start + i + m[0].length, from: run.pos + i, to: run.pos + i + m[0].length, found: m[0], run });
    }
  }
  return out;
}

/** The words around [start, end) of the text, read in its block (the markup left out), up to `n` characters each side,
 *  with "…" where the block goes on beyond them. */
export function contextOf(r: Reading, run: Run, start: number, end: number, n = 40): { before: string; after: string } {
  const words = r.blocks[run.block]!;
  const a = run.at + (start - run.start);
  const b = run.at + (end - run.start);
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
  let runAt = 0;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i]!;
    if (e.end < e.start || (i && e.start < sorted[i - 1]!.end)) return null;
    while (runAt < r.runs.length && r.runs[runAt]!.end < e.end) runAt++;
    const run = r.runs[runAt];
    if (!run || !run.prose || e.start < run.start || e.end > run.end) return null;
  }
  let out = '';
  let at = 0;
  for (const e of sorted) {
    out += r.text.slice(at, e.start) + e.to;
    at = e.end;
  }
  out += r.text.slice(at);
  // what each run must hold afterwards
  const want = r.runs.map((run) => {
    let s = '';
    let a = run.start;
    for (const e of sorted) {
      if (e.start < run.start || e.end > run.end) continue;
      s += r.text.slice(a, e.start) + e.to;
      a = e.end;
    }
    return s + r.text.slice(a, run.end);
  });
  const back = readText(out);
  if (!back) return null;
  const got = back.runs.map((run) => out.slice(run.start, run.end));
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
