/**
 * Extended pure continuity, prose-craft, and count rules (Part 1.6 - 1.17)
 * for the house editor. English-only rules; called only when reads(lang) === 'full'.
 */

import {
  type BlockInfo,
  type CovenantMatchEntry,
  type SceneSlice,
  type SentenceInfo,
  type SpeechSpan,
  blankSpeechInPlace,
  countWords,
  findCharacterMentions,
  insDialogueText,
  tokenizeWords,
  whoIs,
} from './text.ts';
import {
  type CovenantCharacter,
  type Flag,
  type GoneMark,
  type InjuryMark,
  type InjuryPart,
  type LostAnchor,
  type MetaHouseEditor,
  type ObjectMark,
  type PacingRow,
  type PlaceAnchor,
  type PresenceRow,
  type SectionInput,
  type VoiceNote,
  makeCovenantRef,
} from './store.ts';

export interface ParsedSection {
  section: SectionInput;
  index: number;
  raw: string;
  clean: string;
  narration: string;
  blocks: BlockInfo[];
  scenes: SceneSlice[];
  sentences: SentenceInfo[];
  speech: SpeechSpan[];
  wordCount: number;
  wordOffsetStart: number;
}

export interface ResolvedAnchor {
  secIndex: number;
  offset: number;
}

const ARM_PARTS = new Set<InjuryPart>(['hand', 'wrist', 'arm', 'shoulder']);
const LEG_PARTS = new Set<InjuryPart>(['foot', 'ankle', 'leg', 'knee']);

const ARM_USE_RE = /\b(both hands|two-handed|two handed|both arms)\b/i;
const LEG_USE_RE = /\b(ran|sprinted|jumped|leapt|leaped|climbed|kicked)\b/i;
const OBJECT_VERB_RE = /\b(held|carried|drew|raised|gripped|wore|pocketed)\b/gi;
const NEGATION_BEFORE_RE = /\b(?:not|never|could\s+not|couldn['’]t|cannot|can['’]t|if|would|wouldn['’]t|had|hadn['’]t|without|unable\s+to|hardly|scarcely)\b[^.!?;,:]*$/i;

const FLASHBACK_RE = /\b(remembered|remembering|dreamed|dreamt|ghost|memory|memories|years\s+earlier|months\s+earlier|weeks\s+earlier|days\s+earlier|flashback|long\s+ago|used\s+to|in\s+a\s+dream|in\s+memory|when\s+\w+\s+was\s+alive)\b/i;
const HAD_PAST_RE = /\bhad\s+(?:not\s+|never\s+|already\s+|always\s+|once\s+)?[a-z]+(?:ed|en|t|d|said|told|gone|come|made|taken|given|seen|known|done|left|kept|held|spoken|written|stood|sat|run|ran|brought|thought|felt|heard|found|built|sent|spent|put|set)\b/i;
const WOULD_HAVE_RE = /\b(?:would|could|might|should)\s+(?:not\s+|never\s+)?have\b/i;

const SPEECH_VERBS_RE = /\b(?:said|asked|replied|answered|whispered|murmured|muttered|shouted|called|cried|yelled|snapped|added|continued|told|spoke|breathed|sighed|laughed|laughed|interrupted|offered|warned|admitted|agreed|insisted|demanded|protested|explained|stated|noted|remarked|observed)\b/i;

const ACTIVE_ACTION_VERBS =
  'walked|stepped|turned|looked|glanced|stared|watched|took|picked|grabbed|held|carried|drew|raised|dropped|set|put|pushed|pulled|opened|closed|shut|entered|left|crossed|ran|rushed|hurried|sat|stood|rose|knelt|leaned|reached|touched|pointed|nodded|shook|shrugged|smiled|frowned|sighed|laughed|wept|cried|spoke|said|asked|replied|answered|whispered|murmured|shouted|called|told|handed|gave|threw|struck|hit|cut|locked|unlocked|lit|poured|drank|ate|wrote|signed|read|sang|played|climbed|jumped|moved|stopped|waited|paused|lifted|lowered|slipped|slid|bowed|saluted|knocked|tapped|pressed|gripped|caught|caught|kissed|hugged|followed|led|drove|rode|swam|fired|aimed|waved|gestured';

const WEATHER_SUBJECT_WORDS = [
  'rain',
  'wind',
  'snow',
  'fog',
  'mist',
  'storm',
  'thunder',
  'lightning',
  'clouds',
  'cloud',
  'sky',
  'sun',
  'sunlight',
  'sunshine',
  'dawn',
  'dusk',
  'twilight',
  'moonlight',
  'frost',
  'hail',
  'sleet',
  'drizzle',
  'gale',
  'breeze',
  'darkness',
  'morning light',
  'grey light',
  'gray light',
  'pale light',
  'cold light',
  'winter light',
  'heat',
  'cold',
];

const WEATHER_IT_WAS_WORDS = [
  'raining',
  'snowing',
  'windy',
  'foggy',
  'misty',
  'stormy',
  'cloudy',
  'overcast',
  'sunny',
  'bright',
  'dark',
  'cold',
  'freezing',
  'warm',
  'hot',
  'humid',
  'damp',
  'drizzling',
  'pouring',
  'dawn',
  'dusk',
  'twilight',
  'a rainy',
  'a snowy',
  'a windy',
  'a foggy',
  'a stormy',
  'a grey',
  'a gray',
  'a cold',
  'a bright',
  'a dark',
  'a clear',
  'a damp',
  'a wet',
];

const BEAT_PATTERNS: Array<{ key: string; label: string; re: RegExp }> = [
  { key: 'nodded', label: 'nodded', re: /\b(?:nodded)\b/gi },
  { key: 'shrugged', label: 'shrugged', re: /\b(?:shrugged)\b/gi },
  { key: 'sighed', label: 'sighed', re: /\b(?:sighed)\b/gi },
  { key: 'smiled', label: 'smiled', re: /\b(?:smiled)\b/gi },
  { key: 'frowned', label: 'frowned', re: /\b(?:frowned)\b/gi },
  { key: 'swallowed', label: 'swallowed', re: /\b(?:swallowed(?:\s+hard)?)\b/gi },
  { key: 'blinked', label: 'blinked', re: /\b(?:blinked)\b/gi },
  { key: 'let out a breath', label: 'let out a breath', re: /\b(?:let\s+out\s+a\s+(?:long\s+|slow\s+|sharp\s+|quiet\s+)?breath)\b/gi },
  { key: 'exhaled', label: 'exhaled', re: /\b(?:exhaled)\b/gi },
  { key: 'grimaced', label: 'grimaced', re: /\b(?:grimaced)\b/gi },
  { key: 'winced', label: 'winced', re: /\b(?:winced)\b/gi },
  { key: 'shook head', label: 'shook head', re: /\b(?:shook\s+(?:his|her|their)\s+head)\b/gi },
  { key: 'cleared throat', label: 'cleared throat', re: /\b(?:cleared\s+(?:his|her|their)\s+throat)\b/gi },
  { key: 'bit lip', label: 'bit lip', re: /\b(?:bit\s+(?:his|her|their)\s+(?:lower\s+)?lip)\b/gi },
];

