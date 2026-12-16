/* The blog desk (tools/blogeditor.spec): a founders-only local tool for the articles of beuk.studio/blog.

     npm run desk          stops any other desk on this machine, then serves it on http://127.0.0.1:8095 (or the
                           first free port above): one desk at a time (others.ts)

   Slice 1, the read-only desk: the articles, a published article copied into a draft, and the preview through the
   blog's own renderer and blog.css. It answers on this machine only, refuses a request made under another site's
   name, and takes a form only with the token of this run, so no other page open in the browser can make it write.
   It writes only _draft-<slug> folders inside the content root. */
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { blogDir, type BlogContent } from '../../../src/blog/content.js';
import { blogCssHref, renderBlogIndex, renderBlogPost } from '../../../src/blog/render.js';
import { released, type Drop, type DropsContent } from '../../../src/drops/content.js';
import { renderDrop, renderDrops } from '../../../src/drops/render.js';
import { MARK } from '../../../src/school/render.js';
import type { Config } from '../../../src/config.js';
import { frontMatter } from '../../../src/weekly/content.js';
import { newArticleText } from './editor/convert.js';
import {
  articlesScreen, cannotShowScreen, copiedScreen, editorScreen, folderImportedScreen, folderRefusedScreen, folderReplaceScreen, importScreen, messageScreen, newScreen,
  previewScreen, publishScreen, replaceScreen, type View,
} from './pages.js';
import { stopOtherDesks } from './others.js';
import {
  checkDrop, checkDropDraft, dropDraftFile, dropDraftFolder, dropFileType, dropsRootOf, hasDropDraft, listDropDrafts, loadPublishedDrops, MAX_UPLOAD,
  newDropDraft, onItsDay, openDrop, readDropDraft, readDropMark, readFields, removeDropDraft, dropDraftDir, saveDropDraft, type DropFields, type DropPublication, type Upload,
  dropFieldsOf, editPublishedDrop, isDropEdit, liveDrop, removeUnpublishMark, unpublishDir, unpublishProblem,
} from './drops.js';
import { dropEditScreen, dropPublishScreen, dropsScreen, dropUnpublishScreen } from './droppages.js';
import { pdfOptions, printPdf } from './pdf.js';
import { check, forgetPr, mergedState, open, publishDate, removeDraft, removeWorktree, runCommand, suggestedDate, sweepWorktrees, type Merged, type Publication, type Setup } from './publish.js';
import { checkArticle, pagePlaced } from './rules.js';
import {
  draftDir, draftFolder, importFolder, importToDraft, listDrafts, loadDraft, loadPublished, makePicture, moveDraft, newDraft, python, readPrMark, saveDraft, SLUG,
  versionOf, withDraft,
} from './store.js';

const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
const HERE = import.meta.dirname;
/** What the blog's pages ask for, read-only from the repo: the site's sheets, stamp and fonts. */
const STATIC: Record<string, string> = { '/site/': path.join(REPO, 'client', 'site'), '/assets/': path.join(REPO, 'client', 'assets') };
const TYPES: Record<string, string> = {
  '.css': 'text/css; charset=utf-8', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.otf': 'font/otf', '.ico': 'image/x-icon',
};
/** The picture files of a post or a draft (spec 1.1). */
const PICTURE_FILE = /^(?:thumb|pic-\d+)(?:-640)?\.jpg$/;

export interface Desk {
  base: string;
  /** The address the server is bound to, as the operating system reports it. */
  address: string;
  close(): Promise<void>;
}
/** An article's page, as the site serves it, runs no script; nor do the desk's own pages, but the editor's. */
const PAGE_POLICY = "frame-ancestors 'self'; script-src 'none'";

/** The editor's packages: the root's ProseMirror and D6's three (V, 2026-12-07), served from node_modules by name
 *  only, as the ES modules they ship. The import map names them for the browser: no bundler. */
const PACKAGES = ['prosemirror-model', 'prosemirror-state', 'prosemirror-view', 'prosemirror-transform', 'prosemirror-history',
  'prosemirror-commands', 'prosemirror-keymap', 'orderedmap', 'rope-sequence', 'w3c-keyname'];
const IMPORT_MAP = JSON.stringify({ imports: Object.fromEntries(PACKAGES.map((n) => [n, `/desk/pm/${n}.js`])) });
/** The editor's page runs the desk's own scripts and its import map, which is allowed by its hash: nothing else. */
const EDITOR_POLICY = `frame-ancestors 'self'; script-src 'self' 'sha256-${createHash('sha256').update(IMPORT_MAP).digest('base64')}'; object-src 'none'; base-uri 'none'`;
/** A drop's form runs one script of the desk's own, the live preview beside it (V, 2026-12-16): nothing else. */
const DROP_FORM_POLICY = "frame-ancestors 'self'; script-src 'self'; object-src 'none'; base-uri 'none'";
const JS = 'text/javascript; charset=utf-8';
/** A section break as the blog's page draws one (src/blog/render.ts BREAK; a test holds the two equal). */
const BREAK = `<div class="brk" aria-hidden="true"><span></span>${MARK.replace('width="24" height="31"', 'width="14" height="18"')}<span></span></div>`;
const JSON_TYPE = 'application/json; charset=utf-8';

function packageFile(name: string): string | null {
  if (!PACKAGES.includes(name)) return null;
  const dir = path.join(REPO, 'node_modules', name);
  const pkg = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')) as { module?: string };
  return path.join(dir, pkg.module ?? 'index.js');
}

/** The desk's browser files (article.ts and editor/*.ts), as JavaScript: TypeScript's own transpiler, which the
 *  repo already has, takes the types out. The server's files (desk, store, rules, pages) are never served. */
