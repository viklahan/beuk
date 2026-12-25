import { fencedRanges, narration, scenesOf, tokens, type Paragraph, type Read, type SceneSpan, type Span } from './text';
import type { Basis, BodyPart, CovenantRef, Flag, Gone, Injury, Person, Place, TrackedObject } from './rules';

/* Part 1 continuity & craft rules (English only):
   1.7 injuries & objects, 1.8 body beats, 1.9 scene openings, 1.11 leftovers,
   1.12 doubled passages, 1.13 gone characters, 1.14 meeting twice,
   1.15 clock checks, 1.16 repeated description, 1.17 character presence counts.

   Each rule applies ONLY the exclusions defined for it. Where a rule cannot tell, it stays silent. */

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const straight = (s: string): string => s.replace(/\u2019/g, "'");
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();

/** Deterministic short hex fingerprint for a Covenant entry when no precomputed hash was passed. */
export function shortHash(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function personRef(p: Person): CovenantRef {
  return { id: p.id, name: p.name, hash: p.hash ?? shortHash(`${p.id}|${p.name}|${p.names.join(',')}`) };
}

/** Resolve a place mark (`from` or `until`) to a `[sectionIndex, charOffset]` bound, or null when lost.
 *  - `side === 'after'` (`from`): whole chapter starts after that chapter (`[home, Infinity]`); exact quote starts at `at + quote.length`.
 *  - `side === 'before'` (`until`): whole chapter ends before that chapter (`[home, 0]`); exact quote ends at `at`. */
export function placeBound(rs: Read[], p: NonNullable<Place>, side: 'after' | 'before'): [number, number] | null {
  const home = rs.findIndex((r) => r.sec.id === p.sec);
  if (!p.quote) return home < 0 ? null : [home, side === 'after' ? Infinity : 0];
  for (const i of [home, ...rs.keys()]) {
    if (i < 0) continue;
    const text = rs[i]!.sec.content;
    const near = p.at ?? 0;
    let best = -1;
    for (let at = text.indexOf(p.quote); at >= 0; at = text.indexOf(p.quote, at + 1)) {
      if (best < 0 || Math.abs(at - near) < Math.abs(best - near)) best = at;
    }
    if (best >= 0) return [i, side === 'after' ? best + p.quote.length : best];
  }
  return null;
}

const isBetween = (r: number, at: number, from: [number, number], until: [number, number]): boolean => {
  const afterFrom = r > from[0] || (r === from[0] && at >= from[1]);
  const beforeUntil = r < until[0] || (r === until[0] && at < until[1]);
  return afterFrom && beforeUntil;
};

/** Whole-word case-matching names that uniquely refer to `key`. */
export function calledNames(
  person: Person | undefined,
  fallbackName: string,
  key: string,
  who: (name: string) => { key: string; name: string },
): string[] {
  const raw = (person?.names ?? [fallbackName])
    .flatMap((n) => {
      const parts = n.split(/\s+/);
      return parts.length > 1 ? [n, ...parts.filter((w) => /^\p{Lu}/u.test(w) && w.length > 2)] : [n];
    })
    .map(straight)
    .filter((n) => n.length > 1 && who(n).key === key);
  return [...new Set(raw)].sort((a, b) => b.length - a.length);
}

/** Clause around index `at` inside sentence text `senText`, split at `;` or `—`. */
function clauseOf(senText: string, at: number): { text: string; start: number } {
  let start = 0;
  for (let i = at - 1; i >= 0; i--) {
    const ch = senText[i]!;
    if (ch === ';' || ch === '\u2014') {
      start = i + 1;
      break;
    }
  }
  let end = senText.length;
  for (let i = at; i < senText.length; i++) {
    const ch = senText[i]!;
    if (ch === ';' || ch === '\u2014') {
      end = i;
      break;
    }
  }
  return { text: senText.slice(start, end), start };
}

/* ---- Shared clause-subject helpers ---- */

/** Strong clause / subordinate boundary splitting before a verb. */
const CLAUSE_SPLIT_RE =
  /[;:\u2014]|\b(?:while|when|whenever|where|because|since|until|before|after|though|although|unless|whether|if|that|which|who|whom|whose)\b/gi;

/** Speech, perception, or cognition verbs whose complement clause can have a different subject. */
const COMPLEMENT_VERB_RE =
  /\b(?:said|told|asked|replied|answered|whispered|muttered|claimed|swore|watched|saw|heard|felt|noticed|knew|thought|believed|hoped|feared|realised|realized|remembered|recalled|imagined|guessed|supposed|let|made|helped)\b/i;

/** Valid text immediately before a main-clause subject (empty, clause/sentence starter, or comma-terminated opener). */
const BEFORE_SUBJ_OK_RE =
  /^(?:|.*[,;:\u2014]|(?:and|but|yet|so|or|then|now|suddenly|slowly|quietly|finally|soon|later|meanwhile|instead|however|still|again|once|here|there|nevertheless))$/i;

/** Optional adverbs allowed directly between a subject and its verb. */
const ADVERBS_ONLY_RE =
  /^(?:\s*(?:slowly|quickly|quietly|softly|suddenly|then|still|just|also|only|again|calmly|briefly|firmly|gently|carefully|sharply|abruptly|silently|barely|almost|even|already|soon|easily|hardly))*\s*$/i;

/** Strip balanced short parentheticals between commas, e.g. `, laughing,` or `, still breathless,`. */
const stripParens = (s: string): string => s.replace(/,\s*[^,]{1,45},\s*/g, ' ');

/** Take the innermost clause immediately preceding `verbPos` in `senText`. */
function localClauseBefore(senText: string, verbPos: number): string {
  let sub = senText.slice(0, verbPos);
  // Cut at the last subordinator or strong punctuation
  let cut = 0;
  for (const m of sub.matchAll(CLAUSE_SPLIT_RE)) {
    cut = m.index! + m[0].length;
  }
  sub = sub.slice(cut);
  // Also cut at `, and / , but / , so / , yet` ONLY when followed by a subject (not a bare coordinated verb like ", and ran")
  const coordSubj = /,\s*(?:and|but|so|yet)\s+(?=(?:(?:then|now|still|suddenly)\s+)?(?:\p{Lu}[\p{L}'-]+|I|he|she|they|we|it|the|a|an|this|that|his|her|their|my|our|your)\b)/giu;
  let cCut = 0;
  for (const m of sub.matchAll(coordSubj)) {
    cCut = m.index! + m[0].length;
  }
  return sub.slice(cCut);
}

/** True when a person matching `nameRe` is the grammatical subject of the verb at `verbPos` in `senText`.
 *  Handles direct subject ("Agnes ran"), parenthetical ("Then Agnes, laughing, climbed"), and coordinated second verb
 *  ("Tomas crossed the room and raised"). Rejects embedded/subordinate subjects ("Agnes watched Tomas lift",
 *  "Agnes said the road ran", "Agnes felt the water that ran", "Tomas watched Agnes, who held"). */
function isSubjectOfVerb(senText: string, verbPos: number, nameRe: RegExp): boolean {
  const local = stripParens(localClauseBefore(senText, verbPos));
  // Find the LAST mention of the target character in `local`
  const gRe = new RegExp(nameRe.source, nameRe.flags.includes('g') ? nameRe.flags : nameRe.flags + 'g');
  let last: RegExpExecArray | null = null;
  for (const m of local.matchAll(gRe)) last = m;
  if (!last) return false;

  const beforeName = local.slice(0, last.index!).trim();
  // Strip optional leading coordinator/adverb after a comma (e.g. "The door swung wide, and Tomas")
  const beforeClean = beforeName.replace(/,\s*(?:and|but|yet|so|or|then)\s*$/i, ',').trim();
  if (!BEFORE_SUBJ_OK_RE.test(beforeClean)) return false;

  const gap = local.slice(last.index! + last[0].length);
  // Case 1: direct subject + optional short adverbs
  if (ADVERBS_ONLY_RE.test(gap)) return true;

  // Case 2: coordinated second verb of the same subject ("Tomas crossed the room and raised...")
  if (COMPLEMENT_VERB_RE.test(gap)) return false;
  const coord = /\s+(?:and|,?\s*then)\s+/i.exec(gap);
  if (!coord) return false;
  const afterCoord = gap.slice(coord.index + coord[0].length);
  // Nothing but optional short adverbs may sit between `and` and the target verb (no new subject!)
  if (!ADVERBS_ONLY_RE.test(afterCoord)) return false;
  // And the first predicate before `and` must not contain another capitalized actor
  const firstPred = gap.slice(0, coord.index);
  if (/\b\p{Lu}[\p{L}'-]+\b/u.test(firstPred)) return false;
  return true;
}

/** True when a person matching `nameRe` is the clause subject performing the action modified by an upper-limb phrase
 *  (e.g. "with both hands", "two-handed") at `phrasePos`. Rejects watching another person ("Agnes watched Tomas lift
 *  the trunk with both hands") and mentions after the phrase ("Tomas took both hands off the wheel and smiled at Agnes"). */
function isSubjectOfUpperPhrase(senText: string, phrasePos: number, nameRe: RegExp): boolean {
  const local = stripParens(localClauseBefore(senText, phrasePos));
  const m = nameRe.exec(local);
  if (!m) return false;
  const beforeName = local.slice(0, m.index).trim().replace(/,\s*(?:and|but|yet|so|or|then)\s*$/i, ',').trim();
  if (!BEFORE_SUBJ_OK_RE.test(beforeName)) return false;
  const between = local.slice(m.index + m[0].length);
  // Reject perception/causative verb + another actor doing the action ("Agnes watched Tomas lift...")
  if (/\b(?:watched|saw|heard|felt|noticed|let|made|helped|had|beheld)\s+(?:\p{Lu}[\p{L}'-]+|him|her|them|someone|the\s+\p{Ll}+)\b/u.test(between)) {
    return false;
  }
  return true;
}

/* ---- 1.7 Injuries & Objects ---- */

const UPPER_PARTS = new Set<BodyPart>(['hand', 'wrist', 'arm', 'shoulder']);
const UPPER_RE = /\b(?:both hands|two-handed|both arms)\b/gi;
const LOWER_RE = /\b(ran|sprinted|jumped|leapt|climbed|kicked)\b/gi;
const OBJ_VERB_RE = /\b(held|carried|drew|raised|gripped|wore|pocketed)\b/gi;
const NEG_OR_COND_BEFORE_RE = /\b(?:not|never|couldn't|could not|wouldn't|would|if|had|hadn't|didn't|did not|cannot|can't)\b/i;

/** Boundary ending the direct-object noun phrase of a transitive verb (keeps `of` for "hilt of the knife"). */
const DIRECT_OBJ_END_RE =
  /[.;!?\u2014:,]|\b(?:while|when|whenever|where|because|since|until|before|after|if|though|although|that|which|who|whom|from|into|onto|toward|towards|across|through|beside|against|above|below|under|over|between|without|about|at|in|on|to|with|by|for)\b|\b(?:and|but|or|yet|so)\s+(?:(?:slowly|quickly|then|still|just|never|not|also)\s+)?(?:\p{Ll}{3,}ed\b|had\b|was\b|were\b|did\b|would\b|could\b|said\b|thought\b|felt\b|saw\b|heard\b|knew\b|ran\b|went\b|came\b|stood\b|sat\b|held\b|drew\b|raised\b|took\b|gave\b|left\b|put\b|set\b|spoke\b|laughed\b|smiled\b|looked\b|turned\b|walked\b|stepped\b|waited\b|watched\b|wondered\b|remembered\b)/iu;

export type LostMark = { kind: 'injury' | 'object' | 'gone'; id: string };

export function injuryChecks(
  rs: Read[],
  list: Injury[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): { flags: Flag[]; lost: LostMark[] } {
  const flags: Flag[] = [];
  const lost: LostMark[] = [];
  for (const inj of list) {
    const from = placeBound(rs, inj.from, 'after');
    const until = inj.until ? placeBound(rs, inj.until, 'before') : ([Infinity, 0] as [number, number]);
    if (!from || !until) {
      lost.push({ kind: 'injury', id: inj.id });
      continue;
    }
    const person = people.find((p) => p.id === inj.who);
    const key = person?.id ?? who(inj.name).key;
    const name = person?.name ?? inj.name;
    const names = calledNames(person, inj.name, key, who);
    if (!names.length) continue;
    const nameRe = new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'u');
    const upper = UPPER_PARTS.has(inj.part);
    const verbRe = upper ? UPPER_RE : LOWER_RE;
    const fromLabel = rs.find((r) => r.sec.id === inj.from.sec)?.sec.label ?? '';
    const basis: Basis = { rule: 'injury/1', ...(person ? { covenant: [personRef(person)] } : {}) };

    for (const read of rs) {
      for (const p of read.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken || !isBetween(read.index, sen.s, from, until)) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          if (!nameRe.test(t)) continue;
          for (const vm of t.matchAll(verbRe)) {
            const vIdx = vm.index!;
            if (NEG_OR_COND_BEFORE_RE.test(t.slice(0, vIdx))) continue;
            const ok = upper ? isSubjectOfUpperPhrase(t, vIdx, nameRe) : isSubjectOfVerb(t, vIdx, nameRe);
            if (!ok) continue;
            flags.push({
              kind: 'injury',
              sec: read.sec.id,
              s: sen.s,
              e: sen.e,
              key: inj.id,
              quote: squash(read.text.slice(sen.s, sen.e)),
              facts: { name, part: inj.part, action: vm[0].toLowerCase(), chapter: fromLabel, never: inj.until ? 0 : 1 },
              weight: 1 / (1 + read.index),
              basis,
            });
            break;
          }
        }
      }
    }
  }
  return { flags, lost };
}

export function objectChecks(
  rs: Read[],
  list: TrackedObject[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): { flags: Flag[]; lost: LostMark[] } {
  const flags: Flag[] = [];
  const lost: LostMark[] = [];
  for (const obj of list) {
    const terms = obj.words.map((w) => squash(straight(w))).filter(Boolean);
    const forbid = (obj.neverCall ?? []).map((w) => squash(straight(w))).filter(Boolean);
    const person = obj.who ? people.find((p) => p.id === obj.who) : undefined;
    const basis: Basis = { rule: 'object/1', ...(person ? { covenant: [personRef(person)] } : {}) };

    // Words this object must never be called — asked about anywhere
    if (forbid.length) {
      const forbidRe = new RegExp(`(?<![\\p{L}'])(?:${forbid.map((w) => esc(w).replace(/ /g, '\\s+')).join('|')})(?:'?s)?(?!\\p{L})`, 'iu');
      for (const read of rs) {
        for (const p of read.paragraphs) {
          for (const sen of p.sentences) {
            const t = read.text.slice(sen.s, sen.e);
            const fm = forbidRe.exec(t);
            if (!fm) continue;
            flags.push({
              kind: 'object',
              sec: read.sec.id,
              s: sen.s,
              e: sen.e,
              key: obj.id + ':never',
              quote: squash(t),
              facts: { item: obj.name, word: fm[0], how: 'forbidden' },
              weight: 1.5 / (1 + read.index),
              basis,
            });
          }
        }
      }
    }

    if (!terms.length || !obj.whoName.trim()) continue;
    const from = placeBound(rs, obj.from, 'after');
    const until = obj.until ? placeBound(rs, obj.until, 'before') : ([Infinity, 0] as [number, number]);
    if (!from || !until) {
      lost.push({ kind: 'object', id: obj.id });
      continue;
    }
    const key = person?.id ?? who(obj.whoName).key;
    const whoName = person?.name ?? obj.whoName;
    const names = calledNames(person, obj.whoName, key, who);
    if (!names.length) continue;
    const nameRe = new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'u');
    const itemRe = new RegExp(`(?<![\\p{L}'])(?:${terms.map((w) => esc(w).replace(/ /g, '\\s+')).join('|')})(?:'?s)?(?!\\p{L})`, 'iu');
    const fromLabel = rs.find((r) => r.sec.id === obj.from.sec)?.sec.label ?? '';

    for (const read of rs) {
      for (const p of read.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken || !isBetween(read.index, sen.s, from, until)) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          if (!nameRe.test(t) || !itemRe.test(t)) continue;
          for (const vm of t.matchAll(OBJ_VERB_RE)) {
            const vIdx = vm.index!;
            if (NEG_OR_COND_BEFORE_RE.test(t.slice(0, vIdx))) continue;
            if (!isSubjectOfVerb(t, vIdx, nameRe)) continue;
            // The object must be the direct object of THAT verb (not in a prior clause or after a second verb)
            const cl = clauseOf(t, vIdx);
            const afterVerb = cl.text.slice(vIdx - cl.start + vm[0].length);
            const endM = DIRECT_OBJ_END_RE.exec(afterVerb);
            const directObj = endM ? afterVerb.slice(0, endM.index) : afterVerb;
            if (!itemRe.test(directObj)) continue;
            flags.push({
              kind: 'object',
              sec: read.sec.id,
              s: sen.s,
              e: sen.e,
              key: obj.id,
              quote: squash(read.text.slice(sen.s, sen.e)),
              facts: { name: whoName, item: obj.name, verb: vm[1]!.toLowerCase(), chapter: fromLabel, how: 'used', never: obj.until ? 0 : 1 },
              weight: 1 / (1 + read.index),
              basis,
            });
            break;
          }
        }
      }
    }
  }
  return { flags, lost };
}

/* ---- 1.8 Body beats ---- */

const BEAT_WINDOW = 5000; // words
const BEAT_MIN = 6; // "more than five times"
const BEAT_NOT_WHO = new Set([
  'What', 'Who', 'Which', 'That', 'Nobody', 'Nothing', 'It', 'This', 'There', 'And', 'But', 'Then', 'Never', 'If', 'When', 'As', 'The', 'A', 'An', 'In', 'On', 'At', 'For', 'With', 'From', 'By', 'To', 'Of', 'Or', 'Nor', 'So', 'Yet', 'After', 'Before', 'While', 'Since', 'Until', 'Though', 'Although', 'Because', 'Here', 'Now', 'Still', 'Only', 'Just', 'Even', 'Already', 'Once', 'Again', 'Soon', 'Later',
]);

const BEAT_DEFS: { key: string; re: string }[] = [
  { key: 'nodded', re: '(?:nodded|gave a (?:short |slight |quick |slow |brief )?nod)' },
  { key: 'shrugged', re: '(?:shrugged|gave a (?:short |slight |quick |small )?shrug)' },
  { key: 'sighed', re: 'sighed' },
  { key: 'smiled', re: 'smiled' },
  { key: 'frowned', re: 'frowned' },
  { key: 'swallowed', re: 'swallowed(?: hard)?' },
  { key: 'blinked', re: 'blinked' },
  { key: 'let out a breath', re: '(?:let out a (?:long |slow |deep |sharp |quiet |soft )?breath|exhaled)' },
  { key: 'shook head', re: 'shook (?:his|her|their|my) head' },
  { key: 'raised eyebrows', re: '(?:raised (?:his|her|their|my|an) eyebrows?|arched an eyebrow)' },
  { key: 'bit lip', re: 'bit (?:his|her|their|my) lip' },
  { key: 'cleared throat', re: 'cleared (?:his|her|their|my) throat' },
  { key: 'clenched jaw', re: 'clenched (?:his|her|their|my) jaw' },
  { key: 'rubbed eyes', re: 'rubbed (?:his|her|their|my) eyes' },
  { key: 'crossed arms', re: 'crossed (?:his|her|their|my) arms' },
  { key: 'rolled eyes', re: 'rolled (?:his|her|their|my) eyes' },
  { key: 'winced', re: 'winced' },
  { key: 'grinned', re: 'grinned' },
  { key: 'grimaced', re: 'grimaced' },
  { key: 'chuckled', re: 'chuckled' },
];

const BEAT_ADV = '(?:(?:just|only|merely|slowly|softly|quietly|faintly|briefly|simply|almost|hardly|barely|then|still|again|suddenly) )?';
/** Fast pre-check so paragraphs with no beat word skip both BEAT_RE and tokenizing. */
const BEAT_FAST_RE =
  /\b(?:nodded|nod|shrugged|shrug|sighed|smiled|frowned|swallowed|blinked|breath|exhaled|shook|raised|arched|bit|cleared|clenched|rubbed|crossed|rolled|winced|grinned|grimaced|chuckled)\b/;
/** Matches a person subject directly before the beat OR followed by a short first verb + "and / then" + beat ("Mara turned and nodded"). */
const BEAT_RE = new RegExp(
  `(?<![\\p{L}'])(I|[Hh]e|[Ss]he|[Tt]hey|[Ww]e|\\p{Lu}[\\p{L}'-]+) (?:\\p{Ll}+(?: \\p{Ll}+){0,3} (?:and|,? then) )?${BEAT_ADV}(?:${BEAT_DEFS.map((b) => `(${b.re})`).join('|')})(?!\\p{L})`,
  'gu',
);

const WORD_COUNT_RE = /\S+/g;
const countWordsFast = (s: string): number => (s.match(WORD_COUNT_RE) ?? []).length;

export function bodyBeats(rs: Read[]): Flag[] {
  type Hit = { r: number; s: number; e: number; wordPos: number; quote: string };
  const byBeat = new Map<string, Hit[]>();
  let wordCount = 0;

  for (const read of rs) {
    for (const p of read.paragraphs) {
      const pText = read.text.slice(p.s, p.e);
      if (BEAT_FAST_RE.test(pText)) {
        const nar = p.quotes.length ? narration(read, p) : pText;
        if (BEAT_FAST_RE.test(nar)) {
          let pWords: ReturnType<typeof tokens> | null = null;
          for (const m of nar.matchAll(BEAT_RE)) {
            if (BEAT_NOT_WHO.has(m[1]!)) continue;
            const idx = m.slice(2).findIndex((x) => x !== undefined);
            if (idx < 0) continue;
            const def = BEAT_DEFS[idx]!;
            const s = p.s + m.index;
            const e = s + m[0].length;
            pWords ??= tokens(read.text, p.s, p.e);
            let inP = 0;
            while (inP < pWords.length && pWords[inP]!.s < s) inP++;
            const sen = p.sentences.find((x) => s >= x.s && s < x.e) ?? p;
            const list = byBeat.get(def.key) ?? [];
            list.push({ r: read.index, s, e, wordPos: wordCount + inP, quote: squash(read.text.slice(sen.s, sen.e)) });
            byBeat.set(def.key, list);
          }
          wordCount += pWords ? pWords.length : countWordsFast(pText);
          continue;
        }
      }
      wordCount += countWordsFast(pText);
    }
  }

  const flags: Flag[] = [];
  for (const [beat, hits] of byBeat) {
    if (hits.length < BEAT_MIN) continue;
    let best: { hit: Hit; first: Hit; count: number } | null = null;
    for (let i = BEAT_MIN - 1; i < hits.length; i++) {
      const cur = hits[i]!;
      let j = i;
      while (j > 0 && cur.wordPos - hits[j - 1]!.wordPos <= BEAT_WINDOW) j--;
      const n = i - j + 1;
      if (n >= BEAT_MIN) {
        best = { hit: cur, first: hits[j]!, count: n };
      }
    }
    if (!best) continue;
    flags.push({
      kind: 'beat',
      sec: rs[best.hit.r]!.sec.id,
      s: best.hit.s,
      e: best.hit.e,
      key: beat,
      quote: best.hit.quote,
      facts: { beat, n: best.count },
      weight: best.count + best.hit.wordPos / 1_000_000,
      first: { sec: rs[best.first.r]!.sec.id, s: best.first.s, e: best.first.e },
      basis: { rule: 'beat/1' },
    });
  }
  return flags;
}

/* ---- 1.9 Scene openings ---- */

/** "It was cold and dark", "It was raining" — rejects non-weather NPs ("It was a cold supper"),
 *  evaluative "of <person>" ("It was bright of her"), and epistemic "that <clause>" ("It was clear that Tomas lied"). */
const WEATHER_IT_WAS_ADJ_RE =
  /^it (?:was|is|had been|grew|turned|became) (?:(?:very|bitterly|terribly|damply|piercingly|still|already|quite|rather|so|too|getting|growing) )?(?:rain(?:ing|y)|snow(?:ing|y)|drizzling|hailing|sleeting|pouring|storming|windy|foggy|misty|frosty|stormy|cloudy|overcast|cold|chilly|hot|humid|damp|dark|bright|grey|gray|clear|sunny|muggy|freezing|sultry|bleak)(?=(?:\s+(?:and|out|outside|again|still|now|already|in|on|over|across|along|above|by|at|when|before|after|that (?:night|morning|evening|afternoon|day))\b|[.,;!\u2014]|$))/i;

const WEATHER_IT_WAS_NOUN_RE =
  /^it (?:was|is|had been) (?:(?:a|an|the) )?(?:[a-z-]+ ){0,2}(?:rain|snow|wind|fog|mist|frost|storm|gale|drizzle|hail|sleet|tempest|squall|dawn|dusk|twilight|sunset|sunrise|morning|evening|night|midnight|noon|afternoon|daybreak|sunlight|moonlight|darkness|sky|weather)\b/i;

const WEATHER_NOUN =
  '(?:rain|snow|wind|fog|mist|frost|storm|thunder|lightning|clouds?|gale|drizzle|hail|sleet|breeze|sky|heavens|dawn|dusk|twilight|sunset|sunrise|sun|sunlight|sunshine|moon|moonlight|starlight|stars|light|daylight|darkness|shadows?|gloom|morning|evening|night)';

const WEATHER_VERB =
  '(?:was|were|is|are|had|has|would|could|still|already|slowly|softly|now|then|fell|blew|hung|settled|crept|slanted|poured|drifted|rolled|lay|rose|sank|faded|broke|gathered|swept|lashed|beat|pelted|streamed|spilled|pooled|glowed|shone|gleamed|glinted|burned|burnt|dimmed|thickened|lifted|cleared|darkened|brightened|filled|covered|wrapped|blanketed|cloaked|bathed|lit|touched|struck|hit|cut|stung|bit|howled|whispered|murmured|rumbled|cracked|flashed|streaked|came|went|turned|grew|seemed|looked|remained|stayed|kept|held|made|brought|gave|took|cast|threw|sent|dropped|clung|swirled|whirled|shimmered|glittered|sparkled)';

const WEATHER_SUBJ_RE = new RegExp(
  `^(?:(?:the|a|an|that|this) )?(?:[a-z-]+ ){0,2}${WEATHER_NOUN} ${WEATHER_VERB}\\b`,
  'i',
);

function opensOnWeather(read: Read, sc: SceneSpan): Span | null {
  const firstP = sc.paragraphs[0];
  if (!firstP) return null;
  const firstSen = firstP.sentences[0];
  if (!firstSen || firstSen.spoken) return null;
  const text = squash(read.text.slice(firstSen.s, firstSen.e));
  if (!text || /^["\u201c\u2018']/.test(text)) return null;
  if (WEATHER_IT_WAS_ADJ_RE.test(text) || WEATHER_IT_WAS_NOUN_RE.test(text) || WEATHER_SUBJ_RE.test(text)) return firstSen;
  return null;
}

export function sceneOpenings(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  let run: { read: Read; sen: Span }[] = [];

  const flush = () => {
    if (run.length >= 3) {
      const third = run[2]!;
      const first = run[0]!;
      flags.push({
        kind: 'opening',
        sec: third.read.sec.id,
        s: third.sen.s,
        e: third.sen.e,
        key: `opening:${first.read.sec.id}:${first.sen.s}`,
        quote: squash(third.read.text.slice(third.sen.s, third.sen.e)),
        facts: { n: run.length },
        weight: run.length,
        first: { sec: first.read.sec.id, s: first.sen.s, e: first.sen.e },
        basis: { rule: 'opening/1' },
      });
    }
    run = [];
  };

  for (const read of rs) {
    for (const sc of scenesOf(read)) {
      if (!sc.paragraphs.length) continue;
      const hit = opensOnWeather(read, sc);
      if (hit) run.push({ read, sen: hit });
      else flush();
    }
  }
  flush();
  return flags;
}

/* ---- 1.11 Leftovers ---- */

const BRACKET_LEFTOVER_RE =
  /\[\s*(?:TK(?:\b[^\]]*)?|TODO(?:\b[^\]]*)?|TBD(?:\b[^\]]*)?|INSERT(?:\b[^\]]*)?|author\s+note\s*:[^\]]*|note\s*:[^\]]*)\]/gi;
/** Matches planning labels at paragraph start, including bold/italic markdown (`**Timeline:**`, `*Backstory:*`). */
const PLANNING_LABEL_RE = /^\s*(?:\*\*|__|\*|_)?\s*(Timeline|Continuity|Backstory|Canon)\s*:(?:\*\*|__|\*|_)?/i;
const CALENDAR_WORDS = new Set([
  'January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December',
  'Jan', 'Feb', 'Mar', 'Apr', 'Jun', 'Jul', 'Aug', 'Sep', 'Sept', 'Oct', 'Nov', 'Dec',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday',
  'Mon', 'Tue', 'Tues', 'Wed', 'Thu', 'Thur', 'Thurs', 'Fri', 'Sat', 'Sun',
]);
const CAST_SHEET_RE = /^\s*(\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){0,2}),\s*(1[01]\d|[1-9]\d?)\s*(?:\u2014|--|\u2013)\s*\S+/u;

