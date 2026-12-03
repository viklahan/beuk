import { readdirSync } from 'node:fs';
import path from 'node:path';
import type { Config } from '../config.js';
import { getHelpContent } from '../help/content.js';
import { escAttr, escText, htmlLangAttrs, t, tText } from '../i18n/server.js';
import { escapeHtml as esc } from '../warmth/markdown.js';
import { SITE_FOOT } from '../warmth/pages.js';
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
 *
 * The pages' own words are src/i18n/site/school.json (the shell's,
 * site.json); ctx.lang picks the language. The courses and lessons are
 * content (content/school/<lang>/, English today: LANG below).
 */

/** The features (src/i18n/site/) the School pages read. */
export const SCHOOL_FEATURES = ['site', 'school'] as const;

export interface SchoolCtx {
  config: Config;
  content: SchoolContent;
  /** The page's language (pickLang); English when absent. */
  lang?: string;
}

/** The content's language (content/school/en, the media under en/): not the interface's. */
const LANG = 'en';

/** The Beuk mark as the site's top bar draws it (the Weekly's logo ear wears it too). */
export const MARK = `<svg class="mark" width="26" height="31" viewBox="0 0 44 52" aria-hidden="true"><rect x="7" y="3" width="9" height="46" rx="2.5" fill="currentColor"/><rect x="7" y="13" width="9" height="2.4" fill="#c99b3f"/><rect x="7" y="36" width="9" height="2.4" fill="#c99b3f"/><circle cx="27" cy="35" r="12.5" fill="currentColor"/><circle cx="27" cy="35" r="6" fill="#f8f4e9"/></svg>`;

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
  return { label: t(ctx.lang ?? 'en', 'school.minRead', { n: l.readMinutes }), minutes: l.readMinutes };
}

