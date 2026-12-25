/**
 * Part 4.3 — House-editor exam runner.
 *
 * Takes two Beuk backup files (clean and planted), unwraps them with `unwrapBackup`, runs the exact
 * same rules/engine (`insStopSet`, `insBodySections`, `poemAlignOf`, `sectionLabel`, `read()`,
 * `readBookWithEngine()`, and `pick()`) that the studio runs, writes `flags.jsonl` (one flag per
 * line, chapter by chapter), and prints the clean copy's word count, the chapter names, and which
 * model and checks were used.
 *
 * Usage:
 *   npx tsx tools/house-editor/exam.ts <clean.json> <planted.json> [--out flags.jsonl] [--model <dir> --checks object,injury,position]
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readBook, type BookV1 } from '../../src/book/index';
import { unwrapBackup } from '../../src/book/editor/model';
import { readBookWithEngine } from '../../studio/src/houseEditor/engine';
import {
  CHECK_REQUIRED_SKILL,
  DEFAULT_CHECKS,
  RUNNER_SUPPORTED_SKILLS,
  type CheckSwitches,
  type ModelSkill,
  type SceneReader,
} from '../../studio/src/houseEditor/events';
import { parseModelCard } from '../../studio/src/houseEditor/model/card';
import {
  createModelSceneReader,
  type ModelRunInputs,
  type ModelRunOutputs,
  type OnnxSessionLike,
  type TokenizerLike,
} from '../../studio/src/houseEditor/model/runner';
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
import { type SceneCacheStore } from '../../studio/src/houseEditor/sceneCache';
import type { SceneReading } from '../../studio/src/houseEditor/events';
import { readSections, tokens, type Read } from '../../studio/src/houseEditor/text';

export type ExamKind = 'knows too early' | 'object' | 'injury' | 'position' | 'voice';
export type CheckName = keyof CheckSwitches;

export type ExamFlagLine = {
  copy: 'clean' | 'planted';
  chapter: string;
  kind: ExamKind;
  quote: string;
};

export type ExamResult = {
  lines: ExamFlagLine[];
  cleanWords: number;
  plantedWords: number;
  chapters: string[];
  duplicateChapters: { name: string; count: number }[];
  plantedDuplicateChapters: { name: string; count: number }[];
};

const EXAM_KIND_MAP: Partial<Record<Kind, ExamKind>> = {
  secret: 'knows too early',
  object: 'object',
  injury: 'injury',
  position: 'position',
  voice: 'voice',
};

const VALID_CHECK_NAMES = Object.keys(DEFAULT_CHECKS) as CheckName[];
const VALID_CHECK_SET = new Set<string>(VALID_CHECK_NAMES);

const HERE_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE_DIR, '../..');
const STUDIO_DIR = path.join(REPO_ROOT, 'studio');

type StudioHelpers = {
  insStopSet: (lang: string) => Set<string>;
  insBodySections: <T extends Record<string, unknown>>(sections: T[]) => T[];
  poemAlignOf: (s: Record<string, unknown>) => string;
  sectionLabel: (s: Record<string, unknown>) => string;
};

let cachedHelpers: Promise<StudioHelpers> | null = null;

/** Load studio's own `insStopSet`, `insBodySections`, `poemAlignOf`, and `sectionLabel` from `studio/src/generated/closure.js`. */
async function loadStudioHelpers(): Promise<StudioHelpers> {
  if (!cachedHelpers) {
    cachedHelpers = (async () => {
      const closureFile = path.join(STUDIO_DIR, 'src/generated/closure.js');
      if (!fs.existsSync(closureFile)) {
        execFileSync(process.execPath, [path.join(STUDIO_DIR, 'scripts/extract-studio.mjs')], {
          cwd: STUDIO_DIR,
          stdio: 'pipe',
        });
      }
      const mod = await import(pathToFileURL(closureFile).href);
      const c = mod.createClosure({ t: (k: string) => k, UI_STRINGS: {} });
      return {
        insStopSet: c.api.insStopSet as StudioHelpers['insStopSet'],
        insBodySections: c.api.insBodySections as StudioHelpers['insBodySections'],
        poemAlignOf: c.api.poemAlignOf as StudioHelpers['poemAlignOf'],
        sectionLabel: c.api.sectionLabel as StudioHelpers['sectionLabel'],
      };
    })();
  }
  return cachedHelpers;
}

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

/** Parse `meta.houseEditor` from a Beuk book defensively, matching studio/src/houseEditor/store.ts. */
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

