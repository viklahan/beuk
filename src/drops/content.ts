import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { inlineHtml, inlineText } from '../help/content.js';
import { repoRoot } from '../warmth/pages.js';
import { frontMatter } from '../weekly/content.js';

/**
 * The Bodega (V, 2026-12-14; at beuk.studio/bodega since 2026-12-15): small
 * surprises for writers, released at no fixed time — a writing prompt or a
 * free download to keep. Each one is a drop. Like the Weekly and Bowmarket, the
 * files ARE the content:
 *
 *   content/drops/en/<NNN>/drop.md     one drop, numbered from 001 without gaps
 *   content/drops/en/<NNN>/<file>      its picture and its download, beside it
 *
 * Front matter: number (the folder's own), kind (prompt | giveaway), title,
 * deck (the one line that says what you get), date (YYYY-MM-DD, the day it
 * appears), button (the label on the one main button); optional closes
 * (YYYY-MM-DD, the last day a giveaway can be taken), picture + pictureAlt
 * (both or neither), small (a giveaway's small print, one line). A giveaway
 * names its download in file; a prompt's button opens the studio.
 *
 * Optional, from the drops plan's "keeping each drop new" (V, 2026-12-15):
 * twist and reward, each one key from DROP_TWISTS and DROP_REWARDS, shown on
 * the drop's page; and aiMade, the AI tool that made its picture or download
 * (for example Gemini). An AI-made drop is labelled "Made with AI (<tool>)",
 * needs marksChecked: yes (every picture opened at full size, none with a
 * visible mark), names its download with "made-with-ai" in the file name, and
 * never calls itself exclusive, original art or yours alone.
 *
 * A drop dated in the future is not shown or served until its day (UTC), so
 * drops can be written ahead and appear at odd times. Activities and
 * contests come in a later slice and are refused here for now.
 *
 * Optional what (V, 2026-12-16: "what is Lost Property Office?"): one plain
 * line under the title that says what the drop is, so nobody has to guess
 * from its name. The desk asks every new drop for one.
 *
 * The body is an article (V, 2026-12-16: "prepare a scenario, a story, it
 * needs to be an article"). It opens with its lede, the paragraphs before the
 * first heading: the scene that pulls a reader in. Then come one to six
 * sections under headings the writer chooses, and `## Your turn`, where the
 * reader is handed the drop: the prompt card or what the giveaway holds,
 * then one to five numbered steps. Sections may follow Your turn too. Each
 * part holds paragraphs, `> ` quotes, `- ` lists and at most one `>> ` pull
 * quote (a line of the article's own, set large). Raw HTML is always escaped.
 */

export const DROPS_LANGS = ['en'] as const;
export const DROP_KINDS = ['prompt', 'giveaway'] as const;
export type DropKind = (typeof DROP_KINDS)[number];

/** The twists a drop can carry, keyed as drop.md names them, with the words its page shows. */
export const DROP_TWISTS = {
  'word-limit': 'A word limit or a banned word',
  'genre-swap': 'A genre swap',
  'second-half': 'A second half that unlocks later',
  'carried-over': 'An object carried over from an earlier drop',
  season: 'A season or a date writers care about',
  'one-form': 'Only dialogue, or only one sentence',
  villain: 'Told from the villain’s side',
  untitled: 'No title until it is opened',
} as const;
export type DropTwist = keyof typeof DROP_TWISTS;
/** What a writer takes away, keyed as drop.md names it, with the words its page shows. */
export const DROP_REWARDS = {
  keepsake: 'A keepsake (a theme, frame or ornaments)',
  template: 'A template',
  'name-pack': 'A name or place pack',
  'early-look': 'An early look at a feature',
  'shelf-mark': 'A mark on your shelf',
  fun: 'Nothing but the fun of it',
} as const;
export type DropReward = keyof typeof DROP_REWARDS;
/** Words an AI-made drop never uses about itself: nobody owns AI pictures outright, and others can make the same ones. */
export const AI_NEVER_SAYS = ['exclusive', 'original art', 'yours alone', 'one of a kind'] as const;
const AI_TOOL = /^[A-Za-z0-9][A-Za-z0-9 .-]{0,29}$/;

export type DropBlock =
  | { kind: 'p'; html: string; text: string }
  | { kind: 'quote'; html: string; text: string }
  | { kind: 'pull'; html: string; text: string }
  | { kind: 'list'; items: { html: string; text: string }[] };

/** One part of a drop's article under its own heading. */
export interface DropSection {
  heading: string;
  blocks: DropBlock[];
}

