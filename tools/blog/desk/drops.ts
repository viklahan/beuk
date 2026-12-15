/* The desk's Bodega drops (V, 2026-12-15: "build it into the editor"): a drop is written, previewed and published
   from the same desk as a blog post. The format is the Bodega's own (src/drops/content.ts): drop.md and, beside it,
   its picture and its download. A draft is content/drops/en/_draft-<NNN>/, which the Bodega's loader never reads
   (it takes three-digit folders only) and git never sees (.gitignore). The desk writes only there, and publishing
   copies the draft into a fresh worktree of origin/main as content/drops/en/<NNN>/, checks it there with the
   Bodega's own checks and tests, and ends at an open pull request, as a blog post's does. */
import { randomBytes } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { checkDropsContent, DOWNLOAD_TYPES, DROP_TWISTS, loadDropsContent, parseDrop, SAFE_FILE, type Drop, type DropsContent } from '../../../src/drops/content.js';
import { frontMatter } from '../../../src/weekly/content.js';
import { addWorktree, forGitHub, isDay, removeWorktree, type Ran, type Setup, type Step } from './publish.js';

export const NNN = /^\d{3}$/;
export const pad = (n: number) => String(n).padStart(3, '0');
export const dropDraftFolder = (n: number) => `_draft-${pad(n)}`;
const DRAFT_FOLDER = /^_draft-(\d{3})$/;
const PICTURE_TYPES = new Set(['.jpg', '.jpeg', '.png', '.webp']);
/** The largest picture or download the desk takes. */
export const MAX_UPLOAD = 25 * 1024 * 1024;
export const DROP_MARK = '.desk-pr.json';

/** The drops' folder beside the blog's: <repo>/content/drops/en for <repo>/content/blog/en. */
export const dropsRootOf = (blogRoot: string) => path.resolve(blogRoot, '..', '..', 'drops', 'en');
export const dropDraftDir = (root: string, n: number) => path.join(root, dropDraftFolder(n));

/** What the drop form holds: drop.md, field by field. The three sections are the writer's own text. */
export interface DropFields {
  kind: 'prompt' | 'giveaway';
  title: string;
  deck: string;
  date: string;
  closes: string;
  button: string;
  picture: string;
  pictureAlt: string;
  file: string;
  small: string;
  /** Keys of DROP_TWISTS and DROP_REWARDS, or empty. */
  twist: string;
  reward: string;
  /** The AI tool that made the picture or download, or empty; marksChecked is the tick that every picture was
   *  opened at full size and none shows a visible mark. */
  aiMade: string;
  marksChecked: boolean;
  thing: string;
  steps: string[];
  craft: string;
}

const KIND_BUTTON = { prompt: 'Start it in Beuk', giveaway: 'Download it' } as const;

export function blankDrop(kind: DropFields['kind'], date: string): DropFields {
  return { kind, title: '', deck: '', date, closes: '', button: KIND_BUTTON[kind], picture: '', pictureAlt: '', file: '', small: '', twist: '', reward: '', aiMade: '', marksChecked: false, thing: '', steps: [], craft: '' };
}

/** One line of front matter: whitespace folded, and never a value frontMatter would read as a list. */
const oneLine = (v: string) => v.replace(/\s+/g, ' ').trim();
const lf = (t: string) => t.replace(/\r\n?/g, '\n').trim();

