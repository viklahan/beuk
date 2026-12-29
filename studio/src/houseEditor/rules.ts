import { narration, readSections, tokens, type Paragraph, type Read, type Section, type Span } from './text';
import {
  bodyBeats,
  clockChecks,
  describedAgain,
  doubledPassages,
  goneChecks,
  injuryChecks,
  leftovers,
  metTwice,
  objectChecks,
  personRef,
  presenceTable,
  sceneOpenings,
  type LostMark,
  type PresenceRow,
} from './continuity';
import { filterCut, type Cut } from './cut';

/* The editor's rules. A flag is an observation for the writer to judge, tied to a passage. Where a rule cannot tell, it says
   nothing: a missed flag costs the writer less than a wrong one.

   Repeats read any language that puts spaces between words. The other rules know English only (reads()). */

export type Kind =
  | 'leftover'
  | 'secret'
  | 'object'
  | 'injury'
  | 'gone'
  | 'position'
  | 'met'
  | 'clock'
  | 'doubled'
  | 'voice'
  | 'opening'
  | 'beat'
  | 'described'
  | 'opener'
  | 'repeat'
  | 'pacing'
  | 'filter';

export const KINDS: readonly Kind[] = [
  'leftover', 'secret', 'object', 'injury', 'gone', 'position', 'met', 'clock', 'doubled', 'voice', 'opening', 'beat', 'described', 'opener', 'repeat', 'pacing', 'filter',
];

export type Reason = 'meant' | 'voice' | 'fixed';
export type CovenantRef = { id: string; name?: string; hash: string };
export type Basis = { rule: string; covenant?: CovenantRef[]; model?: string };

export type Flag = Span & {
  kind: Kind;
  /** The section the passage stands in. */
  sec: string;
  /** What "not in this book" silences: the phrase, the verb, the speaker, the mark, the secret and the character, or the
   *  whole check. Never an offset: a dismissal must hold after the chapter is edited. */
  key: string;
  /** The words the flag is tied to: a dismissal holds while they stand. */
  quote: string;
  /** What the sentence on the card needs. */
  facts: Record<string, string | number>;
  /** Heavier first, within its kind. */
  weight: number;
  /** The earlier place a repeat or continuity check answers to. */
  first?: Span & { sec: string };
  /** Audit trail: rule name/version, Covenant entries relied on, and model revision if any. */
  basis?: Basis;
  /** Second opinion (2.4): true when both a Part 1 rule and a trained check found the same flag; ranks first within its kind. */
  confirmed?: boolean;
  /** For eligible filter flags (1.5): the exact cut offered as a Suggest-mode suggestion. */
  cut?: Cut;
};

export type Person = { id: string; name: string; names: string[]; hash?: string };
/** A place in the book: a chapter, exact words in it, or never (null). */
export type Place = { sec: string; quote?: string; at?: number } | null;
/** Where a character learns a secret: a chapter, exact words in it, or never (null). */
export type Learned = Place;
export type Knower = { id: string; who: string; name: string; learns: Learned };
export type Secret = { id: string; name: string; words: string[]; knowers: Knower[] };

export type VoiceNote = { id: string; who: string; name: string; shorten: 'always' | 'never' | 'none'; avoid: string[] };
export type BodyPart = 'hand' | 'wrist' | 'arm' | 'shoulder' | 'foot' | 'ankle' | 'leg' | 'knee';
export const BODY_PARTS: readonly BodyPart[] = ['hand', 'wrist', 'arm', 'shoulder', 'foot', 'ankle', 'leg', 'knee'];
export type Injury = { id: string; who: string; name: string; part: BodyPart; from: NonNullable<Place>; until: Place };
export type TrackedObject = {
  id: string;
  name: string;
  words: string[];
  neverCall?: string[];
  who: string;
  whoName: string;
  from: NonNullable<Place>;
  until: Place;
};
export type Gone = { id: string; who: string; name: string; from: NonNullable<Place>; until: Place };

export type Voice = { key: string; name: string; lines: number; words: number; sentence: number; contracted: number | null };
export type Report = {
  flags: Flag[];
  filters: { verb: string; count: number }[];
  voices: Voice[];
  lost: { secret: string; knower: string }[];
  lostMarks: LostMark[];
  presence: PresenceRow[];
};
export type Input = {
  sections: Section[];
  lang: string;
  people: Person[];
  names: string[];
  places?: string[];
  secrets: Secret[];
  stop: Set<string>;
  voiceNotes?: VoiceNote[];
  injuries?: Injury[];
  objects?: TrackedObject[];
  gone?: Gone[];
};

