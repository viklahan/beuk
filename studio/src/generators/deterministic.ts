import blocklistData from '../../../src/generators/blocklist.json' with { type: 'json' };
import {
  NON_LATIN_LANGUAGES,
  canonicalJson,
  makeGeneratedId,
  type BookLanguage,
  type BookTitleItem,
  type ChapterNameItem,
  type ChapterStyle,
  type EpigraphItem,
  type FrameField,
  type FrameItem,
  type FrameKind,
  type GenerateRequest,
  type GeneratedItem,
  type ImageAspect,
  type ImageMedium,
  type ImageMood,
  type ImagePromptItem,
  type ImageUse,
  type NameGender,
  type NameItem,
  type NameKind,
  type PromptItem,
  type PromptKind,
  type TitleStyle,
} from '../../../src/generators/types.js';
import {
  ERA_RULESETS,
  EUROPEAN_VICTORIAN_HONORIFICS,
  SIGNATURE_PERSON_NAMES,
  detectEraProfile,
  type EraNameRuleset,
  type EraProfileId,
  type SignaturePersonName,
} from './eras.js';
import { LANGUAGE_POOLS, type LanguagePool, type PoolNameEntry } from './pools/index.js';
import { hashSeed, mulberry32, pick, randInt } from './prng.js';
import { WORLD_NAME_POOLS, WORLD_NAME_VARIANTS, type WorldNameKind } from './world-names.js';
import { offensiveHit } from '../../../src/generators/offensive.js';
import { collectStrings, normalizeForMatch, validateGeneratedItems, type BlocklistConfig } from './validate.js';

/**
 * Offline deterministic generator for Beuk Studio.
 *
 * Pure TypeScript: no network, no server route, bundled JSON pools.
 * Same seed + same params -> identical items on every device.
 */

export interface DeterministicResult<T extends GeneratedItem = GeneratedItem> {
  items: T[];
  seed: string;
  provider: 'deterministic';
}

export interface NameExclusionSet {
  displays?: Iterable<string>;
  given?: Iterable<string>;
  surnames?: Iterable<string>;
}

const HONORIFIC_PREFIX_RE =
  /^(?:Mr\.|Mrs\.|Miss|Lady|Lord|Sir|Dr\.|Dr|Inspector|Rev\.|Capt\.|Captain|Colonel|Prof\.|Mme|Mlle|Comtesse|M\.|Inspecteur|Comte|Abbé|Frau|Fräulein|Gräfin|Herr|Kommissar|Graf|Doña|Sra\.|Srta\.|Don|Sr\.|Capitán|Signora|Signorina|Contessa|Signor|Dott\.|Ispettore|Conte|Dona|Dra\.|Capitão|Inspetor|Mevrouw|Juffrouw|De heer|Kapitein|Pani|Panna|Pan|Inspektor|Kapitan|Fru|Fröken|Kommissarie|Kapten|Госпожа|Графиня|Господин|Доктор|Капитан)\s+/i;

/**
 * Extract normalized full display, given name, and surname components from a
 * generated person or place name so previously shown parts are never repeated.
 */
export function extractNameParts(display: string): {
  display: string;
  given: string | null;
  surname: string | null;
} {
  const full = display.trim().toLowerCase();
  if (!full) return { display: '', given: null, surname: null };
  const stripped = display.trim().replace(HONORIFIC_PREFIX_RE, '').trim();
  const tokens = stripped.split(/\s+/).filter(Boolean);
  if (tokens.length < 2) {
    return { display: full, given: null, surname: null };
  }
  let startIdx = 0;
  let given = tokens[0]!;
  if (/^st\.$/i.test(given) && tokens.length >= 3) {
    given = `${tokens[0]} ${tokens[1]}`;
    startIdx = 1;
  }
  const rest = tokens.slice(startIdx + 1);
  // Strip optional middle initial (e.g. "H.")
  if (rest.length >= 2 && /^[A-Z]\.$/.test(rest[0]!)) {
    rest.shift();
  }
  // Handle medieval locative ("of Alderwick")
  if (rest.length >= 2 && /^of$/i.test(rest[0]!)) {
    rest.shift();
  }
  const surname = rest.join(' ');
  return {
    display: full,
    given: given.toLowerCase() || null,
    surname: surname.toLowerCase() || null,
  };
}

function getPool(language: BookLanguage): LanguagePool {
  const pool = LANGUAGE_POOLS[language];
  if (!pool) {
    throw new Error(`No deterministic language pool found for "${language}"`);
  }
  return pool;
}

function formatRefNumber(rng: () => number, prefix: string): string {
  const num = 1000 + randInt(rng, 9000);
  const sub = String.fromCharCode(65 + randInt(rng, 26)) + String.fromCharCode(65 + randInt(rng, 26));
  return `${prefix}-${sub}-${num}`;
}

function formatYear(rng: () => number, era?: string): string {
  const lower = (era ?? '').toLowerCase();
  if (lower.includes('medieval') || lower.includes('14') || lower.includes('15')) {
    return String(1340 + randInt(rng, 180));
  }
  if (lower.includes('victorian') || lower.includes('19th') || lower.includes('18')) {
    return String(1840 + randInt(rng, 60));
  }
  if (lower.includes('20th') || lower.includes('interwar') || lower.includes('192') || lower.includes('193')) {
    return String(1920 + randInt(rng, 45));
  }
  if (lower.includes('future') || lower.includes('sci') || lower.includes('22')) {
    return String(2140 + randInt(rng, 120));
  }
  return String(1890 + randInt(rng, 130));
}

function formatDateStamp(rng: () => number, era?: string): string {
  const day = String(1 + randInt(rng, 28)).padStart(2, '0');
  const month = String(1 + randInt(rng, 12)).padStart(2, '0');
  return `${formatYear(rng, era)}-${month}-${day}`;
}

function shuffled<T>(rng: () => number, list: readonly T[]): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randInt(rng, i + 1);
    const tmp = arr[i]!;
    arr[i] = arr[j]!;
    arr[j] = tmp;
  }
  return arr;
}

function capWords(text: string, maxWords: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  return words.length <= maxWords ? words.join(' ') : words.slice(0, maxWords).join(' ');
}

function resolveEnglishRuleset(req: GenerateRequest): EraNameRuleset | null {
  if (req.language !== 'en' && req.language !== 'en-GB') return null;
  const eraId = detectEraProfile(req.era, req.genre);
  return ERA_RULESETS[eraId];
}

function buildBlockedLookup(blocklist?: BlocklistConfig): Set<string> {
  const out = new Set<string>();
  const baseBlocked = Array.isArray((blocklistData as { blocked?: string[] }).blocked)
    ? (blocklistData as { blocked: string[] }).blocked
    : [];
  const baseReal = Array.isArray((blocklistData as { realPublicFigures?: string[] }).realPublicFigures)
    ? (blocklistData as { realPublicFigures: string[] }).realPublicFigures
    : [];
  for (const s of [...baseBlocked, ...baseReal, ...(blocklist?.blocked ?? []), ...(blocklist?.realPublicFigures ?? [])]) {
    const n = normalizeForMatch(s);
    if (n) out.add(n);
  }
  return out;
}

const PLACE_DIRECTIONAL_PREFIXES = ['North', 'South', 'Old', 'Upper', 'Lower', 'East', 'West', 'New'] as const;
const FALLBACK_INITIALS = ['A.', 'B.', 'C.', 'D.', 'E.', 'F.', 'G.', 'H.', 'J.', 'K.', 'L.', 'M.', 'N.', 'P.', 'R.', 'S.', 'T.', 'W.'] as const;

function generateNames(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
  blocklist?: BlocklistConfig,
  exclude?: NameExclusionSet,
): NameItem[] {
  const nameKind: NameKind = req.nameKind ?? 'person';
  const isNonLatin = NON_LATIN_LANGUAGES.has(req.language);
  const eraProfile = detectEraProfile(req.era, req.genre);
  const eraRuleset = resolveEnglishRuleset(req);
  const blockedLookup = buildBlockedLookup(blocklist);
  const isBlocked = (text: string): boolean => blockedLookup.has(normalizeForMatch(text));

  const exclDisplays = new Set<string>();
  const exclGiven = new Set<string>();
  const exclSurnames = new Set<string>();
  if (exclude?.displays) {
    for (const d of exclude.displays) {
      const k = d.trim().toLowerCase();
      if (k) exclDisplays.add(k);
    }
  }
  if (exclude?.given) {
    for (const g of exclude.given) {
      const k = g.trim().toLowerCase();
      if (k) exclGiven.add(k);
    }
  }
  if (exclude?.surnames) {
    for (const s of exclude.surnames) {
      const k = s.trim().toLowerCase();
      if (k) exclSurnames.add(k);
    }
  }

  const items: NameItem[] = [];
  const placeSource = eraRuleset ? eraRuleset.places : pool.places;
  const givenSource = eraRuleset ? eraRuleset.given : pool.given;
  const surnameSource = eraRuleset ? eraRuleset.surnames : pool.surnames;

  if (nameKind === 'place') {
    const placeOrder = shuffled(rng, placeSource);
    const prefixOrder = shuffled(rng, PLACE_DIRECTIONAL_PREFIXES);
    const used = new Set<string>();

    for (let idx = 0; idx < req.count; idx++) {
      let chosen: PoolNameEntry | null = null;
      let display = '';
      let translit: string | null = null;

      // Tier 1: unseen base place name.
      for (const candidate of placeOrder) {
        const key = candidate.display.toLowerCase();
        if (!used.has(key) && !exclDisplays.has(key) && !isBlocked(candidate.display)) {
          chosen = candidate;
          display = candidate.display;
          translit = isNonLatin ? candidate.transliteration : null;
          break;
        }
      }

      // Tier 2: directional/numbered variant never shown before.
      if (!chosen) {
        outerPlace: for (let pIdx = 0; pIdx < prefixOrder.length; pIdx++) {
          const prefix = prefixOrder[(pIdx + idx) % prefixOrder.length]!;
          for (let cIdx = 0; cIdx < placeOrder.length; cIdx++) {
            const candidate = placeOrder[(cIdx + idx) % placeOrder.length]!;
            const variant = isNonLatin
              ? `${candidate.display} · ${pIdx + 2}`
              : `${prefix} ${candidate.display}`;
            const key = variant.toLowerCase();
            if (!used.has(key) && !exclDisplays.has(key) && !isBlocked(variant)) {
              chosen = candidate;
              display = variant;
              translit = isNonLatin && candidate.transliteration ? `${candidate.transliteration} ${pIdx + 2}` : null;
              break outerPlace;
            }
          }
        }
      }

      if (!chosen) {
        chosen = placeOrder[idx % placeOrder.length]!;
        display = isNonLatin ? `${chosen.display} · ${idx + 1}` : `${prefixOrder[idx % prefixOrder.length]} ${chosen.display} ${idx + 1}`;
        translit = isNonLatin && chosen.transliteration ? `${chosen.transliteration} ${idx + 1}` : null;
      }

      used.add(display.toLowerCase());
      items.push({
        id: makeGeneratedId('place', seed, idx, paramBag),
        kind: 'place',
        language: req.language,
        display,
        transliteration: isNonLatin ? translit : null,
        gender: null,
        meaning: capWords(chosen.meaning, 20),
        seedRef: `det:${seed}:${idx}`,
      });
    }
    return items;
  }

  if (nameKind === 'ship' || nameKind === 'tavern' || nameKind === 'castle' || nameKind === 'organization') {
    const worldKind: WorldNameKind = nameKind;
    const worldSource = WORLD_NAME_POOLS[eraProfile][worldKind];
    const entryOrder = shuffled(rng, worldSource);
    const variantPrefixes = shuffled(rng, WORLD_NAME_VARIANTS[worldKind]);
    const used = new Set<string>();

    for (let idx = 0; idx < req.count; idx++) {
      let chosen: PoolNameEntry | null = null;
      let display = '';

      // Tier 1: unseen base world name from the active era pool.
      for (const candidate of entryOrder) {
        const key = candidate.display.toLowerCase();
        if (!used.has(key) && !exclDisplays.has(key) && !isBlocked(candidate.display)) {
          chosen = candidate;
          display = candidate.display;
          break;
        }
      }

      // Tier 2: tasteful variant prefix if all 20 base names in this era were already shown.
      if (!chosen) {
        outerWorld: for (let pIdx = 0; pIdx < variantPrefixes.length; pIdx++) {
          const prefix = variantPrefixes[(pIdx + idx) % variantPrefixes.length]!;
          for (let cIdx = 0; cIdx < entryOrder.length; cIdx++) {
            const candidate = entryOrder[(cIdx + idx) % entryOrder.length]!;
            const stripped = candidate.display.replace(/^The\s+/i, '');
            const variant = /^The\s+/i.test(candidate.display)
              ? `The ${prefix} ${stripped}`
              : `${prefix} ${stripped}`;
            const key = variant.toLowerCase();
            if (!used.has(key) && !exclDisplays.has(key) && !isBlocked(variant)) {
              chosen = candidate;
              display = variant;
              break outerWorld;
            }
          }
        }
      }

      if (!chosen) {
        chosen = entryOrder[idx % entryOrder.length]!;
        display = `${chosen.display} (${idx + 1})`;
      }

      used.add(display.toLowerCase());
      items.push({
        id: makeGeneratedId(worldKind, seed, idx, paramBag),
        kind: worldKind,
        language: req.language,
        display,
        transliteration: null,
        gender: null,
        meaning: capWords(chosen.meaning, 20),
        seedRef: `det:${seed}:${idx}`,
      });
    }
    return items;
  }

  // Build a balanced, shuffled gender deck so historical eras don't skew heavily unisex.
  type PersonGender = 'f' | 'm' | 'n';
  let genderDeck: PersonGender[];
  if (req.gender && req.gender !== 'any') {
    genderDeck = Array.from({ length: req.count }, () => req.gender as PersonGender);
  } else {
    const cycle: readonly PersonGender[] = ['f', 'm', 'f', 'm', 'n'];
    genderDeck = shuffled(
      rng,
      Array.from({ length: req.count }, (_, i) => cycle[i % cycle.length]!),
    );
  }

  const givenDecks: Record<PersonGender, PoolNameEntry[]> = {
    f: shuffled(rng, givenSource.f),
    m: shuffled(rng, givenSource.m),
    n: shuffled(rng, givenSource.n),
  };
  const surnameDeck = shuffled(rng, surnameSource);
  const compoundDeck = eraRuleset?.compoundSurnames ? shuffled(rng, eraRuleset.compoundSurnames) : [];
  const initialDeck = eraRuleset?.middleInitials ? shuffled(rng, eraRuleset.middleInitials) : [];
  const locativePlaceDeck = shuffled(rng, placeSource);

  const euroVictorianHonorifics =
    !eraRuleset && eraProfile === 'victorian' ? EUROPEAN_VICTORIAN_HONORIFICS[req.language] ?? null : null;
  const activeHonorifics = eraRuleset?.honorifics ?? euroVictorianHonorifics;
  const honorificDecks = activeHonorifics
    ? {
        f: shuffled(rng, activeHonorifics.f),
        m: shuffled(rng, activeHonorifics.m),
        n: shuffled(rng, activeHonorifics.n),
      }
    : null;

  // Format style deck per era so batches feel authentically varied (never repetitive).
  type NamePattern = 'plain' | 'initial' | 'compound' | 'honorific' | 'locative';
  const basePatterns: readonly NamePattern[] =
    eraRuleset?.id === 'victorian'
      ? ['plain', 'initial', 'compound', 'honorific', 'plain']
      : eraRuleset?.id === 'regency'
        ? ['honorific', 'plain', 'honorific', 'plain', 'plain']
        : eraRuleset?.id === 'medieval'
          ? ['plain', 'locative', 'plain', 'plain', 'locative']
          : eraRuleset?.id === 'interwar'
            ? ['plain', 'initial', 'plain', 'initial', 'plain']
            : euroVictorianHonorifics
              ? ['plain', 'honorific', 'plain', 'honorific', 'plain']
              : ['plain'];
  const patternDeck = shuffled(
    rng,
    Array.from({ length: req.count }, (_, i) => basePatterns[i % basePatterns.length]!),
  );

  let initialIdx = 0;
  const honorificCursor: Record<PersonGender, number> = { f: 0, m: 0, n: 0 };
  const usedDisplays = new Set<string>();
  const usedGiven = new Set<string>();
  const usedSurnames = new Set<string>();

  const formatCandidate = (
    pattern: NamePattern,
    gender: PersonGender,
    given: PoolNameEntry,
    surname: PoolNameEntry,
    isCompound: boolean,
    slotIdx: number,
  ): { display: string; meaning: string; surnameKey: string } => {
    if (isCompound) {
      return {
        display: `${given.display} ${surname.display}`,
        meaning: capWords(`${given.meaning}; ${surname.meaning}`, 20),
        surnameKey: surname.display.toLowerCase(),
      };
    }
    if (pattern === 'initial' && initialDeck.length > 0) {
      const mid = initialDeck[initialIdx % initialDeck.length]!;
      return {
        display: `${given.display} ${mid} ${surname.display}`,
        meaning: given.meaning,
        surnameKey: surname.display.toLowerCase(),
      };
    }
    if (pattern === 'honorific' && honorificDecks) {
      const hList = honorificDecks[gender];
      const title = hList[honorificCursor[gender] % hList.length]!;
      return {
        display: `${title} ${given.display} ${surname.display}`,
        meaning: given.meaning,
        surnameKey: surname.display.toLowerCase(),
      };
    }
    if (
      pattern === 'locative' &&
      !/^(de |atte |fitz)/i.test(surname.display) &&
      eraRuleset?.locativePrefixes?.length
    ) {
      for (let i = 0; i < locativePlaceDeck.length; i++) {
        const locPlace = locativePlaceDeck[(slotIdx + i) % locativePlaceDeck.length]!;
        const town = locPlace.display.split(/\s+/)[0]!;
        const townKey = town.toLowerCase();
        if (!usedSurnames.has(townKey) && !exclSurnames.has(townKey)) {
          return {
            display: `${given.display} of ${town}`,
            meaning: given.meaning,
            surnameKey: townKey,
          };
        }
      }
      const fallbackTown = locativePlaceDeck[slotIdx % locativePlaceDeck.length]!.display.split(/\s+/)[0]!;
      return {
        display: `${given.display} of ${fallbackTown}`,
        meaning: given.meaning,
        surnameKey: fallbackTown.toLowerCase(),
      };
    }
    return {
      display: `${given.display} ${surname.display}`,
      meaning: given.meaning,
      surnameKey: surname.display.toLowerCase(),
    };
  };

  const baseSignatures = SIGNATURE_PERSON_NAMES.filter((sig) => {
    if (!sig.languages.includes(req.language)) return false;
    if (sig.eras && !sig.eras.includes(eraProfile)) return false;
    if (req.gender && req.gender !== 'any' && sig.gender !== req.gender) return false;
    if (exclDisplays.has(sig.display.toLowerCase())) return false;
    if (isBlocked(sig.display)) return false;
    if (sig.transliteration && isBlocked(sig.transliteration)) return false;
    return true;
  });
  const strictSignatures = baseSignatures.filter(
    (sig) => !exclGiven.has(sig.given.toLowerCase()) && !exclSurnames.has(sig.surname.toLowerCase()),
  );
  const eligibleSignatures = shuffled(rng, strictSignatures.length > 0 ? strictSignatures : baseSignatures);

  let plannedSignature: SignaturePersonName | null = null;
  let plannedSignatureSlot = -1;
  if (eligibleSignatures.length > 0 && rng() < 0.65) {
    for (const sig of eligibleSignatures) {
      // Prefer a plain-pattern slot of matching gender so era conventions on other slots stay intact.
      const plainSlots: number[] = [];
      const anyGenderSlots: number[] = [];
      for (let i = 0; i < req.count; i++) {
        if (genderDeck[i] === sig.gender) {
          anyGenderSlots.push(i);
          if (patternDeck[i] === 'plain') plainSlots.push(i);
        }
      }
      const candidates = plainSlots.length > 0 ? plainSlots : anyGenderSlots;
      if (candidates.length > 0) {
        plannedSignature = sig;
        plannedSignatureSlot = candidates[randInt(rng, candidates.length)]!;
        break;
      }
    }
  }

  // Reserve the planned signature's parts up front so earlier slots in the same batch never collide with it.
  const reservedSigGiven = plannedSignature ? plannedSignature.given.toLowerCase() : null;
  const reservedSigSurname = plannedSignature ? plannedSignature.surname.toLowerCase() : null;
  const reservedSigDisplay = plannedSignature ? plannedSignature.display.toLowerCase() : null;

  for (let idx = 0; idx < req.count; idx++) {
    const gender = genderDeck[idx]!;
    const gList = givenDecks[gender];
    const pattern = patternDeck[idx]!;

    if (plannedSignature && idx === plannedSignatureSlot) {
      const sig = plannedSignature;
      usedDisplays.add(sig.display.toLowerCase());
      usedGiven.add(sig.given.toLowerCase());
      usedSurnames.add(sig.surname.toLowerCase());
      items.push({
        id: makeGeneratedId('person', seed, idx, paramBag),
        kind: 'person',
        language: req.language,
        display: sig.display,
        transliteration: isNonLatin ? sig.transliteration : null,
        gender: sig.gender,
        meaning: capWords(sig.meaning, 20),
        seedRef: `det:${seed}:${idx}`,
      });
      continue;
    }

    let chosenGiven: PoolNameEntry | null = null;
    let chosenSurname: PoolNameEntry | null = null;
    let chosenDisplay = '';
    let chosenMeaning = '';
    let chosenSurnameKey = '';
    let usedInitial = false;
    let usedHonorific = false;

    const tryPick = (strictParts: boolean): boolean => {
      const sSources: Array<{ list: PoolNameEntry[]; isCompound: boolean }> =
        pattern === 'compound' && compoundDeck.length > 0
          ? [
              { list: compoundDeck, isCompound: true },
              { list: surnameDeck, isCompound: false },
            ]
          : [{ list: surnameDeck, isCompound: false }];

      for (const g of gList) {
        const gKey = g.display.toLowerCase();
        if (usedGiven.has(gKey) || (reservedSigGiven && gKey === reservedSigGiven)) continue;
        if (strictParts && exclGiven.has(gKey)) continue;

        for (const src of sSources) {
          for (const s of src.list) {
            const sKey = s.display.toLowerCase();
            if (usedSurnames.has(sKey) || (reservedSigSurname && sKey === reservedSigSurname)) continue;
            if (strictParts && exclSurnames.has(sKey)) continue;

            const formatted = formatCandidate(pattern, gender, g, s, src.isCompound, idx);
            const dKey = formatted.display.toLowerCase();
            if (
              usedDisplays.has(dKey) ||
              exclDisplays.has(dKey) ||
              (reservedSigDisplay && dKey === reservedSigDisplay) ||
              isBlocked(formatted.display)
            ) {
              continue;
            }
            if (usedSurnames.has(formatted.surnameKey) || (reservedSigSurname && formatted.surnameKey === reservedSigSurname)) continue;
            if (strictParts && exclSurnames.has(formatted.surnameKey)) continue;

            chosenGiven = g;
            chosenSurname = s;
            chosenDisplay = formatted.display;
            chosenMeaning = formatted.meaning;
            chosenSurnameKey = formatted.surnameKey;
            usedInitial = !src.isCompound && pattern === 'initial' && initialDeck.length > 0;
            usedHonorific = !src.isCompound && pattern === 'honorific' && Boolean(honorificDecks);
            return true;
          }
        }
      }
      return false;
    };

    // Tier 1: fresh given name AND fresh surname AND fresh full display.
    let found = tryPick(true);
    // Tier 2: allow reusing individual parts across history if exhausted, while strictly forbidding
    // any previously shown full display AND keeping every given/surname unique within this batch.
    if (!found) {
      found = tryPick(false);
    }
    // Tier 3: extreme pool exhaustion — pair with a distinct middle initial so full display is never repeated.
    if (!found) {
      outerFallback: for (const g of gList) {
        for (const s of surnameDeck) {
          for (const mid of FALLBACK_INITIALS) {
            const cand = isNonLatin ? `${g.display} ${s.display}` : `${g.display} ${mid} ${s.display}`;
            const dKey = cand.toLowerCase();
            if (!usedDisplays.has(dKey) && !exclDisplays.has(dKey) && !isBlocked(cand)) {
              chosenGiven = g;
              chosenSurname = s;
              chosenDisplay = cand;
              chosenMeaning = g.meaning;
              chosenSurnameKey = s.display.toLowerCase();
              found = true;
              break outerFallback;
            }
          }
        }
      }
    }

    if (!found || !chosenGiven || !chosenSurname) {
      const g = gList[idx % gList.length]!;
      const s = surnameDeck[idx % surnameDeck.length]!;
      chosenGiven = g;
      chosenSurname = s;
      chosenDisplay = `${g.display} ${s.display}`;
      chosenMeaning = g.meaning;
      chosenSurnameKey = s.display.toLowerCase();
    }

    if (usedInitial) initialIdx += 1;
    if (usedHonorific) honorificCursor[gender] += 1;

    usedDisplays.add(chosenDisplay.toLowerCase());
    usedGiven.add(chosenGiven.display.toLowerCase());
    usedSurnames.add(chosenSurnameKey);

    const transliteration =
      isNonLatin && chosenGiven.transliteration && chosenSurname.transliteration
        ? `${chosenGiven.transliteration} ${chosenSurname.transliteration}`
        : isNonLatin
          ? chosenGiven.transliteration ?? chosenSurname.transliteration ?? null
          : null;

    items.push({
      id: makeGeneratedId('person', seed, idx, paramBag),
      kind: 'person',
      language: req.language,
      display: chosenDisplay,
      transliteration,
      gender,
      meaning: capWords(chosenMeaning, 20),
      seedRef: `det:${seed}:${idx}`,
    });
  }
  return items;
}

