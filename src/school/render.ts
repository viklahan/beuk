import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';
import { getHelpContent } from '../help/content.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { LEVELS, STAGE_NAMES, type Course, type Lesson, type Level, type SchoolContent, type SchoolSection, type Stage } from './content.js';
import { mediaUrl, readLessonMedia, type LessonMedia } from './media.js';

/**
 * Beuk School pages (/school, /school/<course>, /school/<course>/<lesson>),
 * server-rendered in the public site's own shell: the same top bar, footer,
 * site.css and self-hosted fonts as /ramp and /features, with School as the
 * current tab. Page styles and the small page script are
 * client/site/school.css and client/site/school.js.
 *
 * Every page works without JavaScript: the Watch / Listen / Read views are
 * stacked, and progress (signed-in only) is simply not shown.
 */

export interface SchoolCtx {
  config: Config;
  content: SchoolContent;
}

const LANG = 'en';

/** The Beuk mark as the site's top bar draws it (the Weekly's logo ear wears it too): client/assets/brand/beuk-mark-small.svg,
 *  the body in currentColor, the gold in the brand gold. */
export const MARK = `<svg class="mark" width="24" height="31" viewBox="0 0 703 916" aria-hidden="true"><path fill="currentColor" d="M4.9.7l-3.6.4-.6 23.2c-.4 17.2-.2 886.8.2 891 .1.4 38.3.7 85 .7 82.4 0 85.3-.1 95.8-2.1 20.9-4.1 41.7-6.7 54.8-6.8 18.2-.2 71.9 2.6 85.1 4.4 22.5 3 83.8 5.1 103.9 3.4 38.6-3.1 73.4-12.8 107.6-30 16.6-8.2 23.9-12.7 38.9-23.4 27.7-19.9 52.7-45.7 73.2-75.5 29.7-43.1 48.3-95 55.4-154 2.2-18.2 2.5-67.9.6-84.5-6.8-57.4-23.9-105.2-53.5-149.5-11.6-17.3-21.1-28.6-38.6-46-44-43.8-98-72.5-157.1-83.4-25.3-4.6-30.5-5.1-58.5-5.1-30.2 0-42.9 1.5-70 8-26.5 6.4-50.2 16.8-74.5 32.9-20.6 13.6-41.7 35-56.1 56.8-5.7 8.8-18.4 32.6-17.7 33.4.2.2 3.8-2 8-4.9 23.4-16.3 57.4-29.3 89.8-34.4 15.9-2.4 49.2-2.4 64.5 0 49.4 7.9 92.9 30 129.3 66 42.5 41.9 65.6 92.3 70.3 153.6 1.8 23.5-1 51.1-7.7 75.8-11.2 41.4-34.2 79.8-65.6 109.8-16.5 15.8-38.8 29.3-70.3 42.5-8.7 3.6-27.9 10.4-34 12-32.9 8.7-45.9 11.9-50 12.4-9.7 1.4-32.1 6.9-41.2 10.1-14.4 5.3-32.7 14.5-46.3 23.6-9.8 6.5-15.6 11.4-27.1 22.8-8.4 8.4-17.1 18.2-20.5 23.1l-5.9 8.5-.3-457.3-.2-457.2-76.9 0c-42.3 0-78.1-.2-79.7-.4-1.6-.2-4.5-.1-6.5.1"/><path fill="#c99b3f" d="M27.3 20.1c-6.1 1.8-9.4 9.7-5.9 14.4 1.2 1.7 1.2 2.2-.5 4.4-4.3 5.4-1.1 13 6.4 15.3 5.8 1.8 117.2 1.7 123.4-.1 5-1.4 8.3-5.2 8.3-9.6 0-3.5-3-8-5.8-8.9-1.4-.5-1.7-1.4-1.4-4.4.5-4.9-3.3-9.7-8.6-11.2-4.7-1.3-111.4-1.2-115.9.1M32 224.9c-5.2.4-10.5 1.3-11.7 1.9-5.9 3.2-7.1 10.6-2.4 15.3 1.6 1.6 3.9 2.9 5 2.9 1.8 0 2.1.6 2.1 3.9 0 4.8 2.9 8.6 7.8 10.3 5.5 1.8 104.5 2.4 112.7.7 10.6-2.2 14.8-9.8 9.2-16.6-1.8-2.2-2.3-3.7-1.9-6.8.5-5-2.3-8.9-7.6-10.6-4.3-1.3-97.7-2.2-113.2-1M543.1 310.6c-1.3 1.7-2.1 4.1-2.1 6.5 0 3.3.8 4.8 5.3 9.7 24.9 27.2 41.2 64.5 47.3 108.8 2.4 17.4 2.4 53.2 0 73.4-3.6 29.5-7.9 49.6-16.3 75.5-13.3 41-33.7 79.9-57.9 110.5-3.3 4.1-7.6 10.4-9.6 14-13.8 24.7-41 55.8-60.1 68.8-8.8 6-29.8 17.9-38.4 21.8-15.9 7.2-41.8 17-51.3 19.3-1.9.5-13 3.4-24.5 6.4-11.5 3-23.2 5.8-26 6.1-9.3 1.3-32 6.8-39.8 9.7-13.3 4.9-31.6 14.3-44.2 22.7-12.9 8.5-32 25.9-41.7 37.9-7 8.7-7.6 9.7-5.2 9 1.1-.3 4.4-1.1 7.5-1.7 4.7-.9 7.3-2.4 15.9-9.1 19.1-14.9 40.1-27.6 60-36.5 15.6-6.9 49.3-17.7 68-21.9 43.6-9.6 67.8-18.2 97.5-34.3 34.5-18.7 57.8-36.4 85.5-64.8 26.7-27.3 46.3-55 64-90.4 22.4-44.7 34.5-86.8 39.5-137.9 1.9-19.6 1.9-57.3 0-75.1-4-37.6-16.4-73.6-35.1-101.7-5.6-8.5-7.9-11-14.3-15.6-7.2-5.1-20.7-13.7-21.5-13.7-.3 0-1.4 1.2-2.5 2.6M29 449.5c-7.5 1.8-10.4 5.2-9.7 11.4.4 3.6.1 5.1-1.4 7-4.3 5.3-1.1 13 6.4 15.3 6 1.8 117.3 1.8 123.4 0 7.3-2.2 10.6-9.5 6.8-15-1.2-1.6-1.3-2.7-.5-4.1 3-5.8-.3-13.3-6.8-15.1-5.9-1.6-111.2-1.2-118.2.5M20.3 660.1c-7.3 2.1-9.7 10.7-4.4 15.9 2.5 2.5 2.8 3.5 2.4 7.2-.6 5.4 2.1 9.3 7.5 10.8 2.3.6 25.2 1 62.2 1 37 0 59.9-.4 62.2-1 6.8-1.9 10-9.5 6.2-14.8-1.4-2-1.4-2.4 0-4.4 3.8-5.3.6-12.9-6.2-14.8-4.7-1.3-125.4-1.2-129.9.1M24.3 864.1c-6.1 1.8-9.4 9.7-5.9 14.4 1.2 1.7 1.2 2.2-.5 4.4-4.3 5.4-1.1 13 6.4 15.3 5.8 1.8 120.2 1.7 126.4 0 7.3-2.1 10.6-9.5 6.7-15-1.4-2-1.4-2.4 0-4.4 3.8-5.3.6-12.9-6.2-14.8-4.7-1.3-122.4-1.2-126.9.1"/></svg>`;

