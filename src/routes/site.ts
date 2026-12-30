import { Router } from 'express';
import type { Config } from '../config.js';
import type { Door } from '../door/door.js';
import { getHelpContent } from '../help/content.js';
import { getSchoolContent } from '../school/content.js';
import { getWeeklyContent } from '../weekly/content.js';
import { getBowmarketContent } from '../bowmarket/content.js';
import { getDropsContent, released } from '../drops/content.js';
import { getBlogContent } from '../blog/content.js';
import { oldFontsLangs, oldFontsPath } from './old-fonts-page.js';

/** The comparison pages (client/site/compare/<slug>.html, served by Caddy at /compare/<slug>). */
export const COMPARE_SLUGS = ['atticus', 'vellum', 'reedsy-studio', 'dabble', 'scrivener', 'novelcrafter'] as const;

/**
 * The public site's crawler files, served by the app (Caddy proxies these
 * two paths to it — see the Caddyfile) because they carry the configured
 * origin (APP_BASE_URL):
 *
 *   GET /robots.txt    what may be crawled, and where the sitemap is
 *   GET /sitemap.xml   every public page: the landing page, Help (each
 *                      guide and each error entry), the legal pages,
 *                      the changelog and roadmap, /features, /compare
 *                      and each comparison, /school with every course
 *                      and lesson, and /support while
 *                      KOFI_URL is set (it is a 404 otherwise)
 *
 * Kept out of search: the studio's app shell (/studio, /index.html), the
 * API, reading copies (/read — private drafts behind a link), the
 * password-reset page and Help search results.
 */
export function siteRoutes(config: Config, door: Door): Router {
  const router = Router();
  const base = config.appBaseUrl;

  // /homeport: the studio's Homeport button, as an address you can say aloud. `?home` keeps a
  // signed-in writer on the landing page; any query the link came with rides along after it.
  router.get('/homeport', (req, res) => {
    const q = req.originalUrl.indexOf('?');
    const rest = q === -1 ? '' : req.originalUrl.slice(q + 1);
    res.setHeader('Cache-Control', 'no-store');
    return res.redirect(302, rest ? `/?home&${rest}` : '/?home');
  });

  router.get('/robots.txt', (_req, res) => {
    res.type('text/plain; charset=utf-8').setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      [
        'User-agent: *',
        'Disallow: /api/',
        'Disallow: /read/',
        'Disallow: /reset',
        'Disallow: /account',
        'Disallow: /studio',
        'Disallow: /index.html',
        'Disallow: /help/search',
        '',
        `Sitemap: ${base}/sitemap.xml`,
        '',
      ].join('\n'),
    );
  });

  router.get('/sitemap.xml', async (_req, res, next) => {
    let state;
    try {
      state = await door.state();
    } catch (err) {
      return next(err);
    }
    const c = getHelpContent();
    const everything = [
      '/',
      '/help',
      ...c.guides.map((g) => `/help/${g.slug}`),
      '/help/errors',
      ...c.errors.map((e) => `/help/errors/${e.code}`),
      '/changelog',
      '/roadmap',
      '/privacy',
      '/terms',
      '/features',
      '/ramp',
      '/agora',
      '/school',
      ...getSchoolContent().courses.flatMap((course) => [`/school/${course.slug}`, ...course.lessons.map((l) => `/school/${course.slug}/${l.slug}`)]),
      '/school/weekly',
      ...getWeeklyContent().issues.flatMap((i) => [`/school/weekly/${i.number}`, ...[...i.storyBySlug.values()].filter((s) => s.hasPage).map((s) => `/school/weekly/${i.number}/${s.slug}`)]),
      ...(getWeeklyContent().monthlies ?? []).filter((m) => m.after !== null).map((m) => `/school/weekly/monthly/${m.month}`),
      '/school/bowmarket',
      ...getBowmarketContent().items.map((i) => `/school/bowmarket/${i.slug}`),
      '/bodega',
      ...released(getDropsContent()).map((d) => `/bodega/${d.number}`),
      '/blog',
      ...getBlogContent().posts.map((p) => `/blog/${p.slug}`),
      '/compare',
      ...COMPARE_SLUGS.map((s) => `/compare/${s}`),
      '/grade',
      '/aris',
      ...oldFontsLangs().map(oldFontsPath),
      '/status',
      ...(config.kofiUrl ? ['/support'] : []),
      ...(config.arisEnabled ? ['/byok'] : []),
    ];
    // What a visitor who is not signed in can open (src/door/door.ts).
    const paths = state.inviteOnly ? ['/', '/privacy', '/terms', '/status'] : everything.filter((p) => !state.blogPrivate || !/^\/blog(\/|$)/.test(p));
    const xmlEsc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const lastmod = new Map(c.guides.map((g) => [`/help/${g.slug}`, g.updated]));
    const urls = paths
      .map((p) => {
        const mod = lastmod.get(p);
        return `  <url><loc>${xmlEsc(base + p)}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ''}</url>`;
      })
      .join('\n');
    res.type('application/xml; charset=utf-8').setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
  });

  return router;
}