function generateEpigraphs(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
): EpigraphItem[] {
  const items: EpigraphItem[] = [];
  const used = new Set<string>();
  const allGiven = [...pool.given.f, ...pool.given.m, ...pool.given.n];

  for (let idx = 0; idx < req.count; idx++) {
    let entry = pick(rng, pool.epigraphs);
    for (let tries = 0; tries < 12 && used.has(entry.text); tries++) {
      entry = pick(rng, pool.epigraphs);
    }
    used.add(entry.text);
    // Vary the invented attribution on overflow so batches stay fresh.
    const attributedTo =
      idx < pool.epigraphs.length
        ? entry.attributedTo
        : `${pick(rng, allGiven).display} ${pick(rng, pool.surnames).display}`;

    items.push({
      id: makeGeneratedId('epigraph', seed, idx, paramBag),
      language: req.language,
      text: entry.text,
      attributedTo,
    });
  }
  return items;
}

function interpolateFrameValue(
  template: string,
  pool: LanguagePool,
  rng: () => number,
  era?: string,
): string {
  const allGiven = [...pool.given.f, ...pool.given.m, ...pool.given.n];
  return template
    .replace(/\{ref\}/g, () => formatRefNumber(rng, 'REF'))
    .replace(/\{date\}/g, () => formatDateStamp(rng, era))
    .replace(/\{place\}/g, () => pick(rng, pool.places).display)
    .replace(/\{person\}/g, () => `${pick(rng, allGiven).display} ${pick(rng, pool.surnames).display}`);
}

function generateFrames(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
): FrameItem[] {
  const frameKind: FrameKind = req.frameKind ?? 'letterhead';
  const templates = pool.frames[frameKind];
  const items: FrameItem[] = [];

  for (let idx = 0; idx < req.count; idx++) {
    const tpl = templates[randInt(rng, templates.length)]!;
    const fields: FrameField[] = tpl.fields.slice(0, 8).map((f) => ({
      label: f.label,
      value: interpolateFrameValue(f.value, pool, rng, req.era),
    }));
    items.push({
      id: makeGeneratedId(frameKind, seed, idx, paramBag),
      kind: frameKind,
      language: req.language,
      fields,
    });
  }
  return items;
}

interface EraStoryCraft {
  readonly locations: readonly string[];
  readonly objects: readonly string[];
  readonly roles: readonly string[];
  readonly pressures: readonly string[];
  readonly visual: {
    readonly environments: readonly string[];
    readonly lighting: readonly string[];
    readonly palettes: readonly string[];
    readonly wardrobe: readonly string[];
    readonly mapFeatures: readonly string[];
  };
}

const ERA_STORY_CRAFT: Readonly<Record<EraProfileId, EraStoryCraft>> = {
  contemporary: {
    locations: [
      'a glass-walled probate office overlooking a wet ring road',
      'the closed reading room of a municipal archive after five',
      'an unheated storage unit off a suburban service road',
      'a corner booth in an all-night diner beside the motorway',
      'the quiet waiting room outside a hospital records desk',
      'a rain-streaked ferry terminal ten minutes before the last crossing',
    ],
    objects: [
      'an unredacted property valuation printed on cheap office paper',
      'a saved voicemail recording on a cracked prepaid phone',
      'a keycard audit log showing an entry at 2:14 a.m.',
      'a notarised power of attorney signed in unfamiliar handwriting',
      'a hospital discharge band tucked inside a dog-eared paperback',
      'a sealed thumb drive taped beneath a kitchen drawer',
    ],
    roles: [
      'an estate liquidator',
      'a regional planning auditor',
      'a hospital archivist',
      'an insurance adjuster',
      'a freelance court transcriber',
    ],
    pressures: [
      'before the morning probate filing closes',
      'before the building’s security footage cycles out at midnight',
      'before the municipal council votes on the rezoning',
      'before the overnight courier reaches the regional office',
    ],
    visual: {
      environments: [
        'brutalist concrete civic facades and rain-darkened asphalt reflecting muted sodium streetlamps',
        'a sparse modern interior with brushed steel, venetian blinds, and stacked archival boxes',
        'glass commuter concourses and steel-truss footbridges seen under heavy low cloud',
        'a modest coastal terrace of pebble-dash houses above wet tarmac and low concrete sea walls',
      ],
      lighting: [
        'cool overcast north-window daylight with soft architectural shadow falloff',
        'pale late-afternoon sun raking low across wet concrete and glass',
        'muted dusk blue-hour ambient light balanced against a single warm tungsten desk lamp',
        'flat pre-dawn silver light draining colour to restrained tonal greys',
      ],
      palettes: [
        'slate grey, bone white, oxidized copper, and deep graphite',
        'muted concrete, faded navy, warm paper cream, and charcoal black',
        'pale mist grey, wet asphalt, rust terracotta, and cold silver',
        'chalk white, dark pine, steel blue, and understated ochre',
      ],
      wardrobe: [
        'an unlined wool overcoat over a plain dark knit sweater',
        'a weathered canvas field jacket and rain-damp scarf',
        'a practical tailored blazer with rolled cuffs and worn leather satchel',
      ],
      mapFeatures: [
        'ring roads, commuter rail lines, canal locks, municipal blocks, and contour elevations',
      ],
    },
  },
  victorian: {
    locations: [
      'a damp solicitor’s chambers off a quiet brick court',
      'the soot-streaked waiting room of a branch-line railway junction',
      'a mahogany drawing room kept shuttered during half-mourning',
      'the cramped gallery above a shipbroker’s counting house',
      'a gas-lit apothecary back room smelling of camphor and clove',
      'the stone vestry of a parish church before evensong',
    ],
    objects: [
      'a ribbon-tied codicil dated three days after the funeral',
      'a pawn ticket for a mourning locket engraved with someone else’s initials',
      'a ship’s surgeon’s logbook with two pages cut clean at the spine',
      'a half-burned coal-merchant’s promissory note',
      'a railway cloakroom claim stub marked Hold Until Called For',
      'a silver-plate daguerreotype with the second figure scratched away',
    ],
    roles: [
      'a junior chancery clerk',
      'a parish vestryman',
      'a railway telegraphist',
      'a widowed boarding-house keeper',
      'a marine insurance surveyor',
    ],
    pressures: [
      'before the six-o’clock mail train clears the viaduct',
      'before the magistrate signs the coroner’s warrant',
      'before the estate auction opens at noon',
      'before the parish banns are read a third time on Sunday',
    ],
    visual: {
      environments: [
        'soot-darkened London brick terraces, cast-iron railings, and damp York-stone flags',
        'timber-panelled chambers lined with deed boxes, brass scales, and tall sash windows',
        'an iron-and-glass railway train shed veiled in thin coal smoke and winter drizzle',
        'a narrow cobblestone alley descending toward stone wharves and rigged timber hulls',
      ],
      lighting: [
        'low coal-fire warmth meeting cold blue winter daylight through tall mullioned glass',
        'pale winter morning light cutting obliquely through thin coal haze',
        'single green-shaded brass desk lamp illuminating dark timber against deep shadow',
        'diffuse overcast Thames-valley light picking out wet slate roofs and damp mortar',
      ],
      palettes: [
        'lampblack ink, aged rag ivory, soot umber, and muted Prussian blue',
        'warm walnut sepia, bone parchment, verdigris grey, and dull iron',
        'smoked ochre, slate charcoal, dried crimson wax, and cream paper',
        'deep bottle green, ash grey, warm tallow cream, and dark mahogany',
      ],
      wardrobe: [
        'a heavy woollen Inverness coat, starched collar, and dark tweed waistcoat',
        'a high-necked dark serge dress with a plain wool shawl and kid gloves',
        'a brushed frock coat, worn linen cuffs, and silver-rimmed spectacles',
      ],
      mapFeatures: [
        'parish boundaries, turnpike roads, railway sidings, gasworks, timber wharves, and tidal soundings',
      ],
    },
  },
  regency: {
    locations: [
      'the cold stone orangery at the far end of a country estate',
      'a private parlour at a coaching inn on the Bath turnpike',
      'the estate steward’s office stacked with folded rent-rolls',
      'a candlelit card room emptied after the final rubber',
      'the gravelled stable yard before the post-chaise horses are harnessed',
      'a tall Georgian townhouse morning room overlooking wet plane trees',
    ],
    objects: [
      'an unsealed marriage settlement missing the elder brother’s countersignature',
      'a club wager book with one column blotted out in fresh ink',
      'an ivory miniature hidden inside the false lid of a snuffbox',
      'a post-chaise bill paid in foreign gold coin',
      'a steward’s rent-roll listing three tenant farms quietly mortgaged',
      'a packet of folded letters tied in faded black silk riband',
    ],
    roles: [
      'an estate land-agent',
      'a half-pay naval lieutenant',
      'a Bath portrait miniaturist',
      'a solicitor’s articled clerk',
      'a companion to an ageing dowager',
    ],
    pressures: [
      'before the assembly rooms open at eight',
      'before the morning post leaves for London',
      'before the Quarter Day rents fall due',
      'before the family solicitor arrives from Lincoln’s Inn',
    ],
    visual: {
      environments: [
        'honey-coloured Bath limestone crescents, fanlight doorways, and damp wrought-iron balconies',
        'a high-ceilinged Georgian library with plaster cornices, tall sash windows, and polished parquet',
        'a misty English parkland drive flanked by bare elms and a Palladian stone bridge',
        'an austere coastal assembly terrace above chalk cliffs and grey channel water',
      ],
      lighting: [
        'crisp low winter sun raking across fluted limestone and long gravel shadows',
        'soft beeswax candlelight warming gilt mouldings against twilight blue windows',
        'cool grey morning light falling cleanly across tall paned glass and linen curtains',
        'late-afternoon autumn sun slanting through tall beech trees onto damp stone',
      ],
      palettes: [
        'warm Bath stone, iron gall sepia, slate blue, and cream laid paper',
        'muted sage, antique ivory, walnut brown, and deep indigo',
        'chalk grey, faded rose madder, charcoal ink, and pale gold ochre',
        'pale celadon, burnt umber, linen white, and dark graphite',
      ],
      wardrobe: [
        'a double-breasted superfine wool riding coat, linen cravat, and Hessian boots',
        'a high-waisted muslin gown under a dark wool pelisse and plain straw bonnet',
        'a tailored bottle-green greatcoat with brass buttons and riding gloves',
      ],
      mapFeatures: [
        'turnpike milestones, manor boundaries, parkland copses, coach roads, and parish churches',
      ],
    },
  },
  medieval: {
    locations: [
      'the cold stone scriptorium after the candle bell has rung',
      'a timbered toll-gate house beside a swollen river ford',
      'the cellarage beneath a wool-merchant’s hall',
      'a draughty cloister walk smelling of damp limewash and tallow',
      'the bailiff’s solar above a muddy market shambles',
      'a roadside chapel where pilgrims dry wet cloaks by the brazier',
    ],
    objects: [
      'a wax-sealed charter whose jagged border fails to match the abbey counter-foil',
      'a hazel tally stick notched unevenly between bailiff and reeve',
      'a lead pilgrim’s ampulla packed with red wax instead of oil',
      'a vellum leaf scraped clean and overwritten in fresh oak-gall ink',
      'a silver groat clipped so neatly only half the crown remains',
      'an iron chest key stitched inside the hem of a coarse wool hood',
    ],
    roles: [
      'a manor bailiff',
      'a travelling scrivener',
      'a wool-staple weigher',
      'an abbey cellarer',
      'a bridge-warden’s deputy',
    ],
    pressures: [
      'before the manor court convenes at prime',
      'before the river ice breaks and takes the wooden ferry cable',
      'before the bishop’s visitation reaches the abbey gate',
      'before the winter market toll-gates shut at dusk',
    ],
    visual: {
      environments: [
        'weathered rubble-stone curtain walls, timber jetties, and steep slate roofs above winter mud',
        'a vaulted stone scriptorium with oak lecterns, scraped calfskin, and narrow lancet slits',
        'a low timber-framed market square under woodsmoke and grey drizzle',
        'a stone packhorse bridge spanning dark peat water toward a hillside abbey ruin',
      ],
      lighting: [
        'narrow shaft of cold northern daylight piercing a deep-set stone embrasure',
        'low hearth-ember glow against damp limewashed stone and dark oak beams',
        'pale winter dawn breaking thinly over frosted thatch and stone battlements',
        'overcast pewter sky lending even, austere relief to carved stonework',
      ],
      palettes: [
        'oak-gall black, unbleached vellum, raw umber, and muted vermilion',
        'charcoal soot, weathered limestone, deep madder red, and slate grey',
        'aged calfskin, iron grey, forest moss, and dull ochre earth',
        'bone white, dark walnut, tarnished pewter, and faded ultramarine',
      ],
      wardrobe: [
        'a heavy undyed woollen mantle clasped with plain iron over a dark kirtle',
        'a belted russet tunic, waxed leather scribal pouch, and weathered hood',
        'a fur-trimmed merchant’s houppelande damp at the hem from winter rain',
      ],
      mapFeatures: [
        'walled burghs, packhorse tracks, river fords, abbey granges, beacon hills, and forest bounds',
      ],
    },
  },
  interwar: {
    locations: [
      'the tiled lobby of a grand station hotel at 2 a.m.',
      'a shuttered photographic darkroom above a print shop',
      'the smoking compartment of an overnight sleeper stalled at a frontier',
      'a terrazzo-floored shipping office smelling of stale tobacco and carbon paper',
      'the empty mezzanine of a jazz hall while chairs are stacked on tables',
      'a rain-washed harbour customs shed under bare hanging bulbs',
    ],
    objects: [
      'a pawned Leica camera with three unexposed frames still wound on the spool',
      'a carbon-copy manifest with one wooden crate struck out in grease pencil',
      'a torn cloakroom check from a riverfront club closed last winter',
      'a linen-bound passport stamped at two frontiers forty minutes apart',
      'a privately cut gramophone acetate disc wrapped in newsprint',
      'a heavy hotel room key still chained to a leather fob from another capital',
    ],
    roles: [
      'a night-desk hotel clerk',
      'a commercial news photographer',
      'a freight-forwarding clerk',
      'a displaced conservatory pianist',
      'a municipal censor’s translator',
    ],
    pressures: [
      'before the morning steamer casts off from the mole',
      'before the morning edition locks its lead plates',
      'before the border police swap shifts at five',
      'before the telegraph exchange opens at seven',
    ],
    visual: {
      environments: [
        'geometric Art Deco stone facades, wet tram tracks, and steamed cafe windows at dusk',
        'an oak-and-brass railway dining car gliding past dark industrial canals',
        'a shadowed newsroom desk cluttered with galley proofs, glass ashtrays, and steel filing cabinets',
        'rain-slick harbour quays, riveted iron cranes, and white steam rising from docked hulls',
      ],
      lighting: [
        'hard directional tungsten spotlight cutting crisp diagonal venetian-blind shadows',
        'wet streetlamp specular sheen across dark tramlines and raincoats at midnight',
        'cool silver overcast morning light filtering through high factory clerestory glass',
        'low amber cafe-window spill against deep indigo twilight streets',
      ],
      palettes: [
        'silver-gelatin black, warm newsprint cream, tobacco brown, and gunmetal grey',
        'deep espresso, bone ivory, bruised teal, and muted tarnished brass',
        'charcoal shadow, cold platinum grey, burgundy ink, and warm ivory',
        'Prussian night blue, wet slate, nicotine ochre, and crisp paper white',
      ],
      wardrobe: [
        'a belted gabardine trench coat, tilted wool felt hat, and leather gloves',
        'a bias-cut dark crepe dress under a structured tweed coat with fur collar',
        'a double-breasted flannel suit, loose necktie, and scuffed oxford brogues',
      ],
      mapFeatures: [
        'tramways, rail terminals, canal basins, customs quays, boulevards, and frontier checkpoints',
      ],
    },
  },
  coldwar: {
    locations: [
      'a concrete municipal reading room facing an empty plaza',
      'the unheated basement archive of a trade ministry',
      'a smoky railway buffet near a divided sector boundary',
      'a listening-post break room lined with steel lockers and Bakelite clocks',
      'a windswept concrete ferry slipway on a grey northern coast',
      'a dentist’s waiting room used as an unscheduled cutout',
    ],
    objects: [
      'a microdot film chip lifted from beneath a commemorative postage stamp',
      'a reel of quarter-inch magnetic tape spliced cleanly mid-sentence',
      'a diplomatic courier receipt signed with a retired clearance code',
      'a folded transit pass stamped for a crossing that closed last Tuesday',
      'a mimeographed duty roster smudged with violet spirit ink',
      'a pocket shortwave frequency card annotated in red grease pencil',
    ],
    roles: [
      'a trade-delegation interpreter',
      'a meteorological radio operator',
      'a university cartographer',
      'a night-shift telex clerk',
      'a retired customs inspector',
    ],
    pressures: [
      'before the midnight checkpoint barrier drops',
      'before the morning diplomatic bag is sealed',
      'before the next numbers broadcast repeats at 03:00',
      'before the ministry audit team arrives on the noon train',
    ],
    visual: {
      environments: [
        'austere postwar precast concrete blocks, wet cobblestones, and bare winter birches',
        'a cramped institutional office with steel desks, rotary telephone, and venetian blinds',
        'a foggy iron footbridge spanning dark canal water beside sodium security lamps',
        'a tiled underground railway platform deserted save for receding fluorescent reflections',
      ],
      lighting: [
        'flat winter Baltic overcast draining warmth from concrete and wet wool',
        'cold green-tinted fluorescent office light contrasting with dark rain-streaked glass',
        'isolated overhead streetlamp pool cutting through damp nocturnal mist',
        'pale late-winter afternoon glare raking low across modernist concrete grids',
      ],
      palettes: [
        'cold graphite, damp concrete grey, faded olive drab, and newsprint off-white',
        'silver halide black, frost white, bruised steel blue, and rust red',
        'charcoal ink, institutional pale green, ash grey, and dark walnut',
        'slate indigo, bone paper, dull ochre, and iron black',
      ],
      wardrobe: [
        'a boxy charcoal wool overcoat, plain homburg, and worn leather briefcase',
        'a heavy belted loden coat, knitted headscarf, and practical low boots',
        'a rumpled grey flannel jacket over a dark turtleneck and thick-framed glasses',
      ],
      mapFeatures: [
        'sector boundaries, rail spurs, bridge crossings, industrial yards, and radio towers',
      ],
    },
  },
  scifi: {
    locations: [
      'a decommissioned atmospheric lock overlooking dry salt flats',
      'the hydroponic service catwalk beneath the habitat’s outer hull',
      'a crowded municipal water-allocation kiosk before curfew',
      'a quiet orbital freight lounge smelling of ozone and recycled cedar',
      'the paper-archive annex kept offline from the civic mesh',
      'a coastal desalination pier during low-tide maintenance',
    ],
    objects: [
      'an airlock telemetry chip with forty-two seconds cleanly overwritten',
      'a forged water-ration chit bearing an expired orbital governor’s seal',
      'a cracked glass seed-vault ampoule from the quarantined ring garden',
      'a black-market transit credential still synced to a missing courier',
      'a hand-typed paper flight manifest smuggled off the orbital lift',
      'a worn radiation dosimeter clipped to a child’s rain parka',
    ],
    roles: [
      'a hull-seam inspector',
      'a municipal water-ledger auditor',
      'an off-grid data archivist',
      'a freight-shuttle loadmaster',
      'a seed-bank botanist',
    ],
    pressures: [
      'before the next orbital transfer window closes in four hours',
      'before the district mesh runs its nightly checksum sweep',
      'before the storm shutters lock the coastal seawall until dawn',
      'before the quarantine inspector seals deck four',
    ],
    visual: {
      environments: [
        'weathered brushed-titanium bulkheads, glass observation bays, and vast arid coastlines beyond',
        'monolithic concrete tidal barriers and minimalist solar towers rising from grey surf',
        'a hushed archival vault of anodized aluminium shelving lit by recessed vertical light strips',
        'industrial orbital dock gantries framed cleanly against pale atmospheric curvature',
      ],
      lighting: [
        'stark high-altitude sunlight casting razor-sharp architectural shadow planes',
        'cool diffused skylight through frosted polycarbonate panels onto matte concrete',
        'clinical low-kelvin corridor strip light balanced against deep cobalt twilight glass',
        'pale silver overcast marine haze softening monumental steel and concrete forms',
      ],
      palettes: [
        'titanium grey, chalk white, deep obsidian, and restrained signal amber',
        'pale mineral blue, matte graphite, salt ivory, and oxidized bronze',
        'cold silver, charcoal black, muted sage glass, and bone paper',
        'storm slate, bleached sand, iron black, and faint vermilion detail',
      ],
      wardrobe: [
        'a matte weatherproof utility parka with high collar and numbered sleeve tab',
        'a clean-cut slate-grey jumpsuit under a worn woven wool overshirt',
        'minimalist layered technical linen with heavy magnetic-clasp boots',
      ],
      mapFeatures: [
        'seawall sectors, transit rings, desalination basins, dry-dock berths, and elevation contours',
      ],
    },
  },
  fantasy: {
    locations: [
      'a stone boundary-house where the parish road meets the flooded fen',
      'the bell-ringer’s loft above an old slate-roofed minster',
      'a surveyor’s cottage built into the abutment of a ruined aqueduct',
      'the cold salt-cellar beneath an inland river priory',
      'an overgrown walled orchard whose iron gate is chained from the inside',
      'a lantern-lit ferryman’s shelter beside black peat water',
    ],
    objects: [
      'an iron-bound tithe-book recording a debt paid in salt and bone',
      'a stoppered phial of river silt that settles toward whichever door opened last',
      'a charcoal rubbing of a lintel stone where a family name was chiselled off',
      'a small silver handbell whose clapper was wrapped in raw linen before burial',
      'a brass surveyor’s plummet stained dark from peat water',
      'a damp guild charter sealed in black beeswax no living clerk recognizes',
    ],
    roles: [
      'a parish boundary-surveyor',
      'a bell-founder’s apprentice',
      'a fenland lock-keeper',
      'an estate herbalist',
      'a travelling clock-mender',
    ],
    pressures: [
      'before the winter equinox tide floods the causeway',
      'before the bell-wardens toll the curfew hour',
      'before the frost locks the sluice gates until spring',
      'before the manor heirs gather to break the vault seal',
    ],
    visual: {
      environments: [
        'weathered black-slate spires, moss-darkened stone causeways, and wind-bent hawthorn over peat water',
        'a high timbered garret filled with brass astrolabes, dried herbs, and tall leaded casements',
        'an ancient stone cloister garden half-reclaimed by winter bramble and iron grilles',
        'steep narrow hill-town roofs terraced above a dark gorge and single arched bridge',
      ],
      lighting: [
        'thin silver winter moonbreak picking out wet slate, frost, and dark stone reliefs',
        'low raking autumn sun through bare birch boughs across damp granite masonry',
        'single tallow-flame warmth inside a stone doorway against deep indigo twilight',
        'heavy pewter storm light holding stark contrast between pale limestone and black water',
      ],
      palettes: [
        'iron black, aged bone cream, peat umber, and dark moss viridian',
        'charcoal ink, cold slate blue, tarnished silver, and dried ochre',
        'deep indigo, warm tallow ivory, raw sienna, and weathered stone grey',
        'soot black, parchment white, muted oxblood, and damp lichen green',
      ],
      wardrobe: [
        'a heavy waxed-wool cloak, high leather boots, and brass-buckled satchel',
        'a dark homespun coat with horn buttons and linen scarf stained with road dust',
        'a tailored black woollen doublet, fingerless knit mittens, and slate-grey shawl',
      ],
      mapFeatures: [
        'ancient causeways, ruined watchtowers, peat fens, parish bounds, stone bridges, and ridge contours',
      ],
    },
  },
};

