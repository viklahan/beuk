import { type Mark, type Node } from 'prosemirror-model';
import { closeOf, inlinePlan, openOf, openingOrder } from './convert.js';
import { DELIMITED_MARKS, LINE_BLOCKS, textblockPrefix } from './schema.js';

/* BEUK:editor-positions — text offsets <-> ProseMirror positions (step 5
   design, decision 6; pulled forward to wave 1b for split at the caret).

   An OFFSET counts characters of toText(doc) — 1.0's section `content` —
   including every block's `pre` / `post` whitespace, a note definition's
   "[^n]: " prefix, a container's opener and close lines, the delimiters
   em / strong / link write ("*", "**", "[", "](href)") and s / sup / sub
   write ("<s>", "</s>", ...; BEUK:supsubs), the backslash written before a
   tag in the writer's text (it counts with its "<", as a mark's opening
   delimiters count with its first character), and rawBlock / rawInline
   source. A POSITION is a ProseMirror position in the document.

   posToTextOffset is total: every position 0..doc.content.size has one
   offset, and offsets never decrease as positions grow.
   - Inside a textblock, the position before inline character k maps to the
     text written before that character's own opening delimiters: the
     closing delimiters of marks that end at k are counted, the opening
     ones of marks that start at k are not. The position at the end of the
     block's content maps to the offset after every closing delimiter.
   - A position between blocks (or around an atom: picture, scene break)
     maps to the offset where the next block's `pre` starts; between two
     lines of a quote or a list, to the end of the first line's text (where
     its "\n" starts); after the last
     child of the document, to the end of the text (its `post` included);
     after the last child of a container, to the start of its close line.

   textOffsetToPos(doc, o) is the cursor position for offset o: among the
   positions a text cursor can stand at (inside a textblock), the one with
   the greatest offset <= o (ties: the first such position). An offset no
   position represents exactly (inside a delimiter, a `pre`, a note prefix,
   an atom's source, a container's lines) therefore maps to the nearest
   representable offset BELOW it ("floor"); one below every cursor position
   maps to the first. A document with no textblock uses every position.
   So posToTextOffset(doc, textOffsetToPos(doc, o)) === o exactly when o is
   representable, else the floor of o. */

const DELIM = new Set<string>(DELIMITED_MARKS);
// openOf / closeOf / inlinePlan: convert.ts's own, so the delimiters and backslashes counted here are the ones written

/** One position's offset; `text`: a text cursor can stand here (inside a textblock). */
type Table = { off: Int32Array; text: Uint8Array };

function preOf(b: Node, i: number): string {
  const pre = b.attrs.pre;
  return pre === null || pre === undefined ? (i === 0 ? '' : '\n\n') : String(pre);
}

/** The prefix a block writes before its inline content (convert.ts blockText; schema.ts textblockPrefix). */
function prefixOf(node: Node): string {
  if (node.type.name === 'container') return String(node.attrs.open) + String(node.attrs.openEol);
  return textblockPrefix(node);
}

/** Characters an atom block writes (convert.ts blockText for image and sceneBreak). */
function atomLength(node: Node): number {
  const a = node.attrs;
  if (node.type.name === 'image')
    return ('![' + String(a.alt) + '](img:' + String(a.id) + (a.full ? '|full' : '') +
      (a.caption !== null ? String(a.capGap) + String(a.q1) + String(a.caption) + String(a.q2) : '') + ')').length;
  if (node.type.name === 'sceneBreak') return String(a.raw).length;
  return node.textContent.length;
}

