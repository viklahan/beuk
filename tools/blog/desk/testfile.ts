/* What publishing writes into tests/blog.test.ts and tools/blog/corrections.json (tools/blogeditor.spec 5.2 and
   5.3), on the files as they are on main. Every place a post has to be entered is found by its own words, and
   what it holds is checked against main's articles first. A place that is not where it is looked for, or that
   does not hold what main's articles say, stops the publish with its name: nothing is written by guess. */
import type { BlogContent, BlogPost } from '../../../src/blog/content.js';
import { quotesPrices } from '../../../src/blog/render.js';

export interface Publishing {
  /** The article as it will be published: its dated folder's date and slug. */
  post: BlogPost;
  /** An edit: the live post it replaces. A new article: null. */
  was: BlogPost | null;
  /** The published posts as they are on main (an edit's live post among them). */
  blog: BlogContent;
  /** The day of the publish (YYYY-MM-DD), for the dated lines. */
  today: string;
}
export type Written = { test: string; corrections: string | null } | { refused: string[] };

/** The test file is not in the shape publishing knows: said with the place's name. */
class Shape extends Error {}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A string as the test file writes one: in single quotes, or in double quotes when it holds an apostrophe. */
export const lit = (s: string) => {
  const t = s.replace(/\\/g, '\\\\');
  return s.includes("'") && !s.includes('"') ? `"${t}"` : `'${t.replace(/'/g, "\\'")}'`;
};
interface Str {
  value: string;
  start: number;
  end: number;
}
/** The string literals in a piece of the test file (its data tables), in either quote; // comments skipped. */
export function strings(src: string): Str[] {
  const out: Str[] = [];
  const escapes: Record<string, string> = { n: '\n', t: '\t' };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '/' && src[i + 1] === '/') {
      const nl = src.indexOf('\n', i);
      if (nl < 0) break;
      i = nl;
    } else if (c === "'" || c === '"') {
      let j = i + 1;
      let value = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') {
          value += escapes[src[j + 1]] ?? src[j + 1];
          j += 2;
        } else value += src[j++];
      }
      out.push({ value, start: i, end: j + 1 });
      i = j;
    }
  }
  return out;
}
const values = (src: string) => strings(src).map((s) => s.value);

const articleOf = (p: BlogPost) => {
  const at = p.body.indexOf('<section class="sources">');
  return at < 0 ? p.body : p.body.slice(0, at);
};
/** The note marks the article keeps, counted as the test counts them. */
export const marksOf = (p: BlogPost) => [...articleOf(p).matchAll(/<a href="#(s\d+)">([\s\S]*?)<\/a>/g)].length;
/** The loader's order: newest first, two on one day by address. */
export const newestFirst = (posts: BlogPost[]) => [...posts].sort((a, b) => (a.date === b.date ? a.slug.localeCompare(b.slug) : a.date < b.date ? 1 : -1));
export const nextDay = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const dayMonth = (d: string) => `${Number(d.slice(8, 10))} ${MONTHS[Number(d.slice(5, 7)) - 1]}`;

const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen',
  'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
/** A number in words, as the test names its articles ("twenty-six"); below a thousand. */
export function numberWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : '');
  return `${ONES[Math.floor(n / 100)]} hundred${n % 100 ? ` and ${numberWords(n % 100)}` : ''}`;
}

/** The text between `open` (which must occur once) and the first `close` after it. */
function region(text: string, open: string, close: string, what: string): { from: number; to: number } {
  const at = text.indexOf(open);
  if (at < 0 || text.indexOf(open, at + 1) >= 0) throw new Shape(`tests/blog.test.ts has no ${what} where publishing enters a post (looked for “${open.trim()}”)`);
  const from = at + open.length;
  const to = text.indexOf(close, from);
  if (to < 0) throw new Shape(`tests/blog.test.ts: the ${what} does not end with “${close.trim()}”`);
  return { from, to };
}
const within = (text: string, r: { from: number; to: number }, change: (part: string) => string) => text.slice(0, r.from) + change(text.slice(r.from, r.to)) + text.slice(r.to);
/** The one match of `re` in the text, or the place's name said. */
function one(text: string, re: RegExp, what: string): RegExpExecArray {
  const all = [...text.matchAll(new RegExp(re.source, `${re.flags.replace('g', '')}g`))];
  if (all.length !== 1) throw new Shape(`tests/blog.test.ts has no ${what} where publishing enters a post`);
  return all[0] as RegExpExecArray;
}

