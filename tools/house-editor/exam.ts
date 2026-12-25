#!/usr/bin/env npx tsx
/**
 * Part 4.3 — House-editor exam runner.
 *
 * Takes two Beuk backup files (clean and planted), runs the exact same rules/engine and `pick()`
 * that the studio runs, writes `flags.jsonl` (one flag per line, chapter by chapter), and prints
 * the clean copy's word count.
 *
 * Usage:
 *   npx tsx tools/house-editor/exam.ts <clean.json> <planted.json> [--out flags.jsonl]
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readBook, type BookV1 } from '../../src/book/index';
import { readBookWithEngine } from '../../studio/src/houseEditor/engine';
import type { CheckSwitches, SceneReader } from '../../studio/src/houseEditor/events';
import {
  BODY_PARTS,
  KINDS,
  pick,
  read,
  type BodyPart,
  type Dismissal,
  type Flag,
  type Gone,
  type Injury,
  type Input,
  type Kind,
  type Knower,
  type Learned,
  type Person,
  type Place,
  type Secret,
  type TrackedObject,
  type VoiceNote,
} from '../../studio/src/houseEditor/rules';
import { readSections, tokens, type Read } from '../../studio/src/houseEditor/text';

export type ExamKind = 'knows too early' | 'object' | 'injury' | 'position' | 'voice';

export type ExamFlagLine = {
  copy: 'clean' | 'planted';
  chapter: string;
  kind: ExamKind;
  quote: string;
};

const EXAM_KIND_MAP: Partial<Record<Kind, ExamKind>> = {
  secret: 'knows too early',
  object: 'object',
  injury: 'injury',
  position: 'position',
  voice: 'voice',
};

const EN_STOP = new Set(
  'a about above after again against all am an and any are as at be because been before being below between both but by can could did do does doing down during each few for from further had has have having he her here hers herself him himself his how i if in into is it its itself just me more most my myself no nor not now of off on once only or other our ours ourselves out over own same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with you your yours yourself yourselves'.split(
    ' ',
  ),
);

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown): v is string => typeof v === 'string' && v !== '';
const list = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRec).filter((x) => str(x.id)) : []);
const KIND_SET = new Set<string>(KINDS);
const PART_SET = new Set<string>(BODY_PARTS);
const SHORTEN_SET = new Set(['always', 'never', 'none']);

const readPlace = (v: unknown): Place =>
  isRec(v) && str(v.sec)
    ? { sec: v.sec, ...(str(v.quote) ? { quote: v.quote, at: typeof v.at === 'number' ? v.at : 0 } : {}) }
    : null;

/** Parse `meta.houseEditor` from a Beuk backup defensively, matching studio/src/houseEditor/store.ts. */
function readMarksFromMeta(meta: Rec): {
  dismissed: Dismissal[];
  secrets: Secret[];
  voiceNotes: VoiceNote[];
  injuries: Injury[];
  objects: TrackedObject[];
  gone: Gone[];
} {
  const raw = isRec(meta.houseEditor) ? meta.houseEditor : {};
  const dismissed: Dismissal[] = list(raw.dismissed)
    .filter((d) => KIND_SET.has(String(d.kind)) && typeof d.key === 'string')
    .map((d) => ({
      id: d.id as string,
      kind: d.kind as Kind,
      key: d.key as string,
      ...(str(d.sec) ? { sec: d.sec } : {}),
      ...(typeof d.quote === 'string' ? { quote: d.quote } : {}),
    }));
  const secrets: Secret[] = list(raw.secrets).map((s) => ({
    id: s.id as string,
    name: String(s.name ?? ''),
    words: Array.isArray(s.words) ? s.words.filter(str) : [],
    knowers: list(s.knowers).map(
      (k): Knower => ({
        id: k.id as string,
        who: String(k.who ?? ''),
        name: String(k.name ?? ''),
        learns: readPlace(k.learns) as Learned,
      }),
    ),
  }));
  const voiceNotes: VoiceNote[] = list(raw.voiceNotes)
    .filter((v) => str(v.name) || str(v.who))
    .map((v) => ({
      id: v.id as string,
      who: String(v.who ?? ''),
      name: String(v.name ?? ''),
      shorten: SHORTEN_SET.has(String(v.shorten)) ? (v.shorten as VoiceNote['shorten']) : 'none',
      avoid: Array.isArray(v.avoid) ? v.avoid.filter(str) : [],
    }));
  const injuries: Injury[] = list(raw.injuries)
    .map((x) => {
      const from = readPlace(x.from);
      if (!from || !PART_SET.has(String(x.part)) || !str(x.name)) return null;
      return {
        id: x.id as string,
        who: String(x.who ?? ''),
        name: x.name as string,
        part: x.part as BodyPart,
        from,
        until: readPlace(x.until),
      };
    })
    .filter((x): x is Injury => x !== null);
  const objects: TrackedObject[] = list(raw.objects)
    .map((x) => {
      const from = readPlace(x.from);
      const words = Array.isArray(x.words) ? x.words.filter(str) : [];
      const neverCall = Array.isArray(x.neverCall) ? x.neverCall.filter(str) : [];
      if (!str(x.name) || (!words.length && !neverCall.length)) return null;
      return {
        id: x.id as string,
        name: x.name as string,
        words,
        ...(neverCall.length ? { neverCall } : {}),
        who: String(x.who ?? ''),
        whoName: String(x.whoName ?? ''),
        from: from ?? { sec: '' },
        until: readPlace(x.until),
      };
    })
    .filter((x): x is TrackedObject => x !== null);
  const gone: Gone[] = list(raw.gone)
    .map((x) => {
      const from = readPlace(x.from);
      if (!from || !str(x.name)) return null;
      return { id: x.id as string, who: String(x.who ?? ''), name: x.name as string, from, until: readPlace(x.until) };
    })
    .filter((x): x is Gone => x !== null);
  return { dismissed, secrets, voiceNotes, injuries, objects, gone };
}

