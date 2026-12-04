/* Beuk interface strings — the layout of one object (or array) literal.

   A literal's text is fully described by its members' order, which members
   start a new line, and the few places where the spacing, a comment, a
   key's quoting or a value's escaping differ from the house style. The
   house style (the defaults below) covers almost every member, so the
   layout a source file carries is mostly its list of lines.

   Defaults, per object:
     gap before a key   — `indent` when the key starts a line, " " when it
                          follows another key on the same line; the very
                          first key sits on the brace's line (" ") when
                          `inline` is set
     between key, value — ": "
     after a value      — "," for every member but the last, "" for it
     key                — JSON.stringify(key)
     value              — JSON.stringify(value)
   Anything else is recorded per key in gap / colon / after / keyRaw / raw.
   A recorded `raw` (a value written with \u escapes, say) is used only
   while it still decodes to the value; once the value is edited, the
   value is written the default way. */
import { decodeLiteral, encodeLiteral } from './lex.mjs';

const has = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);

function mostCommon(list) {
  const n = new Map();
  for (const s of list) n.set(s, (n.get(s) || 0) + 1);
  let best = null, bn = 0;
  for (const [s, c] of n) if (c > bn) { best = s; bn = c; }
  return best;
}

/** Group member keys into lines: a member whose gap holds a newline starts a line. */
function linesOf(members, keyOf) {
  const lines = [];
  members.forEach((m, i) => {
    if (i === 0 || m.gap.includes('\n')) lines.push([keyOf(m, i)]);
    else lines[lines.length - 1].push(keyOf(m, i));
  });
  return lines;
}

/**
 * Capture an object node (from lex.parseTokens) as { layout, data }.
 * data: an ordered plain object key → string | nested data.
 * `nested(key, valueNode)` decides how a non-string member is captured
 * (it returns { layout, data }); a string member is captured as its value.
 */
export function captureObject(node, nested, opts = {}) {
  if (node.kind !== 'object') throw new Error(`captureObject: not an object (${node.kind})`);
  const keyOf = (m) => m.key;
  const seen = new Set();
  for (const m of node.members) {
    if (seen.has(m.key)) throw new Error(`duplicate key ${JSON.stringify(m.key)} in one literal`);
    seen.add(m.key);
  }
  return captureMembers(node.members, node.tail, keyOf, nested, opts);
}

function captureMembers(members, tail, keyOf, nested, opts) {
  const layout = {};
  const data = {};
  const lines = linesOf(members, keyOf);
  const inline = members.length > 0 && !members[0].gap.includes('\n');
  const nlGaps = members.filter((m, i) => m.gap.includes('\n') && !(i === 0 && inline)).map((m) => m.gap);
  const indent = nlGaps.length ? mostCommon(nlGaps) : null;
  if (inline) layout.inline = true;
  if (indent != null) layout.indent = indent;
  layout.lines = lines;
  const gap = {}, colon = {}, after = {}, keyRaw = {}, raw = {}, child = {};
  const lineFirst = new Set(lines.map((l) => l[0]));
  members.forEach((m, i) => {
    const k = keyOf(m, i);
    const wantGap = i === 0 ? (inline ? ' ' : indent) : lineFirst.has(k) ? indent : ' ';
    if (m.gap !== wantGap) gap[k] = m.gap;
    if (!opts.array) {
      if (m.colon !== ': ') colon[k] = m.colon;
      if (m.keyRaw !== encodeLiteral(m.key)) keyRaw[k] = m.keyRaw;
    }
    const wantAfter = i < members.length - 1 ? ',' : '';
    if (m.after !== wantAfter) after[k] = m.after;
    if (m.value.kind === 'string') {
      data[k] = m.value.value;
      if (m.value.raw !== encodeLiteral(m.value.value)) raw[k] = m.value.raw;
    } else {
      const c = nested(k, m.value);
      data[k] = c.data;
      child[k] = c.layout;
    }
  });
  if (Object.keys(gap).length) layout.gap = gap;
  if (Object.keys(colon).length) layout.colon = colon;
  if (Object.keys(after).length) layout.after = after;
  if (Object.keys(keyRaw).length) layout.keyRaw = keyRaw;
  if (Object.keys(raw).length) layout.raw = raw;
  if (Object.keys(child).length) layout.child = child;
  layout.tail = tail;
  return { layout, data };
}

/** Capture an array node whose items are identified by `keys` (one per item). */
export function captureArray(node, keys, nested) {
  if (node.kind !== 'array') throw new Error(`captureArray: not an array (${node.kind})`);
  if (keys.length !== node.items.length) throw new Error(`captureArray: ${node.items.length} items, ${keys.length} keys`);
  return captureMembers(node.items, node.tail, (m, i) => keys[i], nested, { array: true });
}

