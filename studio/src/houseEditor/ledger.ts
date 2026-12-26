import { calledNames, limbActionInSentence, personRef } from './continuity';
import type { CheckSwitches, Mention, Passage, SceneEvent, SceneReading } from './events';
import {
  BODY_PARTS,
  dialogueLines,
  secretsForLines,
  voicesForLines,
  whoIs,
  type Basis,
  type BodyPart,
  type DialogueLine,
  type Flag,
  type Input,
  type Person,
  type Report,
} from './rules';
import { narration, tokens, type Paragraph, type Read, type Span } from './text';

/* Part 2.3 & 2.4 — Full-book ledger replay and the 7 model-backed checks (object, injury, position, secret, voice,
   pacing, opening, filter), plus second-opinion merging.

   After any change, replay ALL scenes' events in book order from the start. No partial invalidation.
   - Only `now` changes state; `earlier` also does for `hurt` and `has` alone, and clears a thing that came back;
     `only said` never does.
   - Events whose `who` is null or `who.person` is null are skipped.
   - Names match as whole words with matching capitals (reusing `whoIs()`).
   - Scenes that are mostly `backstory` are skipped by the ledger.
   - When the ledger cannot tell, it stays silent (a missed flag is cheaper than a wrong one): crossing a scene that was
     not read forgets who let what go and who is hurt, and a thing that may have come back is forgotten too. */

export type BookScene = {
  secIndex: number;
  secId: string;
  secLabel: string;
  at: number;
  sceneStart: number;
  sceneEnd: number;
  text: string;
  tags: string[];
  read: Read;
  paragraphs: Paragraph[];
  reading: SceneReading | null;
};

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const straight = (s: string): string => s.replace(/\u2019/g, "'");
const squash = (s: string): string => s.replace(/\s+/g, ' ').trim();
const wordCount = (s: string): number => (s.match(/\S+/g) ?? []).length;

const PRONOUN_RE = /^(?:i|me|my|mine|myself|he|him|his|himself|she|her|hers|herself|they|them|their|theirs|themselves|we|us|our|ours|ourselves|you|your|yours|yourself)$/i;

/** Match a name mention as whole words with matching capitals, reusing `whoIs()`.
 *  Returns the Covenant Person or null (so "Will" and "Grace" match, while lowercase "will" and "grace" do not). */
export function matchPersonName(
  text: string,
  people: readonly Person[],
  who: ReturnType<typeof whoIs>,
): Person | null {
  const clean = squash(straight(text));
  if (!clean) return null;
  // Require capitalized word(s) matching the Covenant entry's exact capitalization
  const resolved = who(clean);
  const person = people.find((p) => p.id === resolved.key);
  if (!person) return null;
  const valid = new Set(calledNames(person, person.name, person.id, who));
  return valid.has(clean) ? person : null;
}

/** The one of a scene's people that `text` names there, or null. `called` holds the names the WHOLE cast leaves to one
 *  person: a scene that names one of two Wills in full does not make a bare "Will" his. Without it, `people` is the cast. */
export function matchScenePerson(
  text: string,
  people: readonly (Person & { called?: readonly string[] })[],
  who: ReturnType<typeof whoIs>,
): Person | null {
  if (people.some((p) => !p.called)) return matchPersonName(text, people, who);
  const clean = squash(straight(text));
  return people.find((p) => p.called!.includes(clean)) ?? null;
}

/** Resolve an event Mention's person id against Covenant people.
 *  Skips unclear mentions (`person === null`) and rejects lowercase non-pronoun words that only match a name by case folding. */
function resolveMentionPerson(
  m: Mention | null,
  people: readonly Person[],
  byId: ReadonlyMap<string, Person>,
  who: ReturnType<typeof whoIs>,
): Person | null {
  if (!m || m.person === null) return null;
  const direct = byId.get(m.person);
  if (direct) {
    const t = squash(straight(m.text));
    // Pronouns ("she", "he", "they", "I") resolved by coreference are always allowed;
    // bare lowercase common words that fold to the character's name ("will" vs "Will", "grace" vs "Grace") are rejected.
    if (t && !PRONOUN_RE.test(t) && /^\p{Ll}/u.test(t)) {
      const namesLow = new Set(direct.names.flatMap((n) => [n.toLowerCase(), ...n.toLowerCase().split(/\s+/)]));
      if (namesLow.has(t.toLowerCase())) return null;
    }
    return direct;
  }
  return matchPersonName(m.text, people, who);
}

/** True when more than half of the scene's passage length is `backstory`. */
export function isMostlyBackstory(reading: SceneReading | null): boolean {
  if (!reading || !reading.passages.length) return false;
  let total = 0;
  let back = 0;
  for (const p of reading.passages) {
    const len = Math.max(1, p.e - p.s);
    total += len;
    if (p.kind === 'backstory') back += len;
  }
  return total > 0 && back / total > 0.5;
}

/* ---- Object name normalization & ambiguity (2.4 `object`) ---- */

const LEADING_DET_RE = /^(?:the|a|an|this|that|these|those|my|your|his|her|its|our|their|some|any|one|old|new|other|another|second|spare)\s+/i;

const PLURAL_TO_SINGULAR = new Map<string, string>([
  ['knives', 'knife'],
  ['wives', 'wife'],
  ['lives', 'life'],
  ['leaves', 'leaf'],
  ['loaves', 'loaf'],
  ['halves', 'half'],
  ['scarves', 'scarf'],
  ['keys', 'key'],
]);

