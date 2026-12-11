import * as Y from 'yjs';
import type { Editor } from '@tiptap/core';
import { prosemirrorToYXmlFragment as ypPmToFrag } from 'y-prosemirror';
import { toDoc, toText } from '@book/editor/index.js';
import { createChapterEditor } from '../src/editor/createEditor';
import { flushNormalize } from '../src/editor/behaviour';
import { toBook } from '../src/editor/bridge';
import { readRawRevisions, readSectionRevisions, writeRawRevisions, type TextSuggestion } from '../src/revision/model';
import { syncEditorialEditor } from '../src/revision/plugin';
import { ANCHORS } from '../src/revision/anchors';
import type { SuggestStore } from '../src/revision/record';
import type { WriteMode } from '../src/revision/state';

/* A chapter editor on its own, for Suggest mode's tests (BEUK:suggest): the chapter's body in its own Y.Doc (as
   model v3 keeps it), its notes on a section map of a separate spine doc, and the editor told the notes and the mode
   the way ChapterEditor tells it (syncEditorialEditor), again on every change of the notes, synchronously. */

export type Chapter = {
  ed: Editor;
  body: Y.Doc;
  frag: Y.XmlFragment;
  spine: Y.Doc;
  sec: Y.Map<unknown>;
  store: SuggestStore;
  refusals: number;
  setMode: (m: WriteMode) => void;
  revisions: () => TextSuggestion[];
  raw: () => Record<string, unknown>[];
  /** The chapter as stored text (1.0 markup), after the editor's pending normalising. */
  text: () => string;
  /** The body doc's state vector: unchanged means not one Yjs change was made to the chapter. */
  stamp: () => string;
  /** From now on, every Yjs transaction on the body doc: how many changed anything but the anchor map (`other`), and
   *  per record id how many wrote its anchor entry. `account()` stops it and says what the spine does not explain. */
  ledger: () => Ledger;
  destroy: () => void;
};

export type Ledger = {
  /** `other`: transactions that changed anything but the anchor map (the chapter's text, its structure).
   *  `unaccounted`: an anchor write the spine does not explain, against the design ("Where things live": a record is
   *  made with rev 1 on both halves and each growth bumps both, so a live record's entry is written exactly `rev`
   *  times; any write beyond that, from a draw, a bar, a selection or typing beside, shows here); an entry with no
   *  record; a record whose entry was never written. */
  account: () => { other: number; unaccounted: string[] };
};

const editors: Editor[] = [];
export function cleanupChapters(): void {
  for (const e of editors.splice(0)) if (!e.isDestroyed) e.destroy();
  document.body.replaceChildren();
}