/** A string put into a list of strings: before `before` (on a line of its own when `before` starts its line), or last. */
function putIn(list: string, item: string, before: string | null, ownLine: boolean): string {
  const all = strings(list);
  if (before !== null) {
    const s = all.find((x) => x.value === before);
    if (!s) throw new Shape(`tests/blog.test.ts: ${before} is not in the list where it was looked for`);
    const lineStart = list.lastIndexOf('\n', s.start - 1) + 1;
    if (ownLine && !list.slice(lineStart, s.start).trim()) return `${list.slice(0, s.start)}${lit(item)},\n${list.slice(lineStart)}`;
    return `${list.slice(0, s.start)}${lit(item)}, ${list.slice(s.start)}`;
  }
  const last = all.pop();
  if (!last) return `${lit(item)}${list}`;
  if (list[last.end] === ',') {
    if (ownLine) {
      const lineStart = list.lastIndexOf('\n', last.start - 1) + 1;
      const lineEnd = list.indexOf('\n', last.end);
      const indent = /^[ \t]*/.exec(list.slice(lineStart))![0];
      return lineEnd < 0 ? `${list}\n${indent}${lit(item)},` : `${list.slice(0, lineEnd + 1)}${indent}${lit(item)},\n${list.slice(lineEnd + 1)}`;
    }
    return `${list.slice(0, last.end + 1)} ${lit(item)},${list.slice(last.end + 1)}`;
  }
  return `${list.slice(0, last.end)}, ${lit(item)}${list.slice(last.end)}`;
}
/** A string taken out of a list of strings, with its comma; a line it leaves empty goes too. */
function takeOut(list: string, item: string): string {
  const s = strings(list).find((x) => x.value === item);
  if (!s) return list;
  let at = s.start;
  let end = s.end;
  if (list[end] === ',') {
    end += 1;
    if (list[end] === ' ') end += 1;
  } else {
    const comma = /,\s*$/.exec(list.slice(0, at));
    if (comma) at = comma.index;
  }
  const out = list.slice(0, at) + list.slice(end);
  const lineStart = out.lastIndexOf('\n', at - 1) + 1;
  const lineEnd = out.indexOf('\n', at);
  return lineEnd >= 0 && !out.slice(lineStart, lineEnd).trim() ? out.slice(0, lineStart) + out.slice(lineEnd + 1) : out;
}

// ---------------------------------------------------------------- pictures: where the blog's test finds them

interface Placement {
  placed: Array<[string, number, number, string]>;
  /** [`slug pic-N.jpg`, the words the test finds in the paragraph or the list line before it] */
  afterLine: Array<[string, string]>;
  /** headings of sections that open with a list the picture follows */
  afterList: string[];
  /** [key, heading, the paragraph's words]: a picture after its section's first paragraph (no entry, unless
   *  AFTER_LIST names the heading) */
  firstParagraph: Array<[string, string, string]>;
}

/** Where each picture stands, as tests/blog.test.ts reads it (spec 5.3), or why the test could not name it.
 *  `keep`: the AFTER_LINE words the test has for the post now, kept where they still name the place. */
