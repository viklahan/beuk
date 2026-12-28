import { SAY } from './words';
import type { Book, Read } from './people';

/* Who tells the story. In a book told by "I", that person's own speeches are the narrator's: the same voice says both. */

export type Teller = {
  /** For each section: the person who says "I" in the telling, or -1 when nobody does. 0 is the narrator. */
  of: number[];
  /** The names others call the narrator by, when the narrator is one person all through. */
  names: string[];
};

const HEAD = /^(?:chapter|part|book|section|[ivxlc]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|\w+teen|twenty\S*|thirty\S*|forty\S*|fifty\S*)$/;

/** Thoughts in slanting letters, or tagged "she thought": their "I" is not the teller's. */
function thoughts(r: Read): [number, number][] {
  const out: [number, number][] = [], { text, plain } = r.page;
  for (const m of text.matchAll(/(?<![\p{L}*_\\])([*_])(?![\s*_])[^*_\n]{3,400}?\1(?![\p{L}*_])/gu)) out.push([m.index, m.index + m[0].length]);
  // From the rare words outwards: asking at every letter whether a thought begins there is slow.
  for (const m of plain.matchAll(/[,?!\u2026\u2014] (?:(?:he|she|\p{Lu}\p{L}+) (?:thought|wondered)|(?:thought|wondered) (?:he|she|\p{Lu}\p{L}+))(?![\p{L}'])[^.!?\n]*/gu)) {
    let a = m.index;
    while (a > 0 && !/[.!?\n\u2026]/.test(plain[a - 1]!)) a--;
    const b = m.index + m[0].length;
    if (!/ I (?:thought|wondered)/.test(plain.slice(a, b))) out.push([a, b]);
  }
  return out;
}

export function tellerOf(book: Book): Teller {
  const { reads, people } = book;
  const of = reads.map((r) => {
    let me = 0, words = 0, says = 0;
    const inner = thoughts(r);
    r.toks.forEach((t, i) => {
      if (t.sp >= 0 || !t.word || r.page.paras[t.para]!.kind !== 'prose') return;
      words++;
      if (inner.some(([a, b]) => t.s >= a && t.s < b)) return;
      if (t.w === 'I' || /^(?:my|me|i'[a-z]+|myself)$/.test(t.low)) {
        me++;
        const n = r.toks[i + 1], p = r.toks[i - 1];
        if (t.w === 'I' && ((n && n.sp < 0 && SAY.has(n.low)) || (p && p.sp < 0 && SAY.has(p.low) && !/^(?:thought|think)$/.test(p.low)))) says++;
      }
    });
    if (!words) return -1;
    const rate = me / words;
    return (rate > 0.02 && me >= 2) || (rate > 0.006 && says >= 2) ? 0 : -1;
  });
  const told = of.filter((x) => x === 0).length;
  // One "I" in a book told from outside is the author clearing their throat.
  if (told && told * 4 < of.length && of.length > 4) return { of: of.map(() => -1), names: [] };
  if (!told) return { of, names: [] };

  // Chapters headed with a name, each told by its own "I".
  const byHead = reads.map((r, i) => {
    if (of[i] !== 0) return -1;
    const heads = [r.title, ...r.page.paras.slice(0, 3).filter((p) => p.kind === 'heading').map((p) => r.page.plain.slice(p.s, p.e))]
      .map((h) => (h.toLowerCase().match(/[\p{L}'-]+/gu) ?? []).filter((w) => !HEAD.test(w)).join(' ')).filter(Boolean);
    return people.findIndex((p) => p.at > 0 && p.forms.some((f) => heads.includes(f.words.join(' '))));
  });
  if (new Set(byHead.filter((x) => x > 0)).size > 1) return { of: of.map((x, i) => (byHead[i]! > 0 ? byHead[i]! : x)), names: [] };

  // Everyone calls them by it, and they themselves hardly ever do.
  const calls = new Map<number, number>(), named = new Map<number, number>(), own = new Map<number, number>();
  reads.forEach((r, x) => {
    if (of[x] !== 0) return;
    for (const m of book.mentions[x]!) {
      if (m.sp >= 0) { if (m.call) calls.set(m.who, (calls.get(m.who) ?? 0) + 1); } else {
        const p = r.toks[m.a - 1], p2 = r.toks[m.a - 2];
        // "My name is Anna", "I, Anna Bell,"
        if (p && ((/^(?:is|was|am)$/.test(p.low) && /^(?:name|i)$/.test(p2?.low ?? '')) || (p.w === ',' && p2?.w === 'I'))) own.set(m.who, (own.get(m.who) ?? 0) + 3);
        else named.set(m.who, (named.get(m.who) ?? 0) + 1);
      }
    }
  });
  let best = -1, most = 0;
  for (const who of new Set([...calls.keys(), ...own.keys()])) {
    const n = (calls.get(who) ?? 0) + (own.get(who) ?? 0) * 2;
    if ((named.get(who) ?? 0) * 6 > n && !(own.get(who) && (named.get(who) ?? 0) <= 2)) continue;
    if (n > most) { most = n; best = who; }
  }
  if (best <= 0 || most < 2) return { of, names: [] };
  // They are one: every mention of the name is the narrator's.
  const p = people[best]!, me = people[0]!;
  me.forms.push(...p.forms);
  me.sex = p.sex; me.sexFrom = p.sexFrom; me.lean = p.lean;
  if (p.known) me.known = p.known;
  const names = [p.name];
  p.forms = [];
  p.weight = 0;
  for (const f of me.forms) book.byForm.set(f.key, 0);
  for (const l of book.mentions) for (const m of l) if (m.who === best) m.who = 0;
  return { of, names };
}
