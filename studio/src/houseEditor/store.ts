import type * as Y from 'yjs';
import { posToTextOffset, toText } from '@book/editor/index.js';
import { getMeta, setMeta } from '../book/hooks';
import type { Closure, State } from '../closure/index';
import { activeEditor } from '../editor/active';
import { toBook } from '../editor/bridge';
import { shortHash } from './continuity';
import {
  BODY_PARTS,
  KINDS,
  type Basis,
  type BodyPart,
  type CovenantRef,
  type Dismissal,
  type Gone,
  type Injury,
  type Input,
  type Kind,
  type Knower,
  type Learned,
  type Person,
  type Place,
  type Reason,
  type Secret,
  type TrackedObject,
  type VoiceNote,
} from './rules';

/* What the writer told Beuk's own editor, kept with the book (meta.houseEditor, src/book/schema.ts): it follows the book to every device and
   needs no account. Read defensively, so an entry from elsewhere that makes no sense is left alone and not used. */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec).filter((x) => str(x.id)) : []);
const KIND_LIST: readonly string[] = KINDS;
const REASONS: readonly string[] = ['meant', 'voice', 'fixed'] satisfies Reason[];
const PART_LIST: readonly string[] = BODY_PARTS;
const SHORTENS = new Set(['always', 'never', 'none']);

/** 1.3 "In all my books": device-local dismissals stored under this key, for craft kinds not tied to one book's cast. */
export const ALWAYS_KEY = 'beuk.houseEditor.always.v1';
export const ALWAYS_KINDS: readonly Kind[] = ['repeat', 'opener', 'filter', 'beat'];

export type Told = {
  dismissed: Dismissal[];
  secrets: Secret[];
  voiceNotes?: VoiceNote[];
  injuries?: Injury[];
  objects?: TrackedObject[];
  gone?: Gone[];
};

const place = (v: unknown): Place =>
  isRec(v) && str(v.sec) ? { sec: v.sec, ...(str(v.quote) ? { quote: v.quote, at: typeof v.at === 'number' ? v.at : 0 } : {}) } : null;

const readBasis = (v: unknown): Basis | undefined => {
  if (!isRec(v) || !str(v.rule)) return undefined;
  const covenant: CovenantRef[] = Array.isArray(v.covenant)
    ? v.covenant
        .filter(isRec)
        .filter((x) => str(x.id) && str(x.hash))
        .map((x) => ({ id: x.id as string, ...(str(x.name) ? { name: x.name as string } : {}), hash: x.hash as string }))
    : [];
  return {
    rule: v.rule,
    ...(covenant.length ? { covenant } : {}),
    ...(str(v.model) ? { model: v.model } : {}),
  };
};

const readDismissal = (d: Rec, allowedKinds: readonly string[]): Dismissal | null => {
  if (!allowedKinds.includes(d.kind as string) || typeof d.key !== 'string') return null;
  const out: Dismissal = { id: d.id as string, kind: d.kind as Kind, key: d.key };
  if (str(d.sec)) out.sec = d.sec;
  if (typeof d.quote === 'string') out.quote = d.quote;
  if (typeof d.reason === 'string' && REASONS.includes(d.reason)) out.reason = d.reason as Reason;
  const b = readBasis(d.basis);
  if (b) out.basis = b;
  if (str(d.at)) out.at = d.at;
  return out;
};

