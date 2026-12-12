import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey, type EditorState } from '@tiptap/pm/state';
import type { Node as PMNode } from '@tiptap/pm/model';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type * as Y from 'yjs';
import { escKey } from '@book/editor/index.js';

/* BEUK:poemmode — Poem Mode: a chapter the writer has marked as a poem.

   THE TEXT IS THE SOURCE OF TRUTH. Poem Mode is optional fields on the
   section (docs/book-format.md), each stored only when it differs from its
   default:
   - mode "verse" (absent, or anything else, reads as prose);
   - verseAlign "left" or "right" (absent reads as centred);
   - stanzaGap "tight" or "airy" (absent reads as standard);
   - stanzaKeep false (absent reads as true: print and Word keep a stanza
     whole on its page);
   - poemBg "parchment", "moonlight", "blossom", "sage", "dusk" or "linen":
     the poem's page, a light paper colour drawn by the stylesheet, never a
     picture (absent reads as the book's plain page).
   Nothing here ever writes the chapter's text: switching the mode on, off or
   on again, or any of the strip's choices, changes those keys and nothing
   else, in one transaction, so the stored text is the same characters before
   and after (test/poem-mode.test.tsx reads it). Switching the mode off keeps
   the other keys, so the writer's choices are remembered.

   The typing model is the editor's own (behaviour.ts): Enter is a new line
   of the same block, a blank line starts a new block. In prose a single new
   line prints as a space; in a poem it prints as a line, and a block is a
   stanza. So Poem Mode needs no typing model of its own. The one key that
   differs is Shift-Enter: in prose it writes the book's mark of a line
   break the page keeps (a backslash before the new line); in a poem every
   new line is kept already, so it writes the plain new line (as it does in
   a heading, a list or a quotation), and no backslash can reach the poem's
   page. A mark already in the text (typed while the chapter was prose) is
   read as the end of its line and never printed (client/index.html,
   poemSeg). Tab and Shift-Tab in a poem put four spaces at the start of the
   line, or take up to four away (behaviour.ts): the writer's own spaces,
   which every surface keeps (a verse line's leading spaces are its indent).

   The starter lines of an empty poem are a DECORATION of the editor's view
   (a class and a data attribute on the one empty paragraph; the words are
   drawn by the stylesheet). They are not in the document, so nothing that
   reads the book can see them: not the stored text, not a count, not the
   preview, not an export. One character typed and the document is no
   longer empty, so they are gone.

   The strip's count of lines and stanzas (measurePoemCadence) reads the text
   and writes nothing. Its syllable figure is an estimate for words in Latin
   letters only (a vowel-group count, English rules of thumb); for a line in
   any other script it is not shown. */

export type PoemAlign = 'center' | 'left' | 'right';
export type PoemGap = 'tight' | 'normal' | 'airy';
export const POEM_BGS = ['parchment', 'moonlight', 'blossom', 'sage', 'dusk', 'linen'] as const;
export type PoemBgId = (typeof POEM_BGS)[number];
export type PoemBg = '' | PoemBgId;
export type PoemState = { on: boolean; ghost: string };

export type PoemCadence = {
  lines: number;
  stanzas: number;
  activeLine: number;
  activeSyllables: number;
  showSyllables: boolean;
};

/** Poem Mode belongs to a body chapter (where the chapter's own switches show: EditorMeta), never to a Part and
 *  never to front or back matter. `kind` and `type` as 1.0's normalizeSection holds them (no kind is "body", no type
 *  is "chapter"). */
