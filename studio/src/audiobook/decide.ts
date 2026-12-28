import type { Book, G, Mention, Person } from './people';
import type { Reader, Ref, Turn } from './turns';
import { AGAIN, POINTS } from './points';
import { GENERIC, KIN } from './words';

/* Who speaks each turn. Every person about is given points for what the text says (a tag, a pronoun, being called to, whose
   turn it is), and the turns of a scene are then settled together, so that one sure turn helps the ones round it.

   The points stand in points.ts. They are plain numbers for general habits of English dialogue: none is about any one book. */

export type Add = (name: string, v: number) => void;
export type Choice = { who: number; p: number; second: number };

const bucket = (d: number): string => (d <= 0 ? '0' : d === 1 ? '1' : d === 2 ? '2' : d <= 4 ? '3' : d <= 8 ? '5' : d <= 20 ? '9' : 'far');
/** Does "he" or "she" fit this person: + yes, x no, X certainly not, ? the text does not say. */
const fits = (p: Person, g: G): string => (!g ? '-' : !p.lean ? '?' : p.lean === g ? (p.firm ? '+' : '~') : p.firm ? 'X' : 'x');
const may = (f: string): boolean => f === '+' || f === '~' || f === '?';

const classOf = (noun: string): string => (KIN.has(noun) ? 'kin' : /^(?:other|latter|former|one|two|second|first)$/.test(noun) ? 'other' : GENERIC.test(noun) ? 'any' : 'role');
const KIN_SORT: Record<string, string> = { mother: 'up', father: 'up', husband: 'wed', wife: 'wed', brother: 'sib', sister: 'sib', son: 'down', daughter: 'down', aunt: 'aunt', uncle: 'aunt', cousin: 'aunt', nephew: 'down', niece: 'down' };

export type Slot = {
  turn: Turn;
  cands: number[];
  /** Points of each candidate, at the first look and at the second. */
  pts: Float64Array;
  pts2: Float64Array;
};

const gapName = (g: number): string => (g === 0 ? '0' : g === 1 ? '1' : g === 2 ? '2' : g <= 5 ? '3' : g < 9 ? '6' : '9');

/** The speaker is none of the people about: a stranger, or someone not named yet. */
export const NOBODY = -1;

function weighNobody(i: number, turns: Turn[], ctx: Ctx, n: number, add: Add): void {
  const t = turns[i]!;
  if (t.carried) return;
  add('x', 1);
  add('x.tag.' + (t.tag ? t.tag.ref.kind + (t.tag.ref.kind === 'noun' ? classOf(t.tag.ref.noun ?? '') : '') : 'no'), 1);
  add('x.gap.' + gapName(t.gap), 1);
  add('x.n.' + Math.min(n, 5), 1);
  if (t.para < 12) add('x.early', 1);
  if (t.before.some((r) => r.who >= 0) || t.after.some((r) => r.who >= 0)) add('x.doer', 1);
  if (ctx.lastDid < 0) add('x.nolast', 1);
}