export function placementOf(post: BlogPost, pagePlaced: boolean, keep: Record<string, string> = {}): Placement | { refused: string[] } {
  const blocks = post.body.split('\n');
  const label = (b: string) => b.startsWith('<p class="label">');
  const para = (b: string) => /^<p[ >]/.test(b) && !label(b);
  const plain = (b: string) => b.replace(/<[^>]+>/g, '');
  const out: Placement = { placed: [], afterLine: [], afterList: [], firstParagraph: [] };
  const refused: string[] = [];
  // the blog's test takes a post's pictures as all described (the page's own) or all illustrations
  const alts = [post.thumbnailAlt, ...post.pictures.map((x) => x.alt)];
  const described = alts.filter((a) => a !== '');
  if (described.length && (described.length !== alts.length || described.some((a) => a.length <= 20))) {
    refused.push('the pictures\' descriptions: the blog\'s test takes a post whose pictures, its cover\'s included, all have a description of more than 20 characters, or none has one');
  } else if (!described.length && (post.thumbnailCaption !== null || post.pictures.some((x) => x.caption !== null))) {
    refused.push('a picture has a caption but no description: the blog\'s test takes captions only on described pictures');
  }
  for (const x of post.pictures) {
    const i = blocks.findIndex((b) => b.includes(`src="${x.file}"`));
    const h = blocks.slice(0, Math.max(0, i)).map((b, k) => [b, k] as const).filter(([b]) => b.startsWith('<h2>')).pop();
    if (i < 0 || !h) {
      refused.push(`${x.file} stands above the first heading: the blog's test finds a picture's section by the heading above it`);
      continue;
    }
    const heading = h[0].replace(/^<h2>|<\/h2>$/g, '');
    out.placed.push([x.file, x.width, x.height, heading]);
    if (pagePlaced) continue;
    const key = `${post.slug} ${x.file}`;
    const prev = blocks[i - 1];
    if (para(prev)) {
      const firstP = blocks.findIndex((b, k) => k > h[1] && para(b));
      const words = plain(prev);
      const kept = keep[key] && words.includes(keep[key]) ? keep[key] : null;
      if (i - 1 === firstP) {
        out.firstParagraph.push([key, heading, kept ?? words]);
        continue;
      }
      // the paragraph's last sentence, if no other block of the article holds it; else the whole paragraph
      const last = words.split(/(?<=[.!?…][”’"]?)\s+/).pop()!.trim();
      const unique = (w: string) => blocks.filter((b) => plain(b).includes(w)).length === 1;
      out.afterLine.push([key, kept ?? (last && unique(last) ? last : words)]);
    } else if (/^<\/[uo]l>$/.test(prev)) {
      const open = blocks.slice(0, i).map((b, k) => [b, k] as const).filter(([b]) => /^<[uo]l[ >]/.test(b)).pop();
      if (!open || open[1] < h[1]) {
        refused.push(`${x.file} follows a list the blog's test cannot find in its section`);
        continue;
      }
      const first = blocks.findIndex((b, k) => k > h[1] && !label(b));
      if (first === open[1] && !blocks.slice(h[1] + 1, i).some(para)) {
        out.afterList.push(heading);
        continue;
      }
      const li = keep[key] && blocks.slice(open[1], i).includes(`<li>${keep[key]}</li>`) ? keep[key]
        : blocks.slice(open[1] + 1, i - 1).map((b) => /^<li>(.*)<\/li>$/.exec(b)?.[1]).filter((w): w is string => !!w).pop();
      if (!li) {
        refused.push(`${x.file} follows a list with no one-line item the blog's test can name`);
        continue;
      }
      out.afterLine.push([key, li]);
    } else {
      const what = !prev ? 'nothing' : /^<h[23]>/.test(prev) ? 'a heading' : label(prev) ? 'a label' : prev.startsWith('<figure') ? 'another picture'
        : prev === '<hr />' ? 'a section break' : 'a table, a quote or a box';
      refused.push(`${x.file} stands right after ${what}: the blog's test can name a picture's place only after a paragraph or a list`);
    }
  }
  return refused.length ? { refused } : out;
}

// ---------------------------------------------------------------- the tables

const PLACED_OPEN = 'const PLACED: Record<string, Array<[string, number, number, string]>> = {\n';
const CAPTIONED_OPEN = 'const CAPTIONED: Record<string, { lead: string | null; captions: string[] }> = {\n';
const TABLE_CLOSE = '\n  };';
/** The list of every article's date, once a writer picks a day off the one-a-day count (D1(b), V 2026-12-07). */
export const DATES_OPEN = '  const DATES: Record<string, string> = {\n';

/** The keys of a table (`'key': …`), as written in it. */
const keysOf = (part: string) => strings(part).filter((s) => part.startsWith(': ', s.end)).map((s) => s.value);

/** An entry of a table (`    'slug': …` to its closing line), as [start, end) in `part`, which starts with "\n"; null when absent. */
function entryAt(part: string, slug: string, closer: string): [number, number] | null {
  const start = part.indexOf(`\n    ${lit(slug)}: `);
  if (start < 0) return null;
  const lineEnd = part.indexOf('\n', start + 1);
  const firstLine = part.slice(start + 1, lineEnd < 0 ? part.length : lineEnd);
  if (/[}\]],$/.test(firstLine)) return [start, lineEnd < 0 ? part.length : lineEnd];
  const end = part.indexOf(`\n${closer}`, start + 1);
  if (end < 0) throw new Shape(`tests/blog.test.ts: the entry for ${slug} does not end with “${closer.trim()}”`);
  return [start, end + 1 + closer.length];
}
/** What a piece of a table says, its layout and comments aside (`str` writes each string; blank them to
 *  compare shapes). */
function canon(src: string, str: (v: string) => string = (v) => JSON.stringify(v)): string {
  const bare = (s: string) => s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, '');
  let out = '';
  let at = 0;
  for (const s of strings(src)) {
    out += bare(src.slice(at, s.start)) + str(s.value);
    at = s.end;
  }
  return out + bare(src.slice(at));
}
/** `entry` (lines) in place of the slug's entry, or last when it has none; null takes the entry out. An entry
 *  that says the same is left as it is; one that differs only in its strings has those swapped in place; the
 *  // lines inside one (its history) stay with it. */