const PROMPT_TEMPLATES: Readonly<Record<PromptKind, readonly { title: string; prompt: string; hook: string }[]>> = {
  scene: [
    {
      title: 'Two Minutes Before Closing',
      prompt: 'In {location} in {place}, {personA} ({role}) expects an empty room—until {personB} slides {object} across the table {pressure}. Neither acknowledges the real reason they are there.{premiseClause}',
      hook: 'Anchor the tension in one small physical task one character refuses to stop doing.',
    },
    {
      title: 'Unannounced Inventory',
      prompt: '{personA} arrives at {location} to settle an overdue account in {place} and catches {personB} hiding {object}. Both know calling witnesses would ruin the wrong person.{premiseClause}',
      hook: 'Open mid-action so the reader infers the trespass before anyone speaks.',
    },
    {
      title: 'Waiting Out the Delay',
      prompt: 'Forced to share {location} in {place} {pressure}, {personA} notices {object} tucked into {personB}’s belongings—an item officially destroyed months ago.{premiseClause}',
      hook: 'Use the room’s sound and temperature to pace every silence between lines.',
    },
    {
      title: 'The Quiet Handover',
      prompt: '{personA}, working as {role} in {place}, meets {personB} inside {location} to return {object}. Halfway through, {personA} realizes the exchange is being watched from across the street.{premiseClause}',
      hook: 'Reveal the observer through a reflection, shadow, or shift in posture—never exposition.',
    },
    {
      title: 'After Everyone Else Has Left',
      prompt: 'In {location} near {place}, {personA} stays late to verify a routine entry and uncovers {object} left deliberately by {personB} {pressure}.{premiseClause}',
      hook: 'Let the character’s professional habit expose the clue faster than intuition would.',
    },
  ],
  conflict: [
    {
      title: 'The Cost of Protecting a Witness',
      prompt: 'To keep {personB} out of reach in {place}, {personA} must surrender {object} {pressure}—knowing the signature on it implicates {personA}’s own family.{premiseClause}',
      hook: 'Give both options an immediate, concrete price so neither reads as an easy moral win.',
    },
    {
      title: 'Two Stories, One Timetable',
      prompt: 'Inside {location} in {place}, both {personA} and {personB} claim rightful custody of {object}. Only one account fits the distance between the last two stops.{premiseClause}',
      hook: 'Break the lie through physical logistics—travel time, weather, or paperwork—not a hunch.',
    },
    {
      title: 'A Forgery Done for Mercy',
      prompt: '{personA} discovers {personB} altered records in {place} using {object} to shield a third party. Reporting it saves {personA}’s position as {role}; concealing it makes them an accomplice.{premiseClause}',
      hook: 'Make the opponent’s motive calm, practical, and uncomfortably persuasive.',
    },
    {
      title: 'The Debt Called Early',
      prompt: '{personB} walks into {location} in {place} holding {object} and demands the favour {personA} swore never to repay—{pressure}.{premiseClause}',
      hook: 'Force the decision before the scene’s external clock runs out.',
    },
    {
      title: 'Divided Jurisdiction',
      prompt: 'When {object} surfaces in {place}, {personA} wants it sealed inside {location} while {personB} intends to make it public {pressure}. Both believe the other is being naïve.{premiseClause}',
      hook: 'Let each character win one point of the argument before the true fault line shows.',
    },
  ],
  opening: [
    {
      title: 'What Should Not Be on the Desk',
      prompt: 'Begin the chapter inside {location} in {place} at the exact second {personA} sees {object} resting where nobody without a key could have placed it.{premiseClause}',
      hook: 'Start with a concrete physical verb and withhold the backstory for at least two paragraphs.',
    },
    {
      title: 'Answered by the Wrong Person',
      prompt: '{personA} travels to {place} expecting {personB} at {location}, only to be greeted by a stranger who hands over {object} and uses a name {personA} dropped ten years ago.{premiseClause}',
      hook: 'Establish one unmistakable sensory detail in the first three sentences.',
    },
    {
      title: 'Packed Without Asking',
      prompt: 'The morning after leaving {place}, {personA} opens their coat or case and finds {object}—slipped there by {personB} {pressure}.{premiseClause}',
      hook: 'Bridge directly from what the character thought they had escaped in the prior chapter.',
    },
    {
      title: 'The Routine Broken Once',
      prompt: 'Open on {personA} doing their ordinary work as {role} in {place} with quiet competence—until {object} crosses their desk bearing {personB}’s handwriting.{premiseClause}',
      hook: 'Show the character’s normal rhythm for half a page so the disruption lands sharply.',
    },
    {
      title: 'Three Minutes Late to {place}',
      prompt: '{personA} reaches {location} just as {personB} walks out into the street, leaving {object} behind on the chair—still warm, or still wet from the rain.{premiseClause}',
      hook: 'Let what is absent from the room carry more weight than what remains.',
    },
  ],
  dialogue: [
    {
      title: 'Polite Conversation With a Third Listener',
      prompt: '{personA} and {personB} sit face-to-face in {location} in {place}. Both know {object} is within arm’s reach, yet neither can name it openly while a clerk or relative listens nearby.{premiseClause}',
      hook: 'Keep every sentence courteous on the surface and unmistakable in subtext.',
    },
    {
      title: 'The Missing Hour',
      prompt: 'In {place}, {personA} walks {personB} step by step through the evening {object} disappeared. {personB} stays composed and truthful—except for forty minutes that refuse to line up.{premiseClause}',
      hook: 'Drop an ordinary interruption—tea poured, a door knocked—right before the contradiction.',
    },
    {
      title: 'Terms of Silence',
      prompt: '{personA} offers {personB} clean passage out of {place} {pressure} in return for {object}. {personB} declines—and names a secret {personA} believed buried.{premiseClause}',
      hook: 'End the exchange on a quiet question that neither character dares answer.',
    },
    {
      title: 'Talking Over Paperwork',
      prompt: 'While reviewing routine documents in {location}, {personA} and {personB} negotiate custody of {object} using the formal vocabulary of {role} so no bystander understands the stakes.{premiseClause}',
      hook: 'Use brief, clipped dialogue beats interrupted by physical handling of papers or tools.',
    },
    {
      title: 'The Apology Nobody Believes',
      prompt: '{personB} tracks {personA} down in {place} to return {object} with a rehearsed apology. {personA} lets them finish—then asks the single factual question that unravels the story.{premiseClause}',
      hook: 'Give the liar too much detail in the wrong place; let the listener stay dangerously brief.',
    },
  ],
  twist: [
    {
      title: 'The Substitute Was Planted Early',
      prompt: 'After risking everything in {place} to recover {object} {pressure}, {personA} examines it in good light inside {location} and realizes {personB} swapped in a careful duplicate days earlier.{premiseClause}',
      hook: 'Tie the tell to a small habit or flaw introduced innocently earlier in the manuscript.',
    },
    {
      title: 'The Warning Came From Inside',
      prompt: 'Following the trail of {object} through {place}, {personA} expects to corner an adversary at {location}—and instead finds {personB} quietly cleaning up {personA}’s own past error.{premiseClause}',
      hook: 'Make the reveal reinterpret two earlier scenes without breaking a single established fact.',
    },
    {
      title: 'The Rule Bites Back',
      prompt: '{personA} bends one standing procedure of {role} in {place} to shield {personB}, and the automatic consequence locks down {location} with {object} still inside.{premiseClause}',
      hook: 'Honor the story’s institutional rules strictly—no lucky loophole.',
    },
    {
      title: 'Wrong Beneficiary',
      prompt: 'Everything in {place} pointed to {personB} stealing {object} for profit. Inside {location}, {personA} learns {personB} never stood to gain a penny—and was buying time for someone {personA} overlooked.{premiseClause}',
      hook: 'Shift the protagonist’s goal mid-chapter so the second half runs in a new direction.',
    },
    {
      title: 'Dated Before the Motive Existed',
      prompt: 'Examining {object} in {place}, {personA} notices a date stamp or postmark proving the plan was set in motion long before {personB} ever reached {location}.{premiseClause}',
      hook: 'Let the reader spot the date discrepancy one beat before the protagonist speaks it aloud.',
    },
  ],
  world: [
    {
      title: 'How Paper Moves in {place}',
      prompt: 'Show the unwritten etiquette inside {location} in {place} governing who is permitted to inspect or vouch for {object}, as {personA} ({role}) quietly tests {personB}’s credentials.{premiseClause}',
      hook: 'Reveal social hierarchy through a mundane form, queue, or gatekeeping gesture.',
    },
    {
      title: 'The Rhythm Everyone Plans Around',
      prompt: 'Daily life in {place} bends around one fixed municipal or seasonal schedule. Stage a brief beat where {personA} uses that predictable bottleneck to pass {object} to {personB} {pressure}.{premiseClause}',
      hook: 'Ground the setting in ordinary labour, transit, and weather rather than sweeping exposition.',
    },
    {
      title: 'Private Marks in Public Places',
      prompt: 'Illustrate how people who work in {location} leave discreet signals on margins, doors, or receipts regarding {object}—and the moment {personA} realizes {personB} has been leaving them for weeks.{premiseClause}',
      hook: 'Invent one tactile, repeatable mark that can recur as a quiet motif later in the book.',
    },
    {
      title: 'What Costs Extra After Dark',
      prompt: 'Sketch the small economy surrounding {location} in {place}: who stays open late, who turns a blind eye, and what {personA} must pay {personB} to move {object} without a record.{premiseClause}',
      hook: 'Use specific prices, trades, or favours to make the setting feel lived-in.',
    },
    {
      title: 'An Institution Showing Its Age',
      prompt: 'Describe {location} in {place} through what is broken, patched, or out-of-date while {personA} and {personB} argue over {object}. Let the building’s wear mirror the society around it.{premiseClause}',
      hook: 'Anchor world-building in friction—stuck latches, damp paper, or obsolete rules still enforced.',
    },
  ],
  'next-book': [
    {
      title: 'Sequel: The Truce Unravels in {place}',
      prompt: 'Eighteen months after Book One, the quiet settlement {personA} negotiated begins to crack when {object} surfaces inside {location} in {place}. {personB} arrives with evidence that the first book’s resolution spared the wrong architect.{premiseClause}',
      hook: 'Turn Book One’s hard-won victory into the exact fault line driving Book Two.',
    },
    {
      title: 'Sequel: Summoned Back to {place}',
      prompt: '{personA} has stepped away from life as {role}—until {personB} disappears while tracing {object} through {place}. Returning to {location}, {personA} discovers former allies now sit on opposite sides of the law.{premiseClause}',
      hook: 'Open through a newer character who knows the returning lead only by reputation.',
    },
    {
      title: 'Second Volume: The Other Side of the Ledger',
      prompt: 'Pivot Book Two onto {personB}, who lived with the quiet fallout of Book One in {place}. Holding {object}, they have until {pressure} to decide whether to warn {personA} or settle the debt alone.{premiseClause}',
      hook: 'Widen the series map to a neighbouring institution or social class left off-page in Book One.',
    },
    {
      title: 'Sequel: Reopening the Closed File',
      prompt: 'When a formal review reopens the inquiry settled in Book One, {personA} must trace {object} across {place} before {personB} gives testimony {pressure}. Every favour spent in the first book now comes due.{premiseClause}',
      hook: 'Elevate one minor surviving bystander from Book One into the sequel’s moral hinge.',
    },
    {
      title: 'Sequel: A Younger Claim to {object}',
      prompt: 'Years after the first volume, a new rival challenges authority over {object} in {place}. Drawn back into {location}, {personA} forms an uneasy partnership with {personB} before an old compromise becomes public scandal.{premiseClause}',
      hook: 'Plant a multi-book question in chapter one while still delivering a self-contained ending.',
    },
  ],
  'next-story': [
    {
      title: 'Standalone: The Patron’s Commission',
      prompt: 'In {place}, {personA}—a meticulous {role} who prefers staying invisible—is hired by {personB} to authenticate {object}, only to find it implicates the patron’s own household {pressure}.{premiseClause}',
      hook: 'Build the protagonist’s ordinary profession so doing their job honestly creates the crisis.',
    },
    {
      title: 'Standalone: One Winter in {place}',
      prompt: 'Tasked with clearing out {location} in {place} over a single winter, {personA} uncovers {object} locked in an unlisted room. Only {personB} knows why half the town wants the doors kept shut.{premiseClause}',
      hook: 'Bind the narrative to a hard calendar limit—thirty days, one season, or one audit.',
    },
    {
      title: 'Standalone: Breaking the House Rule',
      prompt: '{personA} makes a quiet living tidying inconvenient records in {place}, until {personB} brings {object} to {location} and asks them to prove a forgotten injustice instead.{premiseClause}',
      hook: 'Establish the protagonist’s personal code in chapter one—then force them to violate it by chapter three.',
    },
    {
      title: 'Standalone: Joint Executors',
      prompt: 'After an estranged benefactor dies in {place}, {personA} and {personB} are named co-executors of {location}. Neither inherits a share unless they return {object} to its rightful owner {pressure}.{premiseClause}',
      hook: 'Pair two leads who need each other’s competence while holding irreconcilable definitions of fairness.',
    },
    {
      title: 'Standalone: The Wrong Bag at Departure',
      prompt: 'On the evening {personA} plans to leave {place} for good, a chance mix-up at {location} leaves them carrying {object} belonging to {personB}—and pulls them into a crisis they could still walk away from.{premiseClause}',
      hook: 'Design the midpoint around the moment the protagonist has a clean exit and chooses to stay.',
    },
  ],
};