/** Everything the text says for and against one person speaking one turn. */
export function weigh(c: number, i: number, turns: Turn[], people: Person[], ctx: Ctx, add: Add): void {
  const t = turns[i]!, p = people[c]!, prev = i > 0 && turns[i - 1]!.sec === t.sec ? turns[i - 1]! : null, next = turns[i + 1]?.sec === t.sec ? turns[i + 1]! : null;
  const tag = t.tag;
  const I = c === ctx.teller;
  const tagIs = (r: Ref): boolean => r.who === c;
  let pointed = false;
  if (tag) {
    const k = tag.how + (tag.after ? '>' : '<');
    const kinds = tag.ref.kind === 'noun' ? classOf(tag.ref.noun ?? '') : '';
    if (tag.ref.kind === 'who' || tag.ref.kind === 'I') {
      if (tagIs(tag.ref)) { add('tag.is.' + k, 1); pointed = true; } else add('tag.not.' + tag.how, 1);
    } else if (tag.ref.kind === 'noun' && tag.ref.who >= 0 && tagIs(tag.ref)) {
      add('tag.noun.' + kinds, 1);
      if (ctx.told.has(c)) add('tag.noun.again.' + kinds, 1);
      if (tag.how !== 'say') add('tag.noun.weak', 1);
      // "Said the girl", with nobody about whose name that could stand for.
      if (!ctx.rival(tag.ref.g)) add('tag.noun.alone', 1);
    } else if (tag.ref.kind === 'noun') {
      const f = I ? 'I' : fits(p, tag.ref.g);
      add('tag.nota.' + kinds + '.' + f, 1);
      if (p.noun) add('tag.noun.othernoun', 1);
      if (tag.ref.noun && p.roles.has(tag.ref.noun)) add('role.' + kinds, 1);
      if (may(f) || f === '-') {
        add('gen.told.' + kinds + '.' + ctx.rankTold(c, tag.ref.g), 1);
        add('gen.did.' + kinds + '.' + ctx.rankDid(c, tag.ref.g), 1);
        if (kinds === 'kin') {
          const s = KIN_SORT[tag.ref.noun!] ?? 'up', t2 = p.forms.some((x) => x.title === 'mrs' || x.title === 'mr' || x.title === 'lady' || x.title === 'sir') ? 't' : '';
          add('kin.' + s + '.' + (ctx.family(c) ? 'f' : '') + t2, 1);
          if (s === 'aunt' && p.forms.some((x) => x.title === tag.ref.noun)) add('kin.named', 1);
        }
      }
    } else if (tag.ref.kind === 'he') {
      const f = I ? 'I' : fits(p, tag.ref.g);
      add('tag.he.' + tag.how + '.' + f, 1);
      if (may(f)) {
        add('he.told.' + ctx.rankTold(c, tag.ref.g), 1);
        add('he.did.' + ctx.rankDid(c, tag.ref.g), 1);
        add('he.both.' + tag.how[0] + ctx.rankTold(c, tag.ref.g) + ctx.rankDid(c, tag.ref.g) + (tag.after ? '>' : '<'), 1);
        const x = ctx.told.get(c);
        add('he.back.' + (x === undefined ? 'no' : bucket(ctx.back(x))) + (tag.after ? '>' : '<'), 1);
        if (ctx.near !== undefined && ctx.near === c) add('he.near', 1);
        // "Their father looked round. "Boots," he said."
        const subj = t.before.filter((r) => r.kind !== 'he' || r.g !== tag.ref.g).filter((r) => r.a < tag.ref.a);
        if (subj.length && subj.every((r) => r.who === c || (r.g && r.g !== tag.ref.g)) && subj.some((r) => r.who === c)) add('he.sole', 1);
        if (p.noun) add('he.noun', 1);
      }
    } else add('tag.they', 1);
    if (tag.to) {
      if (tag.to.who === c) add('to.is', 1);
      else if (tag.to.kind === 'he' && tag.to.g === p.lean && tag.ref.kind !== 'he') add('to.he', 1);
    }
  }
  const weak = !tag || (tag.ref.kind === 'he' || (tag.ref.kind === 'noun'));
  // The doers of the paragraph.
  const doing = (list: Ref[], side: string): void => {
    let saw = false;
    list.forEach((r, n) => {
      const pos = side === 'a' ? (n === 0 ? '1' : n === 1 ? '2' : '3') : n === list.length - 1 ? '1' : n === 0 ? '0' : '3';
      if (r.kind === 'who' || r.kind === 'I' || (r.kind === 'noun' && r.who >= 0)) {
        if (tagIs(r)) { if (!saw) add((tag ? 'did.t.' : 'did.') + side + pos + (r.kind === 'noun' ? 'n' : ''), 1); saw = true; }
        else if (n === 0 && !tag) add('did.other.' + side, 1);
      } else if (r.kind === 'he' && !tag && n === (side === 'a' ? 0 : list.length - 1)) {
        const f = I ? 'I' : fits(p, r.g);
        add('did.he.' + side + '.' + f, 1);
        if (may(f)) { add('didhe.told.' + ctx.rankTold(c, r.g), 1); add('didhe.did.' + ctx.rankDid(c, r.g), 1); }
      } else if (r.kind === 'noun' && !tag && n === 0) add('did.noun.' + fits(p, r.g), 1);
    });
  };
  if (!pointed) { doing(t.before, 'b'); doing(t.after, 'a'); }
  if (weak && !pointed && t.others.includes(c) && !t.before.some(tagIs) && !t.after.some(tagIs)) add(tag ? 'by.t' : 'by', 1);
  // What is said.
  if (t.calls.includes(c)) add('called', 1);
  if (t.callSex) add('calledsex.' + fits(p, t.callSex), 1);
  if (t.named.includes(c)) add('spokenof', 1);
  if (t.self === c) add('self', 1);
  if (!tag) {
    if (prev && t.gap <= 8) {
      const near = t.gap === 0 ? '0' : '1';
      if (prev.calls.includes(c)) { add('calledback.' + near, 1); if (prev.calls.length > 1) add(prev.calls[prev.calls.length - 1] === c ? 'calledlast' : 'callednotlast', 1); }
      if (prev.callSex) add('calledbacksex.' + fits(p, prev.callSex), 1);
      if (prev.tag?.to?.who === c) add('toback.' + near, 1);
      if (prev.others.includes(c) && t.gap === 0) add('byback', 1);
      if (prev.named.includes(c)) add('namedback', 1);
    }
    if (next && next.gap <= 8 && next.calls.includes(c)) add('callednext.' + (next.gap === 0 ? '0' : '1'), 1);
    if (next && next.gap === 0 && next.tag?.to?.who === c) add('tonext', 1);
  } else if (weak) {
    if (prev && t.gap <= 8 && prev.calls.includes(c)) add('t.calledback', 1);
    if (next && next.gap <= 8 && next.calls.includes(c)) add('t.callednext', 1);
  }
  // A speech that runs on says nothing new of who is about.
  if (!pointed && !t.carried) {
    // How lately, and how much, this person is about.
    const told = ctx.told.get(c), did = ctx.did.get(c), k = weak && tag ? 't.' : '';
    add(k + 'told.' + (told === undefined ? 'no' : bucket(ctx.back(told))), 1);
    add(k + 'did.' + (did === undefined ? 'no' : bucket(ctx.back(did))), 1);
    add(k + 'rank.' + ctx.rankTold(c, ''), 1);
    add(k + 'rankdid.' + ctx.rankDid(c, ''), 1);
    if (!tag) {
      const beat = t.before.length || t.after.length ? 'b' : '';
      add('both.' + gapName(t.gap) + beat + ctx.rankTold(c, '') + ctx.rankDid(c, ''), 1);
      add('dense.' + gapName(t.gap) + beat, Math.log1p(ctx.dense(c)));
      add('tags.' + gapName(t.gap) + beat, ctx.tagShare(c));
    }
    if (ctx.lastDid === c) add(k + 'lastdid.' + (t.gap > 0 ? '1' : '0'), 1);
    if (ctx.onlyIn === c) add(k + 'onlyone', 1);
    // The next to be shown, and whether as the second, fourth, ... turn from here.
    const soon = ctx.ahead(c);
    if (!tag && soon) add('ahead.' + Math.min(soon, 5) + (told === undefined ? 'n' : ''), 1);
    // Just come in, or named for the first time.
    if (ctx.fresh(c)) add(k + 'fresh.' + gapName(t.gap), 1);
    add(k + 'tags', Math.log1p(ctx.tags(c)));
    add(k + 'tagshare', ctx.tagShare(c));
    add(k + 'dense', Math.log1p(ctx.dense(c)));
    add(k + 'weight', Math.log1p(p.weight) / 5);
    if (p.noun) add(k + 'noun', 1);
    if (!p.human) add(k + 'nohuman', 1);
    if (I) add(k + 'I', 1);
    if (!p.lean && !I) add(k + 'nosex', 1);
    // What the next paragraph does.
    if (ctx.nextDoer) {
      const r = ctx.nextDoer, s = next && next.gap === 0 ? 's' : 'n';
      if (r.who === c) add(k + 'nextdid.' + s, 1);
      else if (r.kind === 'he' && s === 'n') add(k + 'nexthe.' + (I ? 'I' : fits(p, r.g)), 1);
    }
  }
}

