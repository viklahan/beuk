import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import type { UiKey } from '../i18n/strings';
import { undoManager } from './insert';

/* BEUK:charpalette — the special-characters palette (V, 2026-12-02: writers asked for the characters they cannot type).
   The toolbar's Em dash tool is a split button: its main part inserts an em dash exactly as before (tools.ts), its
   small part opens the palette (CharPalette.tsx), which offers this module's characters.

   WHAT IT INSERTS: exactly the character clicked, nothing else. The book's rule holds ("Beuk changes format and look,
   never the writer's words"): no character is normalised, no neighbour is touched. A quote is inserted as shown
   ("forced"): the editor has no input rules (createEditor.ts), so nothing turns it into another quote as it lands.

   HOW: as typing does. ProseMirror's own insertText over the selection (a selection is replaced, as a typed key
   replaces it), with the marks a typed character would take (the stored marks, else the marks at the cursor), and as
   ONE step of the editor's own undo (the Yjs undo manager stops capturing on both sides, so typing just before or
   after never merges into it; insert.ts does the same for the toolbar's text edits).

   WHERE NOT: a generated page refuses the palette, as it refuses the toolbar's dialogs and Auto-Format (1.0's
   AUTO_TYPES); and a selection that is not in the text (a picture or a scene break selected: typing would replace it)
   inserts nothing, and says why. */

/** One character the palette offers: what it inserts, its name (the tooltip and the accessible name), and, for a
 *  character that cannot be seen (a space), the short label the palette draws in its place. */
export type CharItem = {
  ch: string;
  name: UiKey;
  /** the name's {letter} (an accented letter's base letter, as the case shown) */
  letter?: string;
  /** an invisible character's visible label */
  label?: UiKey;
};
/** An accented letter: its small and capital forms, each with its own name. */
export type LetterItem = { lower: CharItem; upper: CharItem };
export type GroupId = 'dashes' | 'marks' | 'quotes' | 'letters';
export type Group = { id: GroupId; title: UiKey; cols: number; items: CharItem[] };

const c = (ch: string, name: UiKey, label?: UiKey): CharItem => (label ? { ch, name, label } : { ch, name });

/** Dashes and spaces: the dashes and the ellipsis, then the four spaces a writer cannot type (their code points are
 *  written as escapes here, so the source shows which space is which). */
export const DASHES: CharItem[] = [
  c('–', 'cp.c.enDash'),
  c('—', 'tool.emDashTitle'),
  c('…', 'cp.c.ellipsis'),
  c('\u00A0', 'cp.c.nbsp', 'cp.lab.nbsp'),
  c('\u202F', 'cp.c.nnbsp', 'cp.lab.nnbsp'),
  c('\u2009', 'cp.c.thin', 'cp.lab.thin'),
  c('\u200A', 'cp.c.hair', 'cp.lab.hair'),
];
export const MARKS: CharItem[] = [
  c('§', 'cp.c.section'),
  c('¶', 'cp.c.pilcrow'),
  c('†', 'cp.c.dagger'),
  c('‡', 'cp.c.ddagger'),
  c('•', 'cp.c.bullet'),
  c('⁂', 'cp.c.asterism'),
  c('°', 'cp.c.degree'),
  c('×', 'cp.c.times'),
  c('±', 'cp.c.plusMinus'),
  c('©', 'cp.c.copyright'),
  c('®', 'cp.c.registered'),
  c('™', 'cp.c.trademark'),
  c('№', 'cp.c.numero'),
  c('′', 'cp.c.prime'),
  c('″', 'cp.c.dprime'),
];
/** In pairs, opening then closing, as the brief lists them: “ ” ‘ ’ « » ‹ › „ ‚ */
export const QUOTES: CharItem[] = [
  c('“', 'cp.c.ldq'),
  c('”', 'cp.c.rdq'),
  c('‘', 'cp.c.lsq'),
  c('’', 'cp.c.rsq'),
  c('«', 'cp.c.laquo'),
  c('»', 'cp.c.raquo'),
  c('‹', 'cp.c.lsaquo'),
  c('›', 'cp.c.rsaquo'),
  c('„', 'cp.c.bdquo'),
  c('‚', 'cp.c.sbquo'),
];

const L = (lower: string, upper: string, name: UiKey, base: string): LetterItem => ({
  lower: { ch: lower, name, letter: base },
  upper: { ch: upper, name, letter: base.toUpperCase() },
});
/** 24 letters, by their base letter: the accents of French, Spanish, Portuguese, Italian, German and the Nordic
 *  languages that an English keyboard does not type. The capitals are the Capitals switch's (ß's is ẞ, U+1E9E). */
