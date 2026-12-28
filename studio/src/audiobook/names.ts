/* How names are said. The writer's own guide (the audio script's pronunciation guide, one list for both) comes first;
   then the names the voices are known to say wrong as they are written, each with a spelling they say right. */
import { TRICKY } from './tricky';

export type Say = { word: string; as: string };

const ALPHA = '[\\p{L}\\p{M}]', escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const isName = (w: string): boolean => /^\p{Lu}/u.test(w), caps = (w: string): boolean => w === w.toUpperCase() && w !== w.toLowerCase();
/** Without its accents: "Inés" is said as "Ines" is. */
const bare = (w: string): string => w.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');

/** A guide is written for people (“shi-VAWN”); the voices read it best as one plain word: “Shivawn”. */
export function forVoice(as: string): string {
  return as.replace(/^["“”'‘’]+|["“”'‘’]+$/g, '').split(/\s+/).map((w) => {
    if (!/\p{Ll}/u.test(w) && !w.includes('-')) return w;
    const one = w.replace(/(?<=\p{L})[-·‧](?=\p{L})/gu, '').toLowerCase();
    return isName(w) || w.includes('-') ? one.charAt(0).toUpperCase() + one.slice(1) : one;
  }).join(' ');
}

/** The spelling Beuk itself knows for a name, if the voices need one. (“XI” is a number, not Xi.) */
export const knownSay = (word: string): string | undefined => TRICKY[word] ?? TRICKY[bare(word)] ?? (caps(word) && word.length > 3 ? TRICKY[word.charAt(0) + bare(word).slice(1).toLowerCase()] : undefined);

/** Says a text as the guide and Beuk's own list have it: whole words, in one pass, so that no spelling is respelled. A
 *  name stands for itself and its capitals only: a guide for “May” leaves “may” alone. */
export function sayer(says: readonly Say[]): (text: string) => string {
  const own = new Map(says.map((s) => [s.word, forVoice(s.as)])), low = new Map(says.map((s) => [s.word.toLowerCase(), s]));
  // (what holds more than letters, "Jean-Luc", "St. John", is looked for whole, the longest first)
  const whole = [...says.map((s) => s.word), ...Object.keys(TRICKY)].filter((w) => !/^[\p{L}\p{M}]+$/u.test(w)).sort((a, b) => b.length - a.length).map(escape);
  const re = new RegExp(`(?<!${ALPHA})(?:${[...whole, `${ALPHA}+`].join('|')})(?!${ALPHA})`, 'giu');
  return (text) => text.replace(re, (w) => {
    const g = low.get(w.toLowerCase());
    if (own.has(w)) return own.get(w)!;
    if (g && (!isName(g.word) || caps(w))) return forVoice(g.as);
    return knownSay(w) ?? w;
  });
}
