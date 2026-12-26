/* Part 2.2 — Event, passage, speaker, and filter-verdict types for the reading engine, plus the single SceneReader
   interface that a trained model (Part 3) or a test fake sits behind, per-check switches (all off by default),
   and runtime validation for model/cache payloads. */

/** Bumped whenever the cached SceneReading shape changes, or what a reading says of the same scene (4: a first name two
 *  characters share is nobody's); folded into every scene fingerprint. */
export const EVENT_FORMAT_VERSION = 4;

export type ModelSkill = 'change' | 'passage' | 'filter' | 'coref' | 'speaker';
export const KNOWN_MODEL_SKILLS: readonly ModelSkill[] = ['change', 'passage', 'filter', 'coref', 'speaker'];
/** Skills whose outputs the browser runner currently reads. `coref` and `speaker` (`link` output) stay off until implemented. */
export const RUNNER_SUPPORTED_SKILLS: readonly ModelSkill[] = ['change', 'passage', 'filter'];

/** Skill required by a model-backed check. */
export const CHECK_REQUIRED_SKILL: Readonly<Record<keyof CheckSwitches, ModelSkill>> = {
  object: 'change',
  injury: 'change',
  position: 'change',
  pacing: 'passage',
  opening: 'passage',
  filter: 'filter',
  secret: 'speaker',
  voice: 'speaker',
};

/** Thrown when the model or worker cannot start at all; the engine stops immediately instead of retrying every scene. */
export class ModelStartupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelStartupError';
  }
}

export type Change =
  | 'has'
  | 'puts down'
  | 'gives'
  | 'hurt'
  | 'healed'
  | 'sits'
  | 'stands'
  | 'lies down'
  | 'arrives'
  | 'leaves'
  | 'learns'
  | 'tells';

export const CHANGES: readonly Change[] = [
  'has',
  'puts down',
  'gives',
  'hurt',
  'healed',
  'sits',
  'stands',
  'lies down',
  'arrives',
  'leaves',
  'learns',
  'tells',
];

const CHANGE_SET = new Set<string>(CHANGES);
const WHEN_SET = new Set<string>(['now', 'earlier', 'only said']);

export type PassageKind = 'dialogue' | 'action' | 'thought' | 'backstory' | 'summary' | 'description' | 'other';
export const PASSAGE_KINDS: readonly PassageKind[] = [
  'dialogue',
  'action',
  'thought',
  'backstory',
  'summary',
  'description',
  'other',
];
const PASSAGE_KIND_SET = new Set<string>(PASSAGE_KINDS);
const VERDICT_SET = new Set<string>(['cut', 'keep', 'not one']);

/** A mention inside a scene (character offsets relative to the scene). `person` is a Covenant id, or null when unclear. */
export type Mention = { text: string; s: number; e: number; person: string | null };

/** Offsets-only form stored in IndexedDB (`beuk-house-editor`) so no prose copies are persisted on disk. */
export type StoredMention = { s: number; e: number; person: string | null };

export type SceneEvent = {
  /** The sentence span, relative to the scene. */
  s: number;
  e: number;
  change: Change;
  when: 'now' | 'earlier' | 'only said';
  who: Mention | null;
  what: Mention | null;
  to: Mention | null;
  /** The skill's confidence, 0 to 1. */
  p: number;
};

export type StoredSceneEvent = Omit<SceneEvent, 'who' | 'what' | 'to'> & {
  who: StoredMention | null;
  what: StoredMention | null;
  to: StoredMention | null;
};

export type Passage = {
  s: number;
  e: number;
  weather: boolean;
  p: number;
  kind: PassageKind;
};

export type SpeakerMention = { s: number; e: number; person: string | null; p: number };

/** Verdict from the filter skill on a filter sentence already found by the Part 1 rule. */
export type FilterVerdict = {
  /** Sentence span, relative to the scene. */
  s: number;
  e: number;
  verb: string;
  verdict: 'cut' | 'keep' | 'not one';
  p: number;
  /** Model's own cut line for this check (null means no confidence level was good enough -> never cut). */
  cutLine?: number | null;
};

export type SceneReading = {
  events: SceneEvent[];
  passages: Passage[];
  speakers: SpeakerMention[];
  filters?: FilterVerdict[];
};

export type StoredSceneReading = {
  events: StoredSceneEvent[];
  passages: Passage[];
  speakers: SpeakerMention[];
  filters?: FilterVerdict[];
};

export type CheckSwitches = {
  object: boolean;
  injury: boolean;
  position: boolean;
  secret: boolean;
  voice: boolean;
  pacing: boolean;
  opening: boolean;
  filter: boolean;
};

/** Every model-backed check starts off until explicitly turned on. With all off, the editor behaves exactly as Part 1. */
export const DEFAULT_CHECKS: Readonly<CheckSwitches> = Object.freeze({
  object: false,
  injury: false,
  position: false,
  secret: false,
  voice: false,
  pacing: false,
  opening: false,
  filter: false,
});