const MONTHS: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sept: 9,
  sep: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function resolveAnchor(
  anchor: PlaceAnchor,
  parsed: ParsedSection[],
): ResolvedAnchor | null {
  const secIndex = parsed.findIndex((p) => p.section.id === anchor.sec);
  if (secIndex < 0) return null;
  const sec = parsed[secIndex];
  if (anchor.quote && anchor.quote.trim()) {
    const q = anchor.quote.trim();
    const idx = sec.raw.indexOf(q);
    if (idx >= 0) return { secIndex, offset: idx };
    const cleanIdx = sec.clean.indexOf(q);
    if (cleanIdx >= 0) return { secIndex, offset: cleanIdx };
    return null;
  }
  if (typeof anchor.at === 'number' && anchor.at >= 0 && anchor.at <= sec.raw.length) {
    return { secIndex, offset: anchor.at };
  }
  return { secIndex, offset: 0 };
}

export function isAfter(
  secIndex: number,
  offset: number,
  anchor: ResolvedAnchor,
): boolean {
  if (secIndex > anchor.secIndex) return true;
  if (secIndex < anchor.secIndex) return false;
  return offset > anchor.offset;
}

export function isBefore(
  secIndex: number,
  offset: number,
  anchor: ResolvedAnchor,
): boolean {
  if (secIndex < anchor.secIndex) return true;
  if (secIndex > anchor.secIndex) return false;
  return offset < anchor.offset;
}

export function isBetween(
  secIndex: number,
  offset: number,
  from: ResolvedAnchor,
  until: ResolvedAnchor | null,
): boolean {
  if (!isAfter(secIndex, offset, from)) return false;
  if (until && !isBefore(secIndex, offset, until)) return false;
  return true;
}

function buildTargetNames(
  who: string,
  name: string,
  characters: CovenantCharacter[],
): { names: string[]; covenant?: CovenantCharacter } {
  const cov = characters.find(
    (c) => (who && c.id === who) || c.name === name,
  );
  const set = new Set<string>();
  if (name.trim()) set.add(name.trim());
  if (cov) {
    if (cov.name.trim()) set.add(cov.name.trim());
    for (const al of cov.aliases ?? []) {
      if (al.trim()) set.add(al.trim());
    }
  }
  return {
    names: Array.from(set).sort((a, b) => b.length - a.length),
    covenant: cov,
  };
}

function containsAnyWholeWordCaseSensitive(text: string, names: string[]): boolean {
  for (const n of names) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(n)}(?:'s|’s)?(?![\\p{L}\\p{N}_])`, 'u');
    if (re.test(text)) return true;
  }
  return false;
}

function findNamePositions(text: string, names: string[]): Array<{ name: string; s: number; e: number }> {
  const out: Array<{ name: string; s: number; e: number }> = [];
  for (const n of names) {
    const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(n)}(?![\\p{L}\\p{N}_])`, 'gu');
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      out.push({ name: m[0], s: m.index, e: m.index + m[0].length });
    }
  }
  out.sort((a, b) => a.s - b.s);
  return out;
}

function narrationForSentence(sent: SentenceInfo, parsedSec: ParsedSection): string {
  return parsedSec.narration.slice(sent.s, sent.e);
}

/**
 * 1.7 Injuries: checks marked injuries between `from` and `until` (or end of book).
 */
export function checkInjuries(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  injuries: InjuryMark[],
): { flags: Flag[]; lost: LostAnchor[] } {
  const flags: Flag[] = [];
  const lost: LostAnchor[] = [];

  for (const mark of injuries) {
    const fromPos = resolveAnchor(mark.from, parsed);
    if (!fromPos) {
      lost.push({
        markKind: 'injury',
        markId: mark.id,
        label: `${mark.name} (${mark.part})`,
        sec: mark.from.sec,
        quote: mark.from.quote,
      });
      continue;
    }
    let untilPos: ResolvedAnchor | null = null;
    if (mark.until) {
      untilPos = resolveAnchor(mark.until, parsed);
      if (!untilPos) {
        lost.push({
          markKind: 'injury',
          markId: mark.id,
          label: `${mark.name} (${mark.part} healed)`,
          sec: mark.until.sec,
          quote: mark.until.quote,
        });
      }
    }

    const { names, covenant } = buildTargetNames(mark.who, mark.name, characters);
    if (names.length === 0) continue;

    const isArm = ARM_PARTS.has(mark.part);
    const isLeg = LEG_PARTS.has(mark.part);
    const re = isArm ? ARM_USE_RE : isLeg ? LEG_USE_RE : null;
    if (!re) continue;

    const fromSecTitle = parsed[fromPos.secIndex]?.section.title ?? '';

    for (const sec of parsed) {
      for (const sent of sec.sentences) {
        if (!isBetween(sec.index, sent.s, fromPos, untilPos)) continue;
        const narr = narrationForSentence(sent, sec);
        if (!narr.trim()) continue;
        if (!containsAnyWholeWordCaseSensitive(narr, names)) continue;

        const m = re.exec(narr);
        if (!m) continue;
        const before = narr.slice(0, m.index);
        if (NEGATION_BEFORE_RE.test(before)) continue;

        flags.push({
          id: `injury_${mark.id}_${sec.section.id}_${sent.s}`,
          kind: 'injury',
          key: `${mark.who || mark.name}:${mark.part}`,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
          title: `${mark.name}'s ${mark.part} was marked hurt`,
          detail: `${mark.name}'s ${mark.part} was hurt in ${fromSecTitle}. Is "${m[0]}" meant here?`,
          basis: {
            rule: 'injury/1',
            covenant: covenant ? [makeCovenantRef(covenant)] : undefined,
          },
        });
      }
    }
  }

  return { flags, lost };
}

/**
 * 1.7 Objects: checks lost/given objects between `from` and `until`, plus forbiddenWords anywhere.
 */
