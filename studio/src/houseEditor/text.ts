/* Beuk's own editor: how she reads a chapter's text. Plain rules, no model and no key; nothing here sends anything
   anywhere. (The key-based writing tools are BYOK, a different feature whose code kept this editor's public name, so
   the name is not used here. Neither imports the other.)

   Every offset is an offset in the section's stored text (its book-format `content`), so a flag can be selected in the
   chapter with the Covenant's own jump (covJump). Markup is therefore blanked in place, never removed. */

export type Section = { id: string; label: string; content: string };
export type Span = { s: number; e: number };
export type Sentence = Span & { spoken: boolean };
export type Token = Span & { low: string; cap: boolean; proper: boolean };
export type Paragraph = Span & { quotes: Span[]; sentences: Sentence[] };
export type Read = { sec: Section; index: number; text: string; paragraphs: Paragraph[] };

const blank = (m: string): string => m.replace(/[^\n]/g, ' ');

/** The text with its markup blanked and its apostrophes made plain; the same length, so offsets still hold. */
export function mask(raw: string): string {
  return raw
    .replace(/^[ \t]*(?::::|#{1,6}[ \t])[^\n]*$/gm, blank) // container marks, and headings: not prose
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, blank)
    .replace(/\[\^[^\]\n]*\]:?/g, blank)
    .replace(/\]\([^)\n]*\)/g, blank)
    .replace(/<\/?[a-zA-Z][^>\n]*>/g, blank)
    .replace(/[#>*_[\]^~`\\]/g, ' ')
    .replace(/(\p{L})\u2019(?=\p{L})/gu, "$1'");
}

type QuoteStyle = 'double' | 'single';

/** British books quote with single marks. The whole book decides, so one odd chapter does not. */
export function quoteStyle(texts: string[]): QuoteStyle {
  let dbl = 0, sgl = 0;
  for (const t of texts) {
    dbl += (t.match(/[\u201c"]/g) ?? []).length;
    sgl += (t.match(/(?:^|[\s\u2014(])\u2018(?=\p{L})/gmu) ?? []).length;
  }
  return sgl > dbl ? 'single' : 'double';
}

/** Spoken passages of one paragraph, marks included. One left open runs to the paragraph's end (speech carried on). */
function quotesIn(text: string, s: number, e: number, style: QuoteStyle): Span[] {
  const out: Span[] = [];
  let from = -1;
  for (let i = s; i < e; i++) {
    const ch = text[i]!;
    if (style === 'double') {
      if (ch === '\u201c' || (ch === '"' && from < 0)) {
        if (from < 0) from = i;
      } else if ((ch === '\u201d' || ch === '"') && from >= 0) {
        out.push({ s: from, e: i + 1 });
        from = -1;
      }
    } else if (ch === '\u2018' && from < 0) from = i;
    else if (ch === '\u2019' && from >= 0 && /[.,?!\u2014\u2026-]/.test(text[i - 1] ?? '')) {
      out.push({ s: from, e: i + 1 });
      from = -1;
    }
  }
  if (from >= 0) out.push({ s: from, e });
  return out;
}

const ABBREVIATION = /\b(?:Mr|Mrs|Ms|Dr|St|Prof|Capt|Sgt|Lt|Col|Gen|Rev|Jr|Sr|No|vs|etc)\.$/;

function sentencesIn(text: string, s: number, e: number, quotes: Span[]): Sentence[] {
  const out: Sentence[] = [];
  const push = (a: number, b: number) => {
    while (a < b && /\s/.test(text[a]!)) a++;
    while (b > a && /\s/.test(text[b - 1]!)) b--;
    if (b > a) out.push({ s: a, e: b, spoken: quotes.some((q) => a >= q.s && a < q.e) });
  };
  const chunk = text.slice(s, e);
  const re = /[.!?\u2026]+["\u201d\u2019)]*(?=\s+["\u201c\u2018(]?[\p{Lu}\d])/gu;
  let from = 0;
  for (let m = re.exec(chunk); m; m = re.exec(chunk)) {
    const end = m.index + m[0].length;
    if (ABBREVIATION.test(chunk.slice(from, end))) continue;
    push(s + from, s + end);
    from = end;
  }
  push(s + from, e);
  return out;
}

export function readSections(sections: Section[]): Read[] {
  const texts = sections.map((x) => mask(x.content));
  const style = quoteStyle(texts);
  return sections.map((sec, index) => {
    const text = texts[index]!;
    const paragraphs: Paragraph[] = [];
    const re = /[^\n]+/g;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!/\p{L}/u.test(m[0])) continue;
      const s = m.index, e = s + m[0].length;
      const quotes = quotesIn(text, s, e, style);
      paragraphs.push({ s, e, quotes, sentences: sentencesIn(text, s, e, quotes) });
    }
    return { sec, index, text, paragraphs };
  });
}

/** The words of a stretch of masked text. `cap`: written with a capital; `proper`: where a sentence does not ask for it. */
export function tokens(text: string, s: number, e: number): Token[] {
  const out: Token[] = [];
  const re = /\p{L}[\p{L}\p{M}]*(?:'\p{L}+)*/gu;
  const chunk = text.slice(s, e);
  for (let m = re.exec(chunk); m; m = re.exec(chunk)) {
    const w = m[0], cap = /^\p{Lu}/u.test(w) && !/^I(?:'|$)/.test(w);
    out.push({ s: s + m.index, e: s + m.index + w.length, low: w.toLowerCase(), cap, proper: cap && out.length > 0 });
  }
  return out;
}

/** The narration of a paragraph: the paragraph with its speech blanked, the same length. */
export function narration(read: Read, p: Paragraph): string {
  let t = read.text.slice(p.s, p.e);
  for (const q of p.quotes) t = t.slice(0, q.s - p.s) + ' '.repeat(q.e - q.s) + t.slice(q.e - p.s);
  return t;
}
