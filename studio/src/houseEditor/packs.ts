/**
 * Phase 3 opt-in, versioned, sourced rule packs (zero AI, offline, deterministic).
 *
 * Every pack declares its version, language coverage, and source data.
 * Flag-raising packs (anachronisms, pov, setups, sensitivity) are OFF by default until
 * the writer opts in via BookEditorSettings.packs.
 * Senses is strictly Counts-only and never raises a fault.
 */

import {
  type CovenantMatchEntry,
  findCharacterMentions,
  tokenizeWords,
} from './text.ts';
import {
  type AnachronismCustomEntry,
  type BookEditorSettings,
  type CovenantCharacter,
  type Flag,
  type LostAnchor,
  type SensesRow,
  type SetupMark,
  makeCovenantRef,
} from './store.ts';
import {
  type ParsedSection,
  isAfter,
  resolveAnchor,
} from './continuity.ts';

export interface RulePackDescriptor {
  id: 'anachronisms' | 'pov' | 'senses' | 'setups' | 'sensitivity';
  name: string;
  version: string;
  languages: readonly string[];
  source: string;
  defaultEnabled: boolean;
  raisesFlags: boolean;
}

export const RULE_PACK_REGISTRY: readonly RulePackDescriptor[] = [
  {
    id: 'anachronisms',
    name: 'Anachronisms (dated word list)',
    version: '1.0.0',
    languages: ['en'],
    source: 'Curated historical first-attestation table (public historical dates & standard dictionary attestations) + writer entries',
    defaultEnabled: false,
    raisesFlags: true,
  },
  {
    id: 'pov',
    name: 'Point of view (mechanical slips)',
    version: '1.0.0',
    languages: ['en'],
    source: 'Writer-marked scene POV character + visible internal-state verb list',
    defaultEnabled: false,
    raisesFlags: true,
  },
  {
    id: 'senses',
    name: 'Senses (counts only)',
    version: '1.0.0',
    languages: ['en'],
    source: 'Visible five-sense cue word list (sight, sound, smell, taste, touch)',
    defaultEnabled: true,
    raisesFlags: false,
  },
  {
    id: 'setups',
    name: 'Setup and payoff (writer-marked)',
    version: '1.0.0',
    languages: ['en'],
    source: 'Writer-declared setup marks only; never guesses unmarked setups',
    defaultEnabled: false,
    raisesFlags: true,
  },
  {
    id: 'sensitivity',
    name: 'Sensitivity terms (opt-in second look)',
    version: '1.0.0',
    languages: ['en'],
    source: 'Writer-visible opt-in term list; neutral question only, never a verdict',
    defaultEnabled: false,
    raisesFlags: true,
  },
] as const;

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface AnachronismEntry {
  term: string;
  firstAttestedYear: number;
  source: string;
  note?: string;
}

/**
 * Visible, sourced historical first-attestation table for the opt-in Anachronisms pack.
 * Dates reflect widely documented first commercial/lexical attestation in English.
 */
