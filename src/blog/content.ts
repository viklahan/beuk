import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { frontMatter } from '../weekly/content.js';
import { repoRoot } from '../warmth/pages.js';
import { POST_FONTS } from './fonts.js';

/**
 * The Beuk Blog (V, 2026-12-03: "start a new /blog link and add some blog
 * posts"). Like Help, the School and the Weekly, the files ARE the content:
 *
 *   content/blog/en/<YYYY-MM-DD>-<slug>/post.html      one article
 *   content/blog/en/<YYYY-MM-DD>-<slug>/thumb.jpg      its picture, at most 1600 px on its long side
 *   content/blog/en/<YYYY-MM-DD>-<slug>/thumb-640.jpg  the same, 640 px wide, for the index
 *   content/blog/en/<YYYY-MM-DD>-<slug>/pic-<n>.jpg    an inline picture, and its pic-<n>-640.jpg, where the
 *                                                      article has them (<figure class="pic"> in its body)
 *
 * A post is written elsewhere as a page of its own and brought in by
 * tools/blog/import_post.py, which keeps every word and changes only markup
 * (it says how, and proves the words match). post.html is front matter —
 * title, category, date, standfirst, readMinutes, made (the "How this was
 * made" line), thumbnail + thumbnailWidth + thumbnailHeight, importedFrom,
 * stampCaption where the article captions its stamp (V, 2026-12-03: shown), and
 * thumbnailAlt + thumbnailCaption where the lead picture is the page's own cover with
 * its alt text and caption (V, 2026-12-05: "keep captions + alt") —
 * then the article as an HTML fragment, its Sources last. The fragment holds
 * only what BODY_TAGS and BODY_CLASSES allow; checkBlogContent says
 * otherwise, and tests/blog.test.ts holds every post to it.
 *
 * The address is /blog/<slug>: the folder's name without its date.
 */
export interface BlogPost {
  slug: string;
  dir: string;
  file: string;
  date: string;
  title: string;
  category: string;
  standfirst: string;
  readMinutes: number;
  made: string;
  /** The stamp's caption as the article wrote it ("Beukbinders Guild, first class."), or null: none. */
  stampCaption: string | null;
  thumbnail: string;
  thumbnailWidth: number;
  thumbnailHeight: number;
  /** The lead picture's alt text, where the page wrote one for its own cover; '' (decorative) otherwise. */
  thumbnailAlt: string;
  /** The lead picture's caption, as the page wrote it under its cover, or null: none. */
  thumbnailCaption: string | null;
  /** The article's own faces (V, 2026-12-12), each a family of fonts.ts POST_FONTS, or null: the blog's Literata. */
  bodyFont: string | null;
  headingFont: string | null;
  /** A short hash of the two pictures' bytes, carried on their addresses as `?v=`. They are
   *  served with a day's public cache, so a picture replaced under an unchanged address stayed
   *  the old one at Cloudflare and in browsers for up to a day (V, 2026-12-03: the beta-readers
   *  picture). '' while either picture is missing; checkBlogContent says so. */
  pictureVersion: string;
  /** The pictures inside the article (V, 2026-12-03), in reading order: each stands in the body as
   *  <figure class="pic"><img src="pic-<n>.jpg" width height alt="…" /></figure>, with its own ?v=; the
   *  alt is "" but where the page placed the picture itself with its alt text, and a <figcaption>
   *  follows the <img> where it captioned it (V, 2026-12-05: "keep captions + alt"). */
  pictures: BlogPicture[];
  /** The article as written (an HTML fragment), its Sources last. */
  body: string;
}

export interface BlogPicture {
  file: string;
  width: number;
  height: number;
  /** As pictureVersion: the hash of the picture and its 640 px copy, '' while either is missing. */
  version: string;
  /** Its alt text as written into the article (HTML-escaped); '' for an illustration. */
  alt: string;
  /** Its caption as written into the article (an HTML fragment), or null: none. */
  caption: string | null;
}

/** An inline picture, as tools/blog/import_post.py writes it into an article: [1] its file, [2] width,
 *  [3] height, [4] alt (escaped; '' for an illustration), [5] its caption's inner HTML, if it has one. */
export const INLINE_PICTURE =
  /<figure class="pic"><img src="(pic-\d+\.jpg)" width="(\d+)" height="(\d+)" alt="([^"<>]*)" \/>(?:<figcaption>((?:(?!<\/?figcaption|<\/?figure|<img)[^\n])*)<\/figcaption>)?<\/figure>/g;

