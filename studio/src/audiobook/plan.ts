/* What is read, and in which order: the audio script's own plan (client/index.html acxBuildPlan), never a second one.
   Here its lines become the sections the reader is given; its spoken credits, its retail sample and its file names stay
   as they are. */
import { exportRun } from '../export/state';
import type { Say } from './names';
import type { Known, SectionIn } from './types';

export type BookFile = { id: string; kind: 'opening' | 'section' | 'closing'; /** "02 Chapter 1 - The Boat" */ name: string; /** the chapter's name, for the MP3's label */ title: string; text: string; minutes: number };
export type BookPlan = {
  book: string;
  title: string;
  author: string;
  lang: string;
  files: BookFile[];
  /** The retail sample: which file it opens, and how many characters of spoken text it holds. */
  sample: { id: string; letters: number } | null;
  known: Known[];
  /** The writer's pronunciation guide: a word and how it sounds. */
  says: Say[];
};

/** Who the credits say reads the book. In English, as the credits are. The writer cannot take it out: the voices'
 *  licence and the shops both ask that the listener is told. */
export const NARRATED_BY = 'computer-made voices';

type PlanLine = { k: string; text?: string; typed?: boolean };
type PlanFile = { kind: BookFile['kind']; sectionId?: string; name: string; title: string; minutes: number | null; lines: PlanLine[] };
const LINE_BREAK = String.fromCharCode(0xe070); // a line break inside a paragraph, as the plan holds it
const NOTE_MARK = /\s?\[(?:\^[^\]\s]+|\d{1,3})\]/g;

/** One file's lines as the text the reader reads: blocks parted by blank lines, a scene break as its own mark, the
 *  author's emphasis kept (it tells a thought), notes and pictures left out as the audio script leaves them out. */
export function fileText(lines: readonly PlanLine[]): string {
  const out: string[] = [];
  for (const l of lines) {
    if (l.k === 'pause') out.push('***');
    if (!['head', 'sub', 'para', 'quote'].includes(l.k)) continue;
    let s = String(l.text ?? '').split(LINE_BREAK).join('\n');
    if (!l.typed) s = s.replace(NOTE_MARK, '');
    s = s.replace(/\n\s*\n/g, '\n').trim();
    if (s) out.push(l.k === 'head' || l.k === 'sub' ? '# ' + s.replace(/\n/g, ' ') : s);
  }
  return out.join('\n\n');
}

export const letters = (s: string): number => (s.match(/[\p{L}\p{N}]/gu) ?? []).length;

/** The plan of the book on the desk; null while it cannot be read (export/state.ts says why). */
export function readPlan(): BookPlan | null {
  return (
    exportRun((c) => {
      const st = c.getState() as Record<string, unknown>;
      const audio = st.audio as Record<string, unknown>;
      let p: Record<string, unknown> & { files: Record<string, unknown>[] };
      try {
        st.audio = { ...audio, narrator: NARRATED_BY }; // for this one reading: the writer's own setting is put back
        p = c.api.acxBuildPlan();
      } finally {
        st.audio = audio;
      }
      const meta = st.meta as Record<string, unknown>;
      const files = (p.files as unknown as PlanFile[]).map((f): BookFile => ({
        id: f.sectionId ?? f.kind, kind: f.kind, name: f.name, title: f.title.replace(/^(.+?) - /, '$1: '), text: fileText(f.lines), minutes: f.minutes ?? 0,
      }));
      const s = p.sample as { file: string; text: string } | null;
      const entries = ((st.bible as Record<string, unknown> | undefined)?.entries ?? []) as Record<string, unknown>[];
      return {
        book: String(meta.bookId ?? 'book'),
        title: String(meta.title ?? '').trim(),
        author: String(meta.author ?? '').trim(),
        lang: String(meta.language ?? 'en'),
        files: files.filter((f) => /[\p{L}\p{N}]/u.test(f.text)),
        sample: s ? { id: files.find((f) => f.name === s.file)!.id, letters: letters(s.text) } : null,
        known: entries.filter((e) => e.type === 'character' && e.name).map((e) => {
          const facts = Object.entries((e.facts ?? {}) as Record<string, unknown>).find(([k]) => /pronoun/i.test(k));
          return { name: String(e.name), aliases: ((e.aliases ?? []) as unknown[]).map(String), ...(facts ? { pronouns: String(facts[1]) } : {}) };
        }),
        says: ((audio.pron ?? []) as { word: string; soundsLike: string }[]).filter((x) => x.soundsLike.trim()).map((x) => ({ word: x.word, as: x.soundsLike.trim() })),
      };
    }) ?? null
  );
}
/** The words the audio script's guide lists: those the writer filled in, and those it thinks a reader may stumble on. */
export function guideWords(): { word: string; count: number }[] {
  return exportRun((c) => c.api.acxGuideRows().rows.map((r) => ({ word: r.word, count: r.count ?? 0 }))) ?? [];
}
/** Write a word into that guide, or (nothing given) take it out. */
export function writeSay(word: string, as: string): void {
  exportRun((c) => c.api.acxSetPron(word, 'soundsLike', as));
}
export const sectionsIn = (p: BookPlan): SectionIn[] => p.files.map((f) => ({ id: f.id, title: f.title, text: f.text }));
