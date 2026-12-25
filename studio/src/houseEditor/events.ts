/* Part 2.2 — Event, passage, speaker, and filter-verdict types for the reading engine, plus the single SceneReader
   interface that a trained model (Part 3) or a test fake sits behind, and per-check switches (all off by default). */

/** Bumped whenever the cached SceneReading shape changes; folded into every scene fingerprint. */
export const EVENT_FORMAT_VERSION = 1;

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

/** A mention inside a scene (character offsets relative to the scene). `person` is a Covenant id, or null when unclear. */
export type Mention = { text: string; s: number; e: number; person: string | null };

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

export type PassageKind = 'dialogue' | 'action' | 'thought' | 'backstory' | 'summary' | 'description' | 'other';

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
  /** Model's own cut line for this check (defaults to 0.5 when omitted). */
  cutLine?: number;
};

export type SceneReading = {
  events: SceneEvent[];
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

export type SceneReadInput = {
  /** The scene's raw text; every offset returned in SceneReading is relative to this string. */
  text: string;
  secId: string;
  at: number;
  /** Only the Covenant characters whose name or alias appears in this scene. */
  people: { id: string; name: string; names: string[] }[];
  /** Filter sentences the Part 1 rule found in this scene (relative to scene start). */
  filterTargets: { s: number; e: number; verb: string }[];
};

/** The one interface a trained model (Part 3) or a test fake implements. */
export type SceneReader = {
  /** Model revision identifier, folded into every scene fingerprint with EVENT_FORMAT_VERSION. */
  revision: string;
  /** Per-check switches from the model's manifest; absent entries default to false. */
  checks?: Partial<CheckSwitches>;
  readScene: (input: SceneReadInput, signal?: AbortSignal) => Promise<SceneReading>;
};
