import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';
import { escAttr, escText, htmlLangAttrs, t } from '../i18n/server.js';
import { MARK } from '../school/render.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { clientDir, SITE_FOOT, SITE_HOME_HREF, SITE_ICON_HTML, SITE_NAV } from '../warmth/pages.js';
import { INLINE_PICTURE, type BlogContent, type BlogPost } from './content.js';

/**
 * /site/blog.css with its bytes' hash as ?v=, as the pictures carry theirs: the page and its stylesheet
 * change together, so a browser holding the old sheet (the edge's browser cache keeps it 4 hours) never
 * sets a new page with it. Without this, the note buttons of 2026-12-06 showed beside their links, as
 * plain buttons, until the old sheet expired. The studio's service worker never answers /site/, so ?v=
 * is enough here (the Help pages need hashed paths: src/help/assets.ts). Read once in production;
 * elsewhere again whenever the file changes.
 */
let blogCss: { mtime: number; href: string } | null = null;
export function blogCssHref(): string {
  const file = path.join(clientDir(), 'site', 'blog.css');
  const prod = (process.env.NODE_ENV ?? '').toLowerCase() === 'production';
  if (blogCss && prod) return blogCss.href;
  const mtime = statSync(file).mtimeMs;
  if (!blogCss || blogCss.mtime !== mtime) {
    blogCss = { mtime, href: `/site/blog.css?v=${createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 10)}` };
  }
  return blogCss.href;
}

/**
 * The Beuk Blog's pages (src/blog/content.ts holds the files): /blog, every
 * article as a tile, newest first; /blog/<slug>, one article. Both wear the
 * public site's own shell, as the legal pages do (src/legal/render.ts): the
 * site's top bar and footer, /site/site.css and the self-hosted
 * /assets/fonts/fonts-site.css, with /site/blog.css for the blog itself. No
 * script, no inline style. The articles are English, as written; the page's
 * own words are src/i18n/site/blog.json.
 *
 * Nothing links here yet (V, 2026-12-03: the landing page and the site's nav
 * get their link once the blog is ready).
 */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "24 November 2026", as the articles write their dates. */
export function longDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
}

export const postUrl = (p: Pick<BlogPost, 'slug'>): string => `/blog/${p.slug}`;
/** A post's picture. `?v=` is its bytes' hash, so a replaced picture gets a new address and no cache serves the old one (BlogPost.pictureVersion). */
const picUrl = (p: BlogPost, small = false): string =>
  `/blog/${p.slug}/${small ? p.thumbnail.replace(/\.jpe?g$/i, '-640.jpg') : p.thumbnail}${p.pictureVersion ? `?v=${p.pictureVersion}` : ''}`;

/** A picture inside the article, as served: its 640 px copy unless the column is wider, with its own
 *  ?v=, and lazy, since it stands below the fold. The column is the article card's (.post, 780 px less
 *  its padding: 660 px). Below 780 px it is the screen less at least 78 px (measured at 390 px: the page's
 *  and the card's padding and border), so a 390 px phone at 2x takes the 640 px copy, not the 1600.
 *  A picture taller than it is wide (the manga article's vertical strip, 2026-12-04) stands at most
 *  560 px tall, centred, as a tall lead picture does; its width is then that height's share.
 *  Its alt text and caption are the article's as written (escaped by the importer; V, 2026-12-05: "keep
 *  captions + alt"): an illustration keeps alt="" and has no caption. */
