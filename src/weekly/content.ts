import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { inlineHtml, inlineText } from '../help/content.js';
import { repoRoot } from '../warmth/pages.js';

/**
 * Beuk Weekly — the School's newspaper (V, 2026-10-28). Like Help and the
 * School, the files ARE the content:
 *
 *   content/weekly/<lang>/<NNN>/issue.md       one issue's masthead details
 *   content/weekly/<lang>/<NNN>/<slug>.md      its stories
 *   content/weekly/<lang>/<NNN>/<file>.jpg     pictures the stories name
 *
 * issue.md front matter: volume (roman, e.g. I), week (YYYY-MM-DD, the
 * Monday the issue is dated), banner + bannerDeck (the full-width headline
 * and the italic line under it), lead (the slug of the lead story),
 * forecast (the left ear) and late (the right ear: [line, line]).
 *
 * A news issue (V, 2026-11-20) carries the Beuk mark in the left ear and
 * "The Weather Elsewhere" in the right instead: weatherPlace,
 * weatherReading, optional weatherNote, and weatherIcon (an ink-line .svg
 * in the issue folder, drawn only with plain shapes). A reading is a real
 * observation, cited in the issue's sources; an issue with a weather ear
 * and no sources is a problem. Such an issue needs no forecast. Optional:
 * tagline (the line under the masthead, when the issue sets its own),
 * price (a dateline entry), note (one line under the dateline), and
 * formerly (the number, or [numbers], this issue was published under before:
 * its stories' old addresses then lead to the new ones).
 *
 * issue.md body (optional): the Sources foot. One `## ` line is its
 * heading; every `- ` line is a source, with the same inline Markdown.
 *
 * Story front matter: title, section (the small kicker), byline, place —
 *   lead    the story under the banner (named by issue.md, place optional)
 *   front   the middle column, in `order`
 *   brief   "In brief": a headline and its body, no page of its own
 *   fold    below the fold, in `order`
 *   notice  a boxed notice (freebies, prizes): title + body, optional
 *           `link` (where to get it); no page of its own
 *   short   a short story printed whole on the front page, links and all,
 *           under the lead; it has a page of its own too
 *   takeaway  the numbered box that closes a news issue: title, optional
 *           deck (the line under it), one paragraph per instruction; no
 *           page of its own
 *   leader  the paper's own opinion (No. 6, 2026-11-23), printed whole
 *           after the short stories, with a page of its own. It is not
 *           news: its section says "Opinion", it links what it answers,
 *           it carries no "Why it matters", and an issue has one at most
 * plus optional deck, summary (the front-page text for front/fold stories),
 * frontHead (the lead's headline on the front page, under the banner),
 * image + caption, order.
 *
 * Story body: paragraphs, `## Subhead`, `> ` pull quotes and `:: ` "Why it
 * matters" boxes, with the same inline Markdown as Help. Raw HTML is always
 * escaped.
 *
 * Beuk Monthly (V, 2026-11-24 and 2026-12-15): one sheet a month, bound in
 * among the weeklies right after the last weekly of its month. It never takes
 * a number, so no weekly is renumbered for it:
 *
 *   content/weekly/<lang>/monthly/<YYYY-MM>/issue.md   its masthead details
 *   content/weekly/<lang>/monthly/<YYYY-MM>/<part>.md  its five parts
 *
 * issue.md front matter: banner, bannerDeck and the weather box
 * (weatherPlace, weatherReading, optional weatherNote and weatherIcon, as a
 * news issue's); optional note. Its body is the Sources foot, as an issue's.
 * The parts, each with title, section (the kicker) and optional deck:
 * digest.md (the month's weeklies: a `@ <n> ` paragraph is Edition n's entry,
 * its headline and week taken from the issue), presses.md (from the public
 * changelog), slipway.md (from the public roadmap), school.md (new in the
 * School) and takeaways.md (exactly three paragraphs, one per takeaway).
 * Besides paragraphs, a part may hold `- [tag] text` rows (a dated ledger)
 * and `:: ` boxes.
 */

export const WEEKLY_LANGS = ['en'] as const;
export type WeeklyPlace = 'lead' | 'front' | 'brief' | 'fold' | 'notice' | 'short' | 'takeaway' | 'leader';
const PLACES: WeeklyPlace[] = ['lead', 'front', 'brief', 'fold', 'notice', 'short', 'takeaway', 'leader'];