const transpiled = new Map<string, { mtime: number; js: string }>();
async function browserModule(name: string): Promise<string | null> {
  if (!/^(?:article|droplive|editor\/[a-z]+)$/.test(name)) return null;
  const file = path.join(HERE, `${name}.ts`);
  if (!existsSync(file)) return null;
  const mtime = statSync(file).mtimeMs;
  const hit = transpiled.get(file);
  if (hit?.mtime === mtime) return hit.js;
  const ts = (await import('typescript')).default;
  const js = ts.transpileModule(readFileSync(file, 'utf8'), {
    fileName: file, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  transpiled.set(file, { mtime, js });
  return js;
}

class TooLong extends Error {}
async function bytesOf(req: http.IncomingMessage, limit: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let n = 0;
  for await (const chunk of req) {
    n += (chunk as Buffer).length;
    if (n > limit) throw new TooLong();
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/** A file inside dir, named by the address's remaining segments; null for anything that leaves it. */
function fileIn(dir: string, rest: string): string | null {
  let segs: string[];
  try {
    segs = rest.split('/').map(decodeURIComponent);
  } catch {
    return null;
  }
  if (segs.some((s) => !s || s === '.' || s === '..' || /[\\/:\0]/.test(s))) return null;
  const file = path.resolve(dir, ...segs);
  if (!file.startsWith(dir + path.sep) || !existsSync(file) || !statSync(file).isFile() || !TYPES[path.extname(file)]) return null;
  return file;
}

/** Today on this machine, as YYYY-MM-DD. */
function localDay(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** `publish` replaces parts of the publishing setup (a test's stand-ins for GitHub); the drafts are root's. */
/** `drops` is the Bodega's content folder; by default the one beside root when root is a checkout's content/blog/en,
 *  and none otherwise (a content root alone, as the tests make, has no drops beside it to write into). */
export async function startDesk(o: { root?: string; drops?: string; port: number; publish?: Partial<Omit<Setup, 'repo'>> }): Promise<Desk> {
  const root = path.resolve(o.root ?? blogDir('en'));
  const token = randomBytes(16).toString('hex');
  // publishing works in the git checkout that holds root (content/blog/en): its drafts, its origin
  const setup: Setup = { repo: path.resolve(root, '..', '..', '..'), run: runCommand, python: python(), packages: REPO, tmp: tmpdir(), today: localDay, env: process.env, ...o.publish };
  const pubs = new Map<string, Publication>();
  // the Bodega's drops sit beside the blog's articles: <repo>/content/drops/en (V, 2026-12-15)
  const drops = o.drops ? path.resolve(o.drops) : root.endsWith(path.join('content', 'blog', 'en')) ? dropsRootOf(root) : null;
  const dropPubs = new Map<number, DropPublication>();
  /** Unpublishes, by drop number: apart from the drafts' publishes, as a drop can have both. */
  const unpubs = new Map<number, DropPublication>();
  await sweepWorktrees(setup);
  let base = '';
  let port = 0;

  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type = 'text/html; charset=utf-8', more: Record<string, string> = {}) => {
    res.writeHead(status, {
      'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN',
      'content-security-policy': type.startsWith('text/html') ? PAGE_POLICY : "frame-ancestors 'self'", ...more,
    });
    res.end(body);
  };
  /** A drop's form page: its own policy lets the live preview's script run. */
  const sendForm = (res: http.ServerResponse, status: number, html: string) => send(res, status, html, undefined, { 'content-security-policy': DROP_FORM_POLICY });
  const notHere = (res: http.ServerResponse) => send(res, 404, messageScreen('Not on the desk', 'That page isn’t on the desk.'));
  const config = () => ({ appBaseUrl: base }) as unknown as Config; // the renderer reads appBaseUrl only (spec 6)

  async function form(req: http.IncomingMessage): Promise<URLSearchParams> {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 64 * 1024) throw new Error('too long');
    }
    return new URLSearchParams(body);
  }

  async function handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    // this machine only, under its own name: another site's name for this address is refused (DNS rebinding)
    if (req.headers.host !== `127.0.0.1:${port}` && req.headers.host !== `localhost:${port}`) {
      return send(res, 403, messageScreen('Not here', 'The desk answers only to its own address on this machine.'));
    }
    const url = new URL(req.url ?? '/', base);
    const p = url.pathname;

    if (req.method === 'POST' && p === '/import') {
      const f = await form(req);
      // the Host was checked above: a form from the desk's own page comes from that same origin
      if (f.get('token') !== token || (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`)) {
        return send(res, 403, messageScreen('Not from the desk', 'This form did not come from the desk running on this machine. Open the desk again and try once more.'));
      }
      const published = loadPublished(root);
      const slugs = [...new Set(f.getAll('slug'))];
      if (!slugs.length) return send(res, 400, messageScreen('No article chosen', 'Choose at least one published article to copy into a draft.'));
      // several at once (slice 3): each copied, unless it has a draft already, which is kept and named
      if (slugs.length > 1) {
        const made = [];
        const kept = [];
        const missing = [];
        for (const s of slugs) {
          const post = published.bySlug.get(s);
          if (!post) missing.push(s);
          else if (importToDraft(root, s) === 'exists') kept.push(post);
          else made.push(post);
        }
        return send(res, 200, copiedScreen({ made, kept, missing, token }));
      }
      const slug = slugs[0];
      const post = published.bySlug.get(slug);
      if (!post) return send(res, 404, messageScreen('No such article', `There is no published article at /blog/${slug}.`));
      const done = importToDraft(root, slug, f.get('replace') === 'yes');
      if (done === 'exists') {
        const file = path.join(root, draftFolder(slug), 'post.html');
        return send(res, 200, replaceScreen(post, existsSync(file) ? statSync(file).mtimeMs : null, token));
      }
      return send(res, 303, '', 'text/plain', { location: '/#drafts' });
    }

    // a new article (spec 4): a form from the desk's own page, as Import is
    const sameOrigin = !req.headers.origin || req.headers.origin === `http://${req.headers.host}`;
    // the PDF of a preview (slice 3, spec 6): a form from the desk's own page, as Import is; it starts Chromium
    const pdfRoute = /^\/pdf\/(blog|draft)\/([^/]+)$/.exec(p);
    if (req.method === 'POST' && pdfRoute) {
      const f = await form(req);
      if (f.get('token') !== token || !sameOrigin) {
        return send(res, 403, messageScreen('Not from the desk', 'This form did not come from the desk running on this machine. Open the desk again and try once more.'));
      }
      const [, kind, slug] = pdfRoute;
      if (!SLUG.test(slug)) return notHere(res);
      const there = kind === 'blog' ? loadPublished(root).bySlug.has(slug) : existsSync(path.join(root, draftFolder(slug), 'post.html'));
      if (!there) return notHere(res);
      const o = pdfOptions(f);
      const made = await printPdf(`${base}/${kind}/${slug}`, o);
      if ('refused' in made) return send(res, 503, messageScreen('No PDF', made.refused));
      return send(res, 200, made.pdf, 'application/pdf', { 'content-disposition': `inline; filename="${slug}-${o.paper}.pdf"` });
    }
    // a writer's post folder, through import_post.py as it is (slice 3)
    if (req.method === 'POST' && p === '/import/folder') {
      const f = await form(req);
      if (f.get('token') !== token || !sameOrigin) {
        return send(res, 403, messageScreen('Not from the desk', 'This form did not come from the desk running on this machine. Open the desk again and try once more.'));
      }
      const folder = f.get('folder') ?? '';
      const done = await importFolder(root, folder, f.get('replace') === 'yes');
      if ('refused' in done) return send(res, 400, folderRefusedScreen(done));
      if (done.done === 'exists') {
        const file = path.join(root, draftFolder(done.slug), 'post.html');
        return send(res, 200, folderReplaceScreen({ slug: done.slug, folder, savedAt: existsSync(file) ? statSync(file).mtimeMs : null, token }));
      }
      let title = done.slug;
      try {
        title = loadDraft(root, done.slug).title;
      } catch {
        // the editor says what is wrong with it
      }
      return send(res, 200, folderImportedScreen({ slug: done.slug, title, said: done.said, replaced: done.done === 'replaced' }));
    }
    if (req.method === 'POST' && p === '/new') {
      const f = await form(req);
      if (f.get('token') !== token || !sameOrigin) {
        return send(res, 403, messageScreen('Not from the desk', 'This form did not come from the desk running on this machine. Open the desk again and try once more.'));
      }
      if (f.get('type') === 'drop') {
        if (!drops) return send(res, 404, messageScreen('No drops here', 'This desk was started on a content folder with no Bodega beside it.'));
        const date = (f.get('date') ?? '').trim();
        const made = newDropDraft(drops, f.get('kind') ?? '', date);
        if ('refused' in made) return send(res, 400, newScreen(token, { type: 'drop', date: setup.today(), dropDate: date, kind: f.get('kind') ?? '', problem: made.refused }));
        return send(res, 303, '', 'text/plain', { location: `/drops/edit/${made.number}` });
      }
      const slug = (f.get('slug') ?? '').trim();
      const date = (f.get('date') ?? '').trim();
      const problem = newDraft(root, slug, date, /^\d{4}-\d{2}-\d{2}$/.test(date) ? newArticleText(date) : '');
      if (problem) return send(res, 400, newScreen(token, { slug, date, problem, dropDate: setup.today() }));
      return send(res, 303, '', 'text/plain', { location: `/edit/${slug}` });
    }

    // the editor's own requests (slice 2): this run's token in a header, from the desk's own page, never a form
    const api = /^\/api\/draft\/([^/]+)(?:\/(picture|address))?$/.exec(p);
    if (api) {
      const [, slug, what] = api;
      if (req.headers['x-desk-token'] !== token || !sameOrigin) return send(res, 403, JSON.stringify({ says: 'Not from the desk running on this machine.' }), JSON_TYPE);
      if (!SLUG.test(slug) || !existsSync(path.join(draftDir(root, slug), 'post.html'))) return send(res, 404, JSON.stringify({ says: 'There is no such draft.' }), JSON_TYPE);
      const dir = draftDir(root, slug);
      const reply = (status: number, o: object) => send(res, status, JSON.stringify(o), JSON_TYPE);
      // The published articles, as the blog reads them. One the blog cannot read stops the checks (they say so, with
      // the reason), never the draft: a save is written before the checks run, and the page must hear that it was.
      const blog = (): BlogContent | { broken: string } => {
        try {
          return loadPublished(root);
        } catch (e) {
          return { broken: (e as Error).message };
        }
      };
      const checks = (text: string, b = blog()) => ('broken' in b
        ? [{ rule: '', status: 'fail' as const, says: `The checks could not run: ${b.broken}` }]
        : checkArticle({ text, slug, dir, published: b }));
      try {
        if (req.method === 'GET' && !what) {
          const text = readFileSync(path.join(dir, 'post.html'), 'utf8');
          const b = blog();
          const published = 'broken' in b
            ? readdirSync(root).some((f) => /^\d{4}-\d{2}-\d{2}-/.test(f) && f.slice(11) === slug && existsSync(path.join(root, f, 'post.html')))
            : b.bySlug.has(slug);
          // the categories the blog has, for the inspector to offer (newest article's first)
          const categories = 'broken' in b ? [] : [...new Set(b.posts.map((x) => x.category))];
          return reply(200, { slug, text, version: versionOf(text), published, pagePlaced: pagePlaced(slug), checks: checks(text, b), categories });
        }
        if (req.method !== 'POST') return reply(405, { says: 'The desk does not take that.' });
        const type = String(req.headers['content-type'] ?? '');
        if (what === 'picture') {
          if (!/^image\//.test(type)) return reply(415, { says: 'A picture is sent as an image.' });
          const made = await makePicture(root, slug, await bytesOf(req, 64 * 1024 * 1024), url.searchParams.get('lead') === '1');
          return 'refused' in made ? reply(422, { says: made.refused }) : reply(200, made);
        }
        if (!/^application\/json\b/.test(type)) return reply(415, { says: 'The editor sends JSON.' });
        const sent = JSON.parse((await bytesOf(req, 16 * 1024 * 1024)).toString('utf8')) as Record<string, unknown>;
        if (what === 'address') {
          const moved = moveDraft(root, slug, String(sent.to ?? ''));
          return 'moved' in moved ? reply(200, { slug: moved.moved }) : 'conflict' in moved ? reply(409, { says: moved.conflict }) : reply(422, { says: moved.refused });
        }
        if (typeof sent.text !== 'string' || typeof sent.version !== 'string') return reply(422, { says: 'A save sends the text and the version it was made over.' });
        const saved = saveDraft(root, slug, sent.version, sent.text);
        if ('stale' in saved) return reply(409, { version: saved.stale, says: 'The draft changed on disk since this page read it (another window?). Nothing was saved here: reload to see it.' });
        if ('refused' in saved) return reply(422, { says: saved.refused });
        return reply(200, { version: saved.saved, checks: checks(sent.text), saved: new Date().toISOString() });
      } catch (e) {
        if (e instanceof TooLong) return reply(413, { says: 'That is too large to send.' });
        if (e instanceof SyntaxError) return reply(400, { says: 'That was not JSON.' });
        throw e;
      }
    }
    // the Bodega's drops (V, 2026-12-15): their list, a drop's form, its preview, its publish
    if (p === '/drops' || p.startsWith('/drops/') || p === '/bodega' || p.startsWith('/bodega/')) {
      return drops ? dropsRoute(drops, req, res, url, sameOrigin) : send(res, 404, messageScreen('No drops here', 'This desk was started on a content folder with no Bodega beside it.'));
    }

    // publishing (slice 3, spec 5): the review screen, and its forms, as Import's: the run's token, from the desk's own page
    const pubRoute = /^\/publish\/([^/]+)(?:\/(check|open|merged|remove|forget))?$/.exec(p);
    if (pubRoute) {
      const [, slug, act] = pubRoute;
      const dir = path.join(root, draftFolder(slug));
      if (!SLUG.test(slug) || !existsSync(path.join(dir, 'post.html'))) return notHere(res);
      const screen = (merged: Merged | null = null): string => {
        let title: string;
        let own: string;
        try {
          ({ title, date: own } = loadDraft(root, slug));
        } catch (e) {
          return messageScreen('Not ready to publish', `The draft cannot be read yet: ${(e as Error).message.replace(/^.*?post\.html: /, '')} Open it in the editor.`);
        }
        const published = loadPublished(root);
        const live = published.bySlug.get(slug);
        const date = publishDate(published, slug, own);
        const pub = pubs.get(slug) ?? null;
        return publishScreen({
          slug, token, title: pub?.title || title, edit: pub?.folder ? pub.edit : !!live, date: pub?.date || date,
          folder: pub?.folder || (live ? path.basename(live.dir) : `${date}-${slug}`), pub, mark: readPrMark(dir), merged, today: setup.today(),
        });
      };
      if (req.method === 'POST' && act) {
        const f = await form(req);
        if (f.get('token') !== token || !sameOrigin) {
          return send(res, 403, messageScreen('Not from the desk', 'This form did not come from the desk running on this machine. Open the desk again and try once more.'));
        }
        const now = pubs.get(slug);
        const busy = now && (now.state === 'checking' || now.state === 'opening');
        if (act === 'check') {
          if (!busy) {
            const old = now?.state === 'checked' ? now.worktree : null;
            // busy from here, before anything is awaited: a second click finds it so and starts nothing
            if (now) now.state = 'checking';
            if (old) await removeWorktree(setup, old);
            const started = check(setup, slug);
            pubs.set(slug, started.pub);
            started.done.catch(() => undefined);
          }
          return send(res, 303, '', 'text/plain', { location: `/publish/${slug}` });
        }
        if (act === 'open') {
          if (now?.state === 'checked') open(setup, now).catch(() => undefined);
          return send(res, 303, '', 'text/plain', { location: `/publish/${slug}` });
        }
        if (act === 'merged') return send(res, 200, screen(await mergedState(setup, slug)));
        if (act === 'forget') {
          if (busy) return send(res, 409, messageScreen('A step is running', 'Wait for it to finish, then try again.'));
          const forgot = await forgetPr(setup, slug);
          if ('said' in forgot) return send(res, 409, messageScreen('The pull request stays', forgot.said));
          pubs.delete(slug);
          return send(res, 303, '', 'text/plain', { location: `/publish/${slug}` });
        }
        const removed = await removeDraft(setup, slug);
        if ('said' in removed) return send(res, 409, messageScreen('The draft stays', removed.said));
        pubs.delete(slug);
        return send(res, 303, '', 'text/plain', { location: '/#drafts' });
      }
      if (req.method !== 'GET' || act) return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
      return send(res, 200, screen());
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));

    if (p === '/new') {
      // today, or the day after the newest article when that is later (D1(b)): the editor can change it
      return send(res, 200, newScreen(token, { type: url.searchParams.get('type') === 'drop' ? 'drop' : 'blog', date: suggestedDate(loadPublished(root), setup.today()), dropDate: setup.today() }));
    }
    // the article's tile as the blog index will show it once published: the site's own index, with only that tile
    const tile = /^\/tile\/([^/]+)$/.exec(p);
    if (tile && SLUG.test(tile[1])) {
      const slug = tile[1];
      let draft;
      try {
        draft = loadDraft(root, slug);
      } catch (e) {
        return send(res, 200, cannotShowScreen(slug, (e as Error).message.replace(/^.*?post\.html: /, '')));
      }
      const published = loadPublished(root);
      const placed = { ...draft, date: publishDate(published, slug, draft.date) };
      const html = renderBlogIndex(config(), withDraft(published, placed)).replaceAll(`/blog/${slug}/`, `/draft/${slug}/`);
      const li = new RegExp(`<li class="tile[^"]*">\\s*<a href="/blog/${slug}">[\\s\\S]*?</li>`).exec(html);
      const ol = /(<ol class="blog-list"[^>]*>)[\s\S]*?(<\/ol>)/.exec(html);
      if (!li || !ol) return notHere(res);
      // a function, so the article's words in the tile never pass through a replacement pattern ("$&")
      return send(res, 200, html.replace(ol[0], () => `${ol[1]}\n${li[0]}\n${ol[2]}`).replace(/<header class="(?:topbar|blog-head)"[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/g, ''));
    }
    const edit = /^\/edit\/([^/]+)$/.exec(p);
    if (edit) {
      const slug = edit[1];
      if (!SLUG.test(slug) || !existsSync(path.join(draftDir(root, slug), 'post.html'))) return notHere(res);
      let title = '';
      try {
        const t = frontMatter(readFileSync(path.join(draftDir(root, slug), 'post.html'), 'utf8'), 'post.html').meta.title;
        title = typeof t === 'string' ? t : '';
      } catch {
        // the editor says what it can read
      }
      return send(res, 200, editorScreen({ slug, title, token, importMap: IMPORT_MAP, blogCss: blogCssHref(), breakMark: BREAK }), undefined, { 'content-security-policy': EDITOR_POLICY });
    }
    if (p.startsWith('/desk/js/') && p.endsWith('.js')) {
      const js = await browserModule(p.slice('/desk/js/'.length, -'.js'.length));
      return js === null ? notHere(res) : send(res, 200, js, JS);
    }
    if (p === '/desk/pm/prosemirror.css') return send(res, 200, readFileSync(path.join(REPO, 'node_modules', 'prosemirror-view', 'style', 'prosemirror.css')), TYPES['.css']);
    if (p.startsWith('/desk/pm/') && p.endsWith('.js')) {
      const file = packageFile(p.slice('/desk/pm/'.length, -'.js'.length));
      return file ? send(res, 200, readFileSync(file), JS) : notHere(res);
    }
    if (p === '/desk/editor.css') return send(res, 200, readFileSync(path.join(HERE, 'editor', 'editor.css')), TYPES['.css']);

    // the site's home link (/?home) is not the desk: inside the preview it must not open the desk's own screen
    if (p === '/' && url.search) return notHere(res);
    if (p === '/') return send(res, 200, articlesScreen(loadPublished(root).posts, listDrafts(root), token));
    if (p === '/import') return send(res, 200, importScreen(loadPublished(root).posts, token));
    if (p === '/desk/desk.css') return send(res, 200, readFileSync(path.join(HERE, 'desk.css')), TYPES['.css']);
    for (const [prefix, dir] of Object.entries(STATIC)) {
      if (p.startsWith(prefix)) {
        const file = fileIn(dir, p.slice(prefix.length));
        return file ? send(res, 200, readFileSync(file), TYPES[path.extname(file)]) : notHere(res);
      }
    }

    const view: View = url.searchParams.get('view') === 'phone' ? 'phone' : 'desktop';
    let m = /^\/preview\/(post|draft)\/([^/]+)$/.exec(p);
    if (m && SLUG.test(m[2])) {
      const [, which, slug] = m;
      if (which === 'post') {
        const post = loadPublished(root).bySlug.get(slug);
        return post ? send(res, 200, previewScreen({ title: post.title, src: `/blog/${slug}`, draft: false, view, token })) : notHere(res);
      }
      if (!existsSync(path.join(root, draftFolder(slug), 'post.html'))) return notHere(res);
      let title = slug;
      try {
        title = loadDraft(root, slug).title;
      } catch {
        // the frame says why (cannotShowScreen)
      }
      return send(res, 200, previewScreen({ title, src: `/draft/${slug}`, draft: true, view, folder: draftFolder(slug), token }));
    }

    // the blog itself, as the site serves it, so the preview's own links work inside the frame
    if (p === '/blog') return send(res, 200, renderBlogIndex(config(), loadPublished(root)));
    m = /^\/(blog|draft)\/([^/]+)(?:\/([^/]+))?$/.exec(p);
    if (m && SLUG.test(m[2])) {
      const [, where, slug, file] = m;
      if (where === 'blog') {
        const published = loadPublished(root);
        const post = published.bySlug.get(slug);
        if (!post) return notHere(res);
        if (!file) return send(res, 200, renderBlogPost(config(), published, post));
        return PICTURE_FILE.test(file) && existsSync(path.join(post.dir, file)) ? send(res, 200, readFileSync(path.join(post.dir, file)), TYPES['.jpg']) : notHere(res);
      }
      const dir = path.join(root, draftFolder(slug));
      if (!existsSync(path.join(dir, 'post.html'))) return notHere(res);
      if (file) return PICTURE_FILE.test(file) && existsSync(path.join(dir, file)) ? send(res, 200, readFileSync(path.join(dir, file)), TYPES['.jpg']) : notHere(res);
      let draft;
      try {
        draft = loadDraft(root, slug);
      } catch (e) {
        return send(res, 200, cannotShowScreen(slug, (e as Error).message.replace(/^.*?post\.html: /, '')));
      }
      // the one change to the renderer's page (spec 6): the draft's own pictures come from the draft's folder
      const html = renderBlogPost(config(), withDraft(loadPublished(root), draft), draft);
      return send(res, 200, html.replaceAll(`/blog/${slug}/`, `/draft/${slug}/`));
    }
    return notHere(res);
  }

  /** The published drops, or why they cannot be read (the list says so; the drafts still show). */
  const publishedDrops = (drops: string): DropsContent | { broken: string } => {
    try {
      return loadPublishedDrops(drops);
    } catch (e) {
      return { broken: (e as Error).message };
    }
  };
  const dropNumber = (s: string) => (/^[1-9]\d{0,2}$/.test(s) ? Number(s) : null);

  async function dropsRoute(drops: string, req: http.IncomingMessage, res: http.ServerResponse, url: URL, sameOrigin: boolean): Promise<void> {
    const p = url.pathname;
    const notFromDesk = () => send(res, 403, messageScreen('Not from the desk', 'This form did not come from the desk running on this machine. Open the desk again and try once more.'));
    const pub = publishedDrops(drops);
    const live: DropsContent = 'broken' in pub ? { all: [], dir: drops, stamp: '' } : pub;
    const editScreen = (n: number, more: { said?: string; refused?: string } = {}) =>
      dropEditScreen({ number: n, f: readFields(readFileSync(path.join(dropDraftDir(drops, n), 'drop.md'), 'utf8')), problems: checkDropDraft(drops, n), edit: isDropEdit(drops, n), token, ...more });

    // the drop's page as the form holds it now, unsaved, with the checks it would meet: the live preview beside the
    // form (V, 2026-12-16). Nothing is written (drops.ts, liveDrop)
    let m = /^\/drops\/live\/(\d+)$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      if (n === null || !hasDropDraft(drops, n)) return notHere(res);
      if (req.method !== 'POST') return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
      let f: URLSearchParams;
      try {
        f = await form(req);
      } catch {
        return send(res, 413, JSON.stringify({ refused: 'the form is longer than the live preview takes' }), JSON_TYPE);
      }
      if (f.get('token') !== token || !sameOrigin) return send(res, 403, JSON.stringify({ refused: 'not from the desk' }), JSON_TYPE);
      const answer = liveDrop(drops, n, f, live, config());
      return send(res, 200, JSON.stringify(answer), JSON_TYPE);
    }

    // a drop's form: multipart, for its picture and download; the run's token, from the desk's own page
    m = /^\/drops\/edit\/(\d+)$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      if (n === null || !hasDropDraft(drops, n)) return notHere(res);
      if (req.method === 'GET') return sendForm(res, 200, editScreen(n));
      if (req.method !== 'POST') return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
      let fd: FormData;
      try {
        const bytes = await bytesOf(req, 2 * MAX_UPLOAD + 1024 * 1024);
        fd = await new Request(`${base}${p}`, { method: 'POST', headers: { 'content-type': String(req.headers['content-type'] ?? '') }, body: new Uint8Array(bytes) }).formData();
      } catch (e) {
        if (e instanceof TooLong) return sendForm(res, 413, editScreen(n, { refused: 'the picture and the download together are larger than the desk takes (25 MB each).' }));
        return sendForm(res, 400, editScreen(n, { refused: 'the form could not be read. Try once more.' }));
      }
      if (fd.get('token') !== token || !sameOrigin) return notFromDesk();
      const text = (k: string) => { const v = fd.get(k); return typeof v === 'string' ? v : ''; };
      const upload = async (k: string): Promise<Upload | undefined> => {
        const v = fd.get(k);
        if (!v || typeof v === 'string' || !v.size) return undefined;
        return { name: v.name, bytes: Buffer.from(await v.arrayBuffer()) };
      };
      const fields = dropFieldsOf(text, fd.getAll('step').map(String));
      const done = saveDropDraft(drops, n, fields, {
        picture: await upload('picture'), file: await upload('file'), removePicture: text('removePicture') === 'yes', removeFile: text('removeFile') === 'yes',
      });
      if ('refused' in done) return sendForm(res, 422, editScreen(n, { refused: done.refused }));
      return sendForm(res, 200, editScreen(n, { said: `Saved ${new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}.` }));
    }

    // publishing a drop: the run's token, from the desk's own page, as an article's
    m = /^\/drops\/publish\/(\d+)(?:\/(check|open|merged|remove))?$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      if (n === null || !hasDropDraft(drops, n)) return notHere(res);
      const act = m[2];
      const edit = isDropEdit(drops, n);
      const screen = (onMain: boolean | null = null) => dropPublishScreen({
        number: n, f: readFields(readFileSync(path.join(dropDraftDir(drops, n), 'drop.md'), 'utf8')), problems: checkDropDraft(drops, n),
        pub: dropPubs.get(n) ?? null, mark: readDropMark(dropDraftDir(drops, n)), onMain, edit, token,
      });
      if (req.method === 'GET' && !act) return send(res, 200, screen());
      if (req.method !== 'POST' || !act) return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
      const f = await form(req);
      if (f.get('token') !== token || !sameOrigin) return notFromDesk();
      const now = dropPubs.get(n);
      const busy = now && (now.state === 'checking' || now.state === 'opening');
      if (act === 'check') {
        if (!busy && !checkDropDraft(drops, n).length) {
          const old = now?.state === 'checked' ? now.worktree : null;
          if (now) now.state = 'checking';
          if (old) await removeWorktree(setup, old);
          const started = checkDrop(setup, n, edit ? 'edit' : 'new');
          dropPubs.set(n, started.pub);
          started.done.catch(() => undefined);
        }
        return send(res, 303, '', 'text/plain', { location: `/drops/publish/${n}` });
      }
      if (act === 'open') {
        if (now?.state === 'checked') openDrop(setup, now).catch(() => undefined);
        return send(res, 303, '', 'text/plain', { location: `/drops/publish/${n}` });
      }
      // whether main has the drop: asked of GitHub, never assumed. An edit's drop was on main all along, so main has
      // it only once its drop.md there is the draft's, byte for byte
      const onMain = async () => {
        const fetched = await setup.run('git', ['fetch', 'origin', 'main'], { cwd: setup.repo, env: setup.env });
        if (fetched.code !== 0) return null;
        const at = `refs/remotes/origin/main:content/drops/en/${String(n).padStart(3, '0')}/drop.md`;
        if (!edit) return (await setup.run('git', ['cat-file', '-e', at], { cwd: setup.repo, env: setup.env })).code === 0;
        const r = await setup.run('git', ['cat-file', 'blob', at], { cwd: setup.repo, env: setup.env });
        return r.code === 0 && r.out === readFileSync(path.join(dropDraftDir(drops, n), 'drop.md'), 'utf8');
      };
      if (act === 'merged') {
        const there = await onMain();
        if (there === null) return send(res, 503, messageScreen('GitHub did not answer', 'The desk could not fetch main. Try again in a moment.'));
        return send(res, 200, screen(there));
      }
      // remove: only once main has the drop, and only on a person's click
      if (busy) return send(res, 409, messageScreen('A step is running', 'Wait for it to finish, then try again.'));
      if (!(await onMain())) return send(res, 409, messageScreen('The draft stays', edit ? `Main does not have this edit of drop ${n} yet, so the draft is still the only copy of it.` : `Main does not have drop ${n} yet, so the draft is still the only copy.`));
      removeDropDraft(drops, n);
      dropPubs.delete(n);
      return send(res, 303, '', 'text/plain', { location: '/drops#drafts' });
    }

    // a published drop into the form, to edit: a draft of its own number, marked as an edit (V, 2026-12-16)
    m = /^\/drops\/published\/(\d+)\/edit$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      if (n === null || !live.all.some((d) => d.number === n)) return notHere(res);
      if (req.method !== 'POST') return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
      const f = await form(req);
      if (f.get('token') !== token || !sameOrigin) return notFromDesk();
      const made = editPublishedDrop(drops, n);
      if (typeof made === 'object') return send(res, 409, messageScreen('Cannot edit it yet', `Drop ${n} cannot be opened for editing: ${made.refused}.`));
      return send(res, 303, '', 'text/plain', { location: `/drops/edit/${n}` });
    }

    // unpublishing a published drop: a pull request that takes its folder out, as a publish adds one (V, 2026-12-16)
    m = /^\/drops\/unpublish\/(\d+)(?:\/(check|open|merged|clear))?$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      if (n === null) return notHere(res);
      const d = live.all.find((x) => x.number === n) ?? null;
      const mark = readDropMark(unpublishDir(drops, n));
      if (!d && !mark && !unpubs.has(n)) return notHere(res);
      const act = m[2];
      const screen = (gone: boolean | null = null) =>
        dropUnpublishScreen({ number: n, drop: d, problem: d ? unpublishProblem(live.all, n) : null, pub: unpubs.get(n) ?? null, mark, gone, token });
      if (req.method === 'GET' && !act) return send(res, 200, screen());
      if (req.method !== 'POST' || !act) return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
      const f = await form(req);
      if (f.get('token') !== token || !sameOrigin) return notFromDesk();
      const now = unpubs.get(n);
      const busy = now && (now.state === 'checking' || now.state === 'opening');
      if (act === 'check') {
        if (!busy && d && !unpublishProblem(live.all, n) && !mark) {
          const old = now?.state === 'checked' ? now.worktree : null;
          if (now) now.state = 'checking';
          if (old) await removeWorktree(setup, old);
          const started = checkDrop(setup, n, 'unpublish');
          unpubs.set(n, started.pub);
          started.done.catch(() => undefined);
        }
        return send(res, 303, '', 'text/plain', { location: `/drops/unpublish/${n}` });
      }
      if (act === 'open') {
        if (now?.state === 'checked') openDrop(setup, now).catch(() => undefined);
        return send(res, 303, '', 'text/plain', { location: `/drops/unpublish/${n}` });
      }
      // whether main still has the drop: asked of GitHub, never assumed
      const goneFromMain = async () => {
        const fetched = await setup.run('git', ['fetch', 'origin', 'main'], { cwd: setup.repo, env: setup.env });
        if (fetched.code !== 0) return null;
        const r = await setup.run('git', ['cat-file', '-e', `refs/remotes/origin/main:content/drops/en/${String(n).padStart(3, '0')}/drop.md`], { cwd: setup.repo, env: setup.env });
        return r.code !== 0;
      };
      if (busy) return send(res, 409, messageScreen('A step is running', 'Wait for it to finish, then try again.'));
      const gone = await goneFromMain();
      if (gone === null) return send(res, 503, messageScreen('GitHub did not answer', 'The desk could not fetch main. Try again in a moment.'));
      if (act === 'merged') return send(res, 200, screen(gone));
      // clear: the mark goes only once main no longer has the drop, and only on a person's click
      if (!gone) return send(res, 409, messageScreen('The mark stays', `Main still has drop ${n}: the pull request that takes it out is not merged yet.`));
      removeUnpublishMark(drops, n);
      unpubs.delete(n);
      return send(res, 303, '', 'text/plain', { location: '/drops#published' });
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));
    if (p === '/drops') {
      const unpublishing = new Map(live.all.map((d) => [d.number, readDropMark(unpublishDir(drops, d.number))] as const).filter(([, mk]) => !!mk));
      return send(res, 200, dropsScreen(live.all, listDropDrafts(drops), 'broken' in pub ? pub.broken : null, { token, unpublishing, canUnpublish: (n) => !unpublishProblem(live.all, n) }));
    }

    const view: View = url.searchParams.get('view') === 'phone' ? 'phone' : 'desktop';
    m = /^\/drops\/preview\/(live\/)?(\d+)$/.exec(p);
    if (m) {
      const n = dropNumber(m[2]);
      if (n === null) return notHere(res);
      if (m[1]) {
        const d = live.all.find((x) => x.number === n);
        return d ? send(res, 200, previewScreen({ title: d.title, src: `/bodega/${n}`, draft: false, view, token, address: `beuk.studio/bodega/${n}`, pdf: false, back: ['/drops', 'All drops'] })) : notHere(res);
      }
      if (!hasDropDraft(drops, n)) return notHere(res);
      const f = readFields(readFileSync(path.join(dropDraftDir(drops, n), 'drop.md'), 'utf8'));
      return send(res, 200, previewScreen({
        title: `Drop No. ${n}${f.title ? `: ${f.title}` : ''}`, src: `/drops/draft/${n}`, draft: true, view, token, address: `beuk.studio/bodega/${n}`, pdf: false,
        back: ['/drops', 'All drops'], unpublished: `Not published yet. This is the draft in ${dropDraftFolder(n)}, shown as it will look on its day; the Bodega does not show it.`,
      }));
    }
    // the draft's page, as the Bodega will serve it on its day; its own files come from the draft's folder
    m = /^\/drops\/draft\/(\d+)(?:\/files\/([^/]+))?$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      if (n === null || !hasDropDraft(drops, n)) return notHere(res);
      if (m[2]) {
        let name: string;
        try {
          name = decodeURIComponent(m[2]);
        } catch {
          return notHere(res);
        }
        const at = dropDraftFile(drops, n, name);
        return at ? send(res, 200, readFileSync(at), dropFileType(name)) : notHere(res);
      }
      const read = readDropDraft(drops, n);
      if ('problem' in read) return send(res, 200, cannotShowScreen(`drop ${n}`, read.problem));
      const all: Drop[] = [read.drop, ...live.all.filter((x) => x.number !== n)].sort((a, b) => b.number - a.number);
      const html = renderDrop(config(), { ...live, all }, read.drop, onItsDay(read.drop.date));
      return send(res, 200, html.replaceAll(`/bodega/${n}/files/`, `/drops/draft/${n}/files/`));
    }
    // the Bodega itself, as the site serves it, so the preview's own links work inside the frame
    if (p === '/bodega') return send(res, 200, renderDrops(config(), live));
    m = /^\/bodega\/(\d+)(?:\/files\/([^/]+))?$/.exec(p);
    if (m) {
      const n = dropNumber(m[1]);
      const d = n === null ? undefined : released(live).find((x) => x.number === n);
      if (!d) return notHere(res);
      if (!m[2]) return send(res, 200, renderDrop(config(), live, d));
      let name: string;
      try {
        name = decodeURIComponent(m[2]);
      } catch {
        return notHere(res);
      }
      return (name === d.picture || name === d.file) && existsSync(path.join(d.dir, name)) ? send(res, 200, readFileSync(path.join(d.dir, name)), dropFileType(name)) : notHere(res);
    }
    return notHere(res);
  }

  const server = http.createServer((req, res) => {
    handle(req, res).catch((e: Error) => {
      if (!res.headersSent) send(res, 500, messageScreen('Something went wrong', e.message));
      else res.end();
    });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port, '127.0.0.1', () => resolve());
  });
  const bound = server.address() as AddressInfo;
  port = bound.port;
  base = `http://127.0.0.1:${port}`;
  return {
    base,
    address: bound.address,
    close: async () => {
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections(); // a kept-alive connection would hold close() open
      });
      // a checked worktree waits for "Open pull request"; with the desk gone, nothing will
      for (const pub of pubs.values()) if (pub.state === 'checked' && pub.worktree) await removeWorktree(setup, pub.worktree);
    },
  };
}

/** One desk at a time: the others on this machine are stopped first (V, 2026-12-07). Then the first free port from
 *  8095 up (as start-local.ps1 does from 8090), which is 8095 again unless something else holds it. */
async function main(): Promise<void> {
  const others = await stopOtherDesks();
  for (const pid of others.stopped) console.log(`Blog desk: stopped the desk that was running as process ${pid}.`);
  if (others.said) console.log(`Blog desk: ${others.said}.`);
  for (let port = 8095; port < 8195; port++) {
    try {
      const desk = await startDesk({ port });
      console.log(`Blog desk: ${desk.base}/  (this machine only; Ctrl+C stops it)`);
      return;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw e;
    }
  }
  throw new Error('no free port from 8095 to 8194');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
