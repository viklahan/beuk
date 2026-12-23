/* The article rules (tools/blogeditor.spec, section 3, a to o, and q to t from the v7 prompt), checked on every save and shown to the writer.
   Each is held by tests/blog.test.ts or by checkBlogContent; here they are read off the very text that was saved,
   with checkBlogContent itself where it says the thing, so the desk and the blog cannot disagree on what a rule is.
   A check states what it found: a pass says so too. */
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { checkBlogContent, parsePost, picturesIn, withoutPictures, type BlogContent, type BlogPost } from '../../../src/blog/content.js';
import { longDate } from '../../../src/blog/render.js';
import { pullQuotes, sourcingProblems } from '../../../src/blog/sourcing.js';
import { frontMatter } from '../../../src/weekly/content.js';
import { parseArticle } from './article.js';
import { FRONT_ORDER } from './editor/front.js';

export type Status = 'pass' | 'fail';
export interface Check {
  rule: string;
  status: Status;
  says: string;
}

/** The importer's front matter order (spec 1.2): a post uses some of these keys, always in this order. */
export { FRONT_ORDER };

const plain = (h: string) => h.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&');
const s = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** The sources rule of tests/blog.test.ts ("every source in every article is set out one way"), source by source. */
function sourceProblems(sources: string): string[] {
  const out: string[] = [];
  const HOST = /^[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;
  const host = (href: string) => {
    try {
      return new URL(href).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  };
  for (const [, id, li] of sources.matchAll(/<li id="(s\d+)">(.*?)<\/li>/gs)) {
    const m = li.match(/^<span class="src-title">(.*?)<\/span>(?:<br \/><span class="src-pub">(.*?)<\/span>)?(?:<br \/><span class="src-note">(.*)<\/span>)?$/s);
    if (!m) {
      out.push(`${id} is not set out as a title, then a publisher line, then a note`);
      continue;
    }
    for (const [, href, words] of li.matchAll(/<a href="(https?:\/\/[^"]+)">(.*?)<\/a>/gs)) {
      const w = plain(words);
      if (/^https?:\/\//.test(w) || (w.toLowerCase().replace(/^www\./, '').startsWith(host(href)) && w.replace(/^www\./, '') !== host(href))) {
        out.push(`${id} prints an address as a link's words (${w}): a link that names its site names the site, nothing more`);
      }
    }
    const linked = m[1].match(/<a href="(https?:\/\/[^"]+)">/);
    if (linked) {
      // tests/blog.test.ts asks for a site's name at the end; the example given is the link's own
      const as = `“· ${host(linked[1]) || 'example.com'}”`;
      if (!m[2]) {
        out.push(`${id} has a linked title and no publisher line: the publisher line ends in a site's name, as ${as}`);
        continue;
      }
      const pub = plain(m[2]);
      const site = pub.split(/ · | \/ /).pop()!;
      if (!HOST.test(site)) out.push(`${id}'s publisher line does not end in a site's name, as ${as}`);
      else if (pub.endsWith(`${site} · ${site}`)) out.push(`${id}'s publisher line names its site twice`);
    }
  }
  return out;
}

/** checkBlogContent's sentences, sorted under the rule each one belongs to. */
function contentProblems(post: BlogPost, published: BlogContent): Record<'f' | 'h' | 'i' | 'm', string[]> {
  const bySlug = new Map(published.bySlug);
  bySlug.set(post.slug, post);
  const out = { f: [] as string[], h: [] as string[], i: [] as string[], m: [] as string[] };
  for (const line of checkBlogContent({ posts: [post], bySlug, stamp: '' })) {
    const said = line.slice(line.indexOf(': ') + 2);
    if (/picture/.test(said)) out.i.push(said);
    else if (/a note points at|has no Sources/.test(said)) out.f.push(said);
    else if (/which is no post/.test(said)) out.m.push(said);
    else out.h.push(said);
  }
  return out;
}