let n = 0;
export function mountChapter(text: string, o: { dir?: 'ltr' | 'rtl'; author?: string; spine?: Y.Doc; sec?: Y.Map<unknown>; body?: Y.Doc } = {}): Chapter {
  const body = o.body ?? new Y.Doc();
  const frag = body.getXmlFragment('body');
  if (!o.body) ypPmToFrag(toDoc(text), frag);
  const spine = o.spine ?? new Y.Doc();
  const sec = o.sec ?? (() => {
    const m = new Y.Map<unknown>();
    spine.getMap('sections').set('s' + n++, m);
    return m;
  })();
  const el = document.createElement('div');
  document.body.appendChild(el);
  let mode: WriteMode = 'write';
  const c: Chapter = {
    ed: null as unknown as Editor,
    body,
    frag,
    spine,
    sec,
    store: {
      author: o.author ?? 'dev_a',
      read: () => readRawRevisions(sec),
      write: (fn) => writeRawRevisions(spine, sec, fn),
    },
    refusals: 0,
    setMode: (m) => {
      mode = m;
      sync();
    },
    revisions: () => readSectionRevisions(sec),
    raw: () => readRawRevisions(sec),
    text: () => {
      flushNormalize(c.ed);
      return toText(toBook(c.ed.state.doc));
    },
    stamp: () => Buffer.from(Y.encodeStateVector(body)).toString('hex'),
    ledger: () => {
      const map = body.getMap(ANCHORS);
      let other = 0;
      const writes = new Map<string, number>();
      const on = (tr: Y.Transaction) => {
        let touchedOther = false;
        for (const [t, keys] of tr.changed) {
          let x = t as Y.AbstractType<unknown>;
          while (x._item) x = x._item.parent as Y.AbstractType<unknown>;
          if (x !== (map as unknown) || t !== (map as unknown)) {
            touchedOther = true; // outside the map, or inside an entry (entries are plain JSON values, never Yjs types)
          } else {
            for (const k of keys) if (k !== null) writes.set(k, (writes.get(k) ?? 0) + 1);
          }
        }
        if (touchedOther) other++;
      };
      body.on('afterTransaction', on);
      return {
        account: () => {
          body.off('afterTransaction', on);
          const unaccounted: string[] = [];
          const recs = readRawRevisions(sec);
          const ids = new Set(recs.map((x) => String(x.id)));
          const inMap = Object.keys(map.toJSON());
          for (const x of recs) {
            const w = writes.get(String(x.id)) ?? 0;
            if (x.place !== 'anchors' || w !== x.rev) unaccounted.push(`${x.id}: ${w} anchor writes, spine rev ${x.rev}, place ${x.place}`);
          }
          for (const k of inMap) if (!ids.has(k)) unaccounted.push(`${k}: in the anchor map, no record`);
          return { other, unaccounted };
        },
      };
    },
    destroy: () => c.ed.destroy(),
  };
  c.ed = createChapterEditor({ element: el, fragment: frag, dir: o.dir ?? 'ltr', lang: 'en', label: 'Chapter', onRefuse: () => c.refusals++ });
  editors.push(c.ed);
  // a loop of dispatches fails the test instead of hanging the run (the first equivalence run hung, 2026-12-11)
  const dispatch = c.ed.view.dispatch.bind(c.ed.view);
  let dispatches = 0;
  c.ed.view.dispatch = (tr) => {
    if (++dispatches > 5000) throw new Error('more than 5000 dispatches in one editor: a loop');
    dispatch(tr);
  };
  const sync = () =>
    syncEditorialEditor(c.ed, {
      mode,
      comments: [],
      revisions: readSectionRevisions(sec),
      activeId: null,
      store: c.store,
      onRefuse: () => c.refusals++,
    });
  // the studio tells the editor after React has drawn (ChapterEditor's effect), never inside the editor's own dispatch:
  // a write made while the editor filters a transaction must not dispatch into it there
  sec.observeDeep(() => {
    queueMicrotask(() => {
      if (!c.ed.isDestroyed) sync();
    });
  });
  sync();
  return c;
}

/** Let the plugin's next-turn work (the caret after a suggestion) run. */
export const tick = () => new Promise<void>((r) => setTimeout(r, 0));

/** The position `k` characters into the first occurrence of `word` in the editor's text. */
export function posOf(ed: Editor, word: string, k = 0): number {
  let t: number | null = null;
  ed.state.doc.descendants((node, pos) => {
    if (t === null && node.isText && node.text!.includes(word)) t = pos + node.text!.indexOf(word) + k;
  });
  if (t === null) throw new Error(`no "${word}" in the text`);
  return t;
}

/** A key press as the page gets it (the plugins' DOM handlers, then the keymaps). Backspace or Delete of a character
 *  that no handler took is what the browser does natively, which jsdom does not: here it is the transaction ProseMirror
 *  reads from that DOM change (one character out, beside the caret). */
export function press(ed: Editor, key: string, mods: { shift?: boolean; ctrl?: boolean } = {}): void {
  const ev = new KeyboardEvent('keydown', { key, shiftKey: !!mods.shift, ctrlKey: !!mods.ctrl, bubbles: true, cancelable: true });
  ed.view.dom.dispatchEvent(ev);
  if (ev.defaultPrevented || (key !== 'Backspace' && key !== 'Delete')) return;
  const { $from, empty, from } = ed.state.selection;
  if (!empty) return;
  if (key === 'Backspace' && $from.parentOffset > 0) ed.view.dispatch(ed.state.tr.delete(from - 1, from));
  if (key === 'Delete' && $from.parentOffset < $from.parent.content.size) ed.view.dispatch(ed.state.tr.delete(from, from + 1));
}

/** Typing: each character as ProseMirror writes a typed one (an insertText at the selection), one event at a time. */
export async function type(ed: Editor, s: string): Promise<void> {
  for (const ch of s) {
    ed.view.dispatch(ed.state.tr.insertText(ch));
    await tick();
  }
}

/** A key press, then the next turn. */
export async function key(ed: Editor, k: string, mods: { shift?: boolean; ctrl?: boolean } = {}): Promise<void> {
  press(ed, k, mods);
  await tick();
}
