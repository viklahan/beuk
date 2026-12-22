/* manuscript-repair — structure and text repair for a manuscript that arrives with no styles at all.

   INPUT   paragraphs: string[]  (one entry per source paragraph or line, blank ones included, exactly as the file gave
           them: leading spaces, non-breaking spaces and empty paragraphs are evidence here, so do not trim first)
   OUTPUT  { meta, pieces, report, ledger }
           pieces  — the shape client/index.html's parseManuscript returns: { kind, type, title, number, body: string[] }
                     (body is one paragraph per entry; a scene break is the entry "***")
           report  — every change counted, with examples; `applied` was changed, `flagged` was found and left alone
           ledger  — one entry per input paragraph: what became of it (kept / heading / removed + reason)

   No dependencies, no I/O, no DOM: pure functions, so the same file runs in the studio closure and in node:test.

   TWO TIERS. A fix is applied only when it cannot change the writer's words (encoding, invisible characters, page
   furniture, wrapping, spacing, dash and quote glyphs, heading shape). Anything that would delete or re-judge words
   (editor's notes, repeated sentences, repeated blocks, letter blocks, a broken link) is flagged and left as written.
   The test file proves the first claim: the letters and digits of what was kept are the same, in the same order. */

const NBSP = '\u00a0';
const INVISIBLES = { '\u00ad': 'softHyphen', '\u200b': 'zeroWidthSpace', '\u2060': 'wordJoiner', '\ufeff': 'byteOrderMark' };
const INVISIBLE_RE = /[\u00ad\u200b\u2060\ufeff]/g; // joiners (U+200C/D) stay: emoji and many scripts are spelled with them
const TERMINAL_RE = /[.!?…:]["”’')\]]*$/;

/* ---------- numbers: digits, roman numerals, words ---------- */

const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const NUM_TOKEN = '\\d{1,3}|[ivxlc]+|(?:' + TENS.join('|') + ')(?:[- ](?:' + UNITS.slice(0, 9).join('|') + '))?|' + UNITS.slice().reverse().join('|');

export function numberOf(token) {
  const t = String(token || '').trim().toLowerCase();
  if (/^\d+$/.test(t)) return parseInt(t, 10);
  const u = UNITS.indexOf(t);
  if (u !== -1) return u + 1;
  const m = t.match(/^([a-z]+)(?:[- ]([a-z]+))?$/);
  if (m && TENS.includes(m[1])) return (TENS.indexOf(m[1]) + 2) * 10 + (m[2] ? UNITS.indexOf(m[2]) + 1 : 0);
  if (/^[ivxlc]+$/.test(t)) {
    const v = { i: 1, v: 5, x: 10, l: 50, c: 100 };
    let n = 0;
    for (let k = 0; k < t.length; k++) n += v[t[k + 1]] > v[t[k]] ? -v[t[k]] : v[t[k]];
    return toRoman(n) === t ? n : 0; // "ill" or "mix" is not a numeral
  }
  return 0;
}
function toRoman(n) {
  let out = '';
  for (const [v, s] of [[100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { out += s; n -= v; }
  return out;
}
const WORD_NUMS = ['One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen', 'Twenty'];

/* ---------- small text helpers ---------- */

const wordCount = (s) => (String(s).trim() ? String(s).trim().split(/\s+/).length : 0);
const SMALL = new Set(['a', 'an', 'the', 'and', 'but', 'or', 'nor', 'for', 'on', 'at', 'to', 'from', 'by', 'of', 'in', 'with', 'as', 'vs', 'over']);
/** Title Case for a heading set wholly in capitals or wholly in lower case. Mixed case is the writer's own: untouched. */
export function titleCase(s) {
  const t = String(s).trim();
  const letters = t.replace(/[^\p{L}]/gu, '');
  if (!letters || (t !== t.toUpperCase() && t !== t.toLowerCase())) return t;
  const words = t.toLowerCase().split(/\s+/);
  return words.map((w, i) => (i > 0 && i < words.length - 1 && SMALL.has(w) ? w : w.split('-').map((p) => p.replace(/^(\P{L}*)(\p{L})/u, (m, a, b) => a + b.toUpperCase())).join('-'))).join(' ');
}
const loose = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/* ---------- 1. encoding: UTF-8 that was read as Windows-1252 ---------- */

const CP1252_HIGH = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
const cp1252Byte = (ch) => { const c = ch.charCodeAt(0); return c < 0x100 ? c : CP1252_HIGH[c] ?? -1; };
const MOJIBAKE_RE = new RegExp('[\\u00c2-\\u00f4][\\u0080-\\u00bf' + Object.keys(CP1252_HIGH).map((c) => '\\u' + Number(c).toString(16).padStart(4, '0')).join('') + ']{1,3}', 'g');
const utf8 = new TextDecoder('utf-8', { fatal: true });
/** "â€”" back to "—". A run is put right only when its bytes are valid UTF-8 for one printable character. */
export function fixMojibake(s, onFix) {
  return s.replace(MOJIBAKE_RE, (run) => {
    for (let len = Math.min(run.length, 4); len >= 2; len--) {
      const bytes = Array.from(run.slice(0, len), cp1252Byte);
      if (bytes.includes(-1)) continue;
      try {
        const out = utf8.decode(new Uint8Array(bytes));
        if ([...out].length === 1 && out.codePointAt(0) >= 0xa0) { if (onFix) onFix(run.slice(0, len), out); return out + run.slice(len); }
      } catch { /* not UTF-8: try a shorter run */ }
    }
    return run;
  });
}

/* ---------- 8. typography: one dash, one kind of quote ---------- */

export function fixDashes(s, count) {
  const bump = (k, n = 1) => { if (count) count[k] = (count[k] || 0) + n; };
  let out = s.replace(/^--\s+(?=\S)/, () => { bump('signature'); return '— '; }); // "-- Julian" under a letter
  out = out.replace(/(?<=[^\s-])\s?-{3}\s?(?=[^\s-])/g, () => { bump('tripleHyphen'); return '—'; });
  out = out.replace(/(?<=[^\s-])\s?-{2}\s?(?=[^\s-])/g, () => { bump('doubleHyphen'); return '—'; });
  out = out.replace(/(?<=[\p{L}\p{N}"”’'])\s+-\s+(?=[\p{L}\p{N}"“‘'])/gu, () => { bump('spacedHyphen'); return '—'; });
  return out;
}
export function fixQuotes(s, count) {
  const bump = (k) => { if (count) count[k] = (count[k] || 0) + 1; };
  const opens = (prev) => prev === '' || /[\s(\[{—–-]/.test(prev);
  let out = '';
  for (let i = 0; i < s.length; i++) {
    const ch = s[i], prev = out.slice(-1), next = s[i + 1] || '';
    if (ch === '"') { out += opens(prev) ? '“' : '”'; bump('straightDouble'); }
    else if (ch === '”' && opens(prev) && /[\p{L}\p{N}]/u.test(next)) { out += '“'; bump('wrongWay'); }
    else if (ch === '“' && !opens(prev) && (next === '' || /\s/.test(next))) { out += '”'; bump('wrongWay'); }
    else if (ch === "'") { out += opens(prev) && /\p{L}/u.test(next) && !/^(tis|twas|em|cause|til)\b/i.test(s.slice(i + 1)) ? '‘' : '’'; bump('straightSingle'); }
    else out += ch;
  }
  return out;
}

/* ---------- the repair ---------- */

const SCENE_BREAK_RE = /^([*#~•·_=+-])(?:\s*\1){2,}$/;
const TOC_LINE_RE = /^(.*?\S)\s*(?:\.\s?){3,}\s*(\d{1,4})$/;
const CHAPTER_RE = new RegExp('^chapter\\s+(' + NUM_TOKEN + ')(?![a-z])\\s*(?:[:.]|[—–-]+)?\\s*(.*)$', 'i');
const PART_RE = new RegExp('^(part|book|volume)\\s+(' + NUM_TOKEN + ')(?![a-z])\\s*(?:[:.]|[—–-]+)?\\s*(.*)$', 'i');
const NUMBERED_TITLE_RE = /^(\d{1,3})[.)]\s+(\S.*)$/;
const BARE_NUMBER_RE = /^(\d{1,3}|[IVXLC]+)$/;
const BACK_MATTER = { 'about the author': 'aboutauthor', 'acknowledgments': 'acknowledgments', 'acknowledgements': 'acknowledgments', 'also by the author': 'alsoby', 'also by': 'alsoby', 'epilogue': 'epilogue', 'prologue': 'prologue', 'dedication': 'dedication', 'epigraph': 'epigraph', 'foreword': 'foreword', 'preface': 'preface', 'colophon': 'colophon', 'appendix': 'appendix' };
const MATTER_KIND = { prologue: 'body', epilogue: 'body', dedication: 'front', epigraph: 'front', foreword: 'front', preface: 'front' };
const isCopyrightLine = (t) => /isbn(?:-1[03])?\s*:?\s*[0-9]/i.test(t) || /all rights reserved/i.test(t) || /©\s*\d{4}/.test(t) || /copyright\s*(?:©|\(c\))?\s*\d{4}/i.test(t) || /^(?:first|second|third|revised) (?:edition|printing)\b/i.test(t);

const DEFAULTS = {
  layout: 'auto',             // 'auto' | 'asGiven' | 'setApart' — see isSetApartText
  chapterNumbers: 'arabic',   // 'arabic' | 'asGiven'  — II, 4, "five" all become digits
  partNumbers: 'words',       // 'words' | 'asGiven'   — ONE, II, three all become One, Two, Three
  headingCase: 'title',       // 'title' | 'asGiven'   — a heading wholly in capitals or lower case is set in Title Case
  titlesFromContents: true,   // a heading that matches a contents line (case aside) takes the contents line's letters
  dashes: true, quotes: true, // glyph normalisation
  wrapMin: 45, wrapMax: 80,   // a wrapped line's length, in characters
};

const SENTINEL_RE = /^\ue000[A-Z]+\d+\ue000$/; // the import's own placeholder lines (a scene break, a picture, a sub-heading): never touched
/** True when (nearly) every line that has text is followed by an empty one: the file's own blank paragraphs and its
 *  line-to-line adjacency are gone, so "stands apart" and "the next line" say nothing. */
export function isSetApartText(lines) {
  let full = 0, followed = 0;
  for (let i = 0; i < lines.length; i++) { if (!String(lines[i]).trim()) continue; full++; if (i + 1 >= lines.length || !String(lines[i + 1]).trim()) followed++; }
  return full >= 10 && followed / full >= 0.98;
}

export function repairManuscript(input, options = {}) {
  const opt = { ...DEFAULTS, ...options };
  const setApart = opt.layout === 'setApart' || (opt.layout !== 'asGiven' && isSetApartText(input));
  const paragraphs = setApart ? input.filter((s) => String(s == null ? '' : s).trim() !== '') : input;
  const N = paragraphs.length;
  const applied = {}, flagged = {};
  const note = (bag, code, example, n = 1) => { const r = (bag[code] = bag[code] || { count: 0, examples: [] }); r.count += n; if (example !== undefined && r.examples.length < 3) r.examples.push(example); };
  const ledger = new Array(N).fill(null).map(() => ({ fate: 'kept' }));
  const drop = (i, reason) => { ledger[i] = { fate: 'removed', reason }; };

  /* 1–2. encoding and invisible characters, paragraph by paragraph */
  let text = paragraphs.map((raw, i) => {
    let s = String(raw == null ? '' : raw).replace(/[\x0b\x0c\u2028\u2029]/g, ' ');
    s = fixMojibake(s, (bad, good) => note(applied, 'mojibake', { at: i, from: bad, to: good }));
    s = s.replace(INVISIBLE_RE, (ch) => { note(applied, INVISIBLES[ch], { at: i }); return ''; });
    return s;
  });

  /* layout evidence, read before any space is touched */
  const lead = text.map((s) => (s.match(/^[ \t\u00a0]*/) || [''])[0]);
  const blank = text.map((s) => s.trim() === '' || s.replace(new RegExp(NBSP, 'g'), ' ').trim() === '');
  text.forEach((s, i) => { if (blank[i]) { drop(i, s ? 'whitespaceOnly' : 'blank'); note(applied, s ? 'whitespaceOnlyParagraph' : 'blankParagraph'); } });
  const indentKinds = {};
  lead.forEach((l, i) => { if (blank[i] || !l) return; const k = l.includes(NBSP) ? 'nonBreakingSpaces' : l.includes('\t') ? 'tab' : l.length >= 10 ? 'spaceCentred' : 'spaces' + l.length; indentKinds[k] = (indentKinds[k] || 0) + 1; });
  const bare = text.map((s) => s.replace(new RegExp(NBSP, 'g'), ' ').trim());

  /* 3. running headers: the same words beside a page number that climbs, three times or more */
  const headerHits = new Map();
  bare.forEach((s, i) => {
    if (blank[i] || s.length > 90 || SENTINEL_RE.test(s) || TOC_LINE_RE.test(s) || CHAPTER_RE.test(s) || PART_RE.test(s)) return; // "Chapter 4" is a heading, not a page's header
    const m = s.match(/^(.*?\S)\s+(\d{1,4})$/) || s.match(/^(\d{1,4})\s+(\S.*)$/);
    if (!m) return;
    const [label, page] = /^\d/.test(m[1]) && !/^\d/.test(m[2]) ? [m[2], m[1]] : [m[1], m[2]];
    if (wordCount(label) > 8 || /[.!?,;]$/.test(label)) return;
    const key = loose(label);
    if (!headerHits.has(key)) headerHits.set(key, []);
    headerHits.get(key).push({ i, page: parseInt(page, 10) });
  });
  const runningHeaders = [];
  for (const [key, hits] of headerHits) {
    if (hits.length < 3 || !hits.every((h, k) => k === 0 || h.page > hits[k - 1].page)) continue;
    hits.forEach((h) => { drop(h.i, 'runningHeader'); blank[h.i] = false; });
    runningHeaders.push({ label: key, count: hits.length, firstPage: hits[0].page, lastPage: hits[hits.length - 1].page });
    note(applied, 'runningHeader', { at: hits[0].i, text: bare[hits[0].i] }, hits.length);
  }
  const live = (i) => i >= 0 && i < N && ledger[i].fate === 'kept';
  const gone = (i) => !live(i) && ledger[i] && ledger[i].reason === 'runningHeader';
  /** the neighbour that still stands, skipping a removed running header (the header sat inside a paragraph) */
  const nextOf = (i) => { let j = i + 1; while (j < N && gone(j)) j++; return j; };
  const prevOf = (i) => { let j = i - 1; while (j >= 0 && gone(j)) j--; return j; };

  /* 4. the contents page: a heading, then lines that end in a leader and a page number */
  const toc = { found: false, entries: [] };
  for (let i = 0; i < N; i++) {
    if (!live(i)) continue;
    const isHead = /^(table of )?contents$/i.test(bare[i]);
    if (!isHead && !TOC_LINE_RE.test(bare[i])) continue;
    let j = isHead ? i + 1 : i;
    const lines = [];
    while (j < N && (!live(j) || TOC_LINE_RE.test(bare[j]))) { if (live(j)) lines.push(j); j++; }
    if (lines.length < 3) continue;
    toc.found = true;
    if (isHead) drop(i, 'contentsHeading');
    lines.forEach((k) => {
      const m = bare[k].match(TOC_LINE_RE);
      const label = m[1].trim();
      const c = label.match(CHAPTER_RE) || label.match(NUMBERED_TITLE_RE);
      toc.entries.push({ label, page: parseInt(m[2], 10), number: c ? numberOf(c[1]) : 0, title: c ? c[2].trim() : label });
      drop(k, 'contentsLine');
    });
    note(applied, 'contentsPageRemoved', { at: i, lines: lines.length }, lines.length);
    i = j;
  }
  const tocByNumber = new Map(toc.entries.filter((e) => e.number).map((e) => [e.number, e]));

  /* 5. hard-wrapped lines: a run of neighbouring lines all about one width is one paragraph */
  const merged = new Map(); // index of a block's first line -> the indexes it swallowed
  for (let i = 0; i < N; i++) {
    if (!live(i)) continue;
    const run = [i];
    let j = nextOf(i);
    while (j < N && live(j)) { run.push(j); j = nextOf(j); }
    // inside the run, find stretches where every line but the last is wrap-wide
    let a = 0;
    while (a < run.length) {
      let b = a;
      const wide = (k) => bare[run[k]].length >= opt.wrapMin && bare[run[k]].length <= opt.wrapMax;
      while (b < run.length && wide(b)) b++;
      const tail = b < run.length && bare[run[b]].length < opt.wrapMin && b > a ? b : b - 1; // a short last line belongs to the block
      const block = run.slice(a, tail + 1);
      const body = block.slice(0, -1).map((k) => bare[k]);
      const widths = body.map((s) => s.length);
      const open = body.filter((s) => !TERMINAL_RE.test(s)).length;
      if (block.length >= 3 && Math.max(...widths) - Math.min(...widths) <= 24 && open * 2 >= body.length) {
        const joined = block.map((k) => bare[k]).reduce((acc, s) => (acc.endsWith('-') && /\p{Ll}-$/u.test(acc) && /^\p{Ll}/u.test(s) ? acc + s : acc + ' ' + s));
        bare[block[0]] = joined;
        merged.set(block[0], block.slice(1));
        block.slice(1).forEach((k) => { ledger[k] = { fate: 'joined', into: block[0] }; });
        note(applied, 'hardWrappedBlock', { at: block[0], lines: block.length });
        note(applied, 'hardWrappedLine', undefined, block.length);
        a = tail + 1;
      } else a = Math.max(b, a + 1);
    }
    i = run[run.length - 1];
  }
  const liveNow = (i) => i >= 0 && i < N && ledger[i].fate === 'kept';

  /* 6. spacing inside a line */
  for (let i = 0; i < N; i++) {
    if (!liveNow(i)) continue;
    if (lead[i]) note(applied, 'leadingIndent');
    if (/\s$/.test(text[i])) note(applied, 'trailingWhitespace');
    if (/\S {2,}\S/.test(bare[i])) { note(applied, 'multipleSpaces'); bare[i] = bare[i].replace(/ {2,}/g, ' '); }
  }

  /* 7. structure. A line is "set apart" when nothing but blank paragraphs touch it. */
  const apartBefore = (i) => { if (setApart) return true; const p = i - 1; return p < 0 || !liveNow(p) && !merged.has(p) && ledger[p].fate === 'removed' && ledger[p].reason !== 'runningHeader'; };
  const apartAfter = (i) => { if (setApart) return true; const n = i + 1; return n >= N || ledger[n].fate === 'removed' && ledger[n].reason !== 'runningHeader'; };
  const shortTitle = (s) => s && wordCount(s) <= 12 && !/[.!?;,]$/.test(s) && !SCENE_BREAK_RE.test(s);
  const candidates = [];
  for (let i = 0; i < N; i++) {
    if (!liveNow(i) || merged.has(i)) continue;
    const s = bare[i];
    if (s.length > 140 || SENTINEL_RE.test(s)) continue;
    let m;
    /* the title on the line under a bare label. Where the file's adjacency is known, the line must touch the label and
       stand apart below. Where it is not (setApart), the contents page must name it, or it must be a short capitalised
       line over a real paragraph (more than 80 characters, ending as a sentence ends). */
    const titleUnder = (num) => {
      const n = i + 1;
      if (!(liveNow(n) && !merged.has(n) && shortTitle(bare[n]) && !SENTINEL_RE.test(bare[n]) && !CHAPTER_RE.test(bare[n]) && !PART_RE.test(bare[n]))) return -1;
      if (!setApart) return apartAfter(n) ? n : -1;
      const entry = tocByNumber.get(num);
      if (entry) return loose(entry.title) === loose(bare[n]) ? n : -1;
      const after = bare[n + 1] || '';
      return wordCount(bare[n]) <= 8 && /^[\p{Lu}\p{N}“"‘']/u.test(bare[n]) && after.length > 80 && TERMINAL_RE.test(after) ? n : -1;
    };
    if ((m = s.match(PART_RE)) && numberOf(m[2]) && wordCount(s) <= 14 && !/[.!?]$/.test(s) && apartBefore(i)) {
      candidates.push({ i, kind: 'part', word: m[1], given: m[2], n: numberOf(m[2]), title: m[3].trim(), style: 'part', strong: true });
    } else if ((m = s.match(CHAPTER_RE)) && numberOf(m[1]) && wordCount(s) <= 16 && !/[.!?]$/.test(s) && apartBefore(i)) {
      const c = { i, kind: 'chapter', given: m[1], n: numberOf(m[1]), title: m[2].trim(), strong: true, style: m[2].trim() ? 'chapter N + title on the line' : 'chapter N alone' };
      if (!c.title) { const t = titleUnder(c.n); if (t !== -1) { c.title = bare[t]; c.titleAt = t; c.style = 'chapter N, title on the next line'; } }
      candidates.push(c);
    } else if ((m = s.match(NUMBERED_TITLE_RE)) && shortTitle(m[2]) && apartBefore(i) && apartAfter(i)) {
      candidates.push({ i, kind: 'chapter', given: m[1], n: numberOf(m[1]), title: m[2].trim(), strong: false, style: 'N. title' });
    } else if ((m = s.match(BARE_NUMBER_RE)) && numberOf(m[1]) && apartBefore(i)) {
      const c = { i, kind: 'chapter', given: m[1], n: numberOf(m[1]), title: '', strong: false, style: 'bare number' };
      if (!apartAfter(i)) { const t = titleUnder(c.n); if (t === -1) continue; c.title = bare[t]; c.titleAt = t; c.style = 'bare number, title on the next line'; }
      candidates.push(c);
    } else if (BACK_MATTER[loose(s)] && apartBefore(i) && apartAfter(i)) {
      /* the title without a heading mark the line may carry already: the import's page-start and contents repairs mark
         lines before this one runs, and "# " written again made a page titled "# Preface" */
      candidates.push({ i, kind: 'matter', type: BACK_MATTER[loose(s)], title: s.replace(/^#{1,6}[ \t]+/, ''), strong: true, style: 'named page' });
    }
  }
  /* a weak shape (a bare number, "3. Title") is a chapter only where the count calls for it, or the contents page names it */
  const heads = [];
  let last = 0;
  const rejected = [];
  for (const c of candidates) {
    if (c.kind !== 'chapter') { heads.push(c); continue; }
    const inToc = tocByNumber.has(c.n) && (!c.title || loose(tocByNumber.get(c.n).title) === loose(c.title));
    const inStep = c.n === last + 1;
    if (c.strong || inStep || (inToc && c.n > last)) {
      c.confidence = (c.strong ? 1 : 0) + (inStep ? 1 : 0) + (inToc ? 1 : 0);
      heads.push(c); last = c.n;
    } else rejected.push({ at: c.i, text: bare[c.i], why: 'out of sequence and not on the contents page' });
  }
  rejected.forEach((r) => note(flagged, 'headingLikeLineLeftAsText', r));

  /* build the pieces */
  const pieces = [];
  const meta = { title: '', subtitle: '', author: '' };
  const firstHead = heads.length ? heads[0].i : N;
  // the pages before the first heading: the title page's lines, then the copyright page's
  const front = [];
  for (let i = 0; i < firstHead; i++) if (liveNow(i)) front.push(i);
  const copyrightLines = [];
  const frontRest = [];
  front.forEach((i) => {
    const s = bare[i];
    const by = s.match(/^by\s+(\S.*)$/i);
    if (isCopyrightLine(s) || (copyrightLines.length && liveNow(i - 1) && copyrightLines.includes(i - 1))) { copyrightLines.push(i); ledger[i] = { fate: 'kept', piece: 'copyright' }; }
    else if (!meta.title && shortTitle(s)) { meta.title = s; ledger[i] = { fate: 'meta', field: 'title' }; }
    else if (by && !meta.author) { meta.author = by[1].trim(); ledger[i] = { fate: 'meta', field: 'author' }; }
    else if (meta.title && !meta.subtitle && !copyrightLines.length && shortTitle(s)) { meta.subtitle = s; ledger[i] = { fate: 'meta', field: 'subtitle' }; }
    else frontRest.push(i);
  });
  if (!meta.author) { const m = copyrightLines.map((i) => bare[i]).join('\n').match(/copyright\s*(?:©|\(c\))?\s*\d{4}\s*,?\s*by\s+([^\n.;]{2,60})/i); if (m) meta.author = m[1].trim(); }
  if (meta.title) { const t = titleCase(meta.title); if (opt.headingCase === 'title' && t !== meta.title) { note(applied, 'headingCase', { from: meta.title, to: t }); meta.titleGiven = meta.title; meta.title = t; } }
  if (copyrightLines.length) {
    // a copyright page sets each fact on a line of its own: a wide gap inside a line is where two were run together
    const body = [];
    copyrightLines.forEach((i) => { const parts = text[i].replace(new RegExp(NBSP, 'g'), ' ').trim().split(/ {3,}/).map((p) => p.replace(/ {2,}/g, ' ').trim()).filter(Boolean); if (parts.length > 1) note(applied, 'copyrightLineSplit', { at: i, into: parts }); body.push(...parts); });
    pieces.push({ kind: 'front', type: 'copyright', title: 'Copyright', number: '', body, _src: copyrightLines });
  }
  if (frontRest.length) { pieces.push({ kind: 'front', type: 'preface', title: 'Front matter', number: '', body: frontRest.map((i) => bare[i]), _src: frontRest }); note(flagged, 'frontMatterUnclassified', { at: frontRest[0], lines: frontRest.length }); }

  const styles = {};
  heads.forEach((h, k) => {
    const end = k + 1 < heads.length ? heads[k + 1].i : N;
    ledger[h.i] = { fate: 'heading', kind: h.kind };
    if (h.titleAt !== undefined) ledger[h.titleAt] = { fate: 'heading', kind: h.kind, line: 'title' };
    const body = [], src = [];
    for (let i = h.i + 1; i < end; i++) {
      if (!liveNow(i) || i === h.titleAt) continue;
      if (SENTINEL_RE.test(bare[i])) { body.push(bare[i]); src.push(i); note(applied, 'importMarkerKept'); continue; }
      if (SCENE_BREAK_RE.test(bare[i])) { if (bare[i] !== '***') note(applied, 'sceneBreakNormalised', { from: bare[i] }); note(applied, 'sceneBreak'); body.push('***'); ledger[i] = { fate: 'sceneBreak' }; continue; }
      body.push(bare[i]); src.push(i);
    }
    styles[h.style] = (styles[h.style] || 0) + 1;
    let title = h.title, number = '';
    const given = { number: h.given || '', title: h.title };
    if (h.kind === 'chapter') {
      const entry = tocByNumber.get(h.n);
      if (!title && entry) { title = entry.title; note(applied, 'chapterTitleFromContents', { chapter: h.n, title }); }
      else if (title && entry && opt.titlesFromContents && loose(entry.title) === loose(title) && entry.title !== title) { note(applied, 'chapterTitleCaseFromContents', { chapter: h.n, from: title, to: entry.title }); title = entry.title; }
      else if (title && opt.headingCase === 'title' && titleCase(title) !== title) { note(applied, 'headingCase', { from: title, to: titleCase(title) }); title = titleCase(title); }
      if (title && entry && loose(entry.title) !== loose(title)) note(flagged, 'chapterTitleDiffersFromContents', { chapter: h.n, heading: title, contents: entry.title });
      number = opt.chapterNumbers === 'arabic' ? String(h.n) : h.given;
      if (number !== h.given) note(applied, 'chapterNumberNormalised', { from: h.given, to: number });
      pieces.push({ kind: 'body', type: 'chapter', title: title || 'Chapter ' + number, number, body, given, _src: src, _at: h.i, _style: h.style });
    } else if (h.kind === 'part') {
      number = opt.partNumbers === 'words' && WORD_NUMS[h.n - 1] ? WORD_NUMS[h.n - 1] : h.given;
      if (number !== h.given) note(applied, 'partNumberNormalised', { from: h.given, to: number });
      if (title && opt.headingCase === 'title' && titleCase(title) !== title) { note(applied, 'headingCase', { from: title, to: titleCase(title) }); title = titleCase(title); }
      pieces.push({ kind: 'body', type: 'part', title: title || 'Part ' + number, number, body, given, _src: src, _at: h.i, _style: h.style });
    } else {
      if (opt.headingCase === 'title' && titleCase(title) !== title) { note(applied, 'headingCase', { from: title, to: titleCase(title) }); title = titleCase(title); }
      pieces.push({ kind: MATTER_KIND[h.type] || 'back', type: h.type, title, number: '', body, given, _src: src, _at: h.i, _style: h.style });
    }
  });

  /* 8. typography, and 9. what is found and left alone */
  const dashCount = {}, quoteCount = {};
  const curly = bare.filter((s, i) => liveNow(i) && /[“”]/.test(s)).length, straight = bare.filter((s, i) => liveNow(i) && /"/.test(s)).length;
  const curlQuotes = opt.quotes && curly >= straight;
  const seenPara = new Map();
  const finalText = new Map(); // input line -> its paragraph as the book will hold it
  pieces.forEach((p) => {
    p.title = opt.dashes ? fixDashes(p.title) : p.title;
    if (curlQuotes) p.title = fixQuotes(p.title);
    p.body = p.body.map((s, k) => {
      let out = s;
      if (opt.dashes) out = fixDashes(out, dashCount);
      if (curlQuotes) out = fixQuotes(out, quoteCount);
      const at = p._src && p.type !== 'copyright' ? p._src[p.body.slice(0, k).filter((x) => x !== '***').length] : undefined;
      if (SENTINEL_RE.test(s)) { finalText.set(at, s); return s; }
      (out.match(/\[[^\]\n]{3,60}\]/g) || []).forEach((n) => note(flagged, out.trim() === n ? 'editorNoteStandingAlone' : 'editorNoteInText', { at, text: n }));
      const sents = out.split(/(?<=[.!?]["”’]?)\s+/);
      sents.forEach((a, q) => { if (q && a === sents[q - 1] && a.length > 30) note(flagged, 'sentenceRepeatedInARow', { at, text: a.slice(0, 70) }); });
      if (/^To\s.+:$/.test(out) && p.body[k + 2] && /^(?:—|--)\s*\S/.test(p.body[k + 2]) ) note(flagged, 'letterBlock', { at, text: out });
      if (/(?:https?:\/\/|www\.)\S*\.\.\S/.test(out) || /(?:https?:\/\/|www\.)\S*\s/.test(out + ' ') && /\.\.[a-z]/i.test(out)) note(flagged, 'brokenLink', { at, text: (out.match(/(?:https?:\/\/|www\.)\S+/) || [''])[0] });
      if (out.length > 120 && out !== '***') { if (seenPara.has(out)) note(flagged, 'paragraphRepeatedElsewhere', { at, firstAt: seenPara.get(out) }); else seenPara.set(out, at); }
      if (at !== undefined) finalText.set(at, out);
      return out;
    });
  });
  for (const [k, n] of Object.entries(dashCount)) note(applied, 'dash.' + k, undefined, n);
  for (const [k, n] of Object.entries(quoteCount)) note(applied, 'quote.' + k, undefined, n);
  if (opt.quotes && !curlQuotes && curly) note(flagged, 'quotesMixedMostlyStraight', { curly, straight });

  /* the contents page against the headings found */
  const chapters = pieces.filter((p) => p.type === 'chapter');
  const numbers = chapters.map((p) => numberOf(p.given.number));
  const structure = {
    parts: pieces.filter((p) => p.type === 'part').length,
    chapters: chapters.length,
    headingStyles: styles,
    indentKinds,
    runningHeaders,
    sequenceGaps: numbers.filter((n, k) => k > 0 && n !== numbers[k - 1] + 1).map((n, k) => n),
    contents: toc.found ? {
      entries: toc.entries.length,
      missingFromBook: toc.entries.filter((e) => e.number && !numbers.includes(e.number)).map((e) => e.label),
      notOnContentsPage: chapters.filter((p) => !tocByNumber.has(numberOf(p.given.number))).map((p) => p.title),
    } : null,
  };
  if (structure.sequenceGaps.length) note(flagged, 'chapterNumbersSkip', { at: structure.sequenceGaps });
  if (structure.contents && structure.contents.missingFromBook.length) note(flagged, 'contentsLineWithNoChapter', { lines: structure.contents.missingFromBook });

  structure.layout = setApart ? 'setApart' : 'asGiven';
  return { meta, pieces, report: { applied, flagged, structure }, ledger, _lines: { bare, finalText, heads, setApart, N, fix: (t) => { let o = opt.dashes ? fixDashes(t) : t; return curlQuotes ? fixQuotes(o) : o; } } };
}

/** TEXT IN, TEXT OUT — the form that drops into Beuk's import door just before parseManuscript(text, …).

   Every line the repair does not understand is handed on as it came (the import's own placeholder lines among them),
   so the parser's own rules still do what they do today: the title page, the copyright page, the contents page (left in
   place for the parser to set aside and report), named pages, sub-headings, notes, pictures.
   What changes: page headers go, wrapped lines are joined, the characters are put right, a scene break in any shape
   is "***", and each heading the repair found is written the way the parser reads a heading:
       # Part One: The Breakwater        # Chapter 3: A Missing Clearance Flag        # About the Author
   Paragraphs are parted by an empty line, except in a file whose lines are wrapped text (short lines throughout),
   where the file's own line-to-line layout is kept. */
export function repairText(text, options = {}) {
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const r = repairManuscript(lines, options);
  const { bare, finalText, heads, setApart, N, fix } = r._lines;
  const headAt = new Map(heads.map((h) => [h.i, h]));
  const titleLines = new Set(heads.filter((h) => h.titleAt !== undefined).map((h) => h.titleAt));
  const pieceAt = new Map(r.pieces.filter((p) => p._at !== undefined).map((p) => [p._at, p]));
  // one paragraph to a line, or wrapped text? (the middle length of the lines that are plain text)
  const lens = bare.filter((s, i) => r.ledger[i].fate === 'kept' && s && !SENTINEL_RE.test(s)).map((s) => s.length).sort((a, b) => a - b);
  const paragraphPerLine = setApart || (lens.length ? lens[Math.floor(lens.length / 2)] : 0) > 120;
  const out = [];
  let gap = false; // an empty line stood before this one in the file
  const put = (s) => { if (out.length) out.push(paragraphPerLine || gap ? '' : null); out.push(s); gap = false; };
  for (let i = 0; i < N; i++) {
    const l = r.ledger[i];
    if (l.fate === 'removed') { if (l.reason === 'blank' || l.reason === 'whitespaceOnly') gap = true; else if (l.reason === 'contentsHeading' || l.reason === 'contentsLine') put(bare[i].replace(/ {2,}/g, ' ')); continue; }
    if (l.fate === 'joined' || titleLines.has(i)) continue;
    if (l.fate === 'heading') {
      const p = pieceAt.get(i), h = headAt.get(i);
      if (!p || !h) continue;
      gap = true;
      if (p.type === 'chapter') put('# Chapter ' + p.number + (p.title && p.title !== 'Chapter ' + p.number ? ': ' + p.title : ''));
      else if (p.type === 'part') put('# Part ' + p.number + (p.title && p.title !== 'Part ' + p.number ? ': ' + p.title : ''));
      else put('# ' + p.title);
      gap = true;
      continue;
    }
    if (l.fate === 'sceneBreak') { gap = true; put('***'); gap = true; continue; }
    put(finalText.has(i) ? finalText.get(i) : fix(bare[i].replace(/ {2,}/g, ' ')));
  }
  return { text: out.map((s) => (s === null ? '\u0000' : s)).join('\n').replace(/\n\u0000\n/g, '\n'), report: r.report, meta: r.meta };
}

/** The pieces as plain text the present import door already reads: "# " headings, "***" breaks, blank lines between paragraphs. */
export function renderText(result) {
  const out = [];
  if (result.meta.title) out.push('# ' + result.meta.title, '');
  for (const p of result.pieces) {
    if (p.type === 'chapter') out.push('# Chapter ' + p.number + (p.title && p.title !== 'Chapter ' + p.number ? ': ' + p.title : ''), '');
    else if (p.type === 'part') out.push('# Part ' + p.number + (p.title ? ': ' + p.title : ''), '');
    else out.push('# ' + p.title, '');
    for (const line of p.body) out.push(line, '');
  }
  return out.join('\n');
}