export function checkArticle(o: { text: string; slug: string; dir: string; published: BlogContent }): Check[] {
  const checks: Check[] = [];
  const add = (rule: string, problems: string[], pass: string) => {
    checks.push(problems.length ? { rule, status: 'fail', says: problems.join('. ') + '.' } : { rule, status: 'pass', says: pass });
  };

  let meta: Record<string, unknown> = {};
  let body = '';
  try {
    ({ meta, body } = frontMatter(o.text, 'post.html'));
  } catch (e) {
    body = o.text;
    meta = {};
    void e;
  }
  body = body.trim();
  const date = typeof meta.date === 'string' ? meta.date : '';
  const lines = body.split('\n');
  const at = body.indexOf('<section class="sources">');
  const article = at < 0 ? body : body.slice(0, at);
  const sourcesPart = at < 0 ? '' : body.slice(at);
  const articleLines = article.split('\n');
  const headings = articleLines.map((l, k) => [l, k] as const).filter(([l]) => l.startsWith('<h2>'));
  const closingAt = headings.length ? headings[headings.length - 1][1] : -1;
  const closingName = closingAt < 0 ? '' : plain(articleLines[closingAt]).trim() || 'untitled';

  // the post, as the blog would read it; when its front matter is not whole yet, as near to it as can be read
  let post: BlogPost;
  let frontProblem = '';
  try {
    post = parsePost(o.text, 'post.html', `${/^\d{4}-\d{2}-\d{2}$/.test(date) ? date : '0000-00-00'}-${o.slug}`, o.dir);
  } catch (e) {
    frontProblem = (e as Error).message.replace(/^post\.html: /, '');
    const n = (k: string) => (typeof meta[k] === 'number' ? (meta[k] as number) : 0);
    const str = (k: string) => (typeof meta[k] === 'string' ? (meta[k] as string).trim() : '');
    post = {
      slug: o.slug, dir: o.dir, file: 'post.html', date, title: str('title'), category: str('category'), standfirst: str('standfirst'),
      readMinutes: n('readMinutes'), made: str('made'), stampCaption: null, thumbnail: str('thumbnail') || 'thumb.jpg',
      thumbnailWidth: n('thumbnailWidth'), thumbnailHeight: n('thumbnailHeight'), thumbnailAlt: str('thumbnailAlt'),
      thumbnailCaption: str('thumbnailCaption') || null, bodyFont: null, headingFont: null, pictureVersion: '',
      pictures: picturesIn(body),
      body,
    };
  }
  const content = contentProblems(post, o.published);

  // a. Pull quotes: none, one or several (V, 2026-12-12). Counted, never failed.
  const pulls = body.split('<aside class="pull">').length - 1;
  add('a', [], pulls ? `${s(pulls, 'pull quote')}.` : 'No pull quote.');

  // b. At least 10 sources.
  const n = (sourcesPart.match(/<li id="s\d+">/g) ?? []).length;
  add('b', n >= 10 ? [] : [`${s(n, 'source')}: an article cites at least 10`], `${s(n, 'source')}.`);

  // c. At least one h2, and the closing section holds a list.
  add('c', closingAt < 0 ? ['No heading, so no closing card: an article needs at least one section heading']
    : /<(ul|ol)\b/.test(articleLines.slice(closingAt).join('\n')) ? [] : [`The closing section, “${closingName}”, holds no list: the closing card is a list`],
  `The closing card, “${closingName}”, holds a list.`);

  // d. No picture in the closing section.
  const late = closingAt < 0 ? 0 : articleLines.slice(closingAt).filter((l) => l.startsWith('<figure class="pic')).length;
  add('d', late ? [`${s(late, 'picture')} in the closing section, “${closingName}”: pictures stand before it`] : [], 'No picture in the closing section.');

  // e. The line layout, as the importer writes it (the tests split the body on newlines). A block that does not read
  //    back at all, or would be written on other lines, breaks it; a block the desk does not offer is h's to name.
  let laidOut: string[] = [];
  try {
    laidOut = parseArticle(o.text).blocks.filter((b) => b.kind === 'locked' && !/is not a block the desk offers/.test(b.why ?? ''))
      .map((b) => `“${b.raw.split('\n')[0].slice(0, 50)}” (${b.why})`);
  } catch (e) {
    laidOut = [(e as Error).message];
  }
  add('e', laidOut.length ? [`${s(laidOut.length, 'block')} not on the lines the importer writes: ${laidOut.join(', ')}`] : [],
    'Every block stands on its own lines, as the tests read them.');

  // f. The Sources section, exactly; every mark points at a source and holds only its number.
  const f = [...content.f];
  if (at >= 0 && body.split('<section class="sources">').length > 2) f.push('More than one Sources section');
  if (at >= 0 && !/^<section class="sources">\n<h2>Sources<\/h2>\n<ol>[\s\S]*<\/ol>\n<\/section>$/.test(sourcesPart)) f.push('The Sources section is not last, or not a “Sources” heading and one list');
  const ids = (sourcesPart.match(/<li id="(s\d+)">/g) ?? []).map((x) => x.slice(8, -2));
  if (ids.some((id, k) => id !== `s${k + 1}`)) f.push('The sources are not numbered s1, s2, … in order');
  for (const m of article.matchAll(/<a href="#(s\d+)">([\s\S]*?)<\/a>/g)) {
    if (!/^(?:<sup>)?\[?\d+\]?(?:<\/sup>)?$/.test(m[2])) f.push(`The mark for ${m[1]} holds more than its number`);
  }
  add('f', f, `The Sources section is whole, and every mark points at one of its ${s(n, 'source')}.`);

  // g. Each source set out one way.
  add('g', sourceProblems(sourcesPart), 'Each source is a title, then its publisher line, then its note.');

  // h. Only what the blog serves.
  add('h', content.h, 'Only the tags, classes and links the blog serves.');

  // i. Pictures in the one form, each with its files, none placed twice.
  const i = [...content.i];
  if (/fonts\.googleapis|<img|<style|<script/.test(withoutPictures(body))) i.push('A picture, style, script or web font outside the one picture form');
  add('i', i, post.pictures.length ? `${s(post.pictures.length, 'picture')} in the article, each with its file and its 640 copy; the lead picture's files are here.` : 'The lead picture\'s files are here; no picture in the article.');

  // j. A lead picture, never taller than wide.
  add('j', !post.thumbnailWidth || !post.thumbnailHeight ? ['No lead picture yet (its width and height are not set)']
    : post.thumbnailHeight > post.thumbnailWidth ? [`The lead picture is taller than wide (${post.thumbnailWidth} × ${post.thumbnailHeight}): no lead picture is portrait`] : [],
  `The lead picture is ${post.thumbnailWidth} × ${post.thumbnailHeight}.`);

  // k. Alt text goes by article: every picture an illustration, or every picture with its alt text.
  const all = [{ alt: post.thumbnailAlt, caption: post.thumbnailCaption, name: 'the lead picture' }, ...post.pictures.map((x) => ({ alt: x.alt, caption: x.caption, name: x.file }))];
  const illustrations = all.filter((x) => x.alt === '' && x.caption === null);
  const described = all.filter((x) => x.alt.length > 20);
  const k: string[] = [];
  if (illustrations.length !== all.length && described.length !== all.length) {
    k.push(`Alt text goes by article: either every picture is an illustration (alt left empty, no caption) or every one has alt text of more than 20 letters; here ${s(described.length, 'has', 'have')} it and ${all.length - described.length} not`);
  }
  for (const x of all) if (x.caption !== null && x.caption === x.alt) k.push(`${x.name}'s caption repeats its alt text`);
  add('k', k, illustrations.length === all.length ? 'Every picture is an illustration: alt left empty, no caption.'
    : 'Every picture has its alt text; publishing adds the article to the test\'s captions table.');

  // l. As tests/blog.test.ts places pictures. Each stands in a section, below a heading (the test finds its section
  //    by the heading above it). A page that placed its own pictures (the test's PAGE_PLACED) has each right above its
  //    section's break, or, where PAGE_BEFORE names one, right above that paragraph. Any other article's picture
  //    follows a paragraph or a list of its section (which one, the publish step writes into the test).
  const l: string[] = [];
  const placedBy = pagePlacement();
  const pagePlaced = placedBy.slugs.has(o.slug);
  let headed = false;
  lines.forEach((line, k) => {
    if (line.startsWith('<h2>')) headed = true;
    if (!line.startsWith('<figure class="pic">') && !line.startsWith('<figure class="pic pair">')) return;
    const prev = lines[k - 1] ?? '';
    const next = lines[k + 1] ?? '';
    const file = /src="([^"]+)"/.exec(line)?.[1] ?? 'a picture';
    if (!headed) {
      l.push(`${file} stands in the opening, above the first heading: a picture goes in a section`);
      return;
    }
    if (pagePlaced) {
      const before = placedBy.before.get(`${o.slug} ${file}`);
      if (before && !next.startsWith(before)) {
        const here = next === '<hr />' ? 'its section\'s break' : !next ? 'the end of the article' : plain(next).trim() ? `“${plain(next).trim().slice(0, 40)}”` : 'a block with no words';
        l.push(`${file} stands above ${here}: its page put it above the paragraph that begins “${plain(before)}”`);
      } else if (!before && next !== '<hr />') {
        l.push(`${file} does not close its section: its page put each picture right above its section's break`);
      }
      return;
    }
    if (!((/^<p[ >]/.test(prev) && !prev.startsWith('<p class="label">')) || /^<\/(ul|ol)>$/.test(prev))) {
      const what = prev.startsWith('<h2>') || prev.startsWith('<h3>') ? 'a heading' : prev.startsWith('<figure') ? 'another picture'
        : prev.startsWith('<p class="label">') ? 'a label' : prev === '<hr />' ? 'a section break' : 'a table, a quote or a box';
      l.push(`${file} stands right after ${what}: a picture follows a paragraph or a list of its section`);
    }
  });
  add('l', l, !post.pictures.length ? 'No picture in the article to place.'
    : pagePlaced ? 'Each picture stands where its page placed it.' : 'Each picture follows a paragraph or a list of its section.');

  // m. Every /blog/ link is a post.
  add('m', content.m, 'Every link to the blog leads to a post.');

  // n. The front matter, in the importer's order; the date is the folder's (it will be, at publish).
  const n2: string[] = [];
  if (frontProblem) n2.push(frontProblem.replace(/^front matter needs "(\w+)"(, a whole number)?$/, (_m, key: string, num?: string) => `${key} is missing${num ? ' (a whole number)' : ''}`));
  let keys: string[] = [];
  try {
    keys = parseArticle(o.text).front.map((x) => x.key);
  } catch {
    // e says why
  }
  const order = keys.filter((x) => FRONT_ORDER.includes(x));
  if (keys.some((x) => !FRONT_ORDER.includes(x))) n2.push(`Front matter the blog does not read: ${keys.filter((x) => !FRONT_ORDER.includes(x)).map((x) => x || 'an unreadable line').join(', ')}`);
  if (order.some((x, k) => k && FRONT_ORDER.indexOf(x) < FRONT_ORDER.indexOf(order[k - 1]))) n2.push('The front matter is not in the importer\'s order');
  add('n', n2, 'The front matter is whole, in the importer\'s order.');

  // o. One article a day.
  const same = /^\d{4}-\d{2}-\d{2}$/.test(date) ? o.published.posts.find((p) => p.date === date && p.slug !== o.slug) : undefined;
  add('o', same ? [`${longDate(date)} already has an article, “${same.title}”: one article a day`] : [],
    /^\d{4}-\d{2}-\d{2}$/.test(date) ? `No other article on ${longDate(date)}.` : 'No date yet to check.');

  // q to t. The v7 prompt's sourcing rules (src/blog/sourcing.ts), held by tests/blog.test.ts too.
  const v7 = sourcingProblems(body);
  const quotes = pullQuotes(article);
  const ours = quotes.filter((x) => !x.by).length;
  const cap = (x: string) => x[0].toUpperCase() + x.slice(1);
  add('q', v7.q.map(cap), 'No link in the article text but to the blog’s own pages: the sources sit at the end.');
  add('r', v7.r.map(cap), ours ? 'One Beuk line, the most an article holds.' : quotes.length ? 'No Beuk line: every pull quote names who said it.' : 'No Beuk line.');
  add('s', v7.s.map(cap), quotes.length > 1 ? `No pull quote twice among the ${quotes.length}.` : 'No pull quote twice.');
  add('t', v7.t.map(cap), 'No two sources share a link.');

  return checks;
}