export function checkObjects(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  objects: ObjectMark[],
): { flags: Flag[]; lost: LostAnchor[] } {
  const flags: Flag[] = [];
  const lost: LostAnchor[] = [];

  for (const mark of objects) {
    const { names, covenant } = buildTargetNames(mark.who, mark.whoName, characters);
    const words = (mark.words ?? []).map((w) => w.trim()).filter(Boolean);
    const forbidden = (mark.forbiddenWords ?? []).map((w) => w.trim()).filter(Boolean);

    // Forbidden words checked anywhere in the book
    if (forbidden.length > 0) {
      const forbRes = forbidden.map((w) => ({
        word: w,
        re: new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w)}(?![\\p{L}\\p{N}_])`, 'iu'),
      }));
      for (const sec of parsed) {
        for (const sent of sec.sentences) {
          for (const f of forbRes) {
            const m = f.re.exec(sent.clean);
            if (!m) continue;
            flags.push({
              id: `object_forb_${mark.id}_${sec.section.id}_${sent.s}_${f.word.toLowerCase()}`,
              kind: 'object',
              key: `${mark.id}:forbidden:${f.word.toLowerCase()}`,
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
              title: `"${f.word}" used for ${mark.name}`,
              detail: `You noted that ${mark.name} should never be called "${f.word}". Is that meant?`,
              basis: {
                rule: 'object/1',
                covenant: covenant ? [makeCovenantRef(covenant)] : undefined,
              },
            });
            break;
          }
        }
      }
    }

    const fromPos = resolveAnchor(mark.from, parsed);
    if (!fromPos) {
      lost.push({
        markKind: 'object',
        markId: mark.id,
        label: mark.name,
        sec: mark.from.sec,
        quote: mark.from.quote,
      });
      continue;
    }
    let untilPos: ResolvedAnchor | null = null;
    if (mark.until) {
      untilPos = resolveAnchor(mark.until, parsed);
      if (!untilPos) {
        lost.push({
          markKind: 'object',
          markId: mark.id,
          label: `${mark.name} (returned)`,
          sec: mark.until.sec,
          quote: mark.until.quote,
        });
      }
    }

    if (names.length === 0 || words.length === 0) continue;

    const wordRes = words.map(
      (w) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w)}(?![\\p{L}\\p{N}_])`, 'iu'),
    );
    const fromSecTitle = parsed[fromPos.secIndex]?.section.title ?? '';

    for (const sec of parsed) {
      for (const sent of sec.sentences) {
        if (!isBetween(sec.index, sent.s, fromPos, untilPos)) continue;
        const narr = narrationForSentence(sent, sec);
        if (!narr.trim()) continue;
        if (!containsAnyWholeWordCaseSensitive(narr, names)) continue;

        // Check clause-by-clause so the verb and the object's word sit in the same clause
        const clauses = narr.split(/[;—–]|,\s+(?=(?:and|but|while|though|yet|so)\b)/i);
        let hitVerb: string | null = null;
        for (const clause of clauses) {
          if (!wordRes.some((r) => r.test(clause))) continue;
          OBJECT_VERB_RE.lastIndex = 0;
          let vm: RegExpExecArray | null;
          while ((vm = OBJECT_VERB_RE.exec(clause)) !== null) {
            const before = clause.slice(0, vm.index);
            if (NEGATION_BEFORE_RE.test(before)) continue;
            hitVerb = vm[0];
            break;
          }
          if (hitVerb) break;
        }
        if (!hitVerb) continue;

        flags.push({
          id: `object_${mark.id}_${sec.section.id}_${sent.s}`,
          kind: 'object',
          key: `${mark.id}:${mark.who || mark.whoName}`,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
          title: `${mark.whoName} has ${mark.name} again`,
          detail: `${mark.whoName} gave away or lost ${mark.name} in ${fromSecTitle}. Is that meant?`,
          basis: {
            rule: 'object/1',
            covenant: covenant ? [makeCovenantRef(covenant)] : undefined,
          },
        });
      }
    }
  }

  return { flags, lost };
}

/**
 * 1.13 Someone who is gone: writer-marked departure or death, never auto-detected.
 */