export type StoryBlock =
  | { kind: 'p'; html: string; text: string }
  | { kind: 'sub'; text: string }
  | { kind: 'pull'; html: string; text: string }
  | { kind: 'why'; html: string; text: string };

export interface Story {
  issue: number;
  slug: string;
  title: string;
  section: string;
  byline: string;
  place: WeeklyPlace;
  order: number;
  deck: string | null;
  summary: string | null;
  frontHead: string | null;
  image: string | null;
  caption: string | null;
  link: string | null;
  blocks: StoryBlock[];
  words: number;
  readMinutes: number;
  /** Lead, front, fold and short stories and the leader have a page; briefs, notices and takeaways do not. */
  hasPage: boolean;
  file: string;
}

export interface Weather {
  place: string;
  reading: string;
  note: string | null;
  /** The icon's checked SVG markup, or null when the issue names none. */
  icon: string | null;
}

export interface Issue {
  number: number;
  volume: string;
  week: string;
  banner: string;
  bannerDeck: string;
  /** '' on an issue that carries the weather ear instead. */
  forecast: string;
  late: string[];
  weather: Weather | null;
  tagline: string | null;
  price: string | null;
  note: string | null;
  /** The numbers this issue was published under before, if it was renumbered (oldest first); [] if never. */
  formerly: number[];
  lead: Story;
  front: Story[];
  briefs: Story[];
  fold: Story[];
  notices: Story[];
  shorts: Story[];
  takeaways: Story[];
  leaders: Story[];
  sourcesHead: string | null;
  sources: { html: string; text: string }[];
  storyBySlug: Map<string, Story>;
  dir: string;
}

export type MonthlyPart = 'digest' | 'presses' | 'slipway' | 'school' | 'takeaways';
export const MONTHLY_PARTS: MonthlyPart[] = ['digest', 'presses', 'slipway', 'school', 'takeaways'];

export type MonthlyBlock =
  | StoryBlock
  | { kind: 'entry'; edition: number; html: string; text: string }
  | { kind: 'row'; tag: string; html: string; text: string };

export interface MonthlySection {
  part: MonthlyPart;
  title: string;
  section: string;
  deck: string | null;
  blocks: MonthlyBlock[];
  file: string;
}

export interface Monthly {
  /** YYYY-MM, the folder's name. */
  month: string;
  banner: string;
  bannerDeck: string;
  weather: Weather | null;
  note: string | null;
  /** In MONTHLY_PARTS order. */
  sections: MonthlySection[];
  sourcesHead: string | null;
  sources: { html: string; text: string }[];
  /** The number of the last weekly of its month, which it follows; null when the month has none (a problem). */
  after: number | null;
  /** Words a reader reads: banner, deck, the parts' headings and text. */
  words: number;
  dir: string;
}

export interface WeeklyContent {
  issues: Issue[];
  issueByNumber: Map<number, Issue>;
  latest: Issue | null;
  stamp: string;
  /** Beuk Monthly, oldest first. Absent means none. */
  monthlies?: Monthly[];
}

export function weeklyDir(lang: (typeof WEEKLY_LANGS)[number] = 'en'): string {
  return path.join(repoRoot(), 'content', 'weekly', lang);
}

export function frontMatter(source: string, file: string): { meta: Record<string, unknown>; body: string } {
  const text = source.replace(/\r\n/g, '\n');
  const fm = /^---\n([\s\S]*?)\n---\n?/.exec(text);
  if (!fm) throw new Error(`${file}: missing front matter`);
  const meta: Record<string, unknown> = {};
  for (const line of fm[1].split('\n')) {
    if (!line.trim()) continue;
    const i = line.indexOf(':');
    if (i < 0) throw new Error(`${file}: bad front-matter line "${line}"`);
    const v = line.slice(i + 1).trim();
    let val: unknown = v;
    if (/^-?\d+$/.test(v)) val = Number(v);
    else if (v.startsWith('[') && v.endsWith(']')) val = v.slice(1, -1).split(',').map((x) => x.trim()).filter(Boolean);
    meta[line.slice(0, i).trim()] = val;
  }
  return { meta, body: text.slice(fm[0].length) };
}

const need = (meta: Record<string, unknown>, key: string, file: string): string => {
  const v = meta[key];
  if (typeof v !== 'string' || !v.trim()) throw new Error(`${file}: front matter needs "${key}"`);
  return v.trim();
};
const opt = (meta: Record<string, unknown>, key: string): string | null =>
  typeof meta[key] === 'string' && (meta[key] as string).trim() ? (meta[key] as string).trim() : null;

