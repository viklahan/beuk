/**
 * Reads one exam book for Beuk's own editor, folder in, marks out: how many of the planted mistakes she finds, and what
 * she raises that is not a mistake. The books are never committed (they are the exam); this only reads them.
 *
 *   npx tsx tools/house-editor/exam-book.ts <book folder> [--model <dir> --checks object,injury,position] [--show]
 *
 * The folder: `book.md` (`# Title`, `## 1. Chapter title`, `* * *` between scenes), `people.csv`, `marks.csv` (what the
 * writer would tell her), `plants.csv` (a clean sentence and the wrong one that replaces it), `traps.csv` (places that
 * only look wrong). The clean copy is the book; the planted copy is the book with every swap made.
 *
 * The bar she ships at (design, 2026-12-22): at least 7 of 10 flags right, at most 1 wrong flag in 10,000 clean words, at least
 * half the planted mistakes found. Only the six kinds of mistake count towards it. What she says about the writing
 * (repeats, filter words, openers …) has no key to mark it by, so it is only counted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { readBook, type BookV1 } from '../../src/book/index';
import { BODY_PARTS, type Flag, type Kind } from '../../studio/src/houseEditor/rules';
import type { CheckSwitches, SceneReader } from '../../studio/src/houseEditor/events';
import { countBookWords, EXAM_KIND_MAP, loadModelReader, parseChecksList, readShown, type ExamKind } from './exam';

type Row = Record<string, string>;
type Chapter = { id: string; number: string; title: string; content: string };

/** RFC 4180: quoted fields, a doubled quote inside one, line breaks inside one. */
export function readCsv(text: string): Row[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') { field += '"'; i++; } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += c;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((x) => x.trim()));
  return body.map((r) => Object.fromEntries((head ?? []).map((h, i) => [h.trim(), (r[i] ?? '').trim()])));
}