export function poemCan(section: Y.Map<unknown> | null): boolean {
  if (!section) return false;
  return (section.get(escKey('kind')) || 'body') === 'body' && (section.get(escKey('type')) || 'chapter') !== 'part';
}
/** The chapter is a poem: its mode is "verse" (and it is a chapter that can be one). */
export function poemOn(section: Y.Map<unknown> | null): boolean {
  return poemCan(section) && section!.get(escKey('mode')) === 'verse';
}
/** How the poem's lines are set: "left" or "right" when stored so; anything else, or nothing, is centred. */
export function poemAlign(section: Y.Map<unknown> | null): PoemAlign {
  const v = section ? section.get(escKey('verseAlign')) : undefined;
  return v === 'left' || v === 'right' ? v : 'center';
}
/** Vertical rhythm between stanzas: "tight" or "airy" when stored so; anything else is standard ("normal"). */
export function poemGap(section: Y.Map<unknown> | null): PoemGap {
  const v = section ? section.get(escKey('stanzaGap')) : undefined;
  return v === 'tight' || v === 'airy' ? v : 'normal';
}
/** Whether print & Word keep each stanza intact across page breaks (default true; stored only when false). */
export function poemKeep(section: Y.Map<unknown> | null): boolean {
  return !(section && section.get(escKey('stanzaKeep')) === false);
}
/** Atmospheric light page background theme for the poem (absent / "" is plain paper). */
export function poemBg(section: Y.Map<unknown> | null): PoemBg {
  const v = section ? section.get(escKey('poemBg')) : undefined;
  return typeof v === 'string' && (POEM_BGS as readonly string[]).includes(v) ? (v as PoemBgId) : '';
}

/** Switch Poem Mode on or off: the section's `mode` key, in one transaction. Off removes the key; the writer's
 *  alignment, spacing, keep-together and background choices stay remembered. The text is never touched. */
export function setPoemOn(ydoc: Y.Doc, section: Y.Map<unknown>, on: boolean): void {
  if (!poemCan(section)) return;
  ydoc.transact(() => {
    if (on) section.set(escKey('mode'), 'verse');
    else section.delete(escKey('mode'));
  });
}
/** Choose how the lines are set: "left" or "right" is stored, centred is the absence of the key. One transaction. */
export function setPoemAlign(ydoc: Y.Doc, section: Y.Map<unknown>, align: PoemAlign): void {
  if (!poemCan(section)) return;
  ydoc.transact(() => {
    if (align === 'left' || align === 'right') section.set(escKey('verseAlign'), align);
    else section.delete(escKey('verseAlign'));
  });
}
/** Choose stanza spacing: "tight" or "airy" is stored, "normal" removes the key. One transaction. */
export function setPoemGap(ydoc: Y.Doc, section: Y.Map<unknown>, gap: PoemGap): void {
  if (!poemCan(section)) return;
  ydoc.transact(() => {
    if (gap === 'tight' || gap === 'airy') section.set(escKey('stanzaGap'), gap);
    else section.delete(escKey('stanzaGap'));
  });
}
/** Choose whether print/Word keeps stanzas together: false is stored, true removes the key. One transaction. */
export function setPoemKeep(ydoc: Y.Doc, section: Y.Map<unknown>, keep: boolean): void {
  if (!poemCan(section)) return;
  ydoc.transact(() => {
    if (keep) section.delete(escKey('stanzaKeep'));
    else section.set(escKey('stanzaKeep'), false);
  });
}
/** Choose the poem's archival light page background theme ("" removes the key for plain paper). One transaction. */
export function setPoemBg(ydoc: Y.Doc, section: Y.Map<unknown>, bg: PoemBg): void {
  if (!poemCan(section)) return;
  ydoc.transact(() => {
    if (bg && (POEM_BGS as readonly string[]).includes(bg)) section.set(escKey('poemBg'), bg);
    else section.delete(escKey('poemBg'));
  });
}

/* ---- live line, stanza & syllable cadence ---- */

const LATIN_RE = /[A-Za-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF]/;
const VOWEL_GROUP_RE = /[aeiouyàáâãäåæèéêëìíîïòóôõöøùúûüýÿ]+/gi;

