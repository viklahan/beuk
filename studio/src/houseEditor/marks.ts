import type { Closure, State } from '../closure/index';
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

/* What the writer told Beuk's own editor (meta.houseEditor, src/book/schema.ts), and the book as she reads it. Nothing here
   touches the page or the Y.Doc, so the exam (tools/house-editor/exam.ts) reads a book exactly as the studio does.
   Read defensively: an entry from elsewhere that makes no sense is left alone and not used. */

export type Rec = Record<string, unknown>;
export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
export const str = (v: unknown): v is string => typeof v === 'string' && v !== '';
export const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec).filter((x) => str(x.id)) : []);
export const KIND_LIST: readonly string[] = KINDS;
const REASONS: readonly string[] = ['meant', 'voice', 'fixed'] satisfies Reason[];
const PART_LIST: readonly string[] = BODY_PARTS;
const SHORTENS = new Set(['always', 'never', 'none']);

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

export const readDismissal = (d: Rec, allowedKinds: readonly string[]): Dismissal | null => {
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

/** What the writer told her, from the book's `meta.houseEditor`. */
export function toldFrom(houseEditor: unknown): Told {
  const raw = isRec(houseEditor) ? houseEditor : {};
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
