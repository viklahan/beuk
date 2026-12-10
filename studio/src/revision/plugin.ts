import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { posToTextOffset, textOffsetToPos, toText } from '@book/editor/index.js';
import { toBook } from '../editor/bridge';
import { resolveAnchor, type AuthorComment, type TextSuggestion } from './model';
import type { WriteMode } from './state';

/* ProseMirror Editorial Revision Plugin:
   - Draws live inline amber highlights for unresolved author comments.
   - Draws live inline strikethroughs + proposed-text widgets for open suggestions.
   - When WriteMode === 'suggest', intercepts typing, Backspace/Delete, Enter, and
     plain-text Paste so edits are captured as non-destructive suggestions instead of
     mutating the underlying chapter prose.
   - Clicks on any decorated highlight/redline focus the matching revision item. */

export type SuggestEvent = {
  start: number;
  end: number;
  proposed: string;
  backspace?: boolean;
};

export type EditorialPluginConfig = {
  mode: WriteMode;
  comments: AuthorComment[];
  revisions: TextSuggestion[];
  activeId: string | null;
  onSuggest?: (ev: SuggestEvent) => void;
  onFocusItem?: (id: string) => void;
};

const EMPTY_CFG: EditorialPluginConfig = {
  mode: 'write',
  comments: [],
  revisions: [],
  activeId: null,
};

export const editorialPluginKey = new PluginKey<EditorialPluginConfig>('beukEditorialRevision');

export function syncEditorialEditor(editor: Editor, cfg: EditorialPluginConfig): void {
  if (editor.isDestroyed) return;
  editor.view.dispatch(editor.state.tr.setMeta(editorialPluginKey, cfg).setMeta('addToHistory', false));
}

export function editorialRevisionPlugin(): Plugin<EditorialPluginConfig> {
  return new Plugin<EditorialPluginConfig>({
    key: editorialPluginKey,
    state: {
      init: () => EMPTY_CFG,
      apply(tr, prev) {
        const meta = tr.getMeta(editorialPluginKey) as EditorialPluginConfig | undefined;
        return meta ?? prev;
      },
    },
    props: {
      decorations(state) {
        const cfg = editorialPluginKey.getState(state) ?? EMPTY_CFG;
        const openComments = cfg.comments.filter((c) => !c.resolved);
        if (openComments.length === 0 && cfg.revisions.length === 0) return null;

        const bookDoc = toBook(state.doc);
        const text = toText(bookDoc);
        const maxPos = state.doc.content.size;
        const decos: Decoration[] = [];

        const clampPos = (p: number) => Math.max(0, Math.min(maxPos, p));

        for (const c of openComments) {
          const res = resolveAnchor(text, c.anchor);
          if (res.detached || res.end <= res.start) continue;
          const from = clampPos(textOffsetToPos(bookDoc, res.start));
          const to = clampPos(textOffsetToPos(bookDoc, res.end));
          if (to <= from) continue;
          const active = cfg.activeId === c.id;
          decos.push(
            Decoration.inline(from, to, {
              class: 'ms-rev-comment' + (active ? ' is-active' : ''),
              'data-rev-comment': c.id,
              'data-tip': 'next.rev.clickComment',
            }),
          );
        }

        for (const r of cfg.revisions) {
          const res = resolveAnchor(text, r.anchor);
          if (res.detached) continue;
          const from = clampPos(textOffsetToPos(bookDoc, res.start));
          const to = clampPos(textOffsetToPos(bookDoc, res.end));
          const active = cfg.activeId === r.id;

          if (res.end > res.start && to > from) {
            decos.push(
              Decoration.inline(from, to, {
                class: 'ms-rev-del' + (active ? ' is-active' : ''),
                'data-rev-sug': r.id,
                'data-tip': 'next.rev.clickSuggestion',
              }),
            );
          }

          if (r.proposed.length > 0) {
            const widgetPos = Math.max(from, to);
            const id = r.id;
            const proposedText = r.proposed;
            decos.push(
              Decoration.widget(
                widgetPos,
                () => {
                  const span = document.createElement('span');
                  span.className = 'ms-rev-ins' + (active ? ' is-active' : '');
                  span.setAttribute('data-rev-sug', id);
                  span.setAttribute('data-tip', 'next.rev.clickSuggestion');
                  span.setAttribute('role', 'button');
                  span.setAttribute('tabindex', '-1');
                  span.textContent = proposedText;
                  return span;
                },
                { side: 1, key: `sug:${r.id}:${r.proposed.length}:${active ? 1 : 0}` },
              ),
            );
          }
        }

        return decos.length ? DecorationSet.create(state.doc, decos) : null;
      },

      handleClick(view, _pos, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg?.onFocusItem) return false;
        const target = event.target as HTMLElement | null;
        if (!target) return false;
        const el = target.closest<HTMLElement>('[data-rev-sug], [data-rev-comment]');
        if (!el) return false;
        const id = el.getAttribute('data-rev-sug') || el.getAttribute('data-rev-comment');
        if (id) {
          cfg.onFocusItem(id);
          return false;
        }
        return false;
      },

      handleTextInput(view, from, to, text) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return false;
        const bookDoc = toBook(view.state.doc);
        const start = posToTextOffset(bookDoc, from);
        const end = posToTextOffset(bookDoc, to);
        cfg.onSuggest({ start, end, proposed: text });
        return true;
      },

      handlePaste(view, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return false;
        const plain = event.clipboardData?.getData('text/plain');
        if (!plain) return false;
        event.preventDefault();
        const bookDoc = toBook(view.state.doc);
        const { from, to } = view.state.selection;
        cfg.onSuggest({
          start: posToTextOffset(bookDoc, from),
          end: posToTextOffset(bookDoc, to),
          proposed: plain.replace(/\r\n?/g, '\n'),
        });
        return true;
      },

      handleKeyDown(view, event) {
        const cfg = editorialPluginKey.getState(view.state);
        if (!cfg || cfg.mode !== 'suggest' || !cfg.onSuggest) return false;
        if (event.ctrlKey || event.metaKey || event.altKey) return false;

        if (event.key === 'Backspace' || event.key === 'Delete') {
          event.preventDefault();
          const bookDoc = toBook(view.state.doc);
          const fullText = toText(bookDoc);
          const { from, to } = view.state.selection;
          let start = posToTextOffset(bookDoc, from);
          let end = posToTextOffset(bookDoc, to);
          if (start === end) {
            // If Backspace hits right after an active insertion suggestion, let model trim proposed text first
            if (event.key === 'Backspace') {
              const hasActiveInsAtCaret = cfg.activeId && cfg.revisions.some((r) => {
                if (r.id !== cfg.activeId || r.proposed.length === 0) return false;
                const res = resolveAnchor(fullText, r.anchor);
                return !res.detached && res.end === start;
              });
              if (hasActiveInsAtCaret) {
                cfg.onSuggest({ start, end, proposed: '', backspace: true });
                return true;
              }
              if (start === 0) return true;
              start = start - 1;
            } else {
              if (end >= fullText.length) return true;
              end = end + 1;
            }
          }
          cfg.onSuggest({ start, end, proposed: '' });
          return true;
        }

        if (event.key === 'Enter') {
          event.preventDefault();
          const bookDoc = toBook(view.state.doc);
          const { from, to } = view.state.selection;
          cfg.onSuggest({
            start: posToTextOffset(bookDoc, from),
            end: posToTextOffset(bookDoc, to),
            proposed: '\n',
          });
          return true;
        }

        return false;
      },
    },
  });
}