type PremiseDomain = 'maritime' | 'transit' | 'archive' | 'domestic' | 'espionage' | 'gothic' | 'speculative' | 'general';

interface PremiseExpansion {
  domain: PremiseDomain;
  anchor: string;
  sensoryOpening: string;
  physicalCue: string;
  complication: string;
  closingBeat: string;
  visualForeground: string;
  visualEnvironment: string;
  visualAtmosphere: string;
}

const PREMISE_DOMAIN_PACKS: Readonly<
  Record<
    PremiseDomain,
    {
      openings: readonly string[];
      cues: readonly string[];
      complications: readonly string[];
      closings: readonly string[];
      visFore: readonly string[];
      visEnv: readonly string[];
      visAtmos: readonly string[];
    }
  >
> = {
  maritime: {
    openings: [
      'Low salt mist rolls off the outer breakwater while rigging clicks steadily against wet timber pilings.',
      'Before the harbour bells strike the turn of the tide, oil-sheened water slaps against the lower stone steps.',
      'A damp easterly carries tar, brine, and diesel exhaust down the granite quay as lantern glass beads with spray.',
    ],
    cues: [
      'A salt-stiffened customs docket lies weighted beneath a brass parallel ruler, one column scraped thin by a knife blade.',
      'Damp twine still clings to the oilskin packet, and fresh harbour mud tracks across the floorboards toward the outer latch.',
      'Two tide-tables pinned side by side disagree by forty minutes—the exact window when the pilot launch slipped its mooring.',
    ],
    complications: [
      'Outside the frosted transom, a watchman’s boots pause at the top of the slipway, his storm lamp swinging once before steadying on the doorway.',
      'The harbourmaster’s whistle cuts through the fog two piers away, signaling that the outbound lock gates will close in less than twelve minutes.',
      'A deckhand who swore he never came ashore last night leans against the bollard across the lane, rolling an unlit matchstick between his knuckles.',
    ],
    closings: [
      'Force {personA} to choose before the tide turns: conceal the discrepancy to keep {personB} off the manifest, or hand it over and burn their own safe passage.',
      'Let the scene pivot when {personA} notices a dry watermark or folded receipt that proves {personB} was already aboard before the storm broke.',
      'End the beat with a physical exchange across the rain-slick sill where neither character names the real cargo aloud.',
    ],
    visFore: [
      'coiled hemp hawser, weathered brass harbour lantern, and salt-stained ledger pages spread across wet timber planks',
      'a waxed oilskin satchel resting beside an iron mooring cleat and tide-marked stone steps',
      'folded maritime charts weighted by a tarnished pocket compass on a scarred dockside table',
    ],
    visEnv: [
      'stone quay walls, dark schooner masts fading into sea fog, and glowing customs-house windows along the waterfront',
      'timber warehouse gables overhanging a slick cobblestone slipway and iron harbour cranes in misty distance',
      'narrow coastal piers receding into low silver surf beneath a slate-grey headland',
    ],
    visAtmos: [
      'drifting sea fret catching warm lantern reflections on damp flagstones and dark tidal water',
      'wind-driven spray and layered harbour mist softening distant rigging into delicate ink silhouettes',
      'cool pre-dawn maritime haze contrasting against amber oil-lamp pools along the pier',
    ],
  },
  transit: {
    openings: [
      'Under the iron-ribbed concourse roof, a departure board clacks through its final turnover while steam curls past the ticket barrier.',
      'Rain streaks the compartment glass as the night coach idles beside the border siding, brake valves hissing in the cold air.',
      'Yellow platform lamps throw long wet reflections across the ballast while the last porter wheels a nearly empty trolley down the concrete apron.',
    ],
    cues: [
      'A punched transit stub bears a station stamp from three towns back, though the ink on the luggage tag is barely dry.',
      'Inside the coat lining sits a folded timetable with two night connections circled in blunt red pencil and a third crossed out twice.',
      'The customs barrier clerk taps the counter twice with a rubber stamp whenever an inspector steps out of earshot.',
    ],
    complications: [
      'Two uniformed inspectors board at the rear vestibule, working forward seat by seat with clipboards held tight against their coats.',
      'A sharp whistle echoes down the platform: the express will pull clear of the junction in four minutes, with or without both passengers aboard.',
      'Through the steamed buffet window, {personB} spots a familiar overcoat waiting beside the luggage lockers—the one face that should never have known this route.',
    ],
    closings: [
      'Stage the decisive moment on the threshold of the moving carriage, where stepping aboard means abandoning {object} and staying behind means answering questions.',
      'Let {personA} test {personB}’s alibi using nothing more than a mismatched platform number and a half-second hesitation.',
      'Close on the quiet click of the compartment latch as the train gathers speed and the station lights blur past.',
    ],
    visFore: [
      'a scuffed leather valise, folded railway timetable, and punched brass-edged pass resting on a damp wooden bench',
      'a rain-beaded carriage window frame with gloved hands clutching a tied parcel beside a corridor brass rail',
      'iron platform bollards, glistening slate paving, and a dropped leather glove near the yellow safety line',
    ],
    visEnv: [
      'soaring vaulted iron-and-glass station arches, idling dark passenger coaches, and distant signal gantries in wet mist',
      'a rain-slick border checkpoint booth, lowered striped barrier arm, and narrow timber waiting shed beside dark pines',
      'long perspective rails converging under misty overhead catenary wires and glowing signal lamps',
    ],
    visAtmos: [
      'billowing locomotive steam and rain-soaked air diffusing pools of tungsten lamp glow across wet stone',
      'crisp midnight chill with gleaming rail reflections and drifting mist beneath high iron trusses',
      'hushed late-hour transit stillness broken only by distant signal glow and wet platform shadows',
    ],
  },
  archive: {
    openings: [
      'Dust hangs motionless in the narrow slant of afternoon light falling between tall oak shelving and rows of linen-bound boxes.',
      'The reading room smells of dry calfskin, iron-gall ink, and cedarwood drawers as a brass banker’s lamp buzzes softly overhead.',
      'Outside the high leaded windows, wind rattles the courtyard plane trees while pages rustle dryly across the baize-covered table.',
    ],
    cues: [
      'A razor-clean stub remains inside the sewn binding where a single folio was removed years ago, leaving only an offset smudge of red wax on the facing leaf.',
      'Two marginal annotations in different hands argue over the same boundary line, one dated six days before the inquiry officially opened.',
      'Beneath the catalog slip rests a faint graphite rubbing of an official seal that never appeared in the published minutes.',
    ],
    complications: [
      'The head archivist’s key ring jingles at the far end of the gallery; closing bell is ten minutes away, and overnight removals require a counter-signature.',
      'A clerk brings a fresh ledger stack to the next desk and lingers too long pretending to re-tie a cotton ribbon.',
      'Comparing the two dates side by side reveals that whoever filed the index card also altered the provenance sheet.',
    ],
    closings: [
      'Force {personA} to decide whether to transcribe the missing passage in haste, slip the loose leaf into their folio, or confront {personB} before the vault locks.',
      'Let the turning point arrive in total silence when {personA} holds a single page up to the lamp and discovers a hidden watermark.',
      'End as the iron gallery shutters come down, leaving both characters on the same side of a locked reading room.',
    ],
    visFore: [
      'an open cloth-bound ledger with a brass magnifying glass, silk bookmark ribbons, and tied bundles of cream correspondence on green baize',
      'folded architectural maps pinned with brass weights beside an inkwell, steel dip pen, and cracked red wax seal',
      'stacked archival folios with hand-numbered spine labels and a single loose engraved sheet catching oblique lamp light',
    ],
    visEnv: [
      'towering dark oak bookcases, rolling iron gallery ladders, and tall arched windows overlooking misty stone rooftops',
      'a narrow vaulted manuscript room lined with wooden map chests, brass sconces, and leaded glass clerestories',
      'quiet municipal registry corridors with tall pigeonhole cabinets, worn parquet floors, and tall shadowed doors',
    ],
    visAtmos: [
      'slanted shafts of pale window light illuminating drifting paper dust against deep walnut shadows',
      'warm green-shaded desk light carving an intimate island of gold inside an otherwise hushed dark archive',
      'quiet dry stillness, fine shadow gradations across antique paper fibers and carved timber shelves',
    ],
  },
  domestic: {
    openings: [
      'Late afternoon light falls across pale squares on the wallpaper where framed photographs hung for forty winters, dust-free outlines still marking every nail.',
      'A kettle ticks quietly as it cools on the tiled range while cardboard tea-chests and rolled rugs crowd the narrow hallway.',
      'Cold air seeps beneath the garden door, carrying the sharp scent of wet cedar and dead leaves into rooms that have not been aired since autumn.',
    ],
    cues: [
      'Tucked inside the false back of the linen drawer is a ribbon-bound bundle of receipts, keys, and one unmailed envelope addressed in careful pencil.',
      'On the kitchen doorframe, faint pencil height-marks stop abruptly at a single year nobody in the family ever mentions at dinner.',
      'A chipped porcelain dish on the mantelpiece holds three unfamiliar brass keys tagged with faded cloth labels.',
    ],
    complications: [
      'The estate agent’s car crunches onto the gravel outside half an hour early, leaving almost no time to decide what stays with the house.',
      '{personB} steps into the doorway holding an empty crate, immediately noticing that {personA} has closed the ledger flat against the table.',
      'A neighbour knocks softly at the back porch with an old borrowed toolbox—and mentions in passing a visitor who came here the week before the funeral.',
    ],
    closings: [
      'Build the scene around the small, ordinary chore of sorting cupboards until one guarded object forces forty years of polite silence to break.',
      'Let {personA} offer a quiet compromise that reveals how much they are still hiding from {personB}.',
      'Close on a small physical gesture—folding a cloth, pocketing a key, or leaving one drawer open—that redefines the relationship.',
    ],
    visFore: [
      'an open wooden keepsake box, folded linen handkerchiefs, tarnished house keys, and handwritten envelopes arranged on a sunlit pine table',
      'stacked packing crates, a half-empty china cabinet, and a worn wool coat draped across a bentwood chair',
      'a weathered oak sideboard with faded rectangular sun-marks on the plaster wall above and an unsealed letter resting beside a glass vase',
    ],
    visEnv: [
      'a quiet timber-framed parlour with tall sash windows overlooking an overgrown winter garden and slate-roofed cottages',
      'a sun-washed narrow hallway with worn floorboards, stacked framed prints leaning against wainscoting, and an open staircase',
      'an intimate coastal cottage interior with painted beadboard walls, rain-streaked panes, and quiet domestic stillness',
    ],
    visAtmos: [
      'soft oblique winter sunlight resting on dust motes, pale plaster walls, and lived-in timber grain',
      'quiet overcast northern light creating gentle pearlescent shadows and understated emotional warmth',
      'late-day golden shafts cutting across an emptied room to highlight small lingering traces of human life',
    ],
  },
  espionage: {
    openings: [
      'Sodium streetlamps buzz over wet asphalt while a tram rattles past the corner kiosk, drowning out voices for exactly six seconds.',
      'In the corner booth of a half-empty café near the ministry square, condensation fogs the plate glass from the outside in.',
      'A cold drizzle beads on dark wool shoulders as footsteps echo unevenly down the concrete stairwell beneath the post office.',
    ],
    cues: [
      'Three numerals penciled inside the margin of a pocket newspaper match a frequency schedule that was supposed to be retired on Tuesday.',
      'The duplicate key feels slightly too light in the palm—freshly filed brass disguised with lampblack along the teeth.',
      'A folded teletype slip carries the right routing prefix but the wrong clerk’s initials in the bottom corner.',
    ],
    complications: [
      'Across the square, a parked sedan’s side lights blink once—not a warning from an ally, because the pre-arranged signal was two short flashes.',
      'The waiter refills the water carafe and leaves a folded check with a small pencil tick beside the tax line, signaling that the back exit is watched.',
      '{personB} checks their wristwatch twice in thirty seconds, betraying that someone else expects a report before the hour strikes.',
    ],
    closings: [
      'Force {personA} to test {personB}’s loyalty with a deliberately flawed detail—one only a genuine insider would catch and correct.',
      'End the scene as {personA} walks calmly into the rain-slick street knowing the cover identity has perhaps one hour left.',
      'Leave the closing line unspoken, communicated instead by which coat pocket receives {object}.',
    ],
    visFore: [
      'a folded grey trench coat, brass cigarette case, and narrow teletype ribbon resting beside a porcelain cup on a wet café table',
      'a leather briefcase angled beside rain-slick stone steps, a crumpled pocket schedule jutting slightly from its clasp',
      'gloved hands adjusting a heavy wool collar under a sharp streetlamp shadow near an iron doorway grille',
    ],
    visEnv: [
      'post-war stone ministry facades, wet tram tracks curving into fog, and glowing corner newsstand windows along a dark boulevard',
      'a narrow concrete footbridge spanning dark canal water beneath stark modernist apartment blocks and misty streetlights',
      'rain-glazed cobblestones outside an arched courtyard passage with long geometric shadows across weathered stucco',
    ],
    visAtmos: [
      'stark single-source streetlamp cones slicing through cold drizzle and silver mist over gleaming dark pavement',
      'high-contrast nocturnal chiaroscuro, wet concrete reflections, and tense cinematic shadow geometry',
      'cool slate twilight pierced by isolated warm tungsten windows along a quiet European avenue',
    ],
  },
  gothic: {
    openings: [
      'High above the slate roofs, iron weathervanes groan in the rising gale while rooks wheel silently around the darkened belfry.',
      'Candles gutter inside their brass hurricane shades, throwing wavering ribs of shadow up the damp limestone pillars of the hall.',
      'Woodsmoke and wet heather drift through the unlatched casement as distant thunder rolls across the black ridge.',
    ],
    cues: [
      'Beneath the loose hearthstone lies a tin box wrapped in oiled linen, its lid scratched with tallies that match the dates in the parish register.',
      'A bell-rope hangs frayed and warm from recent use, though the tower door has been padlocked since the first frost.',
      'Fresh beeswax drips across the carved stone threshold—not old tallow, and not from any lantern kept by the household.',
    ],
    complications: [
      'Somewhere along the upper landing, a floorboard shifts under careful weight, then goes utterly still while the wind rattles the ivy.',
      'The housekeeper’s lantern appears at the turn of the drive earlier than promised, its beam sweeping across the wet yew hedge.',
      '{personB} refuses to step across the stone threshold, eyes fixed on the small carved mark beside the lintel that {personA} never noticed until tonight.',
    ],
    closings: [
      'Let the dread stay grounded in human secrets and physical evidence rather than easy spectacle—what was hidden here was hidden by living hands.',
      'Force {personA} to decide whether to extinguish the lamp and listen in the dark, or call out and surrender the advantage of surprise.',
      'End the scene with the first heavy drop of rain hitting the bell bronze overhead as the truth snaps into focus.',
    ],
    visFore: [
      'a wrought-iron lantern glowing warmly beside wet stone steps, gnarled ivy vines, and a heavy brass-bound parish ledger',
      'tarnished silver candlesticks, dripping beeswax, and a ribbon-tied iron key resting on a dark oak sill',
      'moss-crested flagstones leading toward a studded oak door ajar by a narrow ribbon of amber candlelight',
    ],
    visEnv: [
      'a weathered stone bell tower and slate-gabled manor rising above wind-bent yew trees against a brooding storm sky',
      'narrow mullioned gallery windows, carved stone archways, and fog-wrapped moorland hills receding into indigo dusk',
      'a steep cobbled parish lane winding past iron railings and wind-lashed cypress silhouettes beneath gathering clouds',
    ],
    visAtmos: [
      'storm-heavy twilight with silver cloud breaks outlining stone spires and warm amber lantern glow cutting through deep shadow',
      'brooding chiaroscuro light, drifting moor mist, and rich velvety charcoal shadows along wet masonry',
      'dramatic wind-swept atmosphere where flickering indoor warmth meets cold slate-blue storm air',
    ],
  },
  speculative: {
    openings: [
      'Amber curfew beacons pulse along the seawall transit deck as the last coastal shuttle hums softly on its magnetic cradle.',
      'Fine condensation pearls across the double-glazed observation bay while distant orbital relays blink steadily through coastal haze.',
      'Clean recessed floor strips cast pale blue light over brushed aluminum benches, humming faintly against the salt wind outside.',
    ],
    cues: [
      'A handheld transit pass logs an unauthorized docking clearance from forty minutes ago—timestamped to a berth officially decommissioned last winter.',
      'Beneath the service panel, an analog brass jumper wire bypasses the automated lock, placed by someone who knew the old blueprints by heart.',
      'The telemetry printout shows normal power draw everywhere except the sealed cargo bay, where someone kept the heater running all night.',
    ],
    complications: [
      'An overhead chime announces the final five-minute lock cycle; once the floodgates seal, no unregistered pass can clear the concourse until sunrise.',
      'A harbor drone sweeps past the glass promenade, its pale optical sweep pausing half a beat longer on {personB}’s coat than on the empty benches.',
      'The duty dispatcher lowers the microphone and switches to a closed local channel—meaning someone upstairs is already watching the feed.',
    ],
    closings: [
      'Force {personA} to weigh the safety of staying inside the automated curfew zone against slipping through the maintenance lock with {personB}.',
      'Let the human stakes outweigh the machinery: a handwritten note or worn keepsake exposes why {personB} risked the crossing.',
      'End on the low resonant thrum of the departing hull as the barrier lights shift from amber to lock-red.',
    ],
    visFore: [
      'wet brushed-steel deck railings, glowing amber boarding markers, and a weathered canvas pack beside a translucent transit pass',
      'condensation-beaded panoramic glass framing a gloved hand resting on a matte aluminum control ledge',
      'sleek low-profile transit bollards reflecting cool blue beacon light across rain-slick composite paving',
    ],
    visEnv: [
      'a coastal glass-and-concrete shuttle terminal poised above dark tidal water with distant luminous sea-wall towers in mist',
      'elevated transit causeways curving across a foggy estuary toward tiered futuristic waterfront terraces',
      'minimalist cantilevered harbor docks and quiet geometric lightwells receding into marine twilight',
    ],
    visAtmos: [
      'cool marine fog illuminated by restrained amber curfew beacons and crisp silver architectural reflections',
      'sleek atmospheric dusk pairing deep slate-blue coastal mist with clean directional interior glow',
      'quiet near-future stillness, fine water droplets catching soft cyan and warm tungsten rim light',
    ],
  },
  general: {
    openings: [
      'Slanted late-day light cuts across the worn floorboards while street noise muffles behind heavy timber shutters.',
      'Rain drums steadily against the outer eaves, sealing the room into an uneasy quiet where every small scrape of chair or paper sounds twice as loud.',
      'Before the morning rush reaches the square, pale clear light picks out every nick in the woodwork and every hurried crease in the folded papers.',
    ],
    cues: [
      'A single misaligned detail—a torn corner, an unmatching date, or a faintly smudged signature—contradicts the smooth story everyone agreed to repeat.',
      'One sleeve is still damp from the outer lane even though {personB} insists they have been waiting indoors since noon.',
      'Laid flat under good light, {object} reveals a faint second mark that only someone with intimate access could have left behind.',
    ],
    complications: [
      'Footsteps pause outside the frosted glass door, giving both characters barely a minute to decide what stays visible on the table.',
      'A third party who believes the matter already settled sends up a polite message requesting an immediate signature—turning delay itself into an admission.',
      '{personB} answers the easiest question too quickly and lets the harder one hang unanswered while watching {personA}’s hands.',
    ],
    closings: [
      'Drive the scene toward a clean, irreversible choice where politeness fails and one character has to show their true leverage.',
      'Let the pivot arrive through an ordinary physical action—sliding {object} across the table, pocketing a receipt, or unlocking the side door.',
      'Close on a resonant detail that lingers in the room after one character walks out.',
    ],
    visFore: [
      'weathered timber table edges, tactile folded correspondence, and a single focal keepsake catching crisp oblique light',
      'worn stone steps, textured wool drapery, and a quiet personal artifact resting near the lower foreground edge',
      'lived-in architectural trim and tactile period materials framing the central narrative object in sharp focus',
    ],
    visEnv: [
      'layered stone facades, narrow cobbled alleys, and tall shuttered windows receding gently into atmospheric distance',
      'an intimate wood-paneled room with tall casement windows opening onto misty rooftops and changing skies',
      'weathered civic arches and quiet rain-damp courtyards shaped by deep architectural depth',
    ],
    visAtmos: [
      'directional natural light carving rich tonal separation across lived-in textures and receding shadow planes',
      'quiet atmospheric mist softening background architecture while keeping foreground craft razor-clear',
      'restrained cinematic chiaroscuro with warm human highlights balanced against cool ambient shadow',
    ],
  },
};

