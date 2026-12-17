/* The blog desk's own screens (tools/blogeditor.spec): the articles, importing a post into a draft, a new article, the
   editor's page (slice 2), and the preview's frame. English only: the desk is a founders' tool on one machine, not a
   page the site serves. */
import { readFileSync } from 'node:fs';
import type { BlogPost } from '../../../src/blog/content.js';
import { longDate } from '../../../src/blog/render.js';
import type { Merged, Publication, Step } from './publish.js';
import type { DraftCard, PrMark } from './store.js';

export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The Beuk mark (client/assets/brand/beuk-mark-small.svg, the drawing the site's 24-44 px marks use), inline so it
 *  takes the ink colour; its gold stays gold. */
const MARK = readFileSync(new URL('../../../client/assets/brand/beuk-mark-small.svg', import.meta.url), 'utf8')
  .replace(/<!--[\s\S]*?-->/g, '').trim()
  .replace('<svg ', '<svg class="desk-mark" width="18" height="23" aria-hidden="true" focusable="false" ');
/** The desk's name, as the site's lockup: the mark, "beuk", and what this is. Compact on the editor's and the
 *  preview's bars, where the mark alone leads back to the articles. */
export const brand = (compact = false) => compact
  ? `<a class="desk-brand compact" href="/" aria-label="Blog desk: all articles" title="All articles">${MARK}</a>`
  : `<a class="desk-brand" href="/" aria-label="Blog desk: all articles">${MARK}<span class="desk-word">beuk<span class="desk-sub">Blog desk</span></span></a>`;
/** The strip over the desk's own screens (not the editor's or the preview's, which have their bars). */
const topbar = () => `<div class="desk-topbar"><div class="desk-topbar-in">${brand()}<span class="desk-here" title="The desk answers on 127.0.0.1 only">On this machine only</span></div></div>
`;

export function page(title: string, body: string, bodyClass = 'desk', head = '', chrome = bodyClass === 'desk'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
<link rel="stylesheet" href="/site/site.css" />
<link rel="stylesheet" href="/desk/desk.css" />${head}
</head>
<body class="${bodyClass}">
${chrome ? topbar() : ''}${body}
</body>
</html>
`;
}

export const tokenField = (token: string) => `<input type="hidden" name="token" value="${esc(token)}" />`;
const meta = (p: BlogPost, planned = false) =>
  `${esc(p.category)} · ${planned ? 'planned for ' : ''}${esc(longDate(p.date))} · ${p.readMinutes} min read`;
const saved = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
/** An article's lead picture, small: the 640 copy, which every published post has and a draft may not have yet. */
const thumb = (src: string | null, cls: string) => src
  ? `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" />`
  : `<span class="${cls} none" aria-hidden="true">${MARK}</span>`;
export const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

function copyForm(token: string, slug: string, words: string, replace = false): string {
  return `<form method="post" action="/import">${tokenField(token)}<input type="hidden" name="slug" value="${esc(slug)}" />${replace ? '<input type="hidden" name="replace" value="yes" />' : ''}<button class="btn ${replace ? 'quiet' : 'small'}" type="submit">${words}</button></form>`;
}

/** What the desk writes (V, 2026-12-15: drops are posted from the desk too): the switch over its two home screens. */
export type DeskType = 'blog' | 'drop';
export const typeSwitch = (here: DeskType) => `<nav class="desk-views desk-type" aria-label="What the desk writes">${
  ([['blog', '/', 'Blog posts'], ['drop', '/drops', 'Bodega drops']] as const)
    .map(([t, href, words]) => `<a href="${href}"${t === here ? ' aria-current="page"' : ''}>${words}</a>`).join('')}</nav>`;

export function articlesScreen(posts: BlogPost[], drafts: DraftCard[], token: string): string {
  const live = new Set(posts.map((p) => p.slug));
  // a copy of a published article keeps its published date; a new article's date is the day it is planned for (D1)
  const draftMeta = (d: DraftCard) => !d.post
    ? `<span class="problem">This draft cannot be read yet: ${esc(d.problem ?? '')}</span>`
    : live.has(d.slug)
      ? `<span class="meta">${meta(d.post)}</span>\n<span class="copy">A copy of the published article</span>`
      : `<span class="meta">${meta(d.post, true)}</span>`;
  const draftCards = drafts.length
    ? `<ul class="cards">\n${drafts.map((d) => `<li class="draft" data-slug="${esc(d.slug)}"><a class="card-link" href="/edit/${esc(d.slug)}">
${thumb(d.thumb ? `/draft/${d.slug}/thumb-640.jpg?v=${Math.round(d.saved)}` : null, 'card-pic')}
<span class="title">${esc(d.post?.title || d.slug)}</span>
${draftMeta(d)}
<span class="saved">Saved ${esc(saved(d.saved))}</span>${d.pr ? `\n<span class="copy">${d.pr.number === null ? `On GitHub as ${esc(d.pr.branch)}` : `In pull request #${d.pr.number}`}</span>` : ''}</a>
<span class="card-actions"><a class="btn small" href="/preview/draft/${esc(d.slug)}">Preview</a><a class="btn small" href="/publish/${esc(d.slug)}">Publish…</a></span></li>`).join('\n')}\n</ul>`
    : '<p class="empty">No drafts yet. Start a new article, or copy a published one into a draft.</p>';
  const rows = posts.map((p) => `<li class="post" data-slug="${esc(p.slug)}">${thumb(`/blog/${p.slug}/thumb-640.jpg`, 'post-pic')}<a class="title" href="/preview/post/${esc(p.slug)}">${esc(p.title)}</a>
<span class="meta">${meta(p)}</span>${copyForm(token, p.slug, 'Copy to a draft')}</li>`).join('\n');
  return page('Blog desk', `<header class="desk-top">
<div>${typeSwitch('blog')}<h1>Blog desk</h1><p class="lead">Write, preview and publish the articles of beuk.studio/blog. It runs on this machine only.</p>
<p class="desk-stats"><span>${plural(drafts.length, 'draft')}</span><span>${plural(posts.length, 'published article')}</span>${posts[0] ? `<span>Newest ${esc(longDate(posts[0].date))}</span>` : ''}</p></div>
<div class="desk-actions"><a class="btn" href="/new">New article</a><a class="btn" href="/import">Import existing</a></div>
</header>
<main class="desk-main">
<section id="drafts"><h2>Drafts <span class="count">${drafts.length}</span></h2>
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
<p class="lead">Bring articles into drafts, to change them or to publish them. Nothing published is changed: a draft is a copy beside it.</p></div>
</header>
<main class="desk-main">
<section id="from-blog"><h2>From the blog</h2>
<p class="hint">Choose the published articles to copy. One that has a draft already keeps it: the desk asks before replacing it.</p>
<form method="post" action="/import">${tokenField(token)}
<ol class="posts picks">
${posts.map((p) => `<li class="post" data-slug="${esc(p.slug)}"><label><input type="checkbox" name="slug" value="${esc(p.slug)}" /> <span class="title">${esc(p.title)}</span></label>
<span class="meta">${meta(p)}</span></li>`).join('\n')}
</ol>
<div class="desk-actions"><button class="btn" type="submit">Copy into drafts</button></div>
</form>
</section>
<section id="from-folder"><h2>From a post folder</h2>
<p class="hint">A post as it was written: a folder named YYYY-MM-DD-slug, with its page, its tb picture and, if it has inline pictures, its pictures.txt. It goes through the blog’s importer, tools/blog/import_post.py, word for word, as every published post did, on the folder’s date. The folder is only read: its fact-check.md stays in it.</p>
<form class="desk-form" method="post" action="/import/folder">${tokenField(token)}
<label>The folder, as a path on this machine<input name="folder" required spellcheck="false" autocomplete="off" /></label>
<div class="desk-actions"><button class="btn" type="submit">Import into a draft</button></div>
</form>
</section>
</main>`);
}

/** What a copy of several published articles did: the drafts made, and those that had one already, kept. */
export function copiedScreen(o: { made: BlogPost[]; kept: BlogPost[]; missing: string[]; token: string }): string {
  const link = (p: BlogPost) => `<a href="/edit/${esc(p.slug)}">${esc(p.title)}</a>`;
  return page('Copied into drafts · Blog desk', `<main class="desk-main narrow">
<h1>Copied into drafts</h1>
${o.made.length ? `<p>${o.made.length === 1 ? 'This article is a draft now:' : `These ${o.made.length} articles are drafts now:`}</p>
<ul class="done">
${o.made.map((p) => `<li>${link(p)}</li>`).join('\n')}
</ul>` : '<p>No draft was made.</p>'}
${o.kept.length ? `<p>${o.kept.length === 1 ? 'This one already has a draft, kept as it is.' : 'These already have drafts, kept as they are.'} Replacing a draft puts the published article in its place, and the changes made in the draft are lost.</p>
<ul class="kept">
${o.kept.map((p) => `<li>${link(p)} ${copyForm(o.token, p.slug, 'Replace the draft', true)}</li>`).join('\n')}
</ul>` : ''}
${o.missing.length ? `<p>Not published, so not copied: ${o.missing.map((s) => `/blog/${esc(s)}`).join(', ')}.</p>` : ''}
<p><a href="/#drafts">All drafts</a></p>
</main>`);
}

/** A writer's folder, imported: what the importer said, and where the draft is. */
export function folderImportedScreen(o: { slug: string; title: string; said: string[]; replaced: boolean }): string {
  return page('Imported into a draft · Blog desk', `<main class="desk-main narrow">
<h1>Imported into a draft</h1>
<p>“${esc(o.title)}” is a draft now${o.replaced ? ', in place of the draft it had' : ''}. What the importer said:</p>
<pre class="said">${esc(o.said.join('\n'))}</pre>
<div class="desk-actions"><a class="btn" href="/edit/${esc(o.slug)}">Open in the editor</a><a class="btn quiet" href="/preview/draft/${esc(o.slug)}">Preview</a></div>
</main>`);
}

/** A writer's folder whose article has a draft already: replaced only when asked. */
export function folderReplaceScreen(o: { slug: string; folder: string; savedAt: number | null; token: string }): string {
  const draft = o.savedAt === null ? 'a draft folder, without its post.html' : `a draft, last saved ${esc(saved(o.savedAt))}`;
  return page('Replace the draft? · Blog desk', `<main class="desk-main narrow">
<h1>Replace the draft?</h1>
<p>/blog/${esc(o.slug)} already has ${draft}. Importing the folder again puts what the importer makes in its place, and the changes made in the draft are lost.</p>
<div class="desk-actions"><form method="post" action="/import/folder">${tokenField(o.token)}<input type="hidden" name="folder" value="${esc(o.folder)}" /><input type="hidden" name="replace" value="yes" /><button class="btn quiet" type="submit">Replace the draft</button></form><a class="btn" href="/">Keep the draft</a></div>
</main>`);
}

/** A writer's folder that made no draft, and why: the desk's words, then the importer's own. */
export function folderRefusedScreen(o: { refused: string; said: string[] }): string {
  return page('Not imported · Blog desk', `<main class="desk-main narrow">
<h1>Not imported</h1>
<p>${esc(o.refused)}</p>
${o.said.length ? `<pre class="said">${esc(o.said.join('\n'))}</pre>` : ''}
<p><a href="/import#from-folder">Import existing</a> · <a href="/">All articles</a></p>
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

export function previewScreen(o: { title: string; src: string; draft: boolean; view: View; folder?: string; token: string; address?: string; pdf?: boolean; back?: [string, string]; unpublished?: string }): string {
  const tab = (v: View, words: string) => `<a href="?view=${v}"${o.view === v ? ' aria-current="page"' : ''}>${words}</a>`;
  // the PDF (slice 3): printed by Chromium from the page in the frame, with the desk's print options
  const pdf = `<details class="desk-pdf"><summary class="btn small">PDF</summary>
<form method="post" action="/pdf${esc(o.src)}" target="_blank">${tokenField(o.token)}
<label>Paper <select name="paper"><option value="a4">A4</option><option value="letter">US Letter</option></select></label>
<label>Sources <select name="sources"><option value="full">The full list</option><option value="line">One line</option></select></label>
<label><input type="checkbox" name="pictures" checked /> Pictures</label>
<label><input type="checkbox" name="made" checked /> The “How this was made” line</label>
<label><input type="checkbox" name="numbers" checked /> Page numbers</label>
<button class="btn small" type="submit">Make the PDF</button>
<p class="hint">For checking only: the PDF opens in a new tab, and the desk keeps no copy.</p>
</form>
</details>`;
  const address = o.address ?? `beuk.studio/blog/${o.src.split('/').pop() ?? ''}`;
  const [backHref, backWords] = o.back ?? ['/', 'All articles'];
  return page(`${o.title} · Preview · Blog desk`, `<header class="desk-bar">
${brand(true)}<a class="back" href="${esc(backHref)}">${esc(backWords)}</a>
<span class="desk-title">${esc(o.title)}</span>
<nav class="desk-views" aria-label="Width">${tab('desktop', 'Desktop')}${tab('phone', 'Phone')}</nav>
${o.pdf === false ? '' : pdf}
</header>
${o.draft ? `<p class="desk-unpublished"><span class="desk-chip">Draft</span> ${esc(o.unpublished ?? `Not published yet. This is the draft in ${o.folder ?? ''}; the blog does not show it.`)}</p>\n` : ''}<div class="desk-frame ${o.view}">
<div class="desk-device">${o.view === 'desktop' ? `<div class="desk-chrome" aria-hidden="true"><span class="desk-dots"></span><span class="desk-url">${esc(address)}</span></div>` : ''}
<iframe src="${esc(o.src)}" width="${VIEW_WIDTH[o.view]}" title="The article as readers will see it"></iframe>
</div>
</div>`, 'desk desk-preview');
}

export function cannotShowScreen(slug: string, problem: string): string {
  return page('This draft cannot be shown yet · Blog desk', `<main class="desk-main narrow">
<h1>This draft cannot be shown yet</h1>
<p>The blog could not read the draft of ${esc(slug)}: ${esc(problem)}</p>
</main>`, 'desk', '', false); // shown inside the preview's frame and the publish tile: no desk strip there
}

export function messageScreen(title: string, words: string): string {
  return page(`${title} · Blog desk`, `<main class="desk-main narrow">
<h1>${esc(title)}</h1>
<p>${esc(words)}</p>
<p><a href="/">All articles</a></p>
</main>`);
}

/** Something new (spec 4; drops V, 2026-12-15): first, what it is. The picker swaps the form under it: a blog post
 *  takes its address and published date, and the desk makes a draft of empty blocks; a Bodega drop takes its kind
 *  and the day it appears, and the desk makes a drop draft with the next number. The page runs no script: the swap is
 *  CSS (:has), and each form carries its own type, so the picker itself is never sent. */
export function newScreen(token: string, o: { type?: DeskType; slug?: string; date: string; problem?: string; dropDate?: string; kind?: string }): string {
  const type = o.type ?? 'blog';
  const kind = o.kind === 'giveaway' ? 'giveaway' : 'prompt';
  return page('New · Blog desk', `<main class="desk-main narrow desk-new">
<p class="back"><a href="${type === 'drop' ? '/drops' : '/'}">${type === 'drop' ? 'All drops' : 'All articles'}</a></p>
<h1>New</h1>
<form class="desk-form desk-picker" action="/new" method="get"><fieldset class="tiles"><legend>What are you making?</legend>
<label class="tile"><input type="radio" name="type" value="blog" id="type-blog"${type === 'blog' ? ' checked' : ''} /><span class="tile-name">Blog post</span><span class="tile-say">An article for beuk.studio/blog, written in the editor</span></label>
<label class="tile"><input type="radio" name="type" value="drop" id="type-drop"${type === 'drop' ? ' checked' : ''} /><span class="tile-name">Bodega drop</span><span class="tile-say">A prompt or a giveaway for beuk.studio/bodega</span></label>
</fieldset>
<noscript><button class="btn quiet small" type="submit">Show its form</button></noscript></form>
${o.problem ? `<p class="problem" role="alert">${esc(o.problem)}</p>` : ''}
<section class="for-blog">
<p>The desk makes a draft in the blog's shape: an opening paragraph, a pull quote, three sections, a closing section with a list, and the sources. Every block starts empty.</p>
<form class="desk-form" method="post" action="/new">${tokenField(token)}<input type="hidden" name="type" value="blog" />
<label>Address <span class="hint">beuk.studio/blog/…, in lower-case words joined by hyphens</span>
<input name="slug" required pattern="[a-z0-9]+(-[a-z0-9]+)*" value="${esc(o.slug ?? '')}" autocomplete="off" /></label>
<label>Published date <span class="hint">the date the blog shows; it can be changed in the editor</span>
<input name="date" type="date" required value="${esc(o.date)}" /></label>
<div class="desk-actions"><button class="btn" type="submit">Make the draft</button><a class="btn quiet" href="/">Cancel</a></div>
</form>
</section>
<section class="for-drop">
<p>The desk makes a drop draft with the next number, in the Bodega's shape: a short article that says what the drop is, why it works, up to five steps to take part, an example, how to do it in Beuk, and a craft note. The next screen sets everything else.</p>
<form class="desk-form" method="post" action="/new">${tokenField(token)}<input type="hidden" name="type" value="drop" />
<fieldset class="tiles"><legend>Kind</legend>
<label class="tile"><input type="radio" name="kind" value="prompt"${kind === 'prompt' ? ' checked' : ''} /><span class="tile-name">Prompt</span><span class="tile-say">Something to write from; its button opens the studio</span></label>
<label class="tile"><input type="radio" name="kind" value="giveaway"${kind === 'giveaway' ? ' checked' : ''} /><span class="tile-name">Giveaway</span><span class="tile-say">Something to keep; its button downloads a file</span></label>
</fieldset>
<label>Appears on <span class="hint">the day it shows at beuk.studio/bodega (UTC); until then it stays hidden, even once merged and deployed</span>
<input name="date" type="date" required value="${esc(o.dropDate ?? o.date)}" /></label>
<div class="desk-actions"><button class="btn" type="submit">Make the drop draft</button><a class="btn quiet" href="/drops">Cancel</a></div>
</form>
</section>
</main>`);
}

/** The editor's page (slice 2): the sections, the article as the blog sets it, and the inspector. Its one inline
 *  script is the import map, allowed by its hash (desk.ts); everything else is /desk/js/editor/app.js. */
export function editorScreen(o: { slug: string; title: string; token: string; importMap: string; blogCss: string; breakMark: string }): string {
  return page(`${o.title || o.slug} · Editing · Blog desk`, `<header class="desk-bar ed-bar">
${brand(true)}<a class="back" href="/">All articles</a>
<span class="desk-title" id="ed-name">${esc(o.title || o.slug)}</span>
<span class="ed-status" id="ed-status" role="status">Opening the draft…</span>
<span class="ed-tools"><span class="ed-words" id="ed-words"></span><button class="btn small" type="button" id="ed-focus" aria-pressed="false" title="Hide the sections and the side panel">Focus</button><button class="btn small" type="button" id="ed-undo" disabled>Undo</button><button class="btn small" type="button" id="ed-redo" disabled>Redo</button><a class="btn small" href="/preview/draft/${esc(o.slug)}" target="_blank" rel="noopener">Preview</a><a class="btn small go" id="ed-publish" href="/publish/${esc(o.slug)}">Publish…</a></span>
</header>
<div class="ed" id="ed" data-slug="${esc(o.slug)}">
<nav class="ed-sections" id="ed-sections" aria-label="Sections"></nav>
<div class="ed-sheet" id="ed-sheet"></div>
<aside class="ed-inspector" id="ed-inspector" aria-label="Inspector"></aside>
</div>
<template id="ed-break">${o.breakMark}</template>
<noscript><p class="problem">The editor needs JavaScript.</p></noscript>`, 'desk desk-editor', `
<link rel="stylesheet" href="/assets/fonts/fonts.css" />
<link rel="stylesheet" href="/assets/fonts/fonts-display.css" />
<link rel="stylesheet" href="/assets/fonts/fonts-scripts.css" />
<link rel="stylesheet" href="${esc(o.blogCss)}" />
<link rel="stylesheet" href="/desk/pm/prosemirror.css" />
<link rel="stylesheet" href="/desk/editor.css" />
<meta name="desk-token" content="${esc(o.token)}" />
<script type="importmap">${o.importMap}</script>
<script type="module" src="/desk/js/editor/app.js"></script>`);
}

// ---------------------------------------------------------------- slice 3: publishing (spec 5)

export interface PublishView {
  slug: string;
  title: string;
  token: string;
  edit: boolean;
  /** The date and folder publishing will give it, as the desk's checkout sees the blog (the checks use main's). */
  date: string;
  folder: string;
  pub: Publication | null;
  mark: PrMark | null;
  /** The answer to "See whether it is merged", when it was asked. */
  merged: Merged | null;
  /** The desk's today (YYYY-MM-DD): a date after it gets a word on when the article shows. */
  today: string;
}

const CHECKING = new Set(['checking', 'opening']);
const STATE_WORDS: Record<Step['state'], string> = { waiting: 'not run', running: 'running', passed: 'passed', failed: 'failed', skipped: 'skipped' };
/** The words a finding's "Open in editor" looks for: the start of what the editor quoted, cut at a word. */
const findWords = (where: string) => {
  const w = where.replace(/\s+/g, ' ').trim();
  return w.length <= 60 ? w : w.slice(0, 60).replace(/\s+\S*$/, '');
};

/** The publish review screen (brief, slice 3): what goes into the repo, the checks with their results, the Beuk
 *  editor's findings by check, the pull request's branch, title and description, then "Open pull request"; the
 *  article's tile on the blog index beside it. It has no script: while a step runs it refreshes itself. */
export function publishScreen(v: PublishView): string {
  const { pub, mark } = v;
  const running = !!pub && CHECKING.has(pub.state);
  const form = (act: string, words: string, cls = 'btn') =>
    `<form method="post" action="/publish/${esc(v.slug)}/${act}">${tokenField(v.token)}<button class="${cls}" type="submit">${words}</button></form>`;
  const failedStep = pub?.steps.find((s) => s.state === 'failed');
  const prLink = (n: number, url: string) => `<a href="${esc(url)}">#${n}</a>`;
  const prOf = (m: PrMark) => (m.number === null ? `The pull request from <code>${esc(m.branch)}</code>` : `Pull request #${m.number}`);

  // the draft went to GitHub (in this run or an earlier one): what is left is to ask GitHub about it
  const asking = pub?.state === 'opened' || (!!mark && (!pub || pub.state === 'failed'));
  let status: string;
  if (pub?.state !== 'opened' && asking && mark!.number === null) {
    status = `<p class="pub-status">On GitHub as <code>${esc(mark!.branch)}</code> since ${esc(longDate(mark!.at))}, but its pull request was not opened. Open it on GitHub from that branch; the desk then finds it by the branch.</p>`;
  } else if (pub?.state !== 'opened' && asking) status = `<p class="pub-status">In pull request ${prLink(mark!.number!, mark!.url!)}, opened ${esc(longDate(mark!.at))}. Once it is merged, the desk offers to remove the draft.</p>`;
  else if (!pub) status = '<p class="pub-status">The checks run on a fresh copy of main, in a temporary folder: your checkout is not touched. Nothing goes to GitHub until you open the pull request.</p>';
  else if (pub.state === 'checking') status = '<p class="pub-status running">Checking. This page follows along.</p>';
  else if (pub.state === 'opening') status = '<p class="pub-status running">Opening the pull request. This page follows along.</p>';
  else if (pub.state === 'checked') status = '<p class="pub-status ok">The checks passed. Read the Beuk editor’s findings, then open the pull request.</p>';
  else if (pub.state === 'opened') status = `<p class="pub-status ok">Pull request ${prLink(pub.pr!.number, pub.pr!.url)} is open. The draft stays, marked “in pull request #${pub.pr!.number}”. Once it is merged, the desk offers to remove the draft.</p>`;
  else status = `<p class="pub-status bad">${failedStep ? `“${esc(failedStep.name)}” failed. ` : ''}Change what it names in the editor, then run the checks again.</p>`;

  let merged = '';
  if (v.merged && 'said' in v.merged) merged = `<p class="pub-status bad">${esc(v.merged.said)}</p>`;
  else if (v.merged && v.merged.state === 'CLOSED') {
    merged = `<p class="pub-status">${prOf(v.merged.mark)} was closed without being merged. The draft stays. To publish it again, put that pull request aside here; if GitHub still has <code>${esc(v.merged.mark.branch)}</code>, delete the branch there first.</p>${form('forget', 'Publish again')}`;
  } else if (v.merged && v.merged.state !== 'MERGED') merged = `<p class="pub-status">${prOf(v.merged.mark)} is not merged yet (GitHub says ${esc(v.merged.state.toLowerCase())}). The draft stays.</p>`;
  else if (v.merged && !v.merged.onMain) merged = `<p class="pub-status">${prOf(v.merged.mark)} is merged, but main does not have the article as it left it (not yet, or changed since). The draft stays.</p>`;
  else if (v.merged) merged = `<p class="pub-status ok">${prOf(v.merged.mark)} is merged, and the article is on main as it left it. The draft is no longer needed.</p>${form('remove', 'Remove the draft')}`;

  const where = v.edit
    ? `The draft replaces the files of <code>content/blog/en/${esc(v.folder)}/</code>. Its date, ${esc(longDate(v.date))}, and its address stay.`
    : `The draft becomes <code>content/blog/en/${esc(v.folder)}/</code>, dated ${esc(longDate(v.date))}, its published date (set in the editor).${
      v.date > v.today ? ' The blog does not wait for that day: the article shows as soon as its pull request is merged and the site deployed.' : ''}`;
  const changes = pub && pub.files.length
    ? `<ul class="changes">\n${pub.files.map((f) => `<li class="change ${f.change}"><code>${esc(f.path)}</code> ${f.change}</li>`).join('\n')}\n</ul>`
    : `<p class="hint">With it go its entries in <code>tests/blog.test.ts</code>${v.edit ? ' and, as an edit, <code>tools/blog/corrections.json</code>' : ''}. The full list shows once the checks have written them.</p>`;

  const shown = pub ? pub.steps.filter((s, i) => i < 6 || s.state !== 'waiting' || pub.state === 'opening') : [];
  const steps = pub
    ? `<ol class="steps">\n${shown.map((s) => `<li class="step ${s.state}"><span class="name">${esc(s.name)}</span><span class="state">${STATE_WORDS[s.state]}</span>${s.said ? `<span class="said">${esc(s.said)}</span>` : ''}</li>`).join('\n')}\n</ol>`
    : '<p class="hint">In order, stopping at the first that fails: the blog’s content checks, the blog’s tests (<code>tests/blog.test.ts</code>), then the Beuk editor.</p>';

  let findings = '';
  if (pub && (pub.findings.length || pub.editorSkipped.length)) {
    const groups = new Map<string, Publication['findings']>();
    for (const f of pub.findings) groups.set(f.check, [...(groups.get(f.check) ?? []), f]);
    findings = `<section><h2>The Beuk editor’s findings</h2>
<p class="hint">For a person to read. They do not stop the publish.</p>
${[...groups].map(([check, fs]) => `<h3>${esc(check)} <span class="count">${fs.length}</span></h3>
<ul class="findings">
${fs.map((f) => `<li><span class="message">${esc(f.message)}</span>${f.where ? ` <q>${esc(f.where.slice(0, 160))}</q>` : ''} <a href="/edit/${esc(v.slug)}?find=${encodeURIComponent(findWords(f.where))}" target="_blank">Open in editor</a></li>`).join('\n')}
</ul>`).join('\n')}
${pub.editorSkipped.length ? `<ul class="skipped">\n${pub.editorSkipped.map((s) => `<li>Skipped: ${esc(s)}</li>`).join('\n')}\n</ul>` : ''}
</section>`;
  }

  const title = pub?.prTitle || `Blog: ${v.title}`;
  const pr = `<section><h2>The pull request</h2>
<dl class="pr"><dt>Branch</dt><dd><code>blog/${esc(v.slug)}</code>, on GitHub (origin)</dd><dt>Title</dt><dd>${esc(title)}</dd></dl>
${pub?.body ? `<details open><summary>Description</summary><pre class="pr-body">${esc(pub.body)}</pre></details>` : '<p class="hint">Its description lists the files, each check’s result and the Beuk editor’s findings. It is written once the checks have run.</p>'}
</section>`;

  let actions = '';
  if (asking) {
    if (!(v.merged && !('said' in v.merged) && v.merged.onMain)) actions = form('merged', 'See whether it is merged', 'btn quiet');
  } else if (!running) {
    actions = pub?.state === 'checked'
      ? `${form('open', 'Open pull request')}${form('check', 'Run the checks again', 'btn quiet')}`
      : form('check', pub ? 'Run the checks again' : 'Run the checks');
  }

  return page(`Publish ${v.title} · Blog desk`, `<header class="desk-top wide">
<div><p class="back"><a href="/">All articles</a> · <a href="/edit/${esc(v.slug)}">Back to the editor</a></p><h1>Publish “${esc(v.title)}”</h1>
<p class="lead">${v.edit ? `An edit of the published article. Its address stays /blog/${esc(v.slug)}.` : `A new article, at /blog/${esc(v.slug)}.`} Publishing ends at an open pull request: it is merged on GitHub, by a person.</p></div>
</header>
<main class="desk-main pub">
<div class="pub-cols">
<div class="pub-main">
${status}
${merged}
<section><h2>What goes into the repo</h2>
<p>${where}</p>
${changes}
</section>
<section><h2>Checks</h2>
${steps}
</section>
${findings}
${pr}
<div class="pub-actions">${actions}</div>
</div>
<aside class="pub-tile"><h2>On the blog index</h2>
<iframe src="/tile/${esc(v.slug)}" title="The article’s tile on the blog index" width="420" height="600"></iframe>
</aside>
</div>
</main>`, 'desk', running ? '\n<meta http-equiv="refresh" content="2" />' : '');
}
