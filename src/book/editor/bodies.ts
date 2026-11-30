import * as Y from 'yjs';

/* BEUK:editor-bodies — model v3: one Y.Doc per chapter body, held beside the book's spine Y.Doc (Agora Part 0B).

   Why: in one Y.Doc every keystroke of every chapter is part of the book's one update log, and a book cannot be
   loaded, sent or saved a chapter at a time. Here the spine holds the book's values and the sections' fields and
   order; each section whose text is a string has a body doc, registered under its section key. Typing in one chapter
   changes only that chapter's doc.

   The registry lives in memory, keyed by the spine doc: attachBody puts a body under a key, bodyDoc / bodyFragment
   read it, bodyKeyOf goes back from a body to its spine and key, onBodyAttached tells a listener (the device store
   gives each body its own persistence through it). A body stays attached once attached: a removed section's body
   is kept (an undo brings the section back with its text) until the device store takes it off with detachBody (its
   sweep of bodies whose section is gone, and closing the book).

   "Known" (arrived) means the body doc holds its creation marker (ruling R21): the root map BODY_MADE, key "made",
   value true, written by the body's creator in the same transaction as its first text (insertSectionsAt, which
   importBook uses), and by no one else, with one exception: the device store's escape hatch for a chapter whose text
   never reached the device's storage (studio store.ts OpenBook.settleNeverStored, ruling R62: its body database holds
   nothing and no other tab answers) writes the marker alone, so the chapter opens as an empty chapter, and the writer
   is told. It travels inside the doc (with its updates, its stored state,
   encodeBookState), so whichever way a body reaches a tab, it is known exactly when its creator's write has arrived
   with it. Never by content: another writer's stray paragraph in a body that has not arrived does not make it the
   chapter's text. An export refuses a section whose body is not known, so a chapter whose text has not arrived is
   never written as an empty chapter, nor as someone's stub.

   The marker is outside the chapter's text: a root map beside BODY_ROOT, so the editor (bound to the fragment), its
   UndoManager (scope: the fragment), the keystroke rescue (letters inside the fragment) and the export (the fragment
   read through sectionPlain) never see it. */

/** The body doc's root XmlFragment, the chapter's text the editor binds to. */
export const BODY_ROOT = 'body';
/** The body doc's root map holding its creation marker (`made: true`). Not chapter text. */
export const BODY_MADE = 'bodyMade';
const MADE = 'made';

/** The name a body doc goes by outside this device (Part 1's server documents; nothing in Part 0B uses it yet). */
export function bodyDocName(bookId: string, key: string): string {
  return `book/${bookId}/sec/${key}`;
}

const bySpine = new WeakMap<Y.Doc, Map<string, Y.Doc>>();
const owners = new WeakMap<Y.Doc, { spine: Y.Doc; key: string }>();
const listeners = new WeakMap<Y.Doc, Set<(key: string, doc: Y.Doc) => void>>();

/** Put `doc` under `key` as the spine's body doc for that section. Attaching the same doc again is a no-op; a second,
 *  different doc for one key, a doc that is already another key's body, or the spine itself, throws. */
export function attachBody(spine: Y.Doc, key: string, doc: Y.Doc): void {
  if (doc === spine) throw new Error('a spine cannot be its own body doc');
  let map = bySpine.get(spine);
  const cur = map?.get(key);
  if (cur === doc) return;
  if (cur) throw new Error(`section ${key} already has a body doc`);
  if (owners.has(doc)) throw new Error(`this doc is already the body of section ${owners.get(doc)!.key}`);
  if (bySpine.has(doc)) throw new Error('a spine cannot be a body doc');
  if (!map) bySpine.set(spine, (map = new Map()));
  map.set(key, doc);
  owners.set(doc, { spine, key });
  for (const fn of [...(listeners.get(spine) ?? [])]) fn(key, doc);
}

/** Take the body attached under `key` off the spine's registry (the device store: a body whose section is gone,
 *  swept; every body, when the book closes). Returns that doc, or undefined when none was attached. The doc itself
 *  is left as it is (the caller destroys it); onBodyAttached listeners are not told. */
export function detachBody(spine: Y.Doc, key: string): Y.Doc | undefined {
  const map = bySpine.get(spine);
  const doc = map?.get(key);
  if (!map || !doc) return undefined;
  map.delete(key);
  owners.delete(doc);
  return doc;
}

/** The body doc attached under `key`, or undefined. */
export function bodyDoc(spine: Y.Doc, key: string): Y.Doc | undefined {
  return bySpine.get(spine)?.get(key);
}

/** The chapter text fragment of the body attached under `key`, or null when none is attached. */
export function bodyFragment(spine: Y.Doc, key: string): Y.XmlFragment | null {
  return bodyDoc(spine, key)?.getXmlFragment(BODY_ROOT) ?? null;
}

/** Every attached body, as [key, doc] in the order they were attached. */
export function bodyEntries(spine: Y.Doc): [string, Y.Doc][] {
  return [...(bySpine.get(spine) ?? [])];
}

/** The spine and section key a body doc is attached under, or null (not a body doc). */
export function bodyKeyOf(doc: Y.Doc): { spine: Y.Doc; key: string } | null {
  const o = owners.get(doc);
  return o ? { spine: o.spine, key: o.key } : null;
}

/** Run `fn` for each body attached to `spine` from now on. Returns the unsubscribe. */
export function onBodyAttached(spine: Y.Doc, fn: (key: string, doc: Y.Doc) => void): () => void {
  let set = listeners.get(spine);
  if (!set) listeners.set(spine, (set = new Set()));
  set.add(fn);
  return () => {
    set.delete(fn);
  };
}

/** Write the body's creation marker (ruling R21). Only the body's creator calls it, in the transaction that writes the
 *  body's first text (insertSectionsAt); the one exception is the device store's R62 escape hatch (a chapter whose text
 *  never reached the device's storage, marked arrived as an empty chapter). A doc that holds the marker already is left
 *  as it is (no write). */
export function markBodyKnown(doc: Y.Doc): void {
  const m = doc.getMap<unknown>(BODY_MADE);
  if (m.get(MADE) !== true) m.set(MADE, true);
}

/** The body has arrived: it holds its creator's marker (however it came: written here, loaded, received). */
export function isBodyKnown(doc: Y.Doc): boolean {
  return doc.getMap<unknown>(BODY_MADE).get(MADE) === true;
}