export type Ctx = {
  teller: number;
  told: Map<number, number>;
  did: Map<number, number>;
  lastDid: number;
  onlyIn: number;
  tags(c: number): number;
  rankTold(c: number, g: G): string;
  rankDid(c: number, g: G): string;
  /** Paragraphs back to a token. */
  back(tok: number): number;
  /** The last person named before the tag's pronoun, of its sex. */
  near: number | undefined;
  /** Does anyone else about bear this person's family name? */
  family(c: number): boolean;
  tagShare(c: number): number;
  /** How often they were named in the last paragraphs. */
  dense(c: number): number;
  nextDoer: Ref | null;
  /** Is anyone with a name about who could be a "he" or a "she" of this sort? */
  rival(g: G): boolean;
  /** Turns until the telling points at them, 0 when it does not soon. */
  ahead(c: number): number;
  /** Is this chapter's first word of them told since the last turn? */
  fresh(c: number): boolean;
};

/** Names of the points for how one turn follows another. */
export function follow(t: Turn, prev: Turn | null): { same: string; back: string; other: string } {
  const g = gapName(t.gap);
  const lead = t.before.length || (t.tag && !t.tag.after) ? 'b' : '';
  const tail = prev && prev.after.length ? 'a' : prev?.asks && g === '0' ? 'q' : '';
  if (t.carried) return { same: 'same.carried', back: 'back.carried', other: 'other.carried' };
  if (!t.first) return { same: 'same.within', back: 'back.within', other: 'other.within' };
  if (t.tag) {
    const k = (t.tag.ref.kind === 'he' ? 'h' : t.tag.ref.kind === 'noun' ? 'n' : 'w') + (t.tag.after ? '>' : '<') + g + (g === '0' ? tail : '');
    return { same: 'same.' + k, back: 'back.' + k, other: 'other.' + k };
  }
  return { same: 'same.' + g + lead + (g === '0' ? tail : ''), back: 'back.' + g + lead + (tail === 'q' ? tail : ''), other: 'other.' + g + (tail === 'q' ? tail : '') };
}

