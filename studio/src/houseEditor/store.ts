import type * as Y from 'yjs';
import { posToTextOffset, toText } from '@book/editor/index.js';
import { getMeta, setMeta } from '../book/hooks';
import type { Closure, State } from '../closure/index';
import { activeEditor } from '../editor/active';
import { toBook } from '../editor/bridge';
import { bookFor, isRec, list, readDismissal, str, toldFrom, type Rec, type Told } from './marks';
import type { Dismissal, Gone, Injury, Kind, Reason, Secret, TrackedObject, VoiceNote } from './rules';

export { bookFor, type Told };

/* What the writer told Beuk's own editor, kept with the book (meta.houseEditor, src/book/schema.ts): it follows the book to every device and
   needs no account. What it means is read in marks.ts. */

/** 1.3 "In all my books": device-local dismissals stored under this key, for craft kinds not tied to one book's cast. */
export const ALWAYS_KEY = 'beuk.houseEditor.always.v1';
export const ALWAYS_KINDS: readonly Kind[] = ['repeat', 'opener', 'filter', 'beat'];

export function told(ydoc: Y.Doc): Told {
  return toldFrom((getMeta(ydoc, 'meta') as Rec | undefined)?.houseEditor);
}

type StoreKey = 'dismissed' | 'secrets' | 'voiceNotes' | 'injuries' | 'objects' | 'gone';

/** One change to what the book holds, against the book as it stands now. An emptied list, and then an emptied record,
 *  leaves the book as if it had never been. */
function change(ydoc: Y.Doc, key: StoreKey, next: (now: Rec[]) => Rec[]): void {
  const meta = { ...((getMeta(ydoc, 'meta') ?? {}) as Rec) };
  const mine: Rec = isRec(meta.houseEditor) ? { ...meta.houseEditor } : {};
  const out = next(Array.isArray(mine[key]) ? (mine[key] as Rec[]) : []);
  if (out.length) mine[key] = out;
  else delete mine[key];
  if (Object.keys(mine).length) meta.houseEditor = mine;
  else delete meta.houseEditor;
  setMeta(ydoc, 'meta', meta as never);
}

export const newId = (): string => 'a' + crypto.randomUUID().replace(/-/g, '').slice(0, 12);

export function dismiss(ydoc: Y.Doc, d: Omit<Dismissal, 'id'>): string {
  const id = newId();
  change(ydoc, 'dismissed', (now) => [...now, { id, ...d }]);
  return id;
}
export const setDismissReason = (ydoc: Y.Doc, id: string, reason: Reason): void =>
  change(ydoc, 'dismissed', (now) => now.map((d) => (d.id === id ? { ...d, reason } : d)));
export const bringBack = (ydoc: Y.Doc, id: string): void => change(ydoc, 'dismissed', (now) => now.filter((d) => d.id !== id));

export const saveSecret = (ydoc: Y.Doc, s: Secret): void =>
  change(ydoc, 'secrets', (now) => (now.some((x) => x.id === s.id) ? now.map((x) => (x.id === s.id ? { ...x, ...s } : x)) : [...now, { ...s }]) as Rec[]);
export const removeSecret = (ydoc: Y.Doc, id: string): void => change(ydoc, 'secrets', (now) => now.filter((s) => s.id !== id));

export const saveVoiceNote = (ydoc: Y.Doc, v: VoiceNote): void =>
  change(ydoc, 'voiceNotes', (now) => (now.some((x) => x.id === v.id) ? now.map((x) => (x.id === v.id ? { ...x, ...v } : x)) : [...now, { ...v }]) as Rec[]);
export const removeVoiceNote = (ydoc: Y.Doc, id: string): void => change(ydoc, 'voiceNotes', (now) => now.filter((v) => v.id !== id));

export const saveInjury = (ydoc: Y.Doc, inj: Injury): void =>
  change(ydoc, 'injuries', (now) => (now.some((x) => x.id === inj.id) ? now.map((x) => (x.id === inj.id ? { ...x, ...inj } : x)) : [...now, { ...inj }]) as Rec[]);
export const removeInjury = (ydoc: Y.Doc, id: string): void => change(ydoc, 'injuries', (now) => now.filter((x) => x.id !== id));

export const saveObject = (ydoc: Y.Doc, obj: TrackedObject): void =>
  change(ydoc, 'objects', (now) => (now.some((x) => x.id === obj.id) ? now.map((x) => (x.id === obj.id ? { ...x, ...obj } : x)) : [...now, { ...obj }]) as Rec[]);
export const removeObject = (ydoc: Y.Doc, id: string): void => change(ydoc, 'objects', (now) => now.filter((x) => x.id !== id));

