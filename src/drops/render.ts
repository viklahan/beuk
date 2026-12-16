import type { Config } from '../config.js';
import { schoolPage } from '../school/render.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { DROP_REWARDS, DROP_TWISTS, isOpen, released, type Drop, type DropBlock, type DropsContent } from './content.js';

/**
 * The Bodega pages (/bodega), in the School's shell
 * with The Bodega tab current, on the site's own paper and ink
 * (client/site/drops.css). Every drop page has the same eight parts in the
 * same order: the stamp line, the title and hook, the thing itself, Take
 * part, the one Beuk button, the craft note, a giveaway's small print, and
 * the way around. The list page shows every drop that has appeared, newest
 * first, with any giveaway still open pinned on top.
 */

const CSS = ['/site/drops.css'];
const NAME = 'The Bodega';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 2026-12-31 → "31 Dec 2026" (or "31 Dec" without the year). */
export function dayLabel(d: string, withYear = true): string {
  const [y, m, day] = d.split('-').map(Number);
  return `${day} ${MONTHS[m - 1]}${withYear ? ` ${y}` : ''}`;
}
export const fileUrl = (d: Drop, f: string) => `/bodega/${d.number}/files/${encodeURIComponent(f)}`;
const KIND_LABEL: Record<Drop['kind'], string> = { prompt: 'Prompt', giveaway: 'Giveaway' };

function blocks(list: DropBlock[]): string {
  return list
    .map((b) =>
      b.kind === 'list'
        ? `<ul>${b.items.map((i) => `<li>${i.html}</li>`).join('')}</ul>`
        : b.kind === 'quote'
          ? `<blockquote>${b.html}</blockquote>`
          : `<p>${b.html}</p>`,
    )
    .join('');
}

/** Part 1: Drop No. 7 · 18 Dec 2026 · Giveaway · Open until 31 Dec. */
function stamp(d: Drop, now: Date): string {
  const state = d.closes ? (isOpen(d, now) ? `Open until ${dayLabel(d.closes, false)}` : `Closed on ${dayLabel(d.closes)}`) : '';
  return [`Drop No. ${d.number}`, dayLabel(d.date), KIND_LABEL[d.kind], state].filter(Boolean).map(esc).join(' · ');
}

/** Part 5: the one main button that carries the drop into Beuk, or down to the writer's computer. */
function button(d: Drop, now: Date): string {
  if (!isOpen(d, now)) return `<p class="dr-closed">This ${d.kind === 'giveaway' ? 'giveaway' : 'drop'} closed on ${esc(dayLabel(d.closes!))}.</p>`;
  if (d.kind === 'giveaway') return `<p class="dr-go"><a class="dr-btn" href="${esc(fileUrl(d, d.file!))}" download>${esc(d.button)}</a></p>`;
  return `<p class="dr-go"><a class="dr-btn" href="/studio">${esc(d.button)}</a><span class="dr-hint">Opens the studio. Copy the prompt into a new chapter.</span></p>`;
}

function card(d: Drop, now: Date, pinned = false): string {
  return `<article class="dr-card${pinned ? ' is-pinned' : ''}">
          <p class="dr-stamp">${stamp(d, now)}</p>
          <h3><a href="/bodega/${d.number}">${esc(d.title)}</a></h3>
          <p class="dr-deck">${esc(d.deck)}</p>
        </article>`;
}

