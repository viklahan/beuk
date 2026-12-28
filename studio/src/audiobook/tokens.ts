import type { Page } from './page';

/* The words of a page, with where each one stands. */

export type Tok = {
  s: number;
  e: number;
  /** The word as written, without a possessive ending. */
  w: string;
  low: string;
  cap: boolean;
  word: boolean;
  /** Written with 's. */
  poss: boolean;
  /** The first word of a sentence, where a capital says nothing. */
  first: boolean;
  para: number;
  /** The speech of the paragraph it stands in, or -1 for what is told. */
  sp: number;
};

const TOKEN = /(?:Mr|Mrs|Ms|Dr|St|Prof|Capt|Sgt|Lt|Col|Gen|Rev|Mme|Mlle|Messrs|Jr|Sr|M)\.(?=\s)|\p{L}[\p{L}\p{M}]*(?:['-]\p{L}[\p{L}\p{M}]*)*|\d[\d.,:]*\d|\d|-{2,}|\.{2,}|\S/gu;
const STOP = /^(?:[.!?\u2026:]|\.{2,})$/;

export function tokensOf(page: Page): { toks: Tok[]; /** First token of each paragraph, and one past the last. */ start: number[] } {
  const toks: Tok[] = [], start: number[] = [];
  page.paras.forEach((p, para) => {
    start.push(toks.length);
    const chunk = page.plain.slice(p.s, p.e);
    let sp = 0, first = true, was = -1;
    TOKEN.lastIndex = 0;
    for (let m = TOKEN.exec(chunk); m; m = TOKEN.exec(chunk)) {
      const s = p.s + m.index, e = s + m[0].length;
      while (sp < p.speech.length && s >= p.speech[sp]!.e) sp++;
      const at = sp < p.speech.length && s >= p.speech[sp]!.s ? sp : -1;
      if (at !== was) { if (at >= 0) first = true; was = at; }
      let w = m[0];
      const word = /^\p{L}/u.test(w);
      let poss = false;
      if (word) {
        const q = /'s$/i.exec(w);
        if (q && w.length > 3 && !/^(?:it|that|there|here|what|who|he|she|let|where|how)'s$/i.test(w)) { w = w.slice(0, -2); poss = true; }
        // A lost apostrophe leaves the ending standing alone: "Marsh s coat".
        if (w === 's' && toks.length && toks[toks.length - 1]!.cap && toks[toks.length - 1]!.para === para) { toks[toks.length - 1]!.poss = true; continue; }
        if (!poss && chunk[m.index + w.length] === "'" && /s$/.test(w) && /^\p{Lu}/u.test(w) && /^'\s+\p{Ll}/u.test(chunk.slice(m.index + w.length, m.index + w.length + 4))) poss = true;
      }
      toks.push({ s, e, w, low: w.toLowerCase(), cap: word && /^\p{Lu}/u.test(w), word, poss, first: word && first, para, sp: at });
      if (word) first = false;
      else if (STOP.test(w)) first = true;
    }
  });
  start.push(toks.length);
  return { toks, start };
}