export function leftovers(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  for (const read of rs) {
    const raw = read.sec.content;
    // 1. Bracketed notes in raw text (not markdown links `[...](...)`)
    for (const m of raw.matchAll(BRACKET_LEFTOVER_RE)) {
      const s = m.index!;
      const e = s + m[0].length;
      if (raw[e] === '(') continue;
      flags.push({
        kind: 'leftover',
        sec: read.sec.id,
        s,
        e,
        key: 'bracket:' + squash(m[0]).toLowerCase(),
        quote: squash(m[0]),
        facts: { text: squash(m[0]), how: 'bracket' },
        weight: 2,
        basis: { rule: 'leftover/1' },
      });
    }
    // 2. Narration paragraphs opening with planning labels or cast-sheet lines
    for (const p of read.paragraphs) {
      const rawP = raw.slice(p.s, p.e);
      if (p.quotes.some((q) => q.s <= p.s + rawP.length - rawP.trimStart().length)) continue;
      const lm = PLANNING_LABEL_RE.exec(rawP);
      if (lm) {
        flags.push({
          kind: 'leftover',
          sec: read.sec.id,
          s: p.s,
          e: p.e,
          key: 'label:' + lm[1]!.toLowerCase(),
          quote: squash(rawP),
          facts: { text: lm[1]! + ':', how: 'label' },
          weight: 1.5,
          basis: { rule: 'leftover/1' },
        });
        continue;
      }
      const cm = CAST_SHEET_RE.exec(rawP);
      if (cm && !CALENDAR_WORDS.has(cm[1]!.split(/\s+/)[0]!)) {
        flags.push({
          kind: 'leftover',
          sec: read.sec.id,
          s: p.s,
          e: p.e,
          key: 'cast:' + cm[1]!.toLowerCase(),
          quote: squash(rawP),
          facts: { text: squash(rawP).slice(0, 80), how: 'cast' },
          weight: 1.5,
          basis: { rule: 'leftover/1' },
        });
      }
    }
  }
  return flags;
}

