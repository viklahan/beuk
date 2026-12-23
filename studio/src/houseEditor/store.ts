import type * as Y from 'yjs';
import { posToTextOffset, toText } from '@book/editor/index.js';
import { getMeta, setMeta } from '../book/hooks';
import type { Closure, State } from '../closure/index';
import { activeEditor } from '../editor/active';
import { toBook } from '../editor/bridge';
import type { Dismissal, Input, Kind, Knower, Learned, Person, Secret } from './rules';

/* What the writer told Beuk's own editor, kept with the book (meta.houseEditor, src/book/schema.ts): it follows the book to every device and
   needs no account. Read defensively, so an entry from elsewhere that makes no sense is left alone and not used. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec).filter((x) => str(x.id)) : []);
const KINDS: readonly string[] = ['secret', 'voice', 'opener', 'repeat', 'filter'] satisfies Kind[];

export type Told = { dismissed: Dismissal[]; secrets: Secret[] };

const learned = (v: unknown): Learned =>
  isRec(v) && str(v.sec) ? { sec: v.sec, ...(str(v.quote) ? { quote: v.quote, at: typeof v.at === 'number' ? v.at : 0 } : {}) } : null;

export function told(ydoc: Y.Doc): Told {
  const meta = getMeta(ydoc, 'meta') as Rec | undefined;
  const raw = isRec(meta?.houseEditor) ? meta.houseEditor : {};
  return {
    dismissed: list(raw.dismissed).filter((d) => KINDS.includes(d.kind as string) && typeof d.key === 'string') as unknown as Dismissal[],
    secrets: list(raw.secrets).map((s) => ({
      id: s.id as string,
      name: String(s.name ?? ''),
      words: Array.isArray(s.words) ? s.words.filter(str) : [],
      knowers: list(s.knowers).map((k): Knower => ({ id: k.id as string, who: String(k.who ?? ''), name: String(k.name ?? ''), learns: learned(k.learns) })),
    })),
  };
}

/** One change to what the book holds, against the book as it stands now. An emptied list, and then an emptied record,
 *  leaves the book as if it had never been. */
function change<K extends 'dismissed' | 'secrets'>(ydoc: Y.Doc, key: K, next: (now: Rec[]) => Rec[]): void {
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

export const dismiss = (ydoc: Y.Doc, d: Omit<Dismissal, 'id'>): void => change(ydoc, 'dismissed', (now) => [...now, { id: newId(), ...d }]);
export const bringBack = (ydoc: Y.Doc, id: string): void => change(ydoc, 'dismissed', (now) => now.filter((d) => d.id !== id));
export const saveSecret = (ydoc: Y.Doc, s: Secret): void =>
  change(ydoc, 'secrets', (now) => (now.some((x) => x.id === s.id) ? now.map((x) => (x.id === s.id ? { ...x, ...s } : x)) : [...now, { ...s }]) as Rec[]);
export const removeSecret = (ydoc: Y.Doc, id: string): void => change(ydoc, 'secrets', (now) => now.filter((s) => s.id !== id));

/** The book as the editor reads it: its body chapters, less the poems, and the Covenant's names. */
export function bookFor(c: Closure, state: State, secrets: Secret[]): Input {
  const a = c.api, lang = a.bookLang(), entries = a.bibleAllEntries();
  const names = (e: { name: string; aliases: string[] }): string[] => [e.name, ...(e.aliases ?? [])].filter(Boolean);
  const people: Person[] = entries.filter((e) => e.type === 'character' && e.name).map((e) => ({ id: e.id, name: e.name, names: names(e) }));
  return {
    sections: a.insBodySections(state.sections).filter((s) => !a.poemAlignOf(s)).map((s) => ({ id: String(s.id), label: a.sectionLabel(s), content: String(s.content ?? '') })),
    lang, people, names: entries.flatMap(names), secrets, stop: a.insStopSet(lang),
  };
}

/** The words selected in the open chapter, as the place where someone learns a secret; null when none are. */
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
