/**
 * Phase 2 declared continuity checks (zero AI, strictly offline, deterministic):
 * - Calendar & weekday arithmetic + elapsed-time jumps (showing both disagreeing passages)
 * - Travel arithmetic against a visible upper-bound speed table (impossible only, never merely brisk)
 * - Stated character ages against stated years (showing both disagreeing passages)
 * - Writer-declared hard rules
 *
 * Quiet-beats-wrong: where a sentence is ambiguous, figurative, inside speech, or a flashback,
 * these checks stay silent.
 */

import {
  type CovenantMatchEntry,
  type SentenceInfo,
  findCharacterMentions,
} from './text.ts';
import {
  type CovenantCharacter,
  type Flag,
  type FlagPassageRef,
  type HardRuleMark,
  makeCovenantRef,
} from './store.ts';
import { type ParsedSection } from './continuity.ts';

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

const MONTH_NAMES = [
  '',
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAYS: Record<string, number> = {
  sunday: 0,
  monday: 1,
  tuesday: 2,
  wednesday: 3,
  thursday: 4,
  friday: 5,
  saturday: 6,
};

const WEEKDAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];

const NUMBER_WORDS: Record<string, number> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
};

const FLASHBACK_OR_CONDITIONAL_RE = /\b(?:remembered|recalled|memory|memories|flashback|years\s+ago|months\s+ago|used\s+to|would\s+have|could\s+have|might\s+have|if\s+he|if\s+she|if\s+they|as\s+if|suppose|imagined|dreamed|dreamt)\b/i;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function parseSpokenNumber(raw: string): number | null {
  const clean = raw.trim().toLowerCase().replace(/,/g, '');
  if (/^\d+(?:\.\d+)?$/.test(clean)) {
    const v = Number(clean);
    return Number.isFinite(v) ? v : null;
  }
  if (clean === 'half') return 0.5;
  if (clean === 'a half' || clean === 'half an' || clean === 'half a') return 0.5;
  if (clean === 'a quarter' || clean === 'quarter') return 0.25;

  const parts = clean.split(/[\s-]+/).filter(Boolean);
  if (parts.length === 0) return null;
  let total = 0;
  let current = 0;
  let matchedAny = false;
  for (const p of parts) {
    if (p === 'and') continue;
    const v = NUMBER_WORDS[p];
    if (v === undefined) return null;
    matchedAny = true;
    if (v === 100) {
      current = (current || 1) * 100;
    } else {
      current += v;
    }
  }
  total += current;
  return matchedAny && total > 0 ? total : null;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

function toUtcDays(year: number, month: number, day: number): number {
  return Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
}

function narrationForSentence(sent: SentenceInfo, sec: ParsedSection): string {
  return sec.narration.slice(sent.s, sent.e);
}

interface ExplicitDateHit {
  weekday?: number;
  weekdayText?: string;
  day: number;
  month: number;
  year: number;
  label: string;
  sec: string;
  secTitle: string;
  s: number;
  e: number;
  quote: string;
  isStandaloneHeader: boolean;
}

const MONTH_PAT = '(?:January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)';
const WEEKDAY_PAT = '(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday)';

const DATE_DMY_RE = new RegExp(
  `(?:\\b(${WEEKDAY_PAT})\\s*,?\\s+(?:the\\s+)?)?\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH_PAT})\\.?\\s*,?\\s+(\\d{4})\\b`,
  'gi',
);
const DATE_MDY_RE = new RegExp(
  `(?:\\b(${WEEKDAY_PAT})\\s*,?\\s+)?\\b(${MONTH_PAT})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\s*,\\s*(\\d{4})\\b`,
  'gi',
);

function extractDatesInText(
  text: string,
  sec: ParsedSection,
  baseStart: number,
  baseEnd: number,
  quote: string,
  isStandaloneHeader: boolean,
): ExplicitDateHit[] {
  const hits: ExplicitDateHit[] = [];
  const seen = new Set<string>();

  const pushHit = (
    weekdayStr: string | undefined,
    day: number,
    monthStr: string,
    year: number,
    label: string,
  ) => {
    const month = MONTHS[monthStr.toLowerCase()];
    if (!month || year < 1583 || year > 2500) return; // Gregorian calendar check starts 1583
    const dedup = `${year}-${month}-${day}-${weekdayStr ?? ''}`;
    if (seen.has(dedup)) return;
    seen.add(dedup);
    hits.push({
      weekday: weekdayStr ? WEEKDAYS[weekdayStr.toLowerCase()] : undefined,
      weekdayText: weekdayStr,
      day,
      month,
      year,
      label: label.trim(),
      sec: sec.section.id,
      secTitle: sec.section.title,
      s: baseStart,
      e: baseEnd,
      quote,
      isStandaloneHeader,
    });
  };

  DATE_DMY_RE.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = DATE_DMY_RE.exec(text)) !== null) {
    pushHit(m[1], Number(m[2]), m[3], Number(m[4]), m[0]);
  }

  DATE_MDY_RE.lastIndex = 0;
  while ((m = DATE_MDY_RE.exec(text)) !== null) {
    pushHit(m[1], Number(m[3]), m[2], Number(m[4]), m[0]);
  }

  return hits;
}