/** `formerly: 3` or `formerly: [1, 3]`: whole numbers, each an old issue number. */
function formerlyOf(v: unknown, file: string): number[] {
  if (v === undefined) return [];
  const list = Array.isArray(v) ? v.map((x) => (/^\d+$/.test(String(x)) ? Number(x) : NaN)) : [typeof v === 'number' ? v : NaN];
  if (list.some((n) => !Number.isInteger(n) || n < 1)) throw new Error(`${file}: formerly is an issue number or a list of them`);
  return list;
}

const SAFE_IMAGE = /^[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png|webp)$/i;

export function parseStory(source: string, file: string, issue: number): Story {
  const slug = path.basename(file, '.md');
  if (!/^[a-z0-9-]+$/.test(slug)) throw new Error(`${file}: story files are lower-case slugs`);
  const { meta, body } = frontMatter(source, file);
  const place = (opt(meta, 'place') ?? 'front') as WeeklyPlace;
  if (!PLACES.includes(place)) throw new Error(`${file}: unknown place "${place}"`);
  const image = opt(meta, 'image');
  if (image && !SAFE_IMAGE.test(image)) throw new Error(`${file}: image must be a plain .jpg/.png/.webp file name`);
  const blocks: StoryBlock[] = [];
  for (const para of body.split(/\n\s*\n/)) {
    const t = para.replace(/\n/g, ' ').trim();
    if (!t) continue;
    if (t.startsWith('## ')) blocks.push({ kind: 'sub', text: t.slice(3).trim() });
    else if (t.startsWith(':: ')) blocks.push({ kind: 'why', html: inlineHtml(t.slice(3).trim()), text: inlineText(t.slice(3).trim()) });
    else if (t.startsWith('> ')) blocks.push({ kind: 'pull', html: inlineHtml(t.slice(2).trim()), text: inlineText(t.slice(2).trim()) });
    else blocks.push({ kind: 'p', html: inlineHtml(t), text: inlineText(t) });
  }
  if (!blocks.some((b) => b.kind === 'p')) throw new Error(`${file}: a story needs at least one paragraph`);
  const words = blocks.map((b) => b.text).join(' ').split(/\s+/).filter(Boolean).length;
  return {
    issue,
    slug,
    title: need(meta, 'title', file),
    section: need(meta, 'section', file),
    byline: opt(meta, 'byline') ?? 'The Beuk Desk',
    place,
    order: typeof meta.order === 'number' ? meta.order : 99,
    deck: opt(meta, 'deck'),
    summary: opt(meta, 'summary'),
    frontHead: opt(meta, 'frontHead'),
    image,
    caption: opt(meta, 'caption'),
    link: opt(meta, 'link'),
    blocks,
    words,
    readMinutes: Math.max(1, Math.ceil(words / 200)),
    hasPage: place === 'lead' || place === 'front' || place === 'fold' || place === 'short' || place === 'leader',
    file,
  };
}