export function checkGone(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  goneMarks: GoneMark[],
): { flags: Flag[]; lost: LostAnchor[] } {
  const flags: Flag[] = [];
  const lost: LostAnchor[] = [];

  for (const mark of goneMarks) {
    const fromPos = resolveAnchor(mark.from, parsed);
    if (!fromPos) {
      lost.push({
        markKind: 'gone',
        markId: mark.id,
        label: mark.name,
        sec: mark.from.sec,
        quote: mark.from.quote,
      });
      continue;
    }
    let untilPos: ResolvedAnchor | null = null;
    if (mark.until) {
      untilPos = resolveAnchor(mark.until, parsed);
      if (!untilPos) {
        lost.push({
          markKind: 'gone',
          markId: mark.id,
          label: `${mark.name} (returns)`,
          sec: mark.until.sec,
          quote: mark.until.quote,
        });
      }
    }

    const { names, covenant } = buildTargetNames(mark.who, mark.name, characters);
    if (names.length === 0) continue;

    const actionAfterNameRe = new RegExp(
      `^\\s*(?:,[^,]{1,40},\\s*)?(?:still\\s+|slowly\\s+|quietly\\s+|quickly\\s+|suddenly\\s+|gently\\s+|barely\\s+|almost\\s+|just\\s+|nevertheless\\s+)?(?:${ACTIVE_ACTION_VERBS})\\b`,
      'i',
    );
    const speechBeforeNameRe = new RegExp(
      `(?:${SPEECH_VERBS_RE.source})\\s+$`,
      'i',
    );
    const fromSecTitle = parsed[fromPos.secIndex]?.section.title ?? '';

    for (const sec of parsed) {
      // Cache whether each scene's first prose block holds flashback/memory markers
      const sceneFlashback = new Map<number, boolean>();
      for (const sc of sec.scenes) {
        const firstProse = sc.blocks.find(
          (b) => !b.isHeading && !b.isContainerMeta && b.clean.trim().length > 0,
        );
        sceneFlashback.set(sc.index, Boolean(firstProse && FLASHBACK_RE.test(firstProse.clean)));
      }

      for (const sent of sec.sentences) {
        if (!isBetween(sec.index, sent.s, fromPos, untilPos)) continue;
        if (sceneFlashback.get(sent.sceneIndex)) continue;

        const narr = narrationForSentence(sent, sec);
        if (!narr.trim()) continue;
        if (FLASHBACK_RE.test(sent.clean)) continue;
        if (WOULD_HAVE_RE.test(narr)) continue;

        const positions = findNamePositions(narr, names);
        if (positions.length === 0) continue;

        let actedOrSpoke = false;
        for (const pos of positions) {
          const after = narr.slice(pos.e);
          const before = narr.slice(0, pos.s);

          // Skip possessive ("Tomas's coat")
          if (/^['’]s\b/.test(after)) continue;
          // Skip pluperfect ("Tomas had said")
          if (/^\s+had\b/i.test(after) && HAD_PAST_RE.test(`had ${after.replace(/^\s+had\s+/i, '')}`)) {
            continue;
          }
          // Skip negated/hypothetical subject ("if Tomas walked", "Tomas would have")
          if (/^\s+(?:would|could|might|should)\b/i.test(after)) continue;
          if (/\b(?:if|though|as\s+if|like|than|of|about|for|to|with|from|without|missed|remembered|buried|mourned)\s+$/i.test(before)) {
            continue;
          }

          if (actionAfterNameRe.test(after)) {
            actedOrSpoke = true;
            break;
          }
          // Inverted speech tag: `"Wait," said Tomas.`
          if (speechBeforeNameRe.test(before) && sent.raw.length > narr.trim().length) {
            actedOrSpoke = true;
            break;
          }
        }

        if (!actedOrSpoke) continue;

        flags.push({
          id: `gone_${mark.id}_${sec.section.id}_${sent.s}`,
          kind: 'gone',
          key: mark.who || mark.name,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
          title: `${mark.name} acts after leaving the story`,
          detail: `You marked ${mark.name} gone in ${fromSecTitle}. Is this a memory, or meant to happen now?`,
          basis: {
            rule: 'gone/1',
            covenant: covenant ? [makeCovenantRef(covenant)] : undefined,
          },
        });
      }
    }
  }

  return { flags, lost };
}

/**
 * 1.8 Body beats: small physical beats with a person as subject in narration.
 * Flag one that occurs > 5 times within a 5,000-word window, on its latest occurrence.
 */
export function checkBeats(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
): Flag[] {
  const flags: Flag[] = [];
  const pronouns = '(?:he|she|they|i|we|you)';
  const covNames = characters
    .flatMap((c) => [c.name, ...(c.aliases ?? [])])
    .map((n) => n.trim())
    .filter(Boolean)
    .map(escapeRegExp);

  const subjectPattern = covNames.length
    ? `(?:\\b${pronouns}\\b|\\b(?:${covNames.join('|')})\\b|\\b[A-Z][a-z]{2,}\\b)`
    : `(?:\\b${pronouns}\\b|\\b[A-Z][a-z]{2,}\\b)`;

  const subjectBeforeRe = new RegExp(
    `${subjectPattern}(?:\\s+(?:only|just|slowly|quietly|quickly|briefly|almost|barely|softly|sharply|suddenly|deeply|heavily|lightly|slightly|merely|still|then|also|again))?\\s+$`,
    'i',
  );

  interface BeatHit {
    wordPos: number;
    sec: ParsedSection;
    sent: SentenceInfo;
    label: string;
  }

  const hitsByBeat = new Map<string, BeatHit[]>();

  for (const sec of parsed) {
    let wordsBeforeSentence = sec.wordOffsetStart;
    for (const sent of sec.sentences) {
      const narr = narrationForSentence(sent, sec);
      const sentWords = countWords(sent.clean);
      if (narr.trim()) {
        for (const bp of BEAT_PATTERNS) {
          bp.re.lastIndex = 0;
          let m: RegExpExecArray | null;
          while ((m = bp.re.exec(narr)) !== null) {
            const before = narr.slice(Math.max(0, m.index - 45), m.index);
            if (!subjectBeforeRe.test(before)) continue;
            // Avoid non-person false subjects like "The", "This", "That", "It", "There"
            const subjWordMatch = /([A-Za-z]+)(?:\s+[a-z]+)?\s+$/.exec(before);
            if (subjWordMatch) {
              const sw = subjWordMatch[1].toLowerCase();
              if (
                sw === 'the' ||
                sw === 'this' ||
                sw === 'that' ||
                sw === 'it' ||
                sw === 'there' ||
                sw === 'and' ||
                sw === 'but' ||
                sw === 'when' ||
                sw === 'while' ||
                sw === 'after' ||
                sw === 'before'
              ) {
                continue;
              }
            }
            const arr = hitsByBeat.get(bp.key) ?? [];
            arr.push({
              wordPos: wordsBeforeSentence,
              sec,
              sent,
              label: bp.label,
            });
            hitsByBeat.set(bp.key, arr);
            break;
          }
        }
      }
      wordsBeforeSentence += sentWords;
    }
  }

  for (const [beatKey, hits] of hitsByBeat.entries()) {
    if (hits.length <= 5) continue;
    // Find latest window of 5,000 words with count > 5
    let bestCount = 0;
    let latestHit: BeatHit | null = null;
    for (let i = 0; i < hits.length; i++) {
      let j = i;
      while (j >= 0 && hits[i].wordPos - hits[j].wordPos <= 5000) {
        j--;
      }
      const windowCount = i - j;
      if (windowCount > 5) {
        bestCount = windowCount;
        latestHit = hits[i];
      }
    }
    if (!latestHit) continue;

    flags.push({
      id: `beat_${beatKey}_${latestHit.sec.section.id}_${latestHit.sent.s}`,
      kind: 'beat',
      key: beatKey,
      sec: latestHit.sec.section.id,
      secTitle: latestHit.sec.section.title,
      s: latestHit.sent.s,
      e: latestHit.sent.e,
      quote: latestHit.sent.raw,
      title: `"${latestHit.label}" returns ${bestCount} times`,
      detail: `Characters ${latestHit.label} ${bestCount} times in 5,000 words. Worth varying?`,
      basis: { rule: 'beat/1' },
      meta: { count: bestCount },
    });
  }

  return flags;
}

/**
 * Checks whether a single sentence opens on weather, sky, or light
 * where the weather word is the subject or follows "it was".
 */
export function isWeatherOpeningSentence(sentence: string): boolean {
  const s = sentence.trim();
  if (!s) return false;
  // Do not count quoted speech openings
  if (/^[“"‘']/.test(s)) return false;

  const lower = s.toLowerCase();

  // Pattern 1: "It was raining / cold / a grey morning..."
  const itWasRe = new RegExp(
    `^it\\s+was\\s+(?:still\\s+|already\\s+|getting\\s+|growing\\s+)?(?:${WEATHER_IT_WAS_WORDS.map(escapeRegExp).join('|')})\\b`,
    'i',
  );
  if (itWasRe.test(lower)) return true;

  // Pattern 2: Weather word as the opening subject ("The rain fell...", "Cold wind blew...", "Sunlight slanted...", "Grey clouds gathered...")
  const subjRe = new RegExp(
    `^(?:(?:the|a|an|this|that|heavy|light|cold|warm|pale|grey|gray|winter|autumn|summer|spring|morning|evening|late|early|thin|thick|wet|dry|bitter|soft|harsh|bright|dark|low|high|steady|fierce|weak|faint|silver|golden)\\s+){0,3}(?:${WEATHER_SUBJECT_WORDS.map(escapeRegExp).join('|')})\\b`,
    'i',
  );
  const m = subjRe.exec(lower);
  if (!m) return false;

  // Verify it is actually the subject (followed by a verb or modal, not "The rain coat" or "The sun room" or preposition only)
  const after = lower.slice(m[0].length).trimStart();
  if (
    /^(?:was|were|had|fell|beat|poured|drifted|blew|howled|swept|crept|hung|settled|slanted|streamed|spilled|broke|faded|lifted|cleared|darkened|gathered|rolled|covered|filled|turned|dropped|rose|shone|glared|blazed|lay|sat|clung|pressed|lashed|tapped|drummed|rattled|whipped|cut|stung|melted|froze|came|went|began|kept|continued|stopped|seemed|looked|felt|grew|remained|stayed|stretched|glowed|gleamed|flickered|dimmed|thickened|thinned)\b/i.test(
      after,
    )
  ) {
    return true;
  }
  return false;
}

/**
 * 1.9 Scene openings: 3 or more consecutive scenes opening on weather/sky/light -> flag on the 3rd.
 */
export function checkWeatherOpenings(parsed: ParsedSection[]): Flag[] {
  const flags: Flag[] = [];
  let streak = 0;

  for (const sec of parsed) {
    for (const sc of sec.scenes) {
      const firstSent = sec.sentences.find((st) => st.sceneIndex === sc.index);
      if (!firstSent) continue;

      if (isWeatherOpeningSentence(firstSent.clean)) {
        streak += 1;
        if (streak === 3) {
          flags.push({
            id: `opening_${sec.section.id}_${firstSent.s}`,
            kind: 'opening',
            key: `weather:${sec.section.id}:${firstSent.s}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: firstSent.s,
            e: firstSent.e,
            quote: firstSent.raw,
            title: 'Three scenes in a row open on weather or light',
            detail: 'This is the third straight scene whose opening sentence sets the weather, sky, or light. Is that meant?',
            basis: { rule: 'opening/1' },
          });
        }
      } else {
        streak = 0;
      }
    }
  }

  return flags;
}

/**
 * 1.10 Pacing counts: per-scene words, dialogue share (insDialogueText), and scene-card tags.
 * Never raises a flag.
 */
export function computePacingCounts(parsed: ParsedSection[]): PacingRow[] {
  const rows: PacingRow[] = [];

  for (const sec of parsed) {
    const cards = sec.section.sceneCards ?? [];
    for (const sc of sec.scenes) {
      const words = countWords(sc.clean);
      const dialogueWords = countWords(insDialogueText(sc.raw));
      const dialogueShare = words > 0 ? Math.min(1, dialogueWords / words) : 0;

      // Match scene-card tags by `at` position falling inside (or nearest at) this scene
      const tags: string[] = [];
      for (const card of cards) {
        if (!Array.isArray(card.tags) || card.tags.length === 0) continue;
        const at = typeof card.at === 'number' ? card.at : 0;
        const matches =
          (at >= sc.s && at <= sc.e) ||
          (sc.index === 0 && at < sc.s);
        if (matches) {
          for (const t of card.tags) {
            if (t && !tags.includes(t)) tags.push(t);
          }
        }
      }

      const sceneSents = sec.sentences.filter((st) => st.sceneIndex === sc.index);
      const sentLens = sceneSents.map((st) => countWords(st.clean)).filter((n) => n > 0);
      const sentenceCount = sentLens.length;
      let avgSentenceWords = 0;
      let minSentenceWords = 0;
      let maxSentenceWords = 0;
      let sentenceLengthStdDev = 0;
      if (sentenceCount > 0) {
        const sum = sentLens.reduce((a, b) => a + b, 0);
        avgSentenceWords = Math.round((sum / sentenceCount) * 10) / 10;
        minSentenceWords = Math.min(...sentLens);
        maxSentenceWords = Math.max(...sentLens);
        const variance =
          sentLens.reduce((acc, n) => acc + (n - avgSentenceWords) ** 2, 0) / sentenceCount;
        sentenceLengthStdDev = Math.round(Math.sqrt(variance) * 10) / 10;
      }

      rows.push({
        sec: sec.section.id,
        secTitle: sec.section.title,
        sceneNumber: sc.index + 1,
        at: sc.s,
        words,
        dialogueWords,
        dialogueShare,
        tags,
        sentenceCount,
        avgSentenceWords,
        minSentenceWords,
        maxSentenceWords,
        sentenceLengthStdDev,
        isLongRun: words > 4500,
      });
    }
  }

  return rows;
}

/**
 * 1.11 Leftovers: bracketed author notes and planning/cast-sheet lines still in text.
 */
export function checkLeftovers(parsed: ParsedSection[]): Flag[] {
  const flags: Flag[] = [];
  const bracketRe = /\[\s*(?:TK\b[^\]]*|TODO\b[^\]]*|TBD\b[^\]]*|INSERT\b[^\]]*|author\s+note\s*:[^\]]*|note\s*:[^\]]*)\]/gi;
  const labelRe = /^(Timeline|Continuity|Backstory|Canon)\s*:/;
  const castSheetRe = /^[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?,\s+\d{1,3}\s*[—–-]\s+\S+/;

  for (const sec of parsed) {
    for (const block of sec.blocks) {
      if (block.isHeading || block.isSceneBreak || block.isContainerMeta) continue;
      if (block.containerKind === 'note' || block.containerKind === 'signature') continue;

      const trimmed = block.raw.trim();
      const lead = block.raw.length - block.raw.trimStart().length;

      // 1. Planning label at paragraph start
      const lm = labelRe.exec(trimmed);
      if (lm) {
        flags.push({
          id: `leftover_label_${sec.section.id}_${block.s}`,
          kind: 'leftover',
          key: `label:${lm[1].toLowerCase()}`,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: block.s + lead,
          e: block.e,
          quote: trimmed,
          title: `Draft note "${lm[1]}:" left in text`,
          detail: 'This paragraph opens like a planning note. Should it stay in the chapter?',
          basis: { rule: 'leftover/1' },
        });
        continue;
      }

      // 2. Cast-sheet line shaped "Name, 35 — role"
      if (castSheetRe.test(trimmed) && !/[“"]/.test(trimmed)) {
        flags.push({
          id: `leftover_cast_${sec.section.id}_${block.s}`,
          kind: 'leftover',
          key: `cast:${trimmed.slice(0, 24).toLowerCase()}`,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: block.s + lead,
          e: block.e,
          quote: trimmed,
          title: 'Cast-sheet line left in text',
          detail: 'This line looks like a character note ("Name, age — role") still inside the prose.',
          basis: { rule: 'leftover/1' },
        });
        continue;
      }

      // 3. Bracketed placeholders [TK], [TODO ...], [TBD], [INSERT ...], [author note: ...], [note: ...]
      bracketRe.lastIndex = 0;
      let bm: RegExpExecArray | null;
      while ((bm = bracketRe.exec(block.raw)) !== null) {
        const s = block.s + bm.index;
        const e = s + bm[0].length;
        const sent = sec.sentences.find((st) => s >= st.s && s < st.e);
        flags.push({
          id: `leftover_br_${sec.section.id}_${s}`,
          kind: 'leftover',
          key: `bracket:${bm[0].toLowerCase().slice(0, 24)}`,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent ? sent.s : s,
          e: sent ? sent.e : e,
          quote: sent ? sent.raw : bm[0],
          title: `Placeholder ${bm[0].slice(0, 32)} left in text`,
          detail: 'A bracketed drafting note is still in the chapter.',
          basis: { rule: 'leftover/1' },
        });
      }
    }
  }

  return flags;
}

/**
 * 1.12 Doubled passages: two paragraphs within 8 of each other, each >85 chars and >12 distinct
 * words >= 5 letters, sharing >48% of those words. Skips verse, letter, and refrain blocks.
 */
export function checkDoubledPassages(parsed: ParsedSection[]): Flag[] {
  const flags: Flag[] = [];
  const skipContainers = new Set(['verse', 'letter', 'refrain', 'note', 'signature']);

  for (const sec of parsed) {
    const proseBlocks: Array<{ block: BlockInfo; longWords: Set<string>; cleanTrim: string }> = [];

    for (const block of sec.blocks) {
      if (block.isHeading || block.isSceneBreak || block.isContainerMeta) continue;
      if (block.containerKind && skipContainers.has(block.containerKind)) continue;
      const cleanTrim = block.clean.trim();
      const tokens = tokenizeWords(cleanTrim);
      const longWords = new Set<string>();
      for (const tok of tokens) {
        if (tok.lower.length >= 5) longWords.add(tok.lower);
      }
      proseBlocks.push({ block, longWords, cleanTrim });
    }

    const flaggedIndices = new Set<number>();

    for (let i = 0; i < proseBlocks.length; i++) {
      const a = proseBlocks[i];
      if (a.cleanTrim.length <= 85 || a.longWords.size <= 12) continue;

      const limit = Math.min(proseBlocks.length - 1, i + 8);
      for (let j = i + 1; j <= limit; j++) {
        if (flaggedIndices.has(j)) continue;
        const b = proseBlocks[j];
        if (b.cleanTrim.length <= 85 || b.longWords.size <= 12) continue;

        let shared = 0;
        for (const w of a.longWords) {
          if (b.longWords.has(w)) shared++;
        }
        const union = a.longWords.size + b.longWords.size - shared;
        const overlap = union > 0 ? shared / union : 0;

        if (overlap > 0.48) {
          flaggedIndices.add(j);
          const pct = Math.round(overlap * 100);
          flags.push({
            id: `doubled_${sec.section.id}_${b.block.s}`,
            kind: 'doubled',
            key: `doubled:${sec.section.id}:${b.block.s}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: b.block.s,
            e: b.block.e,
            quote: b.block.raw.trim(),
            title: 'This passage looks repeated nearby',
            detail: `Two paragraphs ${j - i} apart share ${pct}% of their longer words. An accidental paste or older draft?`,
            basis: { rule: 'doubled/1' },
          });
        }
      }
    }
  }

  return flags;
}

/**
 * 1.14 Meeting twice: two Covenant characters stand in the same sentence as "had never met",
 * "introduced himself/herself/themselves to", or "shook hands for the first time",
 * and BOTH already acted or spoke in one earlier scene.
 */
export function checkMeetingTwice(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
): Flag[] {
  if (characters.length < 2) return [];
  const flags: Flag[] = [];

  const firstMeetingRe = /\b(?:had\s+never\s+met|introduced\s+(?:himself|herself|themselves)\s+to|shook\s+hands\s+for\s+the\s+first\s+time)\b/i;
  const activeRe = new RegExp(`\\b(?:${ACTIVE_ACTION_VERBS}|${SPEECH_VERBS_RE.source.slice(2, -2)})\\b`, 'i');

  // Track scenes where pairs of characters both acted or spoke
  const actedTogetherBefore = new Map<string, string>(); // "idA::idB" -> first chapter title

  const pairKey = (a: string, b: string) => (a < b ? `${a}::${b}` : `${b}::${a}`);
  const matchEntries: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));

  for (const sec of parsed) {
    for (const sc of sec.scenes) {
      const sceneSents = sec.sentences.filter((st) => st.sceneIndex === sc.index);

      // First check sentences in this scene against earlier scenes
      for (const sent of sceneSents) {
        if (!firstMeetingRe.test(sent.clean)) continue;
        const mentions = findCharacterMentions(sent.clean, matchEntries);
        const uniqueIds = Array.from(new Set(mentions.map((m) => m.entry.id)));
        if (uniqueIds.length < 2) continue;

        for (let i = 0; i < uniqueIds.length; i++) {
          for (let j = i + 1; j < uniqueIds.length; j++) {
            const pk = pairKey(uniqueIds[i], uniqueIds[j]);
            const earlierWhere = actedTogetherBefore.get(pk);
            if (!earlierWhere) continue;

            const charA = characters.find((c) => c.id === uniqueIds[i])!;
            const charB = characters.find((c) => c.id === uniqueIds[j])!;

            flags.push({
              id: `met_${pk}_${sec.section.id}_${sent.s}`,
              kind: 'met',
              key: pk,
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
              title: `${charA.name} and ${charB.name} met earlier`,
              detail: `Both ${charA.name} and ${charB.name} already acted or spoke in the same scene in ${earlierWhere}. Is this first meeting meant?`,
              basis: {
                rule: 'met/1',
                covenant: [makeCovenantRef(charA), makeCovenantRef(charB)],
              },
            });
          }
        }
      }

      // Now record which characters acted or spoke in this scene for later scenes
      const activeInScene = new Set<string>();
      for (const sent of sceneSents) {
        const narr = narrationForSentence(sent, sec);
        if (!narr.trim()) continue;
        if (!activeRe.test(narr)) continue;
        const mentions = findCharacterMentions(narr, matchEntries);
        for (const m of mentions) {
          const after = narr.slice(m.e);
          const before = narr.slice(0, m.s);
          if (/^['’]s\b/.test(after)) continue;
          if (
            new RegExp(
              `^(?:\\s*,[^,]{1,40},)?\\s+(?:(?:with|in|of|from)\\s+(?:\\w+\\s+){1,4}|\\w+\\s+)?(?:${ACTIVE_ACTION_VERBS})\\b`,
              'i',
            ).test(after) ||
            (SPEECH_VERBS_RE.test(before.slice(-30)) && sent.raw.length > narr.trim().length)
          ) {
            activeInScene.add(m.entry.id);
          }
        }
      }

      const ids = Array.from(activeInScene);
      for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) {
          const pk = pairKey(ids[i], ids[j]);
          if (!actedTogetherBefore.has(pk)) {
            actedTogetherBefore.set(pk, sec.section.title);
          }
        }
      }
    }
  }

  return flags;
}

function parseStandaloneDateLine(line: string): { year: number; month: number; day: number; label: string } | null {
  const s = line.trim().replace(/[.,;]+$/, '');
  if (!s || s.length > 48) return null;

  // Format A: "14 October 1923" or "14th October 1923"
  let m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]+),?\s+(\d{4})$/.exec(s);
  if (m) {
    const day = Number(m[1]);
    const month = MONTHS[m[2].toLowerCase()];
    const year = Number(m[3]);
    if (month && day >= 1 && day <= 31) {
      return { year, month, day, label: s };
    }
  }

  // Format B: "October 14, 1923" or "October 14th, 1923"
  m = /^([A-Za-z]+)\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/.exec(s);
  if (m) {
    const month = MONTHS[m[1].toLowerCase()];
    const day = Number(m[2]);
    const year = Number(m[3]);
    if (month && day >= 1 && day <= 31) {
      return { year, month, day, label: s };
    }
  }

  return null;
}

