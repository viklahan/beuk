/* The blog desk's files (tools/blogeditor.spec, sections 1 and 4): the published posts and the drafts under one
   content root (content/blog/en, or a test's copy), and a published post copied into a draft. Writes only inside
   that root, and only into _draft-<slug> folders. */
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import path from 'node:path';
import { parsePost, type BlogContent, type BlogPost } from '../../../src/blog/content.js';
import { frontMatter } from '../../../src/weekly/content.js';
import { parseArticle } from './article.js';

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The files a post folder holds (spec 1.1); a copy takes these and nothing else. */
export const POST_FILE = /^(?:post\.html|thumb(?:-640)?\.jpg|pic-\d+(?:-640)?\.jpg)$/;
export const draftFolder = (slug: string) => `_draft-${slug}`;

const newestFirst = (a: BlogPost, b: BlogPost) => (a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1);
function content(posts: BlogPost[]): BlogContent {
  posts.sort(newestFirst);
  return { posts, bySlug: new Map(posts.map((p) => [p.slug, p])), stamp: '' };
}

/** The published posts, as src/blog/content.ts loadBlogContent reads them, from any root: the same folders
 *  skipped, and the same refusals (parsePost throws on a post folder without its date, as the blog does). */
export function loadPublished(root: string): BlogContent {
  const posts: BlogPost[] = [];
  for (const folder of readdirSync(root).sort()) {
    const dir = path.join(root, folder);
    if (folder.startsWith('.') || folder.startsWith('_') || !statSync(dir).isDirectory()) continue;
    const file = path.join(dir, 'post.html');
    if (!existsSync(file)) continue;
    posts.push(parsePost(readFileSync(file, 'utf8'), file, folder, dir));
  }
  const c = content(posts);
  if (c.bySlug.size !== posts.length) throw new Error('two published posts share an address');
  return c;
}

/** The pull request a draft went into (slice 3, spec 5.6): kept beside its post.html, which no copy of a post takes. */
export const PR_MARK = '.desk-pr.json';
export interface PrMark {
  /** null: the branch is on GitHub, and gh could not open its pull request (it is found by the branch). */
  number: number | null;
  url: string | null;
  branch: string;
  folder: string;
  base: string | null;
  /** The draft's files' hash when the pull request was opened: a later change is only in the draft. */
  stamp: string;
  /** The git object of the article's post.html as the pull request left it: main has the article once it has this. */
  blob: string;
  at: string;
}
export function readPrMark(dir: string): PrMark | null {
  try {
    const m = JSON.parse(readFileSync(path.join(dir, PR_MARK), 'utf8')) as PrMark;
    const numbered = (typeof m.number === 'number' && typeof m.url === 'string') || (m.number === null && m.url === null);
    return numbered && typeof m.branch === 'string' && typeof m.folder === 'string' && typeof m.blob === 'string' ? m : null;
  } catch {
    return null;
  }
}

export interface DraftCard {
  slug: string;
  dir: string;
  /** When post.html was last saved (ms). */
  saved: number;
  post: BlogPost | null;
  /** Why the draft cannot be read, in words, when it cannot. */
  problem: string | null;
  /** The pull request it went into, if it went into one. */
  pr: PrMark | null;
  /** Whether the draft has its lead picture's 640 copy, for its card on the desk's first screen. */
  thumb?: boolean;
}

/** A draft read as the blog would read it once published: parsePost with the dated folder it would get. */
export function loadDraft(root: string, slug: string): BlogPost {
  if (!SLUG.test(slug)) throw new Error(`"${slug}" is not an address`);
  const dir = path.join(root, draftFolder(slug));
  const file = path.join(dir, 'post.html');
  if (!existsSync(file)) throw new Error(`there is no draft of ${slug}`);
  const source = readFileSync(file, 'utf8');
  const date = frontMatter(source, file).meta.date;
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`${file}: front matter needs "date", as YYYY-MM-DD`);
  return parsePost(source, file, `${date}-${slug}`, dir);
}

/** Every draft, most recently saved first, each read or with its reason. */
export function listDrafts(root: string): DraftCard[] {
  const out: DraftCard[] = [];
  for (const folder of readdirSync(root)) {
    const slug = folder.startsWith('_draft-') ? folder.slice('_draft-'.length) : '';
    const dir = path.join(root, folder);
    if (!SLUG.test(slug) || !statSync(dir).isDirectory() || !existsSync(path.join(dir, 'post.html'))) continue;
    const saved = statSync(path.join(dir, 'post.html')).mtimeMs;
    const thumb = existsSync(path.join(dir, 'thumb-640.jpg'));
    try {
      out.push({ slug, dir, saved, post: loadDraft(root, slug), problem: null, pr: readPrMark(dir), thumb });
    } catch (e) {
      out.push({ slug, dir, saved, post: null, problem: (e as Error).message.replace(/^.*?post\.html: /, ''), pr: readPrMark(dir), thumb });
    }
  }
  return out.sort((a, b) => b.saved - a.saved);
}

