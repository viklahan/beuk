/**
 * Part 1.5 Suggest-mode bridge for filter-word cuts.
 * Records a single-sentence suggestion via Suggest mode (`recordEdits`, passing `last` as null)
 * and never mutates the chapter prose directly.
 */

import { type FilterCutPlan, buildFilterCut } from './rules.ts';
import type { Flag } from './store.ts';

export interface RevisionEdit {
  from: number;
  to: number;
  insert: string;
  note?: string;
}

/**
 * Matches the exact call signature of `recordEdits` in `studio/src/revision/record.ts`
 * (studied from `studio/src/revision/plugin.ts`):
 *   recordEdits(doc, schema, place, store, edits, last, backward)
 */
export type RecordEditsFn<TDoc = unknown, TSchema = unknown, TPlace = unknown, TStore = unknown> = (
  doc: TDoc,
  schema: TSchema,
  place: TPlace,
  store: TStore,
  edits: RevisionEdit[],
  last: null,
  backward: boolean,
) => unknown;

export interface SuggestCutParams<TDoc = unknown, TSchema = unknown, TPlace = unknown, TStore = unknown> {
  flag: Flag;
  sectionContent: string;
  readOnly?: boolean;
  /** Optional mapper from character offset in stored chapter text to ProseMirror position. */
  mapOffsetToPos?: (charOffset: number) => number;
  recordEdits: RecordEditsFn<TDoc, TSchema, TPlace, TStore>;
  doc: TDoc;
  schema: TSchema;
  place: TPlace;
  store: TStore;
  nowDate?: string;
}

export interface SuggestCutResult {
  ok: boolean;
  reason?: 'readOnly' | 'ineligible';
  plan?: FilterCutPlan;
  edit?: RevisionEdit;
}

/**
 * Proposes a filter-word cut as a single Suggest-mode suggestion.
 * Never alters `sectionContent`; refuses when `readOnly` is true or shape does not match 1.5.
 */
export function suggestFilterCut<TDoc, TSchema, TPlace, TStore>(
  params: SuggestCutParams<TDoc, TSchema, TPlace, TStore>,
): SuggestCutResult {
  if (params.readOnly) {
    return { ok: false, reason: 'readOnly' };
  }

  const plan = buildFilterCut(params.flag, params.sectionContent, params.nowDate);
  if (!plan) {
    return { ok: false, reason: 'ineligible' };
  }

  const mapPos = params.mapOffsetToPos ?? ((n: number) => n);
  const edit: RevisionEdit = {
    from: mapPos(plan.s),
    to: mapPos(plan.e),
    insert: plan.after,
    note: plan.note,
  };

  // Always pass `last` as null and `backward` as false, per Part 1.5.
  params.recordEdits(
    params.doc,
    params.schema,
    params.place,
    params.store,
    [edit],
    null,
    false,
  );

  return { ok: true, plan, edit };
}
