import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';
import { test } from 'node:test';
import type { Mark, Node } from 'prosemirror-model';
import { blockCoverage, inlineText, toDoc, toText } from '../src/book/editor/convert.js';
import { bookSchema as S } from '../src/book/editor/schema.js';
import { extractStudioSource, reachableFrom } from '../src/book/studio/closure.js';

/* BEUK:supsubs (V, 2026-12-09) — the gate between the 2.0 editor and the preview. The editor (convert.ts) reads a
   <s>, <sup> or <sub> pair as a mark exactly where PR 1's inlineMd (client/index.html, the one reader of the preview,
   print, EPUB and HTML) sets it as the element: lifted out of the page as the EPUB build lifts it (the closure
   machinery), and run on three seeded corpora: 5 000 strings of markup soup (the marks' tags, their escapes and the
   markup they meet), 2 000 strings nesting marks, bold, italic and links in any order, and 2 000 documents holding
   the marks that the editor itself writes out (what a save stores).

   For every string t:
   (a) toText(toDoc(t)) === t, byte for byte;
   (b) every character the editor shows carries the marks among s, sup and sub that inlineMd's HTML sets around it
       (s, sup.wmark, sub.wmark; a note's own <sup class="endnote-ref"> is not the mark), except a character the
       editor keeps as typed (rawInline: a redaction, a tag no mark reads, a pair it keeps as typed); those are
       counted, never compared;
   (c) a block with nothing kept as typed shows exactly the characters the HTML shows (a note's mark "[^1]" as the
       "[1]" the HTML sets), so neither side shows a tag the other sets as formatting, or a backslash;
   (d) the marks never make a block raw: a raw block's string is raw also with every "<", ">" and "\" made a plain
       character (then no pair, tag or escape is read). Such a block is an older limit of the converter (italic
       inside a link inside italic, a bold that holds a "*"...), counted and reported, its characters not compared.

   Each block's inline text is handed to inlineMd as 1.0 hands it: a paragraph's and a list item's lines joined with
   a space. Words are characters of their own (CJK, each used once per string), so in a block that holds something
   kept as typed each word is still found in the HTML by its character. A disagreement is a bug in the converter, to
   be fixed there: the exceptions above are the whole list. */

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');

type InlineMd = (text: string, ctx: null) => string;
function loadInlineMd(): InlineMd {
  const names = reachableFrom(html, ['inlineMd'], []);
  const src = extractStudioSource(html, names, { listRef: 'tests/book-editor-marks-equivalence.test.ts', api: '\n;({ inlineMd })', stringTables: false });
  return (vm.runInContext(src.code, vm.createContext({})) as { inlineMd: InlineMd }).inlineMd;
}

const MARKS = ['s', 'sup', 'sub'] as const;
type Ch = { ch: string; marks: string; raw: boolean };

/** inlineMd's HTML as characters, each with the marks (s, sup.wmark, sub.wmark) of the elements around it. */
function htmlChars(h: string): { chars: Ch[]; misnested: boolean } {
  const chars: Ch[] = [];
  const stack: { name: string; mark: string }[] = [];
  let misnested = false;
  const ENT: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&amp;': '&', '&quot;': '"', '&#60;': '<', '&#39;': "'" };
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)([^>]*)>|(&(?:lt|gt|amp|quot|#60|#39);)|([\s\S])/g;
  for (const m of h.matchAll(re)) {
    if (m[2]) {
      const name = m[2].toLowerCase();
      if (m[1]) {
        const top = stack.pop();
        if (!top || top.name !== name) misnested = true;
      } else if (!/\/\s*$/.test(m[3]!) && name !== 'wbr' && name !== 'br') {
        const cls = /class="([^"]*)"/.exec(m[3]!)?.[1] ?? '';
        const trk = name === 'span' ? /^trk trk-(tight|snug|open|wide|display)$/.exec(cls)?.[1] : undefined; // BEUK:tracking
        stack.push({ name, mark: trk ? 'trk:' + trk : name === 's' ? 's' : (name === 'sup' || name === 'sub') && /\bwmark\b/.test(cls) ? name : '' });
      }
      continue;
    }
    const ch = m[4] ? ENT[m[4]]! : m[5]!;
    chars.push({ ch, marks: [...MARKS.filter((k) => stack.some((e) => e.mark === k)), ...stack.filter((e) => e.mark.startsWith('trk:')).map((e) => e.mark)].join('+'), raw: false });
  }
  return { chars, misnested: misnested || stack.length > 0 };
}