export const LETTERS: LetterItem[] = [
  L('à', 'À', 'cp.l.grave', 'a'),
  L('á', 'Á', 'cp.l.acute', 'a'),
  L('â', 'Â', 'cp.l.circumflex', 'a'),
  L('ä', 'Ä', 'cp.l.diaeresis', 'a'),
  L('å', 'Å', 'cp.l.ring', 'a'),
  L('æ', 'Æ', 'cp.l.lig', 'ae'),
  L('ç', 'Ç', 'cp.l.cedilla', 'c'),
  L('è', 'È', 'cp.l.grave', 'e'),
  L('é', 'É', 'cp.l.acute', 'e'),
  L('ê', 'Ê', 'cp.l.circumflex', 'e'),
  L('ë', 'Ë', 'cp.l.diaeresis', 'e'),
  L('í', 'Í', 'cp.l.acute', 'i'),
  L('î', 'Î', 'cp.l.circumflex', 'i'),
  L('ï', 'Ï', 'cp.l.diaeresis', 'i'),
  L('ñ', 'Ñ', 'cp.l.tilde', 'n'),
  L('ó', 'Ó', 'cp.l.acute', 'o'),
  L('ô', 'Ô', 'cp.l.circumflex', 'o'),
  L('ö', 'Ö', 'cp.l.diaeresis', 'o'),
  L('ø', 'Ø', 'cp.l.stroke', 'o'),
  L('œ', 'Œ', 'cp.l.lig', 'oe'),
  L('ú', 'Ú', 'cp.l.acute', 'u'),
  L('û', 'Û', 'cp.l.circumflex', 'u'),
  L('ü', 'Ü', 'cp.l.diaeresis', 'u'),
  { lower: { ch: 'ß', name: 'cp.l.sharpS' }, upper: { ch: 'ẞ', name: 'cp.l.sharpSCap' } },
];

/** The groups in the palette's order. Columns: the dashes and spaces are four to a row (a space's label needs the
 *  room), the quotes four (each opening and closing pair on one row: “ ” ‘ ’ / « » ‹ › / „ ‚), the rest eight. */
export function groups(caps: boolean): Group[] {
  return [
    { id: 'dashes', title: 'cp.g.dashes', cols: 4, items: DASHES },
    { id: 'marks', title: 'cp.g.marks', cols: 8, items: MARKS },
    { id: 'quotes', title: 'cp.g.quotes', cols: 4, items: QUOTES },
    { id: 'letters', title: 'cp.g.letters', cols: 8, items: LETTERS.map((l) => (caps ? l.upper : l.lower)) },
  ];
}

/** Every character the palette offers, small and capital letters both, by the character. */
export const PALETTE: ReadonlyMap<string, CharItem> = new Map(
  [...DASHES, ...MARKS, ...QUOTES, ...LETTERS.flatMap((l) => [l.lower, l.upper])].map((it) => [it.ch, it]),
);

/* ---- recently used: per device ---- */

export const CHAR_RECENT_KEY = 'beuk.charRecent.v1';
export const RECENT_MAX = 8;

/** The characters this device used last, newest first: at most 8, only characters the palette offers (anything else
 *  stored there is ignored), never twice. Storage that cannot be read gives none. */
export function recentChars(): string[] {
  let v: unknown = null;
  try {
    const raw = globalThis.localStorage?.getItem(CHAR_RECENT_KEY);
    v = raw ? JSON.parse(raw) : null;
  } catch {
    v = null;
  }
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) if (typeof x === 'string' && PALETTE.has(x) && !out.includes(x) && out.length < RECENT_MAX) out.push(x);
  return out;
}

/** `ch` used now: first in the row, its older place dropped, the row kept to 8. Returns the new row (also when
 *  storage refuses it: the row is a convenience). */
export function noteRecent(ch: string): string[] {
  const next = [ch, ...recentChars().filter((x) => x !== ch)].slice(0, RECENT_MAX);
  try {
    globalThis.localStorage?.setItem(CHAR_RECENT_KEY, JSON.stringify(next));
  } catch {
    /* blocked or full: the row is a convenience */
  }
  return next;
}

/* ---- insertion ---- */

/** Whether the editor's selection stands in the text (where a typed character would go): a text selection whose two
 *  ends are in text blocks. A picture or a scene break selected, or the whole document, is not. */
export function takesText(editor: Editor): boolean {
  if (editor.isDestroyed || !editor.isEditable) return false;
  const sel = editor.state.selection;
  return sel instanceof TextSelection && sel.$from.parent.isTextblock && sel.$to.parent.isTextblock;
}

/** Insert `ch` as a typed character would land: over the selection, with the marks typing would give it, as one step
 *  of the editor's own undo. False (and nothing changed) where the selection is not in the text. */
export function insertChar(editor: Editor, ch: string): boolean {
  if (!takesText(editor)) return false;
  const { state } = editor;
  const { from, to } = state.selection;
  // ProseMirror's insertText with a range: the transaction's stored marks, else the marks at (or across) the range,
  // exactly what a typed key gets
  const tr = state.tr.insertText(ch, from, to).scrollIntoView();
  const um = undoManager(editor);
  um?.stopCapturing();
  editor.view.dispatch(tr);
  um?.stopCapturing();
  return true;
}

/** A character's code point as the tooltip shows it after its name ("U+00A0"). */
export const codePoint = (ch: string): string => 'U+' + (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, '0');
