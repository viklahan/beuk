import { DEED, GESTURE, GIVEN, KIN, LINKER, NOT_NAME, PERSON_NOUN, PLACE_TAIL, PREP, SAY, TITLE_F, TITLE_FIRST, TITLE_M, isTitle, sameTitle, shortFor } from './words';
import type { Page } from './page';
import { tokensOf, type Tok } from './tokens';
import type { Known } from './types';

/* Who is in the book: every way each person is named, gathered under one person, with what the text says of their sex.
   No list of characters is needed; when the writer has one, it wins. */

export type G = 'm' | 'f' | '';
export type Read = { page: Page; title: string; toks: Tok[]; start: number[]; sec: number };

export type Form = {
  key: string;
  title: string;
  words: string[];
  shown: string;
  told: number;
  spoken: number;
  says: number;
  acts: number;
  /** Doings only a person does. */
  deeds: number;
  place: number;
  m: number;
  f: number;
  person: number;
  calls: number;
  roles: string[];
};
export type Person = {
  at: number;
  name: string;
  forms: Form[];
  /** What the text says: a title, or how often "he"/"she" follows the name. */
  sex: G;
  /** How the sex is known; '' when only the first name suggests it. */
  sexFrom: 'title' | 'pronoun' | 'noun' | 'known' | '';
  /** The best guess for following pronouns, first names allowed. */
  lean: G;
  told: number;
  weight: number;
  /** 'the porter': a person known by a noun, not a name. */
  noun: string;
  /** Is this name a person's at all, or a place's, a ship's, a people's? */
  human: boolean;
  /** `sex` rests on more than a stray word. */
  firm: boolean;
  /** The nouns the text sets beside the name: "Tobin, the painter". */
  roles: Set<string>;
  /** Family names borne, for "her mother" and "his brother". */
  last: Set<string>;
  /** Nouns the telling calls them by: "the doctor". */
  called: Set<string>;
  /** "He" and "she" told right after the noun, for those without a name. */
  he: [number, number];
  known?: Known;
};
export type Mention = {
  who: number;
  /** Token span. */
  a: number;
  b: number;
  sp: number;
  role: 'subj' | 'obj' | 'poss';
  /** Called to by name: "Come here, Anna." */
  call: boolean;
};

const JOIN = new Set(['de', 'van', 'von', 'der', 'den', 'la', 'le', 'du', 'di', 'da', 'del', 'ibn', 'bin', 'al', 'ter']);
const OF_TITLE = new Set(['king', 'queen', 'duke', 'duchess', 'lord', 'lady', 'count', 'countess', 'prince', 'princess', 'earl', 'baron', 'marquis', 'knave', 'bishop', 'mayor', 'father', 'mother']);

type Chunk = { a: number; b: number; title: string; words: string[]; place: boolean };

export type Book = { reads: Read[]; people: Person[]; mentions: Mention[][]; /** Per read: the mentions of each paragraph, as [from, to). */ of: number[][]; byForm: Map<string, number> };

