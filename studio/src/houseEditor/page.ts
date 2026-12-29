import type { Editor } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';
import type * as Y from 'yjs';
import { sectionByKey, sectionKeys, textOffsetToPos, toText } from '@book/editor/index.js';
import { activeEditor, activeEditorSectionId } from '../editor/active';
import { toBook } from '../editor/bridge';
import { applyTextEdit, editorText } from '../editor/insert';
import { chapterText } from '../findreplace/book';
import { applyEdits, readDoc } from '../findreplace/match';
import type { Flag } from './rules';

/* The editor and the page: where a finding stands now, the words lit up, and the one-press fix.

   She reads once, and the writer changes the book while going through what she found. So a finding is held by its words
   (`raw`, exactly as they stood) and looked for again each time it is shown or fixed: the place nearest to where it was. */

export type Place = { sec: string; s: number; raw: string };
/** A finding as it waits in the panel. `lit`: the part of the words to light up; `fix`: what one press would do. */
export type Item = { flag: Flag; at: Place; first?: Place; lit: [number, number]; fix: Fix | null };
/** A change to the words of a finding: [from, to) of `raw` becomes `to`. */
export type Fix = { how: 'out' | 'word' | 'cut'; from: number; to: number; text: string };

const straight = (s: string): string => s.replace(/\u2019/g, "'");

/* ---- the fixes ---- */

