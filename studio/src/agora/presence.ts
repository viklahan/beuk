/**
 * Agora Part 1 — Live co-author presence: remote carets with name labels,
 * faint non-locking paragraph tint, chapter-level presence, and join/leave notices.
 *
 * Uses Beuk's existing Paper & Candlelight tokens (`--ol-c0` .. `--ol-c7`,
 * `--accent-soft`) so remote carets and paragraph tints remain calm and
 * legible in both Paper and Candlelight with zero paragraph locking.
 */

import { Extension, type Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import { textOffsetToPos } from '@book/editor/index.js';
import { toBook } from '../editor/bridge';
import type { AgoraPeerPresence } from './types';

export const agoraPresencePluginKey = new PluginKey<{
  chapterKey: string | null;
  peers: AgoraPeerPresence[];
}>('agoraPresence');

function buildPresenceDecorations(
  doc: Editor['state']['doc'],
  chapterKey: string | null,
  peers: AgoraPeerPresence[],
): DecorationSet {
  if (!chapterKey || peers.length === 0) return DecorationSet.empty;

  const activePeers = peers.filter(
    (p) => p.chapterKey === chapterKey && typeof p.caretOffset === 'number' && p.caretOffset >= 0,
  );
  if (activePeers.length === 0) return DecorationSet.empty;

  const bookDoc = toBook(doc);
  const decorations: Decoration[] = [];
  const tintedParagraphStarts = new Set<number>();

  for (const peer of activePeers) {
    const clampedPos = Math.max(
      1,
      Math.min(doc.content.size, textOffsetToPos(bookDoc, peer.caretOffset!)),
    );

    // 1) Remote caret widget with subtle floating name label
    const caretWidget = Decoration.widget(
      clampedPos,
      () => {
        const root = document.createElement('span');
        root.className = 'agora-caret';
        root.setAttribute('data-agora-color', String(peer.colorIndex));
        root.setAttribute('data-agora-peer', peer.userId);
        root.setAttribute('aria-hidden', 'true');

        const label = document.createElement('span');
        label.className = 'agora-caret-label';
        label.textContent = peer.name;
        root.appendChild(label);
        return root;
      },
      {
        key: `agora-caret-${peer.clientId}`,
        side: 1,
      },
    );
    decorations.push(caretWidget);

    // 2) Faint, non-locking tint on the paragraph containing the remote caret
    try {
      const resolved = doc.resolve(clampedPos);
      if (resolved.depth >= 1) {
        const paraStart = resolved.before(1);
        const paraNode = resolved.node(1);
        if (paraNode && !tintedParagraphStarts.has(paraStart)) {
          tintedParagraphStarts.add(paraStart);
          decorations.push(
            Decoration.node(paraStart, paraStart + paraNode.nodeSize, {
              class: 'agora-remote-para',
              'data-agora-color': String(peer.colorIndex),
            }),
          );
        }
      }
    } catch {
      /* caret position out of bounds during transient edit; skip tint */
    }
  }

  return DecorationSet.create(doc, decorations);
}

/**
 * TipTap extension that renders remote co-authors' carets and a gentle
 * paragraph tint in the open chapter without ever locking any paragraph.
 */
export const AgoraPresenceExtension = Extension.create({
  name: 'agoraPresence',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: agoraPresencePluginKey,
        state: {
          init: () => ({ chapterKey: null as string | null, peers: [] as AgoraPeerPresence[] }),
          apply(tr, value) {
            const meta = tr.getMeta(agoraPresencePluginKey) as
              | { chapterKey: string | null; peers: AgoraPeerPresence[] }
              | undefined;
            return meta ?? value;
          },
        },
        props: {
          decorations(state) {
            const pluginState = agoraPresencePluginKey.getState(state);
            if (!pluginState) return DecorationSet.empty;
            return buildPresenceDecorations(state.doc, pluginState.chapterKey, pluginState.peers);
          },
        },
      }),
    ];
  },
});