export function peopleOf(pages: Page[], known: Known[], titles: string[] = []): Book {
  const reads = pages.map((page, sec) => ({ page, sec, title: titles[sec] ?? '', ...tokensOf(page) }));

  // --- which capitalised words are names -------------------------------------------------------------------------------
  const lower = new Map<string, number>(), mid = new Map<string, number>(), head = new Map<string, number>(), said = new Map<string, number>(), hailed = new Map<string, number>();
  const bump = (m: Map<string, number>, k: string, n = 1): void => void m.set(k, (m.get(k) ?? 0) + n);
  for (const r of reads) {
    r.toks.forEach((t, i) => {
      if (!t.word || r.page.paras[t.para]!.kind === 'heading') return;
      if (!t.cap) { bump(lower, t.low); return; }
      if (t.w.length > 1 && t.w === t.w.toUpperCase() && !/[.]/.test(t.w)) { bump(head, t.low); return; }
      bump(t.first ? head : mid, t.low);
      if (t.sp < 0) {
        const p = r.toks[i - 1], n = r.toks[i + 1];
        if ((p && p.sp < 0 && SAY.has(p.low)) || (n && n.sp < 0 && (SAY.has(n.low) || (t.first && (DEED.has(n.low) || GESTURE.has(n.low)))))) bump(said, t.low);
      } else {
        // "Dez, it's dead."
        const p = r.toks[i - 1], n = r.toks[i + 1];
        if ((!p || p.sp !== t.sp || p.para !== t.para || !p.word) && n && n.sp === t.sp && n.w === ',') bump(hailed, t.low);
      }
    });
  }
  const knownWords = new Set(known.flatMap((k) => [k.name, ...(k.aliases ?? [])]).flatMap((n) => n.toLowerCase().split(/\s+/)));
  const memo = new Map<string, boolean>();
  const nameLike = (w: string): boolean => {
    let v = memo.get(w);
    if (v === undefined) {
      const lo = lower.get(w) ?? 0, mi = mid.get(w) ?? 0, he = head.get(w) ?? 0, sa = said.get(w) ?? 0;
      if (SOUND.test(w) && !knownWords.has(w)) v = false;
      else if (knownWords.has(w) && w.length > 2 && !isTitle(w)) v = mi + he > lo || !NOT_NAME.has(w);
      else if (NOT_NAME.has(w)) v = GIVEN.has(w) && sa >= 2 && sa * 4 >= mi;
      else if (mi) v = mi >= lo * 2 || (GIVEN.has(w) && mi >= lo / 2) || (sa >= 2 && mi > lo);
      else v = lo === 0 && (GIVEN.has(w) || he >= 3 || sa > 0 || (he >= 2 && hailed.has(w)));
      memo.set(w, v);
    }
    return v;
  };

  // --- every place a name stands ---------------------------------------------------------------------------------------
  const forms = new Map<string, Form>();
  const found: { c: Chunk; form: Form }[][] = [];
  for (const r of reads) {
    const { toks } = r, list: { c: Chunk; form: Form }[] = [];
    for (let i = 0; i < toks.length; i++) {
      const t = toks[i]!;
      if (!t.word) continue;
      const c = chunkAt(r, i, nameLike, mid);
      if (!c) continue;
      const key = (c.title ? c.title + ' ' : '') + c.words.join(' ');
      let f = forms.get(key);
      if (!f) {
        const shown = toks.slice(c.a, c.b).map((x) => (x.w.length > 2 && x.w === x.w.toUpperCase() ? cap(x.low) : x.w)).join(' ');
        f = { key, title: c.title, words: c.words, shown, told: 0, spoken: 0, says: 0, acts: 0, deeds: 0, place: 0, m: 0, f: 0, person: 0, calls: 0, roles: [] };
        forms.set(key, f);
      }
      list.push({ c, form: f });
      if (toks[c.a]!.sp < 0) f.told++; else f.spoken++;
      if (c.place) f.place += 3;
      i = c.b - 1;
    }
    found.push(list);
  }
  // --- what the words round each name say of it --------------------------------------------------------------------------
  reads.forEach((r, x) => {
    const list = found[x]!;
    list.forEach(({ c, form }, k) => {
      const p = r.toks[c.a - 1], n = r.toks[c.b];
      const here = r.toks[c.a]!;
      if (here.sp >= 0) {
        if (isCall(r, c.a, c.b)) { form.person += 2; form.calls++; }
        return;
      }
      if ((p && p.para === here.para && SAY.has(p.low)) || (n && n.para === here.para && SAY.has(n.low) && !r.toks[c.b - 1]!.poss)) { form.says++; form.person += 3; }
      if (p && p.para === here.para && /^(?:in|at|from|near|through|towards?|across|around|outside|inside)$/.test(p.low) && !c.title) form.place += 1;
      const [m, f] = heOrShe(r, c.b, list[k + 1]?.c.a ?? r.toks.length);
      form.m += m; form.f += f;
      if (m || f) form.person += 1;
      const role = roleBeside(r, c.a, c.b);
      if (role) form.roles.push(role);
      if (n && n.para === here.para && n.word && !n.cap && !PREP.has(n.low) && !LINKER.has(n.low) && (!p || p.para !== here.para || !p.word || !PREP.has(p.low))) { form.acts++; if (DEED.has(n.low)) form.deeds++; }
    });
  });

  // Two names in one sentence of the telling are, as a rule, two people.
  const apart = new Map<string, number>();
  reads.forEach((r, x) => {
    let sent: string[] = [], last = -1;
    const flush = (): void => {
      const u = [...new Set(sent)].sort();
      for (let a = 0; a < u.length; a++) for (let b = a + 1; b < u.length; b++) bump(apart, u[a]! + '|' + u[b]!);
      sent = [];
    };
    for (const { c, form } of found[x]!) {
      const t = r.toks[c.a]!;
      if (t.sp >= 0) continue;
      if (last >= 0) {
        let cut = r.toks[last]!.para !== t.para;
        for (let k = last; k < c.a && !cut; k++) if (r.toks[k]!.sp >= 0 || /^[.!?;:(\u2014]$/.test(r.toks[k]!.w)) cut = true;
        if (cut) flush();
      }
      sent.push(form.key);
      last = c.b - 1;
    }
    flush();
  });

  // So are two who are given speeches one after the other.
  const pair = (a: Form, b: Form): void => { if (a !== b) bump(apart, a.key < b.key ? a.key + '|' + b.key : b.key + '|' + a.key); };
  reads.forEach((r, x) => {
    let last: Form | null = null, was = -9;
    const list = found[x]!;
    for (let i = 0, z = 0; i < list.length; i = z) {
      const para = r.toks[list[i]!.c.a]!.para, by: Form[] = [];
      for (z = i; z < list.length && r.toks[list[z]!.c.a]!.para === para; z++) {
        const { c, form } = list[z]!, p = r.toks[c.a - 1], n = r.toks[c.b];
        if (r.toks[c.a]!.sp < 0 && !r.toks[c.b - 1]!.poss && ((p && p.para === para && p.sp < 0 && SAY.has(p.low)) || (n && n.para === para && n.sp < 0 && SAY.has(n.low)))) by.push(form);
      }
      if (by.length !== 1) continue;
      if (last && was === para - 1) pair(last, by[0]!);
      last = by[0]!;
      was = para;
    }
  });

  const people = gather([...forms.values()], known, apart);
  const byForm = new Map<string, number>();
  for (const p of people) for (const f of p.forms) byForm.set(f.key, p.at);
  // "Ana and Bea": one is a person, so the other is.
  reads.forEach((r, x) => found[x]!.forEach(({ c, form }, k) => {
    const n = found[x]![k + 1];
    if (!n || n.c.a !== c.b + 1 || r.toks[c.b]!.low !== 'and' || r.toks[c.a]!.para !== r.toks[n.c.a]!.para) return;
    const a = people[byForm.get(form.key) ?? 0]!, b = people[byForm.get(n.form.key) ?? 0]!;
    if (a.at && b.at && a.human !== b.human && !form.place && !n.form.place && (a.human ? b : a).forms.some((f) => f.acts > 0)) a.human = b.human = true;
  }));

  // "The duchess" is whichever duchess this chapter is about.
  const ranks = new Map<number, Person[]>();
  for (const p of people) {
    const w = p.forms.length === 1 && !p.known && !p.forms[0]!.title && p.forms[0]!.words.length === 1 ? p.forms[0]!.words[0]! : '';
    if (!w || !isTitle(w) || KIN.has(w) || /^(?:miss|sir|lord|lady|master|madame|monsieur|saint|nanny|nurse)$/.test(w)) continue;
    const own = people.filter((q) => q !== p && q.forms.some((f) => f.title === w || (f.words[0] === w && f.words[1] === 'of')));
    if (own.length && p.told < 8 * own.reduce((s, q) => s + q.told, 0)) ranks.set(p.at, own);
  }
  const mentions: Mention[][] = [], of: number[][] = [];
  reads.forEach((r, x) => {
    const list: Mention[] = [], cut: number[] = [];
    let para = 0;
    cut.push(0);
    for (const { c, form } of found[x]!) {
      const who = byForm.get(form.key);
      if (who === undefined) continue;
      const t = r.toks[c.a]!;
      while (para < t.para) { cut.push(list.length); para++; }
      list.push({ who, a: c.a, b: c.b, sp: t.sp, role: roleOf(r, c.a, c.b), call: t.sp >= 0 && isCall(r, c.a, c.b) });
    }
    while (cut.length <= r.page.paras.length) cut.push(list.length);
    if (ranks.size) list.forEach((m, k) => {
      const own = ranks.get(m.who);
      if (!own) return;
      const fits = (y: Mention | undefined): boolean => !!y && own.some((p) => p.at === y.who);
      let a = k - 1, b = k + 1;
      while (a >= 0 && !fits(list[a])) a--;
      while (a < 0 && b < list.length && !fits(list[b])) b++;
      if (a >= 0) m.who = list[a]!.who;
      else if (b < list.length) m.who = list[b]!.who;
      else if (own.length === 1) m.who = own[0]!.at;
    });
    mentions.push(list);
    of.push(cut);
  });
  return { reads, people, mentions, of, byForm };
}

/** "H'm", "Pfft": a sound, no name. */
const SOUND = /^[^aeiouy\u00c0-\u024f]+$|^(?:h'm|hm|eh|aha|oho|haha|ha-ha|er|ooh|aah|ugh|oof|psst|shh?|tut|tut-tut|la|lor|lawks|cheers|bravo|hullo|halloa?)$/;

/** A name starting at token i: a title and the words after it, or a run of name-like words. */
function chunkAt(r: Read, i: number, nameLike: (w: string) => boolean, mid: Map<string, number>): Chunk | null {
  const { toks } = r, t = toks[i]!;
  const next = (j: number): Tok | null => {
    const a = toks[j - 1], b = toks[j];
    return a && b && b.word && b.para === a.para && b.sp === a.sp && !a.poss && b.s - a.e <= 80 && r.page.text.slice(a.e, b.s).trim() === '' ? b : null;
  };
  const nameTok = (b: Tok | null): boolean => !!b && b.cap && (nameLike(b.low) || (b.w.includes('-') && !b.first && !NOT_NAME.has(b.low)));
  let title = '', j = i;
  if (isTitle(t.low) && (t.cap || /^(?:aunt|auntie|uncle)$/.test(t.low)) && !(/^(?:brother|sister|cousin)$/.test(t.low) && !next(i + 1)?.cap)) {
    const n = next(i + 1), abbr = /^(?:mrs?|ms|dr|st|m|mme|mlle|prof|rev|sgt|capt|lt|col|gen)\.?$/.test(t.low);
    if (n && n.cap && (nameTok(n) || (abbr && !isTitle(n.low)) || (t.cap && !n.first && !NOT_NAME.has(n.low) && !isTitle(n.low)))) { title = sameTitle(t.low); j = i + 1; }
    else if (t.cap && n && n.cap && isTitle(n.low) && nameTok(next(i + 2))) { title = sameTitle(n.low); j = i + 2; }
    else if (t.cap && n?.low === 'of' && OF_TITLE.has(t.low)) {
      const o = next(i + 2), o2 = o && /^(?:the)$/.test(o.low) ? next(i + 3) : o;
      if (o2?.cap) { const b = i + (o === o2 ? 3 : 4); return { a: i, b, title: '', words: toks.slice(i, b).map((x) => x.low), place: false }; }
      return { a: i, b: i + 1, title: '', words: [t.low], place: false };
    } else if (t.cap && !abbr && t.low !== 'miss' && t.low !== 'saint' && (!t.first || r.toks[i - 1]?.low === 'the' || KIN.has(t.low) || (/^(?:nanny|nurse|colonel|captain|doctor|sergeant|inspector|professor|grandma|granny)$/.test(t.low) && !!n && !n.cap && (SAY.has(n.low) || /^(?:was|had|did|rose|took|went|came|sat|stood|shook)$|[^e]ed$/.test(n.low))))) {
      // "the King", "Mother", "Doctor": the title is the name. At the head of a sentence only kin stand without "the".
      return { a: i, b: i + 1, title: '', words: [sameTitle(t.low)], place: false };
    } else return null;
  }
  const words: string[] = [];
  let b = j;
  for (;;) {
    const x = b === i ? t : b === j && title ? toks[b]! : next(b);
    if (!x) break;
    if (x.cap && ((title && !words.length) || nameTok(x) || (words.length > 0 && !x.first && !NOT_NAME.has(x.low) && (mid.get(x.low) ?? 0) >= 2 && !PERSON_NOUN.has(x.low))) && !(words.length && isTitle(x.low) && !nameLike(x.low))) { words.push(x.low); b++; if (x.poss) break; continue; }
    if (words.length && JOIN.has(x.low)) {
      const y = toks[b + 1];
      if (y && y.cap && y.para === x.para && y.sp === x.sp && nameTok(y)) { words.push(x.low); b++; continue; }
    }
    break;
  }
  if (!words.length) return null;
  const last = words[words.length - 1]!;
  const after = next(b);
  let place = !title && words.length > 1 && PLACE_TAIL.has(last);
  if (!title && after && after.cap && PLACE_TAIL.has(after.low)) { place = true; words.push(after.low); b++; }
  if (words.length > 5) return null;
  return { a: i, b, title, words, place };
}

/** "Tobin Marsh, the painter," / "the painter, Tobin," / "his wife Anna": the noun that stands beside a name. */
function roleBeside(r: Read, a: number, b: number): string {
  const { toks } = r, here = toks[a]!;
  const same = (t: Tok | undefined): t is Tok => !!t && t.para === here.para && t.sp === here.sp;
  if (toks[b - 1]!.poss) return '';
  if (same(toks[b]) && toks[b]!.w === ',' && same(toks[b + 1]) && /^(?:the|a|an|his|her|their|my|our)$/.test(toks[b + 1]!.low)) {
    for (let k = b + 2; k < b + 6; k++) { const t = toks[k]; if (!same(t) || !t.word || t.cap) break; if (PERSON_NOUN.has(t.low) && !toks[k]!.poss) return t.low; }
  }
  // "Anna was a painter"
  if (same(toks[b]) && /^(?:was|is)$/.test(toks[b]!.low) && same(toks[b + 1]) && /^(?:the|a|an)$/.test(toks[b + 1]!.low)) {
    for (let k = b + 2; k < b + 6; k++) { const t = toks[k]; if (!same(t) || !t.word || t.cap) break; if (PERSON_NOUN.has(t.low) && !toks[k]!.poss) return t.low; }
  }
  const p = toks[a - 1]?.w === ',' ? toks[a - 2] : toks[a - 1];
  if (same(p) && p.word && PERSON_NOUN.has(p.low) && !p.poss && !p.cap && (toks[a - 1]!.w !== ',' || (same(toks[b]) && !toks[b]!.word))) {
    for (let k = a - 2; k > a - 6 && same(toks[k]); k--) if (/^(?:the|his|her|their|my|our)$/.test(toks[k]!.low)) return p.low;
  }
  return '';
}

/** Is the name in this speech called out to someone, set off by its commas? */
export function isCall(r: Read, a: number, b: number): boolean {
  const { toks } = r, here = toks[a]!;
  let p = toks[a - 1];
  // "my dear Anna", "old Tom", "Oh Anna", "Yes Anna"
  let k = a - 1;
  while (p && p.sp === here.sp && p.para === here.para && /^(?:my|dear|dearest|old|poor|darling|little|oh|o|ah|yes|no|well|good|hello|hi|hey|thanks|please|sorry|sweet|beloved|now|and|but|morning|evening|night|afternoon|goodbye|good-bye|you|thank)$/.test(p.low)) p = toks[--k];
  const opens = !p || p.sp !== here.sp || p.para !== here.para || !p.word;
  if (p && p.sp === here.sp && p.para === here.para && p.word) return false;
  const n = toks[b];
  if (toks[b - 1]!.poss) return false;
  const shuts = !n || n.sp !== here.sp || n.para !== here.para || !n.word;
  if (!opens || !shuts) return false;
  const bare = (t: Tok | undefined): boolean => !t || t.sp !== here.sp || t.para !== here.para || /^["\u201c\u2018\u00ab'\u201d]$/.test(t.w);
  // "Anna, Tom, and Joe": a list of names, no call.
  if (n && /^,$/.test(n.w) && p && p.w === ',') {
    const q = toks[b + 1], o = toks[k - 1];
    if ((q && q.cap && !q.first && toks[b + 2] && !toks[b + 2]!.word) || (o && o.cap && !o.first && o.w !== 'I')) return false;
    if (q && /^(?:who|which|whose|the|a|an|and)$/.test(q.low)) return false;
  }
  if (n && n.w === ',' && bare(p)) { const q = toks[b + 1]; if (q && /^(?:who|which|whose)$/.test(q.low)) return false; if (q && q.low === 'and' && toks[b + 2]?.cap) return true; }
  if (p && /^[-\u2014\u2013;:(]/.test(p.w) && !(n && /^[!?]/.test(n.w))) return false;
  // Alone between stops it may be an answer: "Who was it?" "Anna."
  if (bare(p) && (!n || bare(n) || (n.w === '.' && bare(toks[b + 1])))) return false;
  return true;
}

const NO_NOUN = /^(?:to|and|or|but|in|on|at|with|for|from|by|of|up|down|away|out|off|over|back|as|that|if|when|while|again|too|so|then|now|the|a|an|this|he|she|it|they|not|very|was|is|had|into|through|about|how|what|why|where|there|here|more|all|alone|go|come|be|do|know|see|say|tell|think|feel|look|take|get|have|make|than|because|before|after|until|without|across|along|toward|towards|against|under|a-?)$/;

/** Does "and" or "but", with no more than a word or two of time after it, open the clause of the word at token i? */
function joined(toks: Tok[], i: number, from: number): boolean {
  for (let k = i - 1; k >= from && k > i - 6; k--) {
    if (/^(?:and|but)$/.test(toks[k]!.low)) return true;
    if (!/^(?:then|after|a|an|in|moment|while|minute|soon|at|last|once|now|presently|,)$/.test(toks[k]!.low || toks[k]!.w)) return false;
  }
  return false;
}

/** After a name: does the text go on with "he" or with "she"? */
export function heOrShe(r: Read, from: number, stop: number): [number, number] {
  const { toks } = r, here = toks[from - 1]!;
  let m = 0, f = 0, stops = 0;
  for (let i = from; i < Math.min(stop, from + 40); i++) {
    const t = toks[i];
    if (!t || t.para !== here.para) break;
    if (t.sp >= 0) continue;
    if (!t.word) { if (/^[.!?]$/.test(t.w) && ++stops > 1) break; continue; }
    const w = stops ? 0.6 : 1;
    if (stops && !t.first && !m && !f) { if (/^(?:the|a|an|it|they|i|we|there)$/.test(toks[i - 1]?.low ?? '')) break; }
    // "Mei began to laugh, and after a while he did too": that is someone else.
    if (!stops && (t.low === 'he' || t.low === 'she') && /^(?:did|too)$/.test(toks[i + 1]?.low ?? '') && joined(toks, i, from)) { if (t.low === 'he') f += 0.6; else m += 0.6; break; }
    if (t.low === 'he') { m += w; break; }
    if (t.low === 'she') { f += w; break; }
    if (t.low === 'himself') { m += 2; break; }
    if (t.low === 'herself') { f += 2; break; }
    if (t.low === 'his') { m += w; break; }
    if (t.low === 'her') {
      const n = toks[i + 1];
      if (n && n.word && !NO_NOUN.test(n.low) && !/ly$/.test(n.low)) { f += w; }
      else if (n) { /* "looked at her": someone else */ }
      break;
    }
    if (t.low === 'him') break;
  }
  return [m, f];
}

export function roleOf(r: Read, a: number, b: number): Mention['role'] {
  const { toks } = r, here = toks[a]!;
  if (toks[b - 1]!.poss) return 'poss';
  let k = a - 1;
  while (k >= 0 && toks[k]!.para === here.para && /^(?:the|a|an|old|young|poor|little|dear|his|her|my|their|our)$/.test(toks[k]!.low)) k--;
  const p = toks[k];
  if (!p || p.para !== here.para || p.sp !== here.sp || !p.word) return 'subj';
  if (PREP.has(p.low)) return 'obj';
  if (/^(?:and|then|but|when|while|as|because|that|if|before|after|until|since|so|where|for|though|although|once|now|did|had|was|could|would|should|might|how|why|what)$/.test(p.low)) return 'subj';
  if (SAY.has(p.low) && !/^(?:told|asked|tells|asks|called|calls)$/.test(p.low)) return 'subj';
  if (/ly$/.test(p.low)) return 'subj';
  return /(?:ed|ing|es)$/.test(p.low) || /^(?:saw|met|left|gave|took|heard|told|let|made|kept|found|caught|held|sent|brought|thought|knew|felt|put|got|see|hear|tell|give|make|help|join|kiss|leave|watch|be|like|love)$/.test(p.low) ? 'obj' : 'subj';
}

// --- one person under each of their names ----------------------------------------------------------------------------------

const sexOfTitle = (t: string): G => (TITLE_M.has(t) ? 'm' : TITLE_F.has(t) ? 'f' : '');
export const cap = (w: string): string => w.replace(/^\p{L}/u, (c) => c.toUpperCase());

export const newPerson = (at: number, name: string): Person => ({ at, name, forms: [], sex: '', sexFrom: '', lean: '', told: 0, weight: 0, noun: '', human: at === 0, firm: false, roles: new Set(), last: new Set(), called: new Set(), he: [0, 0] });

function gather(all: Form[], known: Known[], apart: Map<string, number>): Person[] {
  const people: Person[] = [newPerson(0, 'Narrator')];
  const taken = new Map<Form, Person>();
  const total = (f: Form): number => f.told + f.spoken * 0.5;
  const put = (f: Form, p: Person): void => { if (!taken.has(f)) { taken.set(f, p); p.forms.push(f); } };
  const make = (name: string): Person => { const p = newPerson(people.length, name); people.push(p); return p; };
  const formSex = (f: Form): G => {
    const t = sexOfTitle(f.title) || (f.words.length === 1 ? sexOfTitle(f.words[0]!) : '');
    if (t) return t;
    if (f.m + f.f >= 2 && Math.max(f.m, f.f) >= 2.5 * Math.min(f.m, f.f)) return f.m > f.f ? 'm' : 'f';
    return GIVEN.get(f.words[0]!) ?? '';
  };

  // "the Lanes": a family, not a person.
  const last1 = new Set(all.filter((f) => f.words.length === 1 || f.title).map((f) => f.words[f.words.length - 1]!));
  all = all.filter((f) => { const w = f.words[f.words.length - 1]!; return !(/s$/.test(w) && last1.has(w.slice(0, -1)) && !f.says); });

  // The writer's own list first: it wins.
  const split = (n: string): { title: string; words: string[] } => {
    const w = n.toLowerCase().replace(/\u2019/g, "'").replace(/[,"()]/g, ' ').trim().split(/\s+/).filter((x, i) => i > 0 || x !== 'the');
    return w.length > 1 && isTitle(w[0]!) ? { title: sameTitle(w[0]!), words: w.slice(1) } : { title: '', words: w };
  };
  const keyOf = (n: string): string => { const s = split(n); return (s.title ? s.title + ' ' : '') + (s.words.length === 1 && !s.title ? sameTitle(s.words[0]!) : s.words.join(' ')); };
  const wanted = known.filter((k) => k.name.trim()).map((k) => {
    const p = make(k.name.trim());
    p.known = k;
    const pro = (k.pronouns ?? '').toLowerCase();
    if (/\b(?:he|him|his|male|man|boy|m)\b/.test(pro) && !/\bshe\b/.test(pro)) p.sex = 'm';
    else if (/\b(?:she|her|hers|female|woman|girl|f)\b/.test(pro) && !/\bhe\b/.test(pro)) p.sex = 'f';
    if (p.sex) p.sexFrom = 'known';
    return p;
  });
  const byKey = new Map(all.map((f) => [f.key, f] as const));
  for (const p of wanted) for (const n of [p.known!.name, ...(p.known!.aliases ?? [])]) { const f = byKey.get(keyOf(n)); if (f) put(f, p); }

  const full = all.filter((f) => f.words.length > 1 && !taken.has(f) && !(f.place > f.person && !f.title)).sort((a, b) => total(b) - total(a));
  const rest = all.filter((f) => f.words.length === 1 && !taken.has(f)).sort((a, b) => total(b) - total(a));
  type Slot = { p: Person; first: string; last: string; sex: G; wife: boolean; w: number };
  /** The sex of a person so far, from every name put to them. */
  const sexSoFar = (s: Slot): G => {
    if (s.sex) return s.sex;
    let m = 0, f = 0;
    for (const x of s.p.forms) { const t = sexOfTitle(x.title); if (t) return t; m += x.m; f += x.f; }
    return m + f >= 1 && Math.max(m, f) >= 2.5 * Math.min(m, f) ? (m > f ? 'm' : 'f') : '';
  };
  const slots: Slot[] = [];
  for (const p of wanted) {
    for (const n of [p.known!.name, ...(p.known!.aliases ?? [])]) {
      const s = split(n);
      const one = s.words.length === 1;
      slots.push({ p, first: one ? (s.title && !TITLE_FIRST.has(s.title) ? '' : s.words[0]!) : s.words[0]!, last: one ? (s.title && !TITLE_FIRST.has(s.title) ? s.words[0]! : '') : s.words[s.words.length - 1]!, sex: p.sex || sexOfTitle(s.title), wife: false, w: 1e6 });
    }
  }
  /** Do these forms stand side by side too often to be one person? */
  const two = (a: Iterable<string>, b: Iterable<string>): boolean => {
    let n = 0, na = 0, nb = 0;
    const B = [...b];
    for (const y of B) nb += byKey.get(y)?.told ?? 0;
    for (const x of a) {
      na += byKey.get(x)?.told ?? 0;
      for (const y of B) if (x !== y) n += apart.get(x < y ? x + '|' + y : y + '|' + x) ?? 0;
    }
    return (n >= 2 && n >= 0.025 * Math.min(na, nb)) || (n >= 1 && n >= 0.045 * Math.min(na, nb));
  };
  const apartFrom = (f: Form, p: Person): boolean => !p.known && two([f.key], p.forms.map((x) => x.key));
  const agree = (a: G, b: G): boolean => !a || !b || a === b;
  const alike = (a: string, b: string): boolean => a === b || shortFor(a, b) || shortFor(b, a);
  // "Mr. John Lane" where plain "Mr. Lane" is all over the book is the other Mr. Lane.
  const other = (f: Form, last: string): boolean => {
    if (!f.title || TITLE_FIRST.has(f.title)) return false;
    const n = byKey.get(f.title + ' ' + last)?.told ?? 0;
    return f.told >= 5 && n >= 40 && n >= 5 * f.told;
  };
  for (const f of full) {
    const first = f.words[0]!, last = f.words[f.words.length - 1]!, sex = formSex(f);
    // "Mrs. John Pell" is his wife, not he.
    const wife = (f.title === 'mrs' && GIVEN.get(first) === 'm') || (!f.title && /^(?:begum|bibi|khanum)$/.test(last));
    const same = slots.find((s) => s.last === last && s.first === first && s.wife === wife && agree(s.sex, sexOfTitle(f.title)) && !apartFrom(f, s.p))
      ?? slots.find((s) => s.last === last && s.first && s.first !== first && alike(first, s.first) && !(f.told >= 5 && (byKey.get(s.first + ' ' + last)?.told ?? 0) >= 5) && s.wife === wife && agree(s.sex, sexOfTitle(f.title)) && (s.w >= 1e6 || (!two([f.key, first, 'sir ' + first], [...s.p.forms.map((x) => x.key), s.first, 'mr ' + last, 'sir ' + s.first])
        && two([s.first], ['mr ' + last]) === two([first], ['mr ' + last]))))
      ?? slots.find((s) => s.w >= 1e6 && s.first && alike(first, s.first) && !s.last);
    if (same) { put(f, same.p); same.w += same.w < 1e6 ? total(f) : 0; if (!same.sex) same.sex = sex; continue; }
    const p = make(f.shown);
    put(f, p);
    if (other(f, last)) { slots.push({ p, first, last: '', sex, wife, w: total(f) }); continue; }
    slots.push({ p, first: /^of$|^the$/.test(f.words[1] ?? '') ? '' : first, last: /^of$/.test(f.words[1] ?? '') ? '' : last, sex, wife, w: total(f) });
  }
  const pick = (list: Slot[], times = 5): Slot | null => {
    const one = new Map<Person, Slot>();
    for (const s of list) { const o = one.get(s.p); if (!o || s.w > o.w) one.set(s.p, s); }
    const l = [...one.values()].sort((a, b) => b.w - a.w);
    if (l.length === 1) return l[0]!;
    return l.length > 1 && l[0]!.w >= times * l[1]!.w ? l[0]! : null;
  };
  // A first name alone, before the surnames: "Oona", then "Mrs. Lund".
  for (const f of rest) {
    const w = f.words[0]!;
    if (f.title && !TITLE_FIRST.has(f.title)) {
      // "Miss Oona", "Mr. Tobin": a first name behind the title, when it is one elsewhere.
      if (slots.some((s) => s.last === w) || !COURTESY.has(f.title)) continue;
      const s = pick(slots.filter((x) => x.first === w && agree(x.sex, sexOfTitle(f.title)) && !apartFrom(f, x.p)));
      if (s) put(f, s.p);
      continue;
    }
    if (f.title === 'saint') continue;
    if (f.title && /^(?:aunt|uncle)$/.test(f.title)) {
      const s = pick(slots.filter((x) => x.first === w && agree(x.sex, sexOfTitle(f.title)) && !apartFrom(f, x.p))) ?? pick(slots.filter((x) => x.last === w && agree(x.sex, sexOfTitle(f.title)) && !apartFrom(f, x.p)));
      if (s) { put(f, s.p); continue; }
      const p = make(f.shown);
      put(f, p);
      slots.push({ p, first: w, last: '', sex: sexOfTitle(f.title), wife: false, w: total(f) });
      continue;
    }
    if (slots.some((s) => s.last === w) && !slots.some((s) => s.first === w)) continue;
    const sex = f.title ? sexOfTitle(f.title) : formSex(f);
    const s = (f.title ? pick(slots.filter((x) => x.first === w && x.p.forms.some((y) => y.title === f.title && y.words[0] === w))) : null)
      ?? pick(slots.filter((x) => x.first === w && !x.wife && agree(x.sex, sexOfTitle(f.title)) && !(f.title && apartFrom(f, x.p))))
      ?? (GIVEN.has(w) && !f.title ? pick(slots.filter((x) => x.first && x.first !== w && !x.wife && alike(w, x.first) && agree(x.sex, sex) && !apartFrom(f, x.p) && ![...titlesOf(x.p)].some((t) => TITLE_FIRST.has(t)))) : null);
    if (s) { put(f, s.p); if (s.w < 1e6) s.w += total(f); }
  }
  // "Bramble-the-Bear" is "Bramble" or "Bear".
  for (const f of rest) {
    const m = /^(\p{L}+)-the-(\p{L}+)$/u.exec(f.words[0]!);
    if (m && !taken.has(f)) slots.push({ p: (() => { const p = make(cap(f.shown)); put(f, p); return p; })(), first: m[1]!, last: m[2]!, sex: '', wife: false, w: total(f) });
  }
  // Surnames, with a title and without.
  for (const f of rest) {
    if (taken.has(f)) continue;
    const w = f.words[0]!, ts = sexOfTitle(f.title);
    if (f.title) {
      const like = slots.filter((s) => s.last === w && agree(sexSoFar(s), ts) && (f.title === 'mrs' || !s.wife));
      // "Miss Lane" and "Mrs. Lane" are two people; so are "Mr. Lane" and "Colonel Lane" once both are used.
      const fits = like.filter((s) => { const own = titlesOf(s.p); return !own.size || own.has(f.title) || !clash(own, f.title); }).filter((s) => !apartFrom(f, s.p));
      // "Miss Lane" is the eldest; her sisters are "Miss Anna Lane".
      const s = pick(fits.filter((x) => x.p.forms.some((y) => y.title === f.title && y.words.length > 1))) ?? pick(fits, /^(?:mrs|lady)$/.test(f.title) ? Infinity : 5) ?? (f.title === 'miss' ? pick(fits.filter((x) => x.first && !x.p.forms.some((y) => y.title === 'miss' && y.words[0] === x.first)), 1) : null);
      if (s) { put(f, s.p); if (!s.sex) s.sex = ts; if (s.w < 1e6) s.w += total(f); continue; }
      const p = make(f.shown);
      put(f, p);
      slots.push({ p, first: '', last: w, sex: ts || formSex(f), wife: false, w: total(f) });
    }
  }
  for (const f of rest) {
    if (taken.has(f)) continue;
    const w = f.words[0]!, sex = f.m + f.f >= 2 ? formSex(f) : '';
    let like = slots.filter((s) => s.last === w && !s.wife && agree(sexSoFar(s), sex));
    if (new Set(like.map((x) => x.p)).size > 1) like = like.filter((s) => !apartFrom(f, s.p));
    let s = pick(like, 3);
    // A bare surname is a man's by custom in older books, when one man bears it.
    if (!s && like.length > 1) { like = like.filter((x) => x.sex === (sex || 'm')); s = pick(like, 2); }
    if (s) { put(f, s.p); if (s.w < 1e6) s.w += total(f); continue; }
    if (f.place > f.person + f.acts && !f.says) continue;
    const p = make(cap(f.shown));
    put(f, p);
    slots.push({ p, first: w, last: '', sex: formSex(f), wife: false, w: total(f) });
  }

  for (const p of people) {
    if (!p.at) continue;
    let m = 0, f = 0, title: G = '', says = 0, calls = 0, place = 0, titled = false;
    for (const x of p.forms) {
      m += x.m; f += x.f; says += x.says; calls += x.calls; place += x.place;
      p.told += x.told;
      p.weight += total(x);
      titled ||= !!x.title || (x.words.length === 1 && (isTitle(x.words[0]!) || PERSON_NOUN.has(x.words[0]!)));
      for (const y of x.roles) p.roles.add(y);
      const t = sexOfTitle(x.title) || (x.words.length === 1 && !x.title ? sexOfTitle(x.words[0]!) : '') || (x.words[1] === 'of' ? sexOfTitle(x.words[0]!) : '');
      if (t && !title) title = t;
    }
    for (const s of slots) if (s.p === p && s.last) p.last.add(s.last);
    if (!p.known) p.name = bestName(p);
    const most = Math.max(m, f), least = Math.min(m, f);
    if (!p.sex && title) { p.sex = title; p.sexFrom = 'title'; }
    if (!p.sex && most >= 1 && most >= 2 * least) { p.sex = m > f ? 'm' : 'f'; p.sexFrom = 'pronoun'; }
    p.lean = p.sex;
    const first = p.forms.map((x) => (x.title && !TITLE_FIRST.has(x.title) && x.words.length === 1 ? undefined : GIVEN.get(x.words[0]!))).find((x) => x !== undefined);
    // One stray "he" does not overrule what the name usually is while following pronouns.
    if (first && (!p.lean || (p.sexFrom === 'pronoun' && most < 3))) p.lean = first;
    if (!p.lean && most >= 3 && most >= 1.4 * least) p.lean = m > f ? 'm' : 'f';
    p.firm = p.sexFrom === 'title' || p.sexFrom === 'known' || (!!first && first === p.lean) || (most >= 6 && most >= 4 * least);
    const share = p.told ? place / p.told : 0, deeds = p.forms.reduce((s, f) => s + f.deeds, 0);
    p.human = !!p.known || titled || first !== undefined || says > 0 || calls > 1 || (share < 0.15 && ((calls > 0 && p.told > 0) || (deeds > 0 && deeds >= 0.15 * p.told))) || (most >= 0.12 * p.told && most >= 1 && most >= 3 * least && share < 0.15 && !/(?:ian|ish|ese|ean)s?$/.test(p.forms[0]?.words.at(-1) ?? ''));
    if (p.human && !p.known && !titled && share > 0.3 && says < 3) p.human = calls > 2;
  }
  return people;
}

const titlesOf = (p: Person): Set<string> => new Set(p.forms.map((f) => f.title).filter(Boolean));
const COURTESY = new Set(['mr', 'mrs', 'miss', 'ms', 'master', 'monsieur', 'madame', 'mademoiselle', 'signor', 'signora', 'sir', 'lady', 'lord']);
/** Would this title make another person of them? */
function clash(own: Set<string>, t: string): boolean {
  if (own.has(t)) return false;
  if (/^(?:mrs|miss)$/.test(t) && [...own].some((o) => !COURTESY.has(o))) return true;
  if (t === 'mrs' || t === 'lady') return own.has('miss');
  if (t === 'miss') return own.has('mrs') || own.has('lady');
  if (!COURTESY.has(t) && (own.has('mrs') || own.has('miss'))) return true;
  if (!COURTESY.has(t)) return [...own].some((o) => !COURTESY.has(o));
  return false;
}

/** The name used most, filled out by a fuller one that is really used too: "Quill" is "Marian Quill". */
function bestName(p: Person): string {
  const n = (f: Form): number => f.told + f.spoken * 0.5;
  const list = [...p.forms].sort((a, b) => n(b) - n(a)), top = list[0];
  if (!top) return p.name;
  if (top.words.length > 1) return top.shown;
  const fuller = list.filter((f) => f.words.length > 1 && f.words.includes(top.words[0]!) && (n(f) >= 0.1 * n(top) || (n(f) >= 2 && !(top.title && !TITLE_FIRST.has(top.title)))));
  // A courtesy title is dropped from a full name when the name also stands without it.
  const bare = fuller.find((f) => !f.title);
  return (bare && n(bare) * 4 >= n(fuller[0]!) ? bare : fuller[0] ?? top).shown;
}

/** Make one person of two: `b`'s names and places become `a`'s. */
export function join(book: Book, a: number, b: number): void {
  const p = book.people[a]!, q = book.people[b]!;
  p.forms.push(...q.forms);
  p.told += q.told; p.weight += q.weight;
  for (const x of q.roles) p.roles.add(x);
  for (const x of q.last) p.last.add(x);
  if (!p.sex || (p.sexFrom === 'pronoun' && q.sexFrom === 'title')) { p.sex = q.sex || p.sex; p.sexFrom = q.sexFrom || p.sexFrom; }
  if (!p.lean || (!p.firm && q.firm)) p.lean = q.lean || p.lean;
  p.he[0] += q.he[0]; p.he[1] += q.he[1];
  p.firm ||= q.firm; p.human ||= q.human;
  if (q.known && !p.known) { p.known = q.known; p.name = q.name; }
  if (q.noun) p.called.add(q.name);
  for (const x of q.called) p.called.add(x);
  if (p.noun && !q.noun) { p.name = q.name; p.noun = ''; }
  if (!p.known && a) p.name = p.forms.length ? bestName(p) : p.name;
  q.forms = []; q.weight = 0; q.told = 0; q.human = false; q.noun = '';
  for (const [k, v] of book.byForm) if (v === b) book.byForm.set(k, a);
  for (const l of book.mentions) for (const m of l) if (m.who === b) m.who = a;
}
