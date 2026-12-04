import { existsSync } from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import type { Config } from '../config.js';
import { getBlogContent } from '../blog/content.js';
import { renderBlogIndex, renderBlogPost } from '../blog/render.js';
import { renderNotFoundPage } from '../warmth/pages.js';

/**
 * The Beuk Blog (src/blog/*):
 *   GET /blog                 every article, newest first
 *   GET /blog/<slug>          one article
 *   GET /blog/<slug>/<file>   its picture (thumb.jpg, thumb-640.jpg) or one the article places
 *                             (pic-<n>.jpg, pic-<n>-640.jpg), from the article's own folder; nothing else
 * An address that is not an article gets the site's "page not found", as any other.
 */
export function blogRoutes(config: Config): Router {
  const router = Router();
  const send = (res: Response, html: string) => res.status(200).type('html').set('Cache-Control', 'no-cache').send(html);
  const notFound = (res: Response) => res.status(404).type('html').set('Cache-Control', 'no-store').send(renderNotFoundPage(config));

  router.get('/blog', (req, res) => {
    if (req.path.endsWith('/')) return res.redirect(301, '/blog');
    return send(res, renderBlogIndex(config, getBlogContent()));
  });

  router.get('/blog/:slug', (req, res) => {
    const blog = getBlogContent();
    const post = blog.bySlug.get(req.params.slug);
    if (!post) return notFound(res);
    if (req.path.endsWith('/')) return res.redirect(301, `/blog/${post.slug}`);
    return send(res, renderBlogPost(config, blog, post));
  });

  router.get('/blog/:slug/:file', (req, res) => {
    const post = getBlogContent().bySlug.get(req.params.slug);
    const file = req.params.file;
    const pictures = post
      ? [post.thumbnail, post.thumbnail.replace(/\.jpe?g$/i, '-640.jpg'), ...post.pictures.flatMap((x) => [x.file, x.file.replace(/\.jpg$/, '-640.jpg')])]
      : [];
    if (!post || !pictures.includes(file)) return res.status(404).type('text').send('not found');
    const full = path.join(post.dir, file);
    if (!existsSync(full)) return res.status(404).type('text').send('not found');
    res.type('image/jpeg').set('Cache-Control', 'public, max-age=86400');
    return res.sendFile(full);
  });

  return router;
}