export function resolveChecks(...layers: (Partial<CheckSwitches> | undefined | null)[]): CheckSwitches {
  const out: CheckSwitches = { ...DEFAULT_CHECKS };
  for (const layer of layers) {
    if (!layer) continue;
    if (typeof layer.object === 'boolean') out.object = layer.object;
    if (typeof layer.injury === 'boolean') out.injury = layer.injury;
    if (typeof layer.position === 'boolean') out.position = layer.position;
    if (typeof layer.secret === 'boolean') out.secret = layer.secret;
    if (typeof layer.voice === 'boolean') out.voice = layer.voice;
    if (typeof layer.pacing === 'boolean') out.pacing = layer.pacing;
    if (typeof layer.opening === 'boolean') out.opening = layer.opening;
    if (typeof layer.filter === 'boolean') out.filter = layer.filter;
  }
  return out;
}

export function anyCheckOn(checks: CheckSwitches): boolean {
  return (
    checks.object ||
    checks.injury ||
    checks.position ||
    checks.secret ||
    checks.voice ||
    checks.pacing ||
    checks.opening ||
    checks.filter
  );
}

/** Disable any check whose required skill was not trained in `skills` or is not yet read by the browser runner
 *  (`coref`/`speaker` via `link` do not make `secret`/`voice` available yet). When `skills` is omitted (e.g. test fakes
 *  that supply readings directly), `checks` is returned unchanged. */
export function effectiveChecksForSkills(
  checks: CheckSwitches,
  skills?: readonly ModelSkill[],
): CheckSwitches {
  if (!skills) return { ...checks };
  const hasUsable = (s: ModelSkill) => skills.includes(s) && RUNNER_SUPPORTED_SKILLS.includes(s);
  return {
    object: checks.object && hasUsable('change'),
    injury: checks.injury && hasUsable('change'),
    position: checks.position && hasUsable('change'),
    pacing: checks.pacing && hasUsable('passage'),
    opening: checks.opening && hasUsable('passage'),
    filter: checks.filter && hasUsable('filter'),
    secret: checks.secret && hasUsable('speaker'),
    voice: checks.voice && hasUsable('speaker'),
  };
}

/** Determine the exact sorted list of model tasks required by `checks` (and available in `skills`, when provided).
 *  Folded into every scene's fingerprint so switching a check on later reads the scene again. */
export function tasksForChecks(
  checks: CheckSwitches,
  skills?: readonly ModelSkill[],
): ModelSkill[] {
  const eff = effectiveChecksForSkills(checks, skills);
  const hasUsable = (s: ModelSkill) => (!skills || (skills.includes(s) && RUNNER_SUPPORTED_SKILLS.includes(s)));
  const out = new Set<ModelSkill>();
  if (eff.object || eff.injury || eff.position) {
    if (hasUsable('change')) out.add('change');
    // Passage kind (backstory / summary) informs the ledger when trained alongside change
    if (skills ? hasUsable('passage') : false) out.add('passage');
  }
  if (eff.pacing || eff.opening) {
    if (hasUsable('passage')) out.add('passage');
  }
  if (eff.filter && hasUsable('filter')) out.add('filter');
  if ((eff.secret || eff.voice) && hasUsable('speaker')) out.add('speaker');
  return [...out].sort();
}

export type SceneReadInput = {
  /** The scene's raw text; every offset returned in SceneReading is relative to this string. */
  text: string;
  secId: string;
  at: number;
  /** Only the Covenant characters whose name or alias appears in this scene. `called`: the names in the scene that mean
   *  this one alone among the whole cast. */
  people: { id: string; name: string; names: string[]; called?: string[] }[];
  /** Filter sentences the Part 1 rule found in this scene (relative to scene start). */
  filterTargets: { s: number; e: number; verb: string }[];
  /** Exact tasks to run on this scene (trained AND needed by active checks). */
  tasks?: readonly ModelSkill[];
};

/** The one interface a trained model (Part 3) or a test fake implements. */
export type SceneReader = {
  /** Model revision identifier, folded into every scene fingerprint with EVENT_FORMAT_VERSION. */
  revision: string;
  /** Per-check switches from the model's manifest; absent entries default to false. */
  checks?: Partial<CheckSwitches>;
  /** Trained skills from the model's card; when present, untrained checks are treated as off. */
  skills?: readonly ModelSkill[];
  readScene: (input: SceneReadInput, signal?: AbortSignal) => Promise<SceneReading>;
};

/* ---- Runtime validation & offsets-only dehydration/hydration ---- */

const isRec = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isIntSpan = (s: unknown, e: unknown, maxLen?: number): boolean =>
  typeof s === 'number' &&
  typeof e === 'number' &&
  Number.isInteger(s) &&
  Number.isInteger(e) &&
  s >= 0 &&
  e >= s &&
  (maxLen === undefined || e <= maxLen);
const isProb = (p: unknown): p is number => typeof p === 'number' && Number.isFinite(p) && p >= 0 && p <= 1;
const isPersonRef = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v.length > 0);

