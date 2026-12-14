/**
 * Agora Part 1 — Server half of the Keystroke Rescue
 * (2026-11-26-agora-keystroke-rescue-design.md, approach 4).
 *
 * Why this exists:
 *   The Agora WebSocket hub broadcasts its own document's re-encoded update. When
 *   Writer B's letter arrived at the server BEFORE Writer A's block rebuild
 *   (join / heading / split), the server held B's letter when applying A's
 *   update — so the server's broadcast delete set names B's letter, meaning
 *   B's client rescue rightly refuses to fire (it cannot tell whether A saw it).
 *
 * How the server closes that gap:
 *   1. In `handleClientUpdate`, the server inspects the sender's raw Yjs
 *      update bytes and decodes the sender's OWN delete set.
 *   2. After applying the sender's update to the server's Y.Doc, the server
 *      checks which letters belonging to OTHER clients died by cascade (their
 *      enclosing block was deleted in this transaction) that were NOT named in
 *      the sender's own delete set — proving the sender never had those letters.
 *   3. Using the exact same context-matching rule as the studio's caret keeper
 *      and keystroke rescue (`findInText` + `nearestOf`, 24-char context window),
 *      the server puts those unseen letters back into the newly written block as
 *      the server writer, in the same broadcast window.
 *
 * Mutual exclusion (DERIVED):
 *   - Arrival order 1 (deleting change reaches server first, letter arrives second):
 *     Server has no unseen letter to rescue (count 0); when the server's broadcast
 *     reaches the typer, the delete set does NOT name the typer's letter, so the
 *     typer's studio rescues it once.
 *   - Arrival order 2 (letter reaches server first, deleting change arrives second):
 *     Server holds the letter, sees the sender's raw delete set does NOT name it,
 *     and rescues it once on the server; the server's broadcast names the letter
 *     in its delete set, so the typer's studio does NOT duplicate it.
 */

import * as Y from 'yjs';
import { BODY_ROOT } from '../book/editor/index.js';

export const RESCUE_CONTEXT_LEN = 24;
const OBJ_SENTINEL = '\uFFFC';
export const SERVER_RESCUE_ORIGIN = 'agora:server-rescue';

export interface ServerRescueOp {
  letters: string;
  originalClient: number;
  targetText: Y.XmlText;
  insertIndex: number;
}

export interface ServerRescueReport {
  rescued: number;
  vetoed: number;
  unplaced: number;
  carried: number;
  ops: Array<{ letters: string; originalClient: number; insertIndex: number }>;
}

const textOf = (t: Y.XmlText): string =>
  t
    .toDelta()
    .map((o: { insert: unknown }) => (typeof o.insert === 'string' ? o.insert : OBJ_SENTINEL))
    .join('');

const inside = (frag: Y.XmlFragment, t: Y.AbstractType<any>): boolean =>
  t === frag || (t._item !== null && Y.isParentOf(frag, t._item));

const strOf = (it: Y.Item): string | null =>
  it.content instanceof Y.ContentString ? (it.content as unknown as { str: string }).str : null;

const diedIn = (tr: Y.Transaction, it: Y.Item): boolean =>
  it.deleted && Y.isDeleted(tr.deleteSet, it.id);

/** Decode the DeleteSet embedded in a raw Yjs V1 update into a lightweight lookup. */
export function decodeSenderDeleteSet(rawUpdate: Uint8Array): (client: number, clock: number) => boolean {
  const { ds } = Y.decodeUpdate(rawUpdate);
  return (client: number, clock: number): boolean => {
    const items = ds.clients.get(client);
    if (!items || items.length === 0) return false;
    // Binary search on sorted DeleteItem ranges
    let lo = 0;
    let hi = items.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >>> 1;
      const item = items[mid]!;
      if (clock < item.clock) hi = mid - 1;
      else if (clock >= item.clock + item.len) lo = mid + 1;
      else return true;
    }
    return false;
  };
}

/** Collect all XmlTexts written or created by `tr` inside `frag`. */
function writtenXmlTexts(tr: Y.Transaction, frag: Y.XmlFragment): Y.XmlText[] {
  const texts = new Set<Y.XmlText>();
  const isNew = (it: Y.Item) => it.id.clock >= (tr.beforeState.get(it.id.client) ?? 0);
  const add = (c: Y.AbstractType<any>) => {
    if (c instanceof Y.XmlText) texts.add(c);
    else if (c instanceof Y.XmlElement) {
      for (let it = c._start; it; it = it.right) {
        if (!it.deleted && it.content instanceof Y.ContentType) add(it.content.type);
      }
    }
  };
  tr.changed.forEach((_k, t) => {
    if (!inside(frag, t) || t._item?.deleted) return;
    if (t instanceof Y.XmlText) {
      texts.add(t);
      return;
    }
    if (!(t instanceof Y.XmlFragment || t instanceof Y.XmlElement)) return;
    for (let it = t._start; it; it = it.right) {
      if (!it.deleted && isNew(it) && it.content instanceof Y.ContentType) add(it.content.type);
    }
  });
  return [...texts];
}