/** drop.md for the fields, in the order the Bodega's own drops are written. Empty fields are left out. */
export function dropText(n: number, f: DropFields): string {
  const head: Array<[string, string]> = [
    ['number', String(n)], ['kind', f.kind], ['title', f.title], ['deck', f.deck], ['date', f.date], ['closes', f.closes],
    ['button', f.button], ['picture', f.picture], ['pictureAlt', f.pictureAlt], ['file', f.file], ['small', f.small],
    ['twist', f.twist], ['reward', f.reward], ['aiMade', f.aiMade], ['marksChecked', f.marksChecked ? 'yes' : ''],
  ];
  const lines = ['---', ...head.map(([k, v]) => [k, oneLine(v)]).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`), '---'];
  const steps = f.steps.map((s) => oneLine(s.replace(/^\d+[.)]\s*/, ''))).filter(Boolean);
  const body = [`## The drop\n\n${lf(f.thing)}`, `## Take part\n\n${steps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`];
  if (lf(f.craft)) body.push(`## Craft note\n\n${lf(f.craft)}`);
  return `${lines.join('\n')}\n${body.join('\n\n')}\n`;
}

/** The fields drop.md holds, read back as the form shows them: the reverse of dropText. A file the form never wrote
 *  is read as far as it can be; what it cannot read stays in the sections as text, for the checks to name. */
export function readFields(text: string): DropFields {
  let meta: Record<string, unknown> = {};
  let body = text;
  try {
    ({ meta, body } = frontMatter(text, 'drop.md'));
  } catch {
    // no front matter: the whole file is the body
  }
  const s = (k: string) => (meta[k] === undefined || meta[k] === null ? '' : Array.isArray(meta[k]) ? `[${(meta[k] as unknown[]).join(', ')}]` : String(meta[k]));
  const parts = new Map<string, string>();
  const t = body.replace(/\r\n?/g, '\n');
  const heads = [...t.matchAll(/^## (.+)$/gm)];
  heads.forEach((h, i) => parts.set(h[1].trim(), t.slice(h.index! + h[0].length, heads[i + 1]?.index ?? t.length).trim()));
  return {
    kind: s('kind') === 'giveaway' ? 'giveaway' : 'prompt',
    title: s('title'), deck: s('deck'), date: s('date'), closes: s('closes'), button: s('button'),
    picture: s('picture'), pictureAlt: s('pictureAlt'), file: s('file'), small: s('small'),
    twist: s('twist'), reward: s('reward'), aiMade: s('aiMade'), marksChecked: s('marksChecked') === 'yes',
    thing: parts.get('The drop') ?? (heads.length ? '' : t.trim()),
    steps: (parts.get('Take part') ?? '').split('\n').map((l) => l.trim().replace(/^\d+[.)]\s*/, '')).filter(Boolean),
    craft: parts.get('Craft note') ?? '',
  };
}

export interface DropDraftCard {
  number: number;
  fields: DropFields;
  saved: number;
  problems: string[];
  pr: { number: number | null; url: string | null; branch: string } | null;
}

/** The published drops, as the Bodega reads them. */
export function loadPublishedDrops(root: string): DropsContent {
  return loadDropsContent(root);
}

/** The number the next drop takes: one past every drop, published or drafted. */
export function nextDropNumber(root: string): number {
  const published = existsSync(root) ? readdirSync(root).filter((f) => NNN.test(f)).map(Number) : [];
  const drafts = existsSync(root) ? readdirSync(root).map((f) => DRAFT_FOLDER.exec(f)).filter((m): m is RegExpExecArray => !!m).map((m) => Number(m[1])) : [];
  return Math.max(0, ...published, ...drafts) + 1;
}

export function hasDropDraft(root: string, n: number): boolean {
  return Number.isInteger(n) && n >= 1 && n <= 999 && existsSync(path.join(dropDraftDir(root, n), 'drop.md'));
}

/** The draft as the Bodega will read it once published, or why it cannot be read yet. */
export function readDropDraft(root: string, n: number): { drop: Drop } | { problem: string } {
  const dir = dropDraftDir(root, n);
  const file = path.join(dir, 'drop.md');
  try {
    // parseDrop names the folder by the number; the draft's files are in its own folder
    const drop = parseDrop(readFileSync(file, 'utf8'), file, path.join(root, pad(n)));
    return { drop: { ...drop, dir, source: `drop ${n}` } };
  } catch (e) {
    return { problem: (e as Error).message.replace(/^.*?drop\.md: /, '') };
  }
}

/** Every problem the Bodega's checks would raise with this draft among the published drops: as published, the
 *  publish's own content step runs the same checks on a copy of main. */
export function checkDropDraft(root: string, n: number): string[] {
  // every drop has a picture (V, 2026-12-15); the Bodega reads drops without one, the desk does not publish them
  const NO_PICTURE = 'add a picture: every drop has one, at the top of its page';
  const noPicture = !readFields(readFileSync(path.join(dropDraftDir(root, n), 'drop.md'), 'utf8')).picture;
  const read = readDropDraft(root, n);
  if ('problem' in read) return noPicture ? [NO_PICTURE, ...(/picture and pictureAlt/.test(read.problem) ? [] : [read.problem])] : [read.problem];
  let published: DropsContent;
  try {
    published = loadPublishedDrops(root);
  } catch (e) {
    return [`the published drops cannot be read: ${(e as Error).message}`];
  }
  if (published.all.some((d) => d.number === n)) return [`drop ${n} is published already; a new drop takes the next number`];
  const others = published.all;
  const problems = checkDropsContent({ ...published, all: [read.drop, ...others].sort((a, b) => b.number - a.number) })
    .map((p) => p.replace(/^.*?drop\.md: /, ''));
  // a draft ahead of a missing number: name the number it waits on, not the whole list
  // the plan's rotation rule: each twist at most once in ten drops
  if (read.drop.twist) {
    const last = others.filter((d) => d.number < n && d.number >= n - 9 && d.twist === read.drop.twist).map((d) => d.number);
    if (last.length) problems.push(`the twist "${DROP_TWISTS[read.drop.twist]}" was used by drop ${last.join(', ')}; each twist comes once in ten drops`);
  }
  if (noPicture) problems.unshift(NO_PICTURE);
  const max = Math.max(0, ...others.map((d) => d.number));
  if (n > max + 1) return [`drop ${n} needs drop${n - max > 2 ? 's' : ''} ${Array.from({ length: n - max - 1 }, (_, i) => max + 1 + i).join(', ')} published first`, ...problems.filter((p) => !/numbered from 1/.test(p))];
  return problems;
}

export function listDropDrafts(root: string): DropDraftCard[] {
  if (!existsSync(root)) return [];
  return readdirSync(root)
    .map((f) => DRAFT_FOLDER.exec(f))
    .filter((m): m is RegExpExecArray => !!m && existsSync(path.join(root, m[0], 'drop.md')))
    .map((m) => {
      const n = Number(m[1]);
      const file = path.join(root, m[0], 'drop.md');
      return { number: n, fields: readFields(readFileSync(file, 'utf8')), saved: statSync(file).mtimeMs, problems: checkDropDraft(root, n), pr: readDropMark(dropDraftDir(root, n)) };
    })
    .sort((a, b) => b.number - a.number);
}

export function readDropMark(dir: string): DropDraftCard['pr'] {
  try {
    const m = JSON.parse(readFileSync(path.join(dir, DROP_MARK), 'utf8')) as { number: number | null; url: string | null; branch: string };
    return { number: m.number, url: m.url, branch: m.branch };
  } catch {
    return null;
  }
}

/** A new drop draft with the next number: its kind and its day, every other field empty. */
export function newDropDraft(root: string, kind: string, date: string): { number: number } | { refused: string } {
  if (kind !== 'prompt' && kind !== 'giveaway') return { refused: 'A drop is a prompt or a giveaway.' };
  if (!isDay(date)) return { refused: 'The day it appears is a day on the calendar, like 2026-12-18.' };
  mkdirSync(root, { recursive: true });
  const n = nextDropNumber(root);
  if (n > 999) return { refused: 'The Bodega numbers its drops up to 999.' };
  const dir = dropDraftDir(root, n);
  mkdirSync(dir);
  writeFileSync(path.join(dir, 'drop.md'), dropText(n, blankDrop(kind, date)));
  return { number: n };
}

/** An uploaded file's name as the Bodega takes it: lower case, plain characters, its own extension kept. */
export function safeName(name: string): string {
  const base = path.basename(name.replace(/\\/g, '/')).toLowerCase();
  const ext = path.extname(base);
  const stem = base.slice(0, base.length - ext.length).replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+|[-.]+$/g, '').slice(0, 60) || 'file';
  return `${stem}${ext.replace(/[^a-z0-9.]/g, '')}`;
}

export interface Upload {
  name: string;
  bytes: Buffer;
}

/** Save the form: drop.md, and a picture or download sent with it. A file sent replaces the one the drop named,
 *  which is removed; a file the form asks to remove goes too. Every file stays inside the draft's own folder. */
export function saveDropDraft(root: string, n: number, f: DropFields, up: { picture?: Upload; file?: Upload; removePicture?: boolean; removeFile?: boolean }): { saved: true } | { refused: string } {
  const dir = dropDraftDir(root, n);
  if (!hasDropDraft(root, n)) return { refused: 'There is no such drop draft.' };
  const before = readFields(readFileSync(path.join(dir, 'drop.md'), 'utf8'));
  for (const [k, v] of Object.entries({ title: f.title, deck: f.deck, button: f.button, pictureAlt: f.pictureAlt, small: f.small })) {
    if (/^\s*\[.*\]\s*$/.test(v)) return { refused: `The ${k === 'pictureAlt' ? 'picture’s description' : k} cannot be wrapped in square brackets: the Bodega would read it as a list.` };
  }
  const next: DropFields = { ...f, picture: before.picture, file: before.file };
  const writes: Array<[string, Buffer]> = [];
  const gone: string[] = [];
  if (up.picture) {
    const name = safeName(up.picture.name);
    if (!PICTURE_TYPES.has(path.extname(name))) return { refused: 'The picture is a .jpg, .png or .webp file.' };
    if (up.picture.bytes.length > MAX_UPLOAD) return { refused: 'The picture is larger than 25 MB.' };
    if (before.picture && before.picture !== name) gone.push(before.picture);
    next.picture = name;
    writes.push([name, up.picture.bytes]);
  } else if (up.removePicture && before.picture) {
    gone.push(before.picture);
    next.picture = '';
    next.pictureAlt = '';
  }
  if (up.file) {
    const name = safeName(up.file.name);
    if (!DOWNLOAD_TYPES[path.extname(name)] || !SAFE_FILE.test(name)) return { refused: `The download is one of ${Object.keys(DOWNLOAD_TYPES).join(', ')}.` };
    if (up.file.bytes.length > MAX_UPLOAD) return { refused: 'The download is larger than 25 MB.' };
    if (before.file && before.file !== name) gone.push(before.file);
    next.file = name;
    writes.push([name, up.file.bytes]);
  } else if (up.removeFile && before.file) {
    gone.push(before.file);
    next.file = '';
  }
  // an AI-made download says so in its name (the drops plan, AI-made picture packs)
  if (next.aiMade.trim() && next.file && !next.file.includes('made-with-ai')) {
    const ext = path.extname(next.file);
    const named = `${next.file.slice(0, next.file.length - ext.length)}-made-with-ai${ext}`;
    const fresh = writes.find(([w]) => w === next.file);
    if (fresh) fresh[0] = named;
    else if (existsSync(path.join(dir, next.file))) renameSync(path.join(dir, next.file), path.join(dir, named));
    next.file = named;
  }
  if (next.picture && next.picture === next.file) return { refused: 'The picture and the download need different file names.' };
  // a prompt hands nothing out: its download and small print go when it stops being a giveaway
  if (next.kind === 'prompt') {
    if (next.file) gone.push(next.file);
    next.file = '';
    next.small = '';
  }
  for (const [name, bytes] of writes) {
    const tmp = path.join(dir, `.${name}.${randomBytes(4).toString('hex')}`);
    writeFileSync(tmp, bytes);
    renameSync(tmp, path.join(dir, name));
  }
  for (const name of new Set(gone)) {
    if (name === next.picture || name === next.file || !SAFE_FILE.test(name)) continue;
    const at = path.join(dir, name);
    if (existsSync(at) && statSync(at).isFile()) unlinkSync(at);
  }
  writeFileSync(path.join(dir, 'drop.md'), dropText(n, next));
  return { saved: true };
}

/** A file of the draft that the drop names, for the preview: its picture or its download, nothing else. */
export function dropDraftFile(root: string, n: number, name: string): string | null {
  if (!hasDropDraft(root, n) || !SAFE_FILE.test(name)) return null;
  const f = readFields(readFileSync(path.join(dropDraftDir(root, n), 'drop.md'), 'utf8'));
  if (name !== f.picture && name !== f.file) return null;
  const at = path.join(dropDraftDir(root, n), name);
  return existsSync(at) && statSync(at).isFile() ? at : null;
}

/** The type the desk serves a drop's file as. */
export const dropFileType = (name: string) => DOWNLOAD_TYPES[path.extname(name).toLowerCase()] ?? 'application/octet-stream';

/** The noon (UTC) of the day a drop appears: the preview shows a drop dated ahead as it will look on its day. */
export const onItsDay = (date: string) => new Date(`${date}T12:00:00Z`);

// ---------------------------------------------------------------- publishing a drop (as spec 5, for the Bodega)

export interface DropPublication {
  number: number;
  title: string;
  branch: string;
  prTitle: string;
  body: string;
  files: string[];
  state: 'checking' | 'checked' | 'failed' | 'opening' | 'opened';
  steps: Step[];
  base: string | null;
  worktree: string | null;
  pr: { number: number; url: string } | null;
}

const DROP_STEPS: Array<[string, string]> = [
  ['fetch', 'Fetch main from GitHub'],
  ['worktree', 'Make a clean copy of main'],
  ['write', 'Write the drop into it'],
  ['content', 'The Bodega’s content checks'],
  ['tests', 'The Bodega’s tests'],
  ['branch', 'Check the branch is free on GitHub'],
  ['commit', 'Commit the drop’s files'],
  ['push', 'Push the branch to GitHub'],
  ['pr', 'Open the pull request'],
];
const freshSteps = (): Step[] => DROP_STEPS.map(([id, name]) => ({ id, name, state: 'waiting', said: '' }));
const tail = (r: Ran) => (r.err || r.out).trim().split('\n').slice(-3).join(' ').slice(0, 400) || `it stopped with code ${r.code}`;

async function step<T>(p: DropPublication, id: string, act: (st: Step) => Promise<T>): Promise<T> {
  const st = p.steps.find((x) => x.id === id)!;
  st.state = 'running';
  try {
    const out = await act(st);
    if (st.state === 'running') st.state = 'passed';
    return out;
  } catch (e) {
    st.state = 'failed';
    st.said = (e as Error).message;
    throw e;
  }
}
async function git(s: Setup, cwd: string, ...args: string[]): Promise<string> {
  const r = await s.run('git', args, { cwd, env: s.env });
  if (r.code !== 0) throw new Error(tail(r));
  return r.out.trim();
}
const draftDirOf = (s: Setup, n: number) => dropDraftDir(path.join(s.repo, 'content', 'drops', 'en'), n);

/** The draft's files into the worktree as content/drops/en/<NNN>/: drop.md and the files it names, nothing else. */
export function writeDrop(wt: string, draftDir: string, n: number): { files: string[]; title: string } | { refused: string } {
  const en = path.join(wt, 'content', 'drops', 'en');
  const to = path.join(en, pad(n));
  if (existsSync(to)) return { refused: `main has drop ${n} already: the draft takes the next number. Make a new drop and copy this one's words into it.` };
  const f = readFields(readFileSync(path.join(draftDir, 'drop.md'), 'utf8'));
  const names = ['drop.md', f.picture, f.file].filter((x): x is string => !!x);
  for (const name of names) if (!existsSync(path.join(draftDir, name))) return { refused: `${name} is not in the draft's folder` };
  mkdirSync(to, { recursive: true });
  for (const name of names) copyFileSync(path.join(draftDir, name), path.join(to, name));
  return { files: names.map((x) => `content/drops/en/${pad(n)}/${x}`), title: f.title };
}

/** The Bodega's content checks on the worktree: every drop parses, and checkDropsContent finds nothing. */
export function dropContentChecks(wt: string): string[] {
  const en = path.join(wt, 'content', 'drops', 'en');
  try {
    return checkDropsContent(loadDropsContent(en)).map((m) => m.split(en).join('content/drops/en').replace(/\\/g, '/'));
  } catch (e) {
    return [(e as Error).message.split(en).join('content/drops/en').replace(/\\/g, '/')];
  }
}

/** tests/drops.test.ts in the worktree, with the checkout's packages (worktree/node.mjs), as the blog's test runs. */
export async function dropTests(s: Setup, wt: string): Promise<{ passed: boolean; said: string }> {
  const hook = pathToFileURL(path.join(import.meta.dirname, 'worktree', 'node.mjs')).href;
  const { NODE_TEST_CONTEXT: _, ...env } = s.env;
  const r = await s.run(process.execPath, ['--import', hook, '--test', '--test-reporter=spec', 'tests/drops.test.ts'], { cwd: wt, env: { ...env, DESK_PACKAGES: s.packages }, timeoutMs: 600_000 });
  const count = (k: string) => Number(new RegExp(`^ℹ ${k} (\\d+)$`, 'm').exec(r.out)?.[1] ?? NaN);
  const [tests, pass, fail] = [count('tests'), count('pass'), count('fail')];
  if (!Number.isFinite(tests)) return { passed: false, said: `the Bodega's test did not run: ${tail(r)}` };
  if (r.code === 0 && fail === 0) return { passed: true, said: `${pass} of ${tests} passed` };
  const names = [...new Set([...r.out.matchAll(/^✖ (.+?) \(\d[\d.]*m?s\)$/gm)].map((m) => m[1]))];
  return { passed: false, said: `${fail} of ${tests} failed: ${names.join('; ') || tail(r)}` };
}

export function dropPrBody(p: DropPublication, f: DropFields): string {
  const said = (id: string) => p.steps.find((x) => x.id === id)!;
  return forGitHub([
    `Drop No. ${p.number} for the Bodega, written in the blog desk: a ${f.kind}, “${oneLine(f.title)}”.`,
    '',
    `It appears at beuk.studio/bodega/${p.number} on ${f.date} (UTC), once this is merged and the site deployed${f.closes ? `, and closes after ${f.closes}` : ''}. Until its day it stays hidden.`,
    '',
    '**What goes into the repo**',
    '',
    ...p.files.map((x) => `- \`${x}\` (added)`),
    '',
    '**Checks**',
    '',
    ...['content', 'tests'].map((id) => `- ${said(id).name}: ${said(id).state}${said(id).said ? `, ${said(id).said}` : ''}`),
  ].join('\n')) + '\n';
}

async function runDropChecks(s: Setup, p: DropPublication): Promise<void> {
  const draftDir = draftDirOf(s, p.number);
  p.state = 'checking';
  p.steps = freshSteps();
  p.files = [];
  try {
    p.base = await step(p, 'fetch', async () => {
      await git(s, s.repo, 'fetch', 'origin', 'main');
      return git(s, s.repo, 'rev-parse', 'refs/remotes/origin/main');
    });
    p.worktree = await step(p, 'worktree', () => addWorktree(s, p.base!));
    await step(p, 'write', async (st) => {
      const w = writeDrop(p.worktree!, draftDir, p.number);
      if ('refused' in w) throw new Error(w.refused);
      p.files = w.files;
      p.title = w.title;
      p.prTitle = `Bodega: Drop No. ${p.number}, ${oneLine(w.title)}`;
      st.said = `content/drops/en/${pad(p.number)}`;
    });
    await step(p, 'content', async () => {
      const found = dropContentChecks(p.worktree!);
      if (found.length) throw new Error(found.join('; '));
    });
    await step(p, 'tests', async (st) => {
      const t = await dropTests(s, p.worktree!);
      if (!t.passed) throw new Error(t.said);
      st.said = t.said;
    });
    p.body = dropPrBody(p, readFields(readFileSync(path.join(draftDir, 'drop.md'), 'utf8')));
    p.state = 'checked';
  } catch {
    p.state = 'failed';
    if (p.worktree) await removeWorktree(s, p.worktree);
    p.worktree = null;
  }
}

export function checkDrop(s: Setup, n: number): { pub: DropPublication; done: Promise<void> } {
  const pub: DropPublication = { number: n, title: '', branch: `bodega/${pad(n)}`, prTitle: '', body: '', files: [], state: 'checking', steps: freshSteps(), base: null, worktree: null, pr: null };
  return { pub, done: runDropChecks(s, pub) };
}

const stateOf = (p: DropPublication): DropPublication['state'] => p.state;

/** "Open pull request": commit the drop's folder alone on the worktree's detached HEAD, push it to origin as
 *  bodega/<NNN> (never anywhere else), and open the pull request with gh. Never a merge, never a deploy. */
export async function openDrop(s: Setup, p: DropPublication): Promise<void> {
  if (p.state !== 'checked') return;
  p.state = 'opening';
  const draftDir = draftDirOf(s, p.number);
  const mark = (pr: { number: number; url: string } | null) =>
    writeFileSync(path.join(draftDir, DROP_MARK), `${JSON.stringify({ number: pr?.number ?? null, url: pr?.url ?? null, branch: p.branch, at: s.today() }, null, 2)}\n`);
  try {
    await git(s, s.repo, 'fetch', 'origin', 'main');
    if ((await git(s, s.repo, 'rev-parse', 'refs/remotes/origin/main')) !== p.base) {
      if (p.worktree) await removeWorktree(s, p.worktree);
      await runDropChecks(s, p);
      if (stateOf(p) !== 'checked') return;
      p.state = 'opening';
    }
    const wt = p.worktree!;
    await step(p, 'branch', async (st) => {
      const there = await s.run('git', ['ls-remote', '--exit-code', '--heads', 'origin', `refs/heads/${p.branch}`], { cwd: s.repo, env: s.env });
      if (there.code !== 0 && there.code !== 2) throw new Error(`GitHub could not be asked about ${p.branch}: ${tail(there)}`);
      if (there.code === 0) throw new Error(`${p.branch} is there already on GitHub: a pull request of this drop may be open. Close it and delete the branch first.`);
      st.said = `${p.branch} is free`;
    });
    await step(p, 'commit', async (st) => {
      await git(s, wt, 'add', '-A', '--', `content/drops/en/${pad(p.number)}`);
      const stray = [await git(s, wt, 'diff', '--name-only'), await git(s, wt, 'ls-files', '--others', '--exclude-standard')].filter(Boolean).join('\n');
      if (stray) throw new Error(`something else changed in the copy of main, and is not committed: ${stray.split('\n').join(', ')}`);
      await git(s, wt, 'commit', '-q', '-m', p.prTitle, '-m', 'Written in the blog desk. The checks are in the pull request.');
      st.said = await git(s, wt, 'rev-parse', '--short', 'HEAD');
    });
    await step(p, 'push', () => git(s, wt, 'push', '-q', 'origin', `HEAD:refs/heads/${p.branch}`));
    mark(null);
    await step(p, 'pr', async (st) => {
      const body = path.join(`${wt}-files`, 'pull-request.md');
      mkdirSync(path.dirname(body), { recursive: true });
      writeFileSync(body, p.body);
      const r = await s.run('gh', ['pr', 'create', '--base', 'main', '--head', p.branch, '--title', p.prTitle, '--body-file', body], { cwd: wt, env: s.env, timeoutMs: 180_000 });
      const url = /https:\/\/\S+\/pull\/(\d+)/.exec(r.out);
      if (r.code !== 0 || !url) throw new Error(`the branch is on GitHub, but the pull request could not be opened: ${tail(r)}. Open it on GitHub from ${p.branch}.`);
      p.pr = { number: Number(url[1]), url: url[0] };
      st.said = `#${p.pr.number}`;
    });
    mark(p.pr);
    p.state = 'opened';
  } catch {
    p.state = 'failed';
  } finally {
    if (p.worktree && stateOf(p) !== 'checked') {
      await removeWorktree(s, p.worktree);
      p.worktree = null;
    }
  }
}

/** Remove a drop draft (once its pull request is merged, or because it is not wanted): a person's click only. */
export function removeDropDraft(root: string, n: number): void {
  if (!hasDropDraft(root, n)) return;
  rmSync(dropDraftDir(root, n), { recursive: true, force: true, maxRetries: 5 });
}
