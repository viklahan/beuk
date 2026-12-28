/* A section's text cut into paragraphs, and each paragraph into what is spoken and what is told. Pure: every offset is an
   offset in the section's own text, so the pieces always join back into it. */

export type Span = { s: number; e: number };
/** One stretch between quotation marks, marks included. `a`..`b` is what stands inside them. */
export type Speech = Span & {
  a: number;
  b: number;
  /** No closing mark: the speech runs on into the next paragraph, or the mark was forgotten. */
  open: boolean;
  /** It carries on the speech of the paragraph before. */
  carried: boolean;
};
export type ParaKind = 'prose' | 'heading' | 'break' | 'letter';
export type Para = Span & { kind: ParaKind; speech: Speech[]; /** The block it stands in (blank lines part blocks). */ block: number };
export type Page = {
  text: string;
  /** The same length as `text`: markup blanked, apostrophes made plain. */
  plain: string;
  paras: Para[];
};

export type Quotes = { double: boolean; single: boolean; angle: boolean; dash: boolean };

const blank = (m: string): string => m.replace(/[^\n\r]/g, ' ');

/** The text with its markup blanked and its apostrophes made plain; the same length, so offsets still hold. */
export function plainText(raw: string): string {
  return raw
    .replace(/^[ \t]*:::[^\n]*$/gm, blank)
    .replace(/^[ \t]*(?:#{1,6}(?=[ \t])|>)/gm, blank)
    .replace(/!?\[(?:\^[^\]\n]*\]:?|[^\]\n]*\](?=\())/g, (m) => (m.startsWith('![') || m.startsWith('[^') ? blank(m) : ' ' + m.slice(1, -1) + ' '))
    .replace(/(?<=[\] ])\((?:https?:|\/|#|data:)[^)\n]*\)/g, blank)
    .replace(/<\/?[a-zA-Z][^>\n]*>/g, blank)
    .replace(/[*_~`\\]/g, ' ')
    .replace(/(\p{L})\u2019(?=\p{L})/gu, "$1'");
}

const count = (t: string, re: RegExp): number => (t.match(re) ?? []).length;

/** Which marks this book speaks in. The whole book decides, so one odd chapter does not. */
export function quoteMarks(texts: string[]): Quotes {
  let dbl = 0, curly = 0, straight = 0, angle = 0, dash = 0;
  for (const t of texts) {
    dbl += count(t, /[\u201c\u201e]/g) + count(t, /"/g) / 2;
    curly += count(t, /(?:^|[\s\u2014(])\u2018(?=[\p{L}\d\u2026.\u2014])/gmu);
    straight += count(t, /(?:^|[\s\u2014(])'(?=\p{L}(?:[^'\n]|(?<=\p{L})'(?=\p{L})|(?<=s)'(?= \p{Ll}))*[.,!?\u2014\u2026-]'(?:\s|$))/gmu);
    angle += count(t, /[\u00ab\u203a]/g);
    dash += count(t, /^[ \t]*(?:\u2014|\u2013|\u2015|--)[ \t]?(?=[\p{Lu}\d\u00bf\u00a1\u2026.])/gmu);
  }
  const single = curly + straight;
  return {
    double: dbl > 0 && dbl * 4 >= single / 2,
    single: single > 0 && single > dbl,
    angle: angle > 0,
    dash: dash >= 2 && dash * 4 > dbl + single + angle,
  };
}

/** Words that lose their first letters, so the mark before them opens nothing. */
const ELIDED = /^['\u2018](?:tis|twas|twere|twill|twould|em|cause|cos|coz|til|till|bout|round|n|un|im|er|ere|ere's|e|is|ow|ave|ad|ouse|and|nother|cept|fraid|neath|gainst|tisn't|twasn't|s|d|ll|re|ve|[0-9]0s)(?![\p{L}'])/iu;

function speechIn(t: string, s: number, e: number, q: Quotes, inside: '' | 'd' | 's' | 'a'): { speech: Speech[]; still: '' | 'd' | 's' | 'a' } {
  const nesting = scan(t, s, e, q, inside, true);
  // A mark that never closed though its nested one did: read again as plain on and off, which fits a forgotten mark better.
  if (!nesting.still || !nesting.deep) return nesting;
  const flat = scan(t, s, e, q, inside, false);
  return flat.still ? nesting : flat;
}

function scan(t: string, s: number, e: number, q: Quotes, inside: '' | 'd' | 's' | 'a', nest: boolean): { speech: Speech[]; still: '' | 'd' | 's' | 'a'; deep: boolean } {
  const out: Speech[] = [];
  let from = inside ? s : -1, kind = inside, carried = !!inside, depth = inside ? 1 : 0, deep = false;
  const shut = (end: number, open: boolean, markLen: number): void => {
    if (end > from) out.push({ s: from, e: end, a: carried ? from : Math.min(from + 1, end), b: open ? end : end - markLen, open, carried });
    from = -1; kind = ''; carried = false; depth = 0;
  };
  const begin = (i: number, k: 'd' | 's' | 'a'): void => { from = i; kind = k; depth = 1; };
  /** A closing mark whose opening one is missing (it stood before a verse, or was never set). */
  const stray = (i: number): void => { if (i > s) out.push({ s, e: i + 1, a: s, b: i, open: false, carried: false }); };
  for (let i = s; i < e; i++) {
    const ch = t[i]!;
    if (ch === '"') {
      if (kind === 's' || kind === 'a') continue;
      const before = i > s ? t[i - 1]! : ' ', after = i + 1 < e ? t[i + 1]! : ' ';
      const opens = /[\s([\u2014\u2013-]/.test(before) && /\S/.test(after);
      const closes = /\S/.test(before) && /[\s.,;:!?)\]\u2014\u2013'-]/.test(after);
      if (from < 0 && !out.length && closes && !opens) stray(i);
      else if (from < 0) begin(i, 'd');
      else if (nest && opens && !closes) { depth++; deep = true; }
      else if (--depth <= 0) shut(i + 1, false, 1);
    } else if (ch === '\u201c' || ch === '\u201e') {
      if (from < 0) begin(i, 'd');
      else if (kind === 'd' && nest) { depth++; deep = true; }
    } else if (ch === '\u201d') {
      if (from < 0 && !out.length) stray(i);
      else if (kind === 'd' && --depth <= 0) shut(i + 1, false, 1);
    } else if ((ch === '\u00ab' || ch === '\u00bb') && q.angle) {
      // Both ways round: French sets them pointing out, German pointing in.
      if (from < 0) begin(i, 'a');
      else if (kind === 'a') {
        const opener = t[from]!;
        if (ch === opener && from !== i) { depth++; deep = true; } else if (--depth <= 0) shut(i + 1, false, 1);
      }
    } else if (q.single && (ch === '\u2018' || ch === "'" || ch === '\u2019')) {
      const before = i > s ? t[i - 1]! : ' ', after = i + 1 < e ? t[i + 1]! : ' ';
      if (from < 0) {
        if (ch !== '\u2019' && /[\s([\u2014\u2013-]/.test(before) && /\S/.test(after) && !(ELIDED.test(t.slice(i, i + 12)) && !closesSoon(t, i + 1, e))) begin(i, 's');
      } else if (kind === 's' && ch !== '\u2018' && !/[\p{L}\d]/u.test(after)) {
        if (/[.,;:!?\u2014\u2013\u2026)"\u201d-]/.test(before)) shut(i + 1, false, 1);
        // After a letter it may be a possessive (the boys' room): it closes only when no better mark follows.
        else if (/\S/.test(before) && !betterClose(t, i + 1, e)) shut(i + 1, false, 1);
      }
    }
  }
  const still = from >= 0 ? kind : '';
  if (from >= 0) shut(e, true, 0);
  return { speech: out, still, deep };
}

/** Is there a mark further on that closes a speech for certain (after a stop), before another one opens? */
function betterClose(t: string, i: number, e: number): boolean {
  const rest = t.slice(i, e);
  const close = /[.,;:!?\u2014\u2013\u2026-]['\u2019](?![\p{L}\d])/u.exec(rest);
  if (!close) return false;
  const open = /[\s(\u2014]['\u2018](?=\p{L})/u.exec(rest);
  return !open || open.index > close.index;
}
const closesSoon = (t: string, i: number, e: number): boolean => /^[^'\u2018\u2019]{0,300}(?:(?<=\p{L})['\u2019]\p{L}[^'\u2018\u2019]{0,300})*[.,!?\u2014\u2026-]['\u2019](?![\p{L}\d])/u.test(t.slice(i, e));

/** The verbs that end a speech opened with a dash: —Come in, said Anna. */
const DASH_TAG = /[,.!?\u2026]\s+(?=(?:he|she|I|they|we)\s+(?:said|asked|replied|answered|cried|whispered|shouted|thought|added|murmured|muttered|called|told)\b|(?:said|asked|replied|answered|cried|whispered|shouted|added|murmured|muttered|called)\s)/u;

function dashSpeech(t: string, p: Span): Speech[] {
  const m = /^\s*(?:\u2014|\u2013|\u2015|--)[ \t]?(?=\S)/.exec(t.slice(p.s, p.e));
  if (!m) return [];
  const s = p.s + m[0].search(/\S/), a = p.s + m[0].length;
  const body = t.slice(a, p.e);
  // —Yes —said Anna—. Come in. / —Yes, said Anna.
  const second = /\s(?:\u2014|\u2013|\u2015|--)(?=\p{Ll})/u.exec(body);
  const tag = DASH_TAG.exec(body);
  const cut = second && (!tag || second.index < tag.index) ? second.index : tag ? tag.index + 1 : -1;
  if (cut < 0) return [{ s, e: p.e, a, b: p.e, open: false, carried: false }];
  const out: Speech[] = [{ s, e: a + cut, a, b: a + cut, open: false, carried: false }];
  if (second && cut === second.index) {
    const back = /(?:\u2014|\u2013|\u2015|--)[.,;:!?]?\s+(?=\S)/u.exec(body.slice(cut + 3));
    if (back) {
      const from = a + cut + 3 + back.index + back[0].length;
      if (from < p.e) out.push({ s: from, e: p.e, a: from, b: p.e, open: false, carried: false });
    }
  }
  return out;
}

const ROMAN = /^(?=[IVXLCDM])M{0,3}(?:CM|CD|D?C{0,3})(?:XC|XL|L?X{0,3})(?:IX|IV|V?I{0,3})\.?$/;
const BREAK = /^[\s*#\-_~=\u2013\u2014\u2022\u00b7.\u2042\u2766\u2767\u273b\u2726]+$/;
const HEAD_WORD = /^(?:chapter|part|book|section|volume|act|scene|prologue|epilogue|introduction|preface|foreword|afterword|interlude|contents)\b/i;
export const isRoman = (w: string): boolean => ROMAN.test(w) && w.replace('.', '') !== '';

/** Is this block a heading: marked as one, a chapter word, a bare number, or a short line all in capitals? */
export function isHeading(raw: string, first: boolean): boolean {
  const t = raw.trim();
  if (/^#{1,6}\s/.test(t)) return true;
  if (t.length > 90 || /["\u201c\u201d\u00ab]/.test(t)) return false;
  const line = t.split(/\r?\n/)[0]!.trim();
  if (HEAD_WORD.test(line) && line.length < 60 && /^\S+(?:\s+(?:[IVXLCDM]+|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty\S*|thirty\S*|forty\S*|fifty\S*)\b|\s*$|\s*[:.\u2014-])/i.test(line)) return true;
  if (/^(?:\d{1,3}|[IVXLCDM]{1,8})\.?$/.test(line) && (line.replace('.', '').length > 1 || /^\d|^[IVX]\.?$/.test(line))) return line !== 'I.' || t === line;
  if (/\p{Lu}{2}/u.test(t) && !/\p{Ll}/u.test(t) && t.split(/\s+/).length <= 10 && !/[!?,]$/.test(t)) return true;
  return first && t.length < 60 && !/[.!?,;:\u2026]$/.test(t) && /^\p{Lu}/u.test(t) && !/\n/.test(t);
}

const LETTER_OPEN = /^\s*(?:my\s+)?(?:dear(?:est)?|dearest|darling|beloved)\s+[^\n.!?"]{1,50}?\s*[,:\u2014-]/i;
const LETTER_CLOSE = /(?:^|[\n.,]\s*)(?:yours?(?:\s+(?:ever|truly|sincerely|faithfully|affectionately|always|respectfully|etc\.?|obediently))?|(?:sincerely|respectfully|faithfully|affectionately|truly)(?:\s+yours)?|(?:with\s+)?(?:all\s+my\s+|much\s+|lots\s+of\s+)?love|(?:kind|best|warm)?\s*(?:regards|wishes)|ever\s+yours|your\s+(?:loving|affectionate|devoted|obedient|humble)\s[^\n]{0,40})\s*[,.\n\u2014-]/i;
export const letterOpens = (t: string): boolean => LETTER_OPEN.test(t);
export const letterCloses = (t: string): boolean => LETTER_CLOSE.test(t);

/** Do single line ends inside a block only wrap the line (as in a plain text file), or does each start a paragraph? */
function hardWrapped(text: string): boolean {
  let n = 0, stops = 0, longest = 0, total = 0;
  const all = text.split('\n').map((l) => l.trimEnd());
  for (let i = 0; i + 1 < all.length; i++) {
    const line = all[i]!;
    if (!line || !all[i + 1]) continue;
    n++;
    total += line.length;
    if (line.length > longest) longest = line.length;
    if (/[.!?\u2026:"'\u201d\u2019]$/.test(line)) stops++;
    if (n > 4000) break;
  }
  return n > 0 && longest <= 120 && total / n > 40 && stops / n < 0.45;
}

const FENCE = /^[ \t]*:::[ \t]*([\w-]*)/;

/** Cut a section's text into paragraphs, headings, breaks and letters, with the speech of each. */
export function readPage(text: string, marks: Quotes): Page {
  const plain = plainText(text);
  const paras: Para[] = [];
  const wrapped = hardWrapped(text);
  const blocks: Span[] = [];
  let at = 0;
  for (const m of text.matchAll(/\n[ \t\r]*(?:\n[ \t\r]*)+/g)) {
    if (m.index > at) blocks.push({ s: at, e: m.index });
    at = m.index + m[0].length;
  }
  if (at < text.length) blocks.push({ s: at, e: text.length });

  let fenced = '', any = false, still: '' | 'd' | 's' | 'a' = '';
  blocks.forEach((blk, block) => {
    const parts: Span[] = [];
    if (wrapped) {
      // A wrapped file may still start a paragraph by setting its first line in.
      let s = blk.s;
      const b = text.slice(blk.s, blk.e);
      if (!/^[ \t]/.test(b) || /\n\S/.test(b)) for (const m of b.matchAll(/\n(?=(?:[ ]{2,8}|\t)["'\u201c\u2018\p{Lu}])/gu)) { parts.push({ s, e: blk.s + m.index }); s = blk.s + m.index + 1; }
      parts.push({ s, e: blk.e });
    } else {
      let s = blk.s;
      for (let i = text.indexOf('\n', s); i >= 0 && i < blk.e; i = text.indexOf('\n', s)) { parts.push({ s, e: i }); s = i + 1; }
      parts.push({ s, e: blk.e });
    }
    parts.forEach((part, nth) => {
      let { s, e } = part;
      while (s < e && /\s/.test(text[s]!)) s++;
      while (e > s && /\s/.test(text[e - 1]!)) e--;
      if (e <= s) return;
      const raw = text.slice(s, e);
      const fence = FENCE.exec(raw);
      if (fence) {
        if (fence[1]) fenced = fence[1].toLowerCase();
        else if (raw.trim() === ':::') fenced = '';
      }
      if (nth === 0) still = '';
      if (BREAK.test(raw) || (fence && !/\n/.test(raw))) { paras.push({ s, e, kind: 'break', speech: [], block }); still = ''; return; }
      const shown = /^(?:letter|email|message|note|telegram|diary)$/.test(fenced);
      if (!shown && isHeading(raw, !any)) { paras.push({ s, e, kind: 'heading', speech: [], block }); any = true; still = ''; return; }
      any = true;
      const p: Para = { s, e, kind: shown ? 'letter' : 'prose', speech: [], block };
      if (!shown) {
        const opensAnew = /^\s*["\u201c\u2018'\u00ab]/.test(plain.slice(s, e));
        const dash = marks.dash ? dashSpeech(plain, p) : [];
        if (dash.length) { p.speech = dash; still = ''; } else {
          const r = speechIn(plain, s, e, marks, opensAnew ? '' : still);
          p.speech = r.speech;
          still = r.still;
        }
      }
      paras.push(p);
      if (fenced && /\n[ \t]*:::[ \t]*$/.test(raw)) fenced = '';
    });
  });
  joinSpeeches(plain, paras);
  findLetters(plain, paras);
  return { text, plain, paras };
}

/** A speech left open is carried on when the next paragraph opens with a mark of its own (the printer's rule). */
function joinSpeeches(t: string, paras: Para[]): void {
  for (let i = 1; i < paras.length; i++) {
    const p = paras[i]!, was = paras[i - 1]!;
    const last = was.speech[was.speech.length - 1], first = p.speech[0];
    if (!last?.open || last.e !== was.e || !first || first.carried) continue;
    if (t.slice(p.s, first.s).trim() === '') first.carried = true;
  }
}

/** A letter set out in the text with no marks round it: from "Dear …," to its closing words. */
function findLetters(t: string, paras: Para[]): void {
  for (let i = 0; i < paras.length; i++) {
    const p = paras[i]!;
    if (p.kind !== 'prose' || p.speech.length || !letterOpens(t.slice(p.s, p.e))) continue;
    let end = -1;
    for (let j = i; j < Math.min(paras.length, i + 40); j++) {
      const q = paras[j]!;
      if (q.kind !== 'prose') break;
      if (letterCloses(t.slice(q.s, q.e) + '\n')) { end = j; break; }
    }
    if (end < 0) continue;
    // The signature may stand on a line of its own.
    const sign = paras[end + 1];
    if (sign?.kind === 'prose' && !sign.speech.length && sign.e - sign.s < 40 && /^[\s\u2014-]*\p{Lu}[\p{L}. ]*\.?$/u.test(t.slice(sign.s, sign.e))) end++;
    for (let j = i; j <= end; j++) { paras[j]!.kind = 'letter'; paras[j]!.speech = []; }
    i = end;
  }
}