/** Topmost ancestor block below `frag` deleted in `tr`, or null if none. */
function topDeadBlock(tr: Y.Transaction, frag: Y.XmlFragment, it: Y.Item): Y.AbstractType<any> | null {
  let top: Y.AbstractType<any> | null = null;
  let t = it.parent as Y.AbstractType<unknown> | null;
  while (t && t !== frag) {
    const ti = t._item;
    if (!ti) return null;
    if (diedIn(tr, ti)) top = t;
    t = ti.parent as Y.AbstractType<unknown>;
  }
  return t === frag ? top : null;
}

/** Mirror of `studio/src/editor/textMatch.ts`'s `findInText`:
 *  both sides match in full, or one side matches in full (non-empty) while the
 *  other matches up to the start/end edge of `text`. */
function findInWrittenText(text: string, pre: string, post: string): number[] {
  const hits: number[] = [];
  if (!pre && !post) return hits;

  const checkAt = (idx: number): boolean => {
    const leftAvail = text.slice(0, idx);
    const rightAvail = text.slice(idx);
    const preFull = pre.length > 0 && leftAvail.endsWith(pre);
    const postFull = post.length > 0 && rightAvail.startsWith(post);
    if (pre && post) {
      if (preFull && postFull) return true;
      // Split/join edge rule: one full non-empty side + the other reaches the block edge.
      if (preFull && rightAvail.length > 0 && post.startsWith(rightAvail)) return true;
      if (postFull && leftAvail.length > 0 && pre.endsWith(leftAvail)) return true;
      if (preFull && rightAvail.length === 0) return true;
      if (postFull && leftAvail.length === 0) return true;
      return false;
    }
    if (pre) return preFull && pre.length >= 2;
    return postFull && post.length >= 2;
  };

  if (pre) {
    let from = 0;
    while (from <= text.length) {
      const pos = text.indexOf(pre, from);
      if (pos < 0) break;
      const idx = pos + pre.length;
      if (checkAt(idx)) hits.push(idx);
      from = pos + 1;
    }
  }
  if (post) {
    let from = 0;
    while (from <= text.length) {
      const pos = text.indexOf(post, from);
      if (pos < 0) break;
      if (!hits.includes(pos) && checkAt(pos)) hits.push(pos);
      from = pos + 1;
    }
  }
  return hits;
}

interface DeadChar {
  ch: string;
  item: Y.Item;
  off: number;
  unseen: boolean;
}

/**
 * Apply a raw client update to the server's Y.Doc and immediately run the
 * server-side keystroke rescue for any unseen letters killed by a block cascade.
 *
 * Returns the rescue report (and mutates `doc` with `SERVER_RESCUE_ORIGIN` if
 * any letters were rescued, so the hub's broadcast includes them).
 */
