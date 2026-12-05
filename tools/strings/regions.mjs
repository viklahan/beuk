/* Beuk interface strings — find every string literal region in client/index.html.

   Shapes (each found by the line its literal opens on):
     main    const UI_STRINGS = { "en": {…} };                 English's core pack
     pack    UI_STRINGS["es"] = {…};                            a core pack (and hi, mr)
     const   const X_STRINGS = { "en": {…}, … };                a feature block (SPINEBACK: flat, English)
     assign  Object.assign(UI_STRINGS.en, {…});                 the older per-pack feature strings
     plural  Object.assign(UI_PLURAL_FORMS[.pl], {…});          CLDR plural extras
     table   [ ["en", "…", …], … ].forEach(([lang, a, b…]) => Object.assign(UI_STRINGS[lang], {…}));
                                                                 positional tables (footnotes, bleed)
   Only the literal is generated, except for a const block wrapped in its
   own frame (a header comment opening with "==== BEUK:x", the merge line
   after it, and the closing "==== /BEUK:x ====" comment): then the whole
   block is generated, so a new feature's block can be written whole. */
import { lexBalanced, parseTokens } from './lex.mjs';

const HEADS = [
  ['main', /^([ \t]*)const UI_STRINGS = \{/],
  ['pack', /^([ \t]*)UI_STRINGS\["([\w-]+)"\] = \{/],
  ['const', /^([ \t]*)const ([A-Z0-9_]+_STRINGS) = \{/],
  ['assign', /^([ \t]*)Object\.assign\(UI_STRINGS(?:\.(\w+)|\["([\w-]+)"\]), \{/],
  ['plural', /^([ \t]*)Object\.assign\(UI_PLURAL_FORMS(?:\.(\w+))?, \{/],
  ['table', /^([ \t]*)\[$/],
];

const TABLE_TAIL = /^\]\.forEach\(\(\[lang((?:, \w+)+)\]\) => Object\.assign\(UI_STRINGS\[lang\], \{/;
const OPEN_MARK = /^[ \t]*\/\* ==== BEUK:/;
const CLOSE_MARK = /^[ \t]*\/\* ==== \/BEUK:[^\n]* ==== \*\/$/;

/** Offsets of every line start. */
function lineStarts(src) {
  const out = [0];
  for (let i = 0; i < src.length; i++) if (src.charCodeAt(i) === 10) out.push(i + 1);
  return out;
}

/* The frame of a const block: the comments directly above its const line,
   up to the one that opens with "==== BEUK:", and below it the merge line
   and the closing "==== /BEUK:… ====" comment line. Both or neither. */
function findFrame(src, lineStart, litEnd) {
  let top = lineStart;
  let found = false;
  for (;;) {
    const above = src.slice(0, top);
    const m = /\*\/[ \t]*\n$/.exec(above);
    if (!m) break;
    const close = m.index;
    const open = above.lastIndexOf('/*', close);
    if (open < 0) break;
    const ls = above.lastIndexOf('\n', open - 1) + 1;
    if (!/^[ \t]*$/.test(above.slice(ls, open))) break;
    if (CLOSE_MARK.test(above.slice(ls, close + 2))) break;
    top = ls;
    if (OPEN_MARK.test(above.slice(ls, close + 2))) { found = true; break; }
  }
  if (!found) return null;
  if (src.slice(litEnd, litEnd + 2) !== ';\n') return null;
  const l1 = litEnd + 2;
  const l1e = src.indexOf('\n', l1);
  const l2 = l1e + 1;
  const l2e = src.indexOf('\n', l2);
  if (!/^[ \t]*Object\.(keys|assign)\(/.test(src.slice(l1, l1e))) return null;
  if (!CLOSE_MARK.test(src.slice(l2, l2e))) return null;
  return { start: top, end: l2e };
}

/** Every string region, in document order. */
export function scanRegions(src) {
  const starts = lineStarts(src);
  const regions = [];
  let lastEnd = 0;
  for (let ln = 0; ln < starts.length; ln++) {
    const ls = starts[ln];
    if (ls < lastEnd) continue;
    const le = ln + 1 < starts.length ? starts[ln + 1] - 1 : src.length;
    const line = src.slice(ls, le);
    for (const [kind, re] of HEADS) {
      const m = re.exec(line);
      if (!m) continue;
      const litStart = ls + m[0].length - 1;
      let lex;
      try { lex = lexBalanced(src, litStart); } catch (e) {
        if (kind === 'table') break;
        throw new Error(`line ${ln + 1}: ${e.message}`);
      }
      const litEnd = lex.end;
      const r = { kind, line: ln + 1, lineStart: ls, litStart, litEnd, spanStart: litStart, spanEnd: litEnd, frame: null };
      if (kind === 'table') {
        const tm = TABLE_TAIL.exec(src.slice(litEnd - 1, litEnd + 400));
        if (!tm) break;
        r.columns = tm[1].split(', ').filter(Boolean);
        const objStart = litEnd - 1 + tm[0].length - 1;
        const objEnd = src.indexOf('}));', objStart);
        r.defines = [...src.slice(objStart, objEnd).matchAll(/"([^"\n]+)":/g)].map((x) => x[1]);
      }
      if (lex.impure) throw new Error(`line ${ln + 1}: a ${kind} string literal holds code (${lex.impure}); tools/strings cannot manage it`);
      r.tree = parseTokens(lex.tokens);
      if (kind === 'pack') r.lang = m[2];
      if (kind === 'const') r.name = m[2];
      if (kind === 'assign') r.lang = m[2] || m[3];
      if (kind === 'plural') r.lang = m[2] || null;
      if (kind === 'const') {
        const f = findFrame(src, ls, litEnd);
        if (f) { r.spanStart = f.start; r.spanEnd = f.end; r.frame = true; }
      }
      regions.push(r);
      lastEnd = litEnd;
      break;
    }
  }
  return regions;
}

/** The anonymous regions (no name of their own) are matched by their order. */
export const ANON = new Set(['assign', 'plural', 'table']);