function detectPremiseDomain(premise: string, genre?: string, era?: string): PremiseDomain {
  const hay = `${premise} ${genre ?? ''} ${era ?? ''}`.toLowerCase();
  if (/harbour|harbor|sea|coast|ship|ferry|quay|tide|maritime|dock|lighthouse|vessel|sail|port|island/.test(hay)) return 'maritime';
  if (/train|station|border|checkpoint|express|railway|carriage|coach|ticket|crossing|flight|road/.test(hay)) return 'transit';
  if (/shuttle|orbit|curfew|future|21\d\d|22\d\d|sci-?fi|speculative|colony|beacon|station|cyber|drone|synth/.test(hay)) return 'speculative';
  if (/spy|espionage|cipher|telegraph|cold war|agent|wire|signal|dossier|watcher|surveillance|intelligence|secret/.test(hay)) return 'espionage';
  if (/bell|tower|gothic|parish|manor|haunt|storm|moor|crypt|abbey|cathedral|folk|curse|ghost|witch|raven/.test(hay)) return 'gothic';
  if (/ledger|archive|letter|map|bookshop|book|manuscript|library|deed|diary|journal|folio|estate|will|ink|record/.test(hay)) return 'archive';
  if (/house|home|family|sibling|winter|mother|father|inheritance|kitchen|attic|garden|empty|childhood|marriage/.test(hay)) return 'domestic';
  return 'general';
}

/** Words a premise may be cut just before: a long search-like premise keeps its opening run up to one of them. */
const PREMISE_CUT_BEFORE = new Set(['in', 'inside', 'into', 'on', 'onto', 'at', 'from', 'under', 'over', 'beneath', 'behind', 'beside', 'across', 'through', 'toward', 'towards', 'near', 'of', 'with', 'without', 'before', 'after', 'during', 'until', 'while', 'when', 'where', 'because', 'though', 'although', 'and', 'but', 'or', 'right', 'just']);
const PREMISE_WHOLE_MAX = 14;

/** The premise as the prompt carries it: the writer's own words, never cut inside. Up to 14 words, whole. Longer (a
 *  search-like query): its first whole clause (cut at a comma, a semicolon or a spaced dash) if that is 3 to 14 words;
 *  else the longest opening run of at most 14 words that ends just before a preposition or conjunction (at least 3
 *  words); else whole. A hyphenated word is one word; no word is dropped from inside the run. */
function distillPremiseAnchor(premise: string): string {
  const clean = premise.replace(/\s+/g, ' ').trim().replace(/[.?!]+$/, '');
  if (!clean) return '';
  const words = clean.split(' ');
  if (words.length <= PREMISE_WHOLE_MAX) return clean;
  const clause = clean.split(/\s*[,;]\s*|\s+[—–-]\s+|—|–/)[0]?.trim() ?? '';
  const n = clause ? clause.split(' ').length : 0;
  if (n >= 3 && n <= PREMISE_WHOLE_MAX) return clause;
  for (let end = PREMISE_WHOLE_MAX; end >= 3; end--) {
    const next = words[end]?.toLowerCase().replace(/[^a-z]/g, '');
    if (next && PREMISE_CUT_BEFORE.has(next)) return words.slice(0, end).join(' ');
  }
  return clean;
}

function analyzePremise(
  premise: string,
  genre: string | undefined,
  era: string | undefined,
  rng: () => number,
): PremiseExpansion {
  const domain = detectPremiseDomain(premise, genre, era);
  const pack = PREMISE_DOMAIN_PACKS[domain];
  return {
    domain,
    anchor: distillPremiseAnchor(premise),
    sensoryOpening: pick(rng, pack.openings),
    physicalCue: pick(rng, pack.cues),
    complication: pick(rng, pack.complications),
    closingBeat: pick(rng, pack.closings),
    visualForeground: pick(rng, pack.visFore),
    visualEnvironment: pick(rng, pack.visEnv),
    visualAtmosphere: pick(rng, pack.visAtmos),
  };
}

function generatePrompts(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
): PromptItem[] {
  const promptKind: PromptKind = req.promptKind ?? 'scene';
  const templates = PROMPT_TEMPLATES[promptKind];
  const eraProfile = detectEraProfile(req.era, req.genre);
  const craft = ERA_STORY_CRAFT[eraProfile] ?? ERA_STORY_CRAFT.contemporary;
  const eraRuleset = resolveEnglishRuleset(req);
  const givenSrc = eraRuleset ? eraRuleset.given : pool.given;
  const surnameSrc = eraRuleset ? eraRuleset.surnames : pool.surnames;
  const placeSrc = eraRuleset ? eraRuleset.places : pool.places;
  const allGiven = [...givenSrc.f, ...givenSrc.m, ...givenSrc.n];

  const tplOrder = shuffled(rng, templates);
  const locOrder = shuffled(rng, craft.locations);
  const objOrder = shuffled(rng, craft.objects);
  const roleOrder = shuffled(rng, craft.roles);
  const pressureOrder = shuffled(rng, craft.pressures);
  const placeOrder = shuffled(rng, placeSrc);

  const premiseTrim = req.premise?.trim() || '';
  const items: PromptItem[] = [];

  for (let idx = 0; idx < req.count; idx++) {
    const tpl = tplOrder[idx % tplOrder.length]!;
    const place = placeOrder[idx % placeOrder.length]!.display;
    const personA = `${pick(rng, allGiven).display} ${pick(rng, surnameSrc).display}`;
    let personB = `${pick(rng, allGiven).display} ${pick(rng, surnameSrc).display}`;
    if (personB === personA) {
      personB = `${pick(rng, allGiven).display} ${pick(rng, surnameSrc).display}`;
    }
    const location = locOrder[idx % locOrder.length]!;
    const obj = objOrder[idx % objOrder.length]!;
    const role = roleOrder[idx % roleOrder.length]!;
    const pressure = pressureOrder[idx % pressureOrder.length]!;
    const exp = analyzePremise(premiseTrim, req.genre, req.era, rng);

    const fill = (s: string) =>
      s
        .replace(/\{place\}/g, place)
        .replace(/\{personA\}/g, personA)
        .replace(/\{personB\}/g, personB)
        .replace(/\{location\}/g, location)
        .replace(/\{object\}/g, obj)
        .replace(/\{role\}/g, role)
        .replace(/\{pressure\}/g, pressure)
        .replace(/\{premiseClause\}/g, '');

    // Build a full-paragraph scene prompt (~125–175 words): sensory opening, core dramatic action,
    // premise-woven physical evidence (never parroting the user's raw query), rising complication, and sharp closing beat.
    const coreAction = fill(tpl.prompt).trim();
    const premiseBridge = exp.anchor
      ? `At the heart of the quiet standoff lies the matter of ${exp.anchor}, made tangible right on the table: ${fill(exp.physicalCue)}`
      : fill(exp.physicalCue);
    const fullParagraph = [
      fill(exp.sensoryOpening),
      coreAction,
      premiseBridge,
      fill(exp.complication),
      fill(exp.closingBeat),
    ]
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    items.push({
      id: makeGeneratedId(promptKind, seed, idx, paramBag),
      kind: promptKind,
      language: req.language,
      title: capWords(fill(tpl.title), 15),
      prompt: capWords(fullParagraph, 235),
      hook: capWords(fill(tpl.hook), 34),
      seedRef: `det:${seed}:${idx}`,
    });
  }
  return items;
}

const TITLE_MOTIFS: Readonly<Record<EraProfileId, readonly string[]>> = {
  contemporary: ['Glass', 'Static', 'Salt', 'Signal', 'Rain', 'Concrete', 'Transit', 'Nightfall', 'Harbour', 'Paper', 'Tide', 'Amber'],
  victorian: ['Gaslight', 'Soot', 'Velvet', 'Coal', 'Ledger', 'Brass', 'Fog', 'Silver', 'Iron', 'Ash', 'Bells', 'Tidewater'],
  regency: ['Ivory', 'Silk', 'Lace', 'Candlelight', 'Ink', 'Marble', 'Roses', 'Mist', 'Gilt', 'Quill', 'Letters', 'Winter'],
  medieval: ['Iron', 'Vellum', 'Ash', 'Stone', 'Crown', 'Thorn', 'Salt', 'Cinder', 'Oath', 'Hearth', 'Bell', 'Frost'],
  interwar: ['Smoke', 'Chrome', 'Velvet', 'Rain', 'Neon', 'Brass', 'Ink', 'Shadow', 'Amber', 'Jazz', 'Glass', 'Night'],
  coldwar: ['Static', 'Wire', 'Cipher', 'Frost', 'Concrete', 'Shadow', 'Ash', 'Steel', 'Fog', 'Signal', 'Border', 'Paper'],
  scifi: ['Orbit', 'Glass', 'Signal', 'Dust', 'Helios', 'Static', 'Drift', 'Relay', 'Vacuum', 'Quartz', 'Horizon', 'Beacon'],
  fantasy: ['Thorn', 'Lantern', 'Bone', 'Mist', 'Cinder', 'Mirror', 'Salt', 'Briar', 'Crow', 'Moonlight', 'Spire', 'Root'],
};

const TITLE_TEMPLATES: Readonly<
  Record<TitleStyle, readonly { title: string; subtitle: string | null; tagline: string }[]>
> = {
  literary: [
    {
      title: 'The {motif} of {place}',
      subtitle: 'A Novel',
      tagline: 'Quiet reckonings linger long after the tide retreats from {place}.',
    },
    {
      title: 'All That Remains in {place}',
      subtitle: null,
      tagline: 'What one family keeps hidden outlasts every border drawn around {place}.',
    },
    {
      title: 'A Season of {motif} and {motif2}',
      subtitle: 'Stories from {place}',
      tagline: 'In {era}, two lives cross over a secret no ledger recorded.',
    },
    {
      title: 'The Weight of {motif}',
      subtitle: null,
      tagline: 'Some inheritances are measured in silence rather than silver.',
    },
    {
      title: 'Before {place} Wakes',
      subtitle: 'A Novel',
      tagline: 'By dawn, every promise made under {motifLower} will have a price.',
    },
    {
      title: 'The {surname} Hours',
      subtitle: null,
      tagline: 'A portrait of ambition, memory, and quiet mercy in {era}.',
    },
  ],
  mystery: [
    {
      title: 'The {place} Disappearance',
      subtitle: 'A {surname} Investigation',
      tagline: 'Everyone in {place} remembers the night—except the one hour that matters.',
    },
    {
      title: 'Murder Under {motif}',
      subtitle: null,
      tagline: 'A locked archive, a forged seal, and too many polite alibis.',
    },
    {
      title: 'The Last Witness of {place}',
      subtitle: 'A {genreCap} Mystery',
      tagline: 'Truth travels slower than rumor, and arrives with sharper teeth.',
    },
    {
      title: 'A Ledger of {motif}',
      subtitle: null,
      tagline: 'One missing page threatens every respected name in {place}.',
    },
    {
      title: 'Death at {place} Quay',
      subtitle: 'An Inquiry in {era}',
      tagline: 'When the fog clears, only the guilty still hold their stories straight.',
    },
    {
      title: 'The {surname} Alibi',
      subtitle: null,
      tagline: 'Every clue leads back to the house nobody dares mention.',
    },
  ],
  historical: [
    {
      title: 'The {surname} Chronicle',
      subtitle: '{place}, {era}',
      tagline: 'Empires shift on paper long before the streets feel the tremor.',
    },
    {
      title: 'Letters from {place}',
      subtitle: 'A Novel of {era}',
      tagline: 'Across divided borders, loyalty is written between the lines.',
    },
    {
      title: 'The {motif} Merchant’s Daughter',
      subtitle: null,
      tagline: 'Fortune, scandal, and quiet defiance in the parlors of {place}.',
    },
    {
      title: 'Winter in {place}',
      subtitle: 'A {era} Novel',
      tagline: 'When old orders crumble, ordinary courage writes the next chapter.',
    },
    {
      title: 'The Bells of {place}',
      subtitle: null,
      tagline: 'One household caught between duty and the coming storm.',
    },
    {
      title: 'House of {motif} and {motif2}',
      subtitle: 'A Chronicle of {place}',
      tagline: 'Three generations bound by a single unspoken bargain.',
    },
  ],
  series: [
    {
      title: 'The {place} Covenant',
      subtitle: 'Book One of the {surname} Chronicles',
      tagline: 'The first oath is easy to swear; the reckoning spans a trilogy.',
    },
    {
      title: 'A Crown of {motif}',
      subtitle: 'The {place} Sequence · Volume I',
      tagline: 'Where one mystery closes, a wider conspiracy opens across {place}.',
    },
    {
      title: 'The {motif} Dossier',
      subtitle: 'A {surname} Case · Book 1',
      tagline: 'The first file in a series of quiet, high-stakes inquiries.',
    },
    {
      title: 'Shadows over {place}',
      subtitle: 'Book One of the {motif} Cycle',
      tagline: 'Every volume uncovers another room in the same guarded house.',
    },
    {
      title: 'The Keeper of {motif}',
      subtitle: 'Book I of the {place} Tales',
      tagline: 'A new world opens on the road out of {place}.',
    },
    {
      title: 'The {surname} Gambit',
      subtitle: 'A {era} Series · Book One',
      tagline: 'The opening move in a rivalry neither side can afford to lose.',
    },
  ],
  minimal: [
    {
      title: '{place}',
      subtitle: 'A Novel',
      tagline: 'One town. One winter. No clean exits.',
    },
    {
      title: '{motif}',
      subtitle: null,
      tagline: 'What survives when everything else is stripped away.',
    },
    {
      title: '{motif} & {motif2}',
      subtitle: null,
      tagline: 'A spare, razor-edged story set in {era}.',
    },
    {
      title: 'After {place}',
      subtitle: null,
      tagline: 'What happens the morning after the choice cannot be undone.',
    },
    {
      title: '{surname}',
      subtitle: 'A Novel',
      tagline: 'A single name whispered across two decades in {place}.',
    },
    {
      title: 'Under {motif}',
      subtitle: null,
      tagline: 'Quiet tension beneath an ordinary surface.',
    },
  ],
  gothic: [
    {
      title: 'The Haunting of {place} House',
      subtitle: null,
      tagline: 'Some doors in {place} were bricked shut for a reason.',
    },
    {
      title: 'A Study in {motif} and {motif2}',
      subtitle: 'A Gothic Tale of {place}',
      tagline: 'Candlelight reveals only what the house chooses to show.',
    },
    {
      title: 'The {surname} Inheritance',
      subtitle: null,
      tagline: 'To claim the estate, you must survive its winter.',
    },
    {
      title: 'Where {motif} Gathers',
      subtitle: 'Chronicles of {place}',
      tagline: 'Every corridor remembers footsteps the living try to forget.',
    },
    {
      title: 'The Lanterns of {place}',
      subtitle: 'A {era} Gothic',
      tagline: 'Never answer a bell rung after midnight on the moor.',
    },
    {
      title: 'Beneath the {motif} Spire',
      subtitle: null,
      tagline: 'An eerie bargain sealed in {place} comes due a century later.',
    },
  ],
};