const ELAPSED_JUMP_RE = /\b(?:(the\s+next\s+(?:day|morning)|the\s+following\s+(?:day|morning))|(\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty)\s+(days?|weeks?)\s+later)\b/i;

function extractElapsedDays(text: string): { days: number; phrase: string } | null {
  const m = ELAPSED_JUMP_RE.exec(text);
  if (!m) return null;
  if (m[1]) return { days: 1, phrase: m[1] };
  const n = parseSpokenNumber(m[2] ?? '');
  if (!n) return null;
  const unit = (m[3] ?? '').toLowerCase();
  const days = unit.startsWith('week') ? n * 7 : n;
  return { days, phrase: m[0] };
}

/**
 * Phase 2.1 — Calendar & weekday arithmetic + elapsed-time jump consistency.
 * Checks:
 *  - Impossible dates (e.g., 31 April 1923)
 *  - Stated weekday vs Gregorian calendar (e.g., "Tuesday, 14 October 1923" when 14 Oct 1923 was Sunday)
 *  - Stated elapsed jump ("three days later") between two explicit calendar dates
 */
export function checkCalendarAndElapsed(parsed: ParsedSection[]): Flag[] {
  const flags: Flag[] = [];
  let prevAnchorDate: ExplicitDateHit | null = null;
  let pendingJumps: Array<{ days: number; phrase: string; ref: FlagPassageRef }> = [];

  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      const narr = narrationForSentence(sent, sec);
      if (!narr.trim()) continue;
      const isFlashback = FLASHBACK_OR_CONDITIONAL_RE.test(narr);

      const isStandalone =
        sent.clean.trim().length <= 52 &&
        /^(?:(?:Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),?\s+)?(?:\d{1,2}|\w+\s+\d{1,2})/i.test(
          sent.clean.trim(),
        );
      const dates = extractDatesInText(narr, sec, sent.s, sent.e, sent.raw, isStandalone);

      for (const d of dates) {
        const maxDay = daysInMonth(d.year, d.month);
        if (d.day < 1 || d.day > maxDay) {
          flags.push({
            id: `calendar_invalid_${sec.section.id}_${sent.s}_${d.day}_${d.month}`,
            kind: 'clock',
            key: `calendar-invalid:${d.year}-${d.month}-${d.day}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent.s,
            e: sent.e,
            quote: sent.raw,
            title: `${MONTH_NAMES[d.month]} ${d.year} has ${maxDay} days, not ${d.day}`,
            detail: `The date "${d.label}" falls outside the calendar for ${MONTH_NAMES[d.month]} ${d.year}. Is that meant?`,
            basis: { rule: 'calendar/2' },
            confidence: 'rule-match',
          });
          continue;
        }

        if (d.weekday !== undefined && d.weekdayText) {
          const actualDay = new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
          if (actualDay !== d.weekday) {
            const actualName = WEEKDAY_NAMES[actualDay];
            flags.push({
              id: `calendar_weekday_${sec.section.id}_${sent.s}_${d.year}_${d.month}_${d.day}`,
              kind: 'clock',
              key: `calendar-weekday:${d.year}-${d.month}-${d.day}:${d.weekdayText.toLowerCase()}`,
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
              title: `${d.day} ${MONTH_NAMES[d.month]} ${d.year} was a ${actualName}, not a ${d.weekdayText}`,
              detail: `On the calendar, ${d.day} ${MONTH_NAMES[d.month]} ${d.year} fell on a ${actualName}. Is "${d.weekdayText}" meant?`,
              basis: { rule: 'calendar/1' },
              confidence: 'rule-match',
            });
          }
        }

        // Elapsed jump check between two clean, non-flashback timeline anchor dates
        if (!isFlashback && prevAnchorDate && pendingJumps.length === 1) {
          const jump = pendingJumps[0];
          const actualDiff =
            toUtcDays(d.year, d.month, d.day) -
            toUtcDays(prevAnchorDate.year, prevAnchorDate.month, prevAnchorDate.day);
          if (actualDiff >= 0 && actualDiff !== jump.days) {
            flags.push({
              id: `calendar_elapsed_${sec.section.id}_${sent.s}`,
              kind: 'clock',
              key: `calendar-elapsed:${prevAnchorDate.year}-${prevAnchorDate.month}-${prevAnchorDate.day}:${d.year}-${d.month}-${d.day}`,
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
              title: `Elapsed time "${jump.phrase}" disagrees with ${d.label}`,
              detail: `${prevAnchorDate.secTitle} stated ${prevAnchorDate.label}, and "${jump.phrase}" implies ${jump.days} day${jump.days === 1 ? '' : 's'} rather than ${actualDiff}. Is that meant?`,
              basis: { rule: 'calendar/3' },
              secondPassage: {
                sec: prevAnchorDate.sec,
                secTitle: prevAnchorDate.secTitle,
                s: prevAnchorDate.s,
                e: prevAnchorDate.e,
                quote: prevAnchorDate.quote,
              },
              confidence: 'rule-match',
            });
          }
        }

        if (!isFlashback) {
          prevAnchorDate = d;
          pendingJumps = [];
        }
      }

      if (!isFlashback && dates.length === 0 && prevAnchorDate) {
        const jump = extractElapsedDays(narr);
        if (jump) {
          pendingJumps.push({
            ...jump,
            ref: {
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
            },
          });
        }
      }
    }
  }

  return flags;
}

/**
 * Visible transport speed table (Phase 2.2).
 * Upper bounds are deliberately generous so the engine flags ONLY physically impossible journeys,
 * never merely brisk ones.
 */
export interface TransportSpeedEntry {
  mode: string;
  label: string;
  maxKmh: number;
  maxMph: number;
  pre1930MaxKmh?: number;
  pre1960MaxKmh?: number;
  verbsOrPhrases: RegExp;
}

export const TRANSPORT_SPEEDS: readonly TransportSpeedEntry[] = [
  {
    mode: 'foot',
    label: 'on foot',
    maxKmh: 11,
    maxMph: 6.8,
    verbsOrPhrases: /\b(?:walked|marched|hiked|tramped|strolled|on\s+foot)\b/i,
  },
  {
    mode: 'run',
    label: 'running',
    maxKmh: 24,
    maxMph: 15,
    verbsOrPhrases: /\b(?:ran|jogged|sprinted)\b/i,
  },
  {
    mode: 'carriage',
    label: 'by carriage or wagon',
    maxKmh: 26,
    maxMph: 16,
    verbsOrPhrases: /\b(?:carriage|stagecoach|coach|wagon|cart)\b/i,
  },
  {
    mode: 'horse',
    label: 'on horseback',
    maxKmh: 45,
    maxMph: 28,
    verbsOrPhrases: /\b(?:rode|on\s+horseback|galloped|by\s+horse|a\s+horse)\b/i,
  },
  {
    mode: 'bicycle',
    label: 'by bicycle',
    maxKmh: 45,
    maxMph: 28,
    verbsOrPhrases: /\b(?:cycled|bicycled|by\s+bicycle|pedalled|pedaled)\b/i,
  },
  {
    mode: 'steamer',
    label: 'by steamer or ship',
    maxKmh: 55,
    maxMph: 34,
    verbsOrPhrases: /\b(?:steamer|steamship|ferry|sailed|by\s+boat|by\s+ship|rowboat|schooner)\b/i,
  },
  {
    mode: 'car',
    label: 'by car',
    maxKmh: 180,
    maxMph: 112,
    pre1930MaxKmh: 100,
    verbsOrPhrases: /\b(?:drove|by\s+car|motorcar|automobile)\b/i,
  },
  {
    mode: 'rail',
    label: 'by rail',
    maxKmh: 240,
    maxMph: 149,
    pre1960MaxKmh: 165,
    verbsOrPhrases: /\b(?:by\s+train|by\s+rail|the\s+train|locomotive|express\s+train)\b/i,
  },
] as const;

const NUM_TOKEN = '(?:\\d+(?:\\.\\d+)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|a\\s+hundred|one\\s+hundred|two\\s+hundred|three\\s+hundred|half\\s+an?|a\\s+quarter)';
const DISTANCE_RE = new RegExp(`\\b(${NUM_TOKEN})\\s+(miles?|mi|kilometres?|kilometers?|km|leagues?)\\b`, 'i');
const DURATION_RE = new RegExp(
  `\\b(?:in|within|over|took|taking)\\s+(?:less\\s+than\\s+|under\\s+|just\\s+|only\\s+|about\\s+)?(${NUM_TOKEN})\\s+(hours?|hrs?|minutes?|mins?|days?)\\b`,
  'i',
);

function distanceToKm(val: number, unitRaw: string): { km: number; unitLabel: string } {
  const u = unitRaw.toLowerCase();
  if (u.startsWith('mile') || u === 'mi') return { km: val * 1.60934, unitLabel: 'mph' };
  if (u.startsWith('league')) return { km: val * 4.828, unitLabel: 'mph' };
  return { km: val, unitLabel: 'km/h' };
}

function durationToHours(val: number, unitRaw: string): number {
  const u = unitRaw.toLowerCase();
  if (u.startsWith('min')) return val / 60;
  if (u.startsWith('day')) return val * 24;
  return val;
}

/**
 * Phase 2.2 — Travel arithmetic check.
 * Only fires when a single narration sentence states an explicit distance, an explicit means of travel,
 * and an explicit duration, and the implied speed exceeds the table's upper bound.
 */
export function checkTravel(parsed: ParsedSection[], eraYear?: number | null): Flag[] {
  const flags: Flag[] = [];

  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      const narr = narrationForSentence(sent, sec);
      if (!narr.trim()) continue;
      if (FLASHBACK_OR_CONDITIONAL_RE.test(narr)) continue;

      const distMatch = DISTANCE_RE.exec(narr);
      if (!distMatch) continue;
      const durMatch = DURATION_RE.exec(narr);
      if (!durMatch) continue;

      const distVal = parseSpokenNumber(distMatch[1]);
      const durVal = parseSpokenNumber(durMatch[1]);
      if (!distVal || !durVal || distVal <= 0 || durVal <= 0) continue;

      // Pick the fastest matching transport mode mentioned in the sentence (quiet beats wrong:
      // e.g. if both "walked to the station" and "took the train 100 miles in two hours" appear,
      // the train explains the 100 miles!)
      const matchedModes = TRANSPORT_SPEEDS.filter((entry) => entry.verbsOrPhrases.test(narr));
      if (matchedModes.length === 0) continue;

      const getLimitKmh = (entry: TransportSpeedEntry): number => {
        if (eraYear && entry.pre1930MaxKmh && eraYear < 1930) return entry.pre1930MaxKmh;
        if (eraYear && entry.pre1960MaxKmh && eraYear < 1960) return entry.pre1960MaxKmh;
        return entry.maxKmh;
      };

      const fastest = matchedModes.reduce((best, cur) =>
        getLimitKmh(cur) > getLimitKmh(best) ? cur : best,
      );

      const { km, unitLabel } = distanceToKm(distVal, distMatch[2]);
      const hours = durationToHours(durVal, durMatch[2]);
      if (hours <= 0) continue;

      const impliedKmh = km / hours;
      const limitKmh = getLimitKmh(fastest);

      if (impliedKmh > limitKmh) {
        const shownSpeed =
          unitLabel === 'mph'
            ? `${Math.round((impliedKmh / 1.60934) * 10) / 10} mph`
            : `${Math.round(impliedKmh * 10) / 10} km/h`;
        const shownLimit =
          unitLabel === 'mph'
            ? `${Math.round((limitKmh / 1.60934) * 10) / 10} mph`
            : `${limitKmh} km/h`;

        flags.push({
          id: `travel_${fastest.mode}_${sec.section.id}_${sent.s}`,
          kind: 'travel',
          key: `${fastest.mode}:${Math.round(km)}:${Math.round(hours * 10)}`,
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
          title: `${distMatch[0]} ${fastest.label} in ${durMatch[1]} ${durMatch[2]} (~${shownSpeed})`,
          detail: `That comes to roughly ${shownSpeed}, above the ${shownLimit} upper bound for travelling ${fastest.label}. Is that meant?`,
          basis: { rule: 'travel/1' },
          confidence: 'rule-match',
          meta: {
            mode: fastest.mode,
            impliedKmh: Math.round(impliedKmh * 10) / 10,
            limitKmh,
          },
        });
      }
    }
  }

  return flags;
}

const AGE_EXPR_RE = /\b(?:was|is|turned|aged)\s+(?:just\s+|only\s+|now\s+)?(\d{1,3}|(?:ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[-\s](?:one|two|three|four|five|six|seven|eight|nine))?)(?:\s+years\s+old|\b)/i;

const EXPLICIT_YEAR_RE = /\b(?:in\s+|year\s+|of\s+)?(1[6-9]\d{2}|20\d{2})\b/;

/**
 * Phase 2.3 — Stated ages against stated years.
 * Tracks explicit story years from non-flashback dated lines and checks explicit stated ages
 * for named Covenant characters across dated chapters (±1 year birthday tolerance).
 * Attaches `secondPassage` showing the earlier age statement.
 */
export function checkStatedAges(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
): Flag[] {
  if (characters.length === 0) return [];
  const flags: Flag[] = [];

  const matchEntries: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));

  interface AgeAnchor {
    age: number;
    year: number;
    ref: FlagPassageRef;
    character: CovenantCharacter;
  }

  const firstAgeByChar = new Map<string, AgeAnchor>();
  let currentStoryYear: number | null = null;

  for (const sec of parsed) {
    // Check standalone date line at chapter opening first
    const firstBlock = sec.blocks.find(
      (b) => !b.isHeading && !b.isSceneBreak && !b.isContainerMeta && b.clean.trim().length > 0,
    );
    if (firstBlock && firstBlock.clean.trim().length <= 52) {
      const ym = EXPLICIT_YEAR_RE.exec(firstBlock.clean);
      if (ym) {
        currentStoryYear = Number(ym[1]);
      }
    }

    for (const sent of sec.sentences) {
      const narr = narrationForSentence(sent, sec);
      if (!narr.trim()) continue;
      if (FLASHBACK_OR_CONDITIONAL_RE.test(narr)) continue;

      // Update story year if sentence explicitly states a calendar date
      const dates = extractDatesInText(narr, sec, sent.s, sent.e, sent.raw, false);
      if (dates.length > 0) {
        currentStoryYear = dates[0].year;
      }

      if (currentStoryYear === null) continue;

      const mentions = findCharacterMentions(narr, matchEntries);
      if (mentions.length === 0) continue;

      for (const m of mentions) {
        const after = narr.slice(m.e, Math.min(narr.length, m.e + 45));
        if (/^['’]s\b/.test(after)) continue;
        // Must sit immediately after the character name ("Mara was twenty-four years old" / "Mara, aged 40")
        const ageMatch = new RegExp(`^\\s*(?:,\\s*)?${AGE_EXPR_RE.source}`, 'i').exec(after);
        if (!ageMatch) continue;
        // Require either "years old", "aged", or "turned" so "Mara was ten paces away" never matches!
        if (!/\b(?:years\s+old|aged|turned)\b/i.test(ageMatch[0])) continue;

        const age = parseSpokenNumber(ageMatch[1]);
        if (age === null || age < 1 || age > 120) continue;

        const char = characters.find((c) => c.id === m.entry.id);
        if (!char) continue;

        const existing = firstAgeByChar.get(char.id);
        const currRef: FlagPassageRef = {
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
        };

        if (!existing) {
          firstAgeByChar.set(char.id, {
            age,
            year: currentStoryYear,
            ref: currRef,
            character: char,
          });
        } else {
          const expected = existing.age + (currentStoryYear - existing.year);
          if (Math.abs(age - expected) > 1) {
            flags.push({
              id: `age_${char.id}_${sec.section.id}_${sent.s}`,
              kind: 'age',
              key: `${char.id}:${existing.year}:${currentStoryYear}`,
              sec: sec.section.id,
              secTitle: sec.section.title,
              s: sent.s,
              e: sent.e,
              quote: sent.raw,
              title: `${char.name}'s age (${age}) disagrees with ${existing.ref.secTitle}`,
              detail: `In ${existing.ref.secTitle} (${existing.year}), ${char.name} was ${existing.age}. By ${currentStoryYear}, that would be about ${expected} rather than ${age}. Is that meant?`,
              basis: {
                rule: 'age/1',
                covenant: [makeCovenantRef(char)],
              },
              secondPassage: existing.ref,
              confidence: 'rule-match',
              meta: {
                earlierAge: existing.age,
                earlierYear: existing.year,
                currentAge: age,
                currentYear: currentStoryYear,
                expectedAge: expected,
              },
            });
          }
        }
      }
    }
  }

  return flags;
}