export function readMarkdown(text: string): { title: string; chapters: Chapter[] } {
  const src = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const parts = src.split(/^## +(\d+)\. +(.+)$/m);
  const chapters: Chapter[] = [];
  for (let i = 1; i + 2 < parts.length; i += 3)
    chapters.push({ id: 'ch' + parts[i], number: parts[i]!, title: parts[i + 1]!.trim(), content: parts[i + 2]!.trim().replace(/^\* \* \*[ \t]*$/gm, '***') });
  return { title: /^# +(.+)$/m.exec(parts[0] ?? '')?.[1]?.trim() ?? 'Exam book', chapters };
}

/** Where a sentence of the key stands, however its spaces and line breaks fall. */
function find(chapters: Chapter[], number: string, sentence: string, what: string): { sec: string; s: number; e: number } {
  const c = chapters.find((x) => x.number === number);
  const words = sentence.trim().split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const m = c && sentence.trim() ? new RegExp(words.join('\\s+')).exec(c.content) : null;
  if (!c || !m) throw new Error(`${what}: its sentence is not in chapter ${number || '(none)'}: "${sentence.slice(0, 80)}"`);
  return { sec: c.id, s: m.index, e: m.index + m[0].length };
}

const place = (chapters: Chapter[], r: Row, what: string) => {
  const p = find(chapters, r.chapter!, r.sentence!, what);
  return { sec: p.sec, at: p.s, quote: chapters.find((c) => c.id === p.sec)!.content.slice(p.s, p.e) };
};
const listOf = (s: string | undefined): string[] => (s ?? '').split(';').map((x) => x.trim()).filter(Boolean);

/** What the writer would have marked in her room, from `marks.csv`. */
function marksOf(rows: Row[], people: { id: string; name: string; names: string[] }[], chapters: Chapter[]) {
  const who = (name: string) => {
    const p = people.find((x) => x.names.some((n) => n.toLowerCase() === name.toLowerCase()));
    if (!p) throw new Error(`marks.csv: "${name}" is not in people.csv`);
    return p;
  };
  const partOf = (r: Row) => {
    const part = [...BODY_PARTS].find((b) => new RegExp(`\\b${b}s?\\b`, 'i').test(r.what!));
    return part ?? null;
  };
  const secrets = new Map<string, { id: string; name: string; words: string[]; knowers: unknown[] }>();
  const injuries: Row[] = [], out = { injuries: [] as unknown[], objects: [] as unknown[], gone: [] as unknown[] }, skipped: string[] = [];
  rows.forEach((r, i) => {
    const at = `marks.csv line ${i + 2}`, id = 'm' + i;
    if (r.kind === 'secret') {
      const s = secrets.get(r.what!) ?? { id, name: r.what!, words: [], knowers: [] };
      s.words = [...new Set([...s.words, ...listOf(r.words)])];
      const p = who(r.who!);
      s.knowers.push({ id: id + 'k', who: p.id, name: p.name, learns: r.chapter === 'never' ? null : place(chapters, r, at) });
      secrets.set(r.what!, s);
    } else if (r.kind === 'injury') {
      const p = who(r.who!), part = partOf(r);
      if (!part) { skipped.push(`${at}: she has no mark for an injury of "${r.what}"`); return; }
      const healed = rows.find((x) => x.kind === 'healed' && who(x.who!).id === p.id && partOf(x) === part);
      injuries.push(r);
      out.injuries.push({ id, who: p.id, name: p.name, part, from: place(chapters, r, at), until: healed ? place(chapters, healed, at + ' (healed)') : null });
    } else if (r.kind === 'gone') {
      const p = who(r.who!);
      out.gone.push({ id, who: p.id, name: p.name, from: place(chapters, r, at), until: null });
    } else if (r.kind === 'object') {
      const p = who(r.who!), name = r.what!.replace(/^(?:the|an?|his|her|their|my) /i, '');
      out.objects.push({ id, name, words: listOf(r.words).length ? listOf(r.words) : [name], who: p.id, whoName: p.name, from: place(chapters, r, at), until: null });
    }
  });
  return { marks: { secrets: [...secrets.values()], ...out }, skipped };
}

export type Plant = { id: string; kind: ExamKind; level: string; sec: string; s: number; e: number; sentence: string };
export type ExamBook = { clean: BookV1; planted: BookV1; plants: Plant[]; traps: Plant[]; skipped: string[] };

export function buildExamBook(files: { book: string; people: string; marks: string; plants: string; traps: string }): ExamBook {
  const { title, chapters } = readMarkdown(files.book);
  if (!chapters.length) throw new Error('book.md has no chapters ("## 1. Title").');
  const people = readCsv(files.people).map((r, i) => ({ id: 'p' + i, name: r.name!, names: [r.name!, ...listOf(r.also_called)] }));
  const plantRows = readCsv(files.plants);
  const wrong = chapters.map((c) => ({ ...c }));
  for (const r of plantRows) {
    const p = find(wrong, r.chapter!, r.clean_sentence!, r.id!), c = wrong.find((x) => x.id === p.sec)!;
    c.content = c.content.slice(0, p.s) + r.planted_sentence + c.content.slice(p.e);
  }
  const plants = plantRows.map((r) => ({ id: r.id!, kind: r.kind as ExamKind, level: r.level!, sentence: r.planted_sentence!, ...find(wrong, r.chapter!, r.planted_sentence!, r.id!) }));
  const traps = readCsv(files.traps).map((r) => ({ id: r.id!, kind: r.kind as ExamKind, level: '', sentence: r.sentence!, ...find(chapters, r.chapter!, r.sentence!, r.id!) }));
  // the marks stand on the copy they are read in: a swap moves what follows it, and may have taken a marked sentence out
  const { marks: cleanMarks, skipped } = marksOf(readCsv(files.marks), people, chapters);
  const { marks: wrongMarks } = marksOf(readCsv(files.marks), people, wrong);
  const book = (cs: Chapter[], houseEditor: unknown): BookV1 => {
    const read = readBook({
      schema: 1,
      meta: { title, author: '', language: 'en', bookId: 'urn:uuid:00000000-0000-4000-8000-000000000000', houseEditor },
      bible: {
        entries: people.map((p) => ({ id: p.id, type: 'character', name: p.name, aliases: p.names.slice(1), description: '', notes: '', imageId: null, tags: [], exactCase: false, exclude: [] })),
      },
      sections: cs.map((c) => ({ id: c.id, kind: 'body', type: 'chapter', number: c.number, title: c.title, content: c.content })),
      activeId: cs[0]!.id,
      images: {},
    });
    if (read.status !== 'ok') throw new Error('The exam book does not read as a Beuk book: ' + read.status);
    return read.book;
  };
  return { clean: book(chapters, cleanMarks), planted: book(wrong, wrongMarks), plants, traps, skipped };
}

const touches = (f: Flag, p: { sec: string; s: number; e: number }) => f.sec === p.sec && f.s < p.e && f.e > p.s;

export type Marked = {
  words: number;
  found: { id: string; kind: ExamKind; level: string; found: boolean }[];
  /** Flags of the six kinds on the clean copy: every one is wrong. `trap`: the place that was laid for it. */
  wrong: { chapter: string; kind: Kind; quote: string; trap?: string }[];
  /** Of the planted copy's flags of the six kinds, those that stand on a planted sentence. */
  right: number;
  shown: number;
  /** What she says about the writing, on the clean copy. */
  craft: Partial<Record<Kind, number>>;
  bars: { right: number | null; wrongPer10k: number; found: number; passes: boolean };
};

export async function markExam(x: ExamBook, opts: { reader?: SceneReader | null; checks?: Partial<CheckSwitches> } = {}): Promise<Marked> {
  const words = await countBookWords(x.clean);
  const clean = await readShown(x.clean, opts), planted = await readShown(x.planted, opts);
  const mistake = (f: Flag) => EXAM_KIND_MAP[f.kind] !== undefined;
  const found = x.plants.map((p) => ({ id: p.id, kind: p.kind, level: p.level, found: planted.some((f) => EXAM_KIND_MAP[f.kind] === p.kind && touches(f, p)) }));
  const raised = planted.filter(mistake), right = raised.filter((f) => x.plants.some((p) => EXAM_KIND_MAP[f.kind] === p.kind && touches(f, p))).length;
  const title = new Map(x.clean.sections.map((s) => [String(s.id), String(s.title ?? '')]));
  const wrong = clean.filter(mistake).map((f) => {
    const trap = x.traps.find((t) => touches(f, t))?.id;
    return { chapter: title.get(f.sec) ?? f.sec, kind: f.kind, quote: f.quote, ...(trap ? { trap } : {}) };
  });
  const craft: Marked['craft'] = {};
  for (const f of clean) if (!mistake(f)) craft[f.kind] = (craft[f.kind] ?? 0) + 1;
  const share = raised.length ? right / raised.length : null, per = (wrong.length / words) * 10_000, got = x.plants.length ? found.filter((f) => f.found).length / x.plants.length : 0;
  return { words, found, wrong, right, shown: raised.length, craft, bars: { right: share, wrongPer10k: per, found: got, passes: share !== null && share >= 0.7 && per <= 1 && got >= 0.5 } };
}

export function report(m: Marked, show = false): string {
  const kinds = [...new Set(m.found.map((f) => f.kind))], out: string[] = [];
  const count = (k: ExamKind, level: string) => { const of = m.found.filter((f) => f.kind === k && f.level === level); return `${of.filter((f) => f.found).length}/${of.length}`; };
  out.push(`${m.words.toLocaleString('en')} words in the clean copy`, '', 'Planted mistakes found       easy   hard');
  for (const k of kinds) out.push(`  ${k.padEnd(26)} ${count(k, 'easy').padEnd(6)} ${count(k, 'hard')}`);
  const pct = (n: number) => Math.round(n * 100) + '%', b = m.bars;
  out.push(
    '',
    `Found             ${m.found.filter((f) => f.found).length} of ${m.found.length} (${pct(b.found)}; the bar is 50%)`,
    `Right when raised ${b.right === null ? 'nothing raised' : `${m.right} of ${m.shown} (${pct(b.right)}; the bar is 70%)`}`,
    `Wrong flags       ${m.wrong.length} on the clean copy, ${b.wrongPer10k.toFixed(2)} in 10,000 words (the bar is 1); ${m.wrong.filter((w) => w.trap).length} of them in traps`,
    `Ship bar          ${b.passes ? 'passed' : 'not passed'}`,
    '',
    'About the writing, on the clean copy (no key, only counted): ' + (Object.entries(m.craft).map(([k, n]) => `${k} ${n}`).join(', ') || 'nothing'),
  );
  if (show) {
    out.push('', 'Missed: ' + (m.found.filter((f) => !f.found).map((f) => f.id).join(', ') || 'none'));
    for (const w of m.wrong) out.push(`Wrong: ${w.kind}, ${w.chapter}${w.trap ? ` (trap ${w.trap})` : ''}: ${w.quote.slice(0, 160)}`);
  }
  return out.join('\n');
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  let dir = '', model = '', checksArg = '', show = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--model' && args[i + 1]) model = args[++i]!;
    else if (a === '--checks' && args[i + 1]) checksArg = args[++i]!;
    else if (a === '--show') show = true;
    else if (!a.startsWith('-') && !dir) dir = a;
    else throw new Error(`Unknown or incomplete option: ${a}`);
  }
  if (!dir) throw new Error('Usage: npx tsx tools/house-editor/exam-book.ts <book folder> [--model <dir> --checks object,injury,position] [--show]');
  if (!!model !== !!checksArg) throw new Error('--model and --checks go together.');
  const file = (n: string) => fs.readFileSync(path.join(dir, n), 'utf8');
  const x = buildExamBook({ book: file('book.md'), people: file('people.csv'), marks: file('marks.csv'), plants: file('plants.csv'), traps: file('traps.csv') });
  for (const s of x.skipped) console.log('Not marked. ' + s);
  const checks = model ? parseChecksList(checksArg) : null;
  const loaded = checks ? await loadModelReader(model, checks.switches, checks.names) : null;
  console.log(loaded ? `Model: ${loaded.resolvedDir}; checks: ${checks!.names.join(', ')}` : 'Model: none (rules only)');
  try {
    console.log(report(await markExam(x, { reader: loaded?.reader ?? null, ...(checks ? { checks: checks.switches } : {}) }), show));
  } finally {
    await loaded?.dispose();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href)
  main().catch((err) => { console.error(err instanceof Error ? err.message : String(err)); process.exit(1); });