export function applyUpdateWithServerRescue(
  doc: Y.Doc,
  rawUpdate: Uint8Array,
  origin: unknown = 'agora:remote',
  fragmentName: string = BODY_ROOT,
): ServerRescueReport {
  const report: ServerRescueReport = {
    rescued: 0,
    vetoed: 0,
    unplaced: 0,
    carried: 0,
    ops: [],
  };

  const frag = doc.getXmlFragment(fragmentName);
  const senderDeleted = decodeSenderDeleteSet(rawUpdate);
  const opsToApply: ServerRescueOp[] = [];

  const onAfterTransaction = (tr: Y.Transaction) => {
    if (tr.origin !== origin) return;
    if (tr.deleteSet.clients.size === 0) return;

    const written = writtenXmlTexts(tr, frag);
    if (written.length === 0) return;

    // Find every XmlText whose enclosing block died in this transaction.
    const candidateTexts = new Set<Y.XmlText>();
    tr.deleteSet.clients.forEach((items, client) => {
      for (const di of items) {
        const struct = doc.store.clients.get(client);
        if (!struct) continue;
        // Walk structs in the deleted range looking for XmlText content or blocks containing XmlText.
        for (const s of struct) {
          if (!(s instanceof Y.Item)) continue;
          if (s.id.clock + s.length <= di.clock) continue;
          if (s.id.clock >= di.clock + di.len) break;
          if (!s.deleted) continue;
          if (s.parent instanceof Y.XmlText && inside(frag, s.parent)) {
            if (topDeadBlock(tr, frag, s) !== null) candidateTexts.add(s.parent);
          } else if (s.content instanceof Y.ContentType && inside(frag, s.content.type)) {
            const collect = (t: Y.AbstractType<any>) => {
              if (t instanceof Y.XmlText) candidateTexts.add(t);
              else if (t instanceof Y.XmlElement) {
                for (let it = t._start; it; it = it.right) {
                  if (it.content instanceof Y.ContentType) collect(it.content.type);
                }
              }
            };
            collect(s.content.type);
          }
        }
      }
    });

    if (candidateTexts.size === 0) return;

    const writtenStrings = written.map((t) => ({ text: t, str: textOf(t) }));

    for (const deadText of candidateTexts) {
      // Reconstruct the characters that existed in `deadText` just before `tr`.
      const chars: DeadChar[] = [];
      for (let it = deadText._start; it; it = it.right) {
        const aliveBefore = !it.deleted || diedIn(tr, it);
        if (!aliveBefore) continue;
        const s = strOf(it);
        if (s !== null) {
          for (let off = 0; off < s.length; off++) {
            const clock = it.id.clock + off;
            const cascadeDead = diedIn(tr, it) && topDeadBlock(tr, frag, it) !== null;
            const namedBySender = senderDeleted(it.id.client, clock);
            chars.push({
              ch: s[off]!,
              item: it,
              off,
              unseen: cascadeDead && !namedBySender,
            });
          }
        } else {
          chars.push({ ch: OBJ_SENTINEL, item: it, off: 0, unseen: false });
        }
      }

      // Group contiguous unseen runs per original client id.
      let i = 0;
      while (i < chars.length) {
        if (!chars[i]!.unseen) {
          i++;
          continue;
        }
        const client = chars[i]!.item.id.client;
        const start = i;
        let letters = '';
        while (i < chars.length && chars[i]!.unseen && chars[i]!.item.id.client === client) {
          letters += chars[i]!.ch;
          i++;
        }
        const end = i;

        // Context around the unseen run as the SENDER saw it (excluding all unseen chars).
        const leftSeen = chars
          .slice(0, start)
          .filter((c) => !c.unseen)
          .map((c) => c.ch)
          .join('')
          .slice(-RESCUE_CONTEXT_LEN);
        const rightSeen = chars
          .slice(end)
          .filter((c) => !c.unseen)
          .map((c) => c.ch)
          .join('')
          .slice(0, RESCUE_CONTEXT_LEN);

        // Check if the new text already carried the letters verbatim.
        const carriedText = `${leftSeen}${letters}${rightSeen}`;
        if (carriedText.length > letters.length && writtenStrings.some((w) => w.str.includes(carriedText))) {
          report.carried += [...letters].length;
          continue;
        }

        // Find placement across newly written texts.
        let best: { text: Y.XmlText; idx: number; dist: number } | null = null;
        for (const w of writtenStrings) {
          const hits = findInWrittenText(w.str, leftSeen, rightSeen);
          for (const idx of hits) {
            const dist = Math.abs(idx - start);
            if (!best || dist < best.dist) best = { text: w.text, idx, dist };
          }
        }

        if (!best) {
          report.unplaced += [...letters].length;
          continue;
        }

        opsToApply.push({
          letters,
          originalClient: client,
          targetText: best.text,
          insertIndex: best.idx,
        });
      }
    }
  };

  doc.on('afterTransaction', onAfterTransaction);
  try {
    Y.applyUpdate(doc, rawUpdate, origin);
  } finally {
    doc.off('afterTransaction', onAfterTransaction);
  }

  if (opsToApply.length > 0) {
    // Apply right-to-left per XmlText so indices remain exact.
    const sorted = [...opsToApply].sort((a, b) => b.insertIndex - a.insertIndex);
    doc.transact(() => {
      for (const op of sorted) {
        const idx = Math.max(0, Math.min(op.insertIndex, op.targetText.length));
        op.targetText.insert(idx, op.letters);
        report.rescued += [...op.letters].length;
        report.ops.push({
          letters: op.letters,
          originalClient: op.originalClient,
          insertIndex: idx,
        });
      }
    }, SERVER_RESCUE_ORIGIN);
  }

  return report;
}