const SVG_TAGS = new Set(['svg', 'g', 'circle', 'ellipse', 'line', 'rect', 'polyline', 'polygon', 'path']);
const SVG_ATTRS = new Set(['viewBox', 'width', 'height', 'fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'x1', 'y1', 'x2', 'y2', 'points', 'd', 'aria-hidden']);

/**
 * A weather ear's icon goes into the page as markup, so it is checked
 * first: one <svg> of plain shapes, known attributes, values of letters,
 * digits, spaces and # . , - only. No script, style, link or text.
 */
export function inkSvg(source: string, file: string): string {
  const text = source.replace(/\r\n/g, '\n').trim();
  if (!/^<svg[\s>]/.test(text) || !text.endsWith('</svg>')) throw new Error(`${file}: an icon is one <svg> element`);
  if (text.replace(/<[^<>]*>/g, '').trim()) throw new Error(`${file}: an icon holds shapes only, no text`);
  for (const tag of text.match(/<[^<>]*>/g) ?? []) {
    const m = /^<(\/?)([a-zA-Z]+)((?:\s+[a-zA-Z0-9-]+="[^"]*")*)\s*\/?>$/.exec(tag);
    if (!m || !SVG_TAGS.has(m[2])) throw new Error(`${file}: an icon cannot hold ${tag}`);
    if (m[1] && m[3]) throw new Error(`${file}: an icon cannot hold ${tag}`);
    for (const a of m[3].matchAll(/([a-zA-Z0-9-]+)="([^"]*)"/g)) {
      if (!SVG_ATTRS.has(a[1]) || !/^[#\w .,-]*$/.test(a[2])) throw new Error(`${file}: an icon cannot carry ${a[0]}`);
    }
  }
  return text.replace(/\s*\n\s*/g, '');
}

/** The weather box from issue.md's front matter (an issue's or a monthly's), its icon checked; null when it names no place. */
function weatherOf(meta: Record<string, unknown>, dir: string, file: string, stamp: string[]): Weather | null {
  const place = opt(meta, 'weatherPlace');
  if (!place) return null;
  const iconName = opt(meta, 'weatherIcon');
  let icon: string | null = null;
  if (iconName) {
    if (!/^[a-z0-9][a-z0-9._-]*\.svg$/i.test(iconName)) throw new Error(`${file}: weatherIcon must be a plain .svg file name`);
    const svgFile = path.join(dir, iconName);
    if (!existsSync(svgFile)) throw new Error(`${file}: weatherIcon ${iconName} is not in the issue folder`);
    stamp.push(`${svgFile}:${statSync(svgFile).mtimeMs}`);
    icon = inkSvg(readFileSync(svgFile, 'utf8'), svgFile);
  }
  return { place, reading: need(meta, 'weatherReading', file), note: opt(meta, 'weatherNote'), icon };
}

/** issue.md's body: the Sources foot (a `## ` heading and `- ` lines). */
function parseSources(body: string, file: string): { head: string | null; items: { html: string; text: string }[] } {
  let head: string | null = null;
  const items: { html: string; text: string }[] = [];
  for (const raw of body.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('## ') && head === null && !items.length) head = line.slice(3).trim();
    else if (line.startsWith('- ')) items.push({ html: inlineHtml(line.slice(2).trim()), text: inlineText(line.slice(2).trim()) });
    else throw new Error(`${file}: after the front matter come the sources: one "## " heading, then "- " lines`);
  }
  return { head, items };
}

export function loadWeeklyContent(lang: (typeof WEEKLY_LANGS)[number] = 'en'): WeeklyContent {
  const dir = weeklyDir(lang);
  const issues: Issue[] = [];
  const stamp: string[] = [];
  const folders = existsSync(dir) ? readdirSync(dir).filter((d) => /^\d{3}$/.test(d)).sort() : [];
  for (const folder of folders) {
    const idir = path.join(dir, folder);
    const number = Number(folder);
    const ifile = path.join(idir, 'issue.md');
    const { meta, body } = frontMatter(readFileSync(ifile, 'utf8'), ifile);
    stamp.push(`${ifile}:${statSync(ifile).mtimeMs}`);
    const week = need(meta, 'week', ifile);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(week)) throw new Error(`${ifile}: week is YYYY-MM-DD`);
    const stories = readdirSync(idir)
      .filter((f) => f.endsWith('.md') && f !== 'issue.md')
      .sort()
      .map((f) => {
        const sf = path.join(idir, f);
        stamp.push(`${sf}:${statSync(sf).mtimeMs}`);
        return parseStory(readFileSync(sf, 'utf8'), sf, number);
      });
    const storyBySlug = new Map(stories.map((s) => [s.slug, s]));
    const leadSlug = need(meta, 'lead', ifile);
    const lead = storyBySlug.get(leadSlug);
    if (!lead) throw new Error(`${ifile}: lead "${leadSlug}" is not a story in this issue`);
    lead.place = 'lead';
    lead.hasPage = true;
    const weather = weatherOf(meta, idir, ifile, stamp);
    const sources = parseSources(body, ifile);
    const by = (p: WeeklyPlace) => stories.filter((s) => s !== lead && s.place === p).sort((a, b) => a.order - b.order || a.slug.localeCompare(b.slug));
    issues.push({
      number,
      volume: need(meta, 'volume', ifile),
      week,
      banner: need(meta, 'banner', ifile),
      bannerDeck: need(meta, 'bannerDeck', ifile),
      // Every issue fills its ears: the weather, or else the forecast.
      forecast: weather ? (opt(meta, 'forecast') ?? '') : need(meta, 'forecast', ifile),
      late: Array.isArray(meta.late) ? (meta.late as string[]) : [],
      weather,
      tagline: opt(meta, 'tagline'),
      price: opt(meta, 'price'),
      note: opt(meta, 'note'),
      formerly: formerlyOf(meta.formerly, ifile),
      lead,
      front: by('front'),
      briefs: by('brief'),
      fold: by('fold'),
      notices: by('notice'),
      shorts: by('short'),
      takeaways: by('takeaway'),
      leaders: by('leader'),
      sourcesHead: sources.head,
      sources: sources.items,
      storyBySlug,
      dir: idir,
    });
  }
  issues.sort((a, b) => a.number - b.number);
  const monthlies = loadMonthlies(path.join(dir, 'monthly'), issues, stamp);
  return { issues, issueByNumber: new Map(issues.map((i) => [i.number, i])), latest: issues[issues.length - 1] ?? null, stamp: stamp.join('|'), monthlies };
}

/** One part of a monthly: paragraphs, `- [tag] text` rows, `@ <n> ` digest entries, `## ` subheads, `> ` pulls and `:: ` boxes. */
export function parseMonthlySection(source: string, file: string): MonthlySection {
  const part = path.basename(file, '.md') as MonthlyPart;
  if (!MONTHLY_PARTS.includes(part)) throw new Error(`${file}: a monthly's parts are ${MONTHLY_PARTS.join(', ')}`);
  const { meta, body } = frontMatter(source, file);
  const blocks: MonthlyBlock[] = [];
  for (const para of body.split(/\n\s*\n/)) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.every((l) => l.startsWith('- '))) {
      for (const l of lines) {
        const m = /^- \[([^\]]+)\]\s+(.+)$/.exec(l);
        if (!m) throw new Error(`${file}: a row is "- [tag] text"`);
        blocks.push({ kind: 'row', tag: m[1].trim(), html: inlineHtml(m[2]), text: inlineText(m[2]) });
      }
      continue;
    }
    const t = lines.join(' ');
    const entry = /^@ (\d{1,4}) (.+)$/.exec(t);
    if (entry) blocks.push({ kind: 'entry', edition: Number(entry[1]), html: inlineHtml(entry[2]), text: inlineText(entry[2]) });
    else if (t.startsWith('## ')) blocks.push({ kind: 'sub', text: t.slice(3).trim() });
    else if (t.startsWith(':: ')) blocks.push({ kind: 'why', html: inlineHtml(t.slice(3).trim()), text: inlineText(t.slice(3).trim()) });
    else if (t.startsWith('> ')) blocks.push({ kind: 'pull', html: inlineHtml(t.slice(2).trim()), text: inlineText(t.slice(2).trim()) });
    else blocks.push({ kind: 'p', html: inlineHtml(t), text: inlineText(t) });
  }
  if (!blocks.length) throw new Error(`${file}: a part needs something in it`);
  return { part, title: need(meta, 'title', file), section: need(meta, 'section', file), deck: opt(meta, 'deck'), blocks, file };
}

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;