/* ---- 1.12 The same passage twice ---- */

const DOUBLED_GAP = 8;
const DOUBLED_CHARS = 85;
const DOUBLED_WORDS = 12;
const DOUBLED_SHARE = 0.48;

const LONG_WORD_RE = /[a-zA-Z]{5,}/g;

export function doubledPassages(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  for (const read of rs) {
    const raw = read.sec.content;
    const fenced = fencedRanges(raw);
    const eligible: { idx: number; p: Paragraph; words: Set<string>; text: string }[] = [];

    read.paragraphs.forEach((p, idx) => {
      if (p.e - p.s <= DOUBLED_CHARS) return;
      if (fenced.some((f) => p.s >= f.s && p.s < f.e)) return;
      if (/^[ \t]*>/.test(raw.slice(p.s, p.e))) return;
      const clean = squash(read.text.slice(p.s, p.e));
      if (clean.length <= DOUBLED_CHARS) return;
      const set = new Set<string>();
      for (const m of clean.matchAll(LONG_WORD_RE)) set.add(m[0].toLowerCase());
      if (set.size <= DOUBLED_WORDS) return;
      eligible.push({ idx, p, words: set, text: clean });
    });

    const flagged = new Set<number>();
    for (let b = 1; b < eligible.length; b++) {
      const cur = eligible[b]!;
      for (let a = b - 1; a >= 0; a--) {
        const prev = eligible[a]!;
        if (cur.idx - prev.idx > DOUBLED_GAP) break;
        let inter = 0;
        for (const w of cur.words) if (prev.words.has(w)) inter++;
        const union = cur.words.size + prev.words.size - inter;
        const share = union > 0 ? inter / union : 0;
        if (share > DOUBLED_SHARE && !flagged.has(cur.idx)) {
          flagged.add(cur.idx);
          flags.push({
            kind: 'doubled',
            sec: read.sec.id,
            s: cur.p.s,
            e: cur.p.e,
            key: `doubled:${read.sec.id}:${cur.p.s}`,
            quote: cur.text,
            facts: { share: Math.round(share * 100) },
            weight: share,
            first: { sec: read.sec.id, s: prev.p.s, e: prev.p.e },
            basis: { rule: 'doubled/1' },
          });
          break;
        }
      }
    }
  }
  return flags;
}