function sectionTitle(sec: BookV1['sections'][number]): string {
  if (sec.title && sec.title.trim()) return sec.title.trim();
  if (sec.number && sec.number.trim()) return `Chapter ${sec.number.trim()}`;
  return sec.id;
}

function buildInputForBook(book: BookV1): { input: Input; dismissed: Dismissal[]; chapterTitles: Map<string, string> } {
  const entries = book.bible?.entries ?? [];
  const namesOf = (e: { name: string; aliases?: string[] }): string[] => [e.name, ...(e.aliases ?? [])].filter(Boolean);
  const people: Person[] = entries
    .filter((e) => e.type === 'character' && e.name)
    .map((e) => ({ id: e.id, name: e.name, names: namesOf(e) }));
  const places = entries.filter((e) => e.type === 'place' && e.name).flatMap(namesOf);
  const marks = readMarksFromMeta(book.meta as unknown as Rec);

  const chapterTitles = new Map<string, string>();
  const sections = book.sections
    .filter((s) => s.kind === 'body' && s.mode !== 'verse')
    .map((s) => {
      const label = sectionTitle(s);
      chapterTitles.set(s.id, label);
      const cards = Array.isArray(s.sceneCards)
        ? s.sceneCards
            .filter((c) => c && typeof c.at === 'number')
            .map((c) => ({
              at: c.at,
              ...(c.title ? { title: c.title } : {}),
              ...(Array.isArray(c.tags) ? { tags: c.tags.filter(str) } : {}),
            }))
        : [];
      return {
        id: s.id,
        label,
        content: s.content ?? '',
        ...(cards.length ? { sceneCards: cards } : {}),
      };
    });

  return {
    dismissed: marks.dismissed,
    chapterTitles,
    input: {
      sections,
      lang: book.meta.language || 'en',
      people,
      names: entries.flatMap(namesOf),
      ...(places.length ? { places } : {}),
      secrets: marks.secrets,
      stop: EN_STOP,
      ...(marks.voiceNotes.length ? { voiceNotes: marks.voiceNotes } : {}),
      ...(marks.injuries.length ? { injuries: marks.injuries } : {}),
      ...(marks.objects.length ? { objects: marks.objects } : {}),
      ...(marks.gone.length ? { gone: marks.gone } : {}),
    },
  };
}