function loadMonthlies(mdir: string, issues: Issue[], stamp: string[]): Monthly[] {
  if (!existsSync(mdir)) return [];
  const out: Monthly[] = [];
  for (const folder of readdirSync(mdir).sort()) {
    const dir = path.join(mdir, folder);
    if (!statSync(dir).isDirectory()) continue;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(folder)) throw new Error(`${dir}: a monthly's folder is its month, YYYY-MM`);
    const ifile = path.join(dir, 'issue.md');
    const { meta, body } = frontMatter(readFileSync(ifile, 'utf8'), ifile);
    stamp.push(`${ifile}:${statSync(ifile).mtimeMs}`);
    const sections = MONTHLY_PARTS.map((part) => {
      const f = path.join(dir, `${part}.md`);
      if (!existsSync(f)) throw new Error(`${dir}: a monthly needs ${part}.md`);
      stamp.push(`${f}:${statSync(f).mtimeMs}`);
      return parseMonthlySection(readFileSync(f, 'utf8'), f);
    });
    const extra = readdirSync(dir).filter((f) => f.endsWith('.md') && f !== 'issue.md' && !MONTHLY_PARTS.includes(path.basename(f, '.md') as MonthlyPart));
    if (extra.length) throw new Error(`${dir}: ${extra.join(', ')} is not a part of a monthly`);
    const sources = parseSources(body, ifile);
    const banner = need(meta, 'banner', ifile);
    const bannerDeck = need(meta, 'bannerDeck', ifile);
    const ofMonth = issues.filter((i) => i.week.startsWith(`${folder}-`));
    const words =
      wordsIn(`${banner} ${bannerDeck}`) +
      sections.reduce((n, sec) => n + wordsIn([sec.section, sec.title, sec.deck ?? '', ...sec.blocks.map((b) => ('tag' in b ? `${b.tag} ${b.text}` : b.text))].join(' ')), 0);
    out.push({
      month: folder,
      banner,
      bannerDeck,
      weather: weatherOf(meta, dir, ifile, stamp),
      note: opt(meta, 'note'),
      sections,
      sourcesHead: sources.head,
      sources: sources.items,
      after: ofMonth.length ? ofMonth[ofMonth.length - 1].number : null,
      words,
      dir,
    });
  }
  return out;
}