/** The slots of the book: for each turn, who might speak it and what is said for each. `sink` lets the points be measured. */
export function slotsOf(book: Book, rd: Reader, turns: Turn[], sink?: (turn: number, cand: number, name: string, v: number) => void): Slot[] {
  const { people } = book, { teller } = rd, out: Slot[] = [];
  // Tags near each turn, for "who is in this scene": counted over a window of turns.
  const tagged = turns.map((t) => (t.tag && t.tag.how !== 'lead' && t.tag.ref.who >= 0 && t.tag.ref.kind !== 'he' ? t.tag.ref.who : -1));
  const WIN = 14, BACK = 10;
  const nouns: [number, number][] = [];
  let np = 0;
  let sec = -1, told = new Map<number, number>(), did = new Map<number, number>(), at = 0, lastDid = -1, met = new Map<number, number>();
  turns.forEach((t, i) => {
    if (t.carried && i && turns[i - 1]!.sec === t.sec) {
      // The same speech, running on: its speaker is settled where it began.
      const { cands } = out[i - 1]!;
      out.push({ turn: t, cands, pts: new Float64Array(cands.length), pts2: new Float64Array(cands.length) });
      return;
    }
    if (t.sec !== sec) { sec = t.sec; told = new Map(); did = new Map(); met = new Map(); at = 0; lastDid = -1; np = 0; }
    const r = book.reads[t.sec]!, ments = book.mentions[t.sec]!, of = book.of[t.sec]!, { toks } = r, paras = r.page.paras;
    const take = (m: Mention, a: Map<number, number>, b: Map<number, number>): void => {
      if (m.sp >= 0) return;
      a.set(m.who, m.a);
      if (m.role !== 'obj') { b.set(m.who, m.a); }
    };
    // Take in the telling up to this paragraph, "the barman came with the drinks" with it.
    for (; np < t.para; np++) {
      if (paras[np]!.kind !== 'prose') continue;
      for (const x of rd.doers(r, r.start[np]!, r.start[np + 1]!)) if (x.noun && x.who >= 0) nouns.push([x.who, x.a]);
    }
    let doneAt = -1;
    for (; at < of[t.para]!; at++) { const m = ments[at]!; take(m, told, did); if (m.sp < 0 && m.role !== 'obj') { lastDid = m.who; doneAt = m.a; } }
    while (nouns.length) { const [w, a] = nouns.shift()!; if (!(told.get(w)! > a)) told.set(w, a); if (!(did.get(w)! > a)) did.set(w, a); if (a > doneAt) { lastDid = w; doneAt = a; } }
    if (i && turns[i - 1]!.sec === t.sec) {
      const w = turns[i - 1]!;
      if (tagged[i - 1]! >= 0 && !(told.get(tagged[i - 1]!)! > w.tag!.ref.a)) { told.set(tagged[i - 1]!, w.tag!.ref.a); did.set(tagged[i - 1]!, w.tag!.ref.a); if (!w.after.length) lastDid = tagged[i - 1]!; }
    }
    // And what this paragraph tells before the words that point at the speaker.
    let near: number | undefined, told1 = told, did1 = did;
    const stop = t.tag ? t.tag.ref.a : -1;
    if (stop >= 0 && t.tag!.ref.kind !== 'who' && of[t.para]! < of[t.para + 1]!) {
      told1 = new Map(told); did1 = new Map(did);
      for (let k = of[t.para]!; k < of[t.para + 1]! && ments[k]!.a < stop; k++) {
        const m = ments[k]!;
        take(m, told1, did1);
        if (m.sp < 0 && m.role !== 'obj' && people[m.who]!.lean === t.tag!.ref.g) near = m.who;
      }
    }

    // "A man at the bar looked up."
    for (const x of t.before) if (x.noun && x.who >= 0 && (stop < 0 || x.a < stop)) {
      if (told1 === told) { told1 = new Map(told); did1 = new Map(did); }
      told1.set(x.who, x.a);
      did1.set(x.who, x.a);
      if (stop >= 0 && t.tag!.ref.g && (people[x.who]!.lean || t.tag!.ref.g) === t.tag!.ref.g) near = x.who;
    }

    for (const [c, x] of told1) if (!met.has(c)) met.set(c, x);
    const since = i && turns[i - 1]!.sec === t.sec ? r.start[turns[i - 1]!.para + 1]! : 0;

    const from = Math.max(0, i - WIN), to = Math.min(turns.length - 1, i + WIN);
    const tagsOf = new Map<number, number>();
    let allTags = 0;
    const count = (k: number): void => { if (tagged[k]! >= 0) { allTags++; tagsOf.set(tagged[k]!, (tagsOf.get(tagged[k]!) ?? 0) + 1); } };
    for (let k = i - 1, hard = t.gap; k >= from && turns[k]!.sec === t.sec && hard < 9; hard = turns[k]!.gap, k--) count(k);
    for (let k = i + 1; k <= to && turns[k]!.sec === t.sec && turns[k]!.gap < 9; k++) count(k);
    const dense = new Map<number, number>();
    for (let k = of[Math.max(0, t.para - BACK)]!; k < of[t.para]!; k++) if (ments[k]!.sp < 0) dense.set(ments[k]!.who, (dense.get(ments[k]!.who) ?? 0) + 1);

    // Who might speak: whoever is about.
    const pool = new Map<number, number>();
    const me = teller[t.sec]!;
    const want = (c: number, w: number, sure = false): void => { if (c >= 0 && (c > 0 || me === 0) && (sure || people[c]!.human || people[c]!.noun)) pool.set(c, (pool.get(c) ?? 0) + w); };
    if (t.tag && t.tag.ref.who >= 0) want(t.tag.ref.who, 100, true);
    for (const x of [...t.before, ...t.after]) if (x.who >= 0) want(x.who, 20);
    for (const c of t.others) want(c, 10);
    if (t.self >= 0) want(t.self, 30, true);
    if (me >= 0) want(me, 6);
    const back = (tok: number): number => t.para - toks[tok]!.para;
    for (const [c, n] of tagsOf) want(c, 4 + n);
    for (const [c, x] of told) want(c, (people[c]!.noun ? 3 : 6) / (1 + back(x) / 3));
    for (const [c, x] of did) want(c, 3 / (1 + back(x) / 4));
    // Whoever is called by name is about, and stays so while the talk goes on.
    for (let k = Math.max(0, i - 12); k <= Math.min(turns.length - 1, i + 4); k++) if (turns[k]!.sec === t.sec && k !== i) for (const c of turns[k]!.calls) want(c, k >= i - 3 && k <= i + 2 ? 5 : 1.5);
    for (let k = of[t.para + 1] ?? 0; k < (of[Math.min(paras.length, t.para + 5)] ?? 0); k++) if (ments[k]!.sp < 0) want(ments[k]!.who, 1.5);
    // "Fourteen hours." ... The passenger looked out: they may speak before the telling has shown them.
    const ahead = new Map<number, number>();
    for (let k = i + 1, hard = 0; k <= Math.min(turns.length - 1, i + 6) && turns[k]!.sec === t.sec && (hard += turns[k]!.gap) < 9; k++) {
      const u = turns[k]!;
      for (const x of [u.tag?.ref, ...u.before, ...u.after]) if (x && x.who > 0 && !ahead.has(x.who)) { ahead.set(x.who, k - i); want(x.who, 4 - (k - i) / 3); }
    }
    let list = [...pool].sort((a, b) => b[1] - a[1] || a[0] - b[0]);
    // "He asked" is not Mrs. Lund, as long as anyone else is about.
    if (t.tag?.ref.kind === 'he') {
      const could = list.filter(([c]) => c === me || !(people[c]!.firm || people[c]!.sexFrom === 'noun') || !/^(?:title|known|noun)$/.test(people[c]!.sexFrom) || people[c]!.sex === t.tag!.ref.g);
      if (could.length) list = could;
    }
    const cands = list.slice(0, 11).map((x) => x[0]);

    const ranked = (map: Map<number, number>): ((c: number, g: G) => string) => (c, g) => {
      const mine = map.get(c);
      if (mine === undefined) return 'no';
      let n = 0;
      for (const [o, x] of map) if (x > mine && o !== c && (people[o]!.human || people[o]!.noun) && (!g || people[o]!.lean === g)) n++;
      return n === 0 ? '1' : n === 1 ? '2' : n === 2 ? '3' : '4';
    };
    const lately = [...told].filter(([c, x]) => back(x) <= 8 && people[c]!.human).map(([c]) => c);
    const p2 = t.para + 1;
    let nextDoer: Ref | null = null;
    if (p2 < paras.length && paras[p2]!.kind === 'prose' && r.start[p2]! < r.start[p2 + 1]! && toks[r.start[p2]!]!.sp < 0) {
      let z = r.start[p2]!;
      while (z < r.start[p2 + 1]! && toks[z]!.sp < 0 && z < r.start[p2]! + 25) z++;
      nextDoer = rd.doers(r, r.start[p2]!, z)[0] ?? null;
    }
    const ctx: Ctx = {
      teller: me, told: told1, did: did1, lastDid, onlyIn: lately.length === 1 ? lately[0]! : -1, tags: (c) => tagsOf.get(c) ?? 0, rankTold: ranked(told1), rankDid: ranked(did1),
      back, near, tagShare: (c) => (tagsOf.get(c) ?? 0) / (allTags + 1), dense: (c) => dense.get(c) ?? 0, nextDoer, fresh: (c) => (met.get(c) ?? -1) >= since, ahead: (c) => ahead.get(c) ?? 0,
      rival: (g) => cands.some((o) => o > 0 && !people[o]!.noun && people[o]!.human && (!g || !people[o]!.lean || people[o]!.lean === g)),
      family: (c) => { const l = people[c]!.last; if (!l.size) return false; for (const [o, x] of told1) if (o !== c && back(x) <= 15) for (const n of people[o]!.last) if (l.has(n)) return true; return false; },
    };
    const many = cands.length;
    cands.push(NOBODY);
    const pts = new Float64Array(cands.length), pts2 = new Float64Array(cands.length);
    cands.forEach((c, x) => (c === NOBODY ? (add: Add) => weighNobody(i, turns, ctx, many, add) : (add: Add) => weigh(c, i, turns, people, ctx, add))((name, v) => { pts[x]! += (POINTS[name] ?? 0) * v; pts2[x]! += (AGAIN[name] ?? 0) * v; if (sink) sink(i, x, name, v); }));
    out.push({ turn: t, cands, pts, pts2 });
  });
  return out;
}

