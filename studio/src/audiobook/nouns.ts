import { GENERIC, KIN, KIN_ALIKE } from './words';
import { heOrShe, type Book, type G } from './people';
import type { Reader, Turn } from './turns';

/* People the text gives no name, or gives one late: "the courier" who says "My name's Joel", the voice from the stairs that
   turns out to be the father. What the words round them tell, taken in before anyone's lines are decided. */

/** "He" or "she" right after "the detective" tells what the noun does not. */
export function nounSex(book: Book, rd: Reader): void {
  for (const p of book.people) if (p.noun) p.he = [0, 0];
  for (const seen of rd.seen) {
    const list = [...seen.values()].sort((x, y) => x.a - y.a);
    list.forEach((x, k) => {
      const p = book.people[x.who]!;
      if (!p.noun || p.sexFrom === 'noun') return;
      const r = book.reads[x.sec]!, ments = book.mentions[x.sec]!;
      let lo = 0;
      for (let hi = ments.length; lo < hi;) { const mid = (lo + hi) >> 1; if (ments[mid]!.a < x.b) lo = mid + 1; else hi = mid; }
      while (lo < ments.length && ments[lo]!.sp >= 0) lo++;
      const [m, f] = heOrShe(r, x.b, Math.min(ments[lo]?.a ?? r.toks.length, list[k + 1]?.a ?? r.toks.length));
      p.he[0] += m;
      p.he[1] += f;
    });
  }
  for (const p of book.people) if (p.noun && !p.lean) { const [m, f] = p.he, top = Math.max(m, f); if (top >= 0.6 && top >= 2.5 * Math.min(m, f)) p.lean = m > f ? 'm' : 'f'; }
}

const agree = (a: G, b: G): boolean => !a || !b || a === b;

/** "Dad's awake," said a voice from the stairs. Their father came down: whose voice it was. */
export function voicesFound(book: Book, rd: Reader, turns: Turn[]): void {
  turns.forEach((t) => {
    const { tag } = t;
    if (!tag || tag.ref.kind !== 'noun' || tag.ref.noun !== 'voice') return;
    const r = book.reads[t.sec]!, { toks } = r, end = r.start[t.para + 1]!;
    let k = Math.max(tag.ref.b, tag.at + 1);
    while (k < end && !/^[.!?\u2026]$/.test(toks[k]!.w)) { if (/^(?:radio|phone|telephone|line|receiver|speaker|loudspeaker|intercom|mainland)$/.test(toks[k]!.low)) return; k++; }
    const come = rd.doers(r, k, end)[0] ?? (r.page.paras[t.para + 1]?.kind === 'prose' && r.toks[end]?.sp === -1 ? rd.doers(r, end, r.start[t.para + 2] ?? end)[0] : undefined);
    if (!come || come.who <= 0 || come.who === tag.ref.who || (come.kind !== 'who' && come.kind !== 'noun') || !agree(tag.ref.g, come.g)) return;
    // Someone who was there already is no new voice.
    const from = r.start[Math.max(0, t.para - 8)]!, was = book.mentions[t.sec]!.some((m) => m.who === come.who && m.sp < 0 && m.a >= from && m.a < r.start[t.para]!)
      || [...rd.seen[t.sec]!.values()].some((m) => m.who === come.who && m.a >= from && m.a < r.start[t.para]!);
    if (!was) t.tag = { ...tag, ref: { ...tag.ref, kind: 'who', who: come.who, g: come.g } };
  });
}