export const ANACHRONISM_ENTRIES: readonly AnachronismEntry[] = [
  { term: 'telegraph', firstAttestedYear: 1794, source: 'Historical lexical attestation (optical/electric telegraph)' },
  { term: 'photograph', firstAttestedYear: 1839, source: 'John Herschel, 1839' },
  { term: 'okay', firstAttestedYear: 1839, source: 'Boston Morning Post, 1839' },
  { term: 'telephone', firstAttestedYear: 1876, source: 'Commercial electrical telephone, 1876' },
  { term: 'jeans', firstAttestedYear: 1873, source: 'Riveted denim work trousers, 1873' },
  { term: 'automobile', firstAttestedYear: 1895, source: 'English print adoption, 1895' },
  { term: 'sneakers', firstAttestedYear: 1895, source: 'Rubber-soled athletic shoes, 1895' },
  { term: 'flashlight', firstAttestedYear: 1898, source: 'Dry-cell electric hand torch, 1898' },
  { term: 'aspirin', firstAttestedYear: 1899, source: 'Bayer trademark registration, 1899' },
  { term: 'tarmac', firstAttestedYear: 1901, source: 'Edgar Purnell Hooley patent, 1901' },
  { term: 'espresso', firstAttestedYear: 1901, source: 'Luigi Bezzera steam machine, 1901' },
  { term: 'airplane', firstAttestedYear: 1903, source: 'Powered flight lexical adoption, 1903' },
  { term: 'wristwatch', firstAttestedYear: 1904, source: 'Early 20th-century wrist watch adoption' },
  { term: 'plastic', firstAttestedYear: 1907, source: 'Synthetic Bakelite era, 1907', note: 'Synthetic polymer sense' },
  { term: 'helicopter', firstAttestedYear: 1907, source: 'First piloted rotorcraft, 1907' },
  { term: 'television', firstAttestedYear: 1907, source: 'English lexical attestation, 1907 (broadcast 1927)' },
  { term: 'neon sign', firstAttestedYear: 1910, source: 'Georges Claude neon discharge lamp, 1910' },
  { term: 'headphones', firstAttestedYear: 1910, source: 'Nathaniel Baldwin headset, 1910' },
  { term: 'cellophane', firstAttestedYear: 1912, source: 'Jacques Brandenberger patent, 1912' },
  { term: 'stainless steel', firstAttestedYear: 1913, source: 'Harry Brearley, 1913' },
  { term: 't-shirt', firstAttestedYear: 1920, source: 'F. Scott Fitzgerald lexical attestation, 1920' },
  { term: 'microfilm', firstAttestedYear: 1920, source: 'Commercial document microfilming, 1920' },
  { term: 'zipper', firstAttestedYear: 1923, source: 'B.F. Goodrich trademark, 1923' },
  { term: 'penicillin', firstAttestedYear: 1928, source: 'Alexander Fleming, 1928' },
  { term: 'sunglasses', firstAttestedYear: 1929, source: 'Mass-market tinted eyewear, 1929' },
  { term: 'supermarket', firstAttestedYear: 1933, source: 'English print adoption, 1933' },
  { term: 'nylon', firstAttestedYear: 1935, source: 'Wallace Carothers / DuPont, 1935' },
  { term: 'fluorescent tube', firstAttestedYear: 1938, source: 'Commercial fluorescent lamp launch, 1938' },
  { term: 'fluorescent light', firstAttestedYear: 1938, source: 'Commercial fluorescent lamp launch, 1938' },
  { term: 'ballpoint pen', firstAttestedYear: 1938, source: 'László Bíró patent, 1938' },
  { term: 'radar', firstAttestedYear: 1940, source: 'U.S. Navy acronym coinage, 1940' },
  { term: 'polyester', firstAttestedYear: 1941, source: 'Whinfield & Dickson patent, 1941' },
  { term: 'antibiotic', firstAttestedYear: 1941, source: 'Selman Waksman medical usage, 1941' },
  { term: 'duct tape', firstAttestedYear: 1943, source: 'WWII waterproof cloth tape, 1943' },
  { term: 'microwave', firstAttestedYear: 1946, source: 'Percy Spencer / Radarange, 1946' },
  { term: 'transistor', firstAttestedYear: 1948, source: 'Bell Labs announcement, 1948' },
  { term: 'velcro', firstAttestedYear: 1948, source: 'George de Mestral invention, 1948' },
  { term: 'laser', firstAttestedYear: 1960, source: 'Theodore Maiman demonstration, 1960' },
  { term: 'internet', firstAttestedYear: 1974, source: 'TCP specification coinage, 1974' },
  { term: 'gps', firstAttestedYear: 1978, source: 'Navstar satellite launch, 1978' },
  { term: 'email', firstAttestedYear: 1979, source: 'Electronic mail shorthand, 1979' },
  { term: 'smartphone', firstAttestedYear: 1995, source: 'English lexical attestation, 1995' },
  { term: 'wifi', firstAttestedYear: 1999, source: 'Wi-Fi Alliance branding, 1999' },
] as const;

