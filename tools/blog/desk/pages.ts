/* The blog desk's own screens (tools/blogeditor.spec, slice 1): the articles, importing a post into a draft, and the
   preview's frame. English only: the desk is a founders' tool on one machine, not a page the site serves. */
import type { BlogPost } from '../../../src/blog/content.js';
import { longDate } from '../../../src/blog/render.js';
import type { DraftCard } from './store.js';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function page(title: string, body: string, bodyClass = 'desk'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
<link rel="stylesheet" href="/site/site.css" />
<link rel="stylesheet" href="/desk/desk.css" />
</head>
<body class="${bodyClass}">
${body}
</body>
</html>
`;
}

const tokenField = (token: string) => `<input type="hidden" name="token" value="${esc(token)}" />`;
const meta = (p: BlogPost, planned = false) =>
  `${esc(p.category)} · ${planned ? 'planned for ' : ''}${esc(longDate(p.date))} · ${p.readMinutes} min read`;
const saved = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

function copyForm(token: string, slug: string, words: string, replace = false): string {
  return `<form method="post" action="/import">${tokenField(token)}<input type="hidden" name="slug" value="${esc(slug)}" />${replace ? '<input type="hidden" name="replace" value="yes" />' : ''}<button class="btn ${replace ? 'quiet' : 'small'}" type="submit">${words}</button></form>`;
}

export function articlesScreen(posts: BlogPost[], drafts: DraftCard[], token: string): string {
  const live = new Set(posts.map((p) => p.slug));
  // a copy of a published article keeps its published date; a new article's date is the day it is planned for (D1)
  const draftMeta = (d: DraftCard) => !d.post
    ? `<span class="problem">This draft cannot be read yet: ${esc(d.problem ?? '')}</span>`
    : live.has(d.slug)
      ? `<span class="meta">${meta(d.post)}</span>\n<span class="copy">A copy of the published article</span>`
      : `<span class="meta">${meta(d.post, true)}</span>`;
  const draftCards = drafts.length
    ? `<ul class="cards">\n${drafts.map((d) => `<li class="draft" data-slug="${esc(d.slug)}"><a href="/preview/draft/${esc(d.slug)}">
<span class="title">${esc(d.post?.title ?? d.slug)}</span>
${draftMeta(d)}
<span class="saved">Saved ${esc(saved(d.saved))}</span></a></li>`).join('\n')}\n</ul>`
    : '<p class="empty">No drafts yet.</p>';
  const rows = posts.map((p) => `<li class="post" data-slug="${esc(p.slug)}"><a class="title" href="/preview/post/${esc(p.slug)}">${esc(p.title)}</a>
<span class="meta">${meta(p)}</span>${copyForm(token, p.slug, 'Copy to a draft')}</li>`).join('\n');
  return page('Blog desk', `<header class="desk-top">
<div><h1>Blog desk</h1><p class="lead">Write, preview and publish the articles of beuk.studio/blog. It runs on this machine only.</p></div>
<div class="desk-actions"><button class="btn" type="button" disabled>New article</button><a class="btn" href="/import">Import existing</a></div>
<p class="desk-note">New article comes with the editor, the desk's next part. Until then, copy a published article into a draft to preview it.</p>
</header>
<main class="desk-main">
<section id="drafts"><h2>Drafts</h2>
${draftCards}
</section>
<section id="published"><h2>Published <span class="count">${posts.length}</span></h2>
<ol class="posts">
${rows}
</ol>
</section>
</main>`);
}

export function importScreen(posts: BlogPost[], token: string): string {
  return page('Import existing · Blog desk', `<header class="desk-top">
<div><p class="back"><a href="/">All articles</a></p><h1>Import existing</h1>
<p class="lead">Copy a published article into a draft. The published article is not changed: the draft is a copy beside it.</p></div>
</header>
<main class="desk-main">
<ol class="posts">
${posts.map((p) => `<li class="post" data-slug="${esc(p.slug)}"><span class="title">${esc(p.title)}</span>
<span class="meta">${meta(p)}</span>${copyForm(token, p.slug, 'Copy into a draft')}</li>`).join('\n')}
</ol>
</main>`);
}

/** savedAt is null when the draft's folder has lost its post.html: what is left in it is still replaced only when asked. */
export function replaceScreen(p: BlogPost, savedAt: number | null, token: string): string {
  const draft = savedAt === null ? 'a draft folder, without its post.html' : `a draft, last saved ${esc(saved(savedAt))}`;
  return page('Replace the draft? · Blog desk', `<main class="desk-main narrow">
<h1>Replace the draft?</h1>
<p>“${esc(p.title)}” already has ${draft}. Copying it again puts the published article in its place, and the changes made in the draft are lost.</p>
<div class="desk-actions">${copyForm(token, p.slug, 'Replace the draft', true)}<a class="btn" href="/">Keep the draft</a></div>
</main>`);
}

export type View = 'desktop' | 'phone';
export const VIEW_WIDTH: Record<View, number> = { desktop: 1280, phone: 390 };

export function previewScreen(o: { title: string; src: string; draft: boolean; view: View; folder?: string }): string {
  const tab = (v: View, words: string) => `<a href="?view=${v}"${o.view === v ? ' aria-current="page"' : ''}>${words}</a>`;
  return page(`${o.title} · Preview · Blog desk`, `<header class="desk-bar">
<a class="back" href="/">All articles</a>
<span class="desk-title">${esc(o.title)}</span>
<nav class="desk-views" aria-label="Width">${tab('desktop', 'Desktop')}${tab('phone', 'Phone')}</nav>
</header>
${o.draft ? `<p class="desk-unpublished">Not published yet. This is the draft in ${esc(o.folder ?? '')}; the blog does not show it.</p>\n` : ''}<div class="desk-frame ${o.view}">
<iframe src="${esc(o.src)}" width="${VIEW_WIDTH[o.view]}" title="The article as readers will see it"></iframe>
</div>`, 'desk desk-preview');
}

export function cannotShowScreen(slug: string, problem: string): string {
  return page('This draft cannot be shown yet · Blog desk', `<main class="desk-main narrow">
<h1>This draft cannot be shown yet</h1>
<p>The blog could not read the draft of ${esc(slug)}: ${esc(problem)}</p>
</main>`);
}

export function messageScreen(title: string, words: string): string {
  return page(`${title} · Blog desk`, `<main class="desk-main narrow">
<h1>${esc(title)}</h1>
<p>${esc(words)}</p>
<p><a href="/">All articles</a></p>
</main>`);
}