/** Two of the people are one: "the courier" and the name he gives, "the man" and "the courier" once the text says he is one. */
export function oneAndTheSame(book: Book, rd: Reader, turns: Turn[]): [number, number][] {
  const out: [number, number][] = [], used = new Set<number>(), { people } = book;
  const put = (a: number, b: number): void => { if (a !== b && !used.has(a) && !used.has(b) && !(people[a]!.known && people[b]!.known)) { out.push([a, b]); used.add(a); used.add(b); } };
  book.reads.forEach((r, sec) => {
    const seen = [...rd.seen[sec]!.values()].sort((x, y) => x.a - y.a), { toks } = r;
    const first = new Map<number, number>();
    for (const x of seen) if (!first.has(x.who)) first.set(x.who, x.a);
    // "The man wore a courier's jacket. ... The courier put it down."
    for (const [who, a] of first) {
      const p = people[who]!;
      if (!p.noun || GENERIC.test(p.noun) || KIN.has(p.noun) || toks[a]!.low !== 'the') continue;
      for (const [w2, a2] of first) {
        const q = people[w2]!;
        if (a2 >= a || !q.noun || !GENERIC.test(q.noun) || q.noun === 'voice' || !agree(p.lean, q.lean) || toks[a]!.para - toks[a2]!.para > 12) continue;
        for (let k = a2; k < a; k++) {
          // "in a courier's jacket", "he was a retired courier"
          if (toks[k]!.low.replace(/['\u2019]s$/, '') !== p.noun || toks[k]!.sp >= 0) continue;
          let j = k - 1;
          while (j > k - 4 && toks[j]?.word && !/^(?:a|an)$/.test(toks[j]!.low)) j--;
          if (!/^(?:a|an)$/.test(toks[j]?.low ?? '')) continue;
          // Whom is it said of?
          let v = j - 1;
          while (v > a2 && toks[v]!.word) v--;
          const s0 = toks[v]!.word ? v : v + 1, of = toks[s0]!.low, is = /^(?:was|is)$/.test(toks[j - 1]?.low ?? '');
          if ((of === 'he' || of === 'she' || s0 <= a2 + 3) && (toks[k]!.poss || is)) { put(w2, who); break; }
        }
      }
    }
    // "The boy, whose name was Kofi," / "a man called Reed"
    const ments = book.mentions[sec]!, at = new Map(ments.map((m) => [m.a, m]));
    for (const x of seen) {
      let k = x.b;
      if (toks[k]?.w === ',') k++;
      const w = (n: number): string => toks[k + n]?.low ?? '';
      const n = w(0) === 'whose' && w(1) === 'name' && /^(?:was|is)$/.test(w(2)) ? 3 : /^(?:called|named)$/.test(w(0)) ? 1 : 0;
      const m = n ? at.get(k + n) : undefined;
      if (m && people[x.who]!.noun && agree(people[x.who]!.lean, people[m.who]!.lean)) put(m.who, x.who);
    }
  });
  // "Dad", and "their father": one, in a book of few people. A long one has a father to every family.
  const few = people.filter((p) => p.at && !p.noun && p.human).length <= 6;
  if (few) for (const p of people) {
    const w = p.at && !p.noun && !p.known && p.forms.length === 1 && !p.forms[0]!.title && p.forms[0]!.words.length === 1 ? p.forms[0]!.words[0]! : '';
    const kin = w ? (KIN_ALIKE.get(w) ?? []).map((x) => book.byForm.get('the ' + x)).filter((x): x is number => x !== undefined && !!people[x]!.noun) : [];
    if (new Set(kin).size === 1) put(p.at, kin[0]!);
  }
  // Her brother went on buttering his toast. "Caleb?": the one looked at is the one called, when the name is new.
  const heardOf = new Set<number>();
  turns.forEach((t, i) => {
    const r = book.reads[t.sec]!, sum = (list: number[]): number[] => list.filter((c) => c > 0 && !heardOf.has(c) && !people[c]!.noun);
    const fresh = sum(t.calls), prev = turns[i - 1];
    if (fresh.length === 1 && t.calls.length === 1 && !book.mentions.some((l, s) => s <= t.sec && l.some((m) => m.who === fresh[0] && m.sp < 0 && (s < t.sec || m.a < r.start[t.para]!)))) {
      const from = prev && prev.sec === t.sec ? r.start[prev.para + 1]! : r.start[Math.max(0, t.para - 2)]!, to = r.start[t.para]!;
      const near = new Set([...rd.seen[t.sec]!.values()].filter((x) => x.a >= from && x.a < to).map((x) => x.who));
      const names = book.mentions[t.sec]!.some((m) => m.a >= from && m.a < to && m.sp < 0);
      const [one] = near;
      if (near.size === 1 && !names && people[one!]!.noun && people[one!]!.noun !== 'voice' && agree(people[one!]!.lean, people[fresh[0]!]!.lean)) put(fresh[0]!, one!);
    }
    for (const c of [...t.calls, ...t.named, ...t.others]) heardOf.add(c);
  });
  // "My name's Joel": the one of the people about who had no name till now.
  const given = new Set<number>();
  turns.forEach((t, i) => {
    if (t.self <= 0 || given.has(t.self) || people[t.self]!.noun) return;
    given.add(t.self);
    const r = book.reads[t.sec]!, begin = r.start[t.para]!;
    if (book.mentions.some((l, s) => s <= t.sec && l.some((m) => m.who === t.self && m.sp < 0 && (s < t.sec || m.a < begin)))) return;
    const near = r.start[Math.max(0, t.para - 14)]!, about = new Set<number>();
    for (const x of rd.seen[t.sec]!.values()) if (x.a >= near && x.a <= r.start[t.para + 1]! && !KIN.has(people[x.who]!.noun)) about.add(x.who);
    // Not the one just spoken with, when the text says who that was.
    const w = turns[i - 1];
    if (w && w.sec === t.sec && w.tag && w.tag.ref.who >= 0 && t.gap <= 1) about.delete(w.tag.ref.who);
    let one = [...about].map((x) => out.find(([, b]) => b === x)?.[0] ?? x).filter((x, k, l) => l.indexOf(x) === k && people[x]!.noun && people[x]!.noun !== 'voice' && agree(people[x]!.lean, people[t.self]!.lean));
    // The nurse and the boy: "It's Leo" is the boy.
    if (one.length > 1) one = one.filter((x) => GENERIC.test(people[x]!.noun) && !!people[x]!.lean && people[x]!.lean === people[t.self]!.lean);
    if (one.length !== 1) return;
    used.delete(one[0]!);
    put(t.self, one[0]!);
  });
  return out;
}

/** The person without a name whom "Mama" or "Doctor" calls. */
export function calledByNoun(book: Book, w: string): number {
  for (const x of KIN_ALIKE.get(w) ?? [w]) { const who = book.byForm.get('the ' + x); if (who !== undefined && book.people[who]!.noun) return who; }
  return -1;
}