/** Pushes updated peer presence into a live TipTap editor without touching undo history. */
export function updateEditorAgoraPresence(
  editor: Editor | null,
  chapterKey: string | null,
  peers: AgoraPeerPresence[],
): void {
  if (!editor || editor.isDestroyed) return;
  const tr = editor.state.tr.setMeta(agoraPresencePluginKey, { chapterKey, peers });
  tr.setMeta('addToHistory', false);
  editor.view.dispatch(tr);
}

/** Returns peers currently viewing or editing a specific chapter. */
export function peersInChapter(
  peers: readonly AgoraPeerPresence[],
  chapterKey: string | null | undefined,
): AgoraPeerPresence[] {
  if (!chapterKey) return [];
  return peers.filter((p) => p.chapterKey === chapterKey);
}

/**
 * Diffs two peer lists to emit calm join/leave presence notices:
 * "<Name> joined the circle" / "<Name> left the circle".
 */
export function diffPeerPresence(
  prev: readonly AgoraPeerPresence[],
  next: readonly AgoraPeerPresence[],
  t: (key: string, params?: Record<string, unknown>) => string,
): string[] {
  const prevByUser = new Map<string, AgoraPeerPresence>();
  for (const p of prev) prevByUser.set(p.userId, p);
  const nextByUser = new Map<string, AgoraPeerPresence>();
  for (const p of next) nextByUser.set(p.userId, p);

  const notices: string[] = [];
  for (const [uid, p] of nextByUser) {
    if (!prevByUser.has(uid)) {
      notices.push(t('agora.presenceJoined', { name: p.name }));
    }
  }
  for (const [uid, p] of prevByUser) {
    if (!nextByUser.has(uid)) {
      notices.push(t('agora.presenceLeft', { name: p.name }));
    }
  }
  return notices;
}

/**
 * Smoothly scrolls the active TipTap editor viewport to a remote writer's caret
 * offset without mutating document state or locking anything (Ask 7.3).
 */
export function scrollEditorToCaretOffset(
  editor: Editor | null,
  caretOffset: number | null,
): boolean {
  if (!editor || editor.isDestroyed) return false;
  try {
    const doc = editor.state.doc;
    const bookDoc = toBook(doc);
    const offset = typeof caretOffset === 'number' && caretOffset >= 0 ? caretOffset : 0;
    const pos = Math.max(1, Math.min(doc.content.size, textOffsetToPos(bookDoc, offset)));
    const domInfo = editor.view.domAtPos(pos);
    const target =
      domInfo.node instanceof Element ? domInfo.node : domInfo.node.parentElement;
    if (target && typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return true;
    }
  } catch {
    /* ignore out-of-range position during transient chapter switch */
  }
  return false;
}

/**
 * Extracts an active `@query` mention token ending at `cursorPos` inside a
 * comment/reply textarea, or null when the caret is not inside a mention token.
 */
export function extractAtMentionQuery(
  text: string,
  cursorPos: number,
): { start: number; end: number; query: string } | null {
  const pos = Math.max(0, Math.min(text.length, cursorPos));
  const before = text.slice(0, pos);
  const m = /(?:^|[\s([{"'])@([^\s@]{0,40})$/.exec(before);
  if (!m) return null;
  const query = m[1] ?? '';
  const start = pos - query.length - 1;
  return { start, end: pos, query };
}

/**
 * Filters active circle members for `@mention` autocomplete strictly within
 * the active member list and enforces the maximum mention cap.
 */
export function filterMentionMembers<T extends { userId: string; name: string; email: string }>(
  members: readonly T[],
  query: string,
  alreadyMentionedIds: readonly string[],
  maxMentions = 10,
): T[] {
  if (alreadyMentionedIds.length >= maxMentions) return [];
  const q = query.trim().toLowerCase();
  const chosen = new Set(alreadyMentionedIds);
  return members.filter((m) => {
    if (chosen.has(m.userId)) return false;
    if (!q) return true;
    return (
      m.name.toLowerCase().includes(q) ||
      m.email.toLowerCase().includes(q)
    );
  });
}

