/**
 * Part 3.1 & 3.3: Model manifest schema, card validation, rehearsal rejection,
 * and strict label-order verification.
 */

import { ALL_CHECKS_OFF, type Change, type CheckSwitches, type PassageKind } from '../engine.ts';

export type ModelFileRole = 'model' | 'card' | 'tokenizer' | 'tokenizerConfig' | 'asset';

export interface ManifestFileEntry {
  path: string;
  role: ModelFileRole;
  size: number;
  sha256: string;
}

export interface HouseEditorModelManifest {
  revision: string;
  licence: string;
  credit: string;
  basePath: string;
  cacheKey: string;
  sourceUrl?: string;
  files: ManifestFileEntry[];
  checks: CheckSwitches;
}

export interface ModelCard {
  made: string;
  rehearsal: boolean;
  base: string;
  skills: string[];
  labels: {
    change: string[];
    when: string[];
    kind: string[];
    weather: string[];
    verdict: string[];
    parts: string[];
  };
  outputs: string[];
  max_tokens: number;
  cut_line: number | null;
  sheet_sha256?: string;
  seed?: number;
  credit: string;
}

export const KNOWN_CHANGES: ReadonlySet<Change> = new Set<Change>([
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
]);

export const KNOWN_WHENS: ReadonlySet<string> = new Set(['now', 'earlier', 'only said']);

export const KNOWN_KINDS: ReadonlySet<PassageKind> = new Set<PassageKind>([
  'dialogue',
  'action',
  'thought',
  'backstory',
  'summary',
  'description',
  'other',
]);

export const KNOWN_WEATHER: ReadonlySet<string> = new Set(['no', 'yes']);
export const KNOWN_VERDICTS: ReadonlySet<string> = new Set(['cut', 'keep', 'not one']);
export const KNOWN_PARTS: ReadonlySet<string> = new Set(['who', 'what', 'to']);
export const KNOWN_OUTPUTS: ReadonlySet<string> = new Set([
  'change',
  'kind',
  'weather',
  'verdict',
  'when',
  'spans',
  'link',
]);

export const EMPTY_MANIFEST: HouseEditorModelManifest = {
  revision: '',
  licence: '',
  credit: '',
  basePath: '/studio/house-editor-model',
  cacheKey: 'beuk-house-editor-model',
  files: [],
  checks: { ...ALL_CHECKS_OFF },
};

/**
 * Returns true only when the manifest names a real revision and lists files.
 * An empty manifest means no download button, no worker, and no mention of a model anywhere.
 */
export function isManifestActive(manifest?: HouseEditorModelManifest | null): boolean {
  if (!manifest) return false;
  if (!manifest.revision || !manifest.revision.trim()) return false;
  if (!Array.isArray(manifest.files) || manifest.files.length === 0) return false;
  return true;
}

export function totalManifestBytes(manifest: HouseEditorModelManifest): number {
  return manifest.files.reduce((sum, f) => sum + (Number.isFinite(f.size) ? f.size : 0), 0);
}

export function formatBytesMb(bytes: number): string {
  if (bytes <= 0) return '0 MB';
  const mb = bytes / 1_000_000;
  return mb >= 10 ? `${Math.round(mb)} MB` : `${mb.toFixed(1)} MB`;
}

export function resolveManifestChecks(manifest?: HouseEditorModelManifest | null): CheckSwitches {
  if (!isManifestActive(manifest)) return { ...ALL_CHECKS_OFF };
  return {
    ...ALL_CHECKS_OFF,
    ...(manifest?.checks ?? {}),
  };
}

/**
 * Validates the kit's model card JSON:
 *  - Refuses any rehearsal model (`rehearsal: true`).
 *  - Refuses any model whose label names or output names are not known to this studio.
 */
export function validateModelCard(raw: unknown): { ok: true; card: ModelCard } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Model card is missing or invalid JSON.' };
  }
  const c = raw as Partial<ModelCard>;
  if (c.rehearsal === true) {
    return { ok: false, error: 'Refused rehearsal model: rehearsal weights must never run in the studio.' };
  }
  if (!c.labels || typeof c.labels !== 'object') {
    return { ok: false, error: 'Model card is missing label definitions.' };
  }

  const checkList = (name: string, list: unknown, allowed: ReadonlySet<string>): string | null => {
    if (!Array.isArray(list) || list.length === 0) {
      return `Model card has empty or missing "${name}" labels.`;
    }
    for (const item of list) {
      if (typeof item !== 'string' || !allowed.has(item)) {
        return `Model card contains unknown "${name}" label: ${String(item)}`;
      }
    }
    return null;
  };

  const err =
    checkList('change', c.labels.change, KNOWN_CHANGES) ??
    checkList('when', c.labels.when, KNOWN_WHENS) ??
    checkList('kind', c.labels.kind, KNOWN_KINDS) ??
    checkList('weather', c.labels.weather, KNOWN_WEATHER) ??
    checkList('verdict', c.labels.verdict, KNOWN_VERDICTS) ??
    checkList('parts', c.labels.parts, KNOWN_PARTS) ??
    checkList('outputs', c.outputs, KNOWN_OUTPUTS);

  if (err) {
    return { ok: false, error: err };
  }

  return { ok: true, card: c as ModelCard };
}
