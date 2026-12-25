import { CHANGES, PASSAGE_KINDS, type Change, type PassageKind } from '../events';

/* Part 3.1 — Model card parsing & strict label validation.
   Reads the label order from the model's card JSON (never hardcodes index positions) and refuses any model
   marked as a rehearsal or carrying unknown, missing, or duplicate labels. */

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
  labels: ModelCardLabels;
  maxTokens: number;
  filterCutLine: number;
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

/** Validate and parse a model card JSON object. Refuses rehearsal models and any unknown or missing label. */
export function parseModelCard(raw: unknown): ModelCard {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ModelValidationError('Model card must be a JSON object.');
  }
  const rec = raw as Record<string, unknown>;
  if (rec.rehearsal === true) {
    throw new ModelValidationError('Refused rehearsal model ("rehearsal": true).');
  }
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

  const maxTokens =
    typeof rec.maxTokens === 'number' && Number.isInteger(rec.maxTokens) && rec.maxTokens > 0 && rec.maxTokens <= 512
      ? rec.maxTokens
      : 512;

  const rawCut =
    typeof rec.filterCutLine === 'number'
      ? rec.filterCutLine
      : typeof rec.cutLine === 'number'
        ? rec.cutLine
        : typeof (rec.thresholds as Record<string, unknown> | undefined)?.filter === 'number'
          ? ((rec.thresholds as Record<string, unknown>).filter as number)
          : 0.5;
  const filterCutLine = Number.isFinite(rawCut) && rawCut >= 0 && rawCut <= 1 ? rawCut : 0.5;

  const rawChange =
    typeof rec.changeThreshold === 'number'
      ? rec.changeThreshold
      : typeof (rec.thresholds as Record<string, unknown> | undefined)?.change === 'number'
        ? ((rec.thresholds as Record<string, unknown>).change as number)
        : 0.5;
  const changeThreshold = Number.isFinite(rawChange) && rawChange >= 0 && rawChange <= 1 ? rawChange : 0.5;

  return {
    labels,
    maxTokens,
    filterCutLine,
    changeThreshold,
    credit: typeof rec.credit === 'string' ? rec.credit : '',
    license: typeof rec.license === 'string' ? rec.license : 'Apache-2.0',
    rehearsal: false,
  };
}
