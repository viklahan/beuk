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

/* ---- Shared clause-subject & looking-back helpers ---- */

/** Punctuation clause breaks (`;`, `:`, `—`) that cleanly start a fresh independent clause. */
const HARD_CLAUSE_SPLIT_RE = /[;:\u2014]/g;

/** Subordinators after which a name is inside a subordinate/relative clause, not a main-clause subject. */
const SUBORDINATOR_RE =
  /\b(?:that|which|who|whom|whose|when|whenever|where|while|since|because|until|though|although|unless|whether|if)\b/i;

/** True if `s` has an unclosed subordinator (one appearing after the last comma/semicolon). */
function hasUnclosedSubordinator(s: string): boolean {
  const lastComma = Math.max(s.lastIndexOf(','), s.lastIndexOf(';'), s.lastIndexOf(':'), s.lastIndexOf('\u2014'));
  const tail = lastComma >= 0 ? s.slice(lastComma + 1) : s;
  return SUBORDINATOR_RE.test(tail);
}

/** Speech, perception, or cognition verbs whose complement clause can have a different subject. */
const COMPLEMENT_VERB_RE =
  /\b(?:said|told|asked|replied|answered|whispered|muttered|claimed|swore|watched|saw|heard|felt|noticed|knew|thought|believed|hoped|feared|realised|realized|remembered|recalled|imagined|guessed|supposed|let|made|helped)\b/i;

/** 2 & 8. Looking-back sentence openers (past, childhood, before the event, while/when alive or lived, inside a
 *  picture/recording, or giving a year) which set the sentence outside the story's present (`gone`, `injury`). */
const AGE_CHILD_PAT =
  '(?:\\d{1,2}(?:\\s+years?\\s+old)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)';

const LOOKING_BACK_OPENER_RE = new RegExp(
  '^(?:' +
    '(?:(?:\\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|several|many|some|few|a\\s+few|long)\\s+)?(?:years?|months?|weeks?|days?|decades?)\\s+(?:ago|earlier|before)\\b' +
    '|(?:long\\s+ago|back\\s+then|formerly|previously|earlier\\s+(?:that|in)|once\\s+upon|in\\s+those\\s+days|in\\s+the\\s+old\\s+days|in\\s+the\\s+past|the\\s+(?:year|summer|winter|spring|autumn|fall|month|week|night|day)\\s+before|last\\s+(?:year|summer|winter|spring|autumn|fall))\\b' +
    '|once\\s*,' +
    '|(?:long\\s+)?before\\s+(?:the\\s+\\p{Ll}+|that\\s+\\p{Ll}+|(?:his|her|their|my|our)\\s+\\p{Ll}+|all\\s+(?:of\\s+)?this|anything|he|she|they|it|\\p{Lu}[\\p{L}\'-]+)\\b' +
    '|as\\s+a\\s+(?:baby|toddler|child|boy|girl|kid|youth|teenager|young\\s+(?:man|woman)|student|lad|lass)\\b' +
    '|(?:in|during|from|since)\\s+(?:(?:his|her|their|my|our)\\s+)?(?:childhood|youth|boyhood|girlhood|infancy|teens|twenties|thirties|school\\s+days|early\\s+years|younger\\s+days)\\b' +
    `|(?:when|while)\\s+(?:he|she|they|I|\\p{Lu}[\\p{L}'-]+)\\s+(?:(?:was|were)\\s+(?:still\\s+)?(?:alive|living|here|with\\s+us|young|little|small|a\\s+(?:baby|toddler|child|boy|girl|kid|lad|lass)|${AGE_CHILD_PAT})|(?:still\\s+)?lived)\\b` +
    '|on\\s+(?:tape|film|video|camera|record)\\b' +
    '|(?:in|on|from)\\s+(?:the|a|an|one|every|each|another|some|that|this|his|her|their|my|our)\\s+(?:(?:old|faded|framed|torn|yellowed|black-and-white|grainy|blurred|crackling|scratchy|short|brief)\\s+)*(?:photo|photograph|picture|painting|portrait|snapshot|drawing|sketch|film|movie|video|clip|footage|recording|tape|reel|cassette|record|album|letter|diary|journal|memory|dream|vision|flashback)\\b' +
    '|(?:in|during|back\\s+in|by|around|circa|from|since)\\s+(?:(?:the\\s+)?(?:early|late|mid-?|spring|summer|autumn|fall|winter|January|February|March|April|May|June|July|August|September|October|November|December)\\s+(?:of\\s+)?)?(?:1\\d{3}|20\\d{2}|the\\s+(?:1\\d{2}0s|20\\d0s|[a-z]+ties))\\b' +
    '|(?:1\\d{3}|20\\d{2})\\s*[,:\\u2014-]' +
  ')',
  'iu',
);

/** 3. Plain short time/place opener with no comma before the subject ("At dusk Tomas...", "In the hall Agnes...",
 *  "Downstairs Tomas...", "That evening Agnes...", "An hour later Tomas..."). Excludes `since` and subordinators. */