function dateValue(d: { year: number; month: number; day: number }): number {
  return d.year * 10000 + d.month * 100 + d.day;
}

/**
 * 1.15 The clock:
 * (1) A chapter opening on a standalone date line earlier than the chapter before it.
 * (2) Within one scene, night has fallen and later it is noon or the sun is high, with no new-day/flashback words between.
 */
export function checkClock(parsed: ParsedSection[]): Flag[] {
  const flags: Flag[] = [];

  // Check 1: Chapter-opening date lines
  let prevDate: {
    val: number;
    label: string;
    sec: string;
    secTitle: string;
    s: number;
    e: number;
    quote: string;
  } | null = null;
  for (const sec of parsed) {
    const firstBlock = sec.blocks.find(
      (b) => !b.isHeading && !b.isSceneBreak && !b.isContainerMeta && b.clean.trim().length > 0,
    );
    if (!firstBlock) {
      prevDate = null;
      continue;
    }
    const parsedDate = parseStandaloneDateLine(firstBlock.clean);
    if (!parsedDate) {
      prevDate = null;
      continue;
    }
    const val = dateValue(parsedDate);
    if (prevDate && val < prevDate.val) {
      flags.push({
        id: `clock_date_${sec.section.id}_${firstBlock.s}`,
        kind: 'clock',
        key: `date:${sec.section.id}`,
        sec: sec.section.id,
        secTitle: sec.section.title,
        s: firstBlock.s,
        e: firstBlock.e,
        quote: firstBlock.raw.trim(),
        title: `Date "${parsedDate.label}" is earlier than the previous chapter`,
        detail: `${prevDate.secTitle} opened on ${prevDate.label}. Is the clock meant to step back here?`,
        basis: { rule: 'clock/1' },
        secondPassage: {
          sec: prevDate.sec,
          secTitle: prevDate.secTitle,
          s: prevDate.s,
          e: prevDate.e,
          quote: prevDate.quote,
        },
        confidence: 'rule-match',
      });
    }
    prevDate = {
      val,
      label: parsedDate.label,
      sec: sec.section.id,
      secTitle: sec.section.title,
      s: firstBlock.s,
      e: firstBlock.e,
      quote: firstBlock.raw.trim(),
    };
  }

  // Check 2: Night has fallen -> later noon / sun is high inside one scene
  const nightFallenRe = /\b(?:night\s+(?:had\s+)?fallen|night\s+fell|darkness\s+(?:had\s+)?fallen|after\s+midnight|past\s+midnight|at\s+midnight|it\s+was\s+midnight|deep\s+in\s+the\s+night|late\s+at\s+night)\b/i;
  const noonHighRe = /\b(?:at\s+noon|high\s+noon|it\s+was\s+noon|by\s+noon|midday\s+sun|at\s+midday|the\s+sun\s+was\s+high|sun\s+high\s+overhead|the\s+high\s+sun|bright\s+sunlight|sunlight\s+streamed)\b/i;
  const dayResetRe = /\b(?:next\s+morning|the\s+next\s+day|following\s+morning|following\s+day|by\s+morning|at\s+dawn|dawn\s+broke|sunrise|woke|awoke|slept|hours\s+later|the\s+morning\s+after|yesterday|remembered|memory|flashback|earlier\s+that\s+day|the\s+day\s+before)\b/i;
  const simileGuardRe = /\b(?:like\s+midnight|dark\s+as\s+midnight|black\s+as\s+midnight|like\s+noon|bright\s+as\s+noon)\b/i;

  for (const sec of parsed) {
    for (const sc of sec.scenes) {
      const sceneSents = sec.sentences.filter((st) => st.sceneIndex === sc.index);
      let nightSent: SentenceInfo | null = null;
      for (let i = 0; i < sceneSents.length; i++) {
        const sent = sceneSents[i];
        const narr = narrationForSentence(sent, sec);
        if (!narr.trim() || simileGuardRe.test(narr)) continue;

        // Same-sentence contradiction ("at midnight ... bright sunlight")
        if (nightFallenRe.test(narr) && noonHighRe.test(narr) && !dayResetRe.test(narr)) {
          flags.push({
            id: `clock_light_${sec.section.id}_${sent.s}`,
            kind: 'clock',
            key: `night-noon:${sec.section.id}:${sc.index}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent.s,
            e: sent.e,
            quote: sent.raw,
            title: 'Stated time of night and daylight disagree',
            detail: 'This passage states both nightfall/midnight and bright daylight or noon. Is that meant?',
            basis: { rule: 'clock/2' },
            confidence: 'rule-match',
          });
          break;
        }

        if (!nightSent) {
          if (nightFallenRe.test(narr)) {
            nightSent = sent;
          }
        } else {
          if (dayResetRe.test(narr)) {
            nightSent = null;
            continue;
          }
          if (noonHighRe.test(narr)) {
            flags.push({
              id: `clock_noon_${sec.section.id}_${sent.s}`,
              kind: 'clock',
              key: `night-noon:${sec.section.id}:${sc.index}`,
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
              title: 'Noon after nightfall in the same scene',
              detail: 'Night had already fallen earlier in this scene, with no new day noted between. Is a scene break missing?',
              basis: { rule: 'clock/1' },
              secondPassage: {
                sec: sec.section.id,
                secTitle: sec.section.title,
                s: nightSent.s,
                e: nightSent.e,
                quote: nightSent.raw,
              },
              confidence: 'rule-match',
            });
            break;
          }
        }
      }
    }
  }

  return flags;
}

/**
 * 1.16 Same description again: the same trait (eye colour, hair, height, scar, age in years)
 * set directly beside the same Covenant character's name in 3 or more chapters. Flag on latest.
 */
export function checkRepeatedDescriptions(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
): Flag[] {
  if (characters.length === 0) return [];
  const flags: Flag[] = [];

  const traitMatchers: Array<{ traitKind: string; re: RegExp }> = [
    {
      traitKind: 'eyes',
      re: /\b(blue|green|brown|grey|gray|hazel|amber|black|dark|pale|violet|golden)\s+eyes\b/i,
    },
    {
      traitKind: 'hair',
      re: /\b(black|brown|blonde|blond|red|auburn|silver|grey|gray|white|dark|copper|golden|curly|braided|cropped)\s+hair\b/i,
    },
    {
      traitKind: 'height',
      re: /\b(six\s+feet\s+tall|five\s+feet\s+tall|tall\s+and\s+\w+|short\s+and\s+\w+|unusually\s+tall|head\s+taller)\b/i,
    },
    {
      traitKind: 'scar',
      re: /\b((?:jagged|pale|white|old|thin|silver|curved|long|deep)\s+scar|scar\s+(?:across|over|on|along)\s+(?:his|her|their)\s+\w+)\b/i,
    },
    {
      traitKind: 'age',
      re: /\b(\d{1,2}\s+years\s+old|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty)(?:-\w+)?\s+years\s+old)\b/i,
    },
  ];

  interface TraitHit {
    secIndex: number;
    sec: ParsedSection;
    sent: SentenceInfo;
    phrase: string;
    character: CovenantCharacter;
  }

  const hitsByKey = new Map<string, TraitHit[]>();

  for (const char of characters) {
    const names = [char.name, ...(char.aliases ?? [])]
      .map((n) => n.trim())
      .filter(Boolean);
    if (names.length === 0) continue;

    for (const sec of parsed) {
      // Only count at most one hit per trait per chapter
      const seenInChapter = new Set<string>();
      for (const sent of sec.sentences) {
        const narr = narrationForSentence(sent, sec);
        if (!narr.trim()) continue;
        const positions = findNamePositions(narr, names);
        if (positions.length === 0) continue;

        for (const tm of traitMatchers) {
          const m = tm.re.exec(narr);
          if (!m) continue;
          const tStart = m.index;
          const tEnd = tStart + m[0].length;
          // Must sit directly beside the character's name (within 35 characters)
          const beside = positions.some(
            (p) =>
              (tStart >= p.e && tStart - p.e <= 35) ||
              (p.s >= tEnd && p.s - tEnd <= 35),
          );
          if (!beside) continue;

          const normPhrase = m[0].toLowerCase().replace(/\s+/g, ' ');
          const key = `${char.id}:${tm.traitKind}:${normPhrase}`;
          if (seenInChapter.has(key)) continue;
          seenInChapter.add(key);

          const arr = hitsByKey.get(key) ?? [];
          arr.push({
            secIndex: sec.index,
            sec,
            sent,
            phrase: m[0],
            character: char,
          });
          hitsByKey.set(key, arr);
        }
      }
    }
  }

  for (const [key, hits] of hitsByKey.entries()) {
    if (hits.length < 3) continue;
    const latest = hits[hits.length - 1];
    flags.push({
      id: `described_${key}_${latest.sec.section.id}_${latest.sent.s}`,
      kind: 'described',
      key,
      sec: latest.sec.section.id,
      secTitle: latest.sec.section.title,
      s: latest.sent.s,
      e: latest.sent.e,
      quote: latest.sent.raw,
      title: `"${latest.phrase}" appears for ${latest.character.name} in ${hits.length} chapters`,
      detail: `You already described ${latest.character.name}'s ${latest.phrase} in ${hits.length - 1} earlier chapters. Needed again here?`,
      basis: {
        rule: 'described/1',
        covenant: [makeCovenantRef(latest.character)],
      },
      meta: { chapters: hits.length },
    });
  }

  return flags;
}

/**
 * 1.17 Who is where: table of Covenant characters against chapters with mention counts.
 * Never raises a flag.
 */
export function computePresenceCounts(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
): PresenceRow[] {
  const matchEntries: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));

  const counts = new Map<string, { bySection: Record<string, number>; total: number }>();
  for (const c of characters) {
    counts.set(c.id, { bySection: {}, total: 0 });
  }

  for (const sec of parsed) {
    const mentions = findCharacterMentions(sec.clean, matchEntries);
    for (const m of mentions) {
      const rec = counts.get(m.entry.id);
      if (!rec) continue;
      rec.bySection[sec.section.id] = (rec.bySection[sec.section.id] ?? 0) + 1;
      rec.total += 1;
    }
  }

  return characters.map((c) => {
    const rec = counts.get(c.id) ?? { bySection: {}, total: 0 };
    return {
      who: c.id,
      name: c.name,
      bySection: rec.bySection,
      total: rec.total,
    };
  });
}

/**
 * Helper used by both rules.ts (Part 1.6 voice notes) and engine.ts (Part 2):
 * extracts the attributed speaker around a speech span from narration.
 */
export function findNamedSpeakerNearSpeech(
  speech: SpeechSpan,
  block: BlockInfo,
  characters: CovenantCharacter[],
  extraNames: string[] = [],
): { who: string; name: string; covenant?: CovenantCharacter } | null {
  // Check narration right after or right before the quote in the same paragraph
  const relStart = speech.s - block.s;
  const relEnd = speech.e - block.s;
  const after = block.clean.slice(relEnd, Math.min(block.clean.length, relEnd + 70));
  const before = block.clean.slice(Math.max(0, relStart - 70), relStart);

  const candidates: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));
  for (const extra of extraNames) {
    if (!candidates.some((c) => c.name === extra)) {
      candidates.push({ id: '', name: extra });
    }
  }

  const checkWindow = (windowText: string): { who: string; name: string; covenant?: CovenantCharacter } | null => {
    if (!SPEECH_VERBS_RE.test(windowText)) return null;
    const mentions = findCharacterMentions(windowText, candidates);
    if (mentions.length === 0) return null;
    const hit = mentions[0];
    const cov = characters.find((c) => c.id === hit.entry.id && hit.entry.id !== '');
    return {
      who: cov?.id ?? hit.entry.id,
      name: cov?.name ?? hit.entry.name,
      covenant: cov,
    };
  };

  const afterHit = checkWindow(after);
  if (afterHit) return afterHit;
  const beforeHit = checkWindow(before);
  if (beforeHit) return beforeHit;

  // Also check if an explicit speech verb + name appears via whoIs on immediate words
  const fallbackMatch = new RegExp(`^\\s*([A-Z][a-z]+)\\s+${SPEECH_VERBS_RE.source}`, 'i').exec(after);
  if (fallbackMatch) {
    const matched = whoIs(fallbackMatch[1], candidates);
    if (matched) {
      const cov = characters.find((c) => c.id === matched.id && matched.id !== '');
      return { who: cov?.id ?? matched.id, name: cov?.name ?? matched.name, covenant: cov };
    }
    return { who: '', name: fallbackMatch[1] };
  }

  return null;
}