/** Extract the whole sentence containing flag `f` directly from the book's unmasked section content. */
function wholeSentenceQuote(readBySec: ReadonlyMap<string, Read>, f: Flag): string {
  const secRead = readBySec.get(f.sec);
  if (!secRead) return f.quote;
  const raw = secRead.sec.content;
  for (const p of secRead.paragraphs) {
    if (p.e <= f.s || p.s >= f.e) continue;
    for (const sen of p.sentences) {
      if (sen.s <= f.s && f.s < sen.e) {
        return raw.slice(sen.s, sen.e).replace(/\s+/g, ' ').trim();
      }
      if (sen.s < f.e && sen.e > f.s) {
        return raw.slice(sen.s, sen.e).replace(/\s+/g, ' ').trim();
      }
    }
    return raw.slice(p.s, p.e).replace(/\s+/g, ' ').trim();
  }
  return raw.slice(f.s, f.e).replace(/\s+/g, ' ').trim() || f.quote;
}

/** Count prose words across the body non-poem sections of a book. */
export function countBookWords(book: BookV1): number {
  const body = book.sections
    .filter((s) => s.kind === 'body' && s.mode !== 'verse')
    .map((s) => ({ id: s.id, label: sectionTitle(s), content: s.content ?? '' }));
  const rs = readSections(body);
  let total = 0;
  for (const r of rs) {
    total += tokens(r.text, 0, r.text.length).length;
  }
  return total;
}

export async function runExamOnBooks(opts: {
  cleanBook: BookV1;
  plantedBook: BookV1;
  reader?: SceneReader | null;
  checks?: Partial<CheckSwitches>;
}): Promise<{ lines: ExamFlagLine[]; cleanWords: number }> {
  const cleanWords = countBookWords(opts.cleanBook);
  const lines: ExamFlagLine[] = [];

  for (const [copy, book] of [
    ['clean', opts.cleanBook],
    ['planted', opts.plantedBook],
  ] as const) {
    const { input, dismissed, chapterTitles } = buildInputForBook(book);
    const report = opts.reader
      ? (
          await readBookWithEngine({
            bookId: `exam-${copy}-${book.meta.bookId || 'book'}`,
            input,
            reader: opts.reader,
            checks: opts.checks,
          })
        ).report
      : read(input);

    const rs = readSections(input.sections);
    const readBySec = new Map<string, Read>(rs.map((r) => [r.sec.id, r]));

    // Chapter by chapter, through pick() — exact flags a writer would see
    for (const sec of input.sections) {
      const shown = pick(report.flags, dismissed, sec.id);
      const chapter = chapterTitles.get(sec.id) ?? sec.label;
      for (const f of shown) {
        const mappedKind = EXAM_KIND_MAP[f.kind];
        if (!mappedKind) continue;
        lines.push({
          copy,
          chapter,
          kind: mappedKind,
          quote: wholeSentenceQuote(readBySec, f),
        });
      }
    }
  }

  return { lines, cleanWords };
}

function loadBackup(filePath: string): BookV1 {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const parsed = readBook(raw);
  if (parsed.status !== 'ok') {
    throw new Error(`Could not read Beuk backup "${filePath}": ${parsed.status}`);
  }
  return parsed.book;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let cleanPath = '';
  let plantedPath = '';
  let outPath = 'flags.jsonl';
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--out' && args[i + 1]) outPath = args[++i]!;
    else if (!a.startsWith('-')) {
      if (!cleanPath) cleanPath = a;
      else if (!plantedPath) plantedPath = a;
    }
  }
  if (!cleanPath || !plantedPath) {
    console.error('Usage: npx tsx tools/house-editor/exam.ts <clean-backup.json> <planted-backup.json> [--out flags.jsonl]');
    process.exit(1);
  }
  const cleanBook = loadBackup(path.resolve(cleanPath));
  const plantedBook = loadBackup(path.resolve(plantedPath));
  const { lines, cleanWords } = await runExamOnBooks({ cleanBook, plantedBook });

  const resolvedOut = path.resolve(outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  const body = lines.map((l) => JSON.stringify(l)).join('\n') + (lines.length ? '\n' : '');
  fs.writeFileSync(resolvedOut, body, 'utf8');

  console.log(`Clean copy word count: ${cleanWords}`);
  console.log(`Wrote ${lines.length} flags to ${resolvedOut}`);
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