const WHOLE: Record<string, string> = { "can't": 'cannot', "won't": 'will not', "shan't": 'shall not' };
const TAIL: [RegExp, string][] = [
  [/^(\p{L}+)n't$/iu, ' not'],
  [/^(i)'m$/iu, ' am'],
  [/^(you|we|they)'re$/iu, ' are'],
  [/^(\p{L}+)'ve$/iu, ' have'],
  [/^(\p{L}+)'ll$/iu, ' will'],
];

/** A shortened word written in full, or null where the full form is not certain ("he's", "he'd", "ain't"). */
export function inFull(word: string): string | null {
  const w = straight(word);
  const low = w.toLowerCase();
  if (low === "ain't") return null;
  const known = WHOLE[low];
  if (known) return /^\p{Lu}/u.test(w) ? known[0]!.toUpperCase() + known.slice(1) : known;
  for (const [re, end] of TAIL) {
    const m = re.exec(w);
    if (m) return m[1] + end;
  }
  return null;
}

/** For a speaker who does not shorten words: the one shortened word in the passage and its full form. Nothing where the
 *  full form would not read ("Don't you?" is not "Do not you?"), or where there is more than one. */
function wordFix(raw: string): Fix | null {
  const text = straight(raw);
  const all = [...text.matchAll(/\p{L}+'\p{L}+(?:'\p{L}+)*/gu)].filter((m) => /(?:n't|'(?:m|re|ll|ve|d|s))$/i.test(m[0]));
  if (all.length !== 1) return null;
  const m = all[0]!, from = m.index!, to = from + m[0].length;
  const full = inFull(m[0]);
  if (!full) return null;
  const after = text.slice(to);
  if (/^\s+(?:i|you|he|she|it|we|they|there)\b/i.test(after) || /^[^.!\u2026]*\?/.test(after)) return null;
  return { how: 'word', from, to, text: full };
}

/** A bracketed note, with the one space beside it that would be left doubled. */
function outFix(chapter: string, s: number, raw: string): Fix {
  const before = chapter[s - 1], after = chapter[s + raw.length];
  const opens = before === undefined || /\s/.test(before);
  if (after === ' ' && opens) return { how: 'out', from: 0, to: raw.length + 1, text: '' };
  if (before === ' ' && (after === undefined || !/[\p{L}\p{N}]/u.test(after))) return { how: 'out', from: -1, to: raw.length, text: '' };
  return { how: 'out', from: 0, to: raw.length, text: '' };
}

/** A finding made ready for the panel, against the chapter text she read. */
export function itemOf(flag: Flag, chapterOf: (sec: string) => string): Item {
  const text = chapterOf(flag.sec);
  let s = flag.s, raw = text.slice(flag.s, flag.e), fix: Fix | null = null;
  let lit: [number, number] = [0, raw.length];
  if (flag.cut && text.slice(flag.cut.from, flag.cut.to) === flag.cut.original) {
    s = flag.cut.from;
    raw = flag.cut.original;
    lit = [0, raw.length];
    fix = { how: 'cut', from: 0, to: raw.length, text: flag.cut.replacement };
  } else if (flag.kind === 'leftover' && flag.facts.how === 'bracket') fix = outFix(text, s, raw);
  else if (flag.kind === 'voice' || flag.kind === 'filter') {
    // the word she means, not the whole passage it stands in
    const word = straight(flag.kind === 'voice' ? String(flag.facts.words).split(', ')[0]! : String(flag.facts.verb));
    const m = new RegExp('(?<![\\p{L}\'])' + word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?!\\p{L})', 'iu').exec(straight(raw));
    if (m) lit = [m.index, m.index + word.length];
    if (flag.kind === 'voice' && flag.facts.habit === 'full') fix = wordFix(raw);
  }
  const f = flag.first;
  return { flag, at: { sec: flag.sec, s, raw }, lit, fix, ...(f ? { first: { sec: f.sec, s: f.s, raw: chapterOf(f.sec).slice(f.s, f.e) } } : {}) };
}

/* ---- where it stands now ---- */

/** The offset of `p`'s words in `text`, nearest to where they were; -1 when they are gone. */
export function whereIn(text: string, p: Place): number {
  if (!p.raw) return -1;
  let best = -1;
  for (let i = text.indexOf(p.raw); i >= 0; i = text.indexOf(p.raw, i + 1)) {
    if (best >= 0 && Math.abs(i - p.s) >= Math.abs(best - p.s)) break;
    best = i;
  }
  return best;
}

const keyOf = (ydoc: Y.Doc, sec: string): string | null => sectionKeys(ydoc).find((k) => (sectionByKey(ydoc, k) as Y.Map<unknown> | undefined)?.get('id') === sec) ?? null;

/** Whether the words still stand in the book. */
export function stands(ydoc: Y.Doc, p: Place): boolean {
  const key = keyOf(ydoc, p.sec);
  const text = key === null ? null : (activeEditorSectionId() === p.sec ? editorText(activeEditor()!.editor).text : chapterText(ydoc, key));
  return text !== null && whereIn(text, p) >= 0;
}

/* ---- the light ---- */

const LIT = new PluginKey<DecorationSet>('beukHouseEditorLit');
let litEditor: Editor | null = null;

function plugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: LIT,
    state: {
      init: () => DecorationSet.empty,
      apply: (tr, old) => (tr.getMeta(LIT) as DecorationSet | undefined) ?? old.map(tr.mapping, tr.doc),
    },
    props: { decorations: (s) => LIT.getState(s) },
  });
}

export function unlight(): void {
  const ed = litEditor;
  litEditor = null;
  if (ed && !ed.isDestroyed && LIT.getState(ed.state)) ed.unregisterPlugin(LIT);
}

/** Light up `part` of the words on the page and bring them into view. Nothing is selected and the focus stays where it
 *  is. The chapter is opened by the caller; its editor may take a few frames. Returns a way to call it off. */
export function light(p: Place, part: [number, number]): () => void {
  let off = false, tries = 0;
  const go = () => {
    if (off) return;
    const a = activeEditor();
    if (!a || activeEditorSectionId() !== p.sec) {
      if (++tries < 120) requestAnimationFrame(go);
      return;
    }
    const ed = a.editor, doc = toBook(ed.state.doc), i = whereIn(toText(doc), p);
    if (litEditor !== ed) unlight();
    if (i < 0) return;
    const from = textOffsetToPos(doc, i + part[0]), to = textOffsetToPos(doc, i + part[1]);
    if (to <= from) return;
    if (!LIT.getState(ed.state)) ed.registerPlugin(plugin());
    litEditor = ed;
    ed.view.dispatch(ed.state.tr.setMeta(LIT, DecorationSet.create(ed.state.doc, [Decoration.inline(from, to, { class: 'ared-lit' })])).setMeta('addToHistory', false));
    ed.view.dom.querySelector('.ared-lit')?.scrollIntoView({ block: 'center' });
  };
  requestAnimationFrame(go);
  return () => {
    off = true;
  };
}

/** Put the caret at the start of the lit words, in the page, for the writer to change them. */
export function writeAt(p: Place): void {
  const a = activeEditor();
  if (!a || activeEditorSectionId() !== p.sec) return;
  const doc = toBook(a.editor.state.doc), i = whereIn(toText(doc), p);
  if (i >= 0) a.editor.commands.setTextSelection(textOffsetToPos(doc, i));
  a.editor.view.focus();
}

/* ---- the press ---- */

/** Make the fix in the open chapter, as one step of the page's own undo. Null when the words have changed or the fix
 *  cannot be made safely: nothing is written then. `undo` puts the chapter back, unless it has changed since. */
export function applyFix(p: Place, fix: Fix): { changed: boolean; undo: () => boolean } | null {
  const a = activeEditor();
  if (!a || activeEditorSectionId() !== p.sec) return null;
  const ed = a.editor, before = editorText(ed), text = before.text, i = whereIn(text, p);
  if (i < 0) return null;
  const s = i + fix.from, e = i + fix.to;
  if (s < 0 || e > text.length) return null;
  let next: string | null;
  const alone = fix.how === 'out' && (i === 0 || text.slice(0, i).endsWith('\n\n')) && /^(?:\n\n|\s*$)/.test(text.slice(i + p.raw.length));
  if (alone) {
    // the note is a paragraph of its own: the paragraph goes, not only its words
    const rest = text.slice(i + p.raw.length).replace(/^\n+/, '');
    next = rest ? text.slice(0, i) + rest : text.slice(0, i).replace(/\n+$/, '');
  } else {
    const r = readDoc(toBook(ed.state.doc) as never, text);
    next = r ? applyEdits(r, [{ start: s, end: e, to: fix.text }]) : null;
  }
  if (next === null) return null;
  const at = Math.min(next.length, alone ? i : s + fix.text.length);
  applyTextEdit(ed, { text: next, start: at, end: at });
  const after = editorText(ed).text;
  return {
    changed: after !== text, // Suggest mode keeps the words and holds the change for the writer's Accept
    undo: () => {
      if (ed.isDestroyed || editorText(ed).text !== after) return false;
      applyTextEdit(ed, before);
      return true;
    },
  };
}