export function renderDrops(config: Config, c: DropsContent, now: Date = new Date()): string {
  const shown = released(c, now);
  const pinned = shown.filter((d) => d.kind === 'giveaway' && d.closes && isOpen(d, now));
  const rest = shown.filter((d) => !pinned.includes(d));
  const pin = pinned.length
    ? `<section class="dr-pin" aria-labelledby="dr-open"><h2 id="dr-open">Open now</h2><div class="dr-grid">${pinned.map((d) => card(d, now, true)).join('')}</div></section>`
    : '';
  const list = rest.length
    ? `<section class="dr-list" aria-labelledby="dr-all"><h2 id="dr-all">${pinned.length ? 'Every other drop' : 'Every drop'}</h2><div class="dr-grid">${rest.map((d) => card(d, now)).join('')}</div></section>`
    : '';
  const body = `        <section class="s-hero">
          <p class="kicker">${NAME}</p>
          <h1>Small surprises for writers</h1>
          <p class="lede">A prompt to start something, or a free download to keep. Drops come at no set time, so look in now and then.</p>
        </section>
        ${shown.length ? `${pin}
        ${list}` : '<p class="dr-none">No drops yet. The first one is on its way.</p>'}`;
  return schoolPage(config, {
    title: `${NAME}: prompts and giveaways for writers`,
    description: shown.length ? `${NAME}: ${shown.map((d) => d.title).join(', ')}.` : `${NAME}: prompts and free downloads for writers, at no set time.`,
    path: '/bodega',
    tab: 'drops',
    css: CSS,
    body,
  });
}

export function renderDrop(config: Config, c: DropsContent, d: Drop, now: Date = new Date()): string {
  const shown = released(c, now);
  const older = shown.find((x) => x.number === d.number - 1);
  const newer = shown.find((x) => x.number === d.number + 1);
  const picture = d.picture
    ? `<figure class="dr-pic"><img src="${esc(fileUrl(d, d.picture))}" alt="${esc(d.pictureAlt!)}" /></figure>`
    : '';
  const craft = d.craft.length ? `<section class="dr-craft" aria-labelledby="dr-c"><h2 id="dr-c">Craft note</h2>${blocks(d.craft)}</section>` : '';
  const small = d.small ? `<p class="dr-small">${esc(d.small)}</p>` : '';
  // the drop's recipe, as the writer reads it: its twist and what they take away
  const recipe = [d.twist ? `<span>Twist: ${esc(DROP_TWISTS[d.twist])}</span>` : '', d.reward ? `<span>You get: ${esc(DROP_REWARDS[d.reward])}</span>` : '']
    .filter(Boolean)
    .join('');
  const recipeLine = recipe ? `<p class="dr-recipe">${recipe}</p>` : '';
  // the label every AI-made drop wears, by its picture or its download (the drops plan, AI-made picture packs)
  const ai = d.aiMade ? `<p class="dr-ai">Made with AI (${esc(d.aiMade)}). Free to use on your cover drafts and promo posts.</p>` : '';
  const around = `<nav class="dr-around" aria-label="More drops">
          ${older ? `<a rel="prev" href="/bodega/${older.number}">← Drop No. ${older.number}</a>` : '<span></span>'}
          <a href="/bodega">All drops</a>
          ${newer ? `<a rel="next" href="/bodega/${newer.number}">Drop No. ${newer.number} →</a>` : '<span></span>'}
        </nav>`;
  const body = `        <p class="crumbs"><a href="/bodega">${NAME}</a> › ${esc(d.title)}</p>
        <article class="dr-drop">
          <p class="dr-stamp">${stamp(d, now)}</p>
          <h1>${esc(d.title)}</h1>
          <p class="dr-hook">${esc(d.deck)}</p>
          ${recipeLine}
          ${picture}
          <section class="dr-thing" aria-label="The drop">${blocks(d.thing)}</section>
          <section class="dr-steps" aria-labelledby="dr-t"><h2 id="dr-t">Take part</h2><ol>${d.steps.map((s) => `<li>${s.html}</li>`).join('')}</ol></section>
          ${button(d, now)}
          ${ai}
          ${craft}
          ${small}
        </article>
        ${around}`;
  return schoolPage(config, {
    title: `${d.title}: ${NAME} No. ${d.number}`,
    description: d.deck,
    path: `/bodega/${d.number}`,
    tab: 'drops',
    css: CSS,
    body,
  });
}