/** The blog as it would be with the draft published: the draft in its place, replacing the post it was copied from. */
export function withDraft(published: BlogContent, draft: BlogPost): BlogContent {
  return content([...published.posts.filter((p) => p.slug !== draft.slug), draft]);
}

/** Windows refuses a rename for a moment while another program (a virus scan, the search indexer) holds a file
 *  that was just written: try again, for about two seconds in all, before giving up. */
const BUSY = new Set(['EPERM', 'EBUSY', 'EACCES']);
function patiently(act: () => void): void {
  for (let i = 0; ; i++) {
    try {
      return act();
    } catch (e) {
      if (i >= 8 || !BUSY.has((e as NodeJS.ErrnoException).code ?? '')) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (i + 1));
    }
  }
}
const removeQuietly = (dir: string) => {
  try {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  } catch {
    // left as _draft-~…: ignored by git, skipped by the blog and the drafts list
  }
};

/** Copy a published post into _draft-<slug>. The live folder is only read. A draft folder that is already there,
 *  even one that lost its post.html, is replaced only when asked to ('exists' otherwise). The copy is made beside
 *  it first and the old draft only steps aside, so whatever fails, a draft is never lost: at worst it is left in
 *  the _draft-~old-… folder the error names. */
export function importToDraft(root: string, slug: string, replace = false): 'made' | 'replaced' | 'exists' {
  if (!SLUG.test(slug)) throw new Error(`"${slug}" is not an address`);
  const post = loadPublished(root).bySlug.get(slug); // the folder the blog serves, not another folder with its name
  if (!post) throw new Error(`there is no published post at /blog/${slug}`);
  const draft = path.join(root, draftFolder(slug));
  const had = existsSync(draft);
  if (had && !replace) return 'exists';
  // working folders named so that, if a crash ever left one, git ignores it (_draft-*), the blog skips it (_), and
  // the drafts list skips it ("~" is in no address)
  const tag = randomBytes(6).toString('hex');
  const tmp = path.join(root, `_draft-~copy-${tag}`);
  const old = path.join(root, `_draft-~old-${tag}`);
  mkdirSync(tmp);
  try {
    for (const f of readdirSync(post.dir)) {
      if (POST_FILE.test(f)) cpSync(path.join(post.dir, f), path.join(tmp, f));
    }
    // a copy keeps the file's time on Windows; the draft was saved now, and its card says so
    const now = new Date();
    utimesSync(path.join(tmp, 'post.html'), now, now);
    // the old draft steps aside, and comes back if the new one cannot take its place
    if (had) patiently(() => renameSync(draft, old));
    try {
      patiently(() => renameSync(tmp, draft));
    } catch (e) {
      if (had) {
        try {
          patiently(() => renameSync(old, draft));
        } catch {
          throw new Error(`the draft could not be replaced (${(e as Error).message}); the old draft is kept in ${old}`);
        }
      }
      throw e;
    }
  } catch (e) {
    removeQuietly(tmp);
    throw e;
  }
  if (had) removeQuietly(old); // the copy is in place; a folder that will not go yet is only clutter
  return had ? 'replaced' : 'made';
}

// ---------------------------------------------------------------- slice 2: writing a draft

/** A draft's version: its bytes' hash. A save names the version it was made over, so two windows never overwrite
 *  each other unseen. */
export const versionOf = (text: string | Buffer) => createHash('sha256').update(text).digest('hex').slice(0, 16);

/** Why a draft's new text must not be written, in words; null when it may. The text is the editor's whole file:
 *  LF line ends, its front matter, a final line break, and every locked block as it was read (spec 2: a block the
 *  desk cannot represent is kept byte for byte, never rewritten; the writer may only delete one). */
export function refusal(before: string, text: string): string | null {
  if (text.includes('\r')) return 'The text holds a carriage return: post.html has LF line ends only.';
  let blocks;
  try {
    blocks = parseArticle(text).blocks;
  } catch (e) {
    return `The text is not a post.html: ${(e as Error).message}.`;
  }
  const kept = new Map<string, number>();
  for (const b of parseArticle(before).blocks) if (b.kind === 'locked') kept.set(b.raw, (kept.get(b.raw) ?? 0) + 1);
  for (const b of blocks) {
    if (b.kind !== 'locked') continue;
    const n = kept.get(b.raw) ?? 0;
    if (!n) return `A locked block would be written in a form it was not read in, so nothing was saved: “${b.raw.slice(0, 60)}”.`;
    kept.set(b.raw, n - 1);
  }
  return null;
}