/**
 * Helper to check writer's explicit voice notes (Part 1.6) on a speech line.
 */
export function matchVoiceNote(
  speakerWho: string,
  speakerName: string,
  notes: VoiceNote[],
): VoiceNote | null {
  for (const n of notes) {
    if (speakerWho && n.who && n.who === speakerWho) return n;
    if (speakerName && n.name && n.name === speakerName) return n;
  }
  return null;
}

const SKIP_SECTION_TYPES = new Set([
  'poem',
  'poetry',
  'verse',
  'frontmatter',
  'backmatter',
  'notes',
  'appendix',
]);

export function buildParsedSections(sections: SectionInput[]): ParsedSection[] {
  const out: ParsedSection[] = [];
  let wordOffset = 0;

  for (let i = 0; i < sections.length; i++) {
    const section = sections[i];
    const kind = (section.type ?? '').trim().toLowerCase();
    if (kind && SKIP_SECTION_TYPES.has(kind)) continue;

    const raw = section.content ?? '';
    const { blocks, scenes } = _parseBlocks(raw, section.id);
    const clean = _blankMarkup(raw);
    const speech = _findSpeech(blocks);
    const narration = blankSpeechInPlace(clean, speech);
    const sentences = _splitSentences(blocks, raw);
    const wordCount = countWords(clean);
    out.push({
      section,
      index: out.length,
      raw,
      clean,
      narration,
      blocks,
      scenes,
      sentences,
      speech,
      wordCount,
      wordOffsetStart: wordOffset,
    });
    wordOffset += wordCount;
  }
  return out;
}

import {
  blankMarkupInPlace as _blankMarkup,
  findSpeechSpans as _findSpeech,
  parseBlocksAndScenes as _parseBlocks,
  splitSentences as _splitSentences,
} from './text.ts';

export type { MetaHouseEditor };