function singularize(word: string): string {
  const w = word.toLowerCase();
  const irregular = PLURAL_TO_SINGULAR.get(w);
  if (irregular) return irregular;
  if (w.length > 4 && w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.length > 3 && w.endsWith('es') && /(?:ch|sh|x|s|z)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss')) return w.slice(0, -1);
  return w;
}

type NormObj = { full: string; head: string; display: string };

function normalizeObject(raw: string): NormObj | null {
  let clean = squash(straight(raw)).replace(/^["'\u201c\u2018(]+|["'\u201d\u2019).,;:!?]+$/g, '').trim();
  if (!clean) return null;
  const display = clean;
  let stripped = clean.toLowerCase();
  while (LEADING_DET_RE.test(stripped)) {
    stripped = stripped.replace(LEADING_DET_RE, '').trim();
  }
  // Drop possessive prefix ("Tomas's brass knife" -> "brass knife")
  stripped = stripped.replace(/^[\p{L}'-]+'s\s+/u, '').trim();
  if (!stripped || PRONOUN_RE.test(stripped) || /^(?:it|that|this|them|one|something|anything|nothing)$/i.test(stripped)) {
    return null;
  }
  const parts = stripped.split(/\s+/).filter(Boolean);
  if (!parts.length) return null;
  const head = singularize(parts[parts.length - 1]!);
  const full = parts.length > 1 ? [...parts.slice(0, -1), head].join(' ') : head;
  return { full, head, display };
}

/** Permanent destruction cues (item is gone for good — another holder cannot set it down to return it). */
const PERMANENT_DESTROY_RE =
  /\b(?:burned|burnt|torched|incinerated|broke|broken|shattered|smashed|crushed|melted|destroyed|ruined|sank|drowned|dropped\s+(?:[\p{L}'-]+\s+){0,4}into\s+(?:the\s+)?(?:sea|river|lake|ocean|fire|flames|well|water|abyss|chasm|furnace|hearth|grate))\b/iu;

/** Loss/destruction cues turning a `puts down` event into an object leaving possession (vs merely setting down). */
const LOSS_DESTROY_RE = new RegExp(
  `${PERMANENT_DESTROY_RE.source}|\\b(?:lost|misplaced|threw\\s+(?:[\\p{L}'-]+\\s+){0,4}away|tossed\\s+(?:[\\p{L}'-]+\\s+){0,4}away|flung\\s+(?:[\\p{L}'-]+\\s+){0,4}away|cast\\s+(?:[\\p{L}'-]+\\s+){0,4}away|hurled\\s+(?:[\\p{L}'-]+\\s+){0,4}away|discarded|abandoned|sold|pawne?d)\\b`,
  'iu',
);

/** Recovery/acquisition cues showing how the character legitimately got the item back (silences `object`). */
const RECOVERY_RE =
  /\b(?:found|recovered|retrieved|fetched|reclaimed|bought|purchased|replaced|borrowed|received|accepted|returned|handed\s+(?:[\p{L}'-]+\s+){0,3}back|gave\s+(?:[\p{L}'-]+\s+){0,3}back|took\s+(?:[\p{L}'-]+\s+){0,3}back|got\s+(?:[\p{L}'-]+\s+){0,3}back|picked\s+(?:[\p{L}'-]+\s+){0,3}back\s+up|brought\s+(?:[\p{L}'-]+\s+){0,3}back|won\s+(?:[\p{L}'-]+\s+){0,3}back)\b/iu;

/** The sentence itself says how the thing came to hand: taken, picked up, handed over, or in hand "again". Enough for a
 *  thing somebody else has; not for one destroyed. "Took a breath" and "behind her back" are not that. */
const ACQUIRE_RE = new RegExp(
  [
    '(?:took|taken|gave|given)(?!\\s+(?:an?|one|two|three|another|off|aim|up|way)\\b)',
    '(?:snatched|stole|stolen|grabbed|seized|wrested|wrenched|swiped|plucked|pried|prised|caught|collected|claimed|handed|lent|again)',
    'got\\s+(?:the|an?|his|her|their|my|our|your|hold)',
    'pick(?:ed|ing)\\s+(?:[\\p{L}\'-]+\\s+){0,5}?up',
    'scoop(?:ed|ing)\\s+(?:[\\p{L}\'-]+\\s+){0,5}?up',
    'passed\\s+(?:him|her|them|me|us)',
    '(?<!\\b(?:the|his|her|their|my|our|your|its)\\s)back',
    '(?:from|out\\s+of|off)\\s+(?:his|her|their|the\\s+[\\p{L}\'-]+)\\s+(?:hands?|grip|grasp|fingers|fist|palm)',
    '(?:from|off)\\s+(?:him|her|them)(?=\\s*(?:[^\\s\\p{L}]|$))',
  ].map((x) => `(?<![\\p{L}'])(?:${x})(?!\\p{L})`).join('|'),
  'iu',
);

/** Multiplicity cues inside a sentence showing two things share the same noun. */
const MULTI_OBJ_CUE_RE = /\b(?:another|second|third|other|spare|extra|duplicate|two|both|each|pair\s+of|matching|twin)\b/i;

type ObjectAmbiguity = { ambiguousHeads: Set<string>; ambiguousFulls: Set<string> };

/** Pre-scan all non-backstory scenes to detect object names shared by two distinct things in the book.
 *  - Someone who `has` X and later `gives` X is ONE holder of ONE thing (subtract transfer chain after full scan).
 *  - When two distinct modified phrases share a head noun ("brass key" and "iron key"), ONLY the bare head ("key")
 *    is marked ambiguous; each modified phrase is still tracked as its own distinct object. */
function findAmbiguousObjectNames(
  scenes: readonly BookScene[],
  people: readonly Person[],
  byId: ReadonlyMap<string, Person>,
  who: ReturnType<typeof whoIs>,
): ObjectAmbiguity {
  const ambiguousHeads = new Set<string>();
  const ambiguousFulls = new Set<string>();
  const modifiersByHead = new Map<string, Set<string>>();
  const holdersByHead = new Map<string, Set<string>>();
  const transferredByHead = new Map<string, Set<string>>();
  const holdersByFull = new Map<string, Set<string>>();
  const transferredByFull = new Map<string, Set<string>>();

  const addTo = (map: Map<string, Set<string>>, key: string, id: string) => {
    let set = map.get(key);
    if (!set) {
      set = new Set();
      map.set(key, set);
    }
    set.add(id);
  };

  for (const sc of scenes) {
    if (!sc.reading || isMostlyBackstory(sc.reading)) continue;
    const evs = [...sc.reading.events].sort((a, b) => a.s - b.s);
    for (const ev of evs) {
      if (ev.when === 'only said') continue;
      if (ev.change !== 'has' && ev.change !== 'gives' && ev.change !== 'puts down') continue;
      if (!ev.what) continue;
      const obj = normalizeObject(ev.what.text);
      if (!obj) continue;

      const senText = sc.text.slice(ev.s, ev.e);
      if (
        MULTI_OBJ_CUE_RE.test(ev.what.text) ||
        new RegExp(`${MULTI_OBJ_CUE_RE.source}\\s+(?:[a-z-]+\\s+)?${esc(obj.head)}s?\\b`, 'i').test(senText)
      ) {
        ambiguousHeads.add(obj.head);
        ambiguousFulls.add(obj.full);
      }

      if (obj.full !== obj.head) {
        const set = modifiersByHead.get(obj.head) ?? new Set<string>();
        set.add(obj.full);
        modifiersByHead.set(obj.head, set);
      }

      const actor = resolveMentionPerson(ev.who, people, byId, who);
      const recipient = ev.change === 'gives' ? resolveMentionPerson(ev.to, people, byId, who) : null;
      if (ev.change === 'gives' && ev.when === 'now') {
        if (actor) {
          addTo(transferredByHead, obj.head, actor.id);
          addTo(transferredByFull, obj.full, actor.id);
        }
        if (recipient) {
          addTo(transferredByHead, obj.head, recipient.id);
          addTo(transferredByFull, obj.full, recipient.id);
        }
      } else if (ev.change === 'has' && actor) {
        addTo(holdersByHead, obj.head, actor.id);
        addTo(holdersByFull, obj.full, actor.id);
      }
    }
  }

  for (const [head, mods] of modifiersByHead) {
    if (mods.size >= 2) {
      // Two distinct modified phrases share this head noun ("brass key" & "iron key"): bare "key" is unclear,
      // while "brass key" and "iron key" stay tracked separately unless individually ambiguous.
      ambiguousHeads.add(head);
    }
  }

  for (const [head, holders] of holdersByHead) {
    if (ambiguousHeads.has(head)) continue;
    const chain = transferredByHead.get(head);
    const outside = [...holders].filter((id) => !chain?.has(id));
    if (outside.length >= 2 || (outside.length >= 1 && chain && chain.size > 0)) {
      ambiguousHeads.add(head);
      ambiguousFulls.add(head);
    }
  }

  for (const [full, holders] of holdersByFull) {
    const chain = transferredByFull.get(full);
    const outside = [...holders].filter((id) => !chain?.has(id));
    if (outside.length >= 2 || (outside.length >= 1 && chain && chain.size > 0)) {
      ambiguousFulls.add(full);
    }
  }

  return { ambiguousHeads, ambiguousFulls };
}

/** Resolve the ledger tracking key for an object, or null when ambiguous.
 *  - If the head noun is shared by distinct modified items, bare head returns null while modified items track separately.
 *  - If the head noun is unique, both "the brass compass" and "the compass" map to the same key. */
function objectTrackKey(obj: NormObj, amb: ObjectAmbiguity): string | null {
  if (amb.ambiguousHeads.has(obj.head)) {
    if (obj.full === obj.head) return null;
    return amb.ambiguousFulls.has(obj.full) ? null : obj.full;
  }
  return amb.ambiguousFulls.has(obj.full) ? null : obj.head;
}

/* ---- Injury helpers (2.4 `injury`) ---- */

const PART_RE = /\b(hands?|wrists?|arms?|shoulders?|feet|foot|ankles?|legs?|knees?)\b/i;

function extractBodyPart(text: string): BodyPart | null {
  const m = PART_RE.exec(text);
  if (!m) return null;
  const w = m[1]!.toLowerCase();
  if (w === 'feet') return 'foot';
  const sing = w.endsWith('s') ? w.slice(0, -1) : w;
  return (BODY_PARTS as readonly string[]).includes(sing) ? (sing as BodyPart) : null;
}

const UPPER_SET = new Set<BodyPart>(['hand', 'wrist', 'arm', 'shoulder']);
const sameLimbGroup = (a: BodyPart, b: BodyPart): boolean => UPPER_SET.has(a) === UPPER_SET.has(b);

/** Passage text indicating weeks or longer have passed (heals active injuries). */
const WEEKS_SKIP_RE =
  /\b(?:(?:two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|several|many|some|a\s+few|\d+)\s+(?:weeks?|months?|years?)|a\s+(?:fortnight|month|season|year|decade)|(?:weeks?|months?|years?)\s+(?:later|passed|went\s+by|slipped\s+by|drifted\s+by|rolled\s+by|after|on)|(?:the\s+)?(?:next|following)\s+(?:month|season|spring|summer|autumn|fall|winter|year)|by\s+(?:spring|summer|autumn|fall|winter)|a\s+month\s+later|months?\s+later|years?\s+later|weeks?\s+later)\b/i;

/** An `earlier` hurt placed long ago, in childhood (including "when she was <age>"), in a past year, or described as an old wound is not hurt now. */
const OLD_WOUND_RE =
  /\b(?:(?:(?:\d+|a|an|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty|thirty|several|many|some|few|long)\s+)?(?:years?|months?|weeks?|decades?)\s+(?:ago|earlier|before)|long\s+ago|long\s+before|back\s+then|as\s+a\s+(?:baby|toddler|child|boy|girl|kid|youth|lad|lass|teenager|young\s+(?:man|woman))|(?:in|during|from|since)\s+(?:(?:his|her|their|my|our)\s+)?(?:childhood|youth|boyhood|girlhood|infancy|teens|school\s+days|early\s+years|younger\s+days)|(?:when|while)\s+(?:he|she|they|I|\p{Lu}[\p{L}'-]+)\s+(?:was|were)\s+(?:young|little|small|a\s+(?:baby|toddler|child|boy|girl|kid|lad|lass|teenager|schoolboy|schoolgirl)|\d{1,2}(?:\s+years?\s+old)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty(?:[- ](?:one|two|three|four|five))?)|(?:the\s+)?(?:year|summer|winter|spring|autumn|fall)\s+before|last\s+(?:year|summer|winter|spring|autumn|fall)|(?:in|during|back\s+in)\s+(?:(?:early|late|mid-?)\s+)?(?:1\d{3}|20\d{2}|the\s+(?:1\d{2}0s|20\d0s|war))|old\s+(?:wound|injury|break|fracture|scar))\b/iu;

/** Stable key for the sentence inside `sc` containing scene-relative span `[relS, relE)`. */
function sentenceKeyOf(sc: BookScene, relS: number, relE: number): string {
  const absS = sc.sceneStart + relS;
  const absE = sc.sceneStart + relE;
  for (const p of sc.paragraphs) {
    if (p.e <= absS || p.s > absE) continue;
    for (const sen of p.sentences) {
      if (sen.s <= absS && absS < sen.e) return `${sen.s}:${sen.e}`;
      if (sen.s < absE && sen.e > absS) return `${sen.s}:${sen.e}`;
    }
  }
  return `${relS}:${relE}`;
}

/* ---- Core ledger replay (2.3 & 2.4) ---- */

type GoneObjState = {
  trackKey: string;
  full: string;
  head: string;
  display: string;
  destroyed: boolean;
  holder: string | null;
  secId: string;
  secLabel: string;
  s: number;
  e: number;
};

type ActiveInjury = {
  part: BodyPart;
  secIndex: number;
  secId: string;
  secLabel: string;
  s: number;
  e: number;
  sceneAt: number;
};

type LedgerOutput = {
  objectFlags: Flag[];
  injuryFlags: Flag[];
  positionFlags: Flag[];
  pacingFlags: Flag[];
  openingFlags: Flag[];
};

const CHASE_SLOW_KINDS = new Set<Passage['kind']>(['backstory', 'thought', 'description']);
const PACING_MIN_WORDS = 400;

export function replayLedger(
  scenes: readonly BookScene[],
  people: readonly Person[],
  checks: CheckSwitches,
  revision: string,
): LedgerOutput {
  const who = whoIs(people);
  const byId = new Map<string, Person>(people.map((p) => [p.id, p]));
  const compiledNameRe = new Map<string, RegExp>();
  for (const p of people) {
    const names = calledNames(p, p.name, p.id, who);
    if (names.length) {
      compiledNameRe.set(p.id, new RegExp(`(?<![\\p{L}'])(?:${names.map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`, 'u'));
    }
  }

  const amb: ObjectAmbiguity = checks.object
    ? findAmbiguousObjectNames(scenes, people, byId, who)
    : { ambiguousHeads: new Set(), ambiguousFulls: new Set() };

  // Per-person object state: personId -> Map<normKey, GoneObjState>
  const goneByPerson = new Map<string, Map<string, GoneObjState>>();
  /** `what` may be with `to` again (with anybody but `except`, when `to` is unclear): forget that they let it go. A thing
   *  named only "it" may be any of theirs. What was destroyed stays gone. */
  const mayHaveBack = (what: Mention | null, to: string | null, except: string | null = null) => {
    const obj = what ? normalizeObject(what.text) : null;
    for (const [pid, map] of goneByPerson) {
      if (to ? pid !== to : pid === except) continue;
      for (const [k, st] of map) {
        const same = !obj || st.full === obj.full || (st.head === obj.head && (st.full === st.head || obj.full === obj.head));
        if (same && !st.destroyed) map.delete(k);
      }
    }
  };
  const fromPerson = new Map<string, RegExp>();
  if (checks.object)
    for (const p of people) {
      const names = calledNames(p, p.name, p.id, who);
      if (names.length) fromPerson.set(p.id, new RegExp(`(?<!\\p{L})(?:from|off)\\s+(?:${names.map(esc).join('|')})(?!\\p{L})`, 'u'));
    }
  /** The sentence says `actorId` got the thing just now: a verb of taking, or "from" somebody else by name. */
  const acquires = (sentence: string, actorId: string | null): boolean => {
    const plain = straight(sentence);
    return RECOVERY_RE.test(plain) || ACQUIRE_RE.test(plain) || [...fromPerson].some(([id, re]) => id !== actorId && re.test(plain));
  };
  // Per-person active injuries: personId -> ActiveInjury[]
  const injuriesByPerson = new Map<string, ActiveInjury[]>();

  const objectFlags: Flag[] = [];
  const injuryFlags: Flag[] = [];
  const positionFlags: Flag[] = [];
  const pacingFlags: Flag[] = [];
  const openingFlags: Flag[] = [];

  // Track weather-opening streak across all scenes for 2.4 `opening`
  let weatherRun: { sc: BookScene; sen: Span }[] = [];
  const flushWeather = () => {
    if (checks.opening && weatherRun.length >= 3) {
      const first = weatherRun[0]!;
      const third = weatherRun[2]!;
      openingFlags.push({
        kind: 'opening',
        sec: third.sc.secId,
        s: third.sen.s,
        e: third.sen.e,
        key: 'opening',
        quote: squash(third.sc.read.text.slice(third.sen.s, third.sen.e)),
        facts: { n: weatherRun.length },
        weight: weatherRun.length,
        first: { sec: first.sc.secId, s: first.sen.s, e: first.sen.e },
        basis: { rule: 'opening/2', model: revision },
      });
    }
    weatherRun = [];
  };

  for (const sc of scenes) {
    // --- 2.4 opening (uses Passage.weather on the first passage of each scene) ---
    if (checks.opening && sc.paragraphs.length) {
      const firstPassage = sc.reading?.passages.length
        ? [...sc.reading.passages].sort((a, b) => a.s - b.s)[0]
        : null;
      const firstSen = sc.paragraphs[0]?.sentences[0];
      if (firstPassage?.weather && firstSen && !firstSen.spoken) {
        weatherRun.push({ sc, sen: firstSen });
      } else {
        flushWeather();
      }
    }

    // --- 2.4 pacing (in a scene tagged "chase", >= 400 consecutive words of backstory/thought/description) ---
    if (checks.pacing && sc.reading && sc.tags.some((t) => t.toLowerCase() === 'chase')) {
      const sortedPassages = [...sc.reading.passages].sort((a, b) => a.s - b.s);
      let runWords = 0;
      let runStart = -1;
      let runEnd = -1;
      const flushPacing = () => {
        if (runWords >= PACING_MIN_WORDS && runStart >= 0) {
          const absStart = sc.sceneStart + runStart;
          const absEnd = sc.sceneStart + runEnd;
          const firstP = sc.paragraphs.find((p) => p.e > absStart && p.s < absEnd) ?? sc.paragraphs[0];
          const quoteSpan = firstP ?? { s: absStart, e: Math.min(absEnd, absStart + 200) };
          pacingFlags.push({
            kind: 'pacing',
            sec: sc.secId,
            s: quoteSpan.s,
            e: quoteSpan.e,
            key: 'pacing',
            quote: squash(sc.read.text.slice(quoteSpan.s, quoteSpan.e)),
            facts: { words: runWords },
            weight: runWords / 100,
            basis: { rule: 'pacing/2', model: revision },
          });
        }
        runWords = 0;
        runStart = -1;
        runEnd = -1;
      };
      for (const p of sortedPassages) {
        if (CHASE_SLOW_KINDS.has(p.kind)) {
          const w = wordCount(sc.text.slice(p.s, p.e));
          if (runWords === 0) runStart = p.s;
          runWords += w;
          runEnd = p.e;
        } else {
          flushPacing();
        }
      }
      flushPacing();
    }

    // --- A scene that was not read may have given anything back, or healed anyone ---
    if (!sc.reading) {
      goneByPerson.clear();
      injuriesByPerson.clear();
      continue;
    }

    // Where weeks or longer pass, read from the text itself (the passage skill may not be trained): the paragraph that says
    // so heals what came before it, and the sentence what its own paragraph hurt
    const skipOffsets: number[] = [];
    for (const p of sc.paragraphs) {
      if (!WEEKS_SKIP_RE.test(sc.read.text.slice(p.s, p.e))) continue;
      skipOffsets.push(p.s - sc.sceneStart);
      for (const sen of p.sentences)
        if (WEEKS_SKIP_RE.test(sc.read.text.slice(sen.s, sen.e))) skipOffsets.push(sen.s - sc.sceneStart);
    }

    // --- 2.3 Skip scenes that are mostly backstory for event/state checks ---
    if (isMostlyBackstory(sc.reading)) {
      if (skipOffsets.length) injuriesByPerson.clear();
      continue;
    }

    // Reset per-scene posture & departure state on every scene boundary (2.4 `position`)
    const postureByPerson = new Map<string, { kind: 'sits' | 'stands' | 'lies down'; s: number; e: number; senKey: string }>();
    const departedByPerson = new Map<string, { s: number; e: number }>();

    // Sort events in scene order and deduplicate identical change/person/object read twice from one sentence
    const rawSorted = [...sc.reading.events].sort((a, b) => a.s - b.s || b.p - a.p);
    const seenInSen = new Set<string>();
    const sortedEvents: SceneEvent[] = [];
    for (const ev of rawSorted) {
      const sk = sentenceKeyOf(sc, ev.s, ev.e);
      const dedupKey = `${sk}|${ev.change}|${ev.when}|${ev.who?.person ?? ''}|${ev.what ? normalizeObject(ev.what.text)?.full ?? '' : ''}|${ev.to?.person ?? ''}`;
      if (seenInSen.has(dedupKey)) continue;
      seenInSen.add(dedupKey);
      sortedEvents.push(ev);
    }

    // Helper: check active injuries on sentences between `[fromOff, toOff)` in this scene
    const checkedInjurySentences = new Set<number>();
    const checkInjuriesInRange = (fromOff: number, toOff: number) => {
      if (!checks.injury || injuriesByPerson.size === 0) return;
      for (const p of sc.paragraphs) {
        const nar = narration(sc.read, p);
        for (const sen of p.sentences) {
          if (sen.spoken) continue;
          const relS = sen.s - sc.sceneStart;
          if (relS < fromOff || relS >= toOff || checkedInjurySentences.has(sen.s)) continue;
          const t = nar.slice(sen.s - p.s, sen.e - p.s);

          for (const [pid, list] of injuriesByPerson) {
            if (!list.length) continue;
            const person = byId.get(pid);
            if (!person) continue;

            // Gather any pronoun/mention resolved to this person in a `now` event inside this sentence
            const senMentions = sortedEvents
              .filter((ev) => ev.when === 'now' && ev.who?.person === pid && ev.s < sen.e - sc.sceneStart && ev.e > relS)
              .map((ev) => squash(straight(ev.who!.text)))
              .filter(Boolean);
            const baseRe = compiledNameRe.get(pid);
            const pats: string[] = [];
            if (baseRe) pats.push(baseRe.source);
            if (senMentions.length) {
              pats.push(`(?<![\\p{L}'])(?:${[...new Set(senMentions)].map(esc).join('|')})(?!['’]s\\b)(?!\\p{L})`);
            }
            if (!pats.length) continue;
            const subjectRe = new RegExp(pats.join('|'), 'u');

            for (const inj of list) {
              // Do not flag the exact sentence where the injury happened
              if (inj.secId === sc.secId && sen.s < inj.e) continue;
              const action = limbActionInSentence(t, inj.part, subjectRe);
              if (!action) continue;
              checkedInjurySentences.add(sen.s);
              injuryFlags.push({
                kind: 'injury',
                sec: sc.secId,
                s: sen.s,
                e: sen.e,
                key: `ledger:${pid}:${inj.part}`,
                quote: squash(sc.read.text.slice(sen.s, sen.e)),
                facts: { name: person.name, part: inj.part, action, chapter: inj.secLabel, how: 'ledger', never: 1 },
                weight: 1 / (1 + sc.secIndex),
                first: { sec: inj.secId, s: inj.s, e: inj.e },
                basis: { rule: 'injury/2', covenant: [personRef(person)], model: revision },
              });
              break;
            }
          }
        }
      }
    };

    // Walk events & weeks-skip markers in offset order within the scene
    type Step = { at: number; kind: 'skip' } | { at: number; kind: 'event'; ev: SceneEvent };
    const steps: Step[] = [
      ...skipOffsets.map((at): Step => ({ at, kind: 'skip' })),
      ...sortedEvents.map((ev): Step => ({ at: ev.s, kind: 'event', ev })),
    ].sort((a, b) => a.at - b.at || (a.kind === 'skip' ? -1 : 1));

    let cursor = 0;
    for (const step of steps) {
      if (step.at > cursor) {
        checkInjuriesInRange(cursor, step.at);
        cursor = step.at;
      }
      if (step.kind === 'skip') {
        // Weeks or longer passed -> active injuries heal
        injuriesByPerson.clear();
        continue;
      }

      const ev = step.ev;
      if (ev.when === 'only said') continue;
      const absS = sc.sceneStart + ev.s;
      const absE = sc.sceneStart + ev.e;
      const senText = sc.text.slice(ev.s, ev.e);
      const curSenKey = sentenceKeyOf(sc, ev.s, ev.e);
      const actor = resolveMentionPerson(ev.who, people, byId, who);

      // Now or earlier, by someone clear or not: a thing given, set down or taken may be back with whoever let it go
      if (checks.object) {
        const recipient = ev.change === 'gives' ? resolveMentionPerson(ev.to, people, byId, who) : null;
        if (ev.change === 'gives') mayHaveBack(ev.what, recipient?.id ?? null, actor?.id);
        else if (ev.change === 'puts down') {
          if (!PERMANENT_DESTROY_RE.test(senText)) mayHaveBack(ev.what, null, actor?.id);
        } else if (ev.change === 'has' && acquires(senText, actor?.id ?? null)) mayHaveBack(ev.what, actor?.id ?? null);
      }
      if (!actor) continue;

      const ref = personRef(actor);

      // --- `earlier` sets state for `hurt` alone, and never raises a contradiction ---
      if (ev.when === 'earlier') {
        if (checks.injury && ev.change === 'hurt') {
          // An old wound placed long ago or in childhood does not make the person hurt now
          if (!OLD_WOUND_RE.test(senText)) {
            const part = extractBodyPart(ev.what?.text ?? '') ?? extractBodyPart(senText);
            if (part) {
              const cur = injuriesByPerson.get(actor.id) ?? [];
              if (!cur.some((x) => x.part === part)) {
                cur.push({ part, secIndex: sc.secIndex, secId: sc.secId, secLabel: sc.secLabel, s: absS, e: absE, sceneAt: sc.at });
                injuriesByPerson.set(actor.id, cur);
              }
            }
          }
        } else if (checks.object && ev.change === 'has' && ev.what) {
          // Narrator states actor had it again ("had taken it back") -> clears gone state
          const obj = normalizeObject(ev.what.text);
          const trackKey = obj ? objectTrackKey(obj, amb) : null;
          if (trackKey) goneByPerson.get(actor.id)?.delete(trackKey);
        }
        continue;
      }

      // --- `when === 'now'` ---

      // 1. Object tracking (2.4 `object`)
      if (checks.object && (ev.change === 'gives' || ev.change === 'puts down' || ev.change === 'has') && ev.what) {
        const obj = normalizeObject(ev.what.text);
        const trackKey = obj ? objectTrackKey(obj, amb) : null;
        if (obj && trackKey) {
          const actorGone = goneByPerson.get(actor.id) ?? new Map<string, GoneObjState>();
          if (ev.change === 'gives') {
            const recipient = resolveMentionPerson(ev.to, people, byId, who);
            if (!recipient || recipient.id !== actor.id) {
              actorGone.set(trackKey, {
                trackKey,
                full: obj.full,
                head: obj.head,
                display: obj.display,
                destroyed: false,
                holder: recipient?.id ?? null,
                secId: sc.secId,
                secLabel: sc.secLabel,
                s: absS,
                e: absE,
              });
              goneByPerson.set(actor.id, actorGone);
              if (recipient) {
                // Recipient now has it (returns it if recipient had previously given/lost it)
                goneByPerson.get(recipient.id)?.delete(trackKey);
                // Update any earlier giver's tracked holder
                for (const [otherId, map] of goneByPerson) {
                  if (otherId !== actor.id && otherId !== recipient.id) {
                    const st = map.get(trackKey);
                    if (st && !st.destroyed) st.holder = recipient.id;
                  }
                }
              } else {
                // New holder gave it to someone unclear -> could have come back to anyone who gave/lost it
                for (const [otherId, map] of goneByPerson) {
                  if (otherId !== actor.id) {
                    const st = map.get(trackKey);
                    if (st && !st.destroyed) map.delete(trackKey);
                  }
                }
              }
            }
          } else if (ev.change === 'puts down') {
            const isDestroyed = PERMANENT_DESTROY_RE.test(senText);
            const isLostOrDestroyed = LOSS_DESTROY_RE.test(senText);
            // If someone else (e.g., the new holder) sets it down or loses it (without destroying it), it could come back!
            if (!isDestroyed) {
              for (const [otherId, map] of goneByPerson) {
                if (otherId !== actor.id) {
                  const st = map.get(trackKey);
                  if (st && !st.destroyed) map.delete(trackKey);
                }
              }
            }
            // For the actor themselves: only loss/destruction counts; plain setting down stays silent
            if (isLostOrDestroyed) {
              actorGone.set(trackKey, {
                trackKey,
                full: obj.full,
                head: obj.head,
                display: obj.display,
                destroyed: isDestroyed,
                holder: null,
                secId: sc.secId,
                secLabel: sc.secLabel,
                s: absS,
                e: absE,
              });
              goneByPerson.set(actor.id, actorGone);
            }
          } else if (ev.change === 'has') {
            const prev = actorGone.get(trackKey);
            if (prev) {
              if (RECOVERY_RE.test(senText)) {
                // Character found/retrieved/recovered/replaced it — clears gone state, raises nothing
                actorGone.delete(trackKey);
              } else {
                objectFlags.push({
                  kind: 'object',
                  sec: sc.secId,
                  s: absS,
                  e: absE,
                  key: `ledger:${actor.id}:${trackKey}`,
                  quote: squash(sc.read.text.slice(absS, absE)),
                  facts: { name: actor.name, item: prev.display, verb: 'has', chapter: prev.secLabel, how: 'ledger', never: 1 },
                  weight: 1 / (1 + sc.secIndex),
                  first: { sec: prev.secId, s: prev.s, e: prev.e },
                  basis: { rule: 'object/2', covenant: [ref], model: revision },
                });
              }
            }
          }
        }
      }

      // 2. Injury state changes (2.4 `injury`)
      if (checks.injury && ev.change === 'hurt') {
        const part = extractBodyPart(ev.what?.text ?? '') ?? extractBodyPart(senText);
        if (part) {
          const cur = injuriesByPerson.get(actor.id) ?? [];
          if (!cur.some((x) => x.part === part)) {
            cur.push({ part, secIndex: sc.secIndex, secId: sc.secId, secLabel: sc.secLabel, s: absS, e: absE, sceneAt: sc.at });
            injuriesByPerson.set(actor.id, cur);
          }
        }
      } else if (checks.injury && ev.change === 'healed') {
        const cur = injuriesByPerson.get(actor.id);
        if (cur?.length) {
          const part = extractBodyPart(ev.what?.text ?? '') ?? extractBodyPart(senText);
          if (!part) {
            injuriesByPerson.delete(actor.id);
          } else {
            const kept = cur.filter((x) => !sameLimbGroup(x.part, part));
            if (kept.length) injuriesByPerson.set(actor.id, kept);
            else injuriesByPerson.delete(actor.id);
          }
        }
      }

      // 3. Position checks within one scene (2.4 `position`)
      if (checks.position) {
        if (ev.change === 'sits' || ev.change === 'stands') {
          const prev = postureByPerson.get(actor.id);
          // Same change read twice from one sentence must not raise "sat down twice"
          if (prev && prev.kind === ev.change && prev.senKey !== curSenKey) {
            positionFlags.push({
              kind: 'position',
              sec: sc.secId,
              s: absS,
              e: absE,
              key: `position:${actor.id}:${ev.change}`,
              quote: squash(sc.read.text.slice(absS, absE)),
              facts: {
                name: actor.name,
                action: ev.change === 'sits' ? 'sat down' : 'stood up',
                how: 'repeat',
              },
              weight: 1 / (1 + sc.secIndex),
              first: { sec: sc.secId, s: prev.s, e: prev.e },
              basis: { rule: 'position/2', covenant: [ref], model: revision },
            });
          }
          postureByPerson.set(actor.id, { kind: ev.change, s: absS, e: absE, senKey: curSenKey });
        } else if (ev.change === 'lies down') {
          postureByPerson.set(actor.id, { kind: 'lies down', s: absS, e: absE, senKey: curSenKey });
        } else if (ev.change === 'leaves') {
          departedByPerson.set(actor.id, { s: absS, e: absE });
          postureByPerson.delete(actor.id);
        } else if (ev.change === 'arrives') {
          departedByPerson.delete(actor.id);
          postureByPerson.delete(actor.id);
        } else if (ev.change === 'gives') {
          const dep = departedByPerson.get(actor.id);
          if (dep) {
            positionFlags.push({
              kind: 'position',
              sec: sc.secId,
              s: absS,
              e: absE,
              key: `position:${actor.id}:left`,
              quote: squash(sc.read.text.slice(absS, absE)),
              facts: { name: actor.name, how: 'left' },
              weight: 1.2 / (1 + sc.secIndex),
              first: { sec: sc.secId, s: dep.s, e: dep.e },
              basis: { rule: 'position/2', covenant: [ref], model: revision },
            });
          }
        }
      }
    }

    // Check any remaining sentences after the last event in this scene for active injuries
    checkInjuriesInRange(cursor, sc.text.length + 1);
  }

  flushWeather();
  return { objectFlags, injuryFlags, positionFlags, pacingFlags, openingFlags };
}

/* ---- Combining Part 1 and Part 2 with Second Opinion (2.4) ---- */

const spansOverlap = (a: Span, b: Span): boolean => a.s < b.e && b.s < a.e;

/** Merge Part 1 rule flags with Part 2 ledger flags of the same kind: when both find the same flag
 *  (same kind, same section, overlapping span), merge them into one flag with `confirmed: true` so it ranks first. */
function mergeKindFlags(ruleFlags: Flag[], modelFlags: Flag[], revision: string): Flag[] {
  const out: Flag[] = ruleFlags.map((f) => ({ ...f }));
  for (const mf of modelFlags) {
    const match = out.find((rf) => rf.kind === mf.kind && rf.sec === mf.sec && spansOverlap(rf, mf));
    if (match) {
      match.confirmed = true;
      match.basis = {
        rule: match.basis?.rule ?? mf.basis?.rule ?? `${mf.kind}/2`,
        ...(match.basis?.covenant ?? mf.basis?.covenant ? { covenant: match.basis?.covenant ?? mf.basis?.covenant } : {}),
        model: revision,
      };
      if (!match.first && mf.first) match.first = mf.first;
    } else {
      out.push(mf);
    }
  }
  return out;
}

/** Build dialogue lines augmented with model-named speakers (`SceneReading.speakers` where `person !== null`).
 *  When both Part 1's `speakerOf` and the model attribute a paragraph to the same person, marks `confirmed: true`. */
function augmentDialogueLines(
  rs: Read[],
  scenes: readonly BookScene[],
  people: readonly Person[],
  who: ReturnType<typeof whoIs>,
): DialogueLine[] {
  const base = dialogueLines(rs, who);
  const byId = new Map<string, Person>(people.map((p) => [p.id, p]));
  const existingByPara = new Map<string, DialogueLine>();
  for (const l of base) existingByPara.set(`${l.read.sec.id}:${l.p.s}`, l);

  const out: DialogueLine[] = base.map((l) => ({ ...l }));
  const outByPara = new Map<string, DialogueLine>(out.map((l) => [`${l.read.sec.id}:${l.p.s}`, l]));

  for (const sc of scenes) {
    if (!sc.reading?.speakers.length) continue;
    for (const sp of sc.reading.speakers) {
      if (sp.person === null) continue;
      const person = byId.get(sp.person);
      const key = person?.id ?? sp.person;
      const name = person?.name ?? sp.person;
      const absS = sc.sceneStart + sp.s;
      const absE = sc.sceneStart + sp.e;
      const para = sc.paragraphs.find((p) => p.quotes.length > 0 && p.s < absE && p.e > absS);
      if (!para) continue;
      const pKey = `${sc.secId}:${para.s}`;
      const prev = outByPara.get(pKey);
      if (prev) {
        if (prev.key === key) prev.confirmed = true;
      } else {
        const line: DialogueLine = {
          read: sc.read,
          p: para,
          key,
          name,
          said: para.quotes.map((q) => sc.read.text.slice(q.s + 1, q.e)).join(' '),
          fromModel: true,
        };
        out.push(line);
        outByPara.set(pKey, line);
      }
    }
  }
  return out;
}

/** Apply all enabled Part 2 checks on top of Part 1's report and scenes.
 *  Caller guarantees that when every switch is false, Part 1's report is returned untouched. */
export function combineWithLedger(
  baseReport: Report,
  rs: Read[],
  scenes: readonly BookScene[],
  input: Input,
  checks: CheckSwitches,
  revision: string,
): Report {
  const ledger = replayLedger(scenes, input.people, checks, revision);
  const who = whoIs(input.people);

  // Partition base flags by kind for clean per-switch replacement/merging
  const byKind = new Map<string, Flag[]>();
  for (const f of baseReport.flags) {
    const arr = byKind.get(f.kind) ?? [];
    arr.push(f);
    byKind.set(f.kind, arr);
  }

  // 1. object
  if (checks.object) {
    byKind.set('object', mergeKindFlags(byKind.get('object') ?? [], ledger.objectFlags, revision));
  }

  // 2. injury
  if (checks.injury) {
    byKind.set('injury', mergeKindFlags(byKind.get('injury') ?? [], ledger.injuryFlags, revision));
  }

  // 3. position
  if (checks.position && ledger.positionFlags.length) {
    byKind.set('position', ledger.positionFlags);
  }

  // 4. pacing
  if (checks.pacing && ledger.pacingFlags.length) {
    byKind.set('pacing', ledger.pacingFlags);
  }

  // 5. opening (uses Passage.weather instead of word list; second-opinion confirmed if Part 1 also found it; where a scene
  //    of a rule's run was not read, the model said nothing of it and the rule stands)
  if (checks.opening) {
    const ruleOpenings = byKind.get('opening') ?? [];
    const mergedOpenings = ledger.openingFlags.map((mf) => {
      const agreed = ruleOpenings.some((rf) => rf.sec === mf.sec && spansOverlap(rf, mf));
      return agreed ? { ...mf, confirmed: true } : mf;
    });
    const sceneAt = (sec: string, at: number) => scenes.findIndex((x) => x.secId === sec && at >= x.sceneStart && at < x.sceneEnd);
    const runOf = (f: Flag): [number, number] => {
      const last = sceneAt(f.sec, f.s);
      return [f.first ? sceneAt(f.first.sec, f.first.s) : last, last];
    };
    const kept = ruleOpenings.filter((rf) => {
      const [a, z] = runOf(rf);
      const unread = a < 0 || z < 0 || scenes.slice(a, z + 1).some((x) => !x.reading);
      return unread && !ledger.openingFlags.some((mf) => { const [b, y] = runOf(mf); return b <= z && a <= y; });
    });
    byKind.set('opening', [...kept, ...mergedOpenings]);
  }

  // 6. secret & voice (augmented with model-named speakers)
  let voicesOut = baseReport.voices;
  let lostOut = baseReport.lost;
  if (checks.voice || checks.secret) {
    const augLines = augmentDialogueLines(rs, scenes, input.people, who);
    if (checks.voice) {
      const v = voicesForLines(augLines, input.voiceNotes ?? [], input.people, who, revision);
      voicesOut = v.voices;
      byKind.set('voice', v.flags);
    }
    if (checks.secret) {
      const s = secretsForLines(rs, augLines, input.secrets, input.people, who, revision);
      lostOut = s.lost;
      byKind.set('secret', s.flags);
    }
  }

  // 7. filter (rule finds word AND model says "cut" above its cut line; silent on "keep" or "not one")
  if (checks.filter) {
    const ruleFilters = byKind.get('filter') ?? [];
    const kept: Flag[] = [];
    for (const f of ruleFilters) {
      const sc = scenes.find((x) => x.secId === f.sec && f.s >= x.sceneStart && f.s < x.sceneEnd);
      if (!sc || !sc.reading) {
        kept.push(f);
        continue;
      }
      const relS = f.s - sc.sceneStart;
      const relE = f.e - sc.sceneStart;
      const v = (sc.reading.filters ?? []).find((x) => x.s < relE && x.e > relS);
      if (!v || v.cutLine === null) continue;
      const cutLine = v.cutLine ?? 0.5;
      if (v.verdict === 'cut' && v.p >= cutLine) {
        kept.push({
          ...f,
          confirmed: true,
          basis: { ...(f.basis ?? { rule: 'filter/1' }), model: revision },
        });
      }
    }
    byKind.set('filter', kept);
  }

  const mergedFlags: Flag[] = [];
  for (const list of byKind.values()) mergedFlags.push(...list);

  return {
    ...baseReport,
    flags: mergedFlags,
    voices: voicesOut,
    lost: lostOut,
  };
}
