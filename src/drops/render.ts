import type { Config } from '../config.js';
import { schoolPage } from '../school/render.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { DROP_REWARDS, DROP_TWISTS, isOpen, released, TURN, type Drop, type DropBlock, type DropsContent, type DropSection } from './content.js';

/**
 * The Bodega pages (/bodega), in the School's shell
 * with The Bodega tab current, on the site's own paper and ink
 * (client/site/drops.css). A drop's page reads as an article (V,
 * 2026-12-16): the stamp line, the title, the plain line on what the drop
 * is, the hook and its picture, then the article itself: the opening scene,
 * its sections, and Your turn, boxed, with the steps and the one Beuk
 * button; then a giveaway's small print, a closing line on what the Bodega
 * is (for a reader who landed on the drop first), and the way around. The
 * list page opens with what the Bodega and a drop are, written as the start
 * of an article (V, 2026-12-16: "the user needs to know that before they can
 * use it"), then shows every drop that has appeared, newest first, with any
 * giveaway still open pinned on top.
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
          : b.kind === 'pull'
            ? `<aside class="dr-pull"><p>${b.html}</p></aside>`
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
          ${d.what ? `<p class="dr-what">${esc(d.what)}</p>` : ''}
          <p class="dr-deck">${esc(d.deck)}</p>
        </article>`;
}

/** The Bodega's own picture (V's, 2026-12-16), at the top of the article on /bodega: a watercolour of the shop on the corner.
 *  client/site/bodega-1440.webp and bodega-800.webp, made from V's 2496×1664 JPEG (WebP, quality 75). */
const PICTURE = `<figure class="dr-shop"><img src="/site/bodega-1440.webp" srcset="/site/bodega-800.webp 800w, /site/bodega-1440.webp 1440w" sizes="(max-width: 764px) calc(100vw - 32px), 720px" width="1440" height="960" fetchpriority="high" decoding="async" alt="A watercolour of a corner shop under a green awning that reads Bodega, Deli, Grocery, with crates of fruit and buckets of flowers out front, a cat on the step, people passing and yellow cabs in the street." /></figure>`;

/** What the Bodega is and what a drop is, as the opening of an article: the first thing on /bodega, before any drop. */
const ABOUT = `<section class="dr-about" id="what" aria-label="What the Bodega is">
          <p>A bodega is the shop on the corner: small, close by, and open when everything else has shut. Nobody goes in with a plan. You go out for milk and come back with the milk, a peach and a paper, because something new was sitting by the till.</p>
          <p>Beuk’s Bodega works the same way, for writers. Every so often, with no schedule and no countdown, something new turns up on its shelf, and each new thing is called a <strong>drop</strong>. Some drops are <strong>prompts</strong>: a short piece with a story at its heart, which ends by handing you a scene to write in Beuk’s studio. Others are <strong>giveaways</strong>: a free download for the book you are making, such as a template or a pack of pictures, yours to keep.</p>
          <p>Drops are free. Nobody judges what you write, and there is nothing to win. A few giveaways close after a set day, and their page says when. The only way to catch one is to look in now and then.</p>
        </section>`;

/** The line under a drop's article, for a reader who landed on the drop first. */
const FROM = `<aside class="dr-from"><p>This drop is from ${NAME}, Beuk’s corner shop for writers, where a prompt or a free download turns up at no set time. <a href="/bodega">See every drop</a></p></aside>`;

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
        </section>
        ${PICTURE}
        ${ABOUT}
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
  const section = (x: DropSection, i: number, where: string) =>
    `<section class="dr-part" aria-labelledby="dr-${where}${i}"><h2 id="dr-${where}${i}">${esc(x.heading)}</h2>${blocks(x.blocks)}</section>`;
  const what = d.what ? `<p class="dr-what">${esc(d.what)}</p>` : '';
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
          <header class="dr-head">
            <p class="dr-stamp">${stamp(d, now)}</p>
            <h1>${esc(d.title)}</h1>
            ${what}
            <p class="dr-hook">${esc(d.deck)}</p>
            ${recipeLine}
          </header>
          ${picture}
          <div class="dr-lede">${blocks(d.lede)}</div>
          ${d.before.map((x, i) => section(x, i, 'b')).join('\n          ')}
          <section class="dr-turn" aria-labelledby="dr-t"><h2 id="dr-t">${TURN}</h2>${blocks(d.turn)}<ol class="dr-steps">${d.steps.map((x) => `<li>${x.html}</li>`).join('')}</ol>${button(d, now)}${ai}</section>
          ${d.after.map((x, i) => section(x, i, 'a')).join('\n          ')}
          ${small}
        </article>
        ${FROM}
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