function validateMention(v: unknown, sceneText: string | undefined, requireText: boolean): Mention | null | undefined {
  if (v === null) return null;
  if (!isRec(v)) return undefined;
  const maxLen = sceneText !== undefined ? sceneText.length : undefined;
  if (!isIntSpan(v.s, v.e, maxLen) || !isPersonRef(v.person)) return undefined;
  const s = v.s as number;
  const e = v.e as number;
  const person = v.person as string | null;
  if (requireText) {
    if (typeof v.text !== 'string') return undefined;
    return { text: v.text, s, e, person };
  }
  const text = sceneText !== undefined ? sceneText.slice(s, e) : typeof v.text === 'string' ? v.text : '';
  return { text, s, e, person };
}

/** Validate a SceneReading returned by a reader or loaded from cache.
 *  When `sceneText` is provided and `allowOffsetsOnly` is true, Mention `text` is hydrated from `sceneText.slice(s, e)`.
 *  Returns null if any field is missing, wrong type, unknown enum, or out-of-bounds. */
export function validateSceneReading(
  raw: unknown,
  sceneText?: string,
  allowOffsetsOnly = false,
): SceneReading | null {
  if (!isRec(raw)) return null;
  if (!Array.isArray(raw.events) || !Array.isArray(raw.passages) || !Array.isArray(raw.speakers)) return null;
  if (raw.filters !== undefined && !Array.isArray(raw.filters)) return null;
  const maxLen = sceneText !== undefined ? sceneText.length : undefined;

  const events: SceneEvent[] = [];
  for (const item of raw.events) {
    if (!isRec(item)) return null;
    if (!isIntSpan(item.s, item.e, maxLen)) return null;
    if (typeof item.change !== 'string' || !CHANGE_SET.has(item.change)) return null;
    if (typeof item.when !== 'string' || !WHEN_SET.has(item.when)) return null;
    if (!isProb(item.p)) return null;
    const who = validateMention(item.who, sceneText, !allowOffsetsOnly);
    const what = validateMention(item.what, sceneText, !allowOffsetsOnly);
    const to = validateMention(item.to, sceneText, !allowOffsetsOnly);
    if (who === undefined || what === undefined || to === undefined) return null;
    events.push({
      s: item.s as number,
      e: item.e as number,
      change: item.change as Change,
      when: item.when as SceneEvent['when'],
      who,
      what,
      to,
      p: item.p,
    });
  }

  const passages: Passage[] = [];
  for (const item of raw.passages) {
    if (!isRec(item)) return null;
    if (!isIntSpan(item.s, item.e, maxLen)) return null;
    if (typeof item.weather !== 'boolean' || !isProb(item.p)) return null;
    if (typeof item.kind !== 'string' || !PASSAGE_KIND_SET.has(item.kind)) return null;
    passages.push({
      s: item.s as number,
      e: item.e as number,
      weather: item.weather,
      p: item.p,
      kind: item.kind as PassageKind,
    });
  }

  const speakers: SpeakerMention[] = [];
  for (const item of raw.speakers) {
    if (!isRec(item)) return null;
    if (!isIntSpan(item.s, item.e, maxLen) || !isPersonRef(item.person) || !isProb(item.p)) return null;
    speakers.push({ s: item.s as number, e: item.e as number, person: item.person, p: item.p });
  }

  let filters: FilterVerdict[] | undefined;
  if (raw.filters !== undefined) {
    filters = [];
    for (const item of raw.filters) {
      if (!isRec(item)) return null;
      if (!isIntSpan(item.s, item.e, maxLen)) return null;
      if (typeof item.verb !== 'string') return null;
      if (typeof item.verdict !== 'string' || !VERDICT_SET.has(item.verdict)) return null;
      if (!isProb(item.p)) return null;
      if (item.cutLine !== undefined && item.cutLine !== null && !isProb(item.cutLine)) return null;
      filters.push({
        s: item.s as number,
        e: item.e as number,
        verb: item.verb,
        verdict: item.verdict as FilterVerdict['verdict'],
        p: item.p,
        ...(item.cutLine !== undefined ? { cutLine: item.cutLine as number | null } : {}),
      });
    }
  }

  return { events, passages, speakers, ...(filters ? { filters } : {}) };
}

/** Strip prose `Mention.text` before writing to IndexedDB so the cache stores offsets only. */
export function stripReadingText(reading: SceneReading): StoredSceneReading {
  const stripM = (m: Mention | null): StoredMention | null => (m ? { s: m.s, e: m.e, person: m.person } : null);
  return {
    events: reading.events.map((ev) => ({
      s: ev.s,
      e: ev.e,
      change: ev.change,
      when: ev.when,
      who: stripM(ev.who),
      what: stripM(ev.what),
      to: stripM(ev.to),
      p: ev.p,
    })),
    passages: reading.passages.map((p) => ({ s: p.s, e: p.e, weather: p.weather, p: p.p, kind: p.kind })),
    speakers: reading.speakers.map((s) => ({ s: s.s, e: s.e, person: s.person, p: s.p })),
    ...(reading.filters ? { filters: reading.filters.map((f) => ({ ...f })) } : {}),
  };
}