/* ---- 1.13 Someone who is gone & shared action-subject check ---- */

const MEMORY_CUE_RE =
  /\b(?:remembered|remembering|memory|memories|dreamed|dreamt|dream|dreaming|nightmare|ghost|spirit|phantom|apparition|vision|years earlier|months earlier|weeks earlier|days earlier|years ago|long ago|back then|once upon|flashback|recalled|recollection|in his mind|in her mind|in their mind)\b/i;

const ACTIVE_IRREG_RE =
  /^(?:said|asked|replied|answered|spoke|whispered|muttered|murmured|shouted|cried|called|ran|came|went|sat|stood|took|gave|held|got|made|left|kept|set|put|laid|rose|fell|ate|drank|slept|woke|read|wrote|sang|fought|drove|rode|sailed|flew|swam|drew|threw|struck|hit|cut|shut|caught|brought|bought|found|heard|saw|felt|shook|broke|wore|tore|stole|chose|began|rang|hung|clung|flung|swung|dug|spun|stuck|won|hid|slid|lit|fled|met|led|fed|paid|sold|told|sent|spent|lent|bent|built|swept|crept|knelt|leapt|let)\b/i;

const NOT_ACTIVE_AFTER = /^(?:had|hadn't|would|wouldn't|could|couldn't|might|should|shouldn't|was|were|is|are|been|be|never|not|didn't|did)\b/i;

const AFTER_SUBJECT_VERB_RE =
  /^\s+(?:(?:slowly|quickly|quietly|softly|suddenly|then|still|just|also|only|again|calmly|briefly|firmly|gently|carefully|sharply|abruptly|silently|barely|almost)\s+)?(\p{Ll}+)\b/u;

/** True when a person matching precompiled `nameRe` acts as a main-clause subject of an active verb in narration sentence `t`.
 *  Excludes relative/subordinate clauses describing a thing or past time ("the coat Tomas gave her", "the house Tomas built",
 *  "Everything Tomas said", "since the day Tomas came", "since Tomas died"), pluperfect ("Tomas had said"), and modals. */
export function actsInSentenceRe(t: string, nameRe: RegExp): boolean {
  for (const m of t.matchAll(nameRe)) {
    const idx = m.index!;
    const before = t.slice(0, idx).trim();
    const beforeClean = before.replace(/,\s*(?:and|but|yet|so|or|then)\s*$/i, ',').trim();
    if (!BEFORE_SUBJ_OK_RE.test(beforeClean)) continue;
    const after = t.slice(idx + m[0].length);
    const am = AFTER_SUBJECT_VERB_RE.exec(after);
    if (!am) continue;
    const verb = am[1]!;
    if (NOT_ACTIVE_AFTER.test(verb)) continue;
    if (ACTIVE_IRREG_RE.test(verb) || (verb.length >= 4 && verb.endsWith('ed'))) return true;
  }
  return false;
}

export function goneChecks(
  rs: Read[],
  list: Gone[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
  speakerOfFn: (read: Read, p: Paragraph) => string | null,
): { flags: Flag[]; lost: LostMark[] } {
  const flags: Flag[] = [];
  const lost: LostMark[] = [];

  for (const g of list) {
    const from = placeBound(rs, g.from, 'after');
    const until = g.until ? placeBound(rs, g.until, 'before') : ([Infinity, 0] as [number, number]);
    if (!from || !until) {
      lost.push({ kind: 'gone', id: g.id });
      continue;
    }
    const person = people.find((p) => p.id === g.who);
    const key = person?.id ?? who(g.name).key;
    const name = person?.name ?? g.name;
    const names = calledNames(person, g.name, key, who);
    const nameRe = names.length ? new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'gu') : null;
    const fromLabel = rs.find((r) => r.sec.id === g.from.sec)?.sec.label ?? '';
    const basis: Basis = { rule: 'gone/1', ...(person ? { covenant: [personRef(person)] } : {}) };

    for (const read of rs) {
      for (const sc of scenesOf(read)) {
        const firstP = sc.paragraphs[0];
        if (firstP && MEMORY_CUE_RE.test(read.text.slice(firstP.s, firstP.e))) continue;

        for (const p of sc.paragraphs) {
          if (!isBetween(read.index, p.s, from, until)) continue;
          const nar = narration(read, p);
          // 1. Speaks (named speaker beside speech)
          if (p.quotes.length) {
            const sp = speakerOfFn(read, p);
            if (sp && who(sp).key === key) {
              if (!MEMORY_CUE_RE.test(nar) && !/\bhad\s+(?:\p{Ll}+\s+)?(?:said|asked|replied|answered|whispered|told|spoken|cried|muttered|called|promised|warned)\b/iu.test(nar)) {
                flags.push({
                  kind: 'gone',
                  sec: read.sec.id,
                  s: p.s,
                  e: p.e,
                  key: g.id,
                  quote: squash(read.text.slice(p.s, p.e)),
                  facts: { name, how: 'speaks', chapter: fromLabel, never: g.until ? 0 : 1 },
                  weight: 1.2 / (1 + read.index),
                  basis,
                });
                continue;
              }
            }
          }
          // 2. Does something in narration
          if (!nameRe) continue;
          for (const sen of p.sentences) {
            if (sen.spoken || !isBetween(read.index, sen.s, from, until)) continue;
            const t = nar.slice(sen.s - p.s, sen.e - p.s);
            if (MEMORY_CUE_RE.test(t)) continue;
            if (!actsInSentenceRe(t, nameRe)) continue;
            flags.push({
              kind: 'gone',
              sec: read.sec.id,
              s: sen.s,
              e: sen.e,
              key: g.id,
              quote: squash(read.text.slice(sen.s, sen.e)),
              facts: { name, how: 'acts', chapter: fromLabel, never: g.until ? 0 : 1 },
              weight: 1 / (1 + read.index),
              basis,
            });
          }
        }
      }
    }
  }
  return { flags, lost };
}

/* ---- 1.14 Meeting twice ---- */

const MET_NEVER_RE = /\bhad never met\b/i;
const MET_INTRO_RE = /\bintroduced (?:himself|herself|themselves) to\b/i;
const MET_SHOOK_RE = /\bshook hands for the first time\b/i;
const MET_ANY_RE = /\b(?:had never met|introduced (?:himself|herself|themselves) to|shook hands for the first time)\b/i;
const MET_SUBJ_BOUND_RE = /[.;!?\u2014:,]|\b(?:that|why|how|whether|if|when|while|because|though|although|told|asked|said|whispered|replied|answered|admitted|confessed|explained|warned|assured|reminded)\b/gi;
const MET_OBJ_BOUND_RE = /[.;!?\u2014:,]|\b(?:before|until|since|when|while|because|though|although|with|at|in|on|for|from|after|as|but|yet|so)\b/i;

type CompiledPerson = { person: Person; testRe: RegExp; actRe: RegExp };

/** Extract the Covenant people acting as the immediate subject right before `phraseIdx`, or empty when a pronoun is the subject. */
function metSubjectsBefore(t: string, phraseIdx: number, compiled: CompiledPerson[]): Person[] {
  let sub = t.slice(0, phraseIdx);
  let cut = 0;
  for (const m of sub.matchAll(MET_SUBJ_BOUND_RE)) cut = m.index! + m[0].length;
  sub = sub.slice(cut).trim();
  // If a pronoun directly precedes the meeting phrase ("she had never met"), that pronoun is the subject, not an earlier name
  if (/\b(?:he|she|they|I|we)\s*$/i.test(sub)) return [];
  return compiled.filter((c) => c.testRe.test(sub)).map((c) => c.person);
}

/** Extract the Covenant people in the direct-object slot immediately after a meeting phrase. */
function metObjectsAfter(t: string, afterIdx: number, compiled: CompiledPerson[]): Person[] {
  const tail = t.slice(afterIdx);
  const bm = MET_OBJ_BOUND_RE.exec(tail);
  const obj = (bm ? tail.slice(0, bm.index) : tail).trim();
  if (!obj) return [];
  return compiled.filter((c) => c.testRe.test(obj)).map((c) => c.person);
}

/** Return the exact pairs of Covenant characters who are described as meeting each other in narration sentence `t`. */
function metPairsIn(t: string, compiled: CompiledPerson[]): [Person, Person][] {
  const pairs: [Person, Person][] = [];
  const addCross = (subs: Person[], objs: Person[]) => {
    for (const a of subs) {
      for (const b of objs) {
        if (a.id !== b.id) pairs.push([a, b]);
      }
    }
  };

  const nm = MET_NEVER_RE.exec(t);
  if (nm) {
    const subs = metSubjectsBefore(t, nm.index, compiled);
    const objs = metObjectsAfter(t, nm.index + nm[0].length, compiled);
    addCross(subs, objs);
  }
  const im = MET_INTRO_RE.exec(t);
  if (im) {
    const subs = metSubjectsBefore(t, im.index, compiled);
    const objs = metObjectsAfter(t, im.index + im[0].length, compiled);
    addCross(subs, objs);
  }
  const sm = MET_SHOOK_RE.exec(t);
  if (sm) {
    const subs = metSubjectsBefore(t, sm.index, compiled);
    const afterStr = t.slice(sm.index + sm[0].length);
    const withM = /^\s+with\b/i.exec(afterStr);
    if (withM) {
      const objs = metObjectsAfter(t, sm.index + sm[0].length + withM[0].length, compiled);
      addCross(subs, objs);
    } else if (subs.length >= 2) {
      for (let i = 0; i < subs.length; i++) {
        for (let j = i + 1; j < subs.length; j++) pairs.push([subs[i]!, subs[j]!]);
      }
    }
  }
  return pairs;
}

export function metTwice(
  rs: Read[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
  speakerOfFn: (read: Read, p: Paragraph) => string | null,
): Flag[] {
  if (people.length < 2) return [];
  // Fast exit: if no chapter holds any of the three meeting phrases, nothing can fire
  let lastMetSec = -1;
  for (let i = 0; i < rs.length; i++) {
    if (MET_ANY_RE.test(rs[i]!.text)) lastMetSec = i;
  }
  if (lastMetSec < 0) return [];
  const compiled: CompiledPerson[] = [];
  const allNames: string[] = [];
  const personIds = new Set(people.map((p) => p.id));

  for (const p of people) {
    const names = calledNames(p, p.name, p.id, who);
    if (!names.length) continue;
    allNames.push(...names);
    const pat = `(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`;
    compiled.push({
      person: p,
      testRe: new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!\\p{L})`, 'u'),
      actRe: new RegExp(pat, 'gu'),
    });
  }
  if (compiled.length < 2) return [];
  const anyNameRe = new RegExp(`(?<![\\p{L}'])(?:${[...new Set(allNames)].sort((a, b) => b.length - a.length).map(esc).join('|')})(?!\\p{L})`, 'u');

  const pairFirst = new Map<string, { secIdx: number; sceneAt: number; span: Span }>();
  const flags: Flag[] = [];
  const pairKey = (a: string, b: string) => (a < b ? `${a}:${b}` : `${b}:${a}`);

  for (let ri = 0; ri <= lastMetSec; ri++) {
    const read = rs[ri]!;
    for (const sc of scenesOf(read)) {
      const presentHere = new Set<string>();
      const sceneSpan = sc.paragraphs[0] ?? { s: sc.s, e: sc.e };

      for (const p of sc.paragraphs) {
        const nar = narration(read, p);
        // Check meeting sentences BEFORE recording this scene's presence
        if (MET_ANY_RE.test(nar)) {
          for (const sen of p.sentences) {
            if (sen.spoken) continue;
            const t = nar.slice(sen.s - p.s, sen.e - p.s);
            if (!MET_ANY_RE.test(t) || !anyNameRe.test(t)) continue;
            for (const [a, b] of metPairsIn(t, compiled)) {
              const pk = pairKey(a.id, b.id);
              const prev = pairFirst.get(pk);
              if (!prev) continue;
              flags.push({
                kind: 'met',
                sec: read.sec.id,
                s: sen.s,
                e: sen.e,
                key: pk,
                quote: squash(read.text.slice(sen.s, sen.e)),
                facts: { a: a.name, b: b.name, chapter: rs[prev.secIdx]!.sec.label },
                weight: 1 / (1 + read.index),
                first: { sec: rs[prev.secIdx]!.sec.id, s: prev.span.s, e: prev.span.e },
                basis: { rule: 'met/1', covenant: [personRef(a), personRef(b)] },
              });
            }
          }
        }

        // Record who spoke or acted in this scene (fast pre-check skips sentences with no Covenant name)
        if (p.quotes.length) {
          const sp = speakerOfFn(read, p);
          if (sp) {
            const resolved = who(sp).key;
            if (personIds.has(resolved)) presentHere.add(resolved);
          }
        }
        if (anyNameRe.test(nar)) {
          for (const sen of p.sentences) {
            if (sen.spoken) continue;
            const t = nar.slice(sen.s - p.s, sen.e - p.s);
            if (!anyNameRe.test(t)) continue;
            for (const c of compiled) {
              if (!presentHere.has(c.person.id) && c.testRe.test(t) && actsInSentenceRe(t, c.actRe)) {
                presentHere.add(c.person.id);
              }
            }
          }
        }
      }

      const ids = [...presentHere];
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const pk = pairKey(ids[i]!, ids[j]!);
          if (!pairFirst.has(pk)) pairFirst.set(pk, { secIdx: read.index, sceneAt: sc.at, span: sceneSpan });
        }
      }
    }
  }
  return flags;
}

/* ---- 1.15 The clock ---- */

const MONTH_MAP: Record<string, number> = {
  january: 1, jan: 1, february: 2, feb: 2, march: 3, mar: 3, april: 4, apr: 4,
  may: 5, june: 6, jun: 6, july: 7, jul: 7, august: 8, aug: 8,
  september: 9, sep: 9, sept: 9, october: 10, oct: 10, november: 11, nov: 11, december: 12, dec: 12,
};

const WEEKDAY_OPT = '(?:(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday),?\\s+)?';
const MONTH_PAT = '(January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.?|Apr\\.?|Jun\\.?|Jul\\.?|Aug\\.?|Sep\\.?|Sept\\.?|Oct\\.?|Nov\\.?|Dec\\.?)';
const DMY_RE = new RegExp(`^${WEEKDAY_OPT}(\\d{1,2})(?:st|nd|rd|th)?\\s+${MONTH_PAT},?\\s+(\\d{3,4})\\.?$`, 'i');
const MDY_RE = new RegExp(`^${WEEKDAY_OPT}${MONTH_PAT}\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{3,4})\\.?$`, 'i');

function parseDateBlock(raw: string): { text: string; key: number; s: number; e: number } | null {
  const lead = raw.length - raw.trimStart().length;
  if (lead >= raw.length) return null;
  const endNl = raw.indexOf('\n', lead);
  const blockEnd = endNl < 0 ? raw.length : endNl;
  const line = raw.slice(lead, blockEnd).trim();
  const clean = line.replace(/^[*_]+|[*_]+$/g, '').trim();
  let day = 0, month = 0, year = 0;
  let m = DMY_RE.exec(clean);
  if (m) {
    day = Number(m[1]);
    month = MONTH_MAP[m[2]!.replace(/\.$/, '').toLowerCase()] ?? 0;
    year = Number(m[3]);
  } else {
    m = MDY_RE.exec(clean);
    if (!m) return null;
    month = MONTH_MAP[m[1]!.replace(/\.$/, '').toLowerCase()] ?? 0;
    day = Number(m[2]);
    year = Number(m[3]);
  }
  if (!month || day < 1 || day > 31) return null;
  const maxDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > maxDay) return null;
  return { text: clean, key: year * 10000 + month * 100 + day, s: lead, e: blockEnd };
}

const NIGHT_CUE_RE =
  /\b(?:night (?:had )?fallen|night fell|dusk (?:had )?fallen|darkness (?:had )?fallen|it was (?:past )?midnight|after midnight|dead of night|the sun had set|stars were out|the moon (?:rose|was high|hung high))\b/i;

const NOON_CUE_RE =
  /\b(?:it was (?:nearly |almost |past )?noon|at (?:high )?noon|by (?:high )?noon|midday sun|high noon|the sun (?:was|stood|hung|beat|blazed) high)\b/i;

/** Any plain sign of a new day, passage of time, weekday shift, or look-back silences the night-to-noon check. */
const NEW_DAY_OR_LOOKBACK_RE =
  /\b(?:next (?:morning|day|afternoon)|following (?:morning|day)|(?:the )?morning (?:came|broke|arrived|dawned|after)|(?:the )?day (?:came|broke|after)|at dawn|by dawn|dawn (?:broke|came)|daybreak|daylight (?:came|broke)|sunrise|(?:the )?sun (?:rose|came up|was up|climbed)|woke|awoke|awakened|slept|overnight|by morning|that morning|in the morning|until (?:morning|dawn|daylight|daybreak|sunrise)|(?:hours|days|weeks|months|years) later|(?:a |the )?(?:day|week|fortnight|month|year|days|weeks|months|years|time) passed|later that (?:week|month)|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|remembered|recalled|memory|earlier|yesterday|the day before|that afternoon|previously|back when|years ago|flashback|dreamed|dreamt)\b/i;

const CLOCK_EXCL_RE = /\b(?:not|never|until|before|if|would|hadn't|couldn't)\b/i;

export function clockChecks(rs: Read[]): Flag[] {
  const flags: Flag[] = [];
  let prevDate: { read: Read; date: NonNullable<ReturnType<typeof parseDateBlock>> } | null = null;
  for (const read of rs) {
    const cur = parseDateBlock(read.sec.content);
    if (cur && prevDate && cur.key < prevDate.date.key) {
      flags.push({
        kind: 'clock',
        sec: read.sec.id,
        s: cur.s,
        e: cur.e,
        key: `date:${read.sec.id}`,
        quote: cur.text,
        facts: { how: 'date', date: cur.text, prev: prevDate.date.text, chapter: prevDate.read.sec.label },
        weight: 2,
        first: { sec: prevDate.read.sec.id, s: prevDate.date.s, e: prevDate.date.e },
        basis: { rule: 'clock/1' },
      });
    }
    prevDate = cur ? { read, date: cur } : null;
  }

  for (const read of rs) {
    if (!NIGHT_CUE_RE.test(read.text) || !NOON_CUE_RE.test(read.text)) continue;
    for (const sc of scenesOf(read)) {
      let night: Span | null = null;
      for (const p of sc.paragraphs) {
        const nar = narration(read, p);
        for (const sen of p.sentences) {
          if (sen.spoken) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);
          if (!night) {
            const nm = NIGHT_CUE_RE.exec(t);
            if (nm && !CLOCK_EXCL_RE.test(t.slice(0, nm.index))) {
              night = sen;
            }
            continue;
          }
          const dm = NOON_CUE_RE.exec(t);
          if (dm && !CLOCK_EXCL_RE.test(t.slice(0, dm.index))) {
            const between = read.text.slice(night.e, sen.s);
            if (!NEW_DAY_OR_LOOKBACK_RE.test(between) && !NEW_DAY_OR_LOOKBACK_RE.test(t)) {
              flags.push({
                kind: 'clock',
                sec: read.sec.id,
                s: sen.s,
                e: sen.e,
                key: `day:${read.sec.id}:${sen.s}`,
                quote: squash(read.text.slice(sen.s, sen.e)),
                facts: { how: 'day' },
                weight: 1.5,
                first: { sec: read.sec.id, s: night.s, e: night.e },
                basis: { rule: 'clock/1' },
              });
            }
            night = null;
          }
        }
      }
    }
  }
  return flags;
}

/* ---- 1.16 The same description again (precompiled per person for speed) ---- */

const EYE_COLOURS = 'blue|green|brown|grey|gray|hazel|dark|black|amber|pale|violet|golden|ice-blue|steel-grey|steel-gray';
const HAIR_ADJ = 'red|blonde|blond|brown|black|dark|white|grey|gray|silver|auburn|chestnut|golden|fair|copper|ginger|raven|curly|braided|cropped|tangled|wild';
const HEIGHT_WORD = 'tall|short|petite|lanky|towering|diminutive';
const ciHead = (alts: string): string => alts.split('|').map((w) => `[${w[0]!.toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
const EYE_CI = ciHead(EYE_COLOURS);
const HAIR_CI = ciHead(HAIR_ADJ);
const HEIGHT_CI = ciHead(HEIGHT_WORD);

const ONES: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = {
  twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const ONES_PAT = 'one|two|three|four|five|six|seven|eight|nine';
const TEENS_PAT = 'ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen';
const TENS_PAT = 'twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety';
const AGE_WORD_PAT = `(?:(?:${TENS_PAT})(?:[\\s-](?:${ONES_PAT}))?|${TEENS_PAT}|${ONES_PAT})`;
const AGE_EXPR_PAT = `(?:\\d{1,2}|${AGE_WORD_PAT})`;
const AGE_EXPR_CI_PAT = `(?:\\d{1,2}|${ciHead(TENS_PAT)}(?:[\\s-](?:${ONES_PAT}))?|${ciHead(TEENS_PAT)}|${ciHead(ONES_PAT)})`;

function parseAge(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (/^\d{1,2}$/.test(s)) {
    const n = Number(s);
    return n >= 1 && n <= 99 ? n : null;
  }
  if (s in ONES) return ONES[s]!;
  if (s in TENS) return TENS[s]!;
  const parts = s.split(/[\s-]+/);
  if (parts.length === 2 && parts[0]! in TENS && parts[1]! in ONES) return TENS[parts[0]!]! + ONES[parts[1]!]!;
  return null;
}

function normColour(c: string): string {
  const low = c.toLowerCase();
  if (low === 'gray') return 'grey';
  if (low === 'blond') return 'blonde';
  return low;
}

/** Fast pre-filter: a sentence without any trait cue cannot trigger describedAgain. */
const TRAIT_CUE_RE = new RegExp(
  `\\b(?:eyes?|eyed|hair|haired|scar|scarred|years?\\s+old|year-old|aged|${HEIGHT_WORD}|\\d{1,2}|${TENS_PAT}|${TEENS_PAT})\\b`,
  'i',
);

type TraitHit = { traitKey: string; label: string };
type CompiledDesc = {
  person: Person;
  nameRe: RegExp;
  extractors: ((t: string) => TraitHit | null)[];
  seen: Map<string, { label: string; chapters: Map<number, { sen: Span; quote: string }> }>;
};

export function describedAgain(
  rs: Read[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): Flag[] {
  if (!people.length) return [];
  const compiled: CompiledDesc[] = [];
  const allNames: string[] = [];

  for (const person of people) {
    const names = calledNames(person, person.name, person.id, who);
    if (!names.length) continue;
    allNames.push(...names);
    const N = `(?:${names.map(esc).join('|')})`;
    const nameRe = new RegExp(`(?<![\\p{L}'])${N}(?!\\p{L})`, 'u');

    // Compile every trait regex ONCE per person (never per sentence)
    const eyeAttrRe = new RegExp(`(?<![\\p{L}'])${N}(?:'s\\s+(?:\\p{Ll}+\\s+)?|,?\\s+(?:had|with)\\s+(?:\\p{Ll}+\\s+)?)(${EYE_COLOURS})\\s+eyes\\b`, 'u');
    const eyePredRe = new RegExp(`(?<![\\p{L}'])${N}'s\\s+eyes\\s+(?:were|are|looked|seemed|remained)\\s+(?:a\\s+)?(?:\\p{Ll}+\\s+)?(${EYE_COLOURS})\\b`, 'u');
    const eyePreRe = new RegExp(`\\b(${EYE_CI})-eyed\\s+${N}(?!\\p{L})`, 'u');

    const hairAttrRe = new RegExp(`(?<![\\p{L}'])${N}(?:'s\\s+(?:\\p{Ll}+\\s+)?|,?\\s+(?:had|with)\\s+(?:\\p{Ll}+\\s+)?)(${HAIR_ADJ})\\s+hair\\b`, 'u');
    const hairPredRe = new RegExp(`(?<![\\p{L}'])${N}'s\\s+hair\\s+(?:was|is|looked|seemed|remained)\\s+(?:a\\s+)?(?:\\p{Ll}+\\s+)?(${HAIR_ADJ})\\b`, 'u');
    const hairPreRe = new RegExp(`\\b(${HAIR_CI})-haired\\s+${N}(?!\\p{L})`, 'u');

    const heightPostRe = new RegExp(`(?<![\\p{L}'])${N}(?:\\s+(?:was|stood)|,\\s+(?:a\\s+)?)\\s*(${HEIGHT_WORD})(?:\\s+(?:man|woman|boy|girl|figure|and|enough|for)|[.,;]|$)`, 'u');
    const heightPreRe = new RegExp(`\\b(${HEIGHT_CI})\\s+${N}(?!\\p{L})`, 'u');

    const scarPostRe = new RegExp(`(?<![\\p{L}'])${N}(?:'s\\s+(?:\\p{Ll}+\\s+)?|\\s+had\\s+a\\s+(?:\\p{Ll}+\\s+)?|,?\\s+with\\s+a\\s+(?:\\p{Ll}+\\s+)?)scar\\b`, 'u');
    const scarPreRe = new RegExp(`\\b(?:[Ss]carred\\s+${N}|[Ss]car\\s+(?:on|across|over|down)\\s+${N}'s)\\b`, 'u');

    const ageWasRe = new RegExp(`(?<![\\p{L}'])${N}\\s+was\\s+(?:only\\s+|just\\s+|nearly\\s+|almost\\s+|now\\s+)?(${AGE_EXPR_PAT})(?:\\s+years\\s+old\\b|[.,;]|$)`, 'u');
    const ageCommaRe = new RegExp(`(?<![\\p{L}'])${N},\\s*(?:aged\\s+)?(${AGE_EXPR_PAT})(?:\\s+years\\s+old)?,`, 'u');
    const agePreRe = new RegExp(`\\b(${AGE_EXPR_CI_PAT})-year-old\\s+${N}(?!\\p{L})`, 'u');

    compiled.push({
      person,
      nameRe,
      seen: new Map(),
      extractors: [
        (t) => {
          const m = eyeAttrRe.exec(t) ?? eyePredRe.exec(t) ?? eyePreRe.exec(t);
          if (!m) return null;
          const c = normColour(m[1]!);
          return { traitKey: `eyes:${c}`, label: `${c} eyes` };
        },
        (t) => {
          const m = hairAttrRe.exec(t) ?? hairPredRe.exec(t) ?? hairPreRe.exec(t);
          if (!m) return null;
          const c = normColour(m[1]!);
          return { traitKey: `hair:${c}`, label: `${c} hair` };
        },
        (t) => {
          const m = heightPostRe.exec(t) ?? heightPreRe.exec(t);
          if (!m) return null;
          const h = m[1]!.toLowerCase();
          return { traitKey: `height:${h}`, label: h };
        },
        (t) => {
          const m = scarPostRe.exec(t) ?? scarPreRe.exec(t);
          return m ? { traitKey: 'scar', label: 'a scar' } : null;
        },
        (t) => {
          const m = ageWasRe.exec(t) ?? ageCommaRe.exec(t) ?? agePreRe.exec(t);
          if (!m) return null;
          const age = parseAge(m[1]!);
          return age !== null ? { traitKey: `age:${age}`, label: `age ${age}` } : null;
        },
      ],
    });
  }
  if (!compiled.length) return [];

  const anyNameRe = new RegExp(`(?<![\\p{L}'])(?:${[...new Set(allNames)].sort((a, b) => b.length - a.length).map(esc).join('|')})(?!\\p{L})`, 'u');

  // Single pass over the book: skip paragraphs/sentences without both a trait cue and a Covenant name
  for (const read of rs) {
    if (!TRAIT_CUE_RE.test(read.text) || !anyNameRe.test(read.text)) continue;
    for (const p of read.paragraphs) {
      const pText = read.text.slice(p.s, p.e);
      if (!TRAIT_CUE_RE.test(pText) || !anyNameRe.test(pText)) continue;
      const nar = p.quotes.length ? narration(read, p) : pText;
      if (!TRAIT_CUE_RE.test(nar) || !anyNameRe.test(nar)) continue;
      for (const sen of p.sentences) {
        if (sen.spoken) continue;
        const t = nar.slice(sen.s - p.s, sen.e - p.s);
        if (!TRAIT_CUE_RE.test(t) || !anyNameRe.test(t)) continue;
        for (const c of compiled) {
          if (!c.nameRe.test(t)) continue;
          for (const ex of c.extractors) {
            const hit = ex(t);
            if (!hit) continue;
            let entry = c.seen.get(hit.traitKey);
            if (!entry) {
              entry = { label: hit.label, chapters: new Map() };
              c.seen.set(hit.traitKey, entry);
            }
            if (!entry.chapters.has(read.index)) {
              entry.chapters.set(read.index, { sen, quote: squash(read.text.slice(sen.s, sen.e)) });
            }
          }
        }
      }
    }
  }

  const flags: Flag[] = [];
  for (const c of compiled) {
    const ref = personRef(c.person);
    for (const [traitKey, entry] of c.seen) {
      if (entry.chapters.size < 3) continue;
      const ordered = [...entry.chapters.entries()].sort((a, b) => a[0] - b[0]);
      const first = ordered[0]!;
      const latest = ordered[ordered.length - 1]!;
      flags.push({
        kind: 'described',
        sec: rs[latest[0]]!.sec.id,
        s: latest[1].sen.s,
        e: latest[1].sen.e,
        key: `${c.person.id}:${traitKey}`,
        quote: latest[1].quote,
        facts: { name: c.person.name, trait: entry.label, n: ordered.length },
        weight: ordered.length,
        first: { sec: rs[first[0]]!.sec.id, s: first[1].sen.s, e: first[1].sen.e },
        basis: { rule: 'described/1', covenant: [ref] },
      });
    }
  }
  return flags;
}

/* ---- 1.17 Who is where ---- */

export type PresenceRow = { key: string; name: string; counts: number[]; total: number };

export function presenceTable(
  rs: Read[],
  people: Person[],
  who: (name: string) => { key: string; name: string },
): PresenceRow[] {
  if (!people.length) return [];
  // Single pass per section using one combined regex instead of N separate full-book scans
  const byId = new Map<string, PresenceRow>();
  const nameToId = new Map<string, string>();
  const allNames: string[] = [];
  for (const p of people) {
    byId.set(p.id, { key: p.id, name: p.name, counts: rs.map(() => 0), total: 0 });
    for (const n of calledNames(p, p.name, p.id, who)) {
      nameToId.set(n, p.id);
      allNames.push(n);
    }
  }
  if (allNames.length) {
    const unique = [...new Set(allNames)].sort((a, b) => b.length - a.length);
    const re = new RegExp(`(?<![\\p{L}'])(?:${unique.map(esc).join('|')})(?!\\p{L})`, 'gu');
    rs.forEach((read, idx) => {
      for (const m of read.text.matchAll(re)) {
        const id = nameToId.get(m[0]);
        if (!id) continue;
        const row = byId.get(id)!;
        row.counts[idx]! += 1;
        row.total += 1;
      }
    });
  }
  return [...byId.values()].sort((a, b) => b.total - a.total);
}
