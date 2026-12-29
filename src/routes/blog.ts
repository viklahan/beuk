import { existsSync } from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import type { Config } from '../config.js';
import { getBlogContent, MOVED_POSTS, type BlogContent, type BlogPost } from '../blog/content.js';
import { renderBlogIndex, renderBlogPost } from '../blog/render.js';
import { renderNotFoundPage } from '../warmth/pages.js';

/**
 * The Beuk Blog (src/blog/*):
 *   GET /blog                 every article, newest first
 *   GET /blog/<slug>          one article
 *   GET /blog/<slug>/<file>   its picture (thumb.jpg, thumb-640.jpg) or one the article places
 *                             (pic-<n>.jpg, pic-<n>-640.jpg), from the article's own folder; nothing else
 * An article whose address changed (MOVED_POSTS) answers its old address, and its pictures' old addresses,
 * with a 301 to the new ones. Any other address that is not an article gets the site's "page not found".
 */
export function blogRoutes(config: Config): Router {
  const router = Router();
  const send = (res: Response, html: string) => res.status(200).type('html').set('Cache-Control', 'no-cache').send(html);
  const notFound = (res: Response) => res.status(404).type('html').set('Cache-Control', 'no-store').send(renderNotFoundPage(config));

  router.get('/blog', (req, res) => {
    if (req.path.endsWith('/')) return res.redirect(301, '/blog');
    return send(res, renderBlogIndex(config, getBlogContent()));
  });

  // the post an old address moved to, if it did (and the post is there)
  const movedTo = (blog: BlogContent, slug: string) => {
    const to = MOVED_POSTS.get(slug);
    return to !== undefined ? blog.bySlug.get(to) : undefined;
  };
  const picturesOf = (post: BlogPost) =>
    [post.thumbnail, post.thumbnail.replace(/\.jpe?g$/i, '-640.jpg'), ...post.pictures.flatMap((x) => [x.file, x.file.replace(/\.jpg$/, '-640.jpg')])];

  router.get('/blog/:slug', (req, res) => {
    const blog = getBlogContent();
    const post = blog.bySlug.get(req.params.slug);
    if (!post) {
      const moved = movedTo(blog, req.params.slug);
      return moved ? res.redirect(301, `/blog/${moved.slug}`) : notFound(res);
    }
    if (req.path.endsWith('/')) return res.redirect(301, `/blog/${post.slug}`);
    return send(res, renderBlogPost(config, blog, post));
  });

  router.get('/blog/:slug/:file', (req, res) => {
    const blog = getBlogContent();
    const post = blog.bySlug.get(req.params.slug);
    const file = req.params.file;
    if (!post) {
      const moved = movedTo(blog, req.params.slug);
      if (moved && picturesOf(moved).includes(file)) return res.redirect(301, `/blog/${moved.slug}/${file}`);
      return res.status(404).type('text').send('not found');
    }
    if (!picturesOf(post).includes(file)) return res.status(404).type('text').send('not found');
    const full = path.join(post.dir, file);
    if (!existsSync(full)) return res.status(404).type('text').send('not found');
    // While the blog is the owner's alone, no shared cache may keep a picture of it (src/door/door.ts).
    res.type('image/jpeg').set('Cache-Control', res.locals.ownerOnly ? 'private, no-store' : 'public, max-age=86400');
    return res.sendFile(full);
  });

  return router;
}
