/**
 * Data types, book storage adapters, Covenant fingerprinting, History restore carry-over,
 * and defensive device-local "in all my books" storage for the house editor.
 */

export type Kind =
  | 'leftover'
  | 'secret'
  | 'hardRule'
  | 'object'
  | 'injury'
  | 'gone'
  | 'position'
  | 'met'
  | 'clock'
  | 'travel'
  | 'age'
  | 'pov'
  | 'setup'
  | 'anachronism'
  | 'sensitivity'
  | 'doubled'
  | 'voice'
  | 'opening'
  | 'beat'
  | 'described'
  | 'opener'
  | 'repeat'
  | 'pacing'
  | 'filter';

export const ALWAYS_KINDS: ReadonlySet<Kind> = new Set<Kind>([
  'repeat',
  'opener',
  'filter',
  'beat',
]);

export type DismissReason = 'meant' | 'voice' | 'fixed';

export interface PlaceAnchor {
  sec: string;
  quote?: string;
  at?: number;
}

export interface BasisCovenantRef {
  id: string;
  name?: string;
  fingerprint: string;
}

export interface FlagBasis {
  rule: string; // e.g. 'voice/1', 'injury/1'
  covenant?: BasisCovenantRef[];
  modelRevision?: string;
}

export interface Dismissal {
  id: string;
  kind: Kind;
  key: string;
  sec?: string; // omitted => whole book
  quote?: string;
  /** Optional hash of the passage text at dismissal time; if the passage changes, re-scans re-check it. */
  passageHash?: string;
  reason?: DismissReason;
  basis?: FlagBasis;
  at?: string; // ISO date/timestamp
}

export interface AlwaysDismissal {
  id: string;
  kind: 'repeat' | 'opener' | 'filter' | 'beat';
  key: string;
  reason?: DismissReason;
  basis?: FlagBasis;
  at: string;
}

export interface SecretKnower {
  id: string;
  who: string; // Covenant character id (or empty if ad-hoc)
  name: string;
  learns: PlaceAnchor | null;
}

export interface SecretMark {
  id: string;
  name: string;
  words: string[];
  knowers: SecretKnower[];
}

export type InjuryPart =
  | 'hand'
  | 'wrist'
  | 'arm'
  | 'shoulder'
  | 'foot'
  | 'ankle'
  | 'leg'
  | 'knee';

export const INJURY_PARTS: readonly InjuryPart[] = [
  'hand',
  'wrist',
  'arm',
  'shoulder',
  'foot',
  'ankle',
  'leg',
  'knee',
] as const;

export interface InjuryMark {
  id: string;
  who: string; // Covenant id or empty
  name: string;
  part: InjuryPart;
  from: PlaceAnchor;
  until: PlaceAnchor | null; // null => never healed
}

export interface ObjectMark {
  id: string;
  name: string;
  words: string[];
  forbiddenWords?: string[];
  who: string; // Covenant id or empty
  whoName: string;
  from: PlaceAnchor;
  until: PlaceAnchor | null; // null => never returned
}

export interface GoneMark {
  id: string;
  who: string; // Covenant id or empty
  name: string;
  from: PlaceAnchor;
  until: PlaceAnchor | null; // null => never returns
}

export type ContractionPreference = 'always' | 'never' | 'either';

export interface VoiceNote {
  id: string;
  who: string; // Covenant id or empty
  name: string;
  contractions: ContractionPreference;
  neverSays: string[];
}

export interface HardRuleMark {
  id: string;
  label: string;
  terms: string[];
  note?: string;
}

export interface SetupMark {
  id: string;
  name: string;
  words: string[];
  plantedAt: PlaceAnchor;
  resolvedAt?: PlaceAnchor | null;
}

export interface AnachronismCustomEntry {
  term: string;
  firstAttestedYear: number;
  source?: string;
  note?: string;
}

export interface RulePackSwitches {
  anachronisms?: boolean;
  pov?: boolean;
  setups?: boolean;
  sensitivity?: boolean;
}

export interface BookEditorSettings {
  eraYear?: number | null;
  region?: string;
  povMode?: 'first' | 'third-limited' | 'third-omniscient' | 'multiple';
  tense?: 'past' | 'present';
  packs?: RulePackSwitches;
  customAnachronisms?: AnachronismCustomEntry[];
  customSensitivityTerms?: string[];
  /** Phase 5: strictly opt-in, off by default, counts/shares only (never a 1-10 score). */
  experimentalMetrics?: boolean;
}