function setEntry(part: string, slug: string, closer: string, entry: string | null): string {
  const p = `\n${part}`;
  const at = entryAt(p, slug, closer);
  if (!at) return entry === null ? part : `${part}\n${entry}`;
  if (entry === null) return (p.slice(0, at[0]) + p.slice(at[1])).slice(1);
  const was = p.slice(at[0] + 1, at[1]);
  if (canon(was) === canon(entry)) return part;
  let now: string;
  if (canon(was, () => '""') === canon(entry, () => '""')) {
    const mine = strings(entry);
    now = '';
    let k = 0;
    for (const [i, s] of strings(was).entries()) {
      now += was.slice(k, s.start) + (s.value === mine[i].value ? was.slice(s.start, s.end) : lit(mine[i].value));
      k = s.end;
    }
    now += was.slice(k);
  } else {
    const comments = was.split('\n').filter((l) => l.trimStart().startsWith('//'));
    const mine = entry.split('\n');
    now = [mine[0], ...comments, ...mine.slice(1)].join('\n');
  }
  return `${p.slice(0, at[0])}\n${now}${p.slice(at[1])}`.slice(1);
}

function placedEntry(slug: string, placed: Placement['placed']): string | null {
  if (!placed.length) return null;
  return [`    ${lit(slug)}: [`, ...placed.map(([f, w, h, head]) => `      [${lit(f)}, ${w}, ${h}, ${lit(head)}],`), '    ],'].join('\n');
}
function captionedEntry(p: BlogPost): string | null {
  if (p.thumbnailAlt === '') return null;
  const lead = p.thumbnailCaption === null ? 'null' : lit(p.thumbnailCaption);
  const caps = p.pictures.filter((x) => x.caption !== null).map((x) => lit(x.caption!));
  if (lead === 'null' && !caps.length) return `    ${lit(p.slug)}: { lead: null, captions: [] },`;
  return [`    ${lit(p.slug)}: {`, `      lead: ${lead},`, `      captions: [${caps.join(',\n        ')}],`, '    },'].join('\n');
}