export function told(ydoc: Y.Doc): Told {
  const meta = getMeta(ydoc, 'meta') as Rec | undefined;
  const raw = isRec(meta?.houseEditor) ? meta.houseEditor : {};
  const dismissed = list(raw.dismissed)
    .map((d) => readDismissal(d, KIND_LIST))
    .filter((x): x is Dismissal => x !== null);
  const secrets: Secret[] = list(raw.secrets).map((s) => ({
    id: s.id as string,
    name: String(s.name ?? ''),
    words: Array.isArray(s.words) ? s.words.filter(str) : [],
    knowers: list(s.knowers).map((k): Knower => ({ id: k.id as string, who: String(k.who ?? ''), name: String(k.name ?? ''), learns: place(k.learns) as Learned })),
  }));
  const voiceNotes: VoiceNote[] = list(raw.voiceNotes)
    .filter((v) => str(v.name) || str(v.who))
    .map((v) => ({
      id: v.id as string,
      who: String(v.who ?? ''),
      name: String(v.name ?? ''),
      shorten: SHORTENS.has(String(v.shorten)) ? (v.shorten as VoiceNote['shorten']) : 'none',
      avoid: Array.isArray(v.avoid) ? v.avoid.filter(str) : [],
    }));
  const injuries: Injury[] = list(raw.injuries)
    .map((x) => {
      const from = place(x.from);
      if (!from || !PART_LIST.includes(String(x.part)) || !str(x.name)) return null;
      return { id: x.id as string, who: String(x.who ?? ''), name: x.name as string, part: x.part as BodyPart, from, until: place(x.until) };
    })
    .filter((x): x is Injury => x !== null);
  const objects: TrackedObject[] = list(raw.objects)
    .map((x) => {
      const from = place(x.from);
      const words = Array.isArray(x.words) ? x.words.filter(str) : [];
      const neverCall = Array.isArray(x.neverCall) ? x.neverCall.filter(str) : [];
      if (!str(x.name) || (!words.length && !neverCall.length)) return null;
      const effFrom = from ?? { sec: '' };
      return {
        id: x.id as string,
        name: x.name as string,
        words,
        ...(neverCall.length ? { neverCall } : {}),
        who: String(x.who ?? ''),
        whoName: String(x.whoName ?? ''),
        from: effFrom,
        until: place(x.until),
      };
    })
    .filter((x): x is TrackedObject => x !== null);
  const gone: Gone[] = list(raw.gone)
    .map((x) => {
      const from = place(x.from);
      if (!from || !str(x.name)) return null;
      return { id: x.id as string, who: String(x.who ?? ''), name: x.name as string, from, until: place(x.until) };
    })
    .filter((x): x is Gone => x !== null);

  return {
    dismissed,
    secrets,
    ...(voiceNotes.length ? { voiceNotes } : {}),
    ...(injuries.length ? { injuries } : {}),
    ...(objects.length ? { objects } : {}),
    ...(gone.length ? { gone } : {}),
  };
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

/* ---- Building the rules' input and 1.10 scene pacing table ---- */

function covenantHash(e: Rec): string {
  return shortHash(JSON.stringify([e.name ?? '', e.aliases ?? [], e.description ?? '', e.notes ?? '', e.facts ?? {}, e.changes ?? []]));
}

/** The book as the editor reads it: its body chapters, less the poems, and the Covenant's names. */
export function bookFor(c: Closure, state: State, marks: Secret[] | Told): Input {
  const a = c.api, lang = a.bookLang(), entries = a.bibleAllEntries();
  const names = (e: { name: string; aliases: string[] }): string[] => [e.name, ...(e.aliases ?? [])].filter(Boolean);
  const people: Person[] = entries
    .filter((e) => e.type === 'character' && e.name)
    .map((e) => ({ id: e.id, name: e.name, names: names(e), hash: covenantHash(e as unknown as Rec) }));
  const isArr = Array.isArray(marks);
  const places = entries.filter((e) => e.type === 'place' && e.name).flatMap(names);
  return {
    sections: a.insBodySections(state.sections).filter((s) => !a.poemAlignOf(s)).map((s) => {
      const cards = Array.isArray(s.sceneCards)
        ? (s.sceneCards as { at?: number; title?: string; tags?: string[] }[])
            .filter((x) => x && typeof x.at === 'number')
            .map((x) => ({
              at: x.at as number,
              ...(typeof x.title === 'string' && x.title ? { title: x.title } : {}),
              ...(Array.isArray(x.tags) ? { tags: x.tags.filter(str) } : {}),
            }))
        : [];
      return {
        id: String(s.id),
        label: a.sectionLabel(s),
        content: String(s.content ?? ''),
        ...(cards.length ? { sceneCards: cards } : {}),
      };
    }),
    lang,
    people,
    names: entries.flatMap(names),
    ...(places.length ? { places } : {}),
    secrets: isArr ? marks : marks.secrets,
    stop: a.insStopSet(lang),
    ...(!isArr && marks.voiceNotes ? { voiceNotes: marks.voiceNotes } : {}),
    ...(!isArr && marks.injuries ? { injuries: marks.injuries } : {}),
    ...(!isArr && marks.objects ? { objects: marks.objects } : {}),
    ...(!isArr && marks.gone ? { gone: marks.gone } : {}),
  };
}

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