export interface Drop {
  number: number;
  kind: DropKind;
  title: string;
  deck: string;
  /** YYYY-MM-DD: the day it appears. */
  date: string;
  /** YYYY-MM-DD: the last day it can be taken, or null when it stays open. */
  closes: string | null;
  button: string;
  /** One plain line under the title: what this drop is. */
  what: string | null;
  picture: string | null;
  pictureAlt: string | null;
  /** A giveaway's download, a file in the drop's folder. */
  file: string | null;
  small: string | null;
  twist: DropTwist | null;
  reward: DropReward | null;
  /** The AI tool that made the drop's picture or download, or null when a person made them. */
  aiMade: string | null;
  /** The opening, before the first heading: the scene. */
  lede: DropBlock[];
  /** The article's sections before Your turn, in order. */
  before: DropSection[];
  /** Your turn: the prompt card or what the giveaway holds, then the steps. */
  turn: DropBlock[];
  steps: { html: string; text: string }[];
  /** Sections after Your turn, if any. */
  after: DropSection[];
  dir: string;
  source: string;
}

export interface DropsContent {
  /** Every drop on disk, newest number first, released or not. */
  all: Drop[];
  dir: string;
  stamp: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SAFE_PICTURE = /^[a-z0-9][a-z0-9._-]*\.(jpg|jpeg|png|webp)$/i;
/** What a giveaway may hand out: files a writer opens, never anything that runs. */
export const DOWNLOAD_TYPES: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.epub': 'application/epub+zip',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.zip': 'application/zip',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
};
export const SAFE_FILE = /^[a-z0-9][a-z0-9._-]*$/i;

export function dropsDir(lang: (typeof DROPS_LANGS)[number] = 'en'): string {
  return path.join(repoRoot(), 'content', 'drops', lang);
}

const str = (meta: Record<string, unknown>, key: string): string | null => {
  const v = meta[key];
  if (typeof v === 'number') return String(v);
  return typeof v === 'string' && v.trim() ? v.trim() : null;
};
const need = (meta: Record<string, unknown>, key: string, file: string): string => {
  const v = str(meta, key);
  if (!v) throw new Error(`${file}: front matter needs "${key}"`);
  return v;
};
const realDate = (d: string) => DATE_RE.test(d) && new Date(`${d}T00:00:00Z`).toISOString().slice(0, 10) === d;

function blocksOf(md: string, file: string, where: string): DropBlock[] {
  const out: DropBlock[] = [];
  for (const para of md.split(/\n\s*\n/)) {
    const lines = para.split('\n').map((l) => l.trim()).filter(Boolean);
    if (!lines.length) continue;
    if (lines.every((l) => l.startsWith('- '))) {
      out.push({ kind: 'list', items: lines.map((l) => ({ html: inlineHtml(l.slice(2).trim()), text: inlineText(l.slice(2).trim()) })) });
      continue;
    }
    if (lines.some((l) => l.startsWith('- '))) throw new Error(`${file}: in ${where}, a list stands alone, with an empty line before and after it`);
    const t = lines.join(' ');
    if (t.startsWith('#')) throw new Error(`${file}: in ${where}, "${t.slice(0, 40)}": a section heading is "## " and the heading's words`);
    if (/^\d+\.\s/.test(t)) throw new Error(`${file}: in ${where}, a numbered list belongs at the end of "## ${TURN}"`);
    if (t.startsWith('>> ')) {
      if (out.some((b) => b.kind === 'pull')) throw new Error(`${file}: ${where} has more than one pull quote (">> ")`);
      out.push({ kind: 'pull', html: inlineHtml(t.slice(3).trim()), text: inlineText(t.slice(3).trim()) });
    } else if (t.startsWith('> ')) out.push({ kind: 'quote', html: inlineHtml(t.slice(2).trim()), text: inlineText(t.slice(2).trim()) });
    else out.push({ kind: 'p', html: inlineHtml(t), text: inlineText(t) });
  }
  return out;
}

/** The one heading every drop has: where the reader is handed the drop. */
export const TURN = 'Your turn';
/** The most steps Your turn holds, and the most sections the article has besides it. */
export const MAX_STEPS = 5;
export const MAX_SECTIONS = 6;