/**
 * Phase 3.1 — Opt-in Anachronisms pack (English only; requires book eraYear).
 */
export function checkAnachronisms(
  parsed: ParsedSection[],
  settings?: BookEditorSettings,
): Flag[] {
  if (!settings?.packs?.anachronisms) return [];
  const eraYear = settings.eraYear;
  if (typeof eraYear !== 'number' || !Number.isFinite(eraYear)) return [];

  const combined: AnachronismEntry[] = [
    ...ANACHRONISM_ENTRIES,
    ...(settings.customAnachronisms ?? []).map((e: AnachronismCustomEntry) => ({
      term: e.term.trim(),
      firstAttestedYear: e.firstAttestedYear,
      source: e.source ?? 'Writer-added dated term',
      note: e.note,
    })),
  ].filter((e) => Boolean(e.term) && e.firstAttestedYear > eraYear);

  if (combined.length === 0) return [];

  const compiled = combined.map((entry) => ({
    entry,
    re: new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(entry.term)}(?![\\p{L}\\p{N}_])`, 'iu'),
  }));

  const flags: Flag[] = [];
  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      if (sent.containerKind === 'verse') continue;
      for (const item of compiled) {
        if (!item.re.test(sent.clean)) continue;
        flags.push({
          id: `anachronism_${item.entry.term.replace(/\s+/g, '_')}_${sec.section.id}_${sent.s}`,
          kind: 'anachronism',
          key: item.entry.term.toLowerCase(),
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
          title: `'${item.entry.term}' is attested in ${item.entry.firstAttestedYear} (after ${eraYear})`,
          detail: `'${item.entry.term}' is first attested in ${item.entry.firstAttestedYear} (${item.entry.source}), after the year you set for this book (${eraYear}). Is that meant?`,
          basis: { rule: 'anachronism/1' },
          confidence: 'needs-author-check',
          meta: {
            term: item.entry.term,
            firstAttestedYear: item.entry.firstAttestedYear,
            eraYear,
          },
        });
      }
    }
  }

  return flags;
}

/**
 * Visible list of direct internal-state verbs used by the opt-in POV mechanical-slip pack.
 * Only catches clear named-character interiority in another character's marked POV scene.
 */
export const POV_INTERNAL_VERBS = [
  'thought',
  'wondered',
  'remembered',
  'recalled',
  'realised',
  'realized',
  'knew that',
  'hoped that',
  'feared that',
  'wished that',
  'doubted that',
  'felt a pang',
  'felt a surge',
  'felt a wave',
] as const;

const POV_INTERNAL_RE = new RegExp(
  `^\\s*(?:,[^,]{1,30},\\s*)?(?:suddenly\\s+|quietly\\s+|silently\\s+|secretly\\s+|briefly\\s+|still\\s+|never\\s+)?(?:${POV_INTERNAL_VERBS.map(escapeRegExp).join('|')})\\b`,
  'i',
);

const EXTERNAL_HEDGING_RE = /\b(?:seemed\s+to|appeared\s+to|looked\s+(?:as\s+if|like)|must\s+have|might\s+have|could\s+have|probably|perhaps)\b/i;

/**
 * Phase 3.2 — Opt-in POV mechanical slips pack.
 * Only inspects scenes where the writer explicitly marked a POV character on the scene card.
 * Never claims anything about psychic distance.
 */
export function checkPovSlips(
  parsed: ParsedSection[],
  characters: CovenantCharacter[],
  settings?: BookEditorSettings,
): Flag[] {
  if (!settings?.packs?.pov || characters.length < 2) return [];

  const matchEntries: CovenantMatchEntry[] = characters.map((c) => ({
    id: c.id,
    name: c.name,
    aliases: c.aliases,
  }));

  const resolvePovChar = (povRef: string): CovenantCharacter | null => {
    const trimmed = povRef.trim();
    if (!trimmed) return null;
    return (
      characters.find(
        (c) =>
          c.id === trimmed ||
          c.name.toLowerCase() === trimmed.toLowerCase() ||
          (c.aliases ?? []).some((a) => a.toLowerCase() === trimmed.toLowerCase()),
      ) ?? null
    );
  };

  const flags: Flag[] = [];

  for (const sec of parsed) {
    const cards = sec.section.sceneCards ?? [];
    for (const sc of sec.scenes) {
      const card = cards.find((c) => {
        if (!c.pov) return false;
        const at = typeof c.at === 'number' ? c.at : 0;
        return (at >= sc.s && at <= sc.e) || (sc.index === 0 && at < sc.s);
      });
      if (!card?.pov) continue;

      const povChar = resolvePovChar(card.pov);
      if (!povChar) continue;

      const sceneSents = sec.sentences.filter((st) => st.sceneIndex === sc.index);
      for (const sent of sceneSents) {
        if (sent.containerKind === 'verse') continue;
        const narr = sec.narration.slice(sent.s, sent.e);
        if (!narr.trim()) continue;
        if (EXTERNAL_HEDGING_RE.test(narr)) continue;

        const mentions = findCharacterMentions(narr, matchEntries);
        for (const m of mentions) {
          if (m.entry.id === povChar.id) continue;
          const after = narr.slice(m.e);
          const before = narr.slice(0, m.s);
          if (/^['’]s\b/.test(after)) continue;
          if (/\b(?:that|of|about|for|to|with|from|if)\s+$/i.test(before)) continue;

          const verbMatch = POV_INTERNAL_RE.exec(after);
          if (!verbMatch) continue;

          const otherChar = characters.find((c) => c.id === m.entry.id)!;
          flags.push({
            id: `pov_${otherChar.id}_${sec.section.id}_${sent.s}`,
            kind: 'pov',
            key: `${povChar.id}:${otherChar.id}:${verbMatch[0].trim().toLowerCase()}`,
            sec: sec.section.id,
            secTitle: sec.section.title,
            s: sent.s,
            e: sent.e,
            quote: sent.raw,
            title: `${otherChar.name}'s inner state appears in ${povChar.name}'s scene`,
            detail: `You marked this scene as ${povChar.name}'s point of view, yet ${otherChar.name} "${verbMatch[0].trim()}" here. Is that meant?`,
            basis: {
              rule: 'pov/1',
              covenant: [makeCovenantRef(povChar), makeCovenantRef(otherChar)],
            },
            confidence: 'needs-author-check',
          });
          break;
        }
      }
    }
  }

  return flags;
}