/** Two pictures side by side under one caption (V, 2026-12-20: "Build it", the code-and-pairs preview), as the desk
 *  writes them: [1]-[4] the first picture's file, width, height and alt, [5]-[8] the second's, [9] the caption's
 *  inner HTML, if it has one. On a phone the two stack (blog.css, figure.pic.pair). */
export const PICTURE_PAIR =
  /<figure class="pic pair"><img src="(pic-\d+\.jpg)" width="(\d+)" height="(\d+)" alt="([^"<>]*)" \/><img src="(pic-\d+\.jpg)" width="(\d+)" height="(\d+)" alt="([^"<>]*)" \/>(?:<figcaption>((?:(?!<\/?figcaption|<\/?figure|<img)[^\n])*)<\/figcaption>)?<\/figure>/g;

/** The pictures inside an article, in reading order: a pair's two count as two, the pair's caption going with the
 *  first and the second having none (so the captions counted are the captions written). `version` is the caller's. */
export function picturesIn(body: string, version: (file: string) => string = () => ''): BlogPicture[] {
  const either = new RegExp(`${INLINE_PICTURE.source}|${PICTURE_PAIR.source}`, 'g');
  const out: BlogPicture[] = [];
  for (const m of body.matchAll(either)) {
    if (m[1] !== undefined) {
      out.push({ file: m[1], width: Number(m[2]), height: Number(m[3]), version: version(m[1]), alt: m[4], caption: m[5] ?? null });
    } else {
      out.push({ file: m[6], width: Number(m[7]), height: Number(m[8]), version: version(m[6]), alt: m[9], caption: m[14] ?? null });
      out.push({ file: m[10], width: Number(m[11]), height: Number(m[12]), version: version(m[10]), alt: m[13], caption: null });
    }
  }
  return out;
}

/** An article's body with its pictures taken out, both forms: what is left holds no <img>. */
export const withoutPictures = (body: string): string => body.replace(INLINE_PICTURE, '').replace(PICTURE_PAIR, '');

export interface BlogContent {
  /** Newest first. */
  posts: BlogPost[];
  bySlug: Map<string, BlogPost>;
  /** Changes when any post file changes (the cache's key). */
  stamp: string;
}

export const BLOG_LANGS = ['en'] as const;

/** Posts whose address changed after they went live: old slug -> new slug. The old address, and each of its
 *  pictures, answers with a 301 to the new one, so a link already shared keeps working (V, 2026-12-06, when
 *  the folders were dated one a day and two renamed). checkMovedPosts holds the list to the posts: an old
 *  address is never a post again, and each leads to a post that is there. A Map, so no object key answers. */
export const MOVED_POSTS: ReadonlyMap<string, string> = new Map([
  ['ebook-mistakes', 'ebook-mistakes-writers-make'],
  ['designed-digital-books', '20-beautifully-designed-digital-books'],
]);

export function blogDir(lang: (typeof BLOG_LANGS)[number] = 'en'): string {
  return path.join(repoRoot(), 'content', 'blog', lang);
}

const FOLDER = /^(\d{4}-\d{2}-\d{2})-([a-z0-9]+(?:-[a-z0-9]+)*)$/;

const need = (meta: Record<string, unknown>, key: string, file: string): string => {
  const v = meta[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${file}: front matter needs "${key}"`);
  return v.trim();
};
const num = (meta: Record<string, unknown>, key: string, file: string): number => {
  const v = meta[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v <= 0) throw new Error(`${file}: front matter needs "${key}", a whole number`);
  return v;
};

/** A picture and its 640 px copy (the post's own, or one inside the article), as one short hash ('' while either is missing). */
export function pictureVersion(dir: string, thumbnail: string): string {
  const files = [thumbnail, thumbnail.replace(/\.jpe?g$/i, '-640.jpg')].map((f) => path.join(dir, f));
  if (!files.every((f) => existsSync(f))) return '';
  const hash = createHash('sha256');
  for (const f of files) hash.update(readFileSync(f));
  return hash.digest('hex').slice(0, 10);
}

export function parsePost(source: string, file: string, folder: string, dir: string): BlogPost {
  const m = FOLDER.exec(folder);
  if (!m) throw new Error(`${file}: a post's folder is named YYYY-MM-DD-slug, in lower case`);
  const { meta, body } = frontMatter(source, file);
  const date = need(meta, 'date', file);
  if (date !== m[1]) throw new Error(`${file}: dated ${date}, but its folder says ${m[1]}`);
  const thumbnail = need(meta, 'thumbnail', file);
  if (!/^[a-z0-9][a-z0-9._-]*\.jpe?g$/i.test(thumbnail)) throw new Error(`${file}: thumbnail is a .jpg file name in the post's folder`);
  const font = (key: string): string | null => {
    const v = typeof meta[key] === 'string' ? (meta[key] as string).trim() : '';
    if (v && !Object.hasOwn(POST_FONTS, v)) throw new Error(`${file}: ${key} "${v}" is not a font the blog serves`);
    return v || null;
  };
  return {
    slug: m[2],
    dir,
    file,
    date,
    title: need(meta, 'title', file),
    category: need(meta, 'category', file),
    standfirst: need(meta, 'standfirst', file),
    readMinutes: num(meta, 'readMinutes', file),
    made: need(meta, 'made', file),
    stampCaption: typeof meta.stampCaption === 'string' && meta.stampCaption.trim() ? meta.stampCaption.trim() : null,
    thumbnail,
    thumbnailWidth: num(meta, 'thumbnailWidth', file),
    thumbnailHeight: num(meta, 'thumbnailHeight', file),
    thumbnailAlt: typeof meta.thumbnailAlt === 'string' ? meta.thumbnailAlt.trim() : '',
    thumbnailCaption: typeof meta.thumbnailCaption === 'string' && meta.thumbnailCaption.trim() ? meta.thumbnailCaption.trim() : null,
    bodyFont: font('bodyFont'),
    headingFont: font('headingFont'),
    pictureVersion: pictureVersion(dir, thumbnail),
    pictures: picturesIn(body, (f) => pictureVersion(dir, f)),
    body: body.trim(),
  };
}

export function loadBlogContent(lang: (typeof BLOG_LANGS)[number] = 'en'): BlogContent {
  const root = blogDir(lang);
  const posts: BlogPost[] = [];
  const stamps: string[] = [];
  if (existsSync(root)) {
    for (const folder of readdirSync(root).sort()) {
      const dir = path.join(root, folder);
      if (folder.startsWith('.') || folder.startsWith('_') || !statSync(dir).isDirectory()) continue;
      const file = path.join(dir, 'post.html');
      if (!existsSync(file)) continue;
      const post = parsePost(readFileSync(file, 'utf8'), path.relative(repoRoot(), file).replace(/\\/g, '/'), folder, dir);
      posts.push(post);
      // The pictures' hash too, so a picture replaced on its own is seen without touching post.html.
      stamps.push(`${folder}:${statSync(file).mtimeMs}:${post.pictureVersion}:${post.pictures.map((x) => x.version).join(',')}`);
    }
  }
  posts.sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1));
  const bySlug = new Map<string, BlogPost>();
  for (const p of posts) {
    if (bySlug.has(p.slug)) throw new Error(`${p.file}: another post already has the address /blog/${p.slug}`);
    bySlug.set(p.slug, p);
  }
  return { posts, bySlug, stamp: stamps.join('|') };
}

/** What an article may hold, as tools/blog/import_post.py writes it. */
export const BODY_TAGS = new Set([
  'p', 'h2', 'h3', 'hr', 'ul', 'ol', 'li', 'blockquote', 'cite', 'aside', 'div', 'table', 'caption', 'thead', 'tbody',
  'tr', 'th', 'td', 'a', 'b', 'strong', 'i', 'em', 'code', 'small', 'sup', 'sub', 'br', 'span', 'section', 'figure', 'img',
  'figcaption', 'pre',
]);
export const BODY_CLASSES: Record<string, string[]> = {
  p: ['lede', 'label'], ul: ['check'], ol: ['check'], blockquote: ['excerpt', 'featured'], aside: ['pull'],
  div: ['example', 'tablewrap'], span: ['src-title', 'src-pub', 'src-note'], section: ['sources'], figure: ['pic', 'pair'],
  tr: ['grp'],
};
const BODY_ATTRS: Record<string, string[]> = {
  a: ['href'], th: ['scope', 'colspan', 'rowspan'], td: ['colspan', 'rowspan'], li: ['id'], img: ['src', 'width', 'height', 'alt'],
  ol: ['start'],
};

/** Every problem in the blog's files, as sentences; none means the blog is whole. */
export function checkBlogContent(c: BlogContent): string[] {
  const out: string[] = [];
  for (const p of c.posts) {
    for (const f of [p.thumbnail, p.thumbnail.replace(/\.jpe?g$/i, '-640.jpg')]) {
      if (!existsSync(path.join(p.dir, f))) out.push(`${p.file}: its picture ${f} is missing`);
    }
    // A picture inside the article is only ever one of its own, in the one form the importer writes.
    // a pair is one figure holding two of the pictures
    const figures = (p.body.match(/<figure\b/g) ?? []).length + (p.body.match(PICTURE_PAIR) ?? []).length;
    const imgs = (p.body.match(/<img\b/g) ?? []).length;
    const captions = (p.body.match(/<figcaption\b/g) ?? []).length;
    if (figures !== p.pictures.length || imgs !== p.pictures.length || captions !== p.pictures.filter((x) => x.caption !== null).length) {
      out.push(`${p.file}: a picture in the article that is not <figure class="pic"><img src="pic-<n>.jpg" width height alt="…" /> (or a pair, <figure class="pic pair"> with two such <img>) and, if it has one, its <figcaption></figure>`);
    }
    if (new Set(p.pictures.map((x) => x.file)).size !== p.pictures.length) out.push(`${p.file}: one picture placed twice`);
    for (const x of p.pictures) {
      for (const f of [x.file, x.file.replace(/\.jpg$/, '-640.jpg')]) {
        if (!existsSync(path.join(p.dir, f))) out.push(`${p.file}: its picture ${f} is missing`);
      }
    }
    const ids = new Set<string>();
    for (const m of p.body.matchAll(/<([a-zA-Z][a-zA-Z0-9]*)((?:\s+[a-z-]+="[^"]*")*)\s*\/?>/g)) {
      const tag = m[1];
      if (!BODY_TAGS.has(tag)) {
        out.push(`${p.file}: <${tag}> is not something the blog serves`);
        continue;
      }
      for (const a of m[2].matchAll(/([a-z-]+)="([^"]*)"/g)) {
        if (a[1] === 'class') {
          for (const cl of a[2].split(/\s+/)) if (!(BODY_CLASSES[tag] ?? []).includes(cl)) out.push(`${p.file}: <${tag} class="${cl}"> is not something the blog serves`);
        } else if (!(BODY_ATTRS[tag] ?? []).includes(a[1])) out.push(`${p.file}: <${tag} ${a[1]}=…> is not something the blog serves`);
        else if (a[1] === 'id') ids.add(a[2]);
        else if (a[1] === 'href' && /^\s*javascript:/i.test(a[2])) out.push(`${p.file}: a script link`);
      }
    }
    if (/<[a-zA-Z][^>]*\son[a-z]+=/i.test(p.body) || /<!--/.test(p.body)) out.push(`${p.file}: holds an event handler or a comment`);
    const unclosed = (p.body.match(/<(?!\/|hr\b|br\b|img\b)[a-zA-Z]/g) ?? []).length - (p.body.match(/<\//g) ?? []).length;
    if (unclosed !== 0) out.push(`${p.file}: ${unclosed > 0 ? unclosed + ' element(s) left open' : -unclosed + ' stray end tag(s)'}`);
    for (const h of p.body.matchAll(/href="([^"]*)"/g)) {
      const href = h[1];
      if (href.startsWith('#') && !ids.has(href.slice(1))) out.push(`${p.file}: a note points at ${href}, which is not a source`);
      if (href.startsWith('/blog/') && !c.bySlug.has(href.slice(6))) out.push(`${p.file}: links to ${href}, which is no post`);
      if (href.includes('claude.ai')) out.push(`${p.file}: links to claude.ai (${href}); a post links to the blog's own address`);
    }
    if (!/<section class="sources">/.test(p.body)) out.push(`${p.file}: has no Sources`);
  }
  return out;
}

/** MOVED_POSTS against the whole blog: an old address is never a post again, and each leads to a post that is there. */
export function checkMovedPosts(c: BlogContent): string[] {
  const out: string[] = [];
  for (const [from, to] of MOVED_POSTS) {
    if (c.bySlug.has(from)) out.push(`/blog/${from} is a post again and is listed as moved (MOVED_POSTS)`);
    if (!c.bySlug.has(to)) out.push(`/blog/${from} moves to /blog/${to}, which is no post (MOVED_POSTS)`);
  }
  return out;
}

let cache: { content: BlogContent; checkedAt: number } | null = null;

/** The blog, read once in production and re-read when a file changes elsewhere (as the Weekly). */
export function getBlogContent(): BlogContent {
  if (cache && (process.env.NODE_ENV === 'production' || Date.now() - cache.checkedAt < 2000)) return cache.content;
  const fresh = loadBlogContent();
  if (!cache || cache.content.stamp !== fresh.stamp) cache = { content: fresh, checkedAt: Date.now() };
  else cache.checkedAt = Date.now();
  return cache.content;
}