function formatChips(lang: string, m: LessonMedia | null): string {
  return [
    m?.video ? `<span class="fmt v">${escText(t(lang, 'school.fmt.watch'))}</span>` : '',
    m?.audio ? `<span class="fmt a">${escText(t(lang, 'school.fmt.listen'))}</span>` : '',
    `<span class="fmt r">${escText(t(lang, 'school.fmt.read'))}</span>`,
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
  /** The page's language (pickLang); English when absent (the Weekly and Bowmarket pass none). */
  lang?: string;
}

/** The School's page shell: the public site's top bar and footer, School
 *  current, and the School's own Courses · Beuk Weekly · Bowmarket tabs. */
export function schoolPage(config: Config, opts: SchoolPageOpts): string {
  const tab = opts.tab ?? 'courses';
  const lang = opts.lang ?? 'en';
  const canonical = `${config.appBaseUrl}${opts.path}`;
  const link = (key: string) => escText(t(lang, key));
  const home = escAttr(t(lang, 'site.shell.homeAria'));
  return `<!doctype html>
<html ${htmlLangAttrs(lang)}>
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
    <a class="skip" href="#top">${escText(t(lang, 'school.skip'))}</a>
    <header class="topbar">
      <div class="topbar-in">
        <a class="lockup" href="/?home" aria-label="${home}">
          ${MARK}
          <span><span class="word">beuk</span><span class="sub">beuk.studio</span></span>
          <span class="tagline">${escText(t(lang, 'site.shell.tagline'))}</span>
        </a>
        <nav aria-label="${escAttr(t(lang, 'site.navAria'))}">
          <a class="nl" href="/features">${link('site.link.features')}</a>
          <a class="nl" href="/ramp">${link('site.link.ramp')}</a>
          <a class="nl" href="/compare">${link('site.link.compare')}</a>
          <a class="nl" href="/school" aria-current="page">${link('site.link.school')}</a>
          <a class="nl opt" href="/help">${link('site.link.help')}</a>
          <a class="nl opt" href="/studio?signin">${link('site.link.signIn')}</a>
          <a class="btn-sm" href="/studio">${link('site.link.startWriting')}</a>
        </nav>
      </div>
    </header>
    <nav class="s-tabs" aria-label="${escAttr(t(lang, 'school.tabsAria'))}">
      <div class="s-tabs-in">
        <a href="/school"${tab === 'courses' ? ' aria-current="page"' : ''}>${link('school.tab.courses')}</a>
        <a href="/school/weekly"${tab === 'weekly' ? ' aria-current="page"' : ''}>${link('school.tab.weekly')}</a>
        <a href="/school/bowmarket"${tab === 'bowmarket' ? ' aria-current="page"' : ''}>${link('school.tab.bowmarket')}</a>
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
            <a class="lockup" href="/?home" aria-label="${home}">
              ${MARK.replace('width="26" height="31"', 'width="24" height="28"')}
              <span><span class="word" style="font-size:23px">beuk</span><span class="sub">beuk.studio</span></span>
            </a>
            <p>${escText(t(lang, 'site.shell.footBlurb'))}</p>
          </div>
          <nav aria-label="${escAttr(t(lang, 'site.footAria'))}">
            ${SITE_FOOT.map(([href, key]) => `<a href="${href}">${link(key)}</a>`).join('\n            ')}
          </nav>
        </div>
        <p class="footline">${escText(t(lang, 'school.footline'))}</p>
      </div>
    </footer>
    <script src="/site/school.js" defer></script>
    ${(opts.scripts ?? []).map((h) => `<script src="${esc(h)}" defer></script>`).join('')}
  </body>
</html>
`;
}

/* ------------------------------ home ------------------------------ */

const levelName = (lang: string, level: Level) => t(lang, `school.level.${level}`);

/** Three bars, filled to the course's level (none drawn when the course names no level). */
function levelMeter(lang: string, level: Level | null): string {
  if (!level) return '';
  const n = LEVELS.indexOf(level) + 1;
  const bars = [1, 2, 3].map((i) => `<i${i <= n ? ' class="on"' : ''}></i>`).join('');
  return `<span class="lv" title="${escAttr(t(lang, 'school.levelTitle', { level: levelName(lang, level) }))}"><span class="bars" aria-hidden="true">${bars}</span>${escText(levelName(lang, level))}</span>`;
}

function courseCard(ctx: SchoolCtx, c: Course): string {
  const lang = ctx.lang ?? 'en';
  const shot = c.cover ?? (c.lessons.length ? firstShot(ctx, c.lessons[0]) : null);
  const total = c.lessons.reduce((n, l) => n + lessonLength(ctx, l).minutes, 0);
  const anyVideo = c.lessons.some((l) => lessonMedia(ctx, l)?.video);
  const anyAudio = c.lessons.some((l) => lessonMedia(ctx, l)?.audio);
  const fmts = [anyVideo ? t(lang, 'school.fmt.watch') : '', anyAudio ? t(lang, 'school.fmt.listen') : '', t(lang, 'school.fmt.read')].filter(Boolean).join(', ');
  return `<a class="cc" href="/school/${esc(c.slug)}" data-stages="${esc(c.stages.join(' '))}" data-course="${esc(c.slug)}">
          <span class="thumb${c.cover ? ' cover' : ''}">${shot ? `<img src="${esc(shot)}" alt="" loading="lazy" />` : ''}<span class="t">${esc(c.title)}</span></span>
          <span class="cb">
            <span class="b">${esc(c.blurb)}</span>
            <span class="meta">${levelMeter(lang, c.level)}<span class="n">${escText(t(lang, 'school.card.lessons', { count: c.lessons.length, n: c.lessons.length }))}</span><span class="n">${escText(t(lang, 'school.card.about', { count: total, n: total }))}</span><span class="n">${esc(fmts)}</span></span>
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
  const lang = ctx.lang ?? 'en';
  const { courses } = ctx.content;
  const chips = (Object.keys(STAGE_NAMES) as Stage[])
    .map((s) => `<button class="chip" type="button" data-stage="${s}" aria-pressed="false">${esc(t(lang, `school.stage.${s}`))}</button>`)
    .join('');
  const fmt = (k: string) => escText(t(lang, `school.fmt.${k}`));
  const body = `        <header class="s-hero">
          <p class="kicker">${escText(t(lang, 'school.kicker'))}</p>
          <h1>${escText(t(lang, 'school.home.heading'))}</h1>
          <p class="lede">${escText(t(lang, 'school.home.lede'))}</p>
        </header>

        <section class="stages" aria-labelledby="stage-q">
          <p class="kicker" id="stage-q">${escText(t(lang, 'school.stages.question'))}</p>
          <div class="chips" role="group" aria-label="${escAttr(t(lang, 'school.stages.aria'))}">${chips}</div>
          <p class="say" data-stage-say>${escText(t(lang, 'school.stages.say'))}</p>
        </section>

        <div class="shelf" aria-label="${escAttr(t(lang, 'school.shelfAria'))}">
        ${ctx.content.sections.map((sec, i) => sectionBand(ctx, sec, i)).join('\n        ')}
          ${courses.length ? '' : `<p class="muted">${escText(t(lang, 'school.home.none'))}</p>`}
        </div>

        <section class="howto" aria-label="${escAttr(t(lang, 'school.howto.aria'))}">
          <div><span class="fmt v">${fmt('watch')}</span><h3>${fmt('watch')}</h3><p>${escText(t(lang, 'school.howto.watch'))}</p></div>
          <div><span class="fmt a">${fmt('listen')}</span><h3>${fmt('listen')}</h3><p>${escText(t(lang, 'school.howto.listen'))}</p></div>
          <div><span class="fmt r">${fmt('read')}</span><h3>${fmt('read')}</h3><p>${escText(t(lang, 'school.howto.read'))}</p></div>
          <div><span class="fmt">${fmt('free')}</span><h3>${escText(t(lang, 'school.howto.keepHeading'))}</h3><p>${t(lang, 'school.howto.keepHtml')}</p></div>
        </section>`;
  return schoolPage(ctx.config, {
    title: t(lang, 'school.home.title'),
    description: t(lang, 'school.home.description'),
    path: '/school',
    body,
    lang,
  });
}

/* ------------------------------ course ------------------------------ */

export function renderCourse(ctx: SchoolCtx, c: Course): string {
  const lang = ctx.lang ?? 'en';
  const rows = c.lessons
    .map((l) => {
      const m = lessonMedia(ctx, l);
      const shot = firstShot(ctx, l) ?? lessonNumeral(l.n); // the recorded screenshot first; else its numbered tablet
      const len = lessonLength(ctx, l);
      return `<a class="ls" href="/school/${esc(c.slug)}/${esc(l.slug)}" data-lesson="${esc(l.slug)}">
            <span class="n">${String(l.n).padStart(2, '0')}</span>
            <span class="tn">${shot ? `<img src="${esc(shot)}" alt="" loading="lazy" />` : ''}</span>
            <span class="tx"><span class="t">${esc(l.title)}</span><span class="b">${esc(l.blurb)}</span></span>
            <span class="len">${esc(len.label)}<span class="fmts">${formatChips(lang, m)}</span><span class="done-mark" data-done-mark hidden>${escText(t(lang, 'school.done'))}</span></span>
          </a>`;
    })
    .join('\n          ');
  const total = c.lessons.reduce((n, l) => n + lessonLength(ctx, l).minutes, 0);
  const first = c.lessons[0];
  const body = `        <p class="crumbs"><a href="/school">${escText(t(lang, 'site.link.school'))}</a> › ${esc(c.title)}</p>
        <div class="c-grid">
          <div class="c-main">
            <header class="s-hero tight">
              <p class="kicker">${escText(t(lang, 'school.course.kicker'))}</p>
              <h1>${esc(c.title)}</h1>
              ${c.lede.map((p) => `<p class="lede">${p.html}</p>`).join('\n              ')}
            </header>
            <div class="syll">
          ${rows}
            </div>
          </div>
          <aside class="c-side">
            <div class="stat"><div><b>${c.lessons.length}</b><span>${escText(t(lang, 'school.course.lessons', { count: c.lessons.length }))}</span></div><div><b>${total}</b><span>${escText(t(lang, 'school.course.minutes', { count: total }))}</span></div><div><b>${escText(t(lang, 'school.fmt.free'))}</b><span>${escText(t(lang, 'school.course.noAccount'))}</span></div></div>
            <p class="side-prog" data-course-progress hidden></p>
            ${first ? `<a class="btn" href="/school/${esc(c.slug)}/${esc(first.slug)}" data-resume>${escText(t(lang, 'school.course.start'))}</a>` : ''}
            <a class="btn-ghost" href="/studio" target="_blank" rel="noopener">${escText(t(lang, 'school.course.openStudio'))}</a>
            <p class="small muted" data-signin-note>${t(lang, 'school.course.signinNoteHtml')}</p>
          </aside>
        </div>`;
  return schoolPage(ctx.config, {
    title: t(lang, 'school.course.title', { title: c.title }),
    description: c.blurb,
    path: `/school/${c.slug}`,
    body,
    data: ` data-course="${esc(c.slug)}" data-lessons="${esc(c.lessons.map((l) => l.slug).join(' '))}"`,
    lang,
  });
}

/* ------------------------------ lesson ------------------------------ */

export function renderLesson(ctx: SchoolCtx, c: Course, l: Lesson): string {
  const lang = ctx.lang ?? 'en';
  const m = lessonMedia(ctx, l);
  const url = (f: string) => mediaUrl(LANG, c.slug, l.slug, f);
  const poster = firstShot(ctx, l);
  const i = c.lessons.indexOf(l);
  const prev = c.lessons[i - 1];
  const next = c.lessons[i + 1];
  const guide = l.guide ? getHelpContent().guideBySlug.get(l.guide) : undefined;
  const stepName = (id: string) => {
    if (id === 'intro') return t(lang, 'school.step.intro');
    if (id === 'takeaway') return t(lang, 'school.step.takeaway');
    const n = Number(id.replace('step-', ''));
    return t(lang, 'school.step.n', { n });
  };
  const chapters = m
    ? l.script
        .filter((s) => typeof m.cues[s.id] === 'number')
        .map((s) => `<button type="button" data-seek="${m.cues[s.id]}">${esc(clock(m.cues[s.id]))} ${esc(stepName(s.id))}</button>`)
        .join('')
    : '';
  const tabs = [
    m?.video ? `<button type="button" role="tab" data-mode="watch" aria-selected="false">${tText(lang, 'school.tab.watch', { time: clock(m.video.seconds) }, esc)}</button>` : '',
    m?.audio ? `<button type="button" role="tab" data-mode="listen" aria-selected="false">${tText(lang, 'school.tab.listen', { time: clock(m.audio.seconds) }, esc)}</button>` : '',
    `<button type="button" role="tab" data-mode="read" aria-selected="false">${escText(t(lang, 'school.tab.read', { count: l.readMinutes, n: l.readMinutes }))}</button>`,
  ].join('');
  const watch = m?.video
    ? `<section class="mode" data-mode-panel="watch" aria-label="${escAttr(t(lang, 'school.fmt.watch'))}">
            <div class="player">
              <video controls preload="metadata" playsinline${poster ? ` poster="${esc(poster)}"` : ''} src="${esc(url(m.video.file))}" data-media></video>
              ${chapters ? `<div class="chap" aria-label="${escAttr(t(lang, 'school.chaptersAria'))}">${chapters}</div>` : ''}
            </div>
          </section>`
    : '';
  const listen = m?.audio
    ? `<section class="mode" data-mode-panel="listen" aria-label="${escAttr(t(lang, 'school.fmt.listen'))}">
            <div class="audio">
              <audio controls preload="metadata" src="${esc(url(m.audio.file))}" data-media></audio>
              <div class="tscript">
                ${l.script
                  .map((s) => {
                    const at = m.cues[s.id];
                    return `<p>${typeof at === 'number' ? `<button type="button" class="cue" data-seek="${at}">${esc(clock(at))}</button>` : ''}${esc(s.text)}</p>`;
                  })
                  .join('\n                ')}
              </div>
            </div>
          </section>`
    : '';
  const read = `<section class="mode" data-mode-panel="read" aria-label="${escAttr(t(lang, 'school.fmt.read'))}">
            <ol class="steps">
              ${l.steps
                .map((s, k) => {
                  const shot = m?.shots[k];
                  return `<li><p>${s.html}</p>${shot ? `<figure><img src="${esc(url(shot))}" alt="${tText(lang, 'school.shotAlt', { n: k + 1, text: s.text }, esc, escAttr)}" loading="lazy" /></figure>` : ''}</li>`;
                })
                .join('\n              ')}
            </ol>
          </section>`;
  const voiceNote = m && (m.video || m.audio)
    ? `<p class="small muted voice">${m.voice ? tText(lang, 'school.voice.narratedBy', { voice: m.voice }, esc) : escText(t(lang, 'school.voice.narrated'))} ${m.recordedAt ? tText(lang, 'school.voice.recordedOn', { date: m.recordedAt.slice(0, 10) }, esc) : escText(t(lang, 'school.voice.recorded'))}</p>`
    : '';
  const box = (key: string) => escText(t(lang, key));
  const body = `        <p class="crumbs"><a href="/school">${escText(t(lang, 'site.link.school'))}</a> › <a href="/school/${esc(c.slug)}">${esc(c.title)}</a> › ${escText(t(lang, 'school.lesson.crumb', { n: l.n, total: c.lessons.length }))}</p>
        <header class="s-hero tight">
          <h1>${esc(l.title)}</h1>
          ${l.lede.map((p) => `<p class="lede">${p.html}</p>`).join('\n          ')}
        </header>
        <div class="l-grid">
          <div class="l-main">
          <div class="modes" role="tablist" aria-label="${escAttr(t(lang, 'school.lesson.modesAria'))}" hidden>${tabs}</div>
          ${watch}
          ${listen}
          ${read}
          ${l.takeaway ? `<p class="pull">${l.takeaway.html}</p>` : ''}
          ${voiceNote}
          </div>
          <aside class="l-side">
            <div class="box">
              <p class="kicker">${box('school.lesson.doKicker')}</p>
              <p>${box('school.lesson.doBody')}</p>
              <a class="btn-sm" href="/studio" target="_blank" rel="noopener">${box('school.lesson.openBeuk')}</a>
            </div>
            <div class="box" data-done-box hidden>
              <p class="kicker">${box('school.lesson.progress')}</p>
              <button type="button" class="btn-ghost" data-done-toggle>${box('school.lesson.markDone')}</button>
              <p class="small muted" data-done-note></p>
            </div>
            <div class="box" data-signin-box>
              <p class="kicker">${box('school.lesson.progress')}</p>
              <p class="small">${t(lang, 'school.lesson.signinHtml')}</p>
            </div>
            ${guide ? `<div class="box"><p class="kicker">${box('school.lesson.fromHelp')}</p><a href="/help/${esc(guide.slug)}">${esc(guide.title)}</a></div>` : ''}
          </aside>
        </div>
        <nav class="pager" aria-label="${escAttr(t(lang, 'school.lesson.pagerAria'))}">
          ${prev ? `<a href="/school/${esc(c.slug)}/${esc(prev.slug)}">← ${prev.n} · ${esc(prev.title)}</a>` : `<a href="/school/${esc(c.slug)}">← ${esc(c.title)}</a>`}
          ${next ? `<a href="/school/${esc(c.slug)}/${esc(next.slug)}">${next.n} · ${esc(next.title)} →</a>` : `<a href="/school/${esc(c.slug)}">${box('school.lesson.back')}</a>`}
        </nav>`;
  return schoolPage(ctx.config, {
    title: t(lang, 'school.lesson.title', { lesson: l.title, course: c.title }),
    description: l.blurb,
    path: `/school/${c.slug}/${l.slug}`,
    body,
    data: ` data-course="${esc(c.slug)}" data-lesson="${esc(l.slug)}"`,
    lang,
  });
}

export function renderSchoolNotFound(ctx: SchoolCtx, message: string): string {
  const lang = ctx.lang ?? 'en';
  return schoolPage(ctx.config, {
    title: t(lang, 'school.notFound.title'),
    description: message,
    path: '/school',
    body: `        <header class="s-hero">
          <p class="kicker">${escText(t(lang, 'school.kicker'))}</p>
          <h1>${escText(t(lang, 'school.notFound.heading'))}</h1>
          <p class="lede">${esc(message)}</p>
          <p><a class="btn" href="/school">${escText(t(lang, 'school.notFound.all'))}</a></p>
        </header>`,
    lang,
  });
}
