/* The blog desk's files (tools/blogeditor.spec, sections 1 and 4): the published posts and the drafts under one
   content root (content/blog/en, or a test's copy), and a published post copied into a draft. Writes only inside
   that root, and only into _draft-<slug> folders. */
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, utimesSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { parsePost, type BlogContent, type BlogPost } from '../../../src/blog/content.js';
import { frontMatter } from '../../../src/weekly/content.js';

export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The files a post folder holds (spec 1.1); a copy takes these and nothing else. */
const POST_FILE = /^(?:post\.html|thumb(?:-640)?\.jpg|pic-\d+(?:-640)?\.jpg)$/;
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

export interface DraftCard {
  slug: string;
  dir: string;
  /** When post.html was last saved (ms). */
  saved: number;
  post: BlogPost | null;
  /** Why the draft cannot be read, in words, when it cannot. */
  problem: string | null;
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
    try {
      out.push({ slug, dir, saved, post: loadDraft(root, slug), problem: null });
    } catch (e) {
      out.push({ slug, dir, saved, post: null, problem: (e as Error).message.replace(/^.*?post\.html: /, '') });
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
