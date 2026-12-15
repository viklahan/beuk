/* BEUK:editor — the framework-free book core of Beuk 2.0's studio: the
   ProseMirror schema, the lossless text <-> document converter, and the
   book model (v3: a spine Y.Doc plus one Y.Doc per chapter body) with import
   and export. The React app imports it through its `@book` alias. */
export { bookSchema, DELIMITED_MARKS, LINE_BLOCKS, TRACKING_EM, TRACKING_STEPS, textblockPrefix, listMark, headingLevel } from './schema.js';
export type { TrackingStep } from './schema.js';
export { toDoc, toText, blockText, blocksText, inlineText, blockCoverage, normalizeBlock, normalizeDoc, canApplyMark, canSetLink } from './convert.js';
export type { ConvertStats, BlockFix } from './convert.js';
export {
  importBook, exportBook, writeChanges, setMetaValue, getMetaValue, observeMetaKeys, encodeBookState, applyBookState, picRefsInMeta, collectBlobs, keepReferencedBlobs,
  unwrapBackup, BookImportError, META, HISTORY_MODE, HISTORY_POOL_KEYS, BLOB_GRACE_MS, historyPoolKeys,
} from './model.js';
export type { ImportResult, TextWarning } from './model.js';
export type { PendingMode } from './sections.js';
export {
  SECTIONS, SECS, ORDER, LAYOUT, BODY, TEXT, MODEL, MIGRATE_ORIGIN, PENDING, escKey, BookExportError, fragmentText, sectionPlain, sectionKeys, sectionByKey,
  sectionAt, sectionList, sectionsCount, sectionHasBody, sectionMapHasBody, sectionFields, keyOfId, sectionTypes, placeOrder, insertSectionsAt, removeSection, moveSection,
  setSectionOrder, observeSections, notesOnly,
} from './sections.js';
export { NOTE_FIELDS, foldStrayNotes, isNoteField, noteFieldOfEntry, noteFieldOfKey, readNoteField, writeNoteField } from './notes.js';
export type { NoteField } from './notes.js';
export { BODY_ROOT, BODY_MADE, bodyDocName, attachBody, detachBody, bodyDoc, bodyFragment, bodyEntries, bodyKeyOf, onBodyAttached, markBodyKnown, isBodyKnown } from './bodies.js';
export { LIST, KEYS, ABSENT, MISSING, KEYED_PATHS, isKeyedList, keepListElement, toStored, fromStored, applyChange, absentContainer, deepEqual } from './values.js';
export { splitHistory, combineHistory, stableJson, chopSameObj } from './historyStore.js';
export type { EntryPool, StoredEntry } from './historyStore.js';
export { importBookV2, exportBookV2, isModelV2OrV1, isV1, migrateSections, packBlobs } from './v2.js';
export { between, spread, isPosition } from './order.js';
export { BLOBS, BLOB_MARKS, BLOB_ORIGIN, PIC_REF, PIC_MIN, isPicRef, picSwapValue, shaOfData, packValue, unpackValue } from './pics.js';
export { sha256Hex } from './sha256.js';
export { posToTextOffset, textOffsetToPos } from './positions.js';