/** `dir` is the drop's own folder (its name is the number, 001). */
export function parseDrop(source: string, file: string, dir: string): Drop {
  const { meta, body } = frontMatter(source, file);
  const number = meta.number;
  if (typeof number !== 'number' || !Number.isInteger(number) || number < 1) throw new Error(`${file}: number is a whole number from 1`);
  const folder = path.basename(dir);
  if (folder !== String(number).padStart(3, '0')) throw new Error(`${file}: drop ${number} belongs in a folder named ${String(number).padStart(3, '0')}`);
  const kind = need(meta, 'kind', file);
  if (kind === 'activity' || kind === 'contest') throw new Error(`${file}: ${kind} drops come in a later slice; this one takes prompt or giveaway`);
  if (!(DROP_KINDS as readonly string[]).includes(kind)) throw new Error(`${file}: kind is prompt or giveaway`);
  const date = need(meta, 'date', file);
  if (!realDate(date)) throw new Error(`${file}: date is a day like 2026-12-18`);
  const closes = str(meta, 'closes');
  if (closes && !realDate(closes)) throw new Error(`${file}: closes is a day like 2026-12-31`);
  if (closes && closes < date) throw new Error(`${file}: a drop cannot close before it appears`);
  const picture = str(meta, 'picture');
  const pictureAlt = str(meta, 'pictureAlt');
  if (picture && !SAFE_PICTURE.test(picture)) throw new Error(`${file}: picture "${picture}" must be a plain .jpg/.png/.webp file name`);
  if (!!picture !== !!pictureAlt) throw new Error(`${file}: picture and pictureAlt go together`);
  const dl = str(meta, 'file');
  if (dl && (!SAFE_FILE.test(dl) || !DOWNLOAD_TYPES[path.extname(dl).toLowerCase()]))
    throw new Error(`${file}: file "${dl}" must be a plain file name ending in ${Object.keys(DOWNLOAD_TYPES).join(', ')}`);
  if (kind === 'giveaway' && !dl) throw new Error(`${file}: a giveaway names its download in file`);
  if (kind === 'prompt' && dl) throw new Error(`${file}: only a giveaway has a file`);
  const small = str(meta, 'small');
  if (small && kind !== 'giveaway') throw new Error(`${file}: only a giveaway has small print`);

  const text = body.replace(/\r\n/g, '\n');
  const heads = [...text.matchAll(/^## (.+)$/gm)];
  const lede = blocksOf(text.slice(0, heads[0]?.index ?? text.length), file, 'the opening');
  if (!lede.some((b) => b.kind === 'p')) throw new Error(`${file}: the article opens with at least one paragraph before its first heading: the scene`);
  const sections = heads.map((h, i) => ({ heading: h[1].trim(), md: text.slice(h.index! + h[0].length, heads[i + 1]?.index ?? text.length) }));
  const at = sections.findIndex((x) => x.heading === TURN);
  if (at < 0) throw new Error(`${file}: a drop needs "## ${TURN}", where the reader is handed the drop`);
  if (sections.filter((x) => x.heading === TURN).length > 1) throw new Error(`${file}: "## ${TURN}" comes twice`);
  if (at === 0) throw new Error(`${file}: the article has at least one section before "## ${TURN}"`);
  if (sections.length - 1 > MAX_SECTIONS) throw new Error(`${file}: the article has at most ${MAX_SECTIONS} sections besides "## ${TURN}"`);
  const section = (x: { heading: string; md: string }): DropSection => {
    if (x.heading.length > 80) throw new Error(`${file}: the heading "${x.heading.slice(0, 40)}…" is longer than 80 characters`);
    const b = blocksOf(x.md, file, `"## ${x.heading}"`);
    if (!b.length) throw new Error(`${file}: "## ${x.heading}" is empty`);
    return { heading: x.heading, blocks: b };
  };
  const before = sections.slice(0, at).map(section);
  const after = sections.slice(at + 1).map(section);
  // Your turn: blocks, then the numbered steps as its last lines
  const turnLines = sections[at].md.split('\n');
  const first = turnLines.findIndex((l) => /^\s*\d+\.\s/.test(l));
  if (first < 0) throw new Error(`${file}: "## ${TURN}" ends with its steps, a numbered list (1. 2. 3.)`);
  const turn = blocksOf(turnLines.slice(0, first).join('\n'), file, `"## ${TURN}"`);
  const steps = turnLines
    .slice(first)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l, i) => {
      const m = /^(\d+)\.\s+(.+)$/.exec(l);
      if (!m || Number(m[1]) !== i + 1) throw new Error(`${file}: "## ${TURN}" ends with its steps, a numbered list (1. 2. 3.), and nothing after them`);
      return { html: inlineHtml(m[2]), text: inlineText(m[2]) };
    });
  if (steps.length > MAX_STEPS) throw new Error(`${file}: "## ${TURN}" has one to five steps`);
  const what = str(meta, 'what');
  if (what && what.length > 200) throw new Error(`${file}: what is one line of 200 characters at most`);

  const twist = str(meta, 'twist');
  if (twist && !Object.hasOwn(DROP_TWISTS, twist)) throw new Error(`${file}: twist is one of ${Object.keys(DROP_TWISTS).join(', ')}`);
  const reward = str(meta, 'reward');
  if (reward && !Object.hasOwn(DROP_REWARDS, reward)) throw new Error(`${file}: reward is one of ${Object.keys(DROP_REWARDS).join(', ')}`);
  const aiMade = str(meta, 'aiMade');
  const marksChecked = str(meta, 'marksChecked');
  if (marksChecked && marksChecked !== 'yes') throw new Error(`${file}: marksChecked is yes, or left out`);
  if (aiMade) {
    if (!AI_TOOL.test(aiMade)) throw new Error(`${file}: aiMade names the AI tool in a few plain words, like Gemini`);
    if (!picture && !dl) throw new Error(`${file}: aiMade labels the drop's picture or download, and it has neither`);
    if (marksChecked !== 'yes') throw new Error(`${file}: an AI-made drop needs marksChecked: yes, once every picture has been opened at full size and none shows a visible mark`);
    if (dl && !dl.toLowerCase().includes('made-with-ai')) throw new Error(`${file}: an AI-made download says so in its name, like ${path.basename(dl, path.extname(dl))}-made-with-ai${path.extname(dl)}`);
    const words = [str(meta, 'title'), str(meta, 'deck'), small, what, ...[...before, ...after].map((x) => x.heading), ...[...lede, ...turn, ...[...before, ...after].flatMap((x) => x.blocks)].flatMap((b) => (b.kind === 'list' ? b.items.map((i) => i.text) : [b.text])), ...steps.map((x) => x.text)]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const said = AI_NEVER_SAYS.find((w) => words.includes(w));
    if (said) throw new Error(`${file}: an AI-made drop never calls itself "${said}"`);
  } else if (marksChecked) throw new Error(`${file}: marksChecked goes with aiMade`);

  return {
    number,
    kind: kind as DropKind,
    title: need(meta, 'title', file),
    deck: need(meta, 'deck', file),
    date,
    closes,
    button: need(meta, 'button', file),
    what,
    picture,
    pictureAlt,
    file: dl,
    small,
    twist: twist as DropTwist | null,
    reward: reward as DropReward | null,
    aiMade,
    lede,
    before,
    turn,
    steps,
    after,
    dir,
    source: file,
  };
}