/** The characters a textblock shows in the editor, each with its marks among s, sup, sub, and whether it is kept as typed. */
function editorChars(node: Node, join: boolean): Ch[] {
  const out: Ch[] = [];
  node.forEach((kid) => {
    const names = new Set(kid.marks.map((m) => m.type.name));
    const trk = kid.marks.find((m) => m.type.name === 'tracking'); // BEUK:tracking: with its step, as the span's class
    const marks = [...MARKS.filter((k) => names.has(k)), ...(trk ? ['trk:' + String(trk.attrs.step)] : [])].join('+');
    let text = kid.text ?? '';
    if (names.has('footnoteRef')) text = text.replace(/^\[\^(\d+)\]$/, '[$1]'); // inlineMd sets a note's mark "[^1]" as "[1]"
    if (join) text = text.replace(/\n/g, ' ');
    for (const ch of text) out.push({ ch, marks, raw: names.has('rawInline') });
  });
  return out;
}

const TEXTBLOCKS = new Set(['paragraph', 'heading', 'footnoteDef', 'quoteLine', 'listItem']);
const JOINED = new Set(['paragraph', 'listItem']);
const isWord = (ch: string): boolean => ch >= '\u4E00' && ch <= '\u9FFF';

/** A seeded generator (mulberry32): the same 5 000 strings on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TOKENS: [string, number][] = [
  ['W', 10], [' ', 4], ['*', 3], ['**', 3], ['<s>', 5], ['</s>', 5], ['<sup>', 5], ['</sup>', 5], ['<sub>', 4], ['</sub>', 4],
  ['\\<s>', 2], ['\\</sup>', 2], ['\\<sub>', 1], ['<SUP>', 1], ['[', 2], ['](https://x.y)', 2], ['||', 2], ['[^1]', 2], ['\n', 1], ['ab', 1],
];
/** BEUK:tracking — the soup with spaced spans: their openings, closes, escapes and malformed forms among the rest. */
const TRK_TOKENS: [string, number][] = [
  ...TOKENS, ['{trk:wide|', 4], ['{trk:tight|', 2], ['{trk:display|', 1], ['}', 5], ['\\{trk:', 2], ['{trk:', 1], ['{trk:huge|', 1], ['{', 1],
];

function strings(count: number, seed: number, tokens: [string, number][] = TOKENS): string[] {
  const TOTAL = tokens.reduce((a, [, w]) => a + w, 0);
  const r = rng(seed);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let word = 0x4e00 + ((i * 97) % 8000), s = '';
    const len = 1 + Math.floor(r() * 16);
    for (let k = 0; k < len; k++) {
      let x = r() * TOTAL, tok = TOKENS[0]![0];
      for (const [t, w] of tokens) { if ((x -= w) < 0) { tok = t; break; } }
      if (tok === 'W') { const n = 1 + Math.floor(r() * 2); for (let c = 0; c < n; c++) s += String.fromCharCode(word++); } else s += tok;
    }
    out.push(s);
  }
  return out;
}

/** Well-nested strings: words, spaces, escapes and note marks, inside pairs, bold, italic and links nested to three
 *  deep in ANY order, the orders the editor refuses among them (R2, R3, touching): inlineMd's reading of each is what
 *  is compared. */
function nested(count: number, seed: number, trk = false): string[] {
  const r = rng(seed);
  const pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)]!;
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    let word = 0x4e00 + ((i * 89) % 8000);
    const seq = (depth: number, inLink: boolean): string => {
      let s = '';
      const len = 1 + Math.floor(r() * 3);
      for (let k = 0; k < len; k++) s += one(depth, inLink);
      return s;
    };
    const one = (depth: number, inLink: boolean): string => {
      const x = r();
      // BEUK:tracking — a spaced span among the rest (a draw of its own, so the corpora without spans are unchanged)
      if (trk && depth < 3 && r() < 0.2) return '{trk:' + pick(['tight', 'snug', 'open', 'wide', 'display']) + '|' + seq(depth + 1, inLink) + '}';
      if (trk && x < 0.04) return pick(['\\{trk:', '{trk:']);
      if (depth >= 3 || x < 0.35) { let w = ''; const n = 1 + Math.floor(r() * 2); for (let c = 0; c < n; c++) w += String.fromCharCode(word++); return w; }
      if (x < 0.42) return ' ';
      if (x < 0.47) return pick(['\\<s>', '\\</s>', '\\<sup>', '\\</sub>', '[^1]']);
      if (x < 0.75) { const tag = pick(['s', 'sup', 'sub']); return '<' + tag + '>' + seq(depth + 1, inLink) + '</' + tag + '>'; }
      if (x < 0.83) return '*' + seq(depth + 1, inLink) + '*';
      if (x < 0.91) return '**' + seq(depth + 1, inLink) + '**';
      return inLink ? seq(depth + 1, inLink) : '[' + seq(depth + 1, true) + '](https://x.y)';
    };
    out.push(seq(0, false));
  }
  return out;
}