/** "4:05" from seconds. */
export function clock(seconds: number): string {
  const s = Math.round(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
/** "about 4 min" from seconds (never less than 1). */
const minutes = (seconds: number) => Math.max(1, Math.round(seconds / 60));

export function lessonMedia(ctx: SchoolCtx, l: Lesson): LessonMedia | null {
  return readLessonMedia(ctx.config.schoolMediaDir, LANG, l.course, l.slug);
}

/** A lesson's length: its video's measured length when there is one, else its reading time. */
function lessonLength(ctx: SchoolCtx, l: Lesson): { label: string; minutes: number } {
  const m = lessonMedia(ctx, l);
  if (m?.video) return { label: clock(m.video.seconds), minutes: minutes(m.video.seconds) };
  return { label: `${l.readMinutes} min read`, minutes: l.readMinutes };
}

function formatChips(m: LessonMedia | null): string {
  return [
    m?.video ? '<span class="fmt v">Watch</span>' : '',
    m?.audio ? '<span class="fmt a">Listen</span>' : '',
    '<span class="fmt r">Read</span>',
  ].join('');
}

/* A lesson row's thumbnail while the lesson has no recorded screenshot (V, 2026-12-02: "make sure the chapters
   are not empty boxes"): V's numbered stone tablet for its number, made 16:10 by
   tools/school-media/lesson-numerals.mjs into client/site/school/lessons/<numeral>.webp. Only a tablet that is
   there is used — read from the folder once, so adding I later needs no code — and a lesson past XII, or whose
   tablet isn't made yet, keeps the empty box it has today rather than a broken image. */
const ROMAN = ['i', 'ii', 'iii', 'iv', 'v', 'vi', 'vii', 'viii', 'ix', 'x', 'xi', 'xii'];
const NUMERAL_FILES: ReadonlySet<string> = (() => {
  try {
    return new Set(readdirSync(path.resolve(import.meta.dirname, '..', '..', 'client', 'site', 'school', 'lessons')));
  } catch {
    return new Set();
  }
})();
export function lessonNumeral(n: number): string | null {
  const r = ROMAN[n - 1];
  return r && NUMERAL_FILES.has(r + '.webp') ? `/site/school/lessons/${r}.webp` : null;
}

function firstShot(ctx: SchoolCtx, l: Lesson): string | null {
  const m = lessonMedia(ctx, l);
  const shot = m?.shots.find((s): s is string => !!s);
  return shot ? mediaUrl(LANG, l.course, l.slug, shot) : null;
}

export interface SchoolPageOpts {
  title: string;
  description: string;
  path: string;
  body: string;
  data?: string;
  /** Which School tab is current: the courses, Beuk Weekly or Bowmarket. */
  tab?: 'courses' | 'weekly' | 'bowmarket';
  /** Extra stylesheets after school.css (the Weekly's fonts and paper). */
  css?: string[];
  /** Extra scripts after school.js (deferred, same origin). */
  scripts?: string[];
  bodyClass?: string;
}

/** The School's page shell: the public site's top bar and footer, School
 *  current, and the School's own Courses · Beuk Weekly · Bowmarket tabs. */
export function schoolPage(config: Config, opts: SchoolPageOpts): string {
  const tab = opts.tab ?? 'courses';
  const canonical = `${config.appBaseUrl}${opts.path}`;
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
    <meta name="color-scheme" content="light" />
    <title>${esc(opts.title)}</title>
    <meta name="description" content="${esc(opts.description)}" />
    <link rel="canonical" href="${esc(canonical)}" />
    <link rel="icon" type="image/png" sizes="192x192" href="/assets/icon-192.png" />
    <link rel="apple-touch-icon" href="/assets/apple-touch-icon.png" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="Beuk" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:title" content="${esc(opts.title)}" />
    <meta property="og:description" content="${esc(opts.description)}" />
    <meta property="og:image" content="${esc(config.appBaseUrl)}/site/og.png" />
    <meta property="og:image:width" content="1200" />
    <meta property="og:image:height" content="630" />
    <meta name="twitter:card" content="summary_large_image" />
    <link rel="stylesheet" href="/assets/fonts/fonts-site.css" />
    <link rel="stylesheet" href="/site/site.css" />
    <link rel="stylesheet" href="/site/school.css" />
    ${(opts.css ?? []).map((h) => `<link rel="stylesheet" href="${esc(h)}" />`).join('')}
  </head>
  <body class="school${opts.bodyClass ? ' ' + esc(opts.bodyClass) : ''}"${opts.data ?? ''}>
    <a class="skip" href="#top">Skip to the lessons</a>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="/?home" aria-label="Beuk — home">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">your EPUB &amp; print studio</span>
        </a>
        <nav aria-label="Site">
          <a class="nl" href="/features">Features</a>
          <a class="nl" href="/ramp">Ramp</a>
          <a class="nl" href="/compare">Compare</a>
          <a class="nl" href="/school" aria-current="page">School</a>
          <a class="nl opt" href="/help">Help</a>
          <a class="nl opt" href="/studio?signin">Sign in</a>
          <a class="btn-sm" href="/studio">Start writing</a>
        </nav>
      </div>
    </header>
    <nav class="s-tabs" aria-label="School">
      <div class="s-tabs-in">
        <a href="/school"${tab === 'courses' ? ' aria-current="page"' : ''}>Courses</a>
        <a href="/school/weekly"${tab === 'weekly' ? ' aria-current="page"' : ''}>Beuk Weekly</a>
        <a href="/school/bowmarket"${tab === 'bowmarket' ? ' aria-current="page"' : ''}>Bowmarket</a>
      </div>
    </nav>

    <main id="top">
      <div class="wrap">
${opts.body}
      </div>
    </main>

    <footer>
      <div class="wrap">
        <div class="foot-in">
          <div class="fl">
            <a class="lockup" href="/?home" aria-label="Beuk — home">
              ${MARK.replace('width="24" height="31"', 'width="21" height="28"')}
              <span><span class="word" style="font-size:23px">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>Beuk is a writing and typesetting studio: bring a manuscript in, and send a finished book out as an ebook and in print.</p>
          </div>
          <nav aria-label="Footer">
            <a href="/?home">Home</a>
            <a href="/features">Features</a>
            <a href="/ramp">Ramp</a>
            <a href="/compare">Compare</a>
            <a href="/school">School</a>
            <a href="/studio">The studio</a>
            <a href="/help">Help</a>
            <a href="/changelog">Changelog</a>
            <a href="/roadmap">Roadmap</a>
            <a href="/privacy">Privacy</a>
            <a href="/terms">Terms</a>
          </nav>
        </div>
        <p class="footline">Beuk School is free. Lessons are narrated by an AI voice and recorded on the live studio.</p>
      </div>
    </footer>
    <script src="/site/school.js" defer></script>
    ${(opts.scripts ?? []).map((h) => `<script src="${esc(h)}" defer></script>`).join('')}
  </body>
</html>
`;
}

/* ------------------------------ home ------------------------------ */

const LEVEL_NAMES: Record<Level, string> = { novice: 'Novice', beginner: 'Beginner', advanced: 'Advanced' };

/** Three bars, filled to the course's level (none drawn when the course names no level). */
function levelMeter(level: Level | null): string {
  if (!level) return '';
  const n = LEVELS.indexOf(level) + 1;
  const bars = [1, 2, 3].map((i) => `<i${i <= n ? ' class="on"' : ''}></i>`).join('');
  return `<span class="lv" title="Level: ${LEVEL_NAMES[level]}"><span class="bars" aria-hidden="true">${bars}</span>${LEVEL_NAMES[level]}</span>`;
}

function courseCard(ctx: SchoolCtx, c: Course): string {
  const shot = c.cover ?? (c.lessons.length ? firstShot(ctx, c.lessons[0]) : null);
  const total = c.lessons.reduce((n, l) => n + lessonLength(ctx, l).minutes, 0);
  const anyVideo = c.lessons.some((l) => lessonMedia(ctx, l)?.video);
  const anyAudio = c.lessons.some((l) => lessonMedia(ctx, l)?.audio);
  const fmts = [anyVideo ? 'Watch' : '', anyAudio ? 'Listen' : '', 'Read'].filter(Boolean).join(', ');
  return `<a class="cc" href="/school/${esc(c.slug)}" data-stages="${esc(c.stages.join(' '))}" data-course="${esc(c.slug)}">
          <span class="thumb${c.cover ? ' cover' : ''}">${shot ? `<img src="${esc(shot)}" alt="" loading="lazy" />` : ''}<span class="t">${esc(c.title)}</span></span>
          <span class="cb">
            <span class="b">${esc(c.blurb)}</span>
            <span class="meta">${levelMeter(c.level)}<span class="n">${c.lessons.length} lessons</span><span class="n">about ${total} min</span><span class="n">${esc(fmts)}</span></span>
            <span class="prog" data-progress hidden><i></i></span>
          </span>
        </a>`;
}

function sectionBand(ctx: SchoolCtx, s: SchoolSection, i: number): string {
  const id = `sec-${i + 1}`;
  return `<section class="band" aria-labelledby="${id}">
          <div class="band-h">
            <h2 id="${id}">${esc(s.name)}</h2>
            ${s.blurb ? `<p>${esc(s.blurb)}</p>` : ''}
          </div>
          <div class="grid">
        ${s.courses.map((c) => courseCard(ctx, c)).join('\n        ')}
          </div>
        </section>`;
}

export function renderSchoolHome(ctx: SchoolCtx): string {
  const { courses } = ctx.content;
  const chips = (Object.keys(STAGE_NAMES) as Stage[])
    .map((s) => `<button class="chip" type="button" data-stage="${s}" aria-pressed="false">${esc(STAGE_NAMES[s])}</button>`)
    .join('');
  const body = `        <header class="s-hero">
          <p class="kicker">Beuk School</p>
          <h1>Learn to finish the book, not just write it.</h1>
          <p class="lede">Free courses on the studio, each lesson recorded on the real thing. Watch it, listen to it, or read it step by step, then try it on your own book.</p>
        </header>

        <section class="stages" aria-labelledby="stage-q">
          <p class="kicker" id="stage-q">Where are you with your book?</p>
          <div class="chips" role="group" aria-label="Show the courses for where you are">${chips}</div>
          <p class="say" data-stage-say>Pick one and the courses that fit stay lit.</p>
        </section>

        <div class="shelf" aria-label="Courses">
        ${ctx.content.sections.map((sec, i) => sectionBand(ctx, sec, i)).join('\n        ')}
          ${courses.length ? '' : '<p class="muted">The first course is being recorded.</p>'}
        </div>

        <section class="howto" aria-label="How lessons come">
          <div><span class="fmt v">Watch</span><h3>Watch</h3><p>A screen recording of the studio, step by step, with chapters to jump to the part you need.</p></div>
          <div><span class="fmt a">Listen</span><h3>Listen</h3><p>The same lesson as audio, with the full transcript beneath it.</p></div>
          <div><span class="fmt r">Read</span><h3>Read</h3><p>The steps in writing, with a screenshot of each one.</p></div>
          <div><span class="fmt">Free</span><h3>Keep your place</h3><p>Everything here is free. <a href="/studio?signin">Sign in</a> and the lessons you finish are remembered; without an account nothing is kept.</p></div>
        </section>`;
  return schoolPage(ctx.config, {
    title: 'School — Beuk',
    description: 'Beuk School: free courses on the Beuk studio, each lesson recorded on the live studio, to watch, listen to or read.',
    path: '/school',
    body,
  });
}

/* ------------------------------ course ------------------------------ */

export function renderCourse(ctx: SchoolCtx, c: Course): string {
  const rows = c.lessons
    .map((l) => {
      const m = lessonMedia(ctx, l);
      const shot = firstShot(ctx, l) ?? lessonNumeral(l.n); // the recorded screenshot first; else its numbered tablet
      const len = lessonLength(ctx, l);
      return `<a class="ls" href="/school/${esc(c.slug)}/${esc(l.slug)}" data-lesson="${esc(l.slug)}">
            <span class="n">${String(l.n).padStart(2, '0')}</span>
            <span class="tn">${shot ? `<img src="${esc(shot)}" alt="" loading="lazy" />` : ''}</span>
            <span class="tx"><span class="t">${esc(l.title)}</span><span class="b">${esc(l.blurb)}</span></span>
            <span class="len">${esc(len.label)}<span class="fmts">${formatChips(m)}</span><span class="done-mark" data-done-mark hidden>Done</span></span>
          </a>`;
    })
    .join('\n          ');
  const total = c.lessons.reduce((n, l) => n + lessonLength(ctx, l).minutes, 0);
  const first = c.lessons[0];
  const body = `        <p class="crumbs"><a href="/school">School</a> › ${esc(c.title)}</p>
        <div class="c-grid">
          <div class="c-main">
            <header class="s-hero tight">
              <p class="kicker">Course</p>
              <h1>${esc(c.title)}</h1>
              ${c.lede.map((p) => `<p class="lede">${p.html}</p>`).join('\n              ')}
            </header>
            <div class="syll">
          ${rows}
            </div>
          </div>
          <aside class="c-side">
            <div class="stat"><div><b>${c.lessons.length}</b><span>lessons</span></div><div><b>${total}</b><span>minutes, about</span></div><div><b>Free</b><span>no account needed</span></div></div>
            <p class="side-prog" data-course-progress hidden></p>
            ${first ? `<a class="btn" href="/school/${esc(c.slug)}/${esc(first.slug)}" data-resume>Start lesson 1</a>` : ''}
            <a class="btn-ghost" href="/studio" target="_blank" rel="noopener">Open the studio in a new tab</a>
            <p class="small muted" data-signin-note>Follow along on your own book, or on the sample story the studio loads in one click. <a href="/studio?signin">Sign in</a> to have Beuk remember the lessons you finish.</p>
          </aside>
        </div>`;
  return schoolPage(ctx.config, {
    title: `${c.title} — Beuk School`,
    description: c.blurb,
    path: `/school/${c.slug}`,
    body,
    data: ` data-course="${esc(c.slug)}" data-lessons="${esc(c.lessons.map((l) => l.slug).join(' '))}"`,
  });
}

/* ------------------------------ lesson ------------------------------ */

export function renderLesson(ctx: SchoolCtx, c: Course, l: Lesson): string {
  const m = lessonMedia(ctx, l);
  const url = (f: string) => mediaUrl(LANG, c.slug, l.slug, f);
  const poster = firstShot(ctx, l);
  const i = c.lessons.indexOf(l);
  const prev = c.lessons[i - 1];
  const next = c.lessons[i + 1];
  const guide = l.guide ? getHelpContent().guideBySlug.get(l.guide) : undefined;
  const stepName = (id: string) => {
    if (id === 'intro') return 'Introduction';
    if (id === 'takeaway') return 'In short';
    const n = Number(id.replace('step-', ''));
    return `Step ${n}`;
  };
  const chapters = m
    ? l.script
        .filter((s) => typeof m.cues[s.id] === 'number')
        .map((s) => `<button type="button" data-seek="${m.cues[s.id]}">${esc(clock(m.cues[s.id]))} ${esc(stepName(s.id))}</button>`)
        .join('')
    : '';
  const tabs = [
    m?.video ? `<button type="button" role="tab" data-mode="watch" aria-selected="false">Watch · ${esc(clock(m.video.seconds))}</button>` : '',
    m?.audio ? `<button type="button" role="tab" data-mode="listen" aria-selected="false">Listen · ${esc(clock(m.audio.seconds))}</button>` : '',
    `<button type="button" role="tab" data-mode="read" aria-selected="false">Read · ${l.readMinutes} min</button>`,
  ].join('');
  const watch = m?.video
    ? `<section class="mode" data-mode-panel="watch" aria-label="Watch">
            <div class="player">
              <video controls preload="metadata" playsinline${poster ? ` poster="${esc(poster)}"` : ''} src="${esc(url(m.video.file))}" data-media></video>
              ${chapters ? `<div class="chap" aria-label="Chapters">${chapters}</div>` : ''}
            </div>
          </section>`
    : '';
  const listen = m?.audio
    ? `<section class="mode" data-mode-panel="listen" aria-label="Listen">
            <div class="audio">
              <audio controls preload="metadata" src="${esc(url(m.audio.file))}" data-media></audio>
              <div class="tscript">
                ${l.script
                  .map((s) => {
                    const t = m.cues[s.id];
                    return `<p>${typeof t === 'number' ? `<button type="button" class="cue" data-seek="${t}">${esc(clock(t))}</button>` : ''}${esc(s.text)}</p>`;
                  })
                  .join('\n                ')}
              </div>
            </div>
          </section>`
    : '';
  const read = `<section class="mode" data-mode-panel="read" aria-label="Read">
            <ol class="steps">
              ${l.steps
                .map((s, k) => {
                  const shot = m?.shots[k];
                  return `<li><p>${s.html}</p>${shot ? `<figure><img src="${esc(url(shot))}" alt="The studio at step ${k + 1}: ${esc(s.text)}" loading="lazy" /></figure>` : ''}</li>`;
                })
                .join('\n              ')}
            </ol>
          </section>`;
  const voiceNote = m && (m.video || m.audio)
    ? `<p class="small muted voice">Narrated by an AI voice${m.voice ? ` (${esc(m.voice)})` : ''}. Recorded on the live studio${m.recordedAt ? ` on ${esc(m.recordedAt.slice(0, 10))}` : ''}.</p>`
    : '';
  const body = `        <p class="crumbs"><a href="/school">School</a> › <a href="/school/${esc(c.slug)}">${esc(c.title)}</a> › Lesson ${l.n} of ${c.lessons.length}</p>
        <header class="s-hero tight">
          <h1>${esc(l.title)}</h1>
          ${l.lede.map((p) => `<p class="lede">${p.html}</p>`).join('\n          ')}
        </header>
        <div class="l-grid">
          <div class="l-main">
          <div class="modes" role="tablist" aria-label="How to take this lesson" hidden>${tabs}</div>
          ${watch}
          ${listen}
          ${read}
          ${l.takeaway ? `<p class="pull">${l.takeaway.html}</p>` : ''}
          ${voiceNote}
          </div>
          <aside class="l-side">
            <div class="box">
              <p class="kicker">Do this in the studio</p>
              <p>Open Beuk beside this page and follow along on your own book or the sample story.</p>
              <a class="btn-sm" href="/studio" target="_blank" rel="noopener">Open Beuk in a new tab</a>
            </div>
            <div class="box" data-done-box hidden>
              <p class="kicker">Your progress</p>
              <button type="button" class="btn-ghost" data-done-toggle>Mark lesson done</button>
              <p class="small muted" data-done-note></p>
            </div>
            <div class="box" data-signin-box>
              <p class="kicker">Your progress</p>
              <p class="small"><a href="/studio?signin">Sign in</a> and Beuk remembers the lessons you finish. Without an account nothing is kept.</p>
            </div>
            ${guide ? `<div class="box"><p class="kicker">From the Help reading room</p><a href="/help/${esc(guide.slug)}">${esc(guide.title)}</a></div>` : ''}
          </aside>
        </div>
        <nav class="pager" aria-label="Lessons">
          ${prev ? `<a href="/school/${esc(c.slug)}/${esc(prev.slug)}">← ${prev.n} · ${esc(prev.title)}</a>` : `<a href="/school/${esc(c.slug)}">← ${esc(c.title)}</a>`}
          ${next ? `<a href="/school/${esc(c.slug)}/${esc(next.slug)}">${next.n} · ${esc(next.title)} →</a>` : `<a href="/school/${esc(c.slug)}">Back to the course →</a>`}
        </nav>`;
  return schoolPage(ctx.config, {
    title: `${l.title} — ${c.title} — Beuk School`,
    description: l.blurb,
    path: `/school/${c.slug}/${l.slug}`,
    body,
    data: ` data-course="${esc(c.slug)}" data-lesson="${esc(l.slug)}"`,
  });
}

export function renderSchoolNotFound(ctx: SchoolCtx, message: string): string {
  return schoolPage(ctx.config, {
    title: 'Not found — Beuk School',
    description: message,
    path: '/school',
    body: `        <header class="s-hero">
          <p class="kicker">Beuk School</p>
          <h1>That lesson isn't on the shelf.</h1>
          <p class="lede">${esc(message)}</p>
          <p><a class="btn" href="/school">See all courses</a></p>
        </header>`,
  });
}
