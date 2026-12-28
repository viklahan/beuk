import type { Age, Cast, Known, Line, LineAs, Script, SectionIn, Sex } from './types';
import { join, newPerson, peopleOf, type Book, type G, type Mention, type Person, type Read } from './people';
import { plainText, quoteMarks, readPage, type Para } from './page';
import { isPlain, sameByCalls, turnsOf, type Reader, type Ref, type Turn } from './turns';
import { settle, slotsOf, type Choice } from './decide';
import { oneAndTheSame } from './nouns';
import { tellerOf } from './teller';
import { sayIt } from './spoken';
import { cueOf, farVoice, HANGS_UP, isWritten, lateCue, nearVoice, ownCue, PICKS_UP, RINGS, shownWriting, writtenBy } from './delivery';
import { CHILD_WORD, OLD_WORD, PERSON_NOUN, YOUNG_WORD, isTitle } from './words';

/* Turns chapters into lines, each with its speaker. Pure: no network, nothing learned while it runs; the same text gives the
   same script. The lines of a section always join back into its text, character for character. */

/** How likely a speaker must be before the reader says "sure", by what points at them. Set on novels the points had not
    seen, so that of the speeches called sure about two in a hundred are wrong. `plain`: "said Anna", right beside the speech. */
const SURE = { plain: 0.9, name: 0.99, I: 0.9, noun: 0.95, he: 0.99, other: 0.993 };

/** Below this likelihood the narrator reads the speech. On eight novels the reader had never seen, this took the lines
    in a wrong person's voice from 21 in a hundred to 11, and gave the narrator 16 in a hundred. */
const FAINT = 0.6;

type Piece = { s: number; e: number; who: number; as: LineAs; sure: boolean; p?: number; why: string; kind: 'told' | 'said' | 'heading' | 'break' | 'letter' };
/** "She thought" beside an unmarked thought: how often it was "he" and how often "she", for each person. */
type Heard = { he: Map<number, [number, number]>; /** The last one whose thoughts were told, in each section. */ mind: Map<number, { who: number; para: number }> };
type Said = { who: number; p: number; sure: boolean; why: string };

export function readScript(sections: SectionIn[], known: Known[] = []): Script {
  const texts = sections.map((s) => s.text), marks = quoteMarks(texts.map(plainText));
  const book = peopleOf(texts.map((t) => readPage(t, marks)), known, sections.map((s) => s.title));
  const teller = tellerOf(book).of;
  let found = turnsOf(book, teller);
  const same = [...oneAndTheSame(book, found.rd, found.turns), ...sameByCalls(book, found.turns)];
  if (same.length) {
    for (const [a, b] of same) join(book, a, b);
    found = turnsOf(book, teller);
  }
  const { rd, turns } = found;
  let slots = slotsOf(book, rd, turns), picked = settle(slots);
  // "He said" may be the only thing that tells a Constable Reed from a woman: once found, it helps with the rest.
  if (learnSex(book, turns, picked)) { slots = slotsOf(book, rd, turns); picked = settle(slots); }
  const said: Said[] = [];
  turns.forEach((t, i) => {
    const w = sayWho(book, turns, i, picked, slots[i]!.cands.length), was = said[i - 1];
    // A speech that runs on is as sure as its beginning, and no surer.
    said.push(t.carried && was && turns[i - 1]!.sec === t.sec && was.who === w.who && w.sure !== was.sure ? { ...w, sure: was.sure, why: was.sure ? w.why.replace(/^A guess: the/, 'The') : guess(w.why) } : w);
  });
  const heard: Heard = { he: new Map(), mind: new Map() }, pieces = book.reads.map((r) => piecesOf(book, rd, r, turns, said, teller[r.sec]!, heard));

  const { cast, idOf } = castOf(book, pieces, turns, said, teller, heard);
  return {
    cast,
    sections: sections.map((sec, x) => {
      const seen = new Map<string, number>();
      const list = pieces[x]!;
      return {
        id: sec.id, title: sec.title,
        lines: list.map((p, i): Line => {
          const text = sec.text.slice(p.s, p.e);
          const key = hash(text.trim()), n = (seen.get(key) ?? 0) + 1;
          seen.set(key, n);
          const spoken = p.kind === 'break' ? '' : sayIt(text, { heading: p.kind === 'heading', speech: p.kind === 'said' });
          return { id: sec.id + ':' + key + (n > 1 ? '.' + n : ''), who: idOf(p.who), text, spoken, as: p.as, sure: p.sure, ...(!p.sure && p.who !== 0 && (p.p ?? 0) < FAINT ? { faint: true as const } : {}), why: p.why, pauseAfterMs: pauseAfter(p, list[i + 1], text, spoken) };
        }),
      };
    }),
  };
}

/** People whose sex nothing has told yet, learned from the "he said" and "she said" that point at them. Says whether any was. */
function learnSex(book: Book, turns: Turn[], picked: Choice[]): boolean {
  const n = new Map<number, number>();
  turns.forEach((t, i) => {
    const { who, p } = picked[i]!;
    // "He said", and what stands beside the words: "You're quiet." He poured.
    const by = t.tag ?? (t.after[0]?.kind === 'he' ? { ref: t.after[0] } : null);
    if (who > 0 && p >= 0.6 && by?.ref.kind === 'he' && !book.people[who]!.lean) n.set(who, (n.get(who) ?? 0) + (by.ref.g === 'm' ? p : -p));
  });
  let any = false;
  for (const [who, x] of n) if (Math.abs(x) >= 0.6) { book.people[who]!.lean = x > 0 ? 'm' : 'f'; any = true; }
  return any;
}

/** A short name for a line that stays the same while its words do, so the writer's corrections still find it after an edit elsewhere. */
function hash(t: string): string {
  let a = 0x811c9dc5, b = 0x1b873593;
  for (let i = 0; i < t.length; i++) { const c = t.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995) + 1; }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

// --- who says it, and how the reader knows ----------------------------------------------------------------------------------