/** Whether the article's page placed its own pictures (the test's PAGE_PLACED): each then closes its section. */
export const pagePlaced = (slug: string): boolean => pagePlacement().slugs.has(slug);

/** The test's PAGE_PLACED (the articles whose pages placed their own pictures) and PAGE_BEFORE (`slug pic-N.jpg` →
 *  the start of the paragraph that picture stands above): tests/blog.test.ts, read as it is. */
function pagePlacement(): { slugs: Set<string>; before: Map<string, string> } {
  const file = path.join(import.meta.dirname, '..', '..', '..', 'tests', 'blog.test.ts');
  const text = existsSync(file) ? readFileSync(file, 'utf8') : '';
  const slugs = /const PAGE_PLACED = new Set\(\[([\s\S]*?)\]\)/.exec(text);
  const before = /const PAGE_BEFORE: Record<string, string> = \{([\s\S]*?)\};/.exec(text);
  const quoted = String.raw`'((?:[^'\\]|\\.)*)'`;
  const unquote = (s: string) => s.replace(/\\(.)/g, '$1');
  return {
    slugs: new Set(slugs ? [...slugs[1].matchAll(/'([a-z0-9-]+)'/g)].map((x) => x[1]) : []),
    before: new Map(before ? [...before[1].matchAll(new RegExp(`${quoted}\\s*:\\s*${quoted}`, 'g'))].map((x) => [unquote(x[1]), unquote(x[2])] as [string, string]) : []),
  };
}