export interface MetaHouseEditor {
  dismissed: Dismissal[];
  secrets: SecretMark[];
  injuries?: InjuryMark[];
  objects?: ObjectMark[];
  gone?: GoneMark[];
  voiceNotes?: VoiceNote[];
  hardRules?: HardRuleMark[];
  setups?: SetupMark[];
  settings?: BookEditorSettings;
}

export interface SceneCardInput {
  at?: number;
  title?: string;
  tags?: string[];
  /** Optional writer-marked POV Covenant character id or name for this scene (Phase 3 POV pack). */
  pov?: string;
}

export interface SectionInput {
  id: string;
  title: string;
  content: string;
  type?: string; // 'chapter' | 'prologue' | 'epilogue' | 'poem' | 'frontmatter' | 'backmatter' | etc.
  sceneCards?: SceneCardInput[];
}

export interface CovenantCharacter {
  id: string;
  name: string;
  aliases?: string[];
  description?: string;
  notes?: string;
  kind?: string;
}

export interface ReadInput {
  lang?: string;
  sections: SectionInput[];
  characters: CovenantCharacter[];
  meta?: MetaHouseEditor;
}

export interface FlagPassageRef {
  sec: string;
  secTitle: string;
  s: number;
  e: number;
  quote: string;
}

export interface Flag {
  id: string;
  kind: Kind;
  key: string;
  sec: string;
  secTitle: string;
  s: number;
  e: number;
  quote: string;
  title: string;
  detail: string;
  basis: FlagBasis;
  /** Optional second disagreeing passage (Phase 2 exit test: show both passages with a jump button each). */
  secondPassage?: FlagPassageRef;
  /** Internal confidence tag — never shown to the writer as a verdict. */
  confidence?: 'rule-match' | 'needs-author-check';
  /** True when both a rule and a trained skill agree on this flag (Part 2 ranking). */
  secondOpinion?: boolean;
  /** Optional metadata used by Suggest-mode cut or UI formatting. */
  meta?: Record<string, string | number | boolean>;
}

export interface FilterCountRow {
  word: string;
  count: number;
}

export interface VoiceProfileRow {
  who: string;
  name: string;
  contracted: number;
  expanded: number;
  chances: number;
  habit: 'always' | 'never' | 'mixed';
  note?: ContractionPreference;
  /** Part 1 counts: attributed speech passages, average words per sentence, and shortened share (0..1). */
  passages?: number;
  avgSentenceWords?: number;
  shortenedShare?: number;
}

export interface LostAnchor {
  markKind: 'secret' | 'injury' | 'object' | 'gone' | 'setup';
  markId: string;
  label: string;
  sec: string;
  quote?: string;
}

export interface PacingRow {
  sec: string;
  secTitle: string;
  sceneNumber: number;
  at: number;
  words: number;
  dialogueWords: number;
  dialogueShare: number; // 0..1
  tags: string[];
  sentenceCount?: number;
  avgSentenceWords?: number;
  minSentenceWords?: number;
  maxSentenceWords?: number;
  sentenceLengthStdDev?: number;
  /** True when scene runs > 4,500 words without a scene break (count only, never a verdict). */
  isLongRun?: boolean;
}

export interface SensesRow {
  sec: string;
  secTitle: string;
  sceneNumber: number;
  sight: number;
  sound: number;
  smell: number;
  taste: number;
  touch: number;
  touchedSenses: number;
}

export interface PresenceRow {
  who: string;
  name: string;
  bySection: Record<string, number>;
  total: number;
}

export interface RunProvenance {
  engineVersion: string;
  rulesetHash: string;
  manuscriptHash: string;
  timestamp: string;
  language: string;
  activePacks: string[];
}

export interface ExperimentalMetricItem {
  id: string;
  name: string;
  characterId?: string;
  characterName?: string;
  plainDefinition: string;
  formula: string;
  sampleSize: number;
  value: number;
  unit: 'share' | 'words' | 'ratio' | 'count';
  passages: FlagPassageRef[];
}

export interface ExperimentalMetricsReport {
  experimental: true;
  label: string;
  note: string;
  items: ExperimentalMetricItem[];
}

export interface ReadOutput {
  flags: Flag[];
  filters: FilterCountRow[];
  voices: VoiceProfileRow[];
  lost: LostAnchor[];
  pacing: PacingRow[];
  presence: PresenceRow[];
  senses?: SensesRow[];
  provenance?: RunProvenance;
  experimentalMetrics?: ExperimentalMetricsReport;
}