/**
 * Visible five-sense cue lists for Phase 3.4 (strictly Counts-only; never raises a fault).
 */
export const SENSE_WORD_LISTS: Record<'sight' | 'sound' | 'smell' | 'taste' | 'touch', readonly string[]> = {
  sight: [
    'glinted', 'glowed', 'shimmered', 'shadow', 'shadows', 'crimson', 'scarlet', 'pale', 'dim',
    'bright', 'gleamed', 'flickered', 'silhouette', 'amber', 'silver', 'gilded', 'fog', 'mist',
    'lantern', 'sunlight', 'moonlight', 'stared', 'glanced', 'color', 'colour',
  ],
  sound: [
    'creaked', 'hummed', 'whispered', 'echoed', 'rattled', 'clattered', 'chimed', 'tolled',
    'murmured', 'hissed', 'crackle', 'crackled', 'thunder', 'footsteps', 'splash', 'splashed',
    'ringing', 'silence', 'silent', 'roared', 'whistled', 'tapped', 'groaned', 'barked',
  ],
  smell: [
    'scent', 'smelled', 'smelt', 'odour', 'odor', 'aroma', 'fragrance', 'stench', 'reek', 'reeked',
    'brine', 'smoke', 'smoky', 'musty', 'damp', 'pine', 'cedar', 'coffee', 'tar', 'sulfur',
    'sulphur', 'perfume', 'incense', 'acrid', 'whiff',
  ],
  taste: [
    'tasted', 'bitter', 'sweet', 'salty', 'sour', 'metallic', 'coppery', 'tang', 'tangy',
    'savory', 'savoury', 'ash', 'briny', 'honey', 'vinegar', 'pepper', 'acidic', 'tongue',
    'palate', 'sip', 'sipped', 'swallowed',
  ],
  touch: [
    'rough', 'smooth', 'cold', 'warm', 'chill', 'chilled', 'damp', 'wet', 'gritty', 'coarse',
    'silky', 'velvet', 'sharp', 'blunt', 'sting', 'stung', 'itch', 'ached', 'throbbing',
    'shivered', 'trembled', 'clammy', 'sticky', 'brittle', 'heavy', 'prickled',
  ],
};