/** Write a file in the draft's folder whole or not at all: a working file beside it, then a rename over it. */
function writeWhole(file: string, data: string | Buffer): void {
  const tmp = path.join(path.dirname(file), `.~${path.basename(file)}-${randomBytes(6).toString('hex')}`);
  writeFileSync(tmp, data);
  try {
    patiently(() => renameSync(tmp, file));
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

export function draftDir(root: string, slug: string): string {
  if (!SLUG.test(slug)) throw new Error(`"${slug}" is not an address`);
  return path.join(root, draftFolder(slug));
}

/** Save a draft's post.html over the version it was read at: 'stale' (and the version that is there) when the file
 *  changed since; the reason when the text is refused; else the new version. */
export function saveDraft(root: string, slug: string, version: string, text: string):
  { saved: string } | { stale: string } | { refused: string } {
  const file = path.join(draftDir(root, slug), 'post.html');
  const before = readFileSync(file, 'utf8');
  if (versionOf(before) !== version) return { stale: versionOf(before) };
  const no = refusal(before, text);
  if (no) return { refused: no };
  writeWhole(file, text);
  return { saved: versionOf(text) };
}

/** A new article's draft (spec 4): its folder and a post.html of empty blocks, dated as planned. */
export function newDraft(root: string, slug: string, date: string, text: string): string | null {
  if (!SLUG.test(slug)) return `“${slug}” is not an address: lower-case letters and numbers, joined by single hyphens.`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date) {
    return `“${date}” is not a date.`;
  }
  if (loadPublished(root).bySlug.has(slug)) return `/blog/${slug} is published. To change it, import it as a draft.`;
  const dir = path.join(root, draftFolder(slug));
  if (existsSync(dir)) return `There is already a draft at ${slug}.`;
  mkdirSync(dir);
  writeWhole(path.join(dir, 'post.html'), text);
  return null;
}

/** A new article's address, changed before it is published. A published article keeps its own (a new address for a
 *  live article is a moved post, MOVED_POSTS: not the desk's to make). */
export function moveDraft(root: string, slug: string, to: string): { moved: string } | { conflict: string } | { refused: string } {
  if (!SLUG.test(to)) return { refused: `“${to}” is not an address: lower-case letters and numbers, joined by single hyphens.` };
  const published = loadPublished(root).bySlug;
  if (published.has(slug)) return { conflict: 'A published article keeps its address.' };
  if (published.has(to)) return { conflict: `/blog/${to} is published already.` };
  if (existsSync(path.join(root, draftFolder(to)))) return { conflict: `There is already a draft at ${to}.` };
  patiently(() => renameSync(draftDir(root, slug), path.join(root, draftFolder(to))));
  return { moved: to };
}

// ---------------------------------------------------------------- slice 2: pictures (spec 1.1, write_pictures)

/** The Python the desk makes pictures with: one with Pillow, for tools/blog/import_post.py's write_pictures. */
export const python = () => process.env.DESK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const PICTURES = `import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
from import_post import write_pictures
w, h = write_pictures(Path(sys.argv[2]), Path(sys.argv[3]), sys.argv[4])
print(w, h)`;
const NO_PILLOW = 'Pictures are made by the importer’s write_pictures, which needs Python with Pillow. Start the desk with DESK_PYTHON set to such a Python.';

/** The desk's Python, run with the importer's flags (-I -X utf8); missing when there is no such Python. */
function runPython(args: string[]): Promise<{ code: number | null; out: string; err: string; missing: boolean }> {
  return new Promise((resolve) => {
    const p = spawn(python(), ['-I', '-X', 'utf8', ...args], { windowsHide: true });
    let out = '';
    let err = '';
    p.stdout.on('data', (c: Buffer) => (out += c));
    p.stderr.on('data', (c: Buffer) => (err += c));
    p.on('error', () => resolve({ code: null, out, err, missing: true }));
    p.on('close', (code) => resolve({ code, out, err, missing: false }));
  });
}

/** A picture for the draft, made from the bytes given: pic-<n>.jpg at the next free number, or (lead) thumb.jpg, each
 *  with its 640 copy. Both files come into place only once both are written. */
export async function makePicture(root: string, slug: string, bytes: Buffer, lead: boolean):
  Promise<{ file: string; width: number; height: number } | { refused: string }> {
  const dir = draftDir(root, slug);
  const tag = randomBytes(6).toString('hex');
  const upload = path.join(dir, `.~upload-${tag}`);
  const stem = `.~pic-${tag}`;
  const made = [`${stem}.jpg`, `${stem}-640.jpg`].map((f) => path.join(dir, f));
  writeFileSync(upload, bytes);
  try {
    const run = await runPython(['-c', PICTURES, path.join(import.meta.dirname, '..'), upload, dir, stem]);
    if (run.missing || /No module named 'PIL'/.test(run.err)) return { refused: NO_PILLOW };
    if (run.code !== 0) {
      return { refused: /UnidentifiedImageError|cannot identify image/.test(run.err) ? 'That file is not a picture Pillow can read.' : `The picture could not be made: ${run.err.trim().split('\n').pop()}` };
    }
    const [width, height] = run.out.trim().split(/\s+/).map(Number);
    let name = 'thumb';
    if (!lead) {
      const taken = readdirSync(dir).map((f) => /^pic-(\d+)(?:-640)?\.jpg$/.exec(f)?.[1]).filter(Boolean).map(Number);
      const used = [...readFileSync(path.join(dir, 'post.html'), 'utf8').matchAll(/src="pic-(\d+)\.jpg"/g)].map((m) => Number(m[1]));
      name = `pic-${Math.max(0, ...taken, ...used) + 1}`;
    }
    patiently(() => renameSync(made[1], path.join(dir, `${name}-640.jpg`)));
    patiently(() => renameSync(made[0], path.join(dir, `${name}.jpg`)));
    return { file: `${name}.jpg`, width, height };
  } finally {
    for (const f of [upload, ...made]) rmSync(f, { force: true });
  }
}

// ---------------------------------------------------------------- slice 3: a writer's post folder (spec 4)

/** How import_post.py names a post folder: it refuses any other. */
const POST_FOLDER = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;
const IMPORTER = path.join(import.meta.dirname, '..', 'import_post.py');

export type FolderImport =
  | { done: 'made' | 'replaced'; slug: string; said: string[] }
  | { done: 'exists'; slug: string }
  | { refused: string; said: string[] };

/** A writer's post folder brought into a draft through tools/blog/import_post.py, as it is: it writes into a working
 *  folder of the desk's (--out), on the folder's date (--date-from-folder, as the blog's posts are served since
 *  2026-12-04), and what it wrote becomes _draft-<slug>. The writer's folder is only read; its fact-check.md never
 *  leaves it, as the importer copies none. A draft already there is replaced only when asked. */
export async function importFolder(root: string, folder: string, replace = false): Promise<FolderImport> {
  const dir = path.resolve(folder.trim() || '.');
  let isDir = false;
  try {
    isDir = !!folder.trim() && statSync(dir).isDirectory();
  } catch {
    // said below
  }
  if (!isDir) return { refused: `There is no folder at ${folder.trim() || '(nothing given)'}.`, said: [] };
  const m = POST_FOLDER.exec(path.basename(dir));
  if (!m || !SLUG.test(m[2])) return { refused: `A post folder is named YYYY-MM-DD-slug, in lower case, as the importer reads them: “${path.basename(dir)}” is not.`, said: [] };
  const slug = m[2];
  const draft = path.join(root, draftFolder(slug));
  const had = existsSync(draft);
  if (had && !replace) return { done: 'exists', slug };
  // the desk's working folders: git ignores them (_draft-*), the blog skips them (_), the drafts list too ("~")
  const tag = randomBytes(6).toString('hex');
  const out = path.join(root, `_draft-~import-${tag}`);
  const old = path.join(root, `_draft-~old-${tag}`);
  mkdirSync(out);
  try {
    const run = await runPython([IMPORTER, dir, '--out', out, '--date-from-folder']);
    const said = `${run.out}\n${run.err}`.split(/\r?\n/).filter((l) => l.trim());
    if (run.missing) return { refused: 'The importer needs Python. Start the desk with DESK_PYTHON set to a Python that has Pillow.', said };
    if (/No module named 'PIL'/.test(run.err)) return { refused: 'The importer makes the pictures with Pillow, which this Python does not have. Start the desk with DESK_PYTHON set to a Python that has it.', said };
    if (run.code !== 0) return { refused: 'The importer did not take this folder. What it said:', said };
    const made = path.join(out, path.basename(dir));
    if (!existsSync(path.join(made, 'post.html'))) return { refused: 'The importer wrote no article from this folder. What it said:', said };
    if (had) patiently(() => renameSync(draft, old));
    try {
      patiently(() => renameSync(made, draft));
    } catch (e) {
      if (had) {
        try {
          patiently(() => renameSync(old, draft));
        } catch {
          throw new Error(`the draft could not be replaced (${(e as Error).message}); the old draft is kept in ${old}`);
        }
      }
      throw e;
    }
    if (had) removeQuietly(old);
    return { done: had ? 'replaced' : 'made', slug, said };
  } finally {
    removeQuietly(out);
  }
}