/** The scenes: runs of turns with no long stretch of telling between them. */
function scenes(slots: Slot[]): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0, z = 0; a < slots.length; a = z) {
    z = a + 1;
    while (z < slots.length && slots[z]!.turn.gap < 9 && slots[z]!.turn.sec === slots[a]!.turn.sec) z++;
    out.push([a, z]);
  }
  return out;
}

/** The second look: who was found to speak round about, now that every turn has had its first look. */
export function lookAgain(slots: Slot[], found: Float64Array[], add: (turn: number, cand: number, name: string, v: number) => void): void {
  const share = (i: number, c: number): number => { const k = slots[i]!.cands.indexOf(c); return k < 0 ? 0 : found[i]![k]!; };
  for (const [a, z] of scenes(slots)) for (let i = a; i < z; i++) {
    const { turn: { tag }, cands } = slots[i]!;
    if (slots[i]!.turn.carried && i > a) continue;
    // A tag with a name in it needs no second look.
    if (tag && tag.ref.kind !== 'he' && tag.ref.kind !== 'noun') continue;
    const near = new Map<number, number>(), wide = new Map<number, number>(), t = tag ? '2.t.' : '2.';
    let all = 0;
    for (let j = Math.max(a, i - 12); j < Math.min(z, i + 13); j++) {
      if (j === i) continue;
      slots[j]!.cands.forEach((c, k) => {
        const v = found[j]![k]!;
        if (Math.abs(i - j) <= 5) near.set(c, (near.get(c) ?? 0) + v);
        wide.set(c, (wide.get(c) ?? 0) + v);
      });
      all++;
    }
    cands.forEach((c, x) => {
      const n = near.get(c) ?? 0, w = wide.get(c) ?? 0;
      let r = 0;
      for (const [o, v] of wide) if (o !== c && v > w) r++;
      add(i, x, t + 'near', Math.log1p(n));
      add(i, x, t + 'wide', Math.log1p(w));
      add(i, x, t + 'share', w / (all + 1));
      if (w < 0.3) add(i, x, t + 'none', 1);
      add(i, x, t + 'rank' + Math.min(r, 4), 1);
      if (i - 2 >= a) add(i, x, t + 'p2', share(i - 2, c));
      if (i + 2 < z) add(i, x, t + 'n2', share(i + 2, c));
      if (i > a) add(i, x, t + 'p1', share(i - 1, c));
      if (i + 1 < z) add(i, x, t + 'n1', share(i + 1, c));
    });
  }
}