const PLAIN_OPENER_RE = new RegExp(
  '^(?:' +
    '(?:in|on|at|by|near|beside|outside|inside|behind|beneath|under|over|above|below|across|along|around|through|throughout|into|onto|toward|towards|from|after|during|within|beyond|up|down|upon)\\s+' +
      '(?:(?:the|a|an|this|that|his|her|their|my|our|your|its|one|next|every)\\s+)?(?:[a-z\'-]+\\s+){0,2}[a-z\'-]+' +
    '|(?:that|this|the|every|next|one)\\s+(?:morning|afternoon|evening|night|midnight|noon|dawn|dusk|day|week|month|hour|moment|minute|second|instant|spring|summer|autumn|fall|winter|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)' +
    '|(?:an?|half\\s+an?|one|two|three|four|five|six|seven|eight|nine|ten|several|a\\s+few|\\d+)\\s+(?:hours?|minutes?|moments?|seconds?)\\s+later' +
    '|(?:then|now|today|tonight|tomorrow|later|soon|already|still|again|once|here|there|outside|inside|upstairs|downstairs|outdoors|indoors|nearby|ahead|behind|above|below|suddenly|slowly|quietly|softly|finally|meanwhile|instead|however|nevertheless|briefly|quickly|calmly|gently|abruptly|silently|next|first|afterward|afterwards|soon\\s+after|just\\s+then|right\\s+then|right\\s+now|at\\s+last|at\\s+once|by\\s+then|by\\s+now)' +
  ')$',
  'i',
);

/** True when `beforeName` (trimmed text before the candidate subject inside its local clause) permits the name to be
 *  a main-clause subject: empty, ending in `,`/`;`/`:`/`—`, a plain time/place opener without comma, or a second clause
 *  joined by `and`/`but`/`yet`/`so`/`or` (with or without comma). Stays false after nouns ("the coat Tomas gave her"),
 *  "Everything Tomas said", prepositions alone ("of Tomas"), or unclosed subordinators (`that`, `which`, `when`, `since`, ...). */