export const saveGone = (ydoc: Y.Doc, g: Gone): void =>
  change(ydoc, 'gone', (now) => (now.some((x) => x.id === g.id) ? now.map((x) => (x.id === g.id ? { ...x, ...g } : x)) : [...now, { ...g }]) as Rec[]);
export const removeGone = (ydoc: Y.Doc, id: string): void => change(ydoc, 'gone', (now) => now.filter((x) => x.id !== id));

/* ---- 1.3 "In all my books, on this device" (localStorage, read defensively) ---- */

export function alwaysDismissed(): Dismissal[] {
  try {
    const raw = localStorage.getItem(ALWAYS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return list(parsed)
      .map((d) => readDismissal(d, ALWAYS_KINDS))
      .filter((x): x is Dismissal => x !== null && x.sec === undefined);
  } catch {
    return [];
  }
}

function writeAlways(items: Dismissal[]): void {
  try {
    if (items.length) localStorage.setItem(ALWAYS_KEY, JSON.stringify(items));
    else localStorage.removeItem(ALWAYS_KEY);
  } catch {
    /* private/blocked storage */
  }
}

export function dismissAlways(d: Omit<Dismissal, 'id' | 'sec' | 'quote'>): string | null {
  if (!ALWAYS_KINDS.includes(d.kind)) return null;
  const id = newId();
  const cur = alwaysDismissed();
  const next: Dismissal = { id, kind: d.kind, key: d.key, ...(d.reason ? { reason: d.reason } : {}), ...(d.basis ? { basis: d.basis } : {}), ...(d.at ? { at: d.at } : {}) };
  writeAlways([...cur, next]);
  return id;
}

export function setAlwaysReason(id: string, reason: Reason): void {
  const cur = alwaysDismissed();
  if (!cur.some((d) => d.id === id)) return;
  writeAlways(cur.map((d) => (d.id === id ? { ...d, reason } : d)));
}

export function bringBackAlways(id: string): void {
  const cur = alwaysDismissed();
  writeAlways(cur.filter((d) => d.id !== id));
}

/* ---- 1.10 Scene pacing table ---- */

export type SceneCountRow = {
  secId: string;
  label: string;
  at: number;
  title?: string;
  words: number;
  dialogue: number;
  share: number;
  tags: string[];
};

/** 1.10 Pacing counts: each scene's words, dialogue share (insDialogueText) and scene-card tags matched by `at`. */
export function sceneCounts(c: Closure, state: State): SceneCountRow[] {
  const a = c.api;
  const lang = a.bookLang();
  const brk = a.SCENE_BREAK_BLOCK_RE;
  const rows: SceneCountRow[] = [];
  for (const s of a.insBodySections(state.sections).filter((x) => !a.poemAlignOf(x))) {
    const content = String(s.content ?? '');
    if (!content.trim()) continue;
    const blocks = content.split(/\n\s*\n/);
    const parts: string[][] = [[]];
    for (const b of blocks) {
      if (brk.test(b.trim())) parts.push([]);
      else parts[parts.length - 1]!.push(b);
    }
    const cards = Array.isArray(s.sceneCards) ? (s.sceneCards as { at?: number; title?: string; tags?: string[] }[]) : [];
    const label = a.sectionLabel(s);
    const secId = String(s.id);
    parts.forEach((arr, at) => {
      const text = arr.join('\n\n');
      const d = a.insDialogueText(text, lang);
      const card = cards.find((x) => x && x.at === at);
      const tags = Array.isArray(card?.tags) ? card!.tags.filter(str) : [];
      rows.push({
        secId,
        label: parts.length > 1 ? `${label} · ${at + 1}` : label,
        at,
        ...(card?.title ? { title: card.title } : {}),
        words: d.total,
        dialogue: d.dialogue,
        share: d.share,
        tags,
      });
    });
  }
  return rows;
}

/** The words selected in the open chapter, as the place where someone learns a secret or a mark starts; null when none are. */
export function selectedPlace(state: State): { sec: string; quote: string; at: number } | null {
  const ed = activeEditor();
  if (!ed) return null;
  const { from, to } = ed.editor.state.selection;
  const sec = state.sections[ed.section];
  if (from === to || !sec) return null;
  const doc = toBook(ed.editor.state.doc), s = posToTextOffset(doc, from);
  const raw = toText(doc).slice(s, posToTextOffset(doc, to)), quote = raw.trim().slice(0, 300);
  return quote ? { sec: String(sec.id), quote, at: s + raw.length - raw.trimStart().length } : null;
}
