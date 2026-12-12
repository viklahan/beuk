import { beforeAll, describe, expect, it } from 'vitest';
import { loadClosure, stateFromBook, type Closure } from '../src/closure/index';
import { autoFormatText } from '../src/editor/tools';
import { DASHES, LETTERS, MARKS, QUOTES, type CharItem } from '../src/editor/specialChars';

/* BEUK:charpalette — what Auto-Format (1.0's beautifyText and curlify, unchanged by the palette) does to the characters
   the palette inserts, in every book language 1.0 knows. Pinned as observed on 2026-12-02, so a change to either side
   shows here:

   - Every character, quotes included, is left exactly as it is inside a line: between spaces, at a word's start, at a
     word's end. A quote inserted from the palette is "forced": Auto-Format does not turn it into another quote.
   - The one exception inside a line: the right single quote (’, the apostrophe) between two letters or digits. 1.0's
     curlify reads it as an apostrophe and writes the book language's own closing single quote there: ‘ (U+2018) in
     German, Czech, Bulgarian and Serbian, “ (U+201C) in Russian and Ukrainian, 』 (U+300F) in Japanese. Every other
     language keeps ’.
   - The four spaces (no-break, narrow no-break, thin, hair) are taken away at the start and at the end of a paragraph,
     as Auto-Format trims every paragraph's edges; inside a line they stay.

   The characters are built from the palette's own list (specialChars.ts), so this file holds no invisible character. */

let C: Closure;
beforeAll(async () => {
  C = await loadClosure();
});

const ALL: CharItem[] = [...DASHES, ...MARKS, ...QUOTES, ...LETTERS.flatMap((l) => [l.lower, l.upper])];
const SPACES = new Set(DASHES.filter((d) => d.label).map((d) => d.ch));
const RSQ = String.fromCodePoint(0x2019);
/** The book languages whose Auto-Format rewrites ’ between two word characters, and what it writes there. */
const APOSTROPHE_REWRITTEN: Record<string, string> = {
  de: String.fromCodePoint(0x2018),
  cs: String.fromCodePoint(0x2018),
  bg: String.fromCodePoint(0x2018),
  sr: String.fromCodePoint(0x2018),
  ru: String.fromCodePoint(0x201c),
  uk: String.fromCodePoint(0x201c),
  ja: String.fromCodePoint(0x300f),
};
const af = (text: string, language: string) => {
  stateFromBook(C, { meta: { title: 'x', language }, sections: [] } as never);
  return autoFormatText(C.api, text);
};
const langs = () => Object.keys(C.api.LANG_PACKS as Record<string, unknown>);

describe('Auto-Format and the palette’s characters', () => {
  it('there are the 45 book languages and the 80 characters this file speaks of', () => {
    expect(langs()).toHaveLength(45);
    expect(ALL).toHaveLength(80);
    expect(SPACES.size).toBe(4);
  });

  it('inside a line every character stays exactly as inserted, in every book language (quotes are not turned back)', () => {
    for (const lang of langs()) {
      for (const it of ALL) {
        for (const tpl of ['Ab X cd.', 'Ab cdX ef.', 'Ab Xcd ef.']) {
          const t = tpl.replace('X', it.ch);
          expect(af(t, lang), `${lang} ${it.name} in ${tpl}`).toBe(t);
        }
      }
    }
  });

  it('between two word characters too, but for ’ in seven languages, where 1.0 writes the language’s closing single quote', () => {
    for (const lang of langs()) {
      for (const it of ALL) {
        for (const tpl of ['abXcd ef.', 'Ab 10X5 cd.']) {
          const t = tpl.replace('X', it.ch);
          const want = it.ch === RSQ && APOSTROPHE_REWRITTEN[lang] ? tpl.replace('X', APOSTROPHE_REWRITTEN[lang]!) : t;
          expect(af(t, lang), `${lang} ${it.name} in ${tpl}`).toBe(want);
        }
      }
    }
  });

  it('a space at a paragraph’s start or end is taken away (Auto-Format trims the edges); inside a line it stays', () => {
    for (const lang of ['en', 'fr', 'de', 'ar', 'hi', 'ja']) {
      for (const sp of SPACES) {
        expect(af(sp + 'ab cd.', lang), `${lang} start`).toBe('ab cd.');
        expect(af('Ab cd ' + sp + '\n\nNext.', lang), `${lang} end of a paragraph`).toBe('Ab cd\n\nNext.');
        expect(af('Ab cd' + sp, lang), `${lang} end of the text`).toBe('Ab cd');
        expect(af('10' + sp + 'km and 5' + sp + '%', lang), `${lang} inside`).toBe('10' + sp + 'km and 5' + sp + '%');
      }
    }
  });

  it('a whole line of palette quotes, French guillemets with their narrow no-break spaces, comes back unchanged (fr)', () => {
    const nn = DASHES.find((d) => d.name === 'cp.c.nnbsp')!.ch;
    const ch = (n: number) => String.fromCodePoint(n);
    const t = 'Il dit ' + ch(0xab) + nn + 'oui' + nn + ch(0xbb) + ', puis ' + ch(0x2039) + 'non' + ch(0x203a) + ' et ' + ch(0x201e) + 'ja' + ch(0x201c) + '.';
    expect(af(t, 'fr')).toBe(t);
  });
});