export type { Cut, LostMark, PresenceRow };

export const base = (lang: string): string => String(lang || 'en').split('-')[0]!.toLowerCase();
/** What the editor can read of a book in this language. */
export const reads = (lang: string): 'all' | 'repeats' | 'none' => (base(lang) === 'en' ? 'all' : ['ja', 'zh', 'th'].includes(base(lang)) ? 'none' : 'repeats');

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const straight = (s: string): string => s.replace(/\u2019/g, "'");
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();
const sentenceAt = (p: Paragraph, at: number): Span => p.sentences.find((x) => at >= x.s && at < x.e) ?? p;

/* ---- repeats ---- */

export const NEAR = 5000; // words
const LONGEST = 8;
const LEAD = /^(?:the|a|an|his|her|their|my|our|your|its|this|that|these|those)$/;
/** Words a quoted phrase may not open or close on: "the wrong way" keeps its "way", "of the beacon" loses its "of". */
const OPENS_BADLY = /^(?:of|and|or|but|nor|than|that|which|who)$/;
const CLOSES_BADLY = /^(?:the|an?|his|her|their|my|our|your|its|this|that|these|those|of|to|in|on|at|by|for|with|from|into|onto|and|or|but|nor|as|than|if|when|which|who|was|were|is|are|be|been|had|has|have|would|could|he|she|they|it|i|we|you|not|so|then)$/;
const AT = /^(?:in|on|at|to|from|by|with|for|into|onto|near|under|over|behind|beside|across|towards?)$/;
/** What the story is about, said again because it is there again: where ("the shore of the lake"), who ("the lady with the
 *  black hood", "her brother in law"), a pair ("the king and queen"), an hour. */
const NAMED = [
  /^(?:the )?\p{L}+ of (?:the )?\p{L}+$/u,
  /^(?:the )?\p{L}+ (?:with|in) the \p{L}+ \p{L}+$/u,
  /^(?:\p{L}+ )?\p{L}+ in law$/u,
  /^(?:the |his |her )?\p{L}+ and (?:the |his |her )?\p{L}+$/u,
  /\bo'clock\b/,
];
const SAID = /^(?:said|says|asked|replied|answered|cried|whispered|muttered|murmured|shouted|called|continued|added|returned|repeated)$/;

type Word = Span & { low: string; r: number; run: number; out: boolean };

