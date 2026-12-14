import * as Y from 'yjs';
import { readNoteField, sectionByKey, sectionKeys, stableJson } from '../book/editor/index.js';

/* Agora C-1 (round-5 review, 2026-12-14): comments go through the server, for every role. The comment endpoints
   (comments.ts) stamp who wrote a comment from the session and enforce who may change it; a socket that may write the
   spine could otherwise add a comment under another member's name, delete one, or rewrite one, because a comment is a
   note on its section's map in the spine (src/book/editor/notes.ts).

   The hub compares the book's comments before and after a client's spine update and refuses the update when it does
   to a comment anything but what an honest client's own edits do:
   - re-anchoring (a chapter split or merge re-points a comment to its words: revision/model.ts reanchor, which
     changes `anchor` only);
   - moving a comment between sections, otherwise unchanged (split and merge);
   - a comment leaving with its deleted section;
   - a new comment that is an exact copy, its id and anchor aside, of one already in the book (duplicating a chapter
     copies its comments under new ids: chop.ts freshNoteIds).
   Comments are compared as readNoteField reads them, so every stored form counts (per-note entries, the whole field an
   older build stored, the stray fields a build before entries left), whatever the update wrote. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

export type CommentSet = {
  /** comment id -> every copy of it in the book: its section key and its signature (every field but id and anchor).
   *  Every copy is kept, not the last one read: a second copy under the same id in a section read earlier would
   *  otherwise hide behind the genuine one while findCommentInSpine (comments.ts) serves it. */
  byId: Map<string, Array<{ section: string; sig: string }>>;
  /** the signatures present, for "an exact copy of one already in the book" */
  sigs: Set<string>;
  /** the section keys present */
  sections: Set<string>;
};

function signature(comment: Rec): string {
  const { id: _id, anchor: _anchor, ...rest } = comment;
  return stableJson(rest);
}

/** The book's comments, read from a spine. */
export function commentSet(spine: Y.Doc): CommentSet {
  const byId = new Map<string, Array<{ section: string; sig: string }>>();
  const sigs = new Set<string>();
  const sections = new Set(sectionKeys(spine));
  for (const key of sections) {
    const map = sectionByKey(spine, key);
    if (!(map instanceof Y.Map)) continue;
    const list = readNoteField(map, 'comments');
    if (!Array.isArray(list)) continue;
    for (const c of list) {
      if (!isRec(c) || typeof c.id !== 'string') continue;
      const sig = signature(c);
      const copies = byId.get(c.id);
      if (copies) copies.push({ section: key, sig });
      else byId.set(c.id, [{ section: key, sig }]);
      sigs.add(sig);
    }
  }
  return { byId, sigs, sections };
}

/** What a change from `before` to `after` does to a comment that an honest client's edit does not (for the log), or
 *  null when it does nothing else. */
export function commentChangeRefused(before: CommentSet, after: CommentSet): string | null {
  for (const [id, now] of after.byId) {
    const was = before.byId.get(id);
    if (was) {
      // a comment keeps its words, its author and its state; only its anchor and its section may change. No new copy
      // of it may appear (one already in the book before, from an older build, is left as it was).
      if (now.length > was.length) return `adds a second copy of comment ${id}`;
      if (now.some((n) => !was.some((w) => w.sig === n.sig))) return `changes comment ${id}`;
    } else {
      // a new id is only a duplicated chapter's copy: an exact copy of a comment already in the book, in a section
      // that is new
      if (now.length > 1) return `adds comment ${id} twice`;
      const n = now[0]!;
      if (!before.sigs.has(n.sig) || before.sections.has(n.section)) return `adds comment ${id}`;
    }
  }
  for (const [id, was] of before.byId) {
    const now = after.byId.get(id) ?? [];
    // a comment leaves only with its section
    const left = was.length - now.length;
    if (left > 0 && was.filter((w) => after.sections.has(w.section)).length > now.length) return `removes comment ${id}`;
  }
  return null;
}

/** The check for one client update of a spine: applied to a disposable copy, never to the live doc. */
export function spineUpdateCommentRefusal(spine: Y.Doc, update: Uint8Array): string | null {
  const probe = new Y.Doc();
  try {
    Y.applyUpdate(probe, Y.encodeStateAsUpdate(spine), 'agora:comment-probe');
    Y.applyUpdate(probe, update, 'agora:comment-probe');
    return commentChangeRefused(commentSet(spine), commentSet(probe));
  } finally {
    probe.destroy();
  }
}