export const TALL_PICTURE_MAX_PX = 560;
function inlinePicture(p: BlogPost, file: string, width: string, height: string, alt = '', caption?: string): string {
  const pic = p.pictures.find((x) => x.file === file);
  const q = pic?.version ? `?v=${pic.version}` : '';
  const big = `/blog/${p.slug}/${file}${q}`;
  const small = `/blog/${p.slug}/${file.replace(/\.jpg$/, '-640.jpg')}${q}`;
  const tall = Number(height) > Number(width);
  const sizes = tall
    ? `${Math.min(660, Math.ceil((TALL_PICTURE_MAX_PX * Number(width)) / Number(height)))}px`
    : '(max-width: 780px) calc(100vw - 78px), 660px';
  return `<figure class="pic${tall ? ' tall' : ''}"><img src="${small}" srcset="${small} 640w, ${big} ${width}w" sizes="${sizes}" width="${width}" height="${height}" alt="${alt}" loading="lazy" decoding="async" />${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
}

function navClass(href: string): string {
  if (href === '/studio') return 'btn-sm';
  return href === '/help' || href === '/studio?signin' ? 'nl opt' : 'nl';
}

interface BlogPageOpts {
  title: string;
  description: string;
  path: string;
  body: string;
  skip: string;
  bodyClass: string;
  /** An article's picture and date, for link previews. */
  article?: BlogPost;
}

function blogPage(config: Config, o: BlogPageOpts, lang = 'en'): string {
  const canonical = `${config.appBaseUrl}${o.path}`;
  const home = escAttr(t(lang, 'site.shell.homeAria'));
  const nav = SITE_NAV.map(([href, key]) => `<a class="${navClass(href)}" href="${href}">${esc(t(lang, key))}</a>`).join('\n          ');
  const foot = SITE_FOOT.map(([href, key]) => `<a href="${href}">${esc(t(lang, key))}</a>`).join('\n            ');
  const a = o.article;
  const image = a
    ? `<meta property="og:image" content="${esc(config.appBaseUrl + picUrl(a))}" />
    <meta property="og:image:width" content="${a.thumbnailWidth}" />
    <meta property="og:image:height" content="${a.thumbnailHeight}" />
    <meta property="article:published_time" content="${esc(a.date)}" />
    <meta property="article:section" content="${esc(a.category)}" />`
    : `<meta property="og:image" content="${esc(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />`;
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${esc(o.title)}</title>
    <meta name="description" content="${esc(o.description)}" />
    <link rel="canonical" href="${esc(canonical)}" />
    ${SITE_ICON_HTML}
    <meta property="og:type" content="${a ? 'article' : 'website'}" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:title" content="${esc(a ? a.title : o.title)}" />
    <meta property="og:description" content="${esc(o.description)}" />
    ${image}
    <meta name="twitter:card" content="summary_large_image" />
    <!-- Self-hosted (assets/fonts): opening Beuk tells no font host the visitor's address. -->
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="/site/site.css" />
    <link rel="stylesheet" href="${blogCssHref()}" />
  </head>
  <body class="${o.bodyClass}">
    <a class="skip" href="#top">${escText(o.skip)}</a>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${home}">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">${escText(t(lang, 'site.shell.tagline'))}</span>
        </a>
        <nav aria-label="${escAttr(t(lang, 'site.navAria'))}">
          ${nav}
        </nav>
      </div>
    </header>

    <main id="top">
      <div class="wrap">
${o.body}
      </div>
    </main>

    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            <a class="lockup" href="${SITE_HOME_HREF}" aria-label="${home}">
              ${MARK.replace('width="24" height="31"', 'width="21" height="28"')}
              <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>${escText(t(lang, 'site.shell.footBlurb'))}</p>
          </div>
          <nav aria-label="${escAttr(t(lang, 'site.footAria'))}">
            ${foot}
          </nav>
        </div>
        <p class="footline">${escText(t(lang, 'blog.footline'))}</p>
      </div>
    </footer>
  </body>
</html>
`;
}

function when(p: BlogPost, lang: string): string {
  return `<time datetime="${esc(p.date)}">${esc(longDate(p.date))}</time> · ${escText(t(lang, 'blog.minRead', { n: p.readMinutes }))}`;
}

function tile(p: BlogPost, newest: boolean, lang: string): string {
  // The newest tile is wide, so it takes the large picture as well; a small tile asks only for the small one.
  const pic = newest
    ? `<img class="t-pic" src="${picUrl(p, true)}" srcset="${picUrl(p, true)} 640w, ${picUrl(p)} ${p.thumbnailWidth}w" sizes="(max-width: 760px) 100vw, 640px" width="${p.thumbnailWidth}" height="${p.thumbnailHeight}" alt="" />`
    : `<img class="t-pic" src="${picUrl(p, true)}" width="${p.thumbnailWidth}" height="${p.thumbnailHeight}" alt="" loading="lazy" />`;
  return `<li class="tile${newest ? ' newest' : ''}">
            <a href="${postUrl(p)}">
              ${pic}
              <span class="t-text">
                <span class="t-kick">${esc(p.category)}${newest ? ` <span class="t-new">${escText(t(lang, 'blog.newest'))}</span>` : ''}</span>
                <h2 class="t-title">${esc(p.title)}</h2>
                <span class="t-stand">${esc(p.standfirst)}</span>
                <span class="t-meta">${when(p, lang)}</span>
              </span>
            </a>
          </li>`;
}

export function renderBlogIndex(config: Config, blog: BlogContent, lang = 'en'): string {
  const [newest, ...rest] = blog.posts;
  const body = `        <header class="blog-head">
          <h1>${escText(t(lang, 'blog.name'))}</h1>
          <p class="blog-deck">${escText(t(lang, 'blog.indexDeck'))}</p>
        </header>
        <ol class="blog-list" aria-label="${escAttr(t(lang, 'blog.indexAria'))}">
          ${newest ? [tile(newest, true, lang), ...rest.map((p) => tile(p, false, lang))].join('\n          ') : ''}
        </ol>`;
  return blogPage(config, {
    title: t(lang, 'blog.indexTitle'),
    description: t(lang, 'blog.indexDeck'),
    path: '/blog',
    body,
    skip: t(lang, 'blog.skipIndex'),
    bodyClass: 'blog-page blog-index',
  }, lang);
}

/** A section break: the articles' own ornament, the Beuk mark between two rules. */
const BREAK = `<div class="brk" aria-hidden="true"><span></span>${MARK.replace('width="24" height="31"', 'width="14" height="18"')}<span></span></div>`;

/** Whether an article quotes a price (a sum in dollars, pounds, euros or cents): such an article
 *  carries the note that prices are as of the time of writing (V, 2026-12-03). A sum in millions or
 *  billions is not a price (a scheme's losses, a law's turnover threshold) and does not count. */
export function quotesPrices(articleHtml: string): boolean {
  return /[$£€]\s?\d[\d,.]*(?![\d,.]|\s?(?:million|billion)\b)|\d\s?¢/.test(articleHtml);
}

/**
 * A note opens its source where the reader is (V, 2026-12-06: "show the source where the claim is").
 *   - Each source gets a card: its number, title, publisher and what the article uses it for, plus a Close
 *     button. The card is an HTML popover, so it needs no script. It opens on top of the page, and a tap
 *     outside or Esc closes it as well.
 *   - Each note (<a href="#sN">, whatever <sup> stands around it) gets a button that opens its card, set
 *     beside the link it always had.
 *   - Each line of the list at the end gets a button that opens the same card, so the list can stay short.
 *   - blog.css shows the buttons only where the browser has popovers (@supports selector(:popover-open)).
 *     Anywhere else the notes jump to the list as before, and the list shows everything.
 * The stored article is unchanged; this is only how it is served.
 */
function sourcePreviews(article: string, sources: string, lang: string): { article: string; sources: string; cards: string } {
  const items = [...sources.matchAll(/<li id="(s(\d+))">([\s\S]*?)<\/li>/g)];
  if (!items.length) return { article, sources, cards: '' };
  const ids = new Set(items.map((m) => m[1]));
  const name = (n: string) => escAttr(t(lang, 'blog.sourceCard', { n }));
  const open = (id: string, cls: string, inner: string, label?: string) =>
    `<button type="button" class="${cls}" popovertarget="card-${id}"${label ? ` aria-label="${label}"` : ''}>${inner}</button>`;
  const cards = items
    .map(([, id, n, inner]) => `<div class="src-card" id="card-${id}" popover aria-label="${name(n)}">
            <p class="src-card-n">${escText(t(lang, 'blog.sourceCard', { n }))}</p>
            ${inner}
            <button type="button" class="src-card-close" popovertarget="card-${id}" popovertargetaction="hide">${escText(t(lang, 'blog.sourceClose'))}</button>
          </div>`)
    .join('\n          ');
  return {
    article: article.replace(/<a href="#(s(\d+))">([\s\S]*?)<\/a>/g, (m, id: string, n: string, text: string) =>
      ids.has(id) ? `<a class="cite-jump" href="#${id}">${text}</a>${open(id, 'cite-open', text, name(n))}` : m),
    sources: sources.replace(/<li id="(s\d+)">([\s\S]*?)<\/li>/g, (_m, id: string, inner: string) =>
      `<li id="${id}">${inner} ${open(id, 'src-open', escText(t(lang, 'blog.sourceMore')))}</li>`),
    cards: `<div class="src-cards">
          ${cards}
          </div>`,
  };
}

export function renderBlogPost(config: Config, blog: BlogContent, p: BlogPost, lang = 'en'): string {
  const at = p.body.indexOf('<section class="sources">');
  const served = sourcePreviews(
    (at < 0 ? p.body : p.body.slice(0, at))
      .trim()
      .replace(/<hr \/>/g, BREAK)
      .replace(INLINE_PICTURE, (_m, file: string, w: string, h: string, alt: string, caption?: string) => inlinePicture(p, file, w, h, alt, caption)),
    at < 0 ? '' : p.body.slice(at).trim(),
    lang,
  );
  const article = served.article;
  const sources = served.cards ? `${served.sources}\n          ${served.cards}` : served.sources;
  const i = blog.posts.indexOf(p);
  const newer = i > 0 ? blog.posts[i - 1] : undefined;
  const older = i >= 0 ? blog.posts[i + 1] : undefined;
  const tall = p.thumbnailHeight > p.thumbnailWidth;
  const stamp = `<img src="/site/blog-stamp.webp" width="150" height="180" alt="${escAttr(t(lang, 'blog.stampAlt'))}" />`;
  const more = (q: BlogPost | undefined, cls: string, label: string) =>
    q ? `<a class="${cls}" href="${postUrl(q)}"><span>${escText(label)}</span>${esc(q.title)}</a>` : '<span></span>';
  const body = `        <nav class="crumbs" aria-label="${escAttr(t(lang, 'blog.name'))}"><a href="/blog">${escText(t(lang, 'blog.all'))}</a></nav>
        <article class="post">
          <header class="post-head">
            <p class="post-kick">${esc(p.category)}</p>
            <h1>${esc(p.title)}</h1>
            <p class="post-stand">${esc(p.standfirst)}</p>
            <p class="post-meta">${escText(t(lang, 'blog.name'))} · ${esc(p.category)} · ${when(p, lang)}</p>${quotesPrices(article) ? `
            <p class="post-note">${escText(t(lang, 'blog.pricesNote'))}</p>` : ''}
          </header>
          <figure class="post-pic${tall ? ' tall' : ''}"><img src="${picUrl(p)}" width="${p.thumbnailWidth}" height="${p.thumbnailHeight}" alt="${escAttr(p.thumbnailAlt)}" />${p.thumbnailCaption ? `<figcaption>${esc(p.thumbnailCaption)}</figcaption>` : ''}</figure>
          <div class="post-body">
${article}
          </div>
          <div class="post-made">
            ${p.stampCaption ? `<figure class="post-stamp">${stamp}<figcaption>${esc(p.stampCaption)}</figcaption></figure>` : stamp}
            <p>${esc(p.made)}</p>
          </div>
${sources}
        </article>
        <nav class="post-more" aria-label="${escAttr(t(lang, 'blog.moreAria'))}">
          ${more(older, 'older', t(lang, 'blog.older'))}
          ${more(newer, 'newer', t(lang, 'blog.newer'))}
        </nav>`;
  return blogPage(config, {
    title: `${p.title} — ${t(lang, 'blog.name')}`,
    description: p.standfirst,
    path: postUrl(p),
    body,
    skip: t(lang, 'blog.skip'),
    bodyClass: 'blog-page blog-post',
    article: p,
  }, lang);
}