/** Problems an edit can introduce; the tests and the Housekeeping check require none. */
export function checkWeeklyContent(c: WeeklyContent): string[] {
  const problems: string[] = [];
  c.issues.forEach((issue, i) => {
    if (issue.number !== i + 1) problems.push(`issue ${issue.number}: issues are numbered 001, 002, … without gaps`);
    if (issue.weather && !issue.sources.length) problems.push(`issue ${issue.number}: a weather reading needs its source in the issue's sources`);
    if (issue.formerly.includes(issue.number)) problems.push(`issue ${issue.number}: formerly names its own number`);
    // Opinion is kept apart from the news: said in its kicker, tied to what it answers, never dressed as a news story.
    if (issue.leaders.length > 1) problems.push(`issue ${issue.number}: one leader to an issue`);
    for (const s of new Set(issue.leaders)) {
      if (!/\bopinion\b/i.test(s.section)) problems.push(`${s.file}: a leader is opinion and its section must say so`);
      if (!s.blocks.some((b) => b.kind !== 'sub' && /<a href="/.test(b.html))) problems.push(`${s.file}: a leader links what it answers`);
      if (s.blocks.some((b) => b.kind === 'why')) problems.push(`${s.file}: a leader is not news and carries no "Why it matters"`);
    }
    for (const s of issue.storyBySlug.values()) {
      if (s.image && !existsSync(path.join(issue.dir, s.image))) problems.push(`${s.file}: image ${s.image} is not in the issue folder`);
      if ((s.place === 'front' || s.place === 'fold') && !s.summary) problems.push(`${s.file}: a ${s.place} story needs a summary for the front page`);
      if (s.link && !/^(https:\/\/|\/)/.test(s.link)) problems.push(`${s.file}: link must be https:// or a site path`);
    }
  });
  for (const m of c.monthlies ?? []) {
    const ofMonth = c.issues.filter((i) => i.week.startsWith(`${m.month}-`));
    if (m.after === null) problems.push(`monthly ${m.month}: no weekly is dated in its month, so it has nowhere to stand`);
    if (m.weather && !m.sources.length) problems.push(`monthly ${m.month}: a weather reading needs its source in the monthly's sources`);
    const digest = m.sections.find((x) => x.part === 'digest')!;
    const entries = digest.blocks.flatMap((b) => (b.kind === 'entry' ? [b.edition] : []));
    for (const n of entries) {
      if (!ofMonth.some((i) => i.number === n)) problems.push(`monthly ${m.month}: the digest names Edition ${n}, which is not a weekly of its month`);
    }
    for (const i of ofMonth) if (!entries.includes(i.number)) problems.push(`monthly ${m.month}: the digest leaves out Edition ${i.number}`);
    if (new Set(entries).size !== entries.length) problems.push(`monthly ${m.month}: the digest names an edition twice`);
    const takeaways = m.sections.find((x) => x.part === 'takeaways')!;
    if (takeaways.blocks.length !== 3 || takeaways.blocks.some((b) => b.kind !== 'p')) problems.push(`monthly ${m.month}: exactly three takeaways, one paragraph each`);
  }
  return problems;
}

let cache: { content: WeeklyContent; checkedAt: number } | null = null;

export function getWeeklyContent(): WeeklyContent {
  if (cache && (process.env.NODE_ENV === 'production' || Date.now() - cache.checkedAt < 2000)) return cache.content;
  const fresh = loadWeeklyContent();
  if (!cache || cache.content.stamp !== fresh.stamp) cache = { content: fresh, checkedAt: Date.now() };
  else cache.checkedAt = Date.now();
  return cache.content;
}