/** Fill offsets for a textblock's content; `pos` is its content start, `at` the offset there. Returns the offset after it. */
function walkInline(node: Node, pos: number, at: number, t: Table): number {
  if (node.type.spec.code) {
    // rawBlock: verbatim text, no marks written
    for (let k = 0; k <= node.content.size; k++) { t.off[pos + k] = at + k; t.text[pos + k] = 1; }
    return at + node.content.size;
  }
  // inlineText's walk: closes, then opens, then the text, for each child
  const kids: Node[] = [];
  node.forEach((k) => { kids.push(k); });
  const plan = inlinePlan(kids); // the backslashes written in each child (I1: a run before a form that follows it too)
  const stack: Mark[] = [];
  let p = pos;
  for (let j = 0; j < kids.length; j++) {
    const kid = kids[j]!;
    const ms = kid.marks.filter((m) => DELIM.has(m.type.name));
    let k = 0;
    while (k < stack.length && stack[k]!.isInSet(ms)) k++;
    for (let x = stack.length - 1; x >= k; x--) at += closeOf(stack[x]!).length;
    stack.length = k;
    t.off[p] = at; t.text[p] = 1; // the boundary before this child: closes counted, opens not
    // opened in exactly inlineText's order (convert.ts openingOrder): a different order closes and reopens differently
    for (const m of openingOrder(kids, j, ms.filter((x) => !x.isInSet(stack)))) { at += openOf(m).length; stack.push(m); }
    const len = kid.isText ? kid.text!.length : kid.nodeSize;
    // inside a text node, character c sits at at + c plus the backslashes written before it (BEUK:supsubs: an escaped
    // tag's backslash belongs to its "<", like a mark's delimiters to its first character); position p + c (c >= 1) is
    // between characters
    const esc = plan.esc[j]!;
    for (let c = 1, e = 0; c < len; c++) {
      while (e < esc.length && esc[e]! < c) e++;
      t.off[p + c] = at + c + e; t.text[p + c] = 1;
    }
    at += kid.isText ? len + esc.length : 0;
    p += len;
  }
  for (let x = stack.length - 1; x >= 0; x--) at += closeOf(stack[x]!).length;
  t.off[p] = at; t.text[p] = 1; // end of content
  return at;
}

/** Fill offsets for a quote's or a list's lines; `pos` is its content start, `at` the offset there. The position between
 *  two lines maps to the end of the first line's text (where its "\n" starts). Returns the offset after the last line. */
function walkLines(node: Node, pos: number, at: number, t: Table): number {
  let q = pos;
  node.forEach((line, _o, i) => {
    t.off[q] = at; // before line i: the first line's prefix starts here; a later line's "\n" does
    if (i > 0) at += 1;
    at += prefixOf(line).length;
    at = walkInline(line, q + 1, at, t);
    q += line.nodeSize;
  });
  t.off[q] = at; // the block's content end
  return at;
}

/** Fill offsets for the children of `parent` (a doc or a container); `pos` is its content start, `at` the offset there.
 *  Returns the offset after the last child (its post included). */
function walkBlocks(parent: Node, pos: number, at: number, t: Table): number {
  let p = pos;
  const n = parent.childCount;
  for (let i = 0; i < n; i++) {
    const b = parent.child(i);
    t.off[p] = at; // before child i: where its pre starts
    at += preOf(b, i).length;
    if (b.type.name === 'container') {
      at += prefixOf(b).length;
      at = walkBlocks(b, p + 1, at, t);
      t.off[p + b.nodeSize - 1] = at; // the container's content end: its close line starts here
      if (b.attrs.close !== null) at += String(b.attrs.close).length;
    } else if (LINE_BLOCKS.has(b.type.name)) {
      at = walkLines(b, p + 1, at, t);
    } else if (b.isTextblock) {
      at += prefixOf(b).length;
      at = walkInline(b, p + 1, at, t);
    } else {
      at += atomLength(b);
    }
    if (i === n - 1) at += String(b.attrs.post ?? '').length;
    p += b.nodeSize;
  }
  t.off[p] = Math.max(t.off[p] ?? 0, at); // after the last child
  return at;
}

const tables = new WeakMap<Node, Table>();
function table(doc: Node): Table {
  let t = tables.get(doc);
  if (!t) {
    const size = doc.content.size;
    t = { off: new Int32Array(size + 1), text: new Uint8Array(size + 1) };
    walkBlocks(doc, 0, 0, t); // writes every position 0..size, in order
    tables.set(doc, t);
  }
  return t;
}

/** The text offset (in toText(doc)) of ProseMirror position `pos` (clamped to the document). */
export function posToTextOffset(doc: Node, pos: number): number {
  const t = table(doc);
  const p = Math.max(0, Math.min(doc.content.size, Math.floor(pos)));
  return t.off[p]!;
}

/** The cursor position for text offset `offset`: the textblock position with the greatest offset <= `offset` (the first
 *  such), else the first textblock position. See the header for the full rule. */
export function textOffsetToPos(doc: Node, offset: number): number {
  const t = table(doc);
  const size = doc.content.size;
  let anyText = false;
  for (let p = 0; p <= size; p++) if (t.text[p]) { anyText = true; break; }
  let best = -1, first = -1;
  for (let p = 0; p <= size; p++) {
    if (anyText && !t.text[p]) continue;
    if (first < 0) first = p;
    const o = t.off[p]!;
    if (o <= offset && (best < 0 || o > t.off[best]!)) best = p;
  }
  return best >= 0 ? best : Math.max(0, first);
}