const SENSE_SETS = {
  sight: new Set(SENSE_WORD_LISTS.sight),
  sound: new Set(SENSE_WORD_LISTS.sound),
  smell: new Set(SENSE_WORD_LISTS.smell),
  taste: new Set(SENSE_WORD_LISTS.taste),
  touch: new Set(SENSE_WORD_LISTS.touch),
};

/**
 * Phase 3.4 — Senses counts per scene (strictly Counts-only; NEVER raises a flag).
 */
export function computeSensesCounts(parsed: ParsedSection[]): SensesRow[] {
  const rows: SensesRow[] = [];

  for (const sec of parsed) {
    for (const sc of sec.scenes) {
      const tokens = tokenizeWords(sc.clean);
      let sight = 0;
      let sound = 0;
      let smell = 0;
      let taste = 0;
      let touch = 0;

      for (const tok of tokens) {
        if (SENSE_SETS.sight.has(tok.lower)) sight++;
        if (SENSE_SETS.sound.has(tok.lower)) sound++;
        if (SENSE_SETS.smell.has(tok.lower)) smell++;
        if (SENSE_SETS.taste.has(tok.lower)) taste++;
        if (SENSE_SETS.touch.has(tok.lower)) touch++;
      }

      const touchedSenses =
        (sight > 0 ? 1 : 0) +
        (sound > 0 ? 1 : 0) +
        (smell > 0 ? 1 : 0) +
        (taste > 0 ? 1 : 0) +
        (touch > 0 ? 1 : 0);

      rows.push({
        sec: sec.section.id,
        secTitle: sec.section.title,
        sceneNumber: sc.index + 1,
        sight,
        sound,
        smell,
        taste,
        touch,
        touchedSenses,
      });
    }
  }

  return rows;
}

/**
 * Phase 3.5 — Opt-in Setup and payoff pack (strictly writer-marked setups).
 * Checks whether a marked setup's cue words ever return after its planted anchor when no
 * resolvedAt anchor is set. Never guesses unmarked setups.
 */
