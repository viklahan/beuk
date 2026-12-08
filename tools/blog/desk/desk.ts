/* The blog desk (tools/blogeditor.spec): a founders-only local tool for the articles of beuk.studio/blog.

     npm run desk          serves it on http://127.0.0.1:8095 (or the first free port above)

   Slice 1, the read-only desk: the articles, a published article copied into a draft, and the preview through the
   blog's own renderer and blog.css. It answers on this machine only, refuses a request made under another site's
   name, and takes a form only with the token of this run, so no other page open in the browser can make it write.
   It writes only _draft-<slug> folders inside the content root. */
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { blogDir } from '../../../src/blog/content.js';
import { renderBlogIndex, renderBlogPost } from '../../../src/blog/render.js';
import type { Config } from '../../../src/config.js';
import { articlesScreen, cannotShowScreen, importScreen, messageScreen, previewScreen, replaceScreen, type View } from './pages.js';
import { draftFolder, importToDraft, listDrafts, loadDraft, loadPublished, SLUG, withDraft } from './store.js';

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
/** An article's page, as the site serves it, runs no script; the desk's own pages run none either. */
const PAGE_POLICY = "frame-ancestors 'self'; script-src 'none'";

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

export async function startDesk(o: { root?: string; port: number }): Promise<Desk> {
  const root = path.resolve(o.root ?? blogDir('en'));
  const token = randomBytes(16).toString('hex');
  let base = '';
  let port = 0;

  const send = (res: http.ServerResponse, status: number, body: string | Buffer, type = 'text/html; charset=utf-8', more: Record<string, string> = {}) => {
    res.writeHead(status, {
      'content-type': type, 'cache-control': 'no-store', 'x-frame-options': 'SAMEORIGIN',
      'content-security-policy': type.startsWith('text/html') ? PAGE_POLICY : "frame-ancestors 'self'", ...more,
    });
    res.end(body);
  };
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
      const slug = f.get('slug') ?? '';
      const published = loadPublished(root);
      const post = published.bySlug.get(slug);
      if (!post) return send(res, 404, messageScreen('No such article', `There is no published article at /blog/${slug}.`));
      const done = importToDraft(root, slug, f.get('replace') === 'yes');
      if (done === 'exists') {
        const file = path.join(root, draftFolder(slug), 'post.html');
        return send(res, 200, replaceScreen(post, existsSync(file) ? statSync(file).mtimeMs : null, token));
      }
      return send(res, 303, '', 'text/plain', { location: '/#drafts' });
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, messageScreen('Not here', 'The desk does not take that.'));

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
        return post ? send(res, 200, previewScreen({ title: post.title, src: `/blog/${slug}`, draft: false, view })) : notHere(res);
      }
      if (!existsSync(path.join(root, draftFolder(slug), 'post.html'))) return notHere(res);
      let title = slug;
      try {
        title = loadDraft(root, slug).title;
      } catch {
        // the frame says why (cannotShowScreen)
      }
      return send(res, 200, previewScreen({ title, src: `/draft/${slug}`, draft: true, view, folder: draftFolder(slug) }));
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
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections(); // a kept-alive connection would hold close() open
    }),
  };
}

/** The first free port from 8095 up (as start-local.ps1 does from 8090). */
async function main(): Promise<void> {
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