const nameOf = (p: Person): string => {
  if (!p.noun) return p.name;
  const n = p.name.replace(/^(?:the )+/, 'the ').replace(/^the (?=\p{Lu}[^\s]*(?: \p{Lu}\S*)*'s )/u, '');
  if (/^the (?:\S+ )*(?:man|woman|girl|boy|child)'s voice$/.test(n)) return n.replace('the ', 'a ');
  return n === 'the someone' || /^the (?:someone|somebody|everyone|everybody|nobody)$/.test(n) ? 'someone' : n;
};
const quoteOf = (r: Read, ref: Ref, at: number): string => {
  const a = Math.min(ref.a, at), b = Math.max(ref.b - 1, at), cut = (x: number, y: number): string => r.page.plain.slice(r.toks[x]!.s, r.toks[y]!.e).replace(/\s+/g, ' ').trim();
  const t = cut(a, b);
  return t.length <= 60 ? t : at > ref.a ? cut(ref.a, ref.b - 1) + ' \u2026 ' + r.toks[at]!.w : r.toks[at]!.w + ' \u2026 ' + cut(ref.a, ref.b - 1);
};

function sayWho(book: Book, turns: Turn[], i: number, picked: Choice[], choices: number): Said {
  const t = turns[i]!, { who, p } = picked[i]!, r = book.reads[t.sec]!, { tag } = t;
  const name = who ? nameOf(book.people[who]!) : 'the narrator';
  if (choices < 2) return { who: 0, p: 0, sure: false, why: 'The text does not say who speaks, and nobody has been named yet.' };
  // "They said" is more than one voice; the reader can only offer one of them.
  const crowd = tag?.ref.kind === 'they' || (tag?.ref.kind === 'noun' && /^(?:someone|somebody|everyone|everybody|nobody)$/.test(tag.ref.noun ?? ''));
  const pointed = !!tag && tag.how !== 'lead' && (tag.ref.kind === 'who' || tag.ref.kind === 'I') && tag.ref.who === who;
  // With no words that point at anyone, one lone name in sight is no proof.
  const alone = !tag && !t.carried && choices <= 2;
  const need = !tag || tag.how === 'lead' ? SURE.other : pointed ? (tag.ref.kind === 'I' ? SURE.I : isPlain(r, t) ? SURE.plain : SURE.name) : tag.ref.kind === 'he' ? SURE.he : tag.ref.who === who ? SURE.noun : SURE.other;
  const sure = p >= need && !crowd && !alone;
  const say = (x: string): Said => ({ who, p, sure, why: sure ? x : guess(x) });
  if (t.carried) return say(`The speech runs on from the paragraph before, so it is still ${name}.`);
  if (tag && tag.how !== 'lead') {
    const words = quoteOf(r, tag.ref, tag.at);
    if (pointed) return say(`The text says \u201c${words}\u201d.`);
    if (tag.ref.kind === 'he') return say(`The text says \u201c${words}\u201d, and ${name} is the ${tag.ref.g === 'm' ? 'man' : 'woman'} it most likely means.`);
    if (tag.ref.kind === 'noun' && tag.ref.who === who) return say(`The text says \u201c${words}\u201d.`);
    return say(`The text says \u201c${words}\u201d, and that is most likely ${name}.`);
  }
  if (t.self === who && who) return say(`The speaker gives the name ${name}.`);
  if ([...t.before, ...t.after].some((x) => x.who === who)) return say(`${cap(name)} is the one doing something beside these words.`);
  const w = turns[i - 1], n = turns[i + 1];
  if (w && w.sec === t.sec && t.gap <= 1 && w.calls.includes(who)) return say(`${cap(name)} was just spoken to by name.`);
  if (n && n.sec === t.sec && n.gap <= 1 && n.calls.includes(who)) return say(`The answer calls the speaker ${name}.`);
  const w2 = turns[i - 2];
  if (w && w2 && w2.sec === t.sec && t.gap <= 1 && w.gap <= 1 && picked[i - 2]!.who === who && picked[i - 1]!.who !== who) return say(`The two are taking turns, and it is ${name}'s turn.`);
  if (w && w.sec === t.sec && t.gap <= 1 && picked[i - 1]!.who !== who) return say(`This answers the line before, and ${name} is the other one in the talk.`);
  return say(`${cap(name)} is the likeliest of the people about.`);
}
const guess = (x: string): string => 'A guess: ' + x.replace(/^(?:The|This|A)(?= )/, (w) => w.toLowerCase());
const cap = (w: string): string => w.replace(/^\p{L}/u, (c) => c.toUpperCase());

// --- cutting a section into lines ---------------------------------------------------------------------------------------------

const TOLD = 'This is the telling.';
/** The first sentence of a stretch of telling, and what follows it. */
function sentence(t: string): [string, string] {
  const m = /(?<!\b(?:Mr|Mrs|Ms|Dr|St|Prof|Capt|Sgt|Lt|Col|Rev|M))[.!?\u2026]+["\u201d\u2019')]*(?=\s|$)/u.exec(t);
  return m ? [t.slice(0, m.index + m[0].length), t.slice(m.index + m[0].length)] : [t, ''];
}
const lastSentence = (t: string): string => { let x = t.trimEnd(); for (;;) { const [a, b] = sentence(x); if (!b.trim()) return a; x = b.trimStart(); } };

function piecesOf(book: Book, rd: Reader, r: Read, turns: Turn[], said: Said[], teller: number, heard: Heard): Piece[] {
  const { page } = r, { plain, paras } = page, out: Piece[] = [];
  const mine = new Map<string, number>();
  turns.forEach((t, i) => { if (t.sec === r.sec) for (const s of t.sp) mine.set(t.para + ':' + s, i); });
  const cues = new Map<number, LineAs>();
  const call = phoneCalls(book, rd, r, turns, said);

  paras.forEach((p, i) => {
    if (p.kind === 'heading' || p.kind === 'break') { out.push({ s: p.s, e: p.e, who: 0, as: 'plain', sure: true, why: p.kind === 'heading' ? 'A heading, read by the narrator.' : 'A break in the scene: nothing is said.', kind: p.kind }); return; }
    if (p.kind === 'letter') { out.push(letterPiece(book, r, paras, i)); return; }
    let at = p.s;
    const tell = (to: number): void => { if (to > at) out.push(...toldPieces(book, r, turns, said, teller, i, at, to, heard)); };
    p.speech.forEach((q, s) => {
      const n = mine.get(i + ':' + s);
      if (n === undefined) return;
      tell(q.s);
      const t = turns[n]!, w = said[n]!;
      const cue = speechCue(plain, p, s, t, r) ?? ownCue(plain.slice(q.a, q.b));
      const was = cues.get(n) ?? (t.carried && n ? cues.get(n - 1) : undefined);
      let as = cue ?? (was && was !== 'impression' ? was : 'plain');
      if (cue) cues.set(n, cue); else if (was) cues.set(n, was);
      if (call.has(n) && (as === 'plain' || as === 'shout')) as = 'phone';
      let { who, sure, why } = w;
      const noun = t.tag?.ref.kind === 'noun' ? t.tag.ref.noun ?? '' : '';
      if (as === 'letter' && cue && !isWritten(noun)) {
        const lead = plain.slice(p.speech[s - 1]?.e ?? p.s, q.s);
        const by = writtenBy(lead), m = by ? book.mentions[r.sec]!.find((x) => r.toks[x.a]!.s >= q.s - lead.length && r.toks[x.b - 1]!.e <= q.s && plain.slice(r.toks[x.a]!.s, r.toks[x.b - 1]!.e) === by) : undefined;
        if (m) { who = m.who; sure = true; why = `The text shows something written by ${nameOf(book.people[who]!)}.`; } else if (by || shownWriting(lastSentence(lead))) { who = 0; sure = true; why = 'The text shows something written; the narrator reads it.'; }
      }
      if (isWritten(noun)) { who = 0; as = 'letter'; sure = true; why = `The text shows what the ${noun} says; the narrator reads it.`; }
      out.push({ s: q.s, e: q.e, who, as, sure, p: w.p, why, kind: 'said' });
      at = q.e;
    });
    tell(p.e);
  });
  return whole(page.text, out);
}

/** Fit the pieces edge to edge: blanks and stray marks between two pieces go to the one before. */
function whole(text: string, list: Piece[]): Piece[] {
  const out: Piece[] = [];
  for (const p of list) {
    const was = out[out.length - 1];
    if (was) was.e = p.s;
    // A lone dash or comma between two speeches is no line of its own.
    if (was && p.kind === 'told' && was.kind !== 'heading' && was.kind !== 'break' && !/[\p{L}\d]/u.test(text.slice(p.s, p.e))) { was.e = p.e; continue; }
    out.push({ ...p });
  }
  if (!out.length) return text ? [{ s: 0, e: text.length, who: 0, as: 'plain', sure: true, why: TOLD, kind: 'break' }] : [];
  out[0]!.s = 0;
  out[out.length - 1]!.e = text.length;
  return out;
}

/** The cue for one speech of a paragraph, from the telling on both sides of it. */
function speechCue(plain: string, p: Para, s: number, t: Turn, r: Read): LineAs | null {
  const q = p.speech[s]!, before = plain.slice(s ? p.speech[s - 1]!.e : p.s, q.s), after = plain.slice(q.e, p.speech[s + 1]?.s ?? p.e);
  const [first, rest] = sentence(after), at = t.tag ? r.toks[t.tag.at]! : null, verb = t.tag?.verb ?? '';
  const here = (from: number, to: number): string => (at && at.s >= from && at.s < to ? verb : '');
  // Is what follows tied to the speech, or a new sentence?
  const tied = /^[\s,\u2014-]*\p{Ll}/u.test(after) || !!here(q.e, q.e + first.length) || /[,\u2014-]$/.test(plain.slice(q.a, q.b).trimEnd());
  if (first.trim() && tied) { const c = cueOf(first, here(q.e, q.e + first.length)); if (c) return c; }
  const lead = lastSentence(before), from = q.s - before.length + before.trimEnd().lastIndexOf(lead);
  if (lead.trim() && (!s || /[,:]\s*$/.test(before))) {
    const c = cueOf(lead, here(from, q.s));
    // A beat tells of whoever acts in it: "Tom shouted. "What now?" said Anna" is Anna's own voice.
    if (c && (!/[.!?\u2026]["\u201d')]*\s*$/.test(lead) || !t.tag || t.tag.at < 0 || at!.s < q.s)) return c;
  }
  return lateCue(tied ? sentence(rest.trimStart())[0] : first);
}

// --- letters --------------------------------------------------------------------------------------------------------------------

function letterPiece(book: Book, r: Read, paras: Para[], i: number): Piece {
  const { plain } = r.page, p = paras[i]!;
  let a = i, z = i;
  while (paras[a - 1]?.kind === 'letter') a--;
  while (paras[z + 1]?.kind === 'letter') z++;
  // Signed at the foot: the last words, when they name someone.
  let who = 0;
  for (const m of book.mentions[r.sec]!) if (r.toks[m.a]!.para >= z - 1 && r.toks[m.a]!.para <= z && r.toks[m.b - 1]!.e >= paras[z]!.e - 3 && /[\n,.\u2014-]\s*$/.test(plain.slice(paras[Math.max(a, z - 1)]!.s, r.toks[m.a]!.s))) who = m.who;
  const name = who ? nameOf(book.people[who]!) : '';
  return { s: p.s, e: p.e, who, as: 'letter', sure: true, why: name ? `A letter set out in the text, signed ${name}.` : 'Something written, set out in the text; the narrator reads it.', kind: 'letter' };
}

// --- thoughts without marks -----------------------------------------------------------------------------------------------------

const INNER = /(?<![\p{L}'])(?:I|me|my|mine|myself|we|us|our|you|your|let's|I'(?:m|ve|ll|d)|we'(?:re|ve|ll))(?![\p{L}'])/u;
const THINKS = /^(?:thought|wondered|thinks|wonders)$/;

/** A stretch of telling, with any thought in it cut out: "I must go, she thought." */
function toldPieces(book: Book, r: Read, turns: Turn[], said: Said[], teller: number, para: number, s: number, e: number, heard: Heard): Piece[] {
  const { plain, text } = r.page, { toks } = r, out: Piece[] = [];
  const thoughts: { s: number; e: number; who: number; sure: boolean; why: string }[] = [];
  const put = (a: number, b: number, ref: Ref | null, words: string): void => {
    while (a < b && /\s/.test(plain[a]!)) a++;
    while (b > a && /\s/.test(plain[b - 1]!)) b--;
    if (b - a < 2 || thoughts.some((x) => a < x.e && b > x.s)) return;
    const w = whoThinks(book, r, turns, said, teller, para, ref, a), mind = heard.mind.get(r.sec);
    // "She told herself": the one whose thoughts were told before, if she may be.
    if (ref?.kind === 'he' && !w.sure && mind && mind.who && para - mind.para <= 12 && (!book.people[mind.who]!.lean || book.people[mind.who]!.lean === ref.g)) w.who = mind.who;
    heard.mind.set(r.sec, { who: w.who, para });
    if (ref?.kind === 'he' && w.sure) { const x = heard.he.get(w.who) ?? [0, 0]; x[ref.g === 'm' ? 0 : 1]++; heard.he.set(w.who, x); }
    thoughts.push({ s: a, e: b, who: w.who, sure: w.sure, why: words ? `The text says \u201c${words}\u201d, so this is ${w.who ? nameOf(book.people[w.who]!) + "'s" : 'the narrator\u2019s'} thought.` : `A thought set in slanting letters, most likely ${w.who ? nameOf(book.people[w.who]!) + "'s" : 'the narrator\u2019s'}.` });
  };
  const at = new Map<number, Mention>(), ends = new Map<number, Mention>();
  const { of, mentions } = book;
  // Only the words from s to e: a book may come as one paragraph.
  let from0 = r.start[para]!, to0 = r.start[para + 1]!;
  for (let z = to0; from0 < z;) { const mid = (from0 + z) >> 1; if (toks[mid]!.s < s) from0 = mid + 1; else z = mid; }
  for (let v = from0; v < to0; v++) if (toks[v]!.s >= e) to0 = v;
  let first = of[r.sec]![para]!;
  for (let z = of[r.sec]![para + 1] ?? 0; first < z;) { const mid = (first + z) >> 1; if (mentions[r.sec]![mid]!.b < from0 - 6) first = mid + 1; else z = mid; }
  for (let k = first; k < (of[r.sec]![para + 1] ?? 0) && mentions[r.sec]![k]!.a < to0 + 6; k++) { const m = mentions[r.sec]![k]!; at.set(m.a, m); ends.set(m.b, m); }
  for (let v = from0; v < to0; v++) {
    const t = toks[v]!;
    if (t.s < s || t.e > e || t.sp >= 0 || !(THINKS.test(t.low) || (/^(?:told|asked)$/.test(t.low) && /^(?:himself|herself|myself)$/.test(toks[v + 1]?.low ?? '')))) continue;
    const one = (k: number): Ref | null => { const x = toks[k]; if (!x || x.para !== para) return null; if (x.low === 'he' || x.low === 'she') return { kind: 'he', who: -1, g: x.low === 'he' ? 'm' : 'f', a: k, b: k + 1 }; if (x.w === 'I') return { kind: 'I', who: Math.max(0, teller), g: '', a: k, b: k + 1 }; const m = at.get(k); return m && !toks[m.b - 1]!.poss ? { kind: 'who', who: m.who, g: '', a: m.a, b: m.b } : null; };
    const m0 = ends.get(v), pre = m0 ? one(m0.a) : one(v - 1), ref = pre ?? one(v + 1);
    if (!ref) continue;
    let a = Math.min(ref.a, v), b = Math.max(ref.b, v + 1);
    if (/^(?:himself|herself|myself)$/.test(toks[b]?.low ?? '')) b++;
    const words = plain.slice(toks[a]!.s, toks[b - 1]!.e).replace(/\s+/g, ' '), mark = toks[a - 1], next = toks[b];
    const from = toks[a]!.s, to = toks[b - 1]!.e;
    // I must go, she thought.
    if (mark && mark.para === para && mark.sp < 0 && mark.s >= s && /^(?:[,?!\u2026\u2014]|-{2,}|\.{2,})$/.test(mark.w) && (!next || next.para !== para || !next.word || /ly$|^(?:to|with|as|then|again|in|for)$/.test(next.low))) {
      let k = a - 2;
      while (k >= r.start[para]! && toks[k]!.s >= s && !/^(?:[.!?\u2026;:]|\.{2,})$/.test(toks[k]!.w)) k--;
      const begin = Math.max(s, k >= r.start[para]! ? toks[k]!.e : s), clause = plain.slice(begin, mark.e);
      const asks = /^[?!]$/.test(mark.w), shown = /[*_]/.test(text.slice(begin, mark.e));
      if ((INNER.test(clause) || asks || shown) && !/["\u201c\u201d]/.test(clause) && /\p{L}/u.test(clause)) {
        put(begin, mark.e, ref, words);
        // ..., she thought, before it rains.
        if (next && next.w === ',' && next.para === para) {
          const [more] = sentence(plain.slice(next.e, e));
          if (/^\s*\p{Ll}/u.test(more) && (INNER.test(more) || shown) && !/^\s*(?:and|as|but|when|while|then)\s+(?:he|she|\p{Lu}|\p{L}+ed\b)/u.test(more)) put(next.e, next.e + more.length, ref, words);
        }
        continue;
      }
    }
    // She thought: I must go. / She thought, I must go.
    if (next && next.para === para && /^[:,]$/.test(next.w) && next.e < e) {
      const [more] = sentence(plain.slice(next.e, e));
      if (/^\s*[*_ ]*\p{Lu}/u.test(more) && (next.w === ':' || INNER.test(more)) && !(next.w === ',' && !/^\s*(?:I|You|We|My|What|Why|How|Oh|God|No|Yes|Please|This|It)\b/u.test(more)) && to < next.e && from >= s) put(next.e, next.e + more.length, ref, words);
    }
  }
  // *I must go.* set in slanting letters, with no tag.
  for (const m of text.slice(s, e).matchAll(/(?<![\p{L}*_\\])([*_])(?![\s*_])([^*_\n]{6,400}?[.!?\u2026])\1(?![\p{L}*_])/gu)) {
    const inner = m[2]!;
    if (/["\u201c\u201d]/.test(inner)) continue;
    // *He knows,* she thought. *He has always known.*
    const same = thoughts.find((x) => x.e <= s + m.index + 1);
    if (same) { const a = s + m.index, b = a + m[0].length; if (!thoughts.some((x) => a < x.e && b > x.s)) thoughts.push({ s: a, e: b, who: same.who, sure: same.sure, why: `The thought before goes on, so it is still ${same.who ? nameOf(book.people[same.who]!) + "'s" : 'the narrator\u2019s'}.` }); }
    else if (INNER.test(inner) && inner.split(/\s+/).length >= 3) put(s + m.index, s + m.index + m[0].length, null, '');
  }
  thoughts.sort((a, b) => a.s - b.s);
  let from = s;
  // Marks round words the reader took for a title, or a saying held up: they might be someone's speech after all.
  const held = r.page.paras[para]!.speech.filter((q) => q.s >= s && q.e <= e && plain.slice(q.a, q.b).trim().split(/\s+/).length > 2);
  const tell = (to: number): void => {
    if (to <= from || !/\S/.test(text.slice(from, to))) return;
    const doubt = held.some((q) => q.s >= from && q.e <= to);
    out.push({ s: from, e: to, who: 0, as: 'plain', sure: !doubt, why: doubt ? 'A guess: the words in quotation marks look like a title or a saying, not like someone speaking.' : TOLD, kind: 'told' });
  };
  for (const x of thoughts) {
    // Take in the marks of the slanting letters, so none is left alone.
    let a = x.s, b = x.e;
    while (a > from && /[*_]/.test(text[a - 1]!)) a--;
    while (b < e && /[*_]/.test(text[b]!)) b++;
    if (a < from) continue;
    tell(a);
    out.push({ s: a, e: b, who: x.who, as: 'thought', sure: x.sure, why: x.sure ? x.why : guess(x.why), kind: 'said' });
    from = b;
  }
  tell(e);
  return out;
}

/** Whose thought: the one named, or the last man or woman the telling was about. */
function whoThinks(book: Book, r: Read, turns: Turn[], said: Said[], teller: number, para: number, ref: Ref | null, before: number): { who: number; sure: boolean } {
  if (ref?.kind === 'who') return { who: ref.who, sure: true };
  if (ref?.kind === 'I' || (!ref && teller >= 0)) return { who: Math.max(0, teller), sure: true };
  const near = nearest(book, r, turns, said, para, ref?.g ?? '', ref ? r.toks[ref.a]!.s : before);
  return { who: near.who < 0 ? 0 : near.who, sure: near.only && !!ref };
}

function nearest(book: Book, r: Read, turns: Turn[], said: Said[], para: number, g: G, before: number): { who: number; only: boolean } {
  const list = book.mentions[r.sec]!, about = new Map<number, number>();
  for (let k = list.length - 1; k >= 0; k--) {
    const m = list[k]!, t = r.toks[m.a]!;
    if (t.s >= before || m.sp >= 0) continue;
    if (para - t.para > 10) break;
    const p = book.people[m.who]!;
    if (!p.human || (g && p.lean && p.lean !== g)) continue;
    about.set(m.who, Math.max(about.get(m.who) ?? -1, t.s - (m.role === 'obj' ? 200 : 0)));
  }
  turns.forEach((t, i) => {
    const w = said[i]!;
    if (t.sec !== r.sec || t.para >= para || para - t.para > 10 || w.p < 0.8) return;
    const p = book.people[w.who]!;
    if (w.who && (!g || !p.lean || p.lean === g)) about.set(w.who, Math.max(about.get(w.who) ?? -1, r.page.paras[t.para]!.s));
  });
  const l = [...about].sort((a, b) => b[1] - a[1]);
  return { who: l[0]?.[0] ?? -1, only: l.length === 1 && (!g || book.people[l[0]![0]]!.lean === g) };
}

// --- voices on a wire -------------------------------------------------------------------------------------------------------------

/** The turns that come over a phone or a radio. A voice nobody has named becomes a person of its own. */
function phoneCalls(book: Book, rd: Reader, r: Read, turns: Turn[], said: Said[]): Set<number> {
  const out = new Set<number>(), { paras, plain } = r.page;
  const byPara = new Map<number, number[]>();
  turns.forEach((t, i) => { if (t.sec === r.sec) byPara.set(t.para, [...(byPara.get(t.para) ?? []), i]); });
  let live = false, near = -1, far = -1, made = -1, rang = -99, sign = -99, first = false, byes = 0, room = new Set<number>();
  const about = (para: number): Set<number> => {
    const x = new Set<number>();
    for (const m of book.mentions[r.sec]!) { const d = para - r.toks[m.a]!.para; if (m.sp < 0 && m.role === 'subj' && d >= 0 && d <= 10) x.add(m.who); }
    for (const [q, list] of byPara) if (q < para && para - q <= 10) for (const i of list) if (said[i]!.p > 0.8) x.add(said[i]!.who);
    return x;
  };
  const start = (para: number): void => { if (!live) { live = true; near = -1; far = -1; made = -1; first = true; byes = 0; room = about(para); } sign = para; };
  const doer = (para: number): number => {
    for (const x of rd.doers(r, r.start[para]!, r.start[para + 1]!)) {
      if (x.who >= 0 && (x.kind === 'who' || x.kind === 'I')) return x.who;
      if (x.kind === 'he') return nearest(book, r, turns, said, para, x.g, r.toks[x.a]!.s).who;
    }
    return -1;
  };
  const wire = (t: string): string => /\b(radio|intercom|walkie-talkie|tannoy|loudspeaker|speaker)\b/i.exec(t)?.[1]?.toLowerCase() ?? 'phone';
  let quiet = 0;
  paras.forEach((p, i) => {
    if (p.kind === 'break' || p.kind === 'heading') { live = false; rang = -99; return; }
    if (p.kind !== 'prose') return;
    // A stretch of telling: the call is over, though nobody said so.
    quiet = p.speech.length ? 0 : quiet + 1;
    if (quiet >= 3) live = false;
    let told = '', at = p.s;
    for (const q of p.speech) { told += plain.slice(at, q.s) + ' \u00b6 '; at = q.e; }
    told += plain.slice(at, p.e);
    if (RINGS.test(told)) rang = i;
    const up = PICKS_UP.exec(told);
    if (up && (i - rang <= 5 || /\b(?:phone|telephone|receiver|handset|mobile|cell|dial\w+|telephoned|phoned|speaker)\b/i.test(up[0]))) {
      start(i);
      if (near < 0) near = doer(i);
    }
    const here = byPara.get(i) ?? [];
    for (const n of here) {
      const t = turns[n]!, w = said[n]!;
      const beside = p.speech.length && t.sp.length ? plain.slice(p.speech[t.sp[0]! - 1]?.e ?? p.s, p.speech[t.sp[0]!]!.s) + ' ' + plain.slice(p.speech[t.sp[0]!]!.e, p.speech[t.sp[0]! + 1]?.s ?? p.e) : '';
      if (nearVoice(beside)) { start(i); near = w.who; continue; }
      if (farVoice(beside)) {
        start(i);
        // "A voice crackled over the radio. "Go ahead."": the voice is nobody named so far.
        const voiced = t.tag?.ref.noun === 'voice' || (!t.tag || t.tag.how === 'lead') && /\b(?:a|an|the|another) (?:[\p{L}-]+ ){0,2}voice\b/iu.test(beside);
        if (voiced) said[n] = { who: t.tag?.ref.noun === 'voice' && t.tag.ref.who >= 0 ? t.tag.ref.who : rd.noun('voice', 'voice', r.sec), p: 1, sure: true, why: `The text gives these words to a voice on the ${wire(beside)}.` };
        far = said[n]!.who;
        const q = book.people[far]!;
        if (q.noun === 'voice' || q.noun === 'someone') {
          q.name = 'the voice on the ' + wire(beside);
          if (t.tag?.ref.who === far) said[n] = { ...said[n]!, sure: true, why: said[n]!.why.replace(/^A guess: the/, 'The') };
        }
        out.add(n);
        continue;
      }
      if (!live) continue;
      const q = book.people[w.who]!;
      if (t.tag && t.tag.how !== 'lead' && t.tag.ref.kind !== 'he') {
        first = false;
        if (w.who === near) continue;
        if (w.who === far || ((far < 0 || (far === made && book.people[made]!.noun)) && near >= 0 && !room.has(w.who))) {
          // Now the voice has a name: what it said before was said by the same person.
          if (far === made && made >= 0 && w.who !== made) { turns.forEach((x, k) => { if (x.sec === r.sec && said[k]!.who === made) said[k] = { ...said[k]!, who: w.who, why: `A guess: ${nameOf(q)} is on the other end of the line.` }; }); made = -1; }
          far = w.who;
          if (q.noun === 'voice') {
            if (!/ on the /.test(q.name)) q.name = 'the voice on the phone';
            said[n] = { ...w, sure: true, why: w.why.replace(/^A guess: the/, 'The') };
          }
          out.add(n);
          sign = i;
        }
        continue;
      }
      const was = here[0] === n ? byPara.get(i - 1)?.at(-1) : undefined, wasWho = was === undefined ? -1 : said[was]!.who;
      const loose = w.who === near || !room.has(w.who) || w.p < 0.8, opening = first && was === undefined && i - sign <= 1 && !t.tag;
      first = false;
      // Whoever picks up a ringing phone speaks first; whoever rings someone up is answered first.
      if (opening && loose && near >= 0 && i - rang <= 6) { said[n] = { who: near, p: 0.5, sure: false, why: `A guess: ${near ? nameOf(book.people[near]!) : 'the narrator'} picked up the phone, and speaks first.` }; continue; }
      // Only one person is in the room, and someone answers.
      if (!t.tag && near >= 0 && (far < 0 || far === made) && loose && (wasWho === near || (opening && t.asks))) {
        if (made < 0) {
          made = book.people.length;
          book.people.push({ ...newPerson(made, 'the voice on the phone'), noun: 'voice', human: true });
        }
        // "This is Sergeant Dunn." The voice has a name after all.
        if (t.self > 0 && t.self !== near && made !== t.self) {
          turns.forEach((x, k) => { if (x.sec === r.sec && said[k]!.who === made) said[k] = { ...said[k]!, who: t.self, why: `A guess: ${nameOf(book.people[t.self]!)} is on the other end of the line.` }; });
          made = t.self;
        }
        far = made;
        said[n] = { who: made, p: 0.5, sure: false, why: t.self === made ? `A guess: the voice on the phone gives the name ${nameOf(book.people[made]!)}.` : `A guess: ${book.people[made]!.noun ? 'someone on the other end of the line, who has not been named' : nameOf(book.people[made]!) + ' is on the other end of the line'}.` };
        out.add(n);
        continue;
      }
      if (made >= 0 && far === made && !t.tag && wasWho === made && w.who !== near && !t.before.length) said[n] = { who: near, p: 0.5, sure: false, why: `A guess: the two are taking turns on the phone, and it is ${near ? nameOf(book.people[near]!) : 'the narrator'}'s turn.` };
      else if (w.who === far && far >= 0) out.add(n);
      else if (far < 0 && near >= 0 && w.who !== near && !room.has(w.who)) { far = w.who; out.add(n); }
    }
    const bye = here.some((n) => said[n]!.who === near || said[n]!.who === far) && p.speech.some((q) => /\bgood-?bye\b[^\p{L}]*$/iu.test(plain.slice(q.a, q.b)));
    if (bye) byes++;
    if (HANGS_UP.test(told) || byes >= 2 || i - sign > 25) { live = false; rang = -99; }
  });
  return out;
}

// --- the cast -------------------------------------------------------------------------------------------------------------------------

const slug = (n: string): string => n.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'someone';
const NUMBER: Record<string, number> = Object.fromEntries('one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ').map((w, i) => [w, i + 1]));
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const YEARS = `(?:\\d{1,3}|(?:${Object.keys(TENS).join('|')})(?:-(?:${Object.keys(NUMBER).slice(0, 9).join('|')}))?|${Object.keys(NUMBER).reverse().join('|')})`;
function yearsOf(w: string): number {
  const t = w.toLowerCase();
  if (/^\d+$/.test(t)) return Number(t);
  const [a, b] = t.split('-') as [string, string | undefined];
  return (TENS[a] ?? NUMBER[a] ?? 0) + (b ? NUMBER[b] ?? 0 : 0);
}
const ageOfYears = (n: number): Age => (n <= 12 ? 'child' : n < 25 ? 'young' : n < 60 ? 'adult' : 'old');
const AGE_AFTER = new RegExp(`^(?:,? (?:who |and )?(?:was|is|aged|had (?:just |only )?turned|had been|at)|,)(?: (?:a |an )?(?:only|just|barely|nearly|almost|about|now|already|small|little|young|woman of|man of|girl of|boy of|child of|aged)){0,3} (${YEARS})(?:[ -]years?[ -]olds?| years? of age|(?= *[,.;!?]| and\\b| but\\b| when\\b| that\\b))`, 'iu');
const AGE_BEFORE = new RegExp(`(?:\\b(${YEARS})[ -]years?[ -]old )$`, 'iu');
const AGE_SELF = new RegExp(`\\bI(?:'m| am| was)(?: only| just| nearly| almost| already)? (${YEARS})(?: years? old| next| last| today| tomorrow|(?= *[,.;!?]| and\\b))`, 'iu');

type Clue = { v: string; n: number; why: string };
const best = (clues: Map<string, Clue>): Clue | null => [...clues.values()].sort((a, b) => b.n - a.n)[0] ?? null;

function castOf(book: Book, pieces: Piece[][], turns: Turn[], said: Said[], teller: number[], heard: Heard): { cast: Cast[]; idOf: (who: number) => string } {
  const { people } = book, count = new Map<number, number>([[0, 0]]);
  for (const l of pieces) for (const p of l) count.set(p.who, (count.get(p.who) ?? 0) + 1);
  // Clues of sex and age, from everywhere in the text. A stray "little" says less of someone named a hundred times.
  const slight = (who: number): number => 1 / (1 + people[who]!.told / 15);
  const he = new Map<number, [number, number]>(), ages = new Map<number, Map<string, Clue>>();
  const old = (who: number, v: Age, n: number, why: string): void => { const m = ages.get(who) ?? new Map<string, Clue>(), x = m.get(v); m.set(v, { v, n: (x?.n ?? 0) + n, why: x?.why ?? why }); ages.set(who, m); };
  for (const p of people) {
    let m = 0, f = 0;
    for (const x of p.forms) { m += x.m; f += x.f; }
    const [a, b] = heard.he.get(p.at) ?? [0, 0];
    he.set(p.at, [m + a + p.he[0], f + b + p.he[1]]);
  }
  turns.forEach((t, i) => {
    const w = said[i]!;
    if (t.tag?.ref.kind === 'he') { const x = he.get(w.who); if (x) x[t.tag.ref.g === 'm' ? 0 : 1] += w.p >= 0.9 ? 1 : w.p >= 0.6 ? 0.5 : 0; }
    if (w.sure) {
      const r = book.reads[t.sec]!;
      for (const s of t.sp) { const q = r.page.paras[t.para]!.speech[s]!, m = AGE_SELF.exec(r.page.plain.slice(q.a, q.b).replace(/\s+/g, ' ')); if (m) { const n = yearsOf(m[1]!); if (n >= 3 && n < 110 && !/\bwas\b/.test(m[0])) old(w.who, ageOfYears(n), 20, `says \u201c${m[0].trim()}\u201d`); } }
    }
  });
  book.mentions.forEach((list, x) => {
    const r = book.reads[x]!, { toks } = r, { plain } = r.page;
    for (const m of list) {
      const here = toks[m.a]!;
      if (!count.has(m.who) || toks[m.b - 1]!.poss) continue;
      const end = toks[m.b - 1]!.e, stop = r.page.paras[here.para]!.e;
      const after = plain.slice(end, Math.min(stop, end + 90)).replace(/\s+/g, ' '), before = plain.slice(Math.max(r.page.paras[here.para]!.s, here.s - 40), here.s).replace(/\s+/g, ' ');
      const a = AGE_AFTER.exec(after) ?? AGE_BEFORE.exec(before);
      if (a) { const n = yearsOf(a[1]!); if (n < 110 && (/year/i.test(a[0]) ? n >= 1 : n >= 4 && !/^,/.test(a[0]) || n >= 13)) old(m.who, ageOfYears(n), 20, `the text gives the age ${n}`); }
      const p = toks[m.a - 1], p2 = toks[m.a - 2];
      if (here.sp < 0 && p?.word && p.para === here.para && !/^(?:poor|dear|good|same)$/.test(p2?.low ?? '')) {
        if (OLD_WORD.has(p.low)) old(m.who, 'old', 3 * slight(m.who), `called \u201c${p.w} ${plain.slice(here.s, end)}\u201d`);
        else if (YOUNG_WORD.has(p.low)) old(m.who, 'young', 3 * slight(m.who), `called \u201c${p.w} ${plain.slice(here.s, end)}\u201d`);
        else if (CHILD_WORD.has(p.low) && p.low !== 'tiny' && !p.cap) old(m.who, 'child', 1.5 * slight(m.who), `called \u201c${p.w} ${plain.slice(here.s, end)}\u201d`);
      }
    }
  });

  const ids = new Map<number, string>([[0, 'narrator']]), used = new Set(['narrator']);
  const order = [...count.keys()].filter((w) => w).sort((a, b) => count.get(b)! - count.get(a)! || a - b);
  // Ids are given in the order of the names, so that a count that changes does not move them.
  for (const w of [...order].sort((a, b) => a - b)) {
    const base = slug(nameOf(people[w]!));
    let id = base;
    for (let n = 2; used.has(id); n++) id = base + '-' + n;
    used.add(id);
    ids.set(w, id);
  }
  const cast = [0, ...order].map((w): Cast => {
    const p = people[w]!, [m, f] = he.get(w) ?? [0, 0], notes: string[] = [];
    let g: G = '';
    const titles = p.forms.map((x) => x.title || (x.words.length === 1 && isTitle(x.words[0]!) ? x.words[0]! : '')).filter(Boolean);
    if (p.sexFrom === 'known') { g = p.sex; notes.push('Your character list says so'); }
    else if (p.sexFrom === 'title') { g = p.sex; notes.push(`the text calls them \u201c${p.forms.find((x) => x.title)?.shown ?? p.name}\u201d`); }
    else if (p.sexFrom === 'noun') { g = p.sex; notes.push(`the text calls them \u201c${nameOf(p)}\u201d`); }
    else if (Math.max(m, f) >= (p.lean === (m > f ? 'm' : 'f') ? 0.5 : 1.5) && Math.max(m, f) >= 2.5 * Math.min(m, f)) { g = m > f ? 'm' : 'f'; notes.push(`the text says \u201c${g === 'm' ? 'he' : 'she'}\u201d of them`); }
    else for (const x of p.roles) { const c = PERSON_NOUN.get(x)?.[0]; if (c === 'm' || c === 'f') { g = c; notes.push(`the text calls them a ${x}`); break; } }
    for (const x of [...p.roles, ...(p.noun ? [p.noun] : []), ...titles]) {
      const c = PERSON_NOUN.get(x)?.[1] ?? '';
      // A grown woman may be "a girl" to an older writer.
      const v: Age | undefined = c === 'c' ? (/^(?:boy|girl)$/.test(x) && !p.noun && p.told > 15 ? 'young' : 'child') : c === 'y' ? 'young' : c === 'o' ? 'old' : c === 'a' ? 'adult' : undefined;
      if (v) old(w, v, v === 'adult' ? 1 : p.noun || titles.includes(x) ? 4 : 3 * slight(w), `the text calls them ${/^[aeiou]/.test(x) ? 'an' : 'a'} ${x}`);
    }
    if (titles.some((t) => /^(?:mr|mrs|dr|professor|captain|colonel|major|general|sergeant|inspector|reverend|judge|senator|lieutenant)$/.test(t))) old(w, 'adult', 1, `the text gives the title in \u201c${p.forms.find((x) => x.title)?.shown ?? p.name}\u201d`);
    if (p.noun) for (const x of p.name.toLowerCase().split(/\s+/)) { if (OLD_WORD.has(x)) old(w, 'old', 5, `the text calls them \u201c${nameOf(p)}\u201d`); else if (YOUNG_WORD.has(x)) old(w, 'young', 5, `the text calls them \u201c${nameOf(p)}\u201d`); }
    const top = best(ages.get(w) ?? new Map<string, Clue>()), a = top && top.n >= 0.6 ? top : null, age = (a?.v ?? 'unknown') as Age;
    if (a && !notes.includes(a.why) && !(p.sexFrom === 'title' && a.v === 'adult')) notes.push(a.why);
    const small = age === 'child' || (/^(?:girl|boy)$/.test(p.noun) && age !== 'adult' && age !== 'old');
    const sex: Sex = g === 'm' ? (small ? 'boy' : 'man') : g === 'f' ? (small ? 'girl' : 'woman') : 'unknown';
    const name = w ? cap(nameOf(p)) : 'Narrator';
    const also = [...[...p.forms].sort((x, y) => y.told + y.spoken - x.told - x.spoken).map((x) => cap(x.shown)), ...(p.known ? [...(p.known.aliases ?? []), ...(w ? [] : [p.known.name])] : []), ...[...p.called].map(cap)];
    const aliases = [...new Set(also)].filter((x) => x.toLowerCase() !== name.toLowerCase());
    const told = !w ? (teller.some((x) => x === 0) ? `Tells the story as \u201cI\u201d${aliases[0] ? `, and others call them ${aliases[0]}` : ''}. ` : 'Tells the story. ') : p.known ? 'On your character list. ' : '';
    const evidence = (told + (notes.length ? cap(notes.join('; ')) + '.' : w ? 'The text does not say whether this is a man or a woman.' : '')).trim();
    return { id: ids.get(w)!, name, aliases, sex, age, evidence, lines: count.get(w)! };
  });
  return { cast, idOf: (w) => ids.get(w) ?? 'narrator' };
}

// --- pauses -----------------------------------------------------------------------------------------------------------------------------

function pauseAfter(p: Piece, next: Piece | undefined, text: string, spoken: string): number {
  if (p.kind === 'break') return 1500;
  if (p.kind === 'heading') return 1200;
  if (!next) return 1500;
  if (next.kind === 'heading') return 1500;
  if (!spoken) return 0;
  if (/\n\s*$/.test(text)) return p.kind === 'said' && next.kind === 'said' ? 450 : 600;
  if (/[.!?\u2026]$/.test(spoken)) return 300;
  // A speech cut off is cut off at once.
  if (/\u2014$/.test(spoken)) return 80;
  return 120;
}