/**
 * Phase 2.4 — Writer-declared hard rules.
 * Checks explicit terms or phrases the writer forbade in this book (ranked alongside secrets).
 */
export function checkHardRules(
  parsed: ParsedSection[],
  hardRules: HardRuleMark[],
): Flag[] {
  if (!hardRules || hardRules.length === 0) return [];
  const flags: Flag[] = [];

  for (const rule of hardRules) {
    const terms = (rule.terms ?? []).map((t) => t.trim()).filter(Boolean);
    if (terms.length === 0) continue;

    const termRes = terms.map((term) => ({
      term,
      re: new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(term)}(?![\\p{L}\\p{N}_])`, 'iu'),
    }));

    for (const sec of parsed) {
      for (const sent of sec.sentences) {
        if (sent.containerKind === 'verse') continue;
        for (const t of termRes) {
          if (!t.re.test(sent.clean)) continue;
          flags.push({
            id: `hardrule_${rule.id}_${sec.section.id}_${sent.s}_${t.term.toLowerCase()}`,
            kind: 'hardRule',
            key: `${rule.id}:${t.term.toLowerCase()}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent.s,
            e: sent.e,
            quote: sent.raw,
            title: `Hard rule "${rule.label}": "${t.term}" appears here`,
            detail: rule.note
              ? `${rule.note} Is "${t.term}" meant here?`
              : `You added "${t.term}" under your hard rule "${rule.label}". Is it meant here?`,
            basis: { rule: 'hard-rule/1' },
            confidence: 'rule-match',
          });
        }
      }
    }
  }

  return flags;
}