/** Everything publishing `o.post` writes into the test file, and into corrections.json for an edit. */
export function writeTestEntries(test: string, corrections: string, o: Publishing): Written {
  const { post, was, blog, today } = o;
  const slug = post.slug;
  const refused: string[] = [];
  const main = newestFirst(blog.posts);
  const others = main.filter((p) => p.slug !== slug);
  if (!was) {
    if (blog.bySlug.has(slug)) refused.push(`${slug} is published already: it goes in as an edit`);
  } else if (post.slug !== was.slug || post.date !== was.date) {
    refused.push(`an edit keeps its date and its address: it is ${was.date}-${was.slug}, and stays so`);
  }
  try {
    // the test's own word on the article: does its page place its pictures, and where does AFTER_LINE put them
    const pp = region(test, 'const PAGE_PLACED = new Set([', ']);', 'list PAGE_PLACED');
    const pagePlaced = values(test.slice(pp.from, pp.to)).includes(slug);
    const al = region(test, 'const AFTER_LINE: Record<string, string> = {\n', TABLE_CLOSE, 'table AFTER_LINE');
    const alPart = test.slice(al.from, al.to);
    const alStrings = strings(alPart);
    const keep = Object.fromEntries(alStrings.flatMap((s, k) => (s.value.startsWith(`${slug} `) && alPart.startsWith(': ', s.end) && alStrings[k + 1]
      ? [[s.value, alStrings[k + 1].value]] : [])));
    const places = placementOf(post, pagePlaced, keep);
    if ('refused' in places) refused.push(...places.refused);
    if (refused.length || 'refused' in places) return { refused };

    let t = test;
    if (!was) {
      // 1. SLUGS_NEWEST_FIRST, in its place
      const order = newestFirst([...others, post]).map((p) => p.slug);
      const r = region(t, 'const SLUGS_NEWEST_FIRST = [\n', '];', 'list SLUGS_NEWEST_FIRST');
      if (values(t.slice(r.from, r.to)).join() !== main.map((p) => p.slug).join()) throw new Shape(`tests/blog.test.ts: SLUGS_NEWEST_FIRST does not list main's ${main.length} articles as they are`);
      t = within(t, r, (part) => putIn(part, slug, order[order.indexOf(slug) + 1] ?? null, true));
      // 2. the dates. One a day is a formula counting back from the newest, kept while a new article is the day after
      //    the newest. A day of the writer's choosing (D1(b)) turns it into the list of every article's date, newest
      //    first, which from then on takes each new article in its place.
      const dateLine = `    ${lit(slug)}: '${post.date}',`;
      if (t.includes(DATES_OPEN)) {
        const dr = region(t, DATES_OPEN, TABLE_CLOSE, 'table DATES');
        const listed = strings(t.slice(dr.from, dr.to));
        const pairs = main.flatMap((p) => [p.slug, p.date]);
        if (listed.map((s) => s.value).join() !== pairs.join()) throw new Shape(`tests/blog.test.ts: DATES does not list main's ${main.length} articles and their dates as they are`);
        const next = order[order.indexOf(slug) + 1] ?? null;
        t = within(t, dr, (part) => {
          const lines = part.split('\n');
          const at = next === null ? -1 : lines.findIndex((l) => l.startsWith(`    ${lit(next)}: `));
          lines.splice(at < 0 ? lines.length : at, 0, dateLine);
          return lines.join('\n');
        });
      } else {
        const d = one(t, /const day = \(k: number\) => new Date\(Date\.UTC\((\d{4}), (\d{1,2}), (\d{1,2}) - k\)\)/, 'one-a-day formula');
        const anchor = new Date(Date.UTC(Number(d[1]), Number(d[2]), Number(d[3]))).toISOString().slice(0, 10);
        if (anchor !== main[0].date) throw new Shape(`tests/blog.test.ts: the one-a-day formula counts back from ${anchor}, not from main's newest (${main[0].date})`);
        const n = one(t, /assert\.equal\(day\((\d+)\), '(\d{4}-\d{2}-\d{2})'\);/, 'count of days');
        if (Number(n[1]) !== main.length - 1) throw new Shape(`tests/blog.test.ts: the one-a-day count is day(${n[1]}), not day(${main.length - 1}) for main's ${main.length} articles`);
        if (order[0] === slug && post.date === nextDay(main[0].date)) {
          // one a day still: the formula counts back from the new newest; its count of days grows by one
          t = t.replace(d[0], `const day = (k: number) => new Date(Date.UTC(${post.date.slice(0, 4)}, ${Number(post.date.slice(5, 7)) - 1}, ${Number(post.date.slice(8, 10))} - k))`);
          t = t.replace(n[0], `assert.equal(day(${main.length}), '${n[2]}');`);
          t = t.replace(/(\/\/ One a day, )(\d{1,2} [A-Z][a-z]+)( back to )/, `$1${dayMonth(post.date)}$3`);
        } else {
          const block = one(t, /(?:\/\/ One a day, [^\n]*\n {2})?const day = \(k: number\)[^\n]*\n {2}assert\.deepEqual\(blog\.posts\.map\(\(p\) => p\.date\), SLUGS_NEWEST_FIRST\.map\(\(_, k\) => day\(k\)\)\);\n {2}assert\.equal\(day\(\d+\), '\d{4}-\d{2}-\d{2}'\);/, 'one-a-day block');
          const dates = newestFirst([...others, post]).map((p) => `    ${lit(p.slug)}: '${p.date}',`);
          t = t.replace(block[0], () => [
            '// Each article on its folder\'s date, newest first; two on one day go by address. The writer picks the day (V, 2026-12-07).',
            `${DATES_OPEN}${dates.join('\n')}${TABLE_CLOSE}`,
            '  assert.deepEqual(Object.keys(DATES), SLUGS_NEWEST_FIRST);',
            '  assert.deepEqual(blog.posts.map((p) => p.date), SLUGS_NEWEST_FIRST.map((s) => DATES[s]));',
          ].join('\n'));
        }
      }
      // 3. the test's name counts the articles
      const name = one(t, /test\('blog content: the ([a-z -]+) articles, newest first, whole'/, 'test named for the number of articles');
      if (name[1] !== numberWords(main.length)) throw new Shape(`tests/blog.test.ts names ${name[1]} articles; main has ${numberWords(main.length)}`);
      t = t.replace(name[0], `test('blog content: the ${numberWords(main.length + 1)} articles, newest first, whole'`);
      // 8. the newest tile, if it is the newest
      const tile = one(t, new RegExp(`<li class="tile newest">\\\\s\\*<a href="\\\\/blog\\\\/${main[0].slug}">`), 'newest tile');
      if (order[0] === slug) t = t.replace(tile[0], tile[0].replace(main[0].slug, slug));
    }

    // 4. the stamp captions: every post, with its caption or null
    {
      const r = region(t, 'assert.deepEqual(captions, {\n', '\n  });', 'list of stamp captions');
      const value = post.stampCaption === null ? 'null' : lit(post.stampCaption);
      t = within(t, r, (part) => {
        const all = strings(part);
        const k = all.findIndex((s) => s.value === slug && part.startsWith(': ', s.end));
        if (k >= 0 && !was) throw new Shape(`tests/blog.test.ts: the stamp captions already name ${slug}`);
        if (k < 0 && was) throw new Shape(`tests/blog.test.ts: the stamp captions do not name ${slug}`);
        if (k < 0) return `${part.replace(/(\S)$/, (c) => (c === ',' ? c : `${c},`))}\n    ${lit(slug)}: ${value},`;
        const from = all[k].end + 2;
        const to = part.startsWith('null', from) ? from + 4 : all[k + 1]?.start === from ? all[k + 1].end : -1;
        if (to < 0) throw new Shape(`tests/blog.test.ts: the stamp caption of ${slug} is neither null nor a string`);
        return part.slice(0, from) + value + part.slice(to);
      });
    }

    // 5. the price notes, newest first
    {
      const r = region(t, 'assert.deepEqual(noted, [', ']);', 'list of articles that quote a price');
      const priced = (p: BlogPost) => quotesPrices(articleOf(p));
      if (values(t.slice(r.from, r.to)).join() !== main.filter(priced).map((p) => p.slug).join()) throw new Shape('tests/blog.test.ts: the price-note list is not the articles on main that quote a price');
      const now = newestFirst([...others, post]).filter(priced).map((p) => p.slug);
      // an edit keeps its date, so a post that stays priced stays where it is
      const listed = values(t.slice(r.from, r.to)).includes(slug);
      if (listed !== priced(post)) {
        t = within(t, r, (part) => (listed ? takeOut(part, slug) : putIn(part, slug, now[now.indexOf(slug) + 1] ?? null, false)));
      }
    }

    // 6. the pictures' places: PLACED, AFTER_LINE and AFTER_LIST (never PAGE_PLACED or PAGE_BEFORE)
    {
      const rl = region(t, 'const AFTER_LIST = new Set([', ']);', 'list AFTER_LIST');
      const known = new Set(values(t.slice(rl.from, rl.to)));
      const before = was && !pagePlaced ? placementOf(was, false) : null;
      // a heading this article alone brought to AFTER_LIST leaves with its picture
      const gone = before && !('refused' in before) ? before.afterList.filter((hd) => !places.afterList.includes(hd)
        && !others.some((p) => p.body.split('\n').includes(`<h2>${hd}</h2>`))) : [];
      const lists = new Set([...[...known].filter((hd) => !gone.includes(hd)), ...places.afterList]);
      // a picture after its section's first paragraph needs no entry, unless AFTER_LIST names its heading
      const lines = [...places.afterLine, ...places.firstParagraph.filter(([, hd]) => lists.has(hd)).map(([k, , w]) => [k, w] as [string, string])];
      t = within(t, rl, (part) => {
        let out = part;
        for (const hd of gone) out = takeOut(out, hd);
        for (const hd of places.afterList) if (!known.has(hd)) out = putIn(out, hd, null, false);
        return out;
      });
      const ra = region(t, 'const AFTER_LINE: Record<string, string> = {\n', TABLE_CLOSE, 'table AFTER_LINE');
      // the post's lines stay where the table has them (its comments name entries by their place); a line the post
      // gains goes after its last, or at the end
      t = within(t, ra, (part) => {
        const want = new Map(lines.map(([k, w]) => [k, `    ${lit(k)}: ${lit(w)},`]));
        const out: string[] = [];
        let after = -1;
        for (const l of part.split('\n')) {
          if (!l.startsWith(`    '${slug} `)) {
            out.push(l);
            continue;
          }
          const key = strings(l)[0]?.value ?? '';
          if (!want.has(key)) continue;
          out.push(want.get(key)!);
          want.delete(key);
          after = out.length - 1;
        }
        out.splice(after < 0 ? out.length : after + 1, 0, ...want.values());
        return out.join('\n');
      });
      const rp = region(t, PLACED_OPEN, TABLE_CLOSE, 'table PLACED');
      if (was && was.pictures.length && !keysOf(t.slice(rp.from, rp.to)).includes(slug)) throw new Shape(`tests/blog.test.ts: PLACED has no entry for ${slug}, which has pictures on main`);
      t = within(t, rp, (part) => setEntry(part, slug, '    ],', placedEntry(slug, places.placed)));
    }

    // 7. the captions of an article whose pictures are described
    {
      const r = region(t, CAPTIONED_OPEN, TABLE_CLOSE, 'table CAPTIONED');
      t = within(t, r, (part) => setEntry(part, slug, '    },', captionedEntry(post)));
    }

    // 9. the note marks the stored articles keep
    {
      const m = one(t, /assert\.equal\(notes, (\d+), 'the marks the stored articles keep and the page leaves out \((\d{4}-\d{2}-\d{2})\)'\);/, 'count of note marks');
      const onMain = main.reduce((n, p) => n + marksOf(p), 0);
      if (Number(m[1]) !== onMain) throw new Shape(`tests/blog.test.ts counts ${m[1]} note marks; main's articles keep ${onMain}: the count is not main's, so publishing cannot add to it`);
      const total = onMain - (was ? marksOf(was) : 0) + marksOf(post);
      if (total !== onMain) {
        const why = was ? `was edited in the blog desk (${today}: ${marksOf(post)} marks, ${marksOf(was)} before)` : `was published from the blog desk (${today}: ${marksOf(post)} marks)`;
        t = t.replace(m[0], `// ${total} since ${slug} ${why}.\n  assert.equal(notes, ${total}, 'the marks the stored articles keep and the page leaves out (${today})');`);
      }
    }

    // corrections.json, for an edit (D2): on the rewritten list, so the importer leaves it alone
    if (!was) return { test: t, corrections: null };
    const c = JSON.parse(corrections) as Record<string, unknown> & { _rewritten?: Record<string, string>; _absorbed?: Record<string, unknown[]> };
    if (c._rewritten && slug in c._rewritten) return { test: t, corrections };
    const live = Object.keys(c).filter((k) => !k.startsWith('_'));
    const count = one(t, /assert\.equal\(slugs\.length, (\d+)\);/, 'count of corrected articles');
    if (Number(count[1]) !== live.length) throw new Shape(`tests/blog.test.ts counts ${count[1]} corrected articles; corrections.json has ${live.length}`);
    const rw = one(t, /assert\.deepEqual\(rewritten, \[([^\]]*)\]\);/, 'list of rewritten articles');
    if (values(rw[1]).join() !== Object.keys(c._rewritten ?? {}).join()) throw new Shape('tests/blog.test.ts: the rewritten list is not corrections.json\'s');
    const had = Array.isArray(c[slug]) ? (c[slug] as unknown[]) : null;
    c._rewritten = { ...(c._rewritten ?? {}), [slug]: `edited in the blog desk, ${today}` };
    // every rewritten article keeps an _absorbed list, an empty one if it had no corrections
    c._absorbed = { ...(c._absorbed ?? {}), [slug]: [...(c._absorbed?.[slug] ?? []), ...(had ?? [])] };
    delete c[slug];
    if (had) {
      t = t.replace(count[0], `// ${live.length - 1} since ${slug} was edited in the blog desk (${today}): its corrections are on record under "_absorbed".\n  assert.equal(slugs.length, ${live.length - 1});`);
    }
    t = t.replace(rw[0], `assert.deepEqual(rewritten, [${Object.keys(c._rewritten).map(lit).join(', ')}]);`);
    return { test: t, corrections: `${JSON.stringify(c, null, 2)}\n` };
  } catch (e) {
    if (e instanceof Shape) return { refused: [e.message] };
    throw e;
  }
}