export function loadDropsContent(dir: string = dropsDir()): DropsContent {
  const stamp: string[] = [];
  const folders = existsSync(dir) ? readdirSync(dir).filter((f) => /^\d{3}$/.test(f) && statSync(path.join(dir, f)).isDirectory()) : [];
  const all = folders.map((f) => {
    const file = path.join(dir, f, 'drop.md');
    if (!existsSync(file)) throw new Error(`${path.join(dir, f)}: the folder has no drop.md`);
    stamp.push(`${file}:${statSync(file).mtimeMs}`);
    return parseDrop(readFileSync(file, 'utf8'), file, path.join(dir, f));
  });
  all.sort((a, b) => b.number - a.number);
  return { all, dir, stamp: stamp.sort().join('|') };
}

/** Today as YYYY-MM-DD in UTC: the day a drop appears and the day it closes are UTC days. */
export const today = (now: Date = new Date()): string => now.toISOString().slice(0, 10);

/** The drops a visitor can see today, newest first. */
export function released(c: DropsContent, now: Date = new Date()): Drop[] {
  const d = today(now);
  return c.all.filter((x) => x.date <= d);
}
export function isOpen(drop: Drop, now: Date = new Date()): boolean {
  return !drop.closes || today(now) <= drop.closes;
}
export function findDrop(c: DropsContent, n: number, now: Date = new Date()): Drop | null {
  return released(c, now).find((x) => x.number === n) ?? null;
}

/** Problems an edit can introduce; the tests and the Housekeeping check require none. */
export function checkDropsContent(c: DropsContent): string[] {
  const problems: string[] = [];
  const numbers = c.all.map((x) => x.number).sort((a, b) => a - b);
  numbers.forEach((n, i) => {
    if (n !== i + 1) problems.push(`drops are numbered from 1 without gaps; found ${numbers.join(', ')}`);
  });
  for (const d of c.all) {
    for (const f of [d.picture, d.file].filter((x): x is string => !!x))
      if (!existsSync(path.join(d.dir, f))) problems.push(`${d.source}: ${f} is not in the drop's folder`);
  }
  const byDate = [...c.all].sort((a, b) => a.number - b.number);
  for (let i = 1; i < byDate.length; i++)
    if (byDate[i].date < byDate[i - 1].date) problems.push(`${byDate[i].source}: drop ${byDate[i].number} is dated before drop ${byDate[i - 1].number}`);
  return [...new Set(problems)];
}

let cache: { content: DropsContent; checkedAt: number } | null = null;

export function getDropsContent(): DropsContent {
  if (cache && (process.env.NODE_ENV === 'production' || Date.now() - cache.checkedAt < 2000)) return cache.content;
  const fresh = loadDropsContent();
  if (!cache || cache.content.stamp !== fresh.stamp) cache = { content: fresh, checkedAt: Date.now() };
  else cache.checkedAt = Date.now();
  return cache.content;
}