/** Settle the turns together: how likely each candidate is, given everything before and after. */
export function settle(slots: Slot[]): Choice[] {
  const cut = scenes(slots), first = cut.flatMap(([a, z]) => run(slots.slice(a, z), POINTS, 'pts'));
  lookAgain(slots, first, (i, x, name, v) => { slots[i]!.pts2[x]! += (AGAIN[name] ?? 0) * v; });
  return cut.flatMap(([a, z]) => run(slots.slice(a, z), AGAIN, 'pts2')).map((chances, i) => {
    const { cands } = slots[i]!;
    let best = -1, p = -1, second = 0;
    chances.forEach((v, k) => { if (cands[k] !== NOBODY && v > p) { second = Math.max(second, p); p = v; best = k; } else if (v > second) second = v; });
    return { who: best < 0 ? 0 : cands[best]!, p: Math.max(0, p), second };
  });
}

/** Forward and back over one scene; a state is (who spoke last, who speaks now). */
function run(sl: Slot[], points: Readonly<Record<string, number>>, look: 'pts' | 'pts2'): Float64Array[] {
  const T = sl.length, W = (n: string): number => points[n] ?? 0;
  // What it counts for that a turn has the speaker of the turn before (same), of the one before that (back), or another.
  const step = (t: number): [number, number, number] => {
    if (t && sl[t]!.turn.carried) return [1, Math.exp(-60), Math.exp(-60)];
    const f = follow(sl[t]!.turn, t ? sl[t - 1]!.turn : null);
    return [Math.exp(W(f.same)), Math.exp(W(f.back)), Math.exp(W(f.other))];
  };
  const NONE = [-1], who = (t: number): number[] => (t < 0 ? NONE : sl[t]!.cands);
  // Only three values, so one sum for each pair is enough: all as "another", then the one or two that are not, put right.
  const ev = sl.map((s) => { const e = s[look]; let top = -Infinity; for (const v of e) if (v > top) top = v; return e.map((v) => Math.exp(v - top)); });
  const level = (x: Float64Array): void => { let m = 0; for (let k = 0; k < x.length; k++) if (x[k]! > m) m = x[k]!; if (m > 0) for (let k = 0; k < x.length; k++) x[k]! /= m; };
  const fwd: Float64Array[] = [];
  for (let t = 0; t < T; t++) {
    const c2 = who(t - 2), c1 = who(t - 1), c0 = who(t), n1 = c1.length, n0 = c0.length, f = new Float64Array(n1 * n0), e = ev[t]!, was = fwd[t - 1];
    if (!was) f.set(e);
    else {
      const [same, back, other] = step(t), at2 = c0.map((c) => c2.indexOf(c));
      for (let j = 0; j < n1; j++) {
        let sum = 0;
        for (let i = 0; i < c2.length; i++) sum += was[i * n1 + j]!;
        for (let k = 0; k < n0; k++) {
          const i = at2[k]!;
          f[j * n0 + k] = e[k]! * (c0[k] === c1[j] ? same * sum : i < 0 ? other * sum : other * sum + (back - other) * was[i * n1 + j]!);
        }
      }
    }
    level(f);
    fwd.push(f);
  }
  let bwd = new Float64Array(who(T - 2).length * who(T - 1).length).fill(1);
  const res: Float64Array[] = new Array(T);
  for (let t = T - 1; t >= 0; t--) {
    const c1 = who(t - 1), c0 = who(t), n1 = c1.length, n0 = c0.length, f = fwd[t]!, m = new Float64Array(n0);
    let z = 0;
    for (let j = 0; j < n1; j++) for (let k = 0; k < n0; k++) { const v = f[j * n0 + k]! * bwd[j * n0 + k]!; m[k]! += v; z += v; }
    for (let k = 0; k < n0; k++) m[k]! /= z;
    res[t] = m;
    if (t) {
      const c2 = who(t - 2), n2 = c2.length, [same, back, other] = step(t), b = new Float64Array(n2 * n1), e = ev[t]!, at2 = c2.map((c) => c0.indexOf(c));
      for (let j = 0; j < n1; j++) {
        const k1 = c0.indexOf(c1[j]!);
        let sum = 0;
        for (let k = 0; k < n0; k++) if (k !== k1) sum += bwd[j * n0 + k]! * e[k]!;
        const base = other * sum + (k1 < 0 ? 0 : same * bwd[j * n0 + k1]! * e[k1]!);
        for (let i = 0; i < n2; i++) { const k = at2[i]!; b[i * n1 + j] = k < 0 || k === k1 ? base : base + (back - other) * bwd[j * n0 + k]! * e[k]!; }
      }
      level(b);
      bwd = b;
    }
  }
  return res;
}