function generateBookTitles(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
  blocklist?: BlocklistConfig,
  exclude?: NameExclusionSet,
): BookTitleItem[] {
  const style: TitleStyle = req.titleStyle ?? 'literary';
  const templates = TITLE_TEMPLATES[style];
  const eraProfile = detectEraProfile(req.era, req.genre);
  const eraRuleset = resolveEnglishRuleset(req);
  const placeSrc = eraRuleset ? eraRuleset.places : pool.places;
  const surnameSrc = eraRuleset ? eraRuleset.surnames : pool.surnames;
  const motifSrc = TITLE_MOTIFS[eraProfile] ?? TITLE_MOTIFS.contemporary;
  const blockedLookup = buildBlockedLookup(blocklist);
  const isBlocked = (text: string): boolean => blockedLookup.has(normalizeForMatch(text));

  const exclTitles = new Set<string>();
  if (exclude?.displays) {
    for (const d of exclude.displays) {
      const k = d.trim().toLowerCase();
      if (k) exclTitles.add(k);
    }
  }

  const genreRaw = req.genre?.trim() || 'literary fiction';
  const genreCap = genreRaw.charAt(0).toUpperCase() + genreRaw.slice(1);
  const eraText = req.era?.trim() || (eraRuleset ? eraRuleset.label.split(' · ')[0]! : 'an atmospheric era');
  const premise = req.premise?.trim() || '';

  const tplOrder = shuffled(rng, templates);
  const placeOrder = shuffled(rng, placeSrc);
  const surnameOrder = shuffled(rng, surnameSrc);
  const motifOrder = shuffled(rng, motifSrc);
  const usedTitles = new Set<string>();
  const items: BookTitleItem[] = [];

  for (let idx = 0; idx < req.count; idx++) {
    let chosenTitle = '';
    let chosenSubtitle: string | null = null;
    let chosenTagline = '';

    for (let attempt = 0; attempt < 48; attempt++) {
      const tpl = tplOrder[(idx + attempt) % tplOrder.length]!;
      const place = placeOrder[(idx * 3 + attempt) % placeOrder.length]!.display;
      const surname = surnameOrder[(idx * 5 + attempt) % surnameOrder.length]!.display;
      const motif = motifOrder[(idx * 2 + attempt) % motifOrder.length]!;
      let motif2 = motifOrder[(idx * 2 + attempt + 5) % motifOrder.length]!;
      if (motif2 === motif) motif2 = motifOrder[(motifOrder.indexOf(motif) + 3) % motifOrder.length]!;

      const fill = (s: string) =>
        s
          .replace(/\{place\}/g, place)
          .replace(/\{surname\}/g, surname)
          .replace(/\{motif\}/g, motif)
          .replace(/\{motifLower\}/g, motif.toLowerCase())
          .replace(/\{motif2\}/g, motif2)
          .replace(/\{genre\}/g, genreRaw)
          .replace(/\{genreCap\}/g, genreCap)
          .replace(/\{era\}/g, eraText);

      const candTitle = fill(tpl.title);
      const key = candTitle.toLowerCase();
      if (usedTitles.has(key) || exclTitles.has(key) || isBlocked(candTitle)) continue;

      chosenTitle = candTitle;
      chosenSubtitle = tpl.subtitle ? fill(tpl.subtitle) : premise ? capWords(premise, 12) : null;
      chosenTagline = capWords(fill(tpl.tagline), 24);
      break;
    }

    if (!chosenTitle) {
      const place = placeOrder[idx % placeOrder.length]!.display;
      const motif = motifOrder[idx % motifOrder.length]!;
      chosenTitle = `The ${motif} of ${place} (${idx + 1})`;
      chosenSubtitle = premise ? capWords(premise, 12) : null;
      chosenTagline = `A ${genreRaw} story set in ${eraText}.`;
    }

    usedTitles.add(chosenTitle.toLowerCase());
    items.push({
      id: makeGeneratedId('title', seed, idx, paramBag),
      style,
      language: req.language,
      title: chosenTitle,
      subtitle: chosenSubtitle,
      tagline: chosenTagline,
      seedRef: `det:${seed}:${idx}`,
    });
  }
  return items;
}

const CHAPTER_NOUNS = [
  'Salt',
  'Lanterns',
  'Glass',
  'Ash',
  'Harbour',
  'Tide',
  'Ink',
  'Snow',
  'Keys',
  'Bells',
  'Paper',
  'Fog',
];

const CHAPTER_TEMPLATES: Readonly<
  Record<ChapterStyle, readonly { title: string; subtitle: string | null; note: string }[]>
> = {
  evocative: [
    {
      title: 'The Weight of {noun} in {place}',
      subtitle: 'Notes on an unrecorded crossing',
      note: 'Atmospheric opener for a {genre} chapter set in {era}.',
    },
    {
      title: 'Where {place} Keeps Its Silence',
      subtitle: null,
      note: 'Slow-burn title that foregrounds mood before the turn.',
    },
    {
      title: 'A Ledger of {noun} and {noun2}',
      subtitle: '{person}’s account',
      note: 'Pairs tactile imagery with an archival register.',
    },
    {
      title: 'Before the Bells of {place}',
      subtitle: null,
      note: 'Creates anticipation right before an irreversible decision.',
    },
  ],
  numbered: [
    {
      title: 'Chapter {num}: The {place} Dispatch',
      subtitle: '{era} · {genre}',
      note: 'Numbered chapter heading suited to serial or archival pacing.',
    },
    {
      title: 'Chapter {num}: {person} at Low Tide',
      subtitle: 'In which {object} changes hands',
      note: 'Classic numbered rhythm with a quiet narrative preview.',
    },
    {
      title: 'Chapter {num}: The {noun} Room',
      subtitle: null,
      note: 'Clean numeric anchor with a memorable single-image title.',
    },
    {
      title: 'Chapter {num}: Returning to {place}',
      subtitle: 'Three days after the storm',
      note: 'Marks a structural return or second-act hinge.',
    },
  ],
  action: [
    {
      title: 'Crossing {place} Before Dawn',
      subtitle: null,
      note: 'Gerund-led momentum title for a tense sequence.',
    },
    {
      title: 'Closing the {noun} Gate',
      subtitle: 'An hour before curfew',
      note: 'Signals an active deadline right from the chapter head.',
    },
    {
      title: 'Tracing {object}',
      subtitle: null,
      note: 'Direct investigative verb that pulls the reader straight in.',
    },
    {
      title: 'Outrunning the {place} Tide',
      subtitle: '{person}’s gamble',
      note: 'High-stakes kinetic title for a turning-point chapter.',
    },
  ],
  place: [
    {
      title: '{place}, North Quay',
      subtitle: '{era}',
      note: 'Location-first heading that grounds multi-POV transitions.',
    },
    {
      title: 'The Customs House at {place}',
      subtitle: 'Room Four, East Wing',
      note: 'Establishes physical setting immediately on the chapter page.',
    },
    {
      title: 'Road Out of {place}',
      subtitle: null,
      note: 'Works cleanly for departure or pursuit chapters.',
    },
    {
      title: 'Above {place} Harbour',
      subtitle: 'Winter quarter',
      note: 'Geographic anchor with seasonal atmosphere.',
    },
  ],
  minimal: [
    {
      title: '{noun}',
      subtitle: null,
      note: 'Single-word literary heading that lets the opening line carry weight.',
    },
    {
      title: '{place}',
      subtitle: null,
      note: 'Stark place-name title for clean minimalist typography.',
    },
    {
      title: '{noun} and {noun2}',
      subtitle: null,
      note: 'Two-noun pairing that hints at the chapter’s central contrast.',
    },
    {
      title: 'After {place}',
      subtitle: null,
      note: 'Brief two-word aftermath title for reflective chapters.',
    },
  ],
  classic: [
    {
      title: 'In Which {person} Reaches {place}',
      subtitle: 'Concerning {object}',
      note: 'Nineteenth-century storybook cadence with dry poise.',
    },
    {
      title: 'Of {noun}, Maps, and Missing Pages',
      subtitle: 'Recorded at {place}',
      note: 'Essayistic classical heading suited to historical fiction.',
    },
    {
      title: 'A Quiet Account of {place}',
      subtitle: 'As told by {person}',
      note: 'Traditional epistolary or chronicle chapter header.',
    },
    {
      title: 'The Affair of {object}',
      subtitle: '{place}, {era}',
      note: 'Mystery-parlour title that frames a self-contained episode.',
    },
  ],
};

function generateChapterNames(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
): ChapterNameItem[] {
  const style: ChapterStyle = req.chapterStyle ?? 'evocative';
  const templates = CHAPTER_TEMPLATES[style];
  const eraProfile = detectEraProfile(req.era, req.genre);
  const craft = ERA_STORY_CRAFT[eraProfile] ?? ERA_STORY_CRAFT.contemporary;
  const eraRuleset = resolveEnglishRuleset(req);
  const givenSrc = eraRuleset ? eraRuleset.given : pool.given;
  const surnameSrc = eraRuleset ? eraRuleset.surnames : pool.surnames;
  const placeSrc = eraRuleset ? eraRuleset.places : pool.places;
  const allGiven = [...givenSrc.f, ...givenSrc.m, ...givenSrc.n];
  const genre = req.genre?.trim() || 'literary fiction';
  const era = req.era?.trim() || (eraRuleset ? eraRuleset.label.split(' · ')[0]! : 'contemporary');
  const premise = req.premise?.trim() || '';
  const items: ChapterNameItem[] = [];

  for (let idx = 0; idx < req.count; idx++) {
    const tpl = templates[(randInt(rng, templates.length) + idx) % templates.length]!;
    const place = pick(rng, placeSrc).display;
    const person = `${pick(rng, allGiven).display} ${pick(rng, surnameSrc).display}`;
    const noun = pick(rng, CHAPTER_NOUNS);
    let noun2 = pick(rng, CHAPTER_NOUNS);
    if (noun2 === noun) noun2 = CHAPTER_NOUNS[(CHAPTER_NOUNS.indexOf(noun) + 3) % CHAPTER_NOUNS.length]!;
    const obj = premise || pick(rng, craft.objects);
    const num = String(idx + 1);
    const fill = (s: string) =>
      s
        .replace(/\{place\}/g, place)
        .replace(/\{person\}/g, person)
        .replace(/\{noun\}/g, noun)
        .replace(/\{noun2\}/g, noun2)
        .replace(/\{object\}/g, obj)
        .replace(/\{genre\}/g, genre)
        .replace(/\{era\}/g, era)
        .replace(/\{num\}/g, num);

    const rawSubtitle = tpl.subtitle ? fill(tpl.subtitle) : premise ? `Focus: ${premise}` : null;
    items.push({
      id: makeGeneratedId('chapter', seed, idx, paramBag),
      style,
      language: req.language,
      title: capWords(fill(tpl.title), 15),
      subtitle: rawSubtitle ? capWords(rawSubtitle, 20) : null,
      note: capWords(fill(tpl.note), 28),
      seedRef: `det:${seed}:${idx}`,
    });
  }
  return items;
}

const IMAGE_MEDIUM_DESCRIPTIONS: Readonly<Record<ImageMedium, string>> = {
  woodcut: 'hand-carved relief woodcut illustration, crisp crosshatched linework, rich carbon-black ink on warm cream rag paper, bold chiaroscuro contrast',
  watercolor: 'transparent mineral watercolor painting over fine graphite linework on textured cold-press paper, luminous washes and delicate dry-brush detail',
  'oil-painting': 'expressive matte oil painting on fine linen, visible painterly brushwork, rich tonal depth, subtle warm impasto highlights',
  'ink-etching': 'fine copperplate ink etching with delicate aquatint shading, intricate pen hatching and atmospheric washes on warm archival paper',
  photography: 'cinematic medium-format documentary photograph, 50mm prime lens at f/2.8, subtle silver-halide film grain, natural shallow depth of field',
  linocut: 'hand-pulled two-color linocut print, bold carved geometric silhouettes, crisp graphic edges, tactile matte ink texture on uncoated paper',
};

const IMAGE_MOOD_DIRECTION: Readonly<Record<Exclude<ImageMood, 'auto'>, { lighting: string; palette: string; atmosphere: string }>> = {
  atmospheric: {
    lighting: 'diffused low-angle dusk light filtering through drifting mist and soft haze',
    palette: 'slate blue, weathered stone, muted umber, and a restrained lantern-amber highlight',
    atmosphere: 'hushed, misty, and deeply evocative',
  },
  dramatic: {
    lighting: 'strong directional chiaroscuro key light carving deep sculptural shadows across the scene',
    palette: 'deep charcoal, burnt sienna, storm indigo, and warm ochre rim light',
    atmosphere: 'tense, cinematic, and high-contrast',
  },
  quiet: {
    lighting: 'gentle overcast northern window light with soft, even tonal transitions',
    palette: 'warm ivory, pale sage, dove grey, and soft sepia accents',
    atmosphere: 'contemplative, intimate, and unhurried',
  },
  luminous: {
    lighting: 'golden-hour directional sunlight catching dust motes, edges, and textured surfaces',
    palette: 'honey gold, sunlit cream, cerulean sky, and rich terracotta shadows',
    atmosphere: 'radiant, clear, and alive with warm air',
  },
  noir: {
    lighting: 'stark single-source night lamp cutting across rain-slick surfaces and long oblique shadows',
    palette: 'ink black, cool tungsten amber, wet slate, and pale silver highlights',
    atmosphere: 'moody, nocturnal, and enigmatic',
  },
};

const IMAGE_USE_ASPECT: Readonly<Record<ImageUse, ImageAspect>> = {
  cover: '2:3',
  'chapter-plate': '3:4',
  'scene-illustration': '4:3',
  map: '4:3',
  portrait: '3:4',
  vignette: '1:1',
};

interface ImageTemplate {
  title: string;
  premiseTitle: string;
  prompt: string;
  premisePrompt: string;
  alt: string;
  premiseAlt: string;
}