/** Deterministic syllable estimate for a single Latin-script word. */
function wordSyllables(raw: string): number {
  const w = raw.toLowerCase().replace(/[^a-z\u00C0-\u00D6\u00D8-\u00F6\u00F8-\u00FF']/g, '').replace(/'/g, '');
  if (!w) return 0;
  if (w.length <= 3) return 1;
  let s = w;
  const endsWithLe = /[^aeiouy]le$/.test(s);
  if (/(?:[^laeiouy]es|[^td]ed|[^laeiouy]e)$/.test(s) && !endsWithLe) {
    s = s.replace(/(?:es|ed|e)$/, '');
  }
  s = s.replace(/^y/, '');
  const groups = s.match(VOWEL_GROUP_RE);
  return Math.max(1, groups ? groups.length : 1);
}

/** Estimate total syllables on one verse line (ignoring inline markdown marks and footnote markers). */
export function countLineSyllables(line: string): number {
  const clean = line
    .replace(/\[\^[^\]\s]+\]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[*_`~|]/g, '');
  const words = clean.split(/[\s—–-]+/).filter(Boolean);
  let total = 0;
  for (const w of words) total += wordSyllables(w);
  return total;
}

const NON_VERSE_LINE_RE = /^(?:\[\^[^\]\s]+\]:|!\[[^\]]*\]\(img:|:::(?:\s|$)|\*\*\*$)/;

/** Measure live line count, stanza count, and the active line's number & syllable count from chapter text + caret offset. */
export function measurePoemCadence(text: string, caretOffset: number): PoemCadence {
  const raw = String(text || '').replace(/\r\n?/g, '\n');
  if (!raw.trim()) return { lines: 0, stanzas: 0, activeLine: 0, activeSyllables: 0, showSyllables: false };
  const rawLines = raw.split('\n');
  const clampedCaret = Math.max(0, Math.min(caretOffset, raw.length));
  let offset = 0;
  let lines = 0;
  let stanzas = 0;
  let inStanza = false;
  let activeLine = 0;
  let activeText = '';
  for (let i = 0; i < rawLines.length; i++) {
    const l = rawLines[i]!;
    const lineEnd = offset + l.length;
    const isCaretHere = clampedCaret >= offset && clampedCaret <= lineEnd;
    const trimmed = l.trim();
    if (!trimmed) {
      inStanza = false;
    } else if (!NON_VERSE_LINE_RE.test(trimmed)) {
      if (!inStanza) {
        stanzas++;
        inStanza = true;
      }
      lines++;
      if (isCaretHere) {
        activeLine = lines;
        activeText = l;
      }
    }
    offset = lineEnd + 1;
  }
  const showSyllables = activeLine > 0 && LATIN_RE.test(activeText);
  return {
    lines,
    stanzas,
    activeLine,
    activeSyllables: showSyllables ? countLineSyllables(activeText) : 0,
    showSyllables,
  };
}

/* ---- the editor's side ---- */

export const poemKey = new PluginKey<PoemState>('beukPoem');
const OFF: PoemState = { on: false, ghost: '' };

/** A chapter with no text at all: one empty paragraph (what an empty section opens as). */
export function emptyDoc(doc: PMNode): boolean {
  const first = doc.firstChild;
  return doc.childCount === 1 && !!first && first.type.name === 'paragraph' && first.content.size === 0;
}

/** Whether the editor holds a poem (the plugin's state; false for an editor without the plugin). */
export function poemState(state: EditorState): PoemState {
  return poemKey.getState(state) ?? OFF;
}

/** Whether the starter lines are showing: Poem Mode on, words to show, and no text at all. */
export function ghostShown(state: EditorState): boolean {
  const p = poemState(state);
  return p.on && !!p.ghost && emptyDoc(state.doc);
}

export function poemPlugin(): Plugin {
  return new Plugin<PoemState>({
    key: poemKey,
    state: {
      init: () => OFF,
      apply(tr, value) {
        const meta = tr.getMeta(poemKey) as PoemState | undefined;
        return meta ? { on: !!meta.on, ghost: String(meta.ghost || '') } : value;
      },
    },
    props: {
      decorations(state) {
        if (!ghostShown(state)) return null;
        const ghost = poemState(state).ghost;
        return DecorationSet.create(state.doc, [Decoration.node(0, state.doc.firstChild!.nodeSize, { class: 'ms-poem-ghost', 'data-ghost': ghost })]);
      },
      // what a screen reader is told an empty field is for (the lines are drawn by the stylesheet, which it may not read)
      attributes(state): Record<string, string> {
        return ghostShown(state) ? { 'aria-placeholder': poemState(state).ghost.replace(/\n/g, ' ') } : {};
      },
    },
  });
}

/** Tell the editor whether its chapter is a poem, and the starter lines to show while it is empty. A view-only
 *  transaction: the document is not changed, so nothing is written to the book. */
export function setEditorPoem(editor: Editor, next: PoemState): void {
  if (editor.isDestroyed) return;
  const cur = poemState(editor.state);
  if (cur.on === next.on && cur.ghost === next.ghost) return;
  editor.view.dispatch(editor.state.tr.setMeta(poemKey, next).setMeta('addToHistory', false));
}
