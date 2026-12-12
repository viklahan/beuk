import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

/* BEUK:writernote (V, 2026-12-11) — "::: note": a note the writer keeps in a chapter's text (the Workshop's "Insert
   brief in chapter" writes one: the illustration brief). No book output carries it (client/index.html,
   dropWriterNotes); the writing view shows it, as a note.

   The editor keeps every ":::" block but centre and right as its source, verbatim (a raw block, src/book/editor), so a
   note is a raw block whose first line opens a note. It is told apart here by a DECORATION of the editor's view: a
   class (the stylesheet draws it as a note) and the label the writer reads above it, in the writer's language. Like
   Poem Mode's starter lines (poem.ts), nothing of it is in the document: the stored text is the writer's, character
   for character, and a decoration is worked out again from the text on every change, so a block becomes a note when
   its fence is made one and stops being one when it is not. */

/** The container rules of the stored text (client/index.html CONTAINER_OPEN_RE), on a raw block's first line. */
const NOTE_OPEN = /^[ \t]*:::[ \t]+note(?:[ \t]+.*)?[ \t]*\r?$/i;

/** Whether a block is a writer's note as the editor holds it: a raw block that opens with a "::: note" line. */
export function isWriterNote(node: PMNode): boolean {
  if (node.type.name !== 'rawBlock') return false;
  const text = node.textContent;
  const nl = text.indexOf('\n');
  return NOTE_OPEN.test(nl < 0 ? text : text.slice(0, nl));
}

export const writerNoteKey = new PluginKey<string>('beukWriterNote');

function writerNotePlugin(): Plugin<string> {
  return new Plugin<string>({
    key: writerNoteKey,
    state: {
      init: () => '',
      apply: (tr, value) => {
        const meta = tr.getMeta(writerNoteKey) as string | undefined;
        return typeof meta === 'string' ? meta : value;
      },
    },
    props: {
      decorations(state) {
        const label = writerNoteKey.getState(state) ?? '';
        const decos: Decoration[] = [];
        state.doc.descendants((node, pos) => {
          if (isWriterNote(node)) decos.push(Decoration.node(pos, pos + node.nodeSize, { class: 'ms-note', 'data-note': label }));
          return node.type.name === 'doc' || node.type.name === 'container';
        });
        return decos.length ? DecorationSet.create(state.doc, decos) : null;
      },
    },
  });
}

/** The editor's side: every chapter editor has it (createChapterEditor). */
export const WriterNotes = Extension.create({
  name: 'beukWriterNote',
  addProseMirrorPlugins: () => [writerNotePlugin()],
});

/** The label drawn above each note, in the writer's language. A view-only transaction: nothing is written to the book. */
export function setEditorNoteLabel(editor: Editor, label: string): void {
  if (editor.isDestroyed) return;
  if ((writerNoteKey.getState(editor.state) ?? '') === label) return;
  editor.view.dispatch(editor.state.tr.setMeta(writerNoteKey, label).setMeta('addToHistory', false));
}