const IMAGE_USE_TEMPLATES: Readonly<Record<ImageUse, readonly ImageTemplate[]>> = {
  cover: [
    {
      title: 'Vertical Key Art: {place} Foreground',
      premiseTitle: 'Key Art: Focal Horizon Study',
      prompt: 'Full-bleed vertical 2:3 fine-art illustration. Lower third focuses sharply on {object} set against {environment} of {place}, while the upper third opens into calm uncluttered sky and atmospheric negative space. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, edge-to-edge composition, matte archival finish.',
      premisePrompt: 'Full-bleed vertical 2:3 fine-art illustration capturing {premise}, composed with strong foreground depth and generous open atmospheric negative space across the upper third. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, edge-to-edge composition, rich tactile surface.',
      alt: 'Vertical fine-art illustration showing {object} framed against {place}.',
      premiseAlt: 'Vertical fine-art illustration depicting {premise} with calm upper negative space.',
    },
    {
      title: 'Still-Life Composition: {location}',
      premiseTitle: 'Key Art: Intimate Narrative Study',
      prompt: 'Full-bleed vertical 2:3 intimate still-life artwork inside {location}: {object} arranged off-center on weathered timber in crisp focal clarity, with quiet shadowed wall space rising smoothly across the upper half. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, balanced editorial restraint.',
      premisePrompt: 'Full-bleed vertical 2:3 evocative visual study centered on {premise}, framed off-center with layered depth and serene negative space sweeping across the top portion of the canvas. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, painterly tonal clarity.',
      alt: 'Vertical still-life illustration of {object} inside {location}.',
      premiseAlt: 'Vertical off-center visual study centered on {premise}.',
    },
    {
      title: 'Architectural Perspective: {place}',
      premiseTitle: 'Key Art: Wide Atmospheric Vista',
      prompt: 'Full-bleed vertical 2:3 architectural vista looking down an empty passage toward {environment} in {place}, with {object} resting quietly in the near foreground. Clean atmospheric sky fills the upper third. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered illustration, strong foreground-to-background perspective.',
      premisePrompt: 'Full-bleed vertical 2:3 wide cinematic composition depicting {premise}, leading the eye from intricate foreground texture into a misty distant horizon with airy negative space above. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, cohesive museum-grade framing.',
      alt: 'Vertical architectural vista approaching {place} with {object} in the foreground.',
      premiseAlt: 'Vertical cinematic vista illustrating {premise} against a wide horizon.',
    },
    {
      title: 'Silhouette & Threshold: {place}',
      premiseTitle: 'Key Art: Threshold & Silhouette',
      prompt: 'Full-bleed vertical 2:3 graphic composition framing a lone figure in {wardrobe} standing at the threshold of {environment} in {place}, dramatic backlighting sculpting clean silhouettes and wide open twilight above. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, bold focal clarity.',
      premisePrompt: 'Full-bleed vertical 2:3 graphic narrative illustration of {premise}, anchored by bold tonal silhouettes, strong diagonal lines, and calm open sky across the upper third. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered composition, clean edge-to-edge bleed.',
      alt: 'Vertical silhouette artwork of a figure standing at the edge of {place}.',
      premiseAlt: 'Vertical graphic silhouette artwork portraying {premise}.',
    },
    {
      title: 'Elevated Overlook: {place}',
      premiseTitle: 'Key Art: High-Angle Establishing View',
      prompt: 'Full-bleed vertical 2:3 high-angle painterly view overlooking {environment} in {place}, crisp architectural rhythm below fading softly into atmospheric haze near the upper edge. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, serene visual breathing room.',
      premisePrompt: 'Full-bleed vertical 2:3 elevated high-angle illustration evoking {premise}, rich storytelling details anchored in the lower half dissolving into quiet atmospheric mist near the top. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, timeless craft finish.',
      alt: 'High-angle vertical illustration overlooking {place}.',
      premiseAlt: 'High-angle vertical illustration evoking {premise} beneath soft mist.',
    },
  ],
  'chapter-plate': [
    {
      title: 'Interior Plate: {location}',
      premiseTitle: 'Chapter Plate: Quiet Interior Moment',
      prompt: 'Full-bleed vertical 3:4 atmospheric interior illustration of {location} in {place}, where {object} rests untouched in crisp focus near the lower foreground amid soft shadowed architecture. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, balanced tonal contrast.',
      premisePrompt: 'Full-bleed vertical 3:4 atmospheric editorial illustration of {premise}, composed with unhurried stillness, crisp focal detail, and soft tonal falloff into the surrounding space. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, rich shadow hierarchy.',
      alt: 'Vertical atmospheric plate showing {object} inside {location}.',
      premiseAlt: 'Vertical atmospheric plate illustrating {premise}.',
    },
    {
      title: 'Window Study Over {place}',
      premiseTitle: 'Chapter Plate: Framed Through Architecture',
      prompt: 'Full-bleed vertical 3:4 illustration framed from inside a tall casement window looking out across {environment} in {place}, with {object} resting on the worn sill in shallow focus. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, crisp shadow separation.',
      premisePrompt: 'Full-bleed vertical 3:4 narrative illustration framing {premise} through a natural architectural opening, pairing tactile near-foreground detail with atmospheric distance beyond. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, refined depth of field.',
      alt: 'Vertical plate looking out a window over {place} past {object}.',
      premiseAlt: 'Vertical plate framing {premise} through an architectural doorway or window.',
    },
    {
      title: 'After Departure: {location}',
      premiseTitle: 'Chapter Plate: Lingering Traces',
      prompt: 'Full-bleed vertical 3:4 quiet narrative plate of an emptied room inside {location} moments after departure—an angled chair, weather at the glass, and {object} catching the light. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered illustration, understated emotional resonance.',
      premisePrompt: 'Full-bleed vertical 3:4 quiet visual study evoking {premise} through environmental clues, weathered textures, and lingering stillness rather than overt action. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, poetic editorial restraint.',
      alt: 'Vertical plate of an emptied interior in {location} with {object} left behind.',
      premiseAlt: 'Vertical quiet environmental study evoking {premise}.',
    },
    {
      title: 'Close Study: Tactile Detail',
      premiseTitle: 'Chapter Plate: Close-Up Focal Study',
      prompt: 'Full-bleed vertical 3:4 intimate close-up composition highlighting {object} against weathered stone and linen inside {location}, background melting into soft atmospheric blur. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, rich material texture.',
      premisePrompt: 'Full-bleed vertical 3:4 close-up focal illustration highlighting the defining visual centerpiece of {premise}, captured with tactile surface grain and shallow painterly depth. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, intimate scale.',
      alt: 'Close-up vertical study of {object} against textured surfaces.',
      premiseAlt: 'Close-up vertical visual study focused on {premise}.',
    },
    {
      title: 'Passage Through {place}',
      premiseTitle: 'Chapter Plate: Threshold & Weather',
      prompt: 'Full-bleed vertical 3:4 establishing plate of a narrow lane winding through {environment} in {place}, shifting weather and long architectural shadows guiding the eye inward. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, crisp depth and atmosphere.',
      premisePrompt: 'Full-bleed vertical 3:4 establishing plate showing the setting and weather surrounding {premise}, using strong perspective lines and luminous atmospheric depth. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork, immersive sense of place.',
      alt: 'Vertical establishing plate of a passage winding through {place}.',
      premiseAlt: 'Vertical establishing plate capturing the setting and atmosphere of {premise}.',
    },
  ],
  'scene-illustration': [
    {
      title: 'The Exchange at {location}',
      premiseTitle: 'Scene Plate: Eye-Level Narrative Moment',
      prompt: 'Widescreen 4:3 narrative illustration inside {location} in {place}: two figures in {wardrobe} seated across a narrow timber table, guarded body language, with {object} resting between them. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Natural eye-level cinematic framing, purely visual unlettered artwork.',
      premisePrompt: 'Widescreen 4:3 cinematic narrative illustration of {premise}, captured from an intimate eye-level camera angle with natural human gesture, grounded environmental detail, and rule-of-thirds balance. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Horizontal narrative illustration of two figures in {location} with {object} between them.',
      premiseAlt: 'Horizontal eye-level narrative illustration depicting {premise}.',
    },
    {
      title: 'Street Watch in {place}',
      premiseTitle: 'Scene Plate: Over-the-Shoulder View',
      prompt: 'Widescreen 4:3 narrative plate framed from a sheltered doorway in {place}: {environment} stretching into misty depth while a lone figure in {wardrobe} pauses beside {object}. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Asymmetric rule-of-thirds composition, purely visual unlettered artwork.',
      premisePrompt: 'Widescreen 4:3 over-the-shoulder cinematic illustration immersing the viewer in {premise}, pairing soft foreground framing with crisp mid-ground storytelling detail and deep atmospheric perspective. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Horizontal narrative illustration of a figure paused in {place} beside {object}.',
      premiseAlt: 'Horizontal over-the-shoulder illustration immersing the viewer in {premise}.',
    },
    {
      title: 'Late Hours at {location}',
      premiseTitle: 'Scene Plate: Pool of Task Light',
      prompt: 'Widescreen 4:3 close interior scene showing the hands and shoulders of a figure in {wardrobe} examining {object} under a focused pool of warm task light inside {location}, surrounding room receding into velvet shadow. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork.',
      premisePrompt: 'Widescreen 4:3 dramatic interior-lit illustration of {premise}, illuminated by a tight directional pool of light while outer architectural details dissolve into rich ambient shadow. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Horizontal interior illustration of a figure examining {object} under focused light.',
      premiseAlt: 'Horizontal dramatic pool-of-light illustration of {premise}.',
    },
    {
      title: 'Wide Tableau: {place}',
      premiseTitle: 'Scene Plate: Wide Environmental Tableau',
      prompt: 'Widescreen 4:3 wide environmental tableau across {environment} in {place}, small figures in {wardrobe} moving through the middle distance beneath sweeping skies and architectural scale. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, grand cinematic depth.',
      premisePrompt: 'Widescreen 4:3 wide environmental tableau staging {premise} within a sweeping, lived-in landscape that emphasizes scale, weather, and quiet narrative tension. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Wide horizontal tableau set across {place} with figures in the distance.',
      premiseAlt: 'Wide horizontal environmental tableau staging {premise}.',
    },
    {
      title: 'Turning Point at {location}',
      premiseTitle: 'Scene Plate: Low-Angle Dramatic Frame',
      prompt: 'Widescreen 4:3 low-angle narrative scene inside {location}, strong architectural verticals rising above a poised figure in {wardrobe} with {object} catching the sharpest edge of light. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork, heightened dramatic momentum.',
      premisePrompt: 'Widescreen 4:3 low-angle cinematic illustration of {premise}, using strong diagonal geometry, crisp directional light, and expressive brushwork to convey a decisive turning point. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Low-angle horizontal illustration set inside {location}.',
      premiseAlt: 'Low-angle dramatic horizontal illustration capturing {premise}.',
    },
  ],
  map: [
    {
      title: 'Cartographic Plate: {place}',
      premiseTitle: 'Cartographic Plate: Regional Terrain Chart',
      prompt: 'Top-down 4:3 hand-drawn antique cartographic illustration of {place} and surrounding terrain, depicting {mapFeatures}, ornate geometric compass rose, fine stippled coastlines, and delicate contour hachures on warm ivory parchment. Style: {mediumDesc}. Palette: {palette}. Purely symbolic unlettered cartography, crisp hierarchical line weights.',
      premisePrompt: 'Top-down 4:3 hand-drawn antique cartographic illustration inspired by {premise}, charting coastlines, elevation hachures, winding transit roads, key architectural landmarks, and an ornate compass rose on warm aged parchment. Style: {mediumDesc}. Palette: {palette}. Purely symbolic unlettered cartography, fine archival linework.',
      alt: 'Top-down antique hand-drawn map of {place} charting routes and terrain.',
      premiseAlt: 'Top-down antique hand-drawn regional map inspired by {premise}.',
    },
    {
      title: 'Cadastral Survey: {place}',
      premiseTitle: 'Cartographic Plate: Architectural Town Plan',
      prompt: 'Top-down 4:3 archival cadastral town plan of {place}, charting {mapFeatures}, courtyard blocks, shaded elevation contours, and crisp crosshatched waterways on matte cream stock. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered architectural cartography, clean precision.',
      premisePrompt: 'Top-down 4:3 archival cadastral survey plan visualizing the geography of {premise}, with crisp architectural footprints, dotted travel routes, contour lines, and delicate corner scrollwork on aged laid paper. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered cartography.',
      alt: 'Top-down archival survey plan of {place} with blocks and contour lines.',
      premiseAlt: 'Top-down archival town and terrain survey plan inspired by {premise}.',
    },
    {
      title: 'Maritime & Route Chart: {place}',
      premiseTitle: 'Cartographic Plate: Transit & Passage Chart',
      prompt: 'Top-down 4:3 minimalist navigational route chart of the approaches to {place}, detailing {mapFeatures} with dashed passage lines, rhumb-line radiating geometry, and stippled relief. Style: {mediumDesc}. Palette: {palette}. Purely symbolic unlettered cartography, high-contrast line clarity.',
      premisePrompt: 'Top-down 4:3 navigational passage chart evoking {premise}, featuring fine rhumb lines, dashed journey routes, tiny pictorial landmark icons, and shaded coastal or mountain relief on warm rag paper. Style: {mediumDesc}. Palette: {palette}. Purely symbolic unlettered cartography.',
      alt: 'Minimalist navigational chart mapping approaches and routes around {place}.',
      premiseAlt: 'Navigational route chart evoking the geography of {premise}.',
    },
    {
      title: 'Bird’s-Eye Panorama: {place}',
      premiseTitle: 'Cartographic Plate: Oblique Pictorial Map',
      prompt: 'Oblique 4:3 bird’s-eye illustrated pictorial map overlooking {place} and {mapFeatures}, tiny hand-drawn rooftops, winding roads, and rolling terrain receding under soft cartographic clouds. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered artwork, rich heirloom detail.',
      premisePrompt: 'Oblique 4:3 bird’s-eye illustrated pictorial map bringing to life the world of {premise}, rendered with miniature hand-drawn structures, winding paths, and layered hills on warm parchment. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered cartographic artwork.',
      alt: 'Oblique bird’s-eye pictorial map overlooking {place}.',
      premiseAlt: 'Oblique bird’s-eye pictorial map illustrating the setting of {premise}.',
    },
    {
      title: 'Topographic Relief: {place}',
      premiseTitle: 'Cartographic Plate: Layered Relief Study',
      prompt: 'Top-down 4:3 sculptural topographic relief map around {place}, combining shaded valley contours, {mapFeatures}, fine grid parallels, and an understated compass star on textured archival paper. Style: {mediumDesc}. Palette: {palette}. Purely symbolic unlettered cartography.',
      premisePrompt: 'Top-down 4:3 shaded topographic relief chart shaped around {premise}, blending sculpted terrain shadows, delicate latitude lines, tiny landmark vignettes, and clean visual balance on cream parchment. Style: {mediumDesc}. Palette: {palette}. Purely symbolic unlettered cartography.',
      alt: 'Topographic relief map showing valleys and routes around {place}.',
      premiseAlt: 'Shaded topographic relief map inspired by {premise}.',
    },
  ],
  portrait: [
    {
      title: 'Character Study: {person}',
      premiseTitle: 'Portrait Study: Candid Three-Quarter View',
      prompt: 'Vertical 3:4 candid three-quarter character portrait of {person} dressed in {wardrobe}, composed expression and natural posture, resting one hand beside {object} with {environment} softly blurred behind. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Authentic human anatomy and texture, purely visual unlettered artwork.',
      premisePrompt: 'Vertical 3:4 candid three-quarter character portrait rooted in the world of {premise}, capturing an expressive, unposed human subject with authentic period clothing, natural skin texture, and evocative soft-focus background atmosphere. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Candid three-quarter portrait of {person} beside {object}.',
      premiseAlt: 'Candid three-quarter character portrait rooted in {premise}.',
    },
    {
      title: 'Window Light Study: {person}',
      premiseTitle: 'Portrait Study: Side-Lit Head & Shoulders',
      prompt: 'Vertical 3:4 intimate head-and-shoulders portrait of {person} turned slightly toward soft side window light inside {location}, wearing {wardrobe}, calm thoughtful gaze and crisp tonal modeling. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Dignified painterly realism, purely visual unlettered artwork.',
      premisePrompt: 'Vertical 3:4 intimate head-and-shoulders character portrait evoking {premise}, sculpted by soft directional window light, understated emotional intensity, and rich tactile brushwork. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Side-lit head-and-shoulders portrait of {person} inside {location}.',
      premiseAlt: 'Side-lit intimate character portrait evoking {premise}.',
    },
    {
      title: 'Environmental Portrait: {person}',
      premiseTitle: 'Portrait Study: Environmental Context',
      prompt: 'Vertical 3:4 medium-wide environmental portrait of {person} standing off-center within {environment} of {place}, dressed in {wardrobe} and holding {object}, architecture framing the figure with serene negative space. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered artwork.',
      premisePrompt: 'Vertical 3:4 medium-wide environmental portrait staging a protagonist from {premise} off-center within a detailed architectural or coastal backdrop, balancing human presence with atmospheric setting. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Environmental portrait of {person} standing in {place} holding {object}.',
      premiseAlt: 'Medium-wide environmental character portrait from {premise}.',
    },
    {
      title: 'Profile Silhouette: {person}',
      premiseTitle: 'Portrait Study: Rim-Lit Profile',
      prompt: 'Vertical 3:4 sculptural side-profile portrait of {person} in {wardrobe}, crisp rim lighting tracing hair and collar against a deep muted backdrop inspired by {location}. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Quiet classical poise, purely visual unlettered artwork.',
      premisePrompt: 'Vertical 3:4 sculptural side-profile portrait inspired by {premise}, defined by luminous rim light along the face and shoulder against a dark, softly textured background. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Rim-lit profile portrait of {person} against a muted backdrop.',
      premiseAlt: 'Sculptural rim-lit profile portrait inspired by {premise}.',
    },
    {
      title: 'Seated Study: {person}',
      premiseTitle: 'Portrait Study: Quiet Seated Pose',
      prompt: 'Vertical 3:4 relaxed seated portrait of {person} in {wardrobe} leaning slightly forward beside a wooden table holding {object}, natural unguarded expression and shallow interior depth. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Purely visual unlettered fine-art portrait.',
      premisePrompt: 'Vertical 3:4 quiet seated character portrait inspired by {premise}, showing expressive hands, lived-in wardrobe folds, and warm natural light falling across a thoughtful face. Style: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Seated portrait of {person} resting beside {object}.',
      premiseAlt: 'Quiet seated character portrait inspired by {premise}.',
    },
  ],
  vignette: [
    {
      title: 'Tailpiece Emblem: {object}',
      premiseTitle: 'Spot Vignette: Minimalist Emblem',
      prompt: 'Centered square 1:1 minimalist fine-press spot illustration of {object} isolated cleanly on a solid warm ivory background with delicate fading edges and generous surrounding whitespace. Style: {mediumDesc}. Palette: {palette}. Crisp silhouette clarity, purely visual unlettered artwork.',
      premisePrompt: 'Centered square 1:1 minimalist fine-press spot illustration distilling {premise} into a single iconic visual motif floating cleanly on solid warm ivory paper with soft faded edges and generous surrounding whitespace. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered emblem.',
      alt: 'Centered minimalist spot illustration of {object} on warm ivory paper.',
      premiseAlt: 'Centered minimalist spot vignette distilling {premise} on warm ivory paper.',
    },
    {
      title: 'Botanical & Object Spot: {place}',
      premiseTitle: 'Spot Vignette: Symmetrical Motif',
      prompt: 'Centered square 1:1 symmetrical spot illustration pairing {object} with a delicate botanical sprig native to {place}, floating effortlessly on a clean cream paper field with wide breathing margins. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered fine-press ornament.',
      premisePrompt: 'Centered square 1:1 symmetrical fine-press ornament evoking {premise} through two interlocking symbolic details framed by sparse botanical linework, floating cleanly on plain warm cream paper. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered artwork.',
      alt: 'Symmetrical spot illustration pairing {object} with a botanical detail from {place}.',
      premiseAlt: 'Symmetrical fine-press spot vignette evoking {premise}.',
    },
    {
      title: 'Quiet Still-Life Spot: {object}',
      premiseTitle: 'Spot Vignette: Soft Vignetted Scene',
      prompt: 'Centered square 1:1 understated spot study of {object} resting on a small folded scrap of linen, soft edges dissolving smoothly into a clean ivory background. Style: {mediumDesc}. Palette: {palette}. Refined editorial simplicity, purely visual unlettered artwork.',
      premisePrompt: 'Centered square 1:1 delicate miniature vignette capturing the essence of {premise} inside an organic soft-edged pool of brushwork that fades cleanly into solid cream paper. Style: {mediumDesc}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Understated spot study of {object} isolated on plain ivory paper.',
      premiseAlt: 'Miniature soft-edged vignette capturing the essence of {premise}.',
    },
    {
      title: 'Architectural Medallion: {place}',
      premiseTitle: 'Spot Vignette: Circular Cameo Detail',
      prompt: 'Centered square 1:1 loose circular cameo vignette glimpsing {environment} in {place}, hand-drawn edges tapering gracefully into untouched warm paper white. Style: {mediumDesc}. Palette: {palette}. Delicate fine-press economy, purely visual unlettered artwork.',
      premisePrompt: 'Centered square 1:1 hand-drawn circular cameo vignette depicting {premise} in miniature, delicate strokes tapering gracefully into an open warm ivory surround. Style: {mediumDesc}. Palette: {palette}. Mood: {atmosphere}. Purely visual unlettered artwork.',
      alt: 'Circular cameo spot illustration glimpsing {place}.',
      premiseAlt: 'Hand-drawn circular cameo vignette depicting {premise} in miniature.',
    },
    {
      title: 'Divider Flourish: {object}',
      premiseTitle: 'Spot Vignette: Horizontal Break Motif',
      prompt: 'Centered square 1:1 horizontally balanced spot motif built around {object}, crisp graphic rhythm floating in generous open cream margin with clean negative space above and below. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered fine-press ornament.',
      premisePrompt: 'Centered square 1:1 horizontally weighted spot motif inspired by {premise}, rendered with spare, confident strokes floating cleanly in wide cream whitespace. Style: {mediumDesc}. Palette: {palette}. Purely visual unlettered artwork.',
      alt: 'Horizontally balanced spot motif built around {object}.',
      premiseAlt: 'Horizontally balanced minimalist spot motif inspired by {premise}.',
    },
  ],
};