export interface StudioStateLike {
  book?: {
    id?: string;
    meta?: {
      language?: string;
      lang?: string;
      houseEditor?: MetaHouseEditor;
    };
    sections?: SectionInput[];
  };
  sections?: SectionInput[];
  language?: string;
  meta?: {
    language?: string;
    lang?: string;
    houseEditor?: MetaHouseEditor;
  };
  bible?: {
    characters?: CovenantCharacter[];
    entries?: Array<{
      id: string;
      kind?: string;
      type?: string;
      name?: string;
      title?: string;
      aliases?: string[];
      description?: string;
      notes?: string;
    }>;
  };
}

export const ALWAYS_STORAGE_KEY = 'beuk.houseEditor.always.v1';

/**
 * Deterministic short 8-hex FNV-1a fingerprint for audit trails (basis.covenant).
 */
export function covenantFingerprint(entry: CovenantCharacter): string {
  const payload = JSON.stringify({
    id: entry.id,
    name: entry.name,
    aliases: entry.aliases ?? [],
    description: entry.description ?? '',
    notes: entry.notes ?? '',
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < payload.length; i++) {
    h ^= payload.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function makeCovenantRef(entry: CovenantCharacter): BasisCovenantRef {
  return {
    id: entry.id,
    name: entry.name,
    fingerprint: covenantFingerprint(entry),
  };
}

/**
 * Extracts Covenant characters from Beuk's `state.bible`.
 */
export function extractCharacters(state: StudioStateLike): CovenantCharacter[] {
  if (!state.bible) return [];
  if (Array.isArray(state.bible.characters) && state.bible.characters.length > 0) {
    return state.bible.characters.filter((c) => Boolean(c && c.name && c.name.trim()));
  }
  if (Array.isArray(state.bible.entries)) {
    return state.bible.entries
      .filter((e) => {
        const k = (e.kind ?? e.type ?? 'character').toLowerCase();
        return k === 'character' || k === 'person' || k === 'cast';
      })
      .map((e) => ({
        id: e.id,
        name: (e.name ?? e.title ?? '').trim(),
        aliases: e.aliases,
        description: e.description,
        notes: e.notes,
        kind: e.kind ?? e.type,
      }))
      .filter((c) => Boolean(c.name));
  }
  return [];
}

/**
 * Builds the pure rules input from Studio state.
 */
export function bookFor(state: StudioStateLike): ReadInput {
  const sections = state.book?.sections ?? state.sections ?? [];
  const metaObj = state.book?.meta ?? state.meta;
  const lang = metaObj?.language ?? metaObj?.lang ?? state.language ?? 'en';
  const characters = extractCharacters(state);
  const houseEditor = metaObj?.houseEditor;
  return {
    lang,
    sections,
    characters,
    meta: houseEditor,
  };
}

/**
 * Normalizes `meta.houseEditor` before saving:
 * omits new optional arrays when empty so existing books round-trip unchanged.
 */
export function normalizeHouseEditor(raw?: MetaHouseEditor): MetaHouseEditor | undefined {
  if (!raw) return undefined;
  const out: MetaHouseEditor = {
    dismissed: Array.isArray(raw.dismissed) ? raw.dismissed : [],
    secrets: Array.isArray(raw.secrets) ? raw.secrets : [],
  };
  if (raw.injuries && raw.injuries.length > 0) out.injuries = raw.injuries;
  if (raw.objects && raw.objects.length > 0) out.objects = raw.objects;
  if (raw.gone && raw.gone.length > 0) out.gone = raw.gone;
  if (raw.voiceNotes && raw.voiceNotes.length > 0) out.voiceNotes = raw.voiceNotes;
  if (raw.hardRules && raw.hardRules.length > 0) out.hardRules = raw.hardRules;
  if (raw.setups && raw.setups.length > 0) out.setups = raw.setups;
  if (raw.settings && Object.keys(raw.settings).length > 0) out.settings = raw.settings;

  if (
    out.dismissed.length === 0 &&
    out.secrets.length === 0 &&
    !out.injuries &&
    !out.objects &&
    !out.gone &&
    !out.voiceNotes &&
    !out.hardRules &&
    !out.setups &&
    !out.settings
  ) {
    return undefined;
  }
  return out;
}

/**
 * Used by History restore (`restoreDoc`): keeps today's dismissals, secrets, injuries,
 * objects, gone marks, and voice notes when restoring an earlier chapter snapshot.
 */
export function carryHouseEditorOnRestore<T extends { meta?: { houseEditor?: MetaHouseEditor } }>(
  restored: T,
  current: T,
): T {
  const currentMeta = current?.meta?.houseEditor;
  if (!currentMeta) return restored;
  const normalized = normalizeHouseEditor(currentMeta);
  if (!normalized) return restored;
  return {
    ...restored,
    meta: {
      ...(restored.meta ?? {}),
      houseEditor: normalized,
    },
  };
}

/**
 * Part 1.2: Returns true when the writer has dismissed 3 or more separate passages
 * with the same kind and key, and none of those dismissals carries reason 'fixed'.
 * Used only to offer "Never in this book" first — never to silence automatically.
 */
export function shouldOfferNeverFirst(
  dismissed: Dismissal[],
  kind: Kind,
  key: string,
): boolean {
  const matching = dismissed.filter(
    (d) => d.kind === kind && d.key === key && Boolean(d.sec),
  );
  if (matching.length < 3) return false;
  if (matching.some((d) => d.reason === 'fixed')) return false;

  const distinctPassages = new Set<string>();
  for (const d of matching) {
    distinctPassages.add(`${d.sec}::${(d.quote ?? d.id).trim().toLowerCase()}`);
  }
  return distinctPassages.size >= 3;
}

export function isDismissed(
  flag: Flag,
  dismissed: Dismissal[],
  alwaysDismissed: AlwaysDismissal[] = [],
  hashFn?: (text: string) => string,
): boolean {
  if (ALWAYS_KINDS.has(flag.kind)) {
    if (alwaysDismissed.some((a) => a.kind === flag.kind && a.key === flag.key)) {
      return true;
    }
  }
  for (const d of dismissed) {
    if (d.kind !== flag.kind || d.key !== flag.key) continue;
    if (!d.sec) return true; // whole-book dismissal
    if (d.sec === flag.sec) {
      if (d.passageHash && hashFn) {
        if (hashFn(flag.quote.trim()) === d.passageHash) return true;
        continue;
      }
      if (!d.quote) return true;
      if (d.quote.trim() === flag.quote.trim()) return true;
    }
  }
  return false;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    // Restricted storage environment
  }
  return null;
}

/**
 * Reads device-local "in all my books" dismissals defensively.
 * Never throws on missing storage, corrupt JSON, or unknown kinds.
 */
export function readAlwaysDismissed(storage?: StorageLike | null): AlwaysDismissal[] {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return [];
  try {
    const raw = target.getItem(ALWAYS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: AlwaysDismissal[] = [];
    for (const item of parsed) {
      if (
        item &&
        typeof item === 'object' &&
        typeof item.id === 'string' &&
        typeof item.key === 'string' &&
        typeof item.kind === 'string' &&
        ALWAYS_KINDS.has(item.kind as Kind)
      ) {
        valid.push({
          id: item.id,
          kind: item.kind as AlwaysDismissal['kind'],
          key: item.key,
          reason:
            item.reason === 'meant' || item.reason === 'voice' || item.reason === 'fixed'
              ? item.reason
              : undefined,
          basis: item.basis && typeof item.basis.rule === 'string' ? item.basis : undefined,
          at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
        });
      }
    }
    return valid;
  } catch {
    return [];
  }
}

export function writeAlwaysDismissed(
  items: AlwaysDismissal[],
  storage?: StorageLike | null,
): boolean {
  const target = storage === undefined ? getDefaultStorage() : storage;
  if (!target) return false;
  try {
    const clean = items.filter((item) => ALWAYS_KINDS.has(item.kind));
    target.setItem(ALWAYS_STORAGE_KEY, JSON.stringify(clean));
    return true;
  } catch {
    return false;
  }
}

export function addAlwaysDismissed(
  entry: Omit<AlwaysDismissal, 'id' | 'at'> & { id?: string; at?: string },
  storage?: StorageLike | null,
): AlwaysDismissal[] {
  if (!ALWAYS_KINDS.has(entry.kind)) return readAlwaysDismissed(storage);
  const existing = readAlwaysDismissed(storage);
  const dup = existing.find((a) => a.kind === entry.kind && a.key === entry.key);
  if (dup) {
    if (entry.reason && dup.reason !== entry.reason) {
      dup.reason = entry.reason;
      writeAlwaysDismissed(existing, storage);
    }
    return existing;
  }
  const next: AlwaysDismissal[] = [
    ...existing,
    {
      id: entry.id ?? `always_${entry.kind}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      kind: entry.kind,
      key: entry.key,
      reason: entry.reason,
      basis: entry.basis,
      at: entry.at ?? new Date().toISOString(),
    },
  ];
  writeAlwaysDismissed(next, storage);
  return next;
}

export function removeAlwaysDismissed(
  id: string,
  storage?: StorageLike | null,
): AlwaysDismissal[] {
  const existing = readAlwaysDismissed(storage);
  const next = existing.filter((a) => a.id !== id);
  writeAlwaysDismissed(next, storage);
  return next;
}
