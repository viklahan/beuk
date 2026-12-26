import {
  CHANGES,
  KNOWN_MODEL_SKILLS,
  PASSAGE_KINDS,
  type Change,
  type ModelSkill,
  type PassageKind,
} from '../events';

/* Part 3.1 — Model card parsing & strict validation.
   Reads the exact field names emitted by the training pipeline (`max_tokens`, `cut_line`, `skills`, `labels`,
   `rehearsal`, `credit`).
   - Refuses rehearsal models (`rehearsal === true`).
   - Refuses missing, unknown, or duplicate labels and unknown skills.
   - Refuses missing or impossible `max_tokens` or `cut_line` instead of silently substituting defaults.
   - `cut_line: null` is valid and means no confidence threshold was good enough (the filter skill must never cut). */

export type WeatherLabel = 'no' | 'yes';
export type VerdictLabel = 'cut' | 'keep' | 'not one';
export type WhenLabel = 'now' | 'earlier' | 'only said';

export const KNOWN_WEATHER: readonly WeatherLabel[] = ['no', 'yes'];
export const KNOWN_VERDICTS: readonly VerdictLabel[] = ['cut', 'keep', 'not one'];
export const KNOWN_WHEN: readonly WhenLabel[] = ['now', 'earlier', 'only said'];

export type ModelCardLabels = {
  change: Change[];
  kind: PassageKind[];
  weather: WeatherLabel[];
  verdict: VerdictLabel[];
  when: WhenLabel[];
};

export type ModelCard = {
  skills: ModelSkill[];
  labels: ModelCardLabels;
  maxTokens: number;
  /** `null` means no confidence level met the precision bar -> filter skill must never answer "cut". */
  cutLine: number | null;
  changeThreshold: number;
  credit: string;
  license: string;
  rehearsal: false;
};

export class ModelValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ModelValidationError';
  }
}

function validateLabelList<T extends string>(head: string, raw: unknown, known: readonly T[]): T[] {
  if (!Array.isArray(raw)) {
    throw new ModelValidationError(`Model card missing label list for "${head}".`);
  }
  if (raw.length !== known.length) {
    throw new ModelValidationError(`Model card "${head}" has ${raw.length} labels; expected ${known.length}.`);
  }
  const knownSet = new Set<string>(known);
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !knownSet.has(item)) {
      throw new ModelValidationError(`Model card "${head}" contains unknown label: ${String(item)}.`);
    }
    if (seen.has(item)) {
      throw new ModelValidationError(`Model card "${head}" contains duplicate label: ${item}.`);
    }
    seen.add(item);
    out.push(item as T);
  }
  return out;
}

function validateSkills(raw: unknown): ModelSkill[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new ModelValidationError('Model card missing non-empty "skills" list.');
  }
  const knownSet = new Set<string>(KNOWN_MODEL_SKILLS);
  const seen = new Set<string>();
  const out: ModelSkill[] = [];
  for (const item of raw) {
    if (typeof item !== 'string' || !knownSet.has(item)) {
      throw new ModelValidationError(`Model card contains unknown skill: ${String(item)}.`);
    }
    if (seen.has(item)) {
      throw new ModelValidationError(`Model card contains duplicate skill: ${item}.`);
    }
    seen.add(item);
    out.push(item as ModelSkill);
  }
  return out;
}

/** Validate and parse a model card JSON object. Refuses rehearsal models, unknown labels/skills,
 *  and missing or impossible `max_tokens` / `cut_line`. */
export function parseModelCard(raw: unknown): ModelCard {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ModelValidationError('Model card must be a JSON object.');
  }
  const rec = raw as Record<string, unknown>;
  if (rec.rehearsal === true) {
    throw new ModelValidationError('Refused rehearsal model ("rehearsal": true).');
  }

  const skills = validateSkills(rec.skills);

  const labelsRaw = rec.labels;
  if (!labelsRaw || typeof labelsRaw !== 'object' || Array.isArray(labelsRaw)) {
    throw new ModelValidationError('Model card missing "labels" object.');
  }
  const lr = labelsRaw as Record<string, unknown>;
  const labels: ModelCardLabels = {
    change: validateLabelList('change', lr.change, CHANGES),
    kind: validateLabelList('kind', lr.kind, PASSAGE_KINDS),
    weather: validateLabelList('weather', lr.weather, KNOWN_WEATHER),
    verdict: validateLabelList('verdict', lr.verdict, KNOWN_VERDICTS),
    when: validateLabelList('when', lr.when, KNOWN_WHEN),
  };

  if (!('max_tokens' in rec)) {
    throw new ModelValidationError('Model card missing required "max_tokens".');
  }
  const maxTokens = rec.max_tokens;
  if (typeof maxTokens !== 'number' || !Number.isInteger(maxTokens) || maxTokens < 8 || maxTokens > 512) {
    throw new ModelValidationError(`Model card has impossible "max_tokens": ${String(maxTokens)}.`);
  }

  if (!('cut_line' in rec)) {
    throw new ModelValidationError('Model card missing required "cut_line".');
  }
  const rawCut = rec.cut_line;
  let cutLine: number | null;
  if (rawCut === null) {
    cutLine = null;
  } else if (typeof rawCut === 'number' && Number.isFinite(rawCut) && rawCut >= 0 && rawCut <= 1) {
    cutLine = rawCut;
  } else {
    throw new ModelValidationError(`Model card has impossible "cut_line": ${String(rawCut)}.`);
  }

  return {
    skills,
    labels,
    maxTokens,
    cutLine,
    changeThreshold: 0.5,
    credit: typeof rec.credit === 'string' ? rec.credit : '',
    license: typeof rec.license === 'string' ? rec.license : 'Apache-2.0',
    rehearsal: false,
  };
}