const IMAGE_USE_STAGING: Readonly<Record<ImageUse, readonly { composition: string; detail: string; finish: string }[]>> = {
  cover: [
    {
      composition: 'Full-bleed vertical 2:3 fine-art key illustration anchored in the lower half with generous, calm atmospheric negative space sweeping across the upper third.',
      detail: 'In the crisp near foreground, {visFore} catches oblique highlights while {visEnv} stretches into layered receding planes behind a solitary figure in {wardrobe}.',
      finish: 'Purely visual unlettered edge-to-edge composition with balanced museum-grade restraint and matte archival texture.',
    },
    {
      composition: 'Full-bleed vertical 2:3 intimate still-life key art framed off-center so quiet shadowed plaster and mist rise cleanly across the top third.',
      detail: 'Set inside {location} of {place}, {object} rests beside {visFore} with lived-in tactile grain, while a tall window opens onto {visEnv} in soft depth.',
      finish: 'Purely visual unlettered artwork, sculptural tonal separation, and timeless fine-press editorial poise.',
    },
    {
      composition: 'Full-bleed vertical 2:3 sweeping architectural vista looking down a quiet threshold toward {environment}, leaving open twilight sky across the upper third.',
      detail: 'Leading lines carry the eye past {visFore} in the foreground toward {visEnv} and a poised silhouette in {wardrobe} pausing in the middle distance.',
      finish: 'Purely visual unlettered artwork, strong foreground-to-horizon perspective, and rich surface tooth.',
    },
    {
      composition: 'Full-bleed vertical 2:3 graphic threshold composition sculpted by bold backlighting and calm uncluttered sky rising above the horizon line.',
      detail: 'A figure in {wardrobe} stands half-turned beside {object} and {visFore}, framed against the brooding geometry of {visEnv} in {place}.',
      finish: 'Purely visual unlettered artwork, clean edge-to-edge bleed, and unmistakable focal clarity.',
    },
    {
      composition: 'Full-bleed vertical 2:3 elevated high-angle vista overlooking {environment} in {place}, dense architectural storytelling below dissolving smoothly into mist near the upper edge.',
      detail: 'Tiny lived-in details—{visFore} along the lower vantage and the intricate rhythm of {visEnv} below—ground the scene with authentic period specificity.',
      finish: 'Purely visual unlettered fine-art illustration with serene visual breathing room and heirloom tonal harmony.',
    },
  ],
  'chapter-plate': [
    {
      composition: 'Full-bleed vertical 3:4 atmospheric interior plate composed with unhurried stillness and deep architectural perspective.',
      detail: 'Inside {location} in {place}, {visFore} sits in razor-sharp foreground focus alongside {object}, while shadowed doorways reveal glimpses of {visEnv}.',
      finish: 'Purely visual unlettered chapter-opening plate with nuanced shadow hierarchy and tactile paper feel.',
    },
    {
      composition: 'Full-bleed vertical 3:4 study framed from inside a tall casement window looking outward across {environment} in {place}.',
      detail: 'Weathered timber mullions and {visFore} anchor the near sill in crisp focus while {visEnv} unfolds beyond in layered atmospheric distance.',
      finish: 'Purely visual unlettered illustration balancing intimate indoor craft against wide exterior weather.',
    },
    {
      composition: 'Full-bleed vertical 3:4 quiet aftermath tableau capturing an emptied room moments after a hurried departure.',
      detail: 'An angled chair, weather beading on the glass, {object} left untouched beside {visFore}, and soft shadows across {location} tell the story without a single figure.',
      finish: 'Purely visual unlettered narrative plate with understated poetic restraint and deep tonal richness.',
    },
    {
      composition: 'Full-bleed vertical 3:4 close-up focal study isolating tactile period craft against softly blurred architectural depth.',
      detail: 'Centered on {object} resting amidst {visFore}, every scratch, crease, and woven fiber emerges clearly while {location} melts into quiet background shadow.',
      finish: 'Purely visual unlettered fine-press study emphasizing authentic material texture and intimate scale.',
    },
    {
      composition: 'Full-bleed vertical 3:4 establishing passage view leading the eye down a narrow rain-damp lane through {place}.',
      detail: 'Long oblique architectural shadows, {visFore} tucked along the stone kerb, and {visEnv} receding into mist establish an immersive sense of place.',
      finish: 'Purely visual unlettered artwork with crisp depth cues and lived-in environmental storytelling.',
    },
  ],
  'scene-illustration': [
    {
      composition: 'Widescreen 4:3 eye-level narrative tableau staged along clean rule-of-thirds geometry inside {location} in {place}.',
      detail: 'Two figures in {wardrobe} lean subtly across a narrow wooden table where {object} and {visFore} sit between them, surrounded by the lived-in texture of {visEnv}.',
      finish: 'Purely visual unlettered cinematic book illustration with natural human posture and authentic gesture.',
    },
    {
      composition: 'Widescreen 4:3 over-the-shoulder perspective framed through a sheltered stone doorway overlooking {environment}.',
      detail: 'Softly blurred foreground framing gives way to a sharp mid-ground figure in {wardrobe} pausing beside {visFore} as {visEnv} stretches into atmospheric mist.',
      finish: 'Purely visual unlettered narrative plate with asymmetric composition and deep visual momentum.',
    },
    {
      composition: 'Widescreen 4:3 dramatic interior scene illuminated by a single focused pool of warm task light inside {location}.',
      detail: 'Expressive hands and draped sleeves in {wardrobe} examine {object} amid {visFore}, while surrounding shelves and walls dissolve smoothly into velvet ambient shadow.',
      finish: 'Purely visual unlettered illustration rich in tactile warmth, intimacy, and quiet dramatic suspense.',
    },
    {
      composition: 'Widescreen 4:3 wide environmental tableau emphasizing human scale, shifting weather, and sweeping architectural depth across {place}.',
      detail: 'Small figures in {wardrobe} move through the middle distance past {visFore}, dwarfed by the layered sweep of {visEnv} beneath expansive skies.',
      finish: 'Purely visual unlettered artwork with grand cinematic breathing room and cohesive tonal control.',
    },
    {
      composition: 'Widescreen 4:3 low-angle dramatic turning-point frame using strong architectural verticals and crisp diagonal shadows.',
      detail: 'Rising above a poised figure in {wardrobe} holding {object} near {visFore}, the weathered walls of {location} and {visEnv} amplify the decisive stakes.',
      finish: 'Purely visual unlettered book-plate artwork with crisp edge lighting and expressive painterly confidence.',
    },
  ],
  map: [
    {
      composition: 'Top-down 4:3 hand-drawn antique regional cartographic plate centered on {place} and its surrounding approaches on warm ivory parchment.',
      detail: 'Delicate stippled shorelines, {mapFeatures}, fine elevation hachures, winding transit routes, miniature pictorial silhouettes echoing {visEnv}, and an ornate geometric compass rose organize the terrain.',
      finish: 'Purely symbolic unlettered archival cartography with crisp hierarchical line weights and clean parchment margins.',
    },
    {
      composition: 'Top-down 4:3 archival cadastral town survey plan charting the streets, courtyards, and waterfront blocks of {place}.',
      detail: 'Crisp architectural footprints, crosshatched waterways, {mapFeatures}, dotted passage lines, and subtle corner scrollwork sit cleanly on matte laid cream paper.',
      finish: 'Purely visual unlettered architectural cartography with disciplined fine-press engraving clarity.',
    },
    {
      composition: 'Top-down 4:3 minimalist navigational passage chart mapping the coastal and overland corridors around {place}.',
      detail: 'Radiating rhumb lines, dashed journey routes, {mapFeatures}, tiny landmark emblems, and shaded contour relief trace movement across the region without clutter.',
      finish: 'Purely symbolic unlettered maritime and route cartography with high-contrast line discipline.',
    },
    {
      composition: 'Oblique 4:3 bird’s-eye pictorial map overlooking {place} from an elevated painterly vantage.',
      detail: 'Miniature hand-drawn gables, harbour walls, {mapFeatures}, winding roads, and layered hills inspired by {visEnv} recede gracefully beneath soft engraved clouds.',
      finish: 'Purely visual unlettered heirloom cartographic illustration on warm aged rag stock.',
    },
    {
      composition: 'Top-down 4:3 sculptural topographic relief chart combining shaded valley contours and crisp surveying geometry around {place}.',
      detail: 'Softly modeled ridge shadows, {mapFeatures}, fine latitude parallels, delicate border rules, and a restrained compass star balance precision with hand-crafted warmth.',
      finish: 'Purely symbolic unlettered cartography with refined tonal relief and archival restraint.',
    },
  ],
  portrait: [
    {
      composition: 'Vertical 3:4 candid three-quarter character portrait composed with dignified painterly realism and shallow interior depth.',
      detail: 'The subject wears authentic lived-in {wardrobe}, composed expression and natural unposed posture, one hand resting beside {object} and {visFore} while {visEnv} softens quietly behind.',
      finish: 'Purely visual unlettered fine-art portrait with authentic human anatomy, expressive eyes, and natural skin texture.',
    },
    {
      composition: 'Vertical 3:4 intimate head-and-shoulders study turned slightly toward soft directional side window light inside {location}.',
      detail: 'Crisp tonal modeling traces weathered collar folds in {wardrobe}, thoughtful brow lines, and subtle ambient reflections echoing {visEnv} just beyond the glass.',
      finish: 'Purely visual unlettered character portrait with classical composure and rich tactile brushwork.',
    },
    {
      composition: 'Vertical 3:4 medium-wide environmental portrait placing the figure off-center within the lived-in architecture of {place}.',
      detail: 'Dressed in {wardrobe} beside {object} and {visFore}, the subject stands in quiet balance with the stone frames and receding depth of {visEnv}.',
      finish: 'Purely visual unlettered editorial portrait pairing human presence with evocative negative space.',
    },
    {
      composition: 'Vertical 3:4 sculptural side-profile portrait carved by luminous rim lighting against a deep muted backdrop.',
      detail: 'Crisp edge light traces hair, jaw, and textured wool lapels in {wardrobe}, with faint architectural hints of {location} receding into warm dark tone.',
      finish: 'Purely visual unlettered fine-art profile with quiet classical restraint and velvety shadow depth.',
    },
    {
      composition: 'Vertical 3:4 relaxed seated portrait capturing an unguarded moment beside a worn timber worktable.',
      detail: 'Leaning gently forward in {wardrobe} with expressive hands resting near {object} and {visFore}, the subject sits bathed in natural light against soft shadows of {location}.',
      finish: 'Purely visual unlettered character study rich in lived-in fabric weight and quiet psychological presence.',
    },
  ],
  vignette: [
    {
      composition: 'Centered square 1:1 minimalist fine-press spot illustration isolated cleanly on solid warm ivory rag paper with generous untouched margins.',
      detail: 'Distills the scene into a single crisp emblem pairing {object} with a subtle tactile accent from {visFore}, edges tapering gracefully into the surrounding cream field.',
      finish: 'Purely visual unlettered tailpiece ornament with clean silhouette legibility and effortless breathing room.',
    },
    {
      composition: 'Centered square 1:1 symmetrical spot ornament balanced neatly inside wide plain cream paper whitespace.',
      detail: 'Interlocks {object} with delicate botanical sprigs and fine architectural linework native to {place}, fading cleanly outward without heavy borders.',
      finish: 'Purely visual unlettered fine-press emblem crafted for clean book-page integration.',
    },
    {
      composition: 'Centered square 1:1 soft-edged miniature still-life vignette floating effortlessly on clean warm ivory stock.',
      detail: 'Captures {object} resting on folded linen beside a tiny detail from {visFore}, delicate brushwork dissolving smoothly into untouched paper white.',
      finish: 'Purely visual unlettered editorial spot illustration with refined simplicity and airy balance.',
    },
    {
      composition: 'Centered square 1:1 loose circular cameo vignette enclosed only by tapering hand-drawn strokes on open warm cream paper.',
      detail: 'Offers a quiet miniature glimpse of {visEnv} in {place} with a small foreground hint of {object}, dissolving gracefully at its perimeter.',
      finish: 'Purely visual unlettered heirloom spot artwork with delicate fine-press economy.',
    },
    {
      composition: 'Centered square 1:1 horizontally balanced chapter-break motif floating in generous open cream margin above and below.',
      detail: 'Built around crisp graphic strokes of {object} accented by subtle geometric echoes of {visFore}, keeping the silhouette bold even at small print sizes.',
      finish: 'Purely visual unlettered fine-press divider ornament with confident tactile ink work.',
    },
  ],
};

function generateImagePrompts(
  pool: LanguagePool,
  req: GenerateRequest,
  seed: string,
  rng: () => number,
  paramBag: Record<string, unknown>,
): ImagePromptItem[] {
  const use: ImageUse = req.imageUse ?? 'cover';
  const medium: ImageMedium = req.imageMedium ?? 'woodcut';
  const mood: ImageMood = req.imageMood ?? 'auto';
  const templates = IMAGE_USE_TEMPLATES[use];
  const stagings = IMAGE_USE_STAGING[use];
  const aspectRatio = IMAGE_USE_ASPECT[use];
  const mediumDesc = IMAGE_MEDIUM_DESCRIPTIONS[medium];
  const eraProfile = detectEraProfile(req.era, req.genre);
  const craft = ERA_STORY_CRAFT[eraProfile] ?? ERA_STORY_CRAFT.contemporary;
  const eraRuleset = resolveEnglishRuleset(req);
  const givenSrc = eraRuleset ? eraRuleset.given : pool.given;
  const surnameSrc = eraRuleset ? eraRuleset.surnames : pool.surnames;
  const placeSrc = eraRuleset ? eraRuleset.places : pool.places;
  const allGiven = [...givenSrc.f, ...givenSrc.m, ...givenSrc.n];
  const premise = req.premise?.trim() || '';
  const moodDir = mood !== 'auto' ? IMAGE_MOOD_DIRECTION[mood] : null;

  const tplOrder = shuffled(rng, templates);
  const stageOrder = shuffled(rng, stagings);
  const placeOrder = shuffled(rng, placeSrc);
  const locOrder = shuffled(rng, craft.locations);
  const objOrder = shuffled(rng, craft.objects);
  const envOrder = shuffled(rng, craft.visual.environments);
  const lightOrder = shuffled(rng, craft.visual.lighting);
  const palOrder = shuffled(rng, craft.visual.palettes);
  const wardOrder = shuffled(rng, craft.visual.wardrobe);
  const mapFeat = craft.visual.mapFeatures[0]!;
  const items: ImagePromptItem[] = [];

  for (let idx = 0; idx < req.count; idx++) {
    const tpl = tplOrder[idx % tplOrder.length]!;
    const stg = stageOrder[idx % stageOrder.length]!;
    const place = placeOrder[idx % placeOrder.length]!.display;
    const person = `${pick(rng, allGiven).display} ${pick(rng, surnameSrc).display}`;
    const location = locOrder[idx % locOrder.length]!;
    const object = objOrder[idx % objOrder.length]!;
    const environment = envOrder[idx % envOrder.length]!;
    const lighting = moodDir ? moodDir.lighting : lightOrder[idx % lightOrder.length]!;
    const palette = moodDir ? moodDir.palette : palOrder[idx % palOrder.length]!;
    const atmosphere = moodDir ? moodDir.atmosphere : `${eraProfile.replace(/-/g, ' ')} realism, grounded and evocative`;
    const wardrobe = wardOrder[idx % wardOrder.length]!;
    const exp = analyzePremise(premise, req.genre, req.era, rng);

    const fill = (s: string) =>
      s
        .replace(/\{place\}/g, place)
        .replace(/\{person\}/g, person)
        .replace(/\{location\}/g, location)
        .replace(/\{object\}/g, object)
        .replace(/\{premise\}/g, exp.anchor || premise)
        .replace(/\{environment\}/g, environment)
        .replace(/\{lighting\}/g, lighting)
        .replace(/\{palette\}/g, palette)
        .replace(/\{atmosphere\}/g, atmosphere)
        .replace(/\{wardrobe\}/g, wardrobe)
        .replace(/\{mapFeatures\}/g, mapFeat)
        .replace(/\{visFore\}/g, exp.visualForeground)
        .replace(/\{visEnv\}/g, exp.visualEnvironment)
        .replace(/\{visAtmos\}/g, exp.visualAtmosphere)
        .replace(/\{mediumDesc\}/g, mediumDesc);

    const rawTitle = premise ? tpl.premiseTitle : tpl.title;
    const rawAlt = premise ? tpl.premiseAlt : tpl.alt;
    const focalSentence = exp.anchor
      ? `The visual narrative centers organically on ${exp.anchor}, translated into physical storytelling cues rather than literal exposition.`
      : '';
    const fullImageBrief = [
      fill(stg.composition),
      fill(stg.detail),
      focalSentence,
      `Atmosphere and light: ${fill(exp.visualAtmosphere)}, shaped by ${lighting} across a cohesive palette of ${palette} (${atmosphere}).`,
      `Medium and craft: ${mediumDesc}. ${fill(stg.finish)}`,
    ]
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    items.push({
      id: makeGeneratedId('image', seed, idx, paramBag),
      use,
      medium,
      language: req.language,
      title: capWords(fill(rawTitle), 15),
      prompt: capWords(fullImageBrief, 255),
      altText: capWords(fill(rawAlt), 34),
      aspectRatio,
      seedRef: `det:${seed}:${idx}`,
    });
  }
  return items;
}

/**
 * Generate candidate items deterministically and offline.
 * Identical `seed` + params always yield identical output on any device.
 */
export function generateDeterministic(
  req: GenerateRequest,
  blocklist?: BlocklistConfig,
  exclude?: NameExclusionSet,
): DeterministicResult {
  const seed = req.seed?.trim() || 'beuk-default-seed';
  const pool = getPool(req.language);
  const paramBag: Record<string, unknown> = {
    kind: req.kind,
    language: req.language,
    nameKind: req.nameKind ?? null,
    gender: req.gender ?? null,
    titleStyle: req.titleStyle ?? null,
    chapterStyle: req.chapterStyle ?? null,
    genre: req.genre ?? null,
    era: req.era ?? null,
    frameKind: req.frameKind ?? null,
    promptKind: req.promptKind ?? null,
    imageUse: req.imageUse ?? null,
    imageMedium: req.imageMedium ?? null,
    ...(req.imageMood && req.imageMood !== 'auto' ? { imageMood: req.imageMood } : {}),
    premise: req.premise ?? null,
  };
  const draw = (drawSeed: string): GeneratedItem[] => {
    const rng = mulberry32(hashSeed(`${drawSeed}|${canonicalJson(paramBag)}`));
    if (req.kind === 'names') return generateNames(pool, req, drawSeed, rng, paramBag, blocklist, exclude);
    if (req.kind === 'titles') return generateBookTitles(pool, req, drawSeed, rng, paramBag, blocklist, exclude);
    if (req.kind === 'chapters') return generateChapterNames(pool, req, drawSeed, rng, paramBag);
    if (req.kind === 'epigraphs') return generateEpigraphs(pool, req, drawSeed, rng, paramBag);
    if (req.kind === 'prompts') return generatePrompts(pool, req, drawSeed, rng, paramBag);
    if (req.kind === 'images') return generateImagePrompts(pool, req, drawSeed, rng, paramBag);
    return generateFrames(pool, req, drawSeed, rng, paramBag);
  };

  // Every item, every text field: an item holding a word from the offensive-word lists (src/generators/offensive.ts)
  // or from the writer's own blocked list is not offered. A batch short of items is filled from further draws of the
  // same seed (seed·1, seed·2 …, so it stays deterministic), never with a screened item; after six it may stay short.
  const blocked = [...(blocklistData.blocked as readonly string[]), ...(blocklist?.blocked ?? [])].map(normalizeForMatch).filter(Boolean);
  const kept: GeneratedItem[] = [];
  const texts = new Set<string>();
  for (let attempt = 0; attempt <= 6 && kept.length < req.count; attempt++) {
    for (const it of draw(attempt === 0 ? seed : `${seed}·${attempt}`)) {
      if (kept.length >= req.count) break;
      if (offensiveHit(it) || blockedHit(it, blocked)) continue;
      const text = JSON.stringify(collectStrings(it).filter((f) => f.field !== 'seedRef').map((f) => f.value));
      if (texts.has(text)) continue;
      texts.add(text);
      kept.push(it);
    }
  }
  if (!kept.length) return { items: [], seed, provider: 'deterministic' };

  const checked = validateGeneratedItems(req.kind, kept, blocklist);
  if (!checked.ok) {
    throw new Error(`Deterministic generator validation failed: ${checked.errors.join('; ')}`);
  }

  return {
    items: checked.items.map((it, i) => withContentId(it, seed, i, paramBag)),
    seed,
    provider: 'deterministic',
  };
}

/** A term of the writer's blocked list standing as whole words in any text field of `item`. */
function blockedHit(item: GeneratedItem, blocked: readonly string[]): boolean {
  if (!blocked.length) return false;
  for (const { field, value } of collectStrings(item)) {
    if (field === 'seedRef') continue;
    const padded = ` ${normalizeForMatch(value)} `;
    if (blocked.some((term) => padded.includes(` ${term} `))) return true;
  }
  return false;
}

/** The item's id from its seed, its place in the batch, the settings AND its own text (review defect 3): two batches of
 *  one seed that exclude different names deal different texts at the same place, and they must not share an id. The
 *  kind prefix (everything before the last "-") stays. */
function withContentId<T extends GeneratedItem>(item: T, seed: string, index: number, paramBag: Record<string, unknown>): T {
  const prefix = item.id.slice(0, item.id.lastIndexOf('-'));
  const text = collectStrings(item).filter((f) => f.field !== 'seedRef').map((f) => f.value);
  return { ...item, id: makeGeneratedId(prefix, seed, index, { params: paramBag, text }) };
}