function isBeforeSubjectOk(beforeName: string): boolean {
  const b = beforeName.trim();
  if (!b) return true;
  if (/[,;:\u2014]$/.test(b)) return true;
  if (PLAIN_OPENER_RE.test(b)) return true;
  // Bare or comma-preceded coordinating conjunction ("and", "but", "yet", "so", "or")
  const cm = /^(.*?)\b(?:and|but|yet|so|or)$/i.exec(b);
  if (cm) {
    const pre = cm[1]!.trim();
    if (!pre || /[,;:\u2014]$/.test(pre)) return true;
    if (hasUnclosedSubordinator(pre)) return false;
    // Compound subject at start ("Mara and Tomas...")
    if (/^(?:(?:then|now|suddenly)\s+)?\p{Lu}[\p{L}'-]+$/u.test(pre)) return true;
    // Reject reduced-relative head like "Everything Mara and" or "the coat Mara and"
    if (/^(?:everything|something|nothing|anything|all|everyone|someone)\b/i.test(pre)) return false;
    if (/\b(?:the|a|an|this|that|his|her|their|my|our|your)\s+[a-z'-]+\s+\p{Lu}[\p{L}'-]+$/u.test(pre)) return false;
    // Second coordinated clause joined by "and" ("The door swung wide and Tomas grinned")
    return true;
  }
  return false;
}

/** Optional adverbs allowed directly between a subject and its verb. */
const ADVERBS_ONLY_RE =
  /^(?:\s*(?:slowly|quickly|quietly|softly|suddenly|then|still|just|also|only|again|calmly|briefly|firmly|gently|carefully|sharply|abruptly|silently|barely|almost|even|already|soon|easily|hardly))*\s*$/i;

/** Strip balanced short parentheticals between commas, e.g. `, laughing,` or `, still breathless,`. */
const stripParens = (s: string): string => s.replace(/,\s*[^,]{1,45},\s*/g, ' ');

/** Take the innermost independent clause immediately preceding `verbPos` in `senText`.
 *  Preserves subordinators (`that`, `which`, `when`, `since`, ...) so `isBeforeSubjectOk` stays silent inside them. */
function localClauseBefore(senText: string, verbPos: number): string {
  let sub = senText.slice(0, verbPos);
  let cut = 0;
  for (const m of sub.matchAll(HARD_CLAUSE_SPLIT_RE)) {
    cut = m.index! + m[0].length;
  }
  sub = sub.slice(cut);
  // Split at `(?:, )?(?:and|but|so|yet)` when followed by a subject, UNLESS the clause before it holds an unclosed subordinator
  const coordSubj = /(?:,\s*|\s+)(?:and|but|so|yet)\s+(?=(?:(?:then|now|still|suddenly)\s+)?(?:\p{Lu}[\p{L}'-]+|I|he|she|they|we|it|the|a|an|this|that|his|her|their|my|our|your)\b)/giu;
  let cCut = 0;
  for (const m of sub.matchAll(coordSubj)) {
    const beforeCoord = sub.slice(0, m.index!).trim();
    if (/^(?:(?:then|now|suddenly)\s+)?\p{Lu}[\p{L}'-]+$/u.test(beforeCoord)) continue;
    if (hasUnclosedSubordinator(beforeCoord)) continue;
    cCut = m.index! + m[0].length;
  }
  return sub.slice(cCut);
}

/** True when a person matching `nameRe` is the grammatical subject of the verb at `verbPos` in `senText`. */
function isSubjectOfVerb(senText: string, verbPos: number, nameRe: RegExp): boolean {
  const local = stripParens(localClauseBefore(senText, verbPos));
  const gRe = new RegExp(nameRe.source, nameRe.flags.includes('g') ? nameRe.flags : nameRe.flags + 'g');
  let last: RegExpExecArray | null = null;
  for (const m of local.matchAll(gRe)) last = m;
  if (!last) return false;

  const beforeName = local.slice(0, last.index!).trim();
  if (!isBeforeSubjectOk(beforeName)) return false;

  const gap = local.slice(last.index! + last[0].length);
  if (ADVERBS_ONLY_RE.test(gap)) return true;

  if (COMPLEMENT_VERB_RE.test(gap)) return false;
  const coord = /\s+(?:and|,?\s*then)\s+/i.exec(gap);
  if (!coord) return false;
  const afterCoord = gap.slice(coord.index + coord[0].length);
  if (!ADVERBS_ONLY_RE.test(afterCoord)) return false;
  const firstPred = gap.slice(0, coord.index);
  if (/\b\p{Lu}[\p{L}'-]+\b/u.test(firstPred)) return false;
  return true;
}

/** Perception/stative/passive verbs that do NOT represent the subject actively using both hands/arms. */
const NON_USE_HAND_VERB_RE =
  /^\s*(?:(?:slowly|quickly|quietly|softly|suddenly|then|still|just|also|only|again)\s+)?(?:watched|saw|heard|felt|noticed|found|spotted|stared|looked|gazed|glanced|admired|stood|sat|lay|waited|spoke|talked|thought|wondered|remembered|recalled|owned|had|was|were|remained|stayed|kept|left|let|made|helped|beheld|described|mentioned|pointed|rested|hung|dangled|dropped)\b/i;

/** True when a person matching `nameRe` is actively using both hands/arms at `phrasePos` in `senText`. */
function isSubjectOfUpperPhrase(senText: string, phrasePos: number, nameRe: RegExp): boolean {
  const local = stripParens(localClauseBefore(senText, phrasePos));
  const m = nameRe.exec(local);
  if (!m) return false;
  const beforeName = local.slice(0, m.index).trim();
  if (!isBeforeSubjectOk(beforeName)) return false;
  const between = local.slice(m.index + m[0].length);
  // Reject non-action / perception / stative main verbs ("Agnes stared at the clock, both hands...", "Agnes stood with both hands bound",
  // "Agnes looked at the two-handed sword", "Agnes watched Tomas lift...")
  if (NON_USE_HAND_VERB_RE.test(between)) return false;
  if (/\b(?:watched|saw|heard|felt|noticed|found|spotted|let|made|helped|had|beheld)\s+(?:a|an|the|some|one|\p{Lu}[\p{L}'-]+|him|her|them|someone)\b/u.test(between)) {
    return false;
  }
  // Reject an absolute phrase after a comma (", both hands pointing/tied/bound/limp/folded/behind...")
  if (/,\s*$/.test(between)) return false;
  // Require at least one action word between the subject and the phrase (not "Agnes's bandage covered..." or bare noun)
  if (!/\p{Ll}{2,}/u.test(between)) return false;
  return true;
}

/* ---- 1.7 Injuries & Objects ---- */

const UPPER_PARTS = new Set<BodyPart>(['hand', 'wrist', 'arm', 'shoulder']);
const UPPER_RE = /\b(?:both hands|two-handed|both arms)\b/gi;
const LOWER_RE = /\b(ran|sprinted|jumped|leapt|climbed|kicked)\b/gi;
const OBJ_VERB_RE = /\b(held|carried|drew|raised|gripped|wore|pocketed)\b/gi;
const NEG_OR_COND_BEFORE_RE = /\b(?:not|never|couldn't|could not|wouldn't|would|if|had|hadn't|didn't|did not|cannot|can't)\b/i;

/** 5 & 11. Two-meaning lower-limb verbs: `ran`, `jumped`, `climbed`, `kicked` count only for real use of the legs. */
const RAN_NOT_FEET_RE =
  /^\s+(?:out\s+of\b|into\s+(?:(?:him|her|them|me|us|you|someone|somebody|anyone|everyone|everybody|nobody|trouble|problems?|difficult(?:y|ies)|debt|danger|opposition|resistance|luck|delays?|weather|fog|rain|storm|snow|ice)\b|\p{Lu}[\p{L}'-]+|(?:a|an|the|his|her|their|my|our|your|this|that|some|one)\s+(?:(?:old|young|tall|short|familiar|strange|other|local|kind|poor|dear|good|new|former|bad|heavy|serious|real)\s+)?(?:man|woman|boy|girl|child|person|friend|stranger|neighbour|neighbor|cousin|brother|sister|mother|father|aunt|uncle|husband|wife|clerk|guard|officer|doctor|captain|baker|smith|merchant|sailor|soldier|priest|teacher|lawyer|judge|servant|maid|lad|lass|fellow|gentleman|lady|couple|crowd|pair|group|trouble|problem|snag|difficulty|delay|issue|wall\s+of\s+resistance|storm|squall)\b)|(?:low|short|dry|late|cold|hot|high|deep|wild|free|thick|thin|blank|silent|quiet|smooth|smoothly|well|poorly|badly|aground|amok|riot|rampant|afoul|roughshod|contrary|counter|parallel|errands?|tests?|checks?|numbers?|risks?|interference|water|bathwater|hot\s+water|cold\s+water|fingers?|hands?|eyes?|fever)\b|(?:the|a|an|his|her|their|my|our|your|its|this|that|both|some)\s+(?!miles?\b|yards?\b|metres?\b|meters?\b|kilometres?\b|kilometers?\b|paces?\b|steps?\b|blocks?\b|laps?\b|lengths?\b|circuits?\b|races?\b|marathons?\b|sprints?\b))/u;

const JUMPED_STARTLE_RE =
  /^\s+(?:at\s+the\s+(?:sound|noise|knock|bang|crack|crash|slam|voice|shout|cry|bell|chance|offer|thought|sight|touch)\b|in\s+(?:surprise|alarm|fright|shock|terror|fear|startle)\b|with\s+(?:surprise|fright|shock|alarm|startle)\b|from\s+(?:surprise|shock|fright|alarm)\b|out\s+of\s+(?:his|her|their|my)\s+skin\b|to\s+(?:conclusions|the\s+conclusion)\b|when\s+[^.!?;]*(?:slammed|banged|cracked|crashed|rang|shouted|barked|boomed|snapped|clicked|creaked|exploded|fell|spoke|touched|grabbed|called))/i;

const JUMPED_STARTLE_CTX_RE = /\b(?:startled|surprise|surprised|fright|frightened|shock|shocked|alarm|alarmed|jumpy)\b/i;

const INTO_BED_RE = /^\s+(?:back\s+)?(?:in(?:to)?|under|between)\s+(?:his|her|their|my|the\s+)?(?:bed|covers|sheets|blankets|quilt|duvet)\b/i;

const KICKED_IDIOM_RE =
  /^\s+(?:himself|herself|themselves|myself|ourselves|yourself|yourselves)\b|^\s+(?:the\s+(?:habit|bucket)|up\s+a\s+(?:fuss|storm|stink|row)|off\s+the\s+(?:meeting|season|evening|talk|debate))\b/i;

const JUMPED_FEET_AFTER_RE =
  /^\s+(?:(?:straight|right|cleanly|lightly|quickly|swiftly|easily|gracefully|high|far|wide|suddenly|hard|blindly|wildly|just)\s+)?(?:over|onto|into|off|out\s+of|across|down|through|aside|back|forward|clear|up\s+(?:onto|to|over|at|and)|to\s+(?:his|her|their|my)\s+feet\b|the\s+(?:ditch|fence|wall|stream|creek|gap|rail|hedge|puddle|brook|trench|gate|bar|steps|stairs|curb|kerb|gutter)|from\s+(?:the\s+)?(?:wall|pier|dock|ledge|cart|boat|fence|roof|stairs|steps|horse|bridge|bank|rock|branch|tree|window|porch|wagon|deck|balcony|railing|bench|chair|table|bed|crag|cliff))\b/i;

function isOnFeet(senText: string, verb: string, afterIdx: number): boolean {
  const low = verb.toLowerCase();
  const after = senText.slice(afterIdx);
  if (low === 'ran') {
    if (RAN_NOT_FEET_RE.test(after)) return false;
    return true;
  }
  if (low === 'jumped' || low === 'leapt') {
    if (INTO_BED_RE.test(after)) return false;
    if (low === 'jumped') {
      if (JUMPED_STARTLE_RE.test(after) || JUMPED_STARTLE_CTX_RE.test(senText)) return false;
      return JUMPED_FEET_AFTER_RE.test(after);
    }
    return true;
  }
  if (low === 'climbed') {
    if (INTO_BED_RE.test(after)) return false;
    return true;
  }
  if (low === 'kicked') {
    if (KICKED_IDIOM_RE.test(after)) return false;
    return true;
  }
  return true;
}

/** 4. Boundary ending the direct-object noun phrase of a transitive verb (keeps `of` for "hilt of the knife").
 *  Stops at `as`, `so`, `past`, `near`, clause punctuation, prepositions, and `and` followed by a verb or new subject. */
const DIRECT_OBJ_END_RE =
  /[.;!?\u2014:,]|\b(?:while|when|whenever|where|because|since|until|before|after|if|though|although|that|which|who|whom|as|so|past|near|from|into|onto|toward|towards|across|through|beside|against|above|below|under|over|between|without|about|at|in|on|to|with|by|for)\b|\b(?:but|or|yet|nor)\b|\band\s+(?:(?:I|he|she|they|we|it|there|someone|somebody|nobody|everyone|nothing)\b|\p{Lu}[\p{L}'-]+|(?:(?:slowly|quickly|then|still|just|never|not|also)\s+)?(?:\p{Ll}{3,}ed\b|had\b|was\b|were\b|did\b|would\b|could\b|said\b|thought\b|felt\b|saw\b|heard\b|knew\b|ran\b|went\b|came\b|stood\b|sat\b|held\b|drew\b|raised\b|took\b|gave\b|left\b|put\b|set\b|spoke\b|laughed\b|smiled\b|looked\b|turned\b|walked\b|stepped\b|waited\b|watched\b|wondered\b|remembered\b))/iu;

/** `and <NP> <verb>` inside the direct-object span indicates `and` started a new clause with a new subject. */
const AND_NEW_CLAUSE_VERB_RE =
  /\band\s+(?:the|a|an|this|that|his|her|their|my|our|your|its|some|no|both|two|three)\s+(?:[a-z'-]+\s+){1,3}(?:\p{Ll}{3,}ed\b|was\b|were\b|is\b|are\b|had\b|has\b|have\b|did\b|does\b|would\b|could\b|should\b|might\b|must\b|will\b|can\b|fell\b|lay\b|laid\b|sat\b|stood\b|slid\b|shone\b|hung\b|came\b|went\b|ran\b|broke\b|rose\b|sank\b|caught\b|cut\b|hit\b|bit\b|stuck\b|struck\b|swung\b|clung\b|flung\b|bent\b|split\b|kept\b|held\b|left\b|took\b|gave\b|made\b|put\b|set\b|hid\b|shook\b|blew\b|flew\b|threw\b|grew\b|drew\b|wore\b|tore\b|spoke\b|woke\b|froze\b|stole\b|glowed\b|gleamed\b|glinted\b)/iu;

/** Representation nouns: "a picture of the knife" is not the knife itself. */
const DEPICTION_OF_RE =
  /\b(?:picture|photo|photograph|painting|portrait|drawing|sketch|image|illustration|model|replica|copy|shadow|reflection|memory|thought|dream|story|tale|mention|sign|trace|mark|outline|shape|likeness)\s+of\b/i;

/** Shared 1.7 / 2.4 limb-use matcher: returns the matched action phrase in narration sentence `t` when a subject
 *  matching `subjectRe` actively uses a hurt upper or lower limb (applying all 1.7 safeguards). */
export function limbActionInSentence(t: string, part: BodyPart, subjectRe: RegExp): string | null {
  if (LOOKING_BACK_OPENER_RE.test(t.trimStart())) return null;
  if (!subjectRe.test(t)) return null;
  const upper = UPPER_PARTS.has(part);
  const verbRe = upper ? UPPER_RE : LOWER_RE;
  for (const vm of t.matchAll(verbRe)) {
    const vIdx = vm.index!;
    if (NEG_OR_COND_BEFORE_RE.test(t.slice(0, vIdx))) continue;
    if (!upper && !isOnFeet(t, vm[0], vIdx + vm[0].length)) continue;
    const ok = upper ? isSubjectOfUpperPhrase(t, vIdx, subjectRe) : isSubjectOfVerb(t, vIdx, subjectRe);
    if (ok) return vm[0].toLowerCase();
  }
  return null;
}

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
          if (LOOKING_BACK_OPENER_RE.test(t.trimStart())) continue;
          if (!nameRe.test(t)) continue;
          for (const vm of t.matchAll(verbRe)) {
            const vIdx = vm.index!;
            if (NEG_OR_COND_BEFORE_RE.test(t.slice(0, vIdx))) continue;
            if (!upper && !isOnFeet(t, vm[0], vIdx + vm[0].length)) continue;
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
            // The object must be the direct object of THAT verb
            const cl = clauseOf(t, vIdx);
            const afterVerb = cl.text.slice(vIdx - cl.start + vm[0].length);
            const endM = DIRECT_OBJ_END_RE.exec(afterVerb);
            let directObj = endM ? afterVerb.slice(0, endM.index) : afterVerb;
            const andClause = AND_NEW_CLAUSE_VERB_RE.exec(directObj);
            if (andClause) directObj = directObj.slice(0, andClause.index);
            const im = itemRe.exec(directObj);
            if (!im) continue;
            // A picture/depiction of the thing is not the thing
            const beforeItem = directObj.slice(0, im.index);
            if (DEPICTION_OF_RE.test(beforeItem)) continue;
            // Somebody else's thing ("Agnes's knife", "the guard's knife", "someone else's knife") is not the thing
            const possM = /([\p{L}'-]+)['’]s\s+(?:[\p{L}-]+\s+){0,2}$/u.exec(beforeItem);
            if (possM && who(possM[1]!).key !== key) continue;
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
 *  evaluative "of <person>" ("It was bright of her"), epistemic "that <clause>" ("It was clear that Tomas lied"),
 *  and bare times of day ("It was morning", "It was midnight"). */
const WEATHER_ADJS =
  'rain(?:ing|y)|snow(?:ing|y)|drizzling|hailing|sleeting|pouring|storming|windy|foggy|misty|frosty|stormy|cloudy|overcast|cold|chilly|hot|humid|damp|dark|bright|grey|gray|clear|sunny|muggy|freezing|sultry|bleak';

const WEATHER_IT_WAS_ADJ_RE = new RegExp(
  `^it (?:was|is|had been|grew|turned|became) (?:(?:very|bitterly|terribly|damply|piercingly|still|already|quite|rather|so|too|getting|growing) )?(?:${WEATHER_ADJS})(?=(?:\\s+(?:and|out|outside|again|still|now|already|in|on|over|across|along|above|by|at|when|before|after|that (?:night|morning|evening|afternoon|day))\\b|[.,;!\\u2014]|$))`,
  'i',
);

/** Weather/sky/light noun after "it was", OR a weather/light adjective modifying a time of day ("It was a grey morning").
 *  A bare time of day ("It was morning", "It was a quiet evening", "It was midnight") does NOT match. */
const WEATHER_IT_WAS_NOUN_RE = new RegExp(
  `^it (?:was|is|had been) (?:(?:a|an|the) )?(?:(?:[a-z-]+ ){0,2}(?:rain|snow|wind|fog|mist|frost|storm|gale|drizzle|hail|sleet|tempest|squall|dawn|dusk|twilight|sunset|sunrise|daybreak|sunlight|moonlight|darkness|sky|weather)|(?:${WEATHER_ADJS}) (?:morning|evening|night|afternoon|day))\\b`,
  'i',
);

const WEATHER_NOUN =
  '(?:rain|snow|wind|fog|mist|frost|storm|thunder|lightning|clouds?|gale|drizzle|hail|sleet|breeze|sky|heavens|dawn|dusk|twilight|sunset|sunrise|sun|sunlight|sunshine|moon|moonlight|starlight|stars|light|daylight|darkness|shadows?|gloom)';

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

/** Common geographic / city / dateline prefixes and names (never a character name in a cast-sheet line). */
const PLACE_WORDS = new Set([
  'Port', 'Fort', 'Mount', 'Mt', 'Cape', 'Bay', 'Point', 'Harbour', 'Harbor', 'Island', 'Isle', 'Lake', 'River',
  'Saint', 'San', 'Santa', 'New', 'Old', 'North', 'South', 'East', 'West', 'Upper', 'Lower', 'Little', 'Great',
  'London', 'Rome', 'Venice', 'Florence', 'Vienna', 'Berlin', 'Madrid', 'Lisbon', 'Dublin', 'Edinburgh', 'Boston',
  'Chicago', 'York', 'Athens', 'Cairo', 'Tokyo', 'Kyoto', 'Beijing', 'Moscow', 'Prague', 'Amsterdam', 'Brussels',
  'Geneva', 'Zurich', 'Milan', 'Naples', 'Lyon', 'Marseille', 'Bordeaux', 'Oxford', 'Cambridge', 'Bristol', 'Bath',
  'Dover', 'Calais', 'Antwerp', 'Bruges', 'Ghent', 'Genoa', 'Palermo', 'Seville', 'Toledo', 'Oslo', 'Stockholm',
  'Copenhagen', 'Warsaw', 'Krakow', 'Budapest', 'Istanbul', 'Alexandria', 'Jerusalem', 'Damascus', 'Baghdad',
  'Delhi', 'Mumbai', 'Bombay', 'Calcutta', 'Kolkata', 'Sydney', 'Melbourne', 'Toronto', 'Montreal', 'Quebec',
  'Seattle', 'Portland', 'Denver', 'Austin', 'Dallas', 'Miami', 'Atlanta', 'Detroit', 'Philadelphia', 'Washington',
  'Baltimore', 'Savannah', 'Charleston', 'Richmond', 'Norfolk', 'Plymouth', 'Portsmouth', 'Liverpool', 'Manchester',
  'Glasgow', 'Belfast', 'Cardiff', 'Brighton', 'Canterbury', 'Greenwich', 'Westminster', 'Manhattan', 'Brooklyn',
  'Verona', 'Bologna', 'Pisa', 'Siena', 'Turin', 'Trieste', 'Salzburg', 'Munich', 'Hamburg', 'Cologne', 'Frankfurt',
  'Dresden', 'Leipzig', 'Rotterdam', 'Utrecht', 'Leiden', 'Delft', 'Kyiv', 'Odessa', 'Porto', 'Granada', 'Valencia',
  'Barcelona', 'Bilbao', 'Malaga', 'Cadiz', 'Gibraltar', 'Tangier', 'Algiers', 'Tunis', 'Beirut', 'Tehran', 'Kabul',
  'Lahore', 'Karachi', 'Colombo', 'Bangkok', 'Hanoi', 'Manila', 'Jakarta', 'Singapore', 'Shanghai', 'Seoul', 'Osaka',
  'Havana', 'Kingston', 'Lima', 'Quito', 'Caracas', 'Santiago', 'Montevideo', 'Mexico', 'Chapter', 'Part', 'Section',
  'Act', 'Scene', 'Entry', 'Log', 'Day', 'Week', 'Month', 'Year', 'Page', 'Note', 'Exhibit', 'Book', 'Volume',
]);

/** Single-word fictional/real place suffixes ("Oakhaven, 14 — ...", "Brineport, 4 — ..."). */
const SINGLE_PLACE_SUFFIX_RE =
  /(?:port|haven|burgh|burg|berg|ville|shire|stead|mouth|bay|cove|harbour|harbor|fjord|ford|bridge|wick|dale|vale|cliff|marsh|moor|fen|creek|brook|falls|springs|crossing|hollow|reach|keep|watch|abbey|castle|manor|station|outpost|dock|docks|pier|wharf|quay|city|town)$/i;

/** Place-type second words in a two-word location ("Kestrel Bay, 9 — ...", "North Pier, 3 — ..."). */
const PLACE_TAIL_WORDS = new Set([
  'Bay', 'Cove', 'Port', 'Harbour', 'Harbor', 'Island', 'Isle', 'Lake', 'River', 'Creek', 'Brook', 'Falls', 'Springs',
  'City', 'Town', 'Village', 'Square', 'Station', 'Point', 'Cape', 'Hill', 'Valley', 'Ridge', 'Peak', 'Pass', 'Bridge',
  'Castle', 'Abbey', 'Manor', 'Hall', 'House', 'Tower', 'Keep', 'Gate', 'Wall', 'Pier', 'Wharf', 'Quay', 'Dock', 'Docks',
  'Camp', 'Post', 'Outpost', 'Base', 'Quarter', 'District', 'Ward', 'Sector', 'Zone', 'Market', 'Crossing', 'Road', 'Street', 'Lane',
]);

/** A full prose clause or dateline/log-entry tail after a dash signals a dateline, not a cast role. */
const DATELINE_TAIL_RE =
  /\b(?:was|were|had|did|fell|rose|came|went|ran|stood|sat|lay|left|began|ended|arrived|departed|closed|opened|burned|rained|snowed|blew|struck|reached|marched|sailed|docked|landed|froze|thawed|cleared|lifted|broke|shut|locked)\b|^(?:no\s+(?:word|news|ships?|boats?|vessels?|mail|sign|rain|wind)|rain\b|snow\b|fog\b|frost\b|gale\b|storm\b|wind\b|mist\b|quiet\b|nothing\b|all\s+clear\b|at\s+anchor\b|under\s+sail\b|low\s+tide\b|high\s+tide\b|the\s+(?:docks?|harbour|harbor|fleet|road|bridge|river|border|gates?|market|rain|snow|wind|fog|frost|storm|fire|bells?|mail|courier|convoy|tide|ice|water)\b)/i;

const CAST_SHEET_RE = /^\s*(\p{Lu}[\p{L}'’.-]+(?:\s+\p{Lu}[\p{L}'’.-]+){0,2}),\s*(1[01]\d|[1-9]\d?)\s*(?:\u2014|--|\u2013)\s*(.+)$/u;

export function leftovers(
  rs: Read[],
  places: string[] = [],
  people: readonly Person[] = [],
  who?: (name: string) => { key: string; name: string },
): Flag[] {
  const placeSet = new Set(places.map((x) => straight(x).toLowerCase()));
  const charNames = new Set<string>();
  if (people.length && who) {
    for (const p of people) {
      for (const n of calledNames(p, p.name, p.id, who)) charNames.add(n);
    }
  }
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
      if (cm) {
        const whoPart = cm[1]!;
        const tailPart = cm[3]!.trim();
        const isCovenantChar = charNames.has(straight(whoPart));
        const words = whoPart.split(/\s+/);
        const firstWord = words[0]!;
        const isPlace =
          !isCovenantChar &&
          (CALENDAR_WORDS.has(firstWord) ||
            words.some((w) => PLACE_WORDS.has(w)) ||
            (words.length === 1 && SINGLE_PLACE_SUFFIX_RE.test(firstWord)) ||
            (words.length >= 2 && PLACE_TAIL_WORDS.has(words[words.length - 1]!)) ||
            placeSet.has(straight(whoPart).toLowerCase()) ||
            DATELINE_TAIL_RE.test(tailPart));
        if (!isPlace) {
          flags.push({
            kind: 'leftover',
            sec: read.sec.id,
            s: p.s,
            e: p.e,
            key: 'cast:' + whoPart.toLowerCase(),
            quote: squash(rawP),
            facts: { text: squash(rawP).slice(0, 80), how: 'cast' },
            weight: 1.5,
            basis: { rule: 'leftover/1' },
          });
        }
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
 *  Allows short time/place openers without comma and second clauses joined by `and`. Excludes relative/subordinate clauses
 *  describing a thing or past time, pluperfect ("Tomas had said"), and modals. */
export function actsInSentenceRe(t: string, nameRe: RegExp): boolean {
  for (const m of t.matchAll(nameRe)) {
    const idx = m.index!;
    const before = t.slice(0, idx).trim();
    if (!isBeforeSubjectOk(before)) continue;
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
            if (MEMORY_CUE_RE.test(t) || LOOKING_BACK_OPENER_RE.test(t.trimStart())) continue;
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

/** 6. Mood/state modifier right after "had never met <Name>" ("in such a mood", "so angry", "looking pale", "like this"). */
const MET_STATE_AFTER_RE =
  /^\s+(?:in\s+(?:such|a|this|that|so|his|her|their|good|bad|high|low|dark|bright|foul|fine|black|grim)\b|with\s+(?:such|a|that|this)\b|without\s+|so\s+\p{Ll}+|quite\s+so\b|as\s+\p{Ll}+\s+as\b|like\s+(?:this|that)\b|(?:this\s+)?(?:angry|quiet|cold|pale|drunk|sober|sad|happy|calm|fierce|grave|stern|grim|tired|ill|sick|wild|gentle|kind|cruel|cheerful|gloomy|bitter|furious|nervous|afraid|scared|worried|upset|silent|alone|unarmed|unguarded)\b|looking\s+|wearing\s+|acting\s+|speaking\s+|seeming\s+|smiling\b|frowning\b|weeping\b|crying\b|laughing\b|shouting\b|when\s+(?:he|she|they)\b|while\s+(?:he|she|they)\b)/iu;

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
    const afterStart = nm.index + nm[0].length;
    const objs = metObjectsAfter(t, afterStart, compiled).filter((p) => {
      const c = compiled.find((x) => x.person.id === p.id);
      if (!c) return false;
      const tail = t.slice(afterStart);
      const om = c.testRe.exec(tail);
      if (!om) return false;
      return !MET_STATE_AFTER_RE.test(tail.slice(om.index + om[0].length));
    });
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
      testRe: new RegExp(pat, 'u'),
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

/** Any plain sign of a new day (morning, dawn, getting up, getting dressed, rising to wash/dress, breakfast,
 *  first light, birdsong, cock-crow(s), passage of time, weekday shift) or look-back silences the night-to-noon check. */
const NEW_DAY_OR_LOOKBACK_RE =
  /\b(?:next (?:morning|day|afternoon)|following (?:morning|day)|(?:the )?morning (?:came|broke|arrived|dawned|after|tea|coffee|meal|porridge|bread|birds)|(?:the )?day (?:came|broke|after)|at dawn|by dawn|dawn (?:broke|came|chorus)|daybreak|daylight (?:came|broke)|sunrise|(?:the )?sun (?:rose|came up|was up|climbed)|first (?:light|tea|coffee)|early light|grey light|gray light|pale light|sky (?:paled|lightened|brightened)|east (?:paled|brightened)|birdsong|birds (?:sang|chirped|called|chattered|woke)|a bird sang|sparrows|larks|roosters?(?:\s+crow(?:ed|ing|s)?)?|cock-?crows?|cocks?\s+crow(?:ed|ing|s)?|cockerels?|breakfast|breakfasted|broke (?:his|her|their|my) fast|got up|getting up|got dressed|getting dressed|(?:rose|stood up|woke|climbed out)(?:,\s*|\s+(?:and|to)\s+)(?:wash(?:ed)?|dress(?:ed)?|shav(?:e|ed)|comb(?:ed)?|splash(?:ed)?|bathed?|brushed?)|washed (?:his|her|their|my) face|rose from bed|from bed|out of bed|left (?:his|her|their|my) bed|sat up in bed|dressed (?:for the day|himself|herself|themselves|quickly|quietly|in the dark|by candlelight|and\b)|pulled on (?:his|her|their|my) (?:boots|clothes|coat|shirt|trousers|dress)|woke|awoke|awakened|awake|waking|slept|overnight|by morning|that morning|in the morning|until (?:morning|dawn|daylight|daybreak|sunrise)|(?:hours|days|weeks|months|years) later|(?:a |the )?(?:day|week|fortnight|month|year|days|weeks|months|years|time) passed|later that (?:week|month)|(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday)|remembered|recalled|memory|earlier|yesterday|the day before|that afternoon|previously|back when|years ago|flashback|dreamed|dreamt)\b/i;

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