/* ---- render ----

   `entries` is the ordered list of the members to write: [{ key, text }]
   where text is the member's value already written out (a string literal
   or a nested literal). Keys the layout lists come in the layout's order
   (missing ones are skipped); keys it does not list follow, each on a new
   line (or on the same line, in a one-line literal). */
export function orderKeys(layout, present) {
  const set = new Set(present);
  const out = [];
  const lineFirst = new Set();
  const listed = new Set();
  for (const line of layout.lines || []) {
    let first = true;
    for (const k of line) {
      listed.add(k);
      if (!set.has(k)) continue;
      if (first) lineFirst.add(k);
      first = false;
      out.push(k);
    }
  }
  for (const k of present) {
    if (listed.has(k)) continue;
    out.push(k);
    if (layout.indent != null) lineFirst.add(k);
  }
  return { keys: out, lineFirst };
}

/**
 * Like orderKeys, but a key the layout does not list is placed by `order`
 * (every present key, in the order they should read): right after the
 * nearest key before it in `order` that the layout lists, each on its own
 * line; keys with no such neighbour go first. The spot is re-derived the
 * same way on every run, so nothing needs recording.
 */
export function orderKeysPlaced(layout, order) {
  const present = new Set(order);
  const listed = [];
  const listedSet = new Set();
  const lineFirst = new Set();
  for (const line of layout.lines || []) {
    let first = true;
    for (const k of line) {
      if (!present.has(k) || listedSet.has(k)) continue;
      if (first) lineFirst.add(k);
      first = false;
      listed.push(k);
      listedSet.add(k);
    }
  }
  const head = [];
  const after = new Map();
  let pred = null;
  for (const k of order) {
    if (listedSet.has(k)) { pred = k; continue; }
    if (pred === null) head.push(k);
    else { if (!after.has(pred)) after.set(pred, []); after.get(pred).push(k); }
    if (layout.indent != null) lineFirst.add(k);
  }
  const keys = [...head];
  const gap = {};
  listed.forEach((k, i) => {
    keys.push(k);
    const added = after.get(k);
    if (!added) return;
    keys.push(...added);
    /* A comment that trails k's own line (the next listed key's gap opens
       with it, before its newline) stays on k's line, so k's line is left
       exactly as it was and the new keys go in below it. */
    const next = listed[i + 1];
    const g = next !== undefined && has(layout.gap, next) ? layout.gap[next] : null;
    const nl = g ? g.indexOf('\n') : -1;
    if (nl > 0 && layout.indent != null) {
      gap[added[0]] = g.slice(0, nl) + layout.indent;
      gap[next] = g.slice(nl);
    }
  });
  return { keys, lineFirst, gap };
}

/** Write a value: the recorded raw form while it still decodes to the value, else JSON. */
export function writeValue(layout, key, value) {
  if (typeof value !== 'string') throw new Error(`value of ${key} is not a string`);
  if (has(layout.raw, key)) {
    const r = layout.raw[key];
    if (decodeLiteral(r) === value) return r;
  }
  return encodeLiteral(value);
}

function writeKey(layout, key) {
  if (has(layout.keyRaw, key)) {
    const r = layout.keyRaw[key];
    const decoded = r[0] === '"' || r[0] === "'" ? decodeLiteral(r) : r;
    if (decoded === key) return r;
  }
  return encodeLiteral(key);
}

/**
 * Render an object/array literal. `keys` (from orderKeys) fixes the order;
 * `text(key)` gives each member's value text.
 */
export function renderMembers(layout, ordered, text, opts = {}) {
  const { keys, lineFirst } = ordered;
  let s = opts.array ? '[' : '{';
  keys.forEach((k, i) => {
    let gap;
    if (has(ordered.gap, k)) gap = ordered.gap[k];
    else if (has(layout.gap, k)) gap = layout.gap[k];
    else if (i === 0) gap = layout.inline || layout.indent == null ? ' ' : layout.indent;
    else gap = lineFirst.has(k) && layout.indent != null ? layout.indent : ' ';
    const after = has(layout.after, k) ? layout.after[k] : i < keys.length - 1 ? ',' : '';
    if (opts.array) s += gap + text(k) + fixAfter(after, i, keys.length);
    else s += gap + writeKey(layout, k) + (has(layout.colon, k) ? layout.colon[k] : ': ') + text(k) + fixAfter(after, i, keys.length);
  });
  return s + (layout.tail != null ? layout.tail : '') + (opts.array ? ']' : '}');
}

/* A recorded "after" belongs to the member's position: a member that was
   last (no comma) and is now followed by another needs its comma back, and
   one that is now last keeps whatever trailing text it had. */
function fixAfter(after, i, n) {
  if (i < n - 1 && !after.trimEnd().endsWith(',')) return after + ',';
  return after;
}