/** Narration as one stream of words. A phrase never crosses a sentence (`run`), and never holds a name (`out`). */
function stream(reads: Read[], names: Set<string>): Word[] {
  const out: Word[] = [];
  const caps: (string | null)[] = []; // a sentence's first word, when it may be a name
  const proper = new Set<string>(), common = new Set<string>();
  let run = 0;
  reads.forEach((read, r) => {
    for (const p of read.paragraphs)
      for (const sen of p.sentences) {
        run++;
        for (const t of tokens(read.text, sen.s, sen.e)) {
          if (t.proper) proper.add(t.low);
          else if (!t.cap) common.add(t.low);
          caps.push(t.cap ? t.low : null);
          out.push({ s: t.s, e: t.e, low: t.low, r, run, out: t.proper || names.has(t.low.replace(/'s$/, '')) || p.quotes.some((q) => t.s >= q.s && t.s < q.e) });
        }
      }
  });
  out.forEach((w, i) => {
    const c = caps[i];
    if (c && proper.has(c) && !common.has(c)) w.out = true;
  });
  return out;
}

function repeats(rs: Read[], words: Word[], stop: Set<string>, english: boolean): Flag[] {
  const keyAt = (i: number, n: number): string | null => {
    const a = words[i]!, b = words[i + n - 1];
    if (!b || a.run !== b.run) return null;
    let k = '';
    for (let j = i; j < i + n; j++) {
      if (words[j]!.out) return null;
      k += (j > i ? ' ' : '') + words[j]!.low;
    }
    return k;
  };
  const levels: Map<string, number[]>[] = [];
  let starts: Iterable<number> = words.keys();
  for (let n = 3; n <= LONGEST; n++) {
    const at = new Map<string, number[]>();
    for (const i of starts) {
      const k = keyAt(i, n);
      if (k === null) continue;
      const have = at.get(k);
      if (have) have.push(i);
      else at.set(k, [i]);
    }
    for (const [k, v] of at) if (v.length < 2) at.delete(k);
    if (!at.size) break;
    levels.push(at);
    starts = [...at.values()].flat().sort((a, b) => a - b); // a longer phrase returns only where its beginning does
  }
  const flags: Flag[] = [];
  const taken = new Uint8Array(words.length); // a phrase inside a longer one already found is not a second finding
  for (let l = levels.length - 1; l >= 0; l--) {
    const n = l + 3;
    for (const [phrase, at] of levels[l]!) {
      const ws = phrase.split(' ');
      const carries = (w: string): boolean => w.length > 2 && !stop.has(w);
      const content = ws.filter(carries).length;
      if (content < 2 || SAID.test(ws[0]!) || SAID.test(ws[n - 1]!)) continue;
      if (LEAD.test(ws[0]!) && ws.slice(1).every(carries)) continue; // "the tide table": what a thing is called
      let keep = n, skip = 0;
      while (keep > 3 && (english ? CLOSES_BADLY.test(ws[keep - 1]!) : !carries(ws[keep - 1]!))) keep--;
      while (english && keep - skip > 3 && OPENS_BADLY.test(ws[skip]!)) skip++;
      const kept = ws.slice(skip, keep), shown = kept.join(' ');
      if (english) {
        if (OPENS_BADLY.test(kept[0]!) || CLOSES_BADLY.test(kept.at(-1)!)) continue; // "eleven years and"
        const core = kept.slice(AT.test(kept[0]!) ? 1 : 0);
        const name = core.slice(LEAD.test(core[0]!) ? 1 : 0);
        if ((name.length <= 3 && name.every(carries)) || NAMED.some((re) => re.test(core.join(' ')))) {
          for (const i of at) for (let j = i; j < i + n; j++) taken[j] = 1; // nor any part of it
          continue;
        }
      }
      const free = at.filter((i, j) => !taken[i] && !taken[i + n - 1] && (j === 0 || i - at[j - 1]! >= n));
      const need = n === 3 || content < 3 ? 3 : 2; // two plain words together ("top of the hill") are a habit only the third time
      const found: Flag[] = [];
      for (let j = need - 1; j < free.length; j++) {
        const i = free[j]!, back = free[j - need + 1]!;
        if (i - back > NEAR) continue;
        const near = free.filter((x) => x <= i && i - x <= NEAR);
        const a = words[i + skip]!, z = words[i + keep - 1]!, a0 = words[near[0]! + skip]!, z0 = words[near[0]! + keep - 1]!;
        found.push({
          kind: 'repeat', sec: rs[a.r]!.sec.id, s: a.s, e: z.e, key: shown, quote: shown,
          facts: { phrase: shown, n: near.length, chapter: rs[a0.r]!.sec.label }, weight: near.length * content + n / 10 + 1 - (i - back) / NEAR,
          first: { sec: rs[a0.r]!.sec.id, s: a0.s, e: z0.e },
          basis: { rule: 'repeat/1' },
        });
      }
      if (!found.length) continue;
      for (const i of free) for (let j = i; j < i + n; j++) taken[j] = 1;
      flags.push(...found);
    }
  }
  return flags;
}

const OPENER = 3; // words
const OPENER_LEAST = 10;

/** Sentences that keep starting the same way: a tic only when it is both frequent and dense. */
function openers(rs: Read[], words: Word[]): Flag[] {
  const at = new Map<string, number[]>();
  for (let i = 0; i + OPENER <= words.length; i++) {
    const w = words[i]!;
    if (i > 0 && words[i - 1]!.run === w.run) continue;
    const some = words.slice(i, i + OPENER);
    if (some.some((x) => x.out || x.run !== w.run)) continue;
    const k = some.map((x) => x.low).join(' ');
    at.set(k, [...(at.get(k) ?? []), i]);
  }
  const flags: Flag[] = [];
  for (const [phrase, list] of at) {
    if (list.length < Math.max(OPENER_LEAST, words.length / 2000)) continue;
    const by = new Map<number, number[]>();
    for (const i of list) by.set(words[i]!.r, [...(by.get(words[i]!.r) ?? []), i]);
    for (const [r, here] of by) {
      if (here.length < 2) continue;
      const i = here[1]!;
      flags.push({
        kind: 'opener', sec: rs[r]!.sec.id, s: words[i]!.s, e: words[i + OPENER - 1]!.e, key: phrase, quote: phrase,
        facts: { phrase, n: list.length, here: here.length }, weight: list.length + here.length / 1000,
        basis: { rule: 'opener/1' },
      });
    }
  }
  return flags;
}

/* ---- filter words ---- */

const THING = "(?:the|a|an|his|her|their|my|our|your|its|that|this|these|those|something|someone|it|him|them|me|us|how)\\b";
const FILTERS: { verb: string; re: string }[] = [
  { verb: 'saw', re: `(?:saw|could see) ${THING}` },
  { verb: 'heard', re: `(?:heard|could hear) ${THING}` },
  { verb: 'felt', re: `(?:felt|could feel) ${THING}` },
  { verb: 'noticed', re: `noticed ${THING}` },
  { verb: 'watched', re: `watched ${THING}` },
  { verb: 'realised', re: 'reali[sz]ed (?:that|how|it|he|she|they|the)\\b' },
  { verb: 'wondered', re: 'wondered (?:if|whether|why|how|what|who|where)\\b' },
  { verb: 'knew', re: 'knew that\\b' },
  { verb: 'thought', re: 'thought that\\b' },
];
const FILTER_RE = new RegExp(`(?<![\\p{L}'])(I|[Hh]e|[Ss]he|[Tt]hey|[Ww]e|\\p{Lu}\\p{Ll}+) (?:(?:then|suddenly|also|only|just|now) )?(?:${FILTERS.map((f) => `(${f.re})`).join('|')})`, 'gu');
/** "One or two Flatheads heard": a crowd, not the eyes the reader sees through. */
const CROWD = /(?:^|\s)(?:the|an?|one|two|three|four|five|six|seven|eight|nine|ten|some|many|few|several|all|both|other|those|these|every|each|most|no) $/i;
/** "When he saw the door open", "as soon as they heard": the clause hangs on the seeing. */
const HANGS = /(?:^|[^\p{L}])(?:when|whenever|once|as|if|unless|until|till|after|before|for|because|since|that|though|although|while|where|than|how|what|which|lest|had|did|has|have) $/iu;
/** What was heard is told next ("he heard a voice say:"): the sentence cannot do without it. */
const HEARD_SAID = /^\P{L}*(?:\p{L}+['\p{L}]* ){0,6}?(?:voices?|say|said|saying|cry|crying|call|calling|shout|shouting|whisper|whispering|answer|reply|ask|asking|murmur|tell|speak|speaking)\b/iu;
/** "Jeanne saw it.", "she watched him till he was gone": seeing is what happens here, not a veil over it. */
const SEEN_ONLY = / (?:it|him|them|me|us|her)$/;
const THEN_NOTHING = /^(?:\s*$|\s*[.,;:!?\u2014]| (?:till|until|from|with|and|but|as|when|while|for|again|in|on|at|to|there|now|before|after|through|across|over|under|by|off|out|up|down|away|all|too|then|there|no|not)\b)/;
const NOT_WHO = new Set(['What', 'Who', 'Which', 'That', 'Nobody', 'Nothing', 'It', 'This', 'There', 'And', 'But', 'Then', 'Never', 'If', 'When', 'As']);

function filters(rs: Read[], isName: (s: string) => boolean): { flags: Flag[]; counts: { verb: string; count: number }[] } {
  const flags: Flag[] = [];
  const by = new Map<string, number>();
  for (const read of rs) {
    const here: Flag[] = [];
    for (const p of read.paragraphs) {
      const text = narration(read, p);
      for (const m of text.matchAll(FILTER_RE)) {
        if (NOT_WHO.has(m[1]!)) continue;
        const f = FILTERS[m.slice(2).findIndex((x) => x !== undefined)]!;
        const lead = text.slice(0, m.index);
        if (CROWD.test(lead) || HANGS.test(lead)) continue;
        const after = text.slice(m.index + m[0].length);
        if (SEEN_ONLY.test(m[0]) && (THEN_NOTHING.test(after) || (f.verb === 'watched' && !/ her$/.test(m[0])))) continue;
        if (f.verb === 'heard' && HEARD_SAID.test(text.slice(m.index + m[1]!.length).replace(/^.*?hear?d? /, ''))) continue;
        by.set(f.verb, (by.get(f.verb) ?? 0) + 1);
        const s = p.s + m.index, sen = sentenceAt(p, s);
        if (here.at(-1)?.s === sen.s) continue; // counted, but one sentence is one flag
        const fullSen = p.sentences.find((x) => s >= x.s && s < x.e);
        const cut = fullSen ? filterCut(read.sec.content, read.text, p, fullSen, isName) : null;
        here.push({
          kind: 'filter', sec: read.sec.id, s: sen.s, e: sen.e, key: f.verb, quote: squash(read.text.slice(sen.s, sen.e)),
          facts: { verb: /(?:could )?\p{L}+(?= \p{L}+$)/u.exec(m[0])?.[0] ?? f.verb }, weight: 0,
          basis: { rule: 'filter/1' },
          ...(cut ? { cut } : {}),
        });
      }
    }
    for (const f of here) f.weight = here.filter((x) => Math.abs(x.s - f.s) < 1500).length; // where they gather
    flags.push(...here);
  }
  return { flags, counts: [...by].map(([verb, count]) => ({ verb, count })).sort((a, b) => b.count - a.count) };
}

/* ---- who is speaking ---- */

const SAYS = 'said|says|asked|asks|replied|answered|whispered|muttered|murmured|shouted|yelled|called|cried|snapped|added|continued|agreed|admitted|insisted|demanded|warned|repeated|offered|suggested|protested|announced|declared|explained|observed|remarked|growled|hissed|breathed|told';
const NAME = "(?:(?:Mr|Mrs|Ms|Miss|Dr|Sir|Lady|Lord|Captain|Father|Sister|Brother|Aunt|Uncle|St)\\.? )?\\p{Lu}[\\p{L}'-]+(?: \\p{Lu}[\\p{L}'-]+){0,2}";
const AFTER = new RegExp(`^[\\s,]*(?:(?:${SAYS.replace('|told', '')}) (${NAME})|(${NAME}) (?:${SAYS})\\b)`, 'u');
const BEFORE = new RegExp(`(?:^|[.!?;,\\s])(${NAME}) (?:${SAYS})\\b[^.!?]{0,40}[,:]\\s*$`, 'u');
const NOT_NAMES = new Set(['He', 'She', 'They', 'It', 'We', 'You', 'I', 'The', 'A', 'An', 'His', 'Her', 'Their', 'Someone', 'Somebody', 'Nobody', 'Everyone', 'One', 'Another', 'No']);

/** A name in the text to the character it means: the name as entered, or one word of it that only one character has. */
export function whoIs(people: readonly Person[]): (name: string) => { key: string; name: string } {
  const by = new Map<string, Person | null>();
  const add = (n: string, p: Person) => {
    const k = straight(n).toLowerCase();
    if (k) by.set(k, by.has(k) && by.get(k) !== p ? null : p);
  };
  for (const p of people)
    for (const n of new Set(p.names)) {
      add(n, p);
      const parts = n.split(/\s+/);
      if (parts.length > 1) for (const w of new Set(parts)) if (/^\p{Lu}/u.test(w) && w.length > 2) add(w, p);
    }
  return (name) => {
    const p = by.get(straight(name).toLowerCase());
    return p ? { key: p.id, name: p.name } : { key: name, name };
  };
}

/** The one speaker a paragraph names beside its speech, or null: no name, or two of them. */
export function speakerOf(read: Read, p: Paragraph): string | null {
  const found = new Set<string>();
  const text = narration(read, p);
  for (const q of p.quotes) {
    const a = AFTER.exec(text.slice(q.e - p.s)), b = BEFORE.exec(text.slice(0, q.s - p.s));
    for (const n of [a?.[1] ?? a?.[2], b?.[1]]) if (n && !NOT_NAMES.has(n.split(' ')[0]!)) found.add(n);
  }
  return found.size === 1 ? [...found][0]! : null;
}

export type DialogueLine = {
  read: Read;
  p: Paragraph;
  key: string;
  name: string;
  said: string;
  /** Set by Part 2 when speaker attribution came from or was confirmed by the reading engine. */
  fromModel?: boolean;
  confirmed?: boolean;
};

export function dialogueLines(rs: Read[], who: ReturnType<typeof whoIs>): DialogueLine[] {
  const out: DialogueLine[] = [];
  for (const read of rs)
    for (const p of read.paragraphs) {
      if (!p.quotes.length) continue;
      const n = speakerOf(read, p);
      if (n) out.push({ read, p, ...who(n), said: p.quotes.map((q) => read.text.slice(q.s + 1, q.e)).join(' ') });
    }
  return out;
}

/* ---- voice ---- */

const SHORT = /\b(?:\p{L}+n't|(?:I|you|we|they|he|she|it|that|there|who|what)'(?:m|re|ll|ve|d|s))(?!\p{L})/giu;
const FULL = /\b(?:(?:do|does|did|is|are|was|were|will|would|could|should|have|has|had) not|cannot|I am|(?:you|we|they) are|(?:I|you|he|she|it|we|they) will|(?:it|that|there|he|she) is)(?= \p{L})/giu;
const count = (s: string, re: RegExp): number => (s.match(re) ?? []).length;
const CHOICES = 12; // chances to contract before a habit is called one

export function voicesForLines(
  ls: DialogueLine[],
  notes: VoiceNote[],
  people: Person[],
  who: ReturnType<typeof whoIs>,
  modelRevision?: string,
): { voices: Voice[]; flags: Flag[] } {
  const by = new Map<string, DialogueLine[]>();
  for (const l of ls) by.set(l.key, [...(by.get(l.key) ?? []), l]);
  const noteByKey = new Map<string, VoiceNote>();
  for (const n of notes) {
    const person = people.find((p) => p.id === n.who);
    const k = person?.id ?? who(n.name).key;
    if (k) noteByKey.set(k, n);
  }
  const out: Voice[] = [], flags: Flag[] = [];
  for (const [key, own] of by) {
    const said = own.map((l) => l.said).join('\n');
    const words = tokens(said, 0, said.length).length;
    const stops = own.reduce((n, l) => n + Math.max(1, (l.said.match(/[.!?\u2026]+(?=\s|["\u201d\u2019]|$)/g) ?? []).length), 0);
    const short = count(said, SHORT), full = count(said, FULL), all = short + full;
    const share = all >= CHOICES ? short / all : null;
    out.push({ key, name: own[0]!.name, lines: own.length, words, sentence: words / stops, contracted: share });

    const person = people.find((p) => p.id === key);
    const basisFor = (l: DialogueLine): Basis => ({
      rule: l.fromModel ? 'voice/2' : 'voice/1',
      ...(person ? { covenant: [personRef(person)] } : {}),
      ...(modelRevision && (l.fromModel || l.confirmed) ? { model: modelRevision } : {}),
    });
    const note = noteByKey.get(key);

    // 1.6 Avoided words from writer's voice note (no 12 chances needed)
    if (note && note.avoid.length) {
      const terms = note.avoid.map((w) => squash(straight(w))).filter(Boolean);
      if (terms.length) {
        const avoidRe = new RegExp(`(?<![\\p{L}'])(?:${terms.map((w) => esc(w).replace(/ /g, '\\s+')).join('|')})(?!\\p{L})`, 'giu');
        for (const l of own) {
          const hit = l.said.match(avoidRe);
          if (!hit) continue;
          flags.push({
            kind: 'voice', sec: l.read.sec.id, s: l.p.s, e: l.p.e, key, quote: squash(l.read.text.slice(l.p.s, l.p.e)),
            facts: { name: l.name, words: [...new Set(hit)].slice(0, 2).join(', '), habit: 'avoid' },
            weight: hit.length + 2,
            basis: basisFor(l),
            ...(l.confirmed ? { confirmed: true } : {}),
          });
        }
      }
    }

    // 1.6 Writer's contraction note wins over measured habit (no 12 chances needed)
    if (note && note.shorten !== 'none') {
      const wantFull = note.shorten === 'never';
      for (const l of own) {
        const odd = wantFull ? l.said.match(SHORT) : l.said.match(FULL);
        if (!odd) continue;
        flags.push({
          kind: 'voice', sec: l.read.sec.id, s: l.p.s, e: l.p.e, key, quote: squash(l.read.text.slice(l.p.s, l.p.e)),
          facts: { name: l.name, words: odd.slice(0, 2).join(', '), habit: wantFull ? 'full' : 'short', noted: 1 },
          weight: odd.length + 1,
          basis: basisFor(l),
          ...(l.confirmed ? { confirmed: true } : {}),
        });
      }
      continue;
    }

    if (share === null || (share > 0.1 && share < 0.9)) continue;
    for (const l of own) {
      const odd = share <= 0.1 ? l.said.match(SHORT) : l.said.match(FULL);
      // someone who always contracts may stress one phrase in full; two in a breath is a different voice
      if (!odd || (share >= 0.9 && odd.length < 2)) continue;
      flags.push({
        kind: 'voice', sec: l.read.sec.id, s: l.p.s, e: l.p.e, key, quote: squash(l.read.text.slice(l.p.s, l.p.e)),
        facts: { name: l.name, words: odd.slice(0, 2).join(', '), habit: share <= 0.1 ? 'full' : 'short' }, weight: odd.length + all / 1000,
        basis: basisFor(l),
        ...(l.confirmed ? { confirmed: true } : {}),
      });
    }
  }
  return { voices: out.sort((a, b) => b.words - a.words), flags };
}

/* ---- secrets ---- */

const MINDS = 'knew|remembered|recalled|understood|reali[sz]ed|thought of|thought about';

/** The passage where a character learns the secret, or null when the words are no longer in the book. */
function learnedAt(rs: Read[], l: NonNullable<Learned>): [number, number] | null {
  const home = rs.findIndex((r) => r.sec.id === l.sec);
  if (!l.quote) return home < 0 ? null : [home, 0]; // a whole chapter: from its first word, she cannot tell where in it
  for (const i of [home, ...rs.keys()]) {
    if (i < 0) continue;
    const text = rs[i]!.sec.content, near = l.at ?? 0;
    let best = -1;
    for (let at = text.indexOf(l.quote); at >= 0; at = text.indexOf(l.quote, at + 1))
      if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
    if (best >= 0) return [i, best];
  }
  return null;
}

export function secretsForLines(
  rs: Read[],
  ls: DialogueLine[],
  list: Secret[],
  people: Person[],
  who: ReturnType<typeof whoIs>,
  modelRevision?: string,
): { flags: Flag[]; lost: Report['lost'] } {
  const flags: Flag[] = [], lost: Report['lost'] = [];
  for (const secret of list) {
    const terms = secret.words.map((w) => squash(straight(w))).filter(Boolean);
    if (!terms.length) continue;
    const said = new RegExp(`(?<![\\p{L}'])(?:${terms.map((w) => esc(w).replace(/ /g, '\\s+')).join('|')})(?:'?s)?(?!\\p{L})`, 'iu');
    for (const k of secret.knowers) {
      const from = k.learns ? learnedAt(rs, k.learns) : ([Infinity, 0] as [number, number]);
      if (!from) {
        lost.push({ secret: secret.id, knower: k.id });
        continue;
      }
      const early = (r: number, at: number): boolean => r < from[0] || (r === from[0] && at < from[1]);
      const person = people.find((p) => p.id === k.who);
      const key = person?.id ?? who(k.name).key, name = person?.name ?? k.name;
      const add = (read: Read, sp: Span, how: 'says' | 'thinks', fromModel = false, confirmed = false) =>
        flags.push({
          kind: 'secret', sec: read.sec.id, s: sp.s, e: sp.e, key: secret.id + ':' + k.id,
          quote: squash(read.text.slice(sp.s, sp.e)), facts: { name, secret: secret.name, how, never: k.learns ? 0 : 1 },
          weight: 1 / (1 + read.index),
          basis: {
            rule: fromModel ? 'secret/2' : 'secret/1',
            ...(person ? { covenant: [personRef(person)] } : {}),
            ...(modelRevision && (fromModel || confirmed) ? { model: modelRevision } : {}),
          },
          ...(confirmed ? { confirmed: true } : {}),
        });
      for (const l of ls) {
        if (l.key !== key) continue;
        for (const q of l.p.quotes) {
          const m = said.exec(l.read.text.slice(q.s, q.e));
          if (m && early(l.read.index, q.s + m.index)) {
            add(l.read, sentenceAt(l.p, q.s + m.index), 'says', !!l.fromModel, !!l.confirmed);
            break;
          }
        }
      }
      const called = (person?.names ?? [k.name]).flatMap((n) => [n, n.split(/\s+/)[0]!]).map(straight).filter((n) => n.length > 1 && who(n).key === key);
      if (!called.length) continue;
      const mind = new RegExp(`(?<![\\p{L}'])(?:${[...new Set(called)].map(esc).join('|')}) (?:\\p{Ll}+ )?(?:${MINDS})\\b`, 'u');
      for (const read of rs)
        for (const p of read.paragraphs) {
          const text = narration(read, p);
          for (const sen of p.sentences) {
            const t = text.slice(sen.s - p.s, sen.e - p.s), m = mind.exec(t);
            if (!m || /\b(?:never|hardly|barely|not) /.test(m[0])) continue;
            const w = said.exec(t.slice(m.index + m[0].length));
            if (w && early(read.index, sen.s + m.index)) add(read, sen, 'thinks');
          }
        }
    }
  }
  return { flags, lost };
}

/* ---- the report ---- */

/** Everything the rules find, before the writer's dismissals and the limit (pick). */
export function read(input: Input): Report {
  const can = reads(input.lang);
  if (can === 'none') return { flags: [], filters: [], voices: [], lost: [], lostMarks: [], presence: [] };
  const rs = readSections(input.sections);
  const names = new Set(input.names.flatMap((n) => tokens(straight(n), 0, n.length).map((t) => t.low)).filter((w) => !input.stop.has(w)));
  const words = stream(rs, names);
  const flags = [...openers(rs, words), ...repeats(rs, words, input.stop, can === 'all')];
  if (can !== 'all') return { flags, filters: [], voices: [], lost: [], lostMarks: [], presence: [] };
  const who = whoIs(input.people);
  const ls = dialogueLines(rs, who);
  const f = filters(rs, (n) => input.people.some((p) => p.id === who(n).key));
  const v = voicesForLines(ls, input.voiceNotes ?? [], input.people, who);
  const s = secretsForLines(rs, ls, input.secrets, input.people, who);
  const inj = injuryChecks(rs, input.injuries ?? [], input.people, who);
  const obj = objectChecks(rs, input.objects ?? [], input.people, who);
  const gn = goneChecks(rs, input.gone ?? [], input.people, who, speakerOf);
  const bts = bodyBeats(rs);
  const opn = sceneOpenings(rs);
  const lft = leftovers(rs, input.places, input.people, who);
  const dbl = doubledPassages(rs);
  const met = metTwice(rs, input.people, who, speakerOf);
  const clk = clockChecks(rs);
  const dsc = describedAgain(rs, input.people, who);
  const pres = presenceTable(rs, input.people, who);
  return {
    flags: [
      ...lft, ...s.flags, ...obj.flags, ...inj.flags, ...gn.flags, ...met, ...clk, ...dbl,
      ...v.flags, ...opn, ...bts, ...dsc, ...flags, ...f.flags,
    ],
    filters: f.counts,
    voices: v.voices,
    lost: s.lost,
    lostMarks: [...inj.lost, ...obj.lost, ...gn.lost],
    presence: pres,
  };
}

/** A dismissal: this passage (its section and words), or, with no `sec`, the whole book (or all books on this device). */
export type Dismissal = {
  id: string;
  kind: Kind;
  key: string;
  sec?: string;
  quote?: string;
  reason?: Reason;
  basis?: Basis;
  at?: string;
};
export const silences = (d: Dismissal, f: Flag): boolean => d.kind === f.kind && d.key === f.key && (d.sec === undefined || (d.sec === f.sec && d.quote === f.quote));

/** 1.2 She learns the writer's taste: after 3 separate passages left with the same kind and key, none marked `fixed`,
 *  the next such flag offers "Never in this book" first (never silences on its own). */
export function prefersBookDismiss(f: Flag, dismissed: Dismissal[]): boolean {
  const seen = new Set<string>();
  for (const d of dismissed) {
    if (d.kind !== f.kind || d.key !== f.key || d.sec === undefined || d.reason === 'fixed') continue;
    seen.add(`${d.sec}\0${d.quote ?? ''}`);
  }
  return seen.size >= 3;
}

export const MOST = 10;
export const ORDER: Kind[] = [
  'leftover', 'secret', 'object', 'injury', 'gone', 'position', 'met', 'clock', 'doubled', 'voice', 'opening', 'beat', 'described', 'opener', 'repeat', 'pacing', 'filter',
];
export const SHARE: Record<Kind, number> = {
  leftover: 3, secret: MOST, object: 4, injury: 4, gone: 4, position: 3, met: 3, clock: 3, doubled: 2, voice: 3, opening: 2, beat: 2, described: 2, opener: 2, repeat: 3, pacing: 2, filter: 3,
};

const rankCompare = (a: Flag, b: Flag): number => Number(!!b.confirmed) - Number(!!a.confirmed) || b.weight - a.weight;

/** One filter word alone is how people write: shown when they gather, when she can offer the cut, or when the trained check
 *  agrees. The counts hold them all. */
const GATHER = 3;
const worthSaying = (f: Flag): boolean => f.kind !== 'filter' || !!f.cut || !!f.confirmed || f.weight >= GATHER;

/** What makes two flags the same thing said once: a phrase that comes back is one, wherever it stands. */
export const onceKey = (f: Flag): string => (f.kind === 'repeat' || f.kind === 'opener' || f.kind === 'beat' ? f.kind + f.key : f.kind + f.key + f.sec + f.quote);

/** The flags to show: none the writer has dismissed, one for each phrase, at most ten, the worst first
 *  (with second-opinion flags confirmed by both rule and model ranked first within their kind). */
export function pick(flags: Flag[], dismissed: Dismissal[], sec?: string | null): Flag[] {
  const bucket = new Map<Kind, Flag[]>(ORDER.map((k) => [k, []]));
  const seen = new Set<string>();
  for (const f of [...flags].sort(rankCompare)) {
    if ((sec && f.sec !== sec) || !worthSaying(f) || dismissed.some((d) => silences(d, f))) continue;
    const once = onceKey(f);
    if (seen.has(once)) continue;
    seen.add(once);
    bucket.get(f.kind)!.push(f);
  }
  const chosen = ORDER.flatMap((k) => bucket.get(k)!.splice(0, SHARE[k])).slice(0, MOST);
  for (const k of ORDER) chosen.push(...bucket.get(k)!.splice(0, MOST - chosen.length));
  return chosen.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind) || rankCompare(a, b));
}
