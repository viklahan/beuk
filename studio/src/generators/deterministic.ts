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
  const premiseClause = premiseTrim ? ` Everything turns on ${premiseTrim}.` : '';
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
    const fill = (s: string) =>
      s
        .replace(/\{place\}/g, place)
        .replace(/\{personA\}/g, personA)
        .replace(/\{personB\}/g, personB)
        .replace(/\{location\}/g, location)
        .replace(/\{object\}/g, obj)
        .replace(/\{role\}/g, role)
        .replace(/\{pressure\}/g, pressure)
        .replace(/\{premiseClause\}/g, premiseClause);

    items.push({
      id: makeGeneratedId(promptKind, seed, idx, paramBag),
      kind: promptKind,
      language: req.language,
      title: capWords(fill(tpl.title), 15),
      prompt: capWords(fill(tpl.prompt), 88),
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
  woodcut: 'end-grain boxwood relief woodcut engraving, razor-sharp burin hatching, matte carbon-black ink pressed onto warm cotton rag',
  watercolor: 'dry-brush and transparent mineral watercolour wash over faint 2H graphite underdrawing on cold-press rag paper, unblended edges',
  'oil-painting': 'alla prima muted oil study on raw linen, restrained impasto highlights, matte varnish, visible bristle economy',
  'ink-etching': 'fine intaglio copperplate etching with aquatint tonal wash and crisp drypoint shadows on laid archival paper',
  photography: 'medium-format 6x7 silver-gelatin documentary photograph, 80mm lens at f/4, natural grain, unretouched tonal separation',
  linocut: 'hand-pulled two-block reduction linocut print, bold carved gouge geometry, slightly imperfect letterpress ink transfer on uncoated stock',
};

const IMAGE_USE_ASPECT: Readonly<Record<ImageUse, ImageAspect>> = {
  cover: '2:3',
  'chapter-plate': '3:4',
  'scene-illustration': '4:3',
  map: '4:3',
  portrait: '3:4',
  vignette: '1:1',
};

const IMAGE_USE_TEMPLATES: Readonly<
  Record<ImageUse, readonly { title: string; prompt: string; alt: string }[]>
> = {
  cover: [
    {
      title: 'Jacket Composition: {place} Foreground Study',
      prompt: 'Literary book jacket artwork in 2:3 vertical proportion. Lower third foregrounds {subject} resting in sharp focus against {environment} of {place}; upper 40% holds calm uncluttered sky or wall tone for cover typography. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. No text, no lettering, no border frames, no glossy digital airbrushing.',
      alt: 'Vertical book jacket artwork showing {subject} set against {place}.',
    },
    {
      title: 'Jacket Study: Still-Life Emblem for {place}',
      prompt: 'Restrained editorial cover still life framed off-centre on a clean tabletop surface inside {location}: {subject} angled toward the spine edge, leaving generous quiet negative space across the upper half for title type. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Zero text, zero logos, zero artificial bloom.',
      alt: 'Editorial still-life book cover featuring {subject} inside {location}.',
    },
    {
      title: 'Jacket Perspective: Approach to {place}',
      prompt: 'Architectural literary cover composition looking down an unpeopled street toward {environment} in {place}, with a single subtle focal cue of {subject} in the near foreground. Clean tonal breathing room across the top third for jacket typography. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. No embedded text, no watermarks.',
      alt: 'Architectural vertical book cover view approaching {place} with {subject} in front.',
    },
  ],
  'chapter-plate': [
    {
      title: 'Frontispiece Plate: {location}',
      prompt: 'Full-page 3:4 chapter frontispiece for print press: quiet interior study of {location} in {place} where {subject} lies untouched near the edge of the frame, balanced with wide breathing margins for uncoated book paper. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. No captions, no borders, no digital gloss.',
      alt: 'Chapter frontispiece plate showing {subject} inside {location}.',
    },
    {
      title: 'Chapter Plate: Window Over {place}',
      prompt: 'Editorial chapter-opener plate framed from inside a tall window looking out onto {environment} in {place}, with {subject} placed deliberately on the sill in shallow depth of field. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Crisp shadow hierarchy legible in monochrome print. No text or signatures.',
      alt: 'Chapter opener plate looking through a window toward {place} past {subject}.',
    },
    {
      title: 'Chapter Plate: After Departure',
      prompt: 'Quiet narrative plate depicting an empty threshold in {place} moments after someone has left—an angled chair, scuff of weather, and {subject} remaining in clear visual focus against {environment}. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. No lettering, no watermarks.',
      alt: 'Quiet chapter plate of an emptied space in {place} with {subject} left behind.',
    },
  ],
  'scene-illustration': [
    {
      title: 'Scene Plate: The Exchange in {place}',
      prompt: 'Horizontal 4:3 editorial book illustration inside {location} in {place}: two figures in {wardrobe} seated across a narrow table, posture guarded, with {subject} placed cleanly between them. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Natural documentary eye-level perspective, zero melodrama, no speech bubbles, no text.',
      alt: 'Book illustration of two figures facing each other in {location} with {subject} between them.',
    },
    {
      title: 'Scene Plate: Street Watch in {place}',
      prompt: 'Horizontal narrative plate framed from a sheltered doorway in {place}: {environment} stretching into shallow depth while a lone figure in {wardrobe} pauses beside {subject}. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Composed with asymmetric rule-of-thirds restraint. No text, no glossy render artifacts.',
      alt: 'Narrative illustration of a figure paused in {place} beside {subject}.',
    },
    {
      title: 'Scene Plate: Late Work at {location}',
      prompt: 'Horizontal interior illustration showing hands and torso of a figure in {wardrobe} examining {subject} under tight task illumination inside {location}, surrounding architectural detail falling cleanly into deep tonal shadow. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. No text, no watermarks.',
      alt: 'Close interior scene illustration of a character examining {subject} inside {location}.',
    },
  ],
  map: [
    {
      title: 'Cartographic Plate: District of {place}',
      prompt: 'Fine-press hand-drawn book map of {place} and surrounding terrain, charting {mapFeatures}, with an understated geometric compass rose and a small marginalia study of {subject}. Medium: {mediumDesc}. Palette: {palette}. Crisp hierarchical line weights readable at 6x9 print trim size. Strictly no gibberish labels, no modern UI pins, no watermarks.',
      alt: 'Hand-drawn fine-press book map of {place} charting surrounding routes and landmarks.',
    },
    {
      title: 'Survey Plan: Environs of {place}',
      prompt: 'Top-down archival cadastral plan of {place} showing {mapFeatures}, shaded contour hachures, scale bar geometry, and a corner cartouche echoing {subject}. Medium: {mediumDesc}. Palette: {palette}. Uncoated ivory paper ground, balanced gutters for two-page endpapers. No illegible fake text or glossy bevels.',
      alt: 'Top-down archival survey plan of {place} with contour hachures and routes.',
    },
    {
      title: 'Endpaper Chart: Approaches to {place}',
      prompt: 'Minimalist literary endpaper chart mapping the approaches to {place}, detailing {mapFeatures} with clean dashed transit lines and subtle stippled relief anchored around {subject}. Medium: {mediumDesc}. Palette: {palette}. Clean print-ready contrast, no fake lettering, no watermarks.',
      alt: 'Minimalist endpaper chart mapping the approaches and landmarks of {place}.',
    },
  ],
  portrait: [
    {
      title: 'Character Study: {person}',
      prompt: 'Three-quarter editorial portrait of {person} wearing {wardrobe}, unposed and candid, resting one hand near {subject} with a muted suggestion of {environment} out of focus behind. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Restrained expression, authentic human proportions, no plastic skin, no text or frame borders.',
      alt: 'Editorial three-quarter portrait of {person} alongside {subject}.',
    },
    {
      title: 'Window Study: {person} in {place}',
      prompt: 'Quiet head-and-shoulders literary portrait of {person} turned slightly toward side window light inside {location}, dressed in {wardrobe}, with {subject} resting in the lower foreground margin. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. Dignified unsentimental realism. No text or signatures.',
      alt: 'Side-lit portrait study of {person} inside {location} with {subject}.',
    },
    {
      title: 'Environmental Portrait: {person}',
      prompt: 'Medium-wide character plate of {person} standing off-centre within {environment} of {place}, wearing {wardrobe} and carrying {subject}. Architecture frames the figure with calm negative space. Medium: {mediumDesc}. Lighting: {lighting}. Palette: {palette}. No text, no watermarks, no exaggerated glamour.',
      alt: 'Environmental portrait of {person} standing within {place} holding {subject}.',
    },
  ],
  vignette: [
    {
      title: 'Chapter Tailpiece: {subject}',
      prompt: 'Centered 1:1 book tailpiece vignette of {subject} isolated cleanly on plain unadorned warm paper white, delicate fading edges with no outer border box. Medium: {mediumDesc}. Palette: {palette}. Minimalist fine-press economy that scales down crisply to 1.5 inches in print. No text or frame.',
      alt: 'Centered chapter tailpiece spot illustration of {subject} on plain paper.',
    },
    {
      title: 'Title-Page Spot: {place} Detail',
      prompt: 'Compact symmetrical fine-press spot illustration pairing {subject} with a small botanical or architectural detail drawn from {place}, floating on pure paper white with generous margin. Medium: {mediumDesc}. Palette: {palette}. Crisp ink-to-paper ratio for letterpress reproduction. No letters or watermarks.',
      alt: 'Compact symmetrical spot illustration pairing {subject} with a detail from {place}.',
    },
    {
      title: 'Section Break Emblem: {subject}',
      prompt: 'Understated horizontal-weighted spot study of {subject} resting alone on a small scrap of folded cloth, isolated on clean cream rag ground with zero background clutter. Medium: {mediumDesc}. Palette: {palette}. Editorial restraint suited to literary fiction. No text, no borders.',
      alt: 'Understated spot study of {subject} isolated on plain cream paper.',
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
  const templates = IMAGE_USE_TEMPLATES[use];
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

  const tplOrder = shuffled(rng, templates);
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
    const place = placeOrder[idx % placeOrder.length]!.display;
    const person = `${pick(rng, allGiven).display} ${pick(rng, surnameSrc).display}`;
    const location = locOrder[idx % locOrder.length]!;
    const subject = premise || objOrder[idx % objOrder.length]!;
    const environment = envOrder[idx % envOrder.length]!;
    const lighting = lightOrder[idx % lightOrder.length]!;
    const palette = palOrder[idx % palOrder.length]!;
    const wardrobe = wardOrder[idx % wardOrder.length]!;
    const fill = (s: string) =>
      s
        .replace(/\{place\}/g, place)
        .replace(/\{person\}/g, person)
        .replace(/\{location\}/g, location)
        .replace(/\{subject\}/g, subject)
        .replace(/\{environment\}/g, environment)
        .replace(/\{lighting\}/g, lighting)
        .replace(/\{palette\}/g, palette)
        .replace(/\{wardrobe\}/g, wardrobe)
        .replace(/\{mapFeatures\}/g, mapFeat)
        .replace(/\{mediumDesc\}/g, mediumDesc);

    items.push({
      id: makeGeneratedId('image', seed, idx, paramBag),
      use,
      medium,
      language: req.language,
      title: capWords(fill(tpl.title), 15),
      prompt: capWords(fill(tpl.prompt), 118),
      altText: capWords(fill(tpl.alt), 34),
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
  const paramBag = {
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
