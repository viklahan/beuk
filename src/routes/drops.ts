import { existsSync } from 'node:fs';
import path from 'node:path';
import { Router, type Response } from 'express';
import type { Config } from '../config.js';
import { DOWNLOAD_TYPES, SAFE_FILE, findDrop, getDropsContent, type DropsContent } from '../drops/content.js';
import { renderDrop, renderDrops } from '../drops/render.js';
import { getSchoolContent } from '../school/content.js';
import { renderSchoolNotFound } from '../school/render.js';

/**
 * The Bodega (src/drops/*): Beuk's drops, prompts and giveaways at no set
 * time, at beuk.studio/bodega (V, 2026-12-15), drawn in the School's shell
 * with its own tab. Caddy sends /bodega and /bodega/* to the app.
 *   GET /bodega                        every drop that has appeared, newest first
 *   GET /bodega/<n>                    one drop
 *   GET /bodega/<n>/files/<file>       its picture, or its download (only the
 *                                            two files its front matter names)
 * A drop dated in the future answers 404 until its day, files included, and a
 * closed giveaway's download answers 410.
 * `opts` lets a test read another folder and set the clock.
 */
export function dropsRoutes(config: Config, opts: { content?: () => DropsContent; now?: () => Date } = {}): Router {
  const router = Router();
  const content = opts.content ?? getDropsContent;
  const now = opts.now ?? (() => new Date());
  const send = (res: Response, html: string, status = 200) => {
    res.status(status).type('html').set('Cache-Control', 'no-cache').send(html);
  };
  const notFound = (res: Response) => send(res, renderSchoolNotFound({ config, content: getSchoolContent() }, 'There is no drop at that address.'), 404);
  const numberOf = (s: string) => (/^[1-9]\d{0,3}$/.test(s) ? Number(s) : null);

  router.get('/bodega', (req, res) => {
    if (req.path.endsWith('/')) return res.redirect(301, '/bodega');
    return send(res, renderDrops(config, content(), now()));
  });

  router.get('/bodega/:n/files/:file', (req, res) => {
    const n = numberOf(req.params.n);
    const file = req.params.file;
    const c = content();
    const d = n === null ? null : findDrop(c, n, now());
    if (!d || !SAFE_FILE.test(file) || (file !== d.picture && file !== d.file)) return res.status(404).type('text').send('not found');
    const full = path.join(d.dir, file);
    if (!existsSync(full)) return res.status(404).type('text').send('not found');
    if (file === d.file && d.closes && d.closes < now().toISOString().slice(0, 10)) return res.status(410).type('text').send('This giveaway has closed.');
    res.type(DOWNLOAD_TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream');
    if (file === d.file) res.set('Content-Disposition', `attachment; filename="${file}"`).set('Cache-Control', 'no-cache');
    else res.set('Cache-Control', 'public, max-age=86400');
    return res.sendFile(full);
  });

  router.get('/bodega/:n', (req, res) => {
    const n = numberOf(req.params.n);
    const c = content();
    const d = n === null ? null : findDrop(c, n, now());
    if (!d) return notFound(res);
    return send(res, renderDrop(config, c, d, now()));
  });

  return router;
}