function findDuplicateNames(names: readonly string[]): { name: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const n of names) counts.set(n, (counts.get(n) ?? 0) + 1);
  return [...counts.entries()]
    .filter(([, c]) => c > 1)
    .map(([name, count]) => ({ name, count }));
}

function buildInputForBook(
  book: BookV1,
  helpers: StudioHelpers,
): { input: Input; dismissed: Dismissal[]; chapterTitles: Map<string, string>; chapters: string[] } {
  const entries = book.bible?.entries ?? [];
  const namesOf = (e: { name: string; aliases?: string[] }): string[] => [e.name, ...(e.aliases ?? [])].filter(Boolean);
  const people: Person[] = entries
    .filter((e) => e.type === 'character' && e.name)
    .map((e) => ({ id: e.id, name: e.name, names: namesOf(e) }));
  const places = entries.filter((e) => e.type === 'place' && e.name).flatMap(namesOf);
  const marks = readMarksFromMeta(book.meta as unknown as Rec);

  const chapterTitles = new Map<string, string>();
  const chapters: string[] = [];
  const bodySections = helpers
    .insBodySections(book.sections as unknown as Rec[])
    .filter((s) => !helpers.poemAlignOf(s)) as unknown as BookV1['sections'];

  const sections = bodySections.map((s) => {
    const title = sectionTitle(s);
    chapterTitles.set(s.id, title);
    chapters.push(title);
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
      label: helpers.sectionLabel(s as unknown as Rec),
      content: s.content ?? '',
      ...(cards.length ? { sceneCards: cards } : {}),
    };
  });

  const lang = book.meta.language || 'en';
  return {
    dismissed: marks.dismissed,
    chapterTitles,
    chapters,
    input: {
      sections,
      lang,
      people,
      names: entries.flatMap(namesOf),
      ...(places.length ? { places } : {}),
      secrets: marks.secrets,
      stop: helpers.insStopSet(lang),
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
export async function countBookWords(book: BookV1): Promise<number> {
  const helpers = await loadStudioHelpers();
  const body = helpers
    .insBodySections(book.sections as unknown as Rec[])
    .filter((s) => !helpers.poemAlignOf(s)) as unknown as BookV1['sections'];
  const rs = readSections(
    body.map((s) => ({ id: s.id, label: sectionTitle(s), content: s.content ?? '' })),
  );
  let total = 0;
  for (const r of rs) {
    total += tokens(r.text, 0, r.text.length).length;
  }
  return total;
}

/** Parse `--checks object,injury,position` into a CheckSwitches object and sorted list of requested check names. */
export function parseChecksList(raw: string): { switches: CheckSwitches; names: CheckName[] } {
  const parts = raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.length) {
    throw new Error(`--checks requires at least one check name (${VALID_CHECK_NAMES.join(', ')}).`);
  }
  const switches: CheckSwitches = { ...DEFAULT_CHECKS };
  const seen = new Set<CheckName>();
  for (const p of parts) {
    if (!VALID_CHECK_SET.has(p)) {
      throw new Error(`Unknown check "${p}". Allowed checks: ${VALID_CHECK_NAMES.join(', ')}.`);
    }
    const name = p as CheckName;
    switches[name] = true;
    seen.add(name);
  }
  return { switches, names: [...seen] };
}

/** Validate that every requested check has its required skill trained in `skills` and supported by the runner. */
export function assertChecksSupportedBySkills(names: readonly CheckName[], skills: readonly ModelSkill[]): void {
  for (const check of names) {
    const need = CHECK_REQUIRED_SKILL[check];
    if (!skills.includes(need)) {
      throw new Error(`Check "${check}" requires skill "${need}", which this model did not train (trained skills: ${skills.join(', ')}).`);
    }
    if (!RUNNER_SUPPORTED_SKILLS.includes(need)) {
      throw new Error(`Check "${check}" requires skill "${need}", which the runner cannot read yet.`);
    }
  }
}

/** Load a trained model directory (`aris.json`, `aris.onnx`, tokenizer files) into the studio's own SceneReader. */
export async function loadModelReader(
  modelDir: string,
  checks: CheckSwitches,
  requestedNames: readonly CheckName[],
): Promise<{ reader: SceneReader; dispose: () => Promise<void>; resolvedDir: string }> {
  const resolvedDir = path.resolve(modelDir);
  const cardPath = path.join(resolvedDir, 'aris.json');
  const onnxPath = path.join(resolvedDir, 'aris.onnx');
  const tokJsonPath = path.join(resolvedDir, 'tokenizer.json');
  const tokCfgPath = path.join(resolvedDir, 'tokenizer_config.json');
  for (const p of [cardPath, onnxPath, tokJsonPath, tokCfgPath]) {
    if (!fs.existsSync(p)) {
      throw new Error(`Model directory "${resolvedDir}" is missing required file: ${path.basename(p)}.`);
    }
  }

  const card = parseModelCard(JSON.parse(fs.readFileSync(cardPath, 'utf8')));
  assertChecksSupportedBySkills(requestedNames, card.skills);

  const tokMod = await import(
    pathToFileURL(path.join(STUDIO_DIR, 'node_modules/@huggingface/tokenizers/dist/tokenizers.mjs')).href
  );
  const TokenizerCtor = tokMod.Tokenizer as new (json: unknown, cfg: unknown) => TokenizerLike;
  const tokenizer = new TokenizerCtor(
    JSON.parse(fs.readFileSync(tokJsonPath, 'utf8')),
    JSON.parse(fs.readFileSync(tokCfgPath, 'utf8')),
  );

  const ortMod = await import(
    pathToFileURL(path.join(STUDIO_DIR, 'node_modules/onnxruntime-web/dist/ort.node.min.mjs')).href
  );
  const ort = (ortMod.default ?? ortMod) as typeof import('onnxruntime-web');
  const distUrl = pathToFileURL(path.join(STUDIO_DIR, 'node_modules/onnxruntime-web/dist')).href;
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.proxy = false;
  ort.env.wasm.wasmPaths = distUrl.endsWith('/') ? distUrl : `${distUrl}/`;

  const modelBytes = new Uint8Array(fs.readFileSync(onnxPath));
  const ortSession = await ort.InferenceSession.create(modelBytes, { executionProviders: ['wasm'] });

  const session: OnnxSessionLike = {
    async run(inputs: ModelRunInputs): Promise<ModelRunOutputs> {
      const feeds: Record<string, InstanceType<typeof ort.Tensor>> = {
        input_ids: new ort.Tensor('int64', inputs.input_ids, [1, inputs.length]),
        attention_mask: new ort.Tensor('int64', inputs.attention_mask, [1, inputs.length]),
        focus: new ort.Tensor('int64', inputs.focus, [1, inputs.length]),
      };
      const raw = await ortSession.run(feeds);
      const pickTensor = (name: string) => {
        const t = raw[name];
        if (!t) throw new Error(`Model output missing tensor "${name}".`);
        return { data: t.data as Float32Array, dims: t.dims };
      };
      return {
        change: pickTensor('change'),
        kind: pickTensor('kind'),
        weather: pickTensor('weather'),
        verdict: pickTensor('verdict'),
        when: pickTensor('when'),
        spans: pickTensor('spans'),
      };
    },
    dispose: () => ortSession.release(),
  };

  const reader = createModelSceneReader({
    revision: path.basename(resolvedDir),
    card,
    tokenizer,
    session,
    checks,
  });

  return {
    reader,
    resolvedDir,
    dispose: async () => {
      await ortSession.release();
    },
  };
}

function createExamMemoryCache(): SceneCacheStore {
  const byBook = new Map<string, Map<string, SceneReading>>();
  return {
    async get(bookId, fp) {
      return byBook.get(bookId)?.get(fp) ?? null;
    },
    async put(bookId, fp, reading) {
      let m = byBook.get(bookId);
      if (!m) {
        m = new Map();
        byBook.set(bookId, m);
      }
      m.set(fp, reading);
      return true;
    },
    async prune(bookId, keep) {
      const m = byBook.get(bookId);
      if (!m) return;
      for (const k of [...m.keys()]) if (!keep.has(k)) m.delete(k);
    },
    async dropBook(bookId) {
      byBook.delete(bookId);
    },
  };
}

export async function runExamOnBooks(opts: {
  cleanBook: BookV1;
  plantedBook: BookV1;
  reader?: SceneReader | null;
  checks?: Partial<CheckSwitches>;
}): Promise<ExamResult> {
  const helpers = await loadStudioHelpers();
  const cleanWords = await countBookWords(opts.cleanBook);
  const plantedWords = await countBookWords(opts.plantedBook);
  if (cleanWords < 1) {
    throw new Error('Clean copy has no body words. Pass a real Beuk backup or book JSON with body chapters.');
  }
  if (plantedWords < 1) {
    throw new Error('Planted copy has no body words. Pass a real Beuk backup or book JSON with body chapters.');
  }

  const lines: ExamFlagLine[] = [];
  let cleanChapters: string[] = [];
  let plantedChapters: string[] = [];
  const cache = createExamMemoryCache();

  for (const [copy, book] of [
    ['clean', opts.cleanBook],
    ['planted', opts.plantedBook],
  ] as const) {
    const { input, dismissed, chapterTitles, chapters } = buildInputForBook(book, helpers);
    if (copy === 'clean') cleanChapters = chapters;
    else plantedChapters = chapters;

    let report;
    if (opts.reader) {
      const res = await readBookWithEngine({
        bookId: `exam-${copy}-${book.meta.bookId || 'book'}`,
        input,
        reader: opts.reader,
        checks: opts.checks,
        cache,
      });
      if (res.stats.failed > 0) {
        throw new Error(
          `Exam failed on ${copy} copy: ${res.stats.failed} of ${res.stats.scenes} scenes could not be read` +
            (res.stats.startupError ? ` (${res.stats.startupError})` : '') +
            '.',
        );
      }
      report = res.report;
    } else {
      report = read(input);
    }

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

  return {
    lines,
    cleanWords,
    plantedWords,
    chapters: cleanChapters,
    duplicateChapters: findDuplicateNames(cleanChapters),
    plantedDuplicateChapters: findDuplicateNames(plantedChapters),
  };
}

/** Read and unwrap a Beuk backup file (`.beuk-backup.json` or raw book v1 JSON). */
export function loadBackup(filePath: string): BookV1 {
  const raw = JSON.parse(fs.readFileSync(filePath, 'utf8'));
  const parsed = readBook(unwrapBackup(raw));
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
  let modelDir = '';
  let checksArg = '';
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!;
    if (a === '--out' && args[i + 1]) outPath = args[++i]!;
    else if (a === '--model' && args[i + 1]) modelDir = args[++i]!;
    else if (a === '--checks' && args[i + 1]) checksArg = args[++i]!;
    else if (!a.startsWith('-')) {
      if (!cleanPath) cleanPath = a;
      else if (!plantedPath) plantedPath = a;
    } else {
      throw new Error(`Unknown or incomplete option: ${a}`);
    }
  }
  if (!cleanPath || !plantedPath) {
    console.error(
      'Usage: npx tsx tools/house-editor/exam.ts <clean-backup.json> <planted-backup.json> [--out flags.jsonl] [--model <dir> --checks object,injury,position]',
    );
    process.exit(1);
  }
  if (checksArg && !modelDir) {
    throw new Error('--checks requires --model <folder>.');
  }
  if (modelDir && !checksArg) {
    throw new Error('--model requires --checks <comma-separated list, e.g. object,injury,position>.');
  }

  const cleanBook = loadBackup(path.resolve(cleanPath));
  const plantedBook = loadBackup(path.resolve(plantedPath));

  let loaded: { reader: SceneReader; dispose: () => Promise<void>; resolvedDir: string } | null = null;
  let checks: CheckSwitches | undefined;
  let checkNames: CheckName[] = [];

  try {
    if (modelDir) {
      const parsedChecks = parseChecksList(checksArg);
      checks = parsedChecks.switches;
      checkNames = parsedChecks.names;
      loaded = await loadModelReader(modelDir, checks, checkNames);
      console.log(`Model: ${loaded.resolvedDir}`);
      console.log(`Checks: ${checkNames.join(', ')}`);
    } else {
      console.log('Model: none (rules only)');
      console.log('Checks: rules only');
    }

    const res = await runExamOnBooks({
      cleanBook,
      plantedBook,
      reader: loaded?.reader ?? null,
      checks,
    });

    const resolvedOut = path.resolve(outPath);
    fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
    const body = res.lines.map((l) => JSON.stringify(l)).join('\n') + (res.lines.length ? '\n' : '');
    fs.writeFileSync(resolvedOut, body, 'utf8');

    console.log(`Chapters (${res.chapters.length}):`);
    for (const ch of res.chapters) {
      console.log(ch);
    }
    if (res.duplicateChapters.length) {
      const listStr = res.duplicateChapters.map((d) => `"${d.name}" (x${d.count})`).join(', ');
      console.log(`Warning: duplicate chapter names in clean copy: ${listStr}`);
    }
    if (res.plantedDuplicateChapters.length) {
      const listStr = res.plantedDuplicateChapters.map((d) => `"${d.name}" (x${d.count})`).join(', ');
      console.log(`Warning: duplicate chapter names in planted copy: ${listStr}`);
    }
    console.log(`Clean copy word count: ${res.cleanWords}`);
    console.log(`Wrote ${res.lines.length} flags to ${resolvedOut}`);
  } finally {
    if (loaded) await loaded.dispose();
  }
}

const isEntrypoint = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