type Stats = { blocks: number; compared: number; rawChars: number; rawBlockChars: number; rawBlockStrings: number; shown: number; withRaw: number; withMark: number; markedWords: number; markedWordsKept: number; markedWordsRaw: number; fails: string[] };

/** "<", ">" and "\" as plain characters: no pair, tag or escape is read in the result, everything else reads the same. */
const neutral = (s: string): string => s.replace(/[<>\\{]/g, (c) => (c === '<' ? '{' : c === '>' ? '}' : c === '{' ? '⦃' : '~')); // BEUK:tracking: and "{" (no span)

/** (a), (b), (c) and (d) over `all`. */
function check(inlineMd: InlineMd, all: readonly string[]): Stats {
  const st: Stats = { blocks: 0, compared: 0, rawChars: 0, rawBlockChars: 0, rawBlockStrings: 0, shown: 0, withRaw: 0, withMark: 0, markedWords: 0, markedWordsKept: 0, markedWordsRaw: 0, fails: [] };
  const fail = (s: string, why: string): void => { if (st.fails.length < 25) st.fails.push(`${JSON.stringify(s)}: ${why}`); };
  for (const s of all) {
    const doc = toDoc(s);
    // (a) lossless
    if (toText(doc) !== s) { fail(s, `not lossless: ${JSON.stringify(toText(doc))}`); continue; }
    // (d) a raw block only where the string is raw without the marks too
    if (blockCoverage(doc).raw) {
      st.rawBlockStrings++;
      if (!blockCoverage(toDoc(neutral(s))).raw) fail(s, 'the marks made a block raw');
    }
    doc.descendants((node) => {
      if (node.type.name === 'rawBlock') { st.rawBlockChars += node.textContent.length; return false; }
      if (!TEXTBLOCKS.has(node.type.name)) return true;
      st.blocks++;
      const join = JOINED.has(node.type.name);
      const src = inlineText(node);
      const h = inlineMd(join ? src.replace(/\n/g, ' ') : src, null);
      const { chars: hc, misnested } = htmlChars(h);
      if (misnested) { fail(s, `inlineMd misnests: ${h}`); return false; }
      const ec = editorChars(node, join);
      st.shown += ec.length;
      if (ec.some((c) => c.marks)) st.withMark++;
      // the words the preview sets under a mark: shown with it by the editor, or kept as typed
      const ecAt = new Map<string, Ch>();
      for (const c of ec) if (isWord(c.ch)) ecAt.set(c.ch, c);
      for (const c of hc) if (isWord(c.ch) && c.marks) { st.markedWords++; const e = ecAt.get(c.ch); if (e?.raw) st.markedWordsRaw++; else if (e && e.marks === c.marks) st.markedWordsKept++; }
      const hasRaw = ec.some((c) => c.raw);
      if (!hasRaw) {
        // (c) the same characters, and (b) the same marks on each
        const a = ec.map((c) => c.ch).join(''), b = hc.map((c) => c.ch).join('');
        if (a !== b) { fail(s, `shown ${JSON.stringify(a)} but the HTML shows ${JSON.stringify(b)} (${h})`); return false; }
        for (let i = 0; i < ec.length; i++) {
          st.compared++;
          if (ec[i]!.marks !== hc[i]!.marks) { fail(s, `character ${i} ${JSON.stringify(ec[i]!.ch)}: editor [${ec[i]!.marks}] HTML [${hc[i]!.marks}] (${h})`); return false; }
        }
        return false;
      }
      st.withRaw++;
      // (b) by word: each word the editor shows (not kept as typed) is in the HTML once, under the same marks
      const at = new Map<string, Ch>();
      for (const c of hc) if (isWord(c.ch)) at.set(c.ch, c);
      for (const c of ec) {
        if (c.raw) { st.rawChars++; continue; }
        if (!isWord(c.ch)) continue;
        const o = at.get(c.ch);
        st.compared++;
        if (!o) { fail(s, `the editor shows ${JSON.stringify(c.ch)}, the HTML does not (${h})`); return false; }
        if (o.marks !== c.marks) { fail(s, `${JSON.stringify(c.ch)}: editor [${c.marks}] HTML [${o.marks}] (${h})`); return false; }
      }
      return false;
    });
  }
  return st;
}

/** Documents holding the marks as the editor holds them, each run any mix of italic, bold, a link, s, and sup or sub
 *  (never both: a node with both is the nesting the editor refuses, R2); words, spaces, typed tags and a typed
 *  backslash as their text. A run's text never ends in a backslash (R6, a known edge: see convert.ts textOut). */
function written(count: number, seed: number, trk = false): Node[] {
  const r = rng(seed);
  const M = { em: S.marks.em!.create(), strong: S.marks.strong!.create(), link: S.marks.link!.create({ href: 'https://x.y' }), s: S.marks.s!.create(), sup: S.marks.sup!.create(), sub: S.marks.sub!.create() };
  // BEUK:tracking — and spaced runs, with "{trk:" and braces typed as words (never a brace inside spaced words: the
  // editor's guard keeps one out, studio/src/editor/tracking.ts)
  const TYPED = trk ? ['<s>', '</s>', '<sup>', '\\<s>', '\\', '{trk:', '\\{trk:', '{x}'] : ['<s>', '</s>', '<sup>', '</sub>', '\\<s>', '\\'];
  const STEPS = ['tight', 'snug', 'open', 'wide', 'display'];
  const out: Node[] = [];
  for (let i = 0; i < count; i++) {
    let word = 0x4e00 + ((i * 83) % 8000);
    const w = (): string => String.fromCharCode(word++);
    const runs: Node[] = [];
    const n = 1 + Math.floor(r() * 6);
    for (let k = 0; k < n; k++) {
      let text = k === 0 ? w() : '';
      const parts = 1 + Math.floor(r() * 3);
      for (let p = 0; p < parts; p++) {
        const x = r();
        const typed = TYPED[Math.floor(r() * TYPED.length)]!;
        text += x < 0.7 ? w() : x < 0.85 ? ' ' : typed === '\\' ? '\\' + w() : typed;
      }
      if (k === n - 1) text += w();
      const marks: Mark[] = [];
      if (trk && r() < 0.4) {
        marks.push(S.marks.tracking!.create({ step: STEPS[Math.floor(r() * STEPS.length)] }));
        text = text.replace(/[{}]/g, () => w());
      }
      if (r() < 0.3) marks.push(M.em);
      if (r() < 0.25) marks.push(M.strong);
      if (r() < 0.2) marks.push(M.link);
      if (r() < 0.35) marks.push(M.s);
      const ss = r();
      if (ss < 0.25) marks.push(M.sup); else if (ss < 0.5) marks.push(M.sub);
      runs.push(S.text(text, marks));
    }
    out.push(S.node('doc', null, [S.node('paragraph', null, runs)]));
  }
  return out;
}

function report(t: { diagnostic: (m: string) => void }, name: string, n: number, st: Stats): void {
  const excluded = st.rawChars + st.rawBlockChars;
  const pct = (a: number, b: number): string => ((a / Math.max(1, b)) * 100).toFixed(2) + '%';
  t.diagnostic(`${name}: strings ${n}, textblocks ${st.blocks} (${st.withMark} with a mark, ${st.withRaw} with something kept as typed), characters compared ${st.compared}`);
  t.diagnostic(`${name}: kept as typed, not compared: ${st.rawChars} characters under rawInline + ${st.rawBlockChars} in raw blocks (${st.rawBlockStrings} strings, each raw without the marks too) = ${excluded} of ${st.shown + st.rawBlockChars} (${pct(excluded, st.shown + st.rawBlockChars)})`);
  t.diagnostic(`${name}: words the preview sets under s/sup/sub: ${st.markedWords}; the editor shows ${st.markedWordsKept} (${pct(st.markedWordsKept, st.markedWords)}) with the same marks, keeps ${st.markedWordsRaw} (${pct(st.markedWordsRaw, st.markedWords)}) as typed (rawInline)`);
}

let inlineMdOnce: InlineMd | null = null;
const reader = (): InlineMd => (inlineMdOnce ??= loadInlineMd());

const verdict = (st: Stats): void => {
  assert.deepEqual(st.fails, [], `${st.fails.length}${st.fails.length === 25 ? '+' : ''} disagreements`);
  assert.equal(st.markedWordsKept + st.markedWordsRaw, st.markedWords, 'a word the preview marks is either marked alike or kept as typed in the editor');
};

test('supsubs equivalence: the editor reads the three marks exactly where inlineMd sets them (5 000 strings of markup soup)', (t) => {
  const inlineMd = reader();
  // the loader works: PR 1's reader as the preview runs it
  assert.equal(inlineMd('10<sup>3</sup>', null), '10<sup class="wmark">3</sup>');
  const all = strings(5000, 20261209);
  const st = check(inlineMd, all);
  report(t, 'soup', all.length, st);
  verdict(st);
});

test('supsubs equivalence: marks, bold, italic and links nested in any order (2 000 strings)', (t) => {
  const all = nested(2000, 20261210);
  const st = check(reader(), all);
  report(t, 'any order', all.length, st);
  verdict(st);
});

test('supsubs equivalence: what the editor writes with the marks reads back as the same document, and the preview agrees (2 000 documents)', (t) => {
  writtenGate(t, written(2000, 20261211), 'written', new Set(['s', 'sup', 'sub']), 's, sup or sub');
});

/** What the editor writes from `docs` reads back as the same documents (or fails only by an older limit of italic,
 *  bold and links), and the preview agrees with the editor on every one. */
function writtenGate(t: { diagnostic: (m: string) => void }, docs: Node[], name: string, PAIRS: ReadonlySet<string>, which: string): void {
  /** The words and spaces of a document in order, each with its italic, bold and link (a tag's, a span's or an
   *  escape's characters, made plain or not, and a "*" kept as typed are left out: none is a word or a space). */
  const others = (d: Node): string => {
    let out = '';
    d.descendants((k) => {
      if (!k.isText) return true;
      const ms = k.marks.filter((m) => m.type.name === 'em' || m.type.name === 'strong' || m.type.name === 'link').map((m) => m.type.name).sort().join('+');
      for (const ch of k.text!) if (!/[<>{}~\\/*a-zA-Z|:⦃]/.test(ch)) out += ch + '(' + ms + ')';
      return false;
    });
    return out;
  };
  let same = 0, older = 0, marked = 0;
  const fails: string[] = [];
  for (const d of docs) {
    let has = false;
    d.descendants((k) => { if (k.isText && k.marks.some((m) => PAIRS.has(m.type.name))) has = true; return true; });
    if (has) marked++;
    const text = toText(d);
    if (toDoc(text).eq(d)) { same++; continue; }
    // read back otherwise. An older limit of italic, bold and links (a bold holding a "*", "**[x](u)**"): the text
    // written does not read back its italic, bold and links even with every "<", ">" and "\" a plain character, as it
    // never did. Anything else is the marks' fault.
    if (others(toDoc(neutral(text))) !== others(d)) { older++; continue; }
    if (fails.length < 25) fails.push(JSON.stringify(text));
  }
  const texts = docs.map((d) => toText(d));
  const st = check(reader(), texts);
  report(t, name, texts.length, st);
  t.diagnostic(`${name}: ${docs.length} documents (${marked} holding ${which}); ${same} read back exactly; ${older} do not because their italic, bold or links do not read back with the tags made plain either (older limits); ${fails.length} because of the marks`);
  assert.deepEqual(fails, [], 'a document the editor writes with the marks must read back as itself');
  verdict(st);
}

/* BEUK:tracking (V, 2026-12-10) — the same gate for a spaced span ({trk:STEP|WORDS}, the mark `tracking`): the
   editor reads one exactly where inlineMd sets span.trk.trk-STEP, on three corpora of their own (the seeds above
   are untouched, so the supsubs corpora are the same strings as before). */

test('tracking equivalence: the editor reads a spaced span exactly where inlineMd sets it (4 000 strings of soup)', (t) => {
  const inlineMd = reader();
  assert.equal(inlineMd('a {trk:wide|b c} d', null), 'a <span class="trk trk-wide">b c</span> d');
  const all = strings(4000, 20261212, TRK_TOKENS);
  const st = check(inlineMd, all);
  report(t, 'tracking soup', all.length, st);
  verdict(st);
});

test('tracking equivalence: spans among marks, bold, italic and links nested in any order (2 000 strings)', (t) => {
  const all = nested(2000, 20261213, true);
  const st = check(reader(), all);
  report(t, 'tracking any order', all.length, st);
  verdict(st);
});

test('tracking equivalence: what the editor writes with spacing reads back as the same document, and the preview agrees (2 000 documents)', (t) => {
  writtenGate(t, written(2000, 20261214, true), 'tracking written', new Set(['tracking', 's', 'sup', 'sub']), 'spacing or s, sup or sub');
});

