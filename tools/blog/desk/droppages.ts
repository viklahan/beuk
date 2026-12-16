/* The desk's screens for Bodega drops (V, 2026-12-15): the drops, a drop's form, and its publish screen. Like the
   desk's other screens they run no script: the giveaway-only fields show or hide by CSS (:has) as the kind changes,
   and a running publish refreshes itself. */
import { dayLabel } from '../../../src/drops/render.js';
import type { Drop } from '../../../src/drops/content.js';
import { DOWNLOAD_TYPES, DROP_REWARDS, DROP_TWISTS, MAX_SECTIONS, MAX_STEPS, TURN } from '../../../src/drops/content.js';
import type { DropDraftCard, DropFields, DropPublication } from './drops.js';
import { esc, page, plural, tokenField, typeSwitch } from './pages.js';

const KIND_WORDS = { prompt: 'Prompt', giveaway: 'Giveaway' } as const;
const saved = (ms: number) => new Date(ms).toLocaleString('en-GB', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
const day = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? dayLabel(d) : d || 'no day set');

export function dropsScreen(
  published: Drop[],
  drafts: DropDraftCard[],
  problem: string | null,
  o: { token: string; unpublishing: Map<number, DropDraftCard['pr']>; canUnpublish: (n: number) => boolean } = { token: '', unpublishing: new Map(), canUnpublish: () => false },
): string {
  const editing = new Set(drafts.filter((d) => d.edit).map((d) => d.number));
  const draftCards = drafts.length
    ? `<ul class="cards drops">\n${drafts.map((d) => `<li class="draft" data-number="${d.number}"><a class="card-link" href="/drops/edit/${d.number}">
<span class="title">No. ${d.number} · ${esc(d.fields.title || 'Untitled')}</span>
<span class="meta">${d.edit ? 'Edit of the published drop · ' : ''}${KIND_WORDS[d.fields.kind]} · appears ${esc(day(d.fields.date))}</span>
${d.problems.length ? `<span class="problem">${esc(plural(d.problems.length, 'thing'))} to fix before it can be published</span>` : '<span class="copy">Ready to publish</span>'}
<span class="saved">Saved ${esc(saved(d.saved))}</span>${d.pr ? `\n<span class="copy">${d.pr.number === null ? `On GitHub as ${esc(d.pr.branch)}` : `In pull request #${d.pr.number}`}</span>` : ''}</a>
<span class="card-actions"><a class="btn small" href="/drops/preview/${d.number}">Preview</a><a class="btn small" href="/drops/publish/${d.number}">Publish…</a></span></li>`).join('\n')}\n</ul>`
    : '<p class="empty">No drop drafts yet. Make a new drop.</p>';
  const rows = published.map((d) => {
    const out = o.unpublishing.get(d.number);
    const edit = editing.has(d.number)
      ? `<a class="btn small" href="/drops/edit/${d.number}">Edit draft</a>`
      : `<form method="post" action="/drops/published/${d.number}/edit">${tokenField(o.token)}<button class="btn small" type="submit">Edit</button></form>`;
    const unpublish = out
      ? `<a class="btn small quiet" href="/drops/unpublish/${d.number}">${out.number === null ? 'Unpublish pending' : `Unpublish in #${out.number}`}</a>`
      : o.canUnpublish(d.number) ? `<a class="btn small quiet" href="/drops/unpublish/${d.number}">Unpublish…</a>` : '';
    return `<li class="post" data-number="${d.number}"><a class="title" href="/drops/preview/live/${d.number}">No. ${d.number} · ${esc(d.title)}</a>
<span class="meta">${KIND_WORDS[d.kind]} · ${esc(day(d.date))}${d.closes ? ` · closes ${esc(day(d.closes))}` : ''}</span>
<span class="card-actions">${edit}${unpublish}</span></li>`;
  }).join('\n');
  return page('Bodega drops · Blog desk', `<header class="desk-top">
<div>${typeSwitch('drop')}<h1>Bodega drops</h1><p class="lead">Write, preview and publish the drops of beuk.studio/bodega: prompts and giveaways. It runs on this machine only.</p>
<p class="desk-stats"><span>${plural(drafts.length, 'draft')}</span><span>${plural(published.length, 'published drop')}</span></p></div>
<div class="desk-actions"><a class="btn" href="/new?type=drop">New drop</a></div>
</header>
<main class="desk-main">
${problem ? `<p class="problem" role="alert">The published drops cannot be read: ${esc(problem)}</p>\n` : ''}<section id="drafts"><h2>Drafts <span class="count">${drafts.length}</span></h2>
${draftCards}
</section>
<section id="published"><h2>Published <span class="count">${published.length}</span></h2>
${published.length ? `<ol class="posts">\n${rows}\n</ol>\n<p class="hint">Edit opens a published drop in the form; Publish… then opens a pull request with the change. Only the newest drop can be unpublished, and only while another stays: the Bodega numbers its drops from 1 without gaps.</p>` : '<p class="empty">No drops on main yet.</p>'}
</section>
</main>`);
}

/** The Bodega's checks on a drop, as the form's side shows them: the list of what stops it, or that they pass. The
 *  live preview's script draws the same box from the list it gets back (droplive.ts). */
export function dropChecks(problems: string[]): string {
  return problems.length
    ? `<section class="drop-checks bad"><h2>Before it can be published</h2><ul>\n${problems.map((p) => `<li>${esc(p)}</li>`).join('\n')}\n</ul></section>`
    : '<section class="drop-checks ok"><h2>The Bodega’s checks pass</h2><p>Save it, then preview it and publish it as a pull request.</p></section>';
}

/** A drop's form: every field of drop.md, the giveaway's only when the kind is giveaway. */
export function dropEditScreen(o: { number: number; f: DropFields; problems: string[]; token: string; edit?: boolean; said?: string; refused?: string }): string {
  const { f } = o;
  const input = (name: keyof DropFields, label: string, hint: string, more = '') =>
    `<label>${label} <span class="hint">${hint}</span>\n<input name="${name}" value="${esc(String(f[name]))}" autocomplete="off"${more} /></label>`;
  const area = (name: string, label: string, hint: string, value: string, rows: number) =>
    `<label>${label} <span class="hint">${hint}</span>\n<textarea name="${name}" rows="${rows}">${esc(value)}</textarea></label>`;
  const steps = Array.from({ length: MAX_STEPS }, (_, i) => i).map((i) => `<input name="step" value="${esc(f.steps[i] ?? '')}" aria-label="Step ${i + 1}" placeholder="${i === 0 ? 'Pick one…' : ''}" autocomplete="off" />`).join('\n');
  const choose = (name: 'twist' | 'reward', label: string, hint: string, list: Record<string, string>) =>
    `<label>${label} <span class="hint">${hint}</span>\n<select name="${name}"><option value="">None</option>${Object.entries(list).map(([k, v]) => `<option value="${k}"${f[name] === k ? ' selected' : ''}>${esc(v)}</option>`).join('')}</select></label>`;
  const checks = dropChecks(o.problems);
  // the preview beside the form (V, 2026-12-16: "change on the left and the preview gets updated on the right"): the
  // page as the form holds it, redrawn as it is typed, at the site's desktop width scaled to fit, or at a phone's.
  // Without its script it shows the draft as last saved, at the column's own width
  const side = `<aside class="drop-side" aria-label="Checks and preview" data-live="/drops/live/${o.number}">
<div id="drop-checks">${checks}</div>
<section class="drop-peek"><h2>As it will look <span class="hint" id="drop-peek-state">as last saved</span></h2>
<p class="drop-views desk-views" role="group" aria-label="Width" hidden><button type="button" data-view="desktop" aria-pressed="true">Desktop</button><button type="button" data-view="phone" aria-pressed="false">Phone</button></p>
<div class="drop-frame desktop"><iframe src="/drops/draft/${o.number}" sandbox="allow-same-origin" title="Drop No. ${o.number}, as the Bodega will show it"></iframe></div>
<p class="desk-actions"><a class="btn small" href="/drops/preview/${o.number}">Full preview</a><a class="btn small" href="/drops/publish/${o.number}">Publish…</a><span class="hint">both show the drop as last saved</span></p></section>
</aside>`;
  return page(`Drop No. ${o.number} · Blog desk`, `<main class="desk-main drop-edit">
<p class="back"><a href="/drops">All drops</a></p>
<h1>${o.edit ? 'Editing published drop' : 'Drop'} No. ${o.number}${f.title ? `: ${esc(f.title)}` : ''}</h1>
${o.edit ? `<p class="hint">A copy of the drop on main. Saving changes only this copy; Publish… opens a pull request with the change, and the drop on beuk.studio stays as it is until that is merged and the site deployed.</p>\n` : ''}
${o.refused ? `<p class="problem" role="alert">Nothing was saved: ${esc(o.refused)}</p>\n` : o.said ? `<p class="pub-status ok">${esc(o.said)}</p>\n` : ''}<div class="drop-cols">
<form class="desk-form drop-form" method="post" action="/drops/edit/${o.number}" enctype="multipart/form-data">${tokenField(o.token)}
<fieldset><legend>The drop</legend>
<div class="tiles drop-kind"><span class="field-lab">Kind</span>
<label class="tile"><input type="radio" name="kind" value="prompt" id="kind-prompt"${f.kind === 'prompt' ? ' checked' : ''} /><span class="tile-name">Prompt</span><span class="tile-say">Its button opens the studio</span></label>
<label class="tile"><input type="radio" name="kind" value="giveaway" id="kind-giveaway"${f.kind === 'giveaway' ? ' checked' : ''} /><span class="tile-name">Giveaway</span><span class="tile-say">Its button downloads its file</span></label>
</div>
${input('title', 'Title', 'the drop’s name, as its page and the list show it', ' maxlength="120"')}
${input('what', 'What it is', 'one plain line under the title, so nobody has to guess from the name: “A writing prompt. Pick one of… and write…”', ' maxlength="200"')}
${input('deck', 'Hook', 'one line under the title: what you get', ' maxlength="200"')}
${input('button', 'Button', 'the words on the one main button', ' maxlength="40"')}
</fieldset>
<fieldset><legend>When</legend>
<label>Appears on <span class="hint">the day it shows (UTC). Until then it stays hidden, even once merged and deployed</span>
<input name="date" type="date" value="${esc(f.date)}" /></label>
<label class="for-giveaway">Closes after <span class="hint">optional: the last day the giveaway can be taken; leave empty to keep it open</span>
<input name="closes" type="date" value="${esc(f.closes)}" /></label>
</fieldset>
<fieldset><legend>Files</legend>
${f.picture ? `<figure class="drop-pic"><img src="/drops/draft/${o.number}/files/${encodeURIComponent(f.picture)}" alt="${esc(f.pictureAlt)}" /><figcaption><code>${esc(f.picture)}</code></figcaption></figure>` : '<p class="drop-pic none">No picture yet. Every drop has one, at the top of its page.</p>'}
<label>Picture <span class="hint">every drop has one, at the top of its page: .jpg, .png or .webp, up to 25 MB${f.picture ? `. Now: <code>${esc(f.picture)}</code>` : ''}</span>
<input name="picture" type="file" accept=".jpg,.jpeg,.png,.webp" /></label>
${f.picture ? '<label class="check"><input type="checkbox" name="removePicture" value="yes" /> Remove the picture</label>' : ''}
${input('pictureAlt', 'Picture description', 'what the picture shows, for someone who cannot see it; needed with a picture', ' maxlength="300"')}
<label class="for-giveaway">Download <span class="hint">the giveaway’s file: ${esc(Object.keys(DOWNLOAD_TYPES).join(', '))}, up to 25 MB${f.file ? `. Now: <code>${esc(f.file)}</code>` : ''}</span>
<input name="file" type="file" accept="${esc(Object.keys(DOWNLOAD_TYPES).join(','))}" /></label>
${f.file ? '<label class="check for-giveaway"><input type="checkbox" name="removeFile" value="yes" /> Remove the download</label>' : ''}
<label class="for-giveaway">Small print <span class="hint">optional, one line: what the reader may do with it</span>
<input name="small" value="${esc(f.small)}" autocomplete="off" maxlength="300" /></label>
</fieldset>
<fieldset><legend>Made with AI</legend>
<label>AI tool <span class="hint">leave empty when a person made the picture and download. Filled in, the page says “Made with AI (…)” and the download’s name gets “made-with-ai”</span>
<input name="aiMade" value="${esc(f.aiMade)}" placeholder="Gemini" autocomplete="off" maxlength="30" /></label>
<label class="check"><input type="checkbox" name="marksChecked" value="yes"${f.marksChecked ? ' checked' : ''} /> I opened every picture at full size, and none shows a visible mark</label>
</fieldset>
<fieldset><legend>Keeping it new</legend>
${choose('twist', 'Twist', 'optional, shown on the page; each twist comes once in ten drops', DROP_TWISTS)}
${choose('reward', 'Reward', 'optional: what the writer takes away, shown on the page', DROP_REWARDS)}
</fieldset>
<fieldset><legend>The page</legend>
<p class="hint">A drop is a short article, not a card with a link: it opens on a scene, shows the craft behind the drop, then hands it over in Your turn. In each box: paragraphs with an empty line between; a line that starts “> ” is a quote; lines that start “- ” are a list; one line that starts “>> ” per part is a pull quote, set large; *italic* and **bold**.</p>
${area('lede', 'Opening', 'the scene that pulls a reader in: a person, a place, something about to go wrong. No heading', f.lede, 9)}
${area('sections', 'The article', `one to ${MAX_SECTIONS} sections before Your turn, each starting with a line “## ” and its heading, in your own words: what the drop teaches, an example`, f.sections, 16)}
${area('turn', TURN, 'where the reader is handed the drop: the prompt card, or what the giveaway holds', f.turn, 7)}
<p class="field-lab">Steps <span class="hint">the end of Your turn: one to ${MAX_STEPS} steps, one to a box</span></p>
<div class="drop-steps">
${steps}
</div>
${area('after', 'After Your turn', 'optional: more sections, each starting with a line “## ” and its heading', f.after, 5)}
</fieldset>
<div class="desk-actions drop-save"><button class="btn" type="submit">Save</button><a class="btn quiet" href="/drops">Back to the drops</a><span class="drop-dirty" hidden>Changes not saved yet</span></div>
</form>
${side}
</div>
</main>
<script type="module" src="/desk/js/droplive.js"></script>`, 'desk drop-desk', '', true);
}

const STATE_WORDS: Record<string, string> = { waiting: 'not run', running: 'running', passed: 'passed', failed: 'failed', skipped: 'skipped' };

export function dropPublishScreen(o: { number: number; f: DropFields; problems: string[]; pub: DropPublication | null; mark: DropDraftCard['pr']; onMain: boolean | null; token: string; edit?: boolean }): string {
  const { pub } = o;
  const running = !!pub && (pub.state === 'checking' || pub.state === 'opening');
  const form = (act: string, words: string, cls = 'btn') =>
    `<form method="post" action="/drops/publish/${o.number}/${act}">${tokenField(o.token)}<button class="${cls}" type="submit">${words}</button></form>`;
  const failed = pub?.steps.find((s) => s.state === 'failed');
  let status: string;
  if (pub?.state === 'opened') status = `<p class="pub-status ok">Pull request <a href="${esc(pub.pr!.url)}">#${pub.pr!.number}</a> is open. The drop goes live once it is merged and the site deployed, on its day.</p>`;
  else if (o.mark && !pub) status = `<p class="pub-status">${o.mark.number === null ? `On GitHub as <code>${esc(o.mark.branch)}</code>, but its pull request was not opened. Open it on GitHub from that branch.` : `In pull request <a href="${esc(o.mark.url ?? '')}">#${o.mark.number}</a>.`}</p>`;
  else if (!pub) status = '<p class="pub-status">The checks run on a fresh copy of main, in a temporary folder: your checkout is not touched. Nothing goes to GitHub until you open the pull request.</p>';
  else if (pub.state === 'checking') status = '<p class="pub-status running">Checking. This page follows along.</p>';
  else if (pub.state === 'opening') status = '<p class="pub-status running">Opening the pull request. This page follows along.</p>';
  else if (pub.state === 'checked') status = '<p class="pub-status ok">The checks passed. Open the pull request when you are ready.</p>';
  else status = `<p class="pub-status bad">${failed ? `“${esc(failed.name)}” failed. ` : ''}Change what it names in the drop’s form, then run the checks again.</p>`;
  const steps = pub
    ? `<ol class="steps">\n${pub.steps.filter((s, i) => i < 5 || s.state !== 'waiting' || pub.state === 'opening').map((s) => `<li class="step ${s.state}"><span class="name">${esc(s.name)}</span><span class="state">${STATE_WORDS[s.state]}</span>${s.said ? `<span class="said">${esc(s.said)}</span>` : ''}</li>`).join('\n')}\n</ol>`
    : '<p class="hint">In order, stopping at the first that fails: the Bodega’s content checks, then its tests (<code>tests/drops.test.ts</code>).</p>';
  let actions = '';
  if (o.onMain) actions = `<p class="pub-status ok">Main has ${o.edit ? `this edit of drop ${o.number}` : `drop ${o.number}`}: this draft is no longer needed.</p>${form('remove', 'Remove the draft')}`;
  else if (o.mark || pub?.state === 'opened') actions = form('merged', 'See whether it is on main', 'btn quiet');
  else if (o.problems.length) actions = `<p class="hint">Fix these in the drop’s form first: ${esc(o.problems.join('; '))}</p>`;
  else if (!running) actions = pub?.state === 'checked' ? `${form('open', 'Open pull request')}${form('check', 'Run the checks again', 'btn quiet')}` : form('check', pub ? 'Run the checks again' : 'Run the checks');
  const pad = String(o.number).padStart(3, '0');
  const fileList = pub?.files.length
    ? `<ul>${pub.files.map((x) => `<li><code>${esc(x.path)}</code> (${x.change})</li>`).join('')}</ul>`
    : o.edit
      ? `<p>The draft replaces <code>content/drops/en/${pad}/</code>: its <code>drop.md</code>${o.f.picture ? `, <code>${esc(o.f.picture)}</code>` : ''}${o.f.file ? `, <code>${esc(o.f.file)}</code>` : ''}. A file the drop no longer names leaves the repo. The checks list each change.</p>`
      : `<p>The draft becomes <code>content/drops/en/${pad}/</code>: its <code>drop.md</code>${o.f.picture ? `, <code>${esc(o.f.picture)}</code>` : ''}${o.f.file ? `, <code>${esc(o.f.file)}</code>` : ''}, and nothing else.</p>`;
  return page(`Publish drop No. ${o.number} · Blog desk`, `<header class="desk-top wide">
<div><p class="back"><a href="/drops">All drops</a> · <a href="/drops/edit/${o.number}">Back to the drop</a></p><h1>Publish drop No. ${o.number}${o.f.title ? `: “${esc(o.f.title)}”` : ''}</h1>
<p class="lead">${o.edit ? `An edit to the published drop at /bodega/${o.number}` : `A new drop, at /bodega/${o.number}, appearing ${esc(day(o.f.date))}`}. Publishing ends at an open pull request: it is merged on GitHub, by a person.</p></div>
</header>
<main class="desk-main pub">
<div class="pub-main">
${status}
<section><h2>What changes in the repo</h2>
${fileList}
</section>
<section><h2>Checks</h2>
${steps}
</section>
<section><h2>The pull request</h2>
<dl class="pr"><dt>Branch</dt><dd><code>bodega/${pad}${o.edit ? '-edit' : ''}</code>, on GitHub (origin)</dd><dt>Title</dt><dd>${esc(pub?.prTitle || `Bodega: ${o.edit ? 'edit ' : ''}Drop No. ${o.number}, ${o.f.title}`)}</dd></dl>
${pub?.body ? `<details open><summary>Description</summary><pre class="pr-body">${esc(pub.body)}</pre></details>` : ''}
</section>
<div class="pub-actions">${actions}</div>
</div>
</main>`, 'desk', running ? '\n<meta http-equiv="refresh" content="2" />' : '');
}

/** Unpublishing a published drop: what goes, the checks, and the pull request that takes it out. */
export function dropUnpublishScreen(o: { number: number; drop: Drop | null; problem: string | null; pub: DropPublication | null; mark: DropDraftCard['pr']; gone: boolean | null; token: string }): string {
  const { pub } = o;
  const running = !!pub && (pub.state === 'checking' || pub.state === 'opening');
  const form = (act: string, words: string, cls = 'btn') =>
    `<form method="post" action="/drops/unpublish/${o.number}/${act}">${tokenField(o.token)}<button class="${cls}" type="submit">${words}</button></form>`;
  const failed = pub?.steps.find((s) => s.state === 'failed');
  const title = o.drop?.title ?? pub?.title ?? '';
  let status: string;
  if (pub?.state === 'opened') status = `<p class="pub-status ok">Pull request <a href="${esc(pub.pr!.url)}">#${pub.pr!.number}</a> is open. The drop stays on beuk.studio until it is merged and the site deployed.</p>`;
  else if (o.mark && !pub) status = `<p class="pub-status">${o.mark.number === null ? `On GitHub as <code>${esc(o.mark.branch)}</code>, but its pull request was not opened. Open it on GitHub from that branch.` : `In pull request <a href="${esc(o.mark.url ?? '')}">#${o.mark.number}</a>.`}</p>`;
  else if (o.problem) status = `<p class="pub-status bad">This drop cannot be unpublished: ${esc(o.problem)}.</p>`;
  else if (!pub) status = '<p class="pub-status">The checks run on a fresh copy of main, in a temporary folder: your checkout is not touched. Nothing goes to GitHub until you open the pull request.</p>';
  else if (pub.state === 'checking') status = '<p class="pub-status running">Checking. This page follows along.</p>';
  else if (pub.state === 'opening') status = '<p class="pub-status running">Opening the pull request. This page follows along.</p>';
  else if (pub.state === 'checked') status = '<p class="pub-status ok">The checks passed. Open the pull request when you are ready.</p>';
  else status = `<p class="pub-status bad">${failed ? `“${esc(failed.name)}” failed. ` : ''}${failed ? esc(failed.said) : ''}</p>`;
  const steps = pub
    ? `<ol class="steps">\n${pub.steps.filter((s, i) => i < 5 || s.state !== 'waiting' || pub.state === 'opening').map((s) => `<li class="step ${s.state}"><span class="name">${esc(s.name)}</span><span class="state">${STATE_WORDS[s.state]}</span>${s.said ? `<span class="said">${esc(s.said)}</span>` : ''}</li>`).join('\n')}\n</ol>`
    : '<p class="hint">In order, stopping at the first that fails: the Bodega’s content checks, then its tests (<code>tests/drops.test.ts</code>), on main without the drop.</p>';
  let actions = '';
  if (o.gone) actions = `<p class="pub-status ok">Main no longer has drop ${o.number}.</p>${form('clear', 'Done, clear this')}`;
  else if (o.gone === false) actions = `<p class="pub-status">Main still has drop ${o.number}: the pull request is not merged yet.</p>${form('merged', 'Ask again', 'btn quiet')}`;
  else if (o.mark || pub?.state === 'opened') actions = form('merged', 'See whether it is off main', 'btn quiet');
  else if (o.problem) actions = '';
  else if (!running) actions = pub?.state === 'checked' ? `${form('open', 'Open pull request')}${form('check', 'Run the checks again', 'btn quiet')}` : form('check', pub ? 'Run the checks again' : 'Run the checks');
  const pad = String(o.number).padStart(3, '0');
  return page(`Unpublish drop No. ${o.number} · Blog desk`, `<header class="desk-top wide">
<div><p class="back"><a href="/drops">All drops</a></p><h1>Unpublish drop No. ${o.number}${title ? `: “${esc(title)}”` : ''}</h1>
<p class="lead">Takes the drop out of the Bodega with a pull request. Once it is merged and the site deployed, /bodega/${o.number} answers “not found”, and the drop leaves the list. Nothing changes until a person merges it on GitHub.</p></div>
</header>
<main class="desk-main pub">
<div class="pub-main">
${status}
<section><h2>What changes in the repo</h2>
${pub?.files.length ? `<ul>${pub.files.map((x) => `<li><code>${esc(x.path)}</code> (${x.change})</li>`).join('')}</ul>` : `<p>The folder <code>content/drops/en/${pad}/</code> and everything in it is removed.</p>`}
</section>
<section><h2>Checks</h2>
${steps}
</section>
<section><h2>The pull request</h2>
<dl class="pr"><dt>Branch</dt><dd><code>bodega/${pad}-unpublish</code>, on GitHub (origin)</dd><dt>Title</dt><dd>${esc(pub?.prTitle || `Bodega: unpublish Drop No. ${o.number}, ${title}`)}</dd></dl>
${pub?.body ? `<details open><summary>Description</summary><pre class="pr-body">${esc(pub.body)}</pre></details>` : ''}
</section>
<div class="pub-actions">${actions}</div>
</div>
</main>`, 'desk', running ? '\n<meta http-equiv="refresh" content="2" />' : '');
}