export function checkSetups(
  parsed: ParsedSection[],
  setups: SetupMark[],
  settings?: BookEditorSettings,
): { flags: Flag[]; lost: LostAnchor[] } {
  if (!settings?.packs?.setups || !setups || setups.length === 0) {
    return { flags: [], lost: [] };
  }

  const flags: Flag[] = [];
  const lost: LostAnchor[] = [];

  for (const setup of setups) {
    const planted = resolveAnchor(setup.plantedAt, parsed);
    if (!planted) {
      lost.push({
        markKind: 'setup',
        markId: setup.id,
        label: setup.name,
        sec: setup.plantedAt.sec,
        quote: setup.plantedAt.quote,
      });
      continue;
    }

    if (setup.resolvedAt) {
      const resolved = resolveAnchor(setup.resolvedAt, parsed);
      if (!resolved) {
        lost.push({
          markKind: 'setup',
          markId: setup.id,
          label: `${setup.name} (payoff)`,
          sec: setup.resolvedAt.sec,
          quote: setup.resolvedAt.quote,
        });
      }
      // Writer explicitly marked the payoff anchor -> resolved
      continue;
    }

    const words = (setup.words ?? []).map((w) => w.trim()).filter(Boolean);
    if (words.length === 0) continue;
    const wordRes = words.map(
      (w) => new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(w)}(?![\\p{L}\\p{N}_])`, 'iu'),
    );

    let returnedLater = false;
    for (const sec of parsed) {
      for (const sent of sec.sentences) {
        if (!isAfter(sec.index, sent.s, planted)) continue;
        if (wordRes.some((r) => r.test(sent.clean))) {
          returnedLater = true;
          break;
        }
      }
      if (returnedLater) break;
    }

    if (!returnedLater) {
      const plantedSec = parsed[planted.secIndex];
      const plantedSent =
        plantedSec?.sentences.find((st) => planted.at >= st.s && planted.at <= st.e) ??
        plantedSec?.sentences[0];
      flags.push({
        id: `setup_${setup.id}_${plantedSec.section.id}_${planted.at}`,
        kind: 'setup',
        key: setup.id,
        sec: plantedSec.section.id,
        secTitle: plantedSec.section.title,
        s: plantedSent ? plantedSent.s : planted.at,
        e: plantedSent ? plantedSent.e : planted.at,
        quote: plantedSent ? plantedSent.raw : setup.plantedAt.quote ?? setup.name,
        title: `Setup "${setup.name}" does not return later`,
        detail: `You marked "${setup.name}" in ${plantedSec.section.title}, and none of its cue words appear again later in the book. Is the payoff still to come?`,
        basis: { rule: 'setup/1' },
        confidence: 'rule-match',
      });
    }
  }

  return { flags, lost };
}

/**
 * Visible default list for the opt-in Sensitivity Terms pack (strictly OFF by default).
 * Writers may inspect, disable, or extend this list in BookEditorSettings.customSensitivityTerms.
 */
export const DEFAULT_SENSITIVITY_TERMS: readonly string[] = [
  'gypped',
  'welched',
  'lame-brained',
  'crazy-eyed',
  'exotic beauty',
  'oriental',
] as const;

/**
 * Phase 3.6 — Opt-in Sensitivity Terms pack (OFF by default, neutral second-look question only).
 */
export function checkSensitivityTerms(
  parsed: ParsedSection[],
  settings?: BookEditorSettings,
): Flag[] {
  if (!settings?.packs?.sensitivity) return [];

  const terms = Array.from(
    new Set(
      [...DEFAULT_SENSITIVITY_TERMS, ...(settings.customSensitivityTerms ?? [])]
        .map((t) => t.trim())
        .filter(Boolean),
    ),
  );
  if (terms.length === 0) return [];

  const compiled = terms.map((term) => ({
    term,
    re: new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRegExp(term)}(?![\\p{L}\\p{N}_])`, 'iu'),
  }));

  const flags: Flag[] = [];
  for (const sec of parsed) {
    for (const sent of sec.sentences) {
      if (sent.containerKind === 'verse') continue;
      for (const item of compiled) {
        if (!item.re.test(sent.clean)) continue;
        flags.push({
          id: `sensitivity_${item.term.replace(/\s+/g, '_')}_${sec.section.id}_${sent.s}`,
          kind: 'sensitivity',
          key: item.term.toLowerCase(),
          sec: sec.section.id,
          secTitle: sec.section.title,
          s: sent.s,
          e: sent.e,
          quote: sent.raw,
          title: `Second look: "${item.term}"`,
          detail: `"${item.term}" is on your opt-in sensitivity term list. Worth a second look in context?`,
          basis: { rule: 'sensitivity/1' },
          confidence: 'needs-author-check',
        });
      }
    }
  }

  return flags;
}
