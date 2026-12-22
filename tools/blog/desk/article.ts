/* The blog desk's article model (tools/blogeditor.spec, sections 1 and 2): a stored post.html read into its front
   matter and its blocks, and written back in exactly the form tools/blog/import_post.py writes, so that an article
   nobody touched comes back byte for byte (spec 7).

   No Node imports: the editor (slice 2) runs this in the browser too. */

export type Node = string | El;
export interface El {
  tag: string;
  attrs: [string, string][];
  children: Node[];
}

/** The 20 blocks a post stores (the closing card is the renderer's: closingHeading). The code block and the picture
 *  pair came on 2026-12-20 (V: "Build it"). */
export const BLOCK_KINDS = ['paragraph', 'lede', 'heading', 'subheading', 'label', 'pull', 'quote', 'excerpt', 'featured',
  'bullets', 'numbered', 'checks', 'numbered-checks', 'example', 'table', 'code', 'picture', 'pair', 'break', 'sources'] as const;
export type BlockKind = (typeof BLOCK_KINDS)[number] | 'locked';

export interface Block {
  kind: BlockKind;
  /** The block as read; null when it could not be read at all. */
  el: El | null;
  /** The block's bytes as stored: what a locked block is written back as. */
  raw: string;
  /** Why a block is locked, in words. */
  why?: string;
}

export interface FrontLine {
  key: string;
  value: string;
  /** A line the desk does not read as "key: value", kept as it was written. */
  raw?: string;
}

export interface Article {
  front: FrontLine[];
  blocks: Block[];
}

/** The importer's sets (import_post.py VOID, BLOCK, ROWS): they decide the line layout (spec 1.3). */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const BLOCK = new Set(['p', 'h2', 'h3', 'hr', 'ul', 'ol', 'li', 'blockquote', 'aside', 'div', 'table', 'caption',
  'thead', 'tbody', 'tr', 'section', 'figure', 'figcaption']);
const ROWS = new Set(['ul', 'ol', 'table', 'thead', 'tbody', 'section', 'div', 'aside', 'blockquote']);

/** src/blog/content.ts INLINE_PICTURE, the one picture form the blog serves; a test holds the two equal. */
export const PICTURE_FORM =
  /<figure class="pic"><img src="(pic-\d+\.jpg)" width="(\d+)" height="(\d+)" alt="([^"<>]*)" \/>(?:<figcaption>((?:(?!<\/?figcaption|<\/?figure|<img)[^\n])*)<\/figcaption>)?<\/figure>/g;

/** src/blog/content.ts PICTURE_PAIR, two pictures under one caption; a test holds the two equal. */
export const PAIR_FORM =
  /<figure class="pic pair"><img src="(pic-\d+\.jpg)" width="(\d+)" height="(\d+)" alt="([^"<>]*)" \/><img src="(pic-\d+\.jpg)" width="(\d+)" height="(\d+)" alt="([^"<>]*)" \/>(?:<figcaption>((?:(?!<\/?figcaption|<\/?figure|<img)[^\n])*)<\/figcaption>)?<\/figure>/g;

// ---------------------------------------------------------------- reading markup

/** A tag as the importer writes one: lower case, every attribute double-quoted, nothing else. */
const TAG = /<(\/?)([a-z][a-z0-9]*)((?:\s+[a-z][a-z0-9-]*="[^"<>]*")*)\s*(\/?)>/y;
const ATTR = /([a-z][a-z0-9-]*)="([^"<>]*)"/g;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

/** Characters as Python's html.unescape reads them, for the names the posts use; any other name is refused. */
function unescape(s: string): string {
  return s.replace(/&(#[xX][0-9a-fA-F]+|#\d+|[A-Za-z]+);/g, (whole, name: string) => {
    if (name[0] === '#') return String.fromCodePoint(name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : Number(name.slice(1)));
    if (name in NAMED) return NAMED[name];
    throw new Error(`the character ${whole}, which the desk does not read`);
  });
}

/** One block's markup as a tree. Throws, in words, on anything the importer would not have written. */
export function parseMarkup(markup: string): Node[] {
  const root: El = { tag: '#root', attrs: [], children: [] };
  const open: El[] = [root];
  let i = 0;
  while (i < markup.length) {
    const here = open[open.length - 1];
    if (markup[i] !== '<') {
      const j = markup.indexOf('<', i);
      here.children.push(unescape(markup.slice(i, j < 0 ? markup.length : j)));
      i = j < 0 ? markup.length : j;
      continue;
    }
    TAG.lastIndex = i;
    const m = TAG.exec(markup);
    if (!m) throw new Error(`a "<" that opens no tag the desk reads: ${markup.slice(i, i + 40)}`);
    const [, close, tag, attrText, selfClose] = m;
    i = TAG.lastIndex;
    if (close) {
      if (attrText || selfClose) throw new Error(`a closing </${tag}> with more in it`);
      if (VOID.has(tag)) continue; // as html.parser: an end tag for an empty element is nothing
      if (here.tag !== tag) throw new Error(`</${tag}> closes <${here.tag}>`);
      open.pop();
      continue;
    }
    const attrs: [string, string][] = [...attrText.matchAll(ATTR)].map((a) => [a[1], unescape(a[2])]);
    const el: El = { tag, attrs, children: [] };
    here.children.push(el);
    if (!VOID.has(tag) && !selfClose) open.push(el);
  }
  if (open.length > 1) throw new Error(`<${open[open.length - 1].tag}> left open`);
  return root.children;
}

// ---------------------------------------------------------------- writing markup (import_post.py serialize)

const escText = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/ /g, '&nbsp;');
/** Python's html.escape(v, quote=True). */
const escAttr = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#x27;');
const blank = (n: Node) => typeof n === 'string' && !n.trim();

export function serialize(n: Node): string {
  if (typeof n === 'string') return escText(n);
  const attrs = n.attrs.map(([k, v]) => ` ${k}="${escAttr(v)}"`).join('');
  if (VOID.has(n.tag)) return `<${n.tag}${attrs} />`;
  if (ROWS.has(n.tag) && n.children.some((c) => typeof c !== 'string' && BLOCK.has(c.tag))) {
    return `<${n.tag}${attrs}>\n${n.children.filter((c) => !blank(c)).map(serialize).join('\n')}\n</${n.tag}>`;
  }
  return `<${n.tag}${attrs}>${n.children.map(serialize).join('')}</${n.tag}>`;
}

// ---------------------------------------------------------------- what each block may hold (spec 2)

const elements = (el: El) => el.children.filter((c): c is El => typeof c !== 'string');
const onlyElements = (el: El) => el.children.every((c) => typeof c !== 'string' || !c.trim());
const attrsAre = (el: El, want: [string, string][]) => JSON.stringify(el.attrs) === JSON.stringify(want);
const cls = (el: El) => (el.attrs.length === 1 && el.attrs[0][0] === 'class' ? el.attrs[0][1] : el.attrs.length ? '?' : '');

const PLAIN_INLINE = new Set(['b', 'strong', 'i', 'em', 'code', 'small', 'sup', 'sub']);
/** Words and inline marks only: b strong i em code small sup sub, br, a with its href (spec 2, INLINE). Inside a
 *  source, cite too: the four "sheet" posts set a work's title in one (20 sources). */
function inline(nodes: Node[], inSource = false): boolean {
  return nodes.every((n) => {
    if (typeof n === 'string') return true;
    if (n.tag === 'br') return n.attrs.length === 0;
    if (n.tag === 'a') return n.attrs.length === 1 && n.attrs[0][0] === 'href' && inline(n.children, inSource);
    if (inSource && n.tag === 'cite') return n.attrs.length === 0 && inline(n.children, inSource);
    return PLAIN_INLINE.has(n.tag) && n.attrs.length === 0 && inline(n.children, inSource);
  });
}
const textBlock = (el: El, tag: string, c: string) => el.tag === tag && cls(el) === c && inline(el.children);

function list(el: El): boolean {
  const ok = el.tag === 'ul'
    ? attrsAre(el, []) || attrsAre(el, [['class', 'check']])
    : el.attrs.every(([k, v], i) => (k === 'class' && v === 'check' && i === 0) || (k === 'start' && /^[1-9]\d{0,3}$/.test(v)));
  return ok && onlyElements(el) && elements(el).length > 0 && elements(el).every((li) => li.tag === 'li' && li.attrs.length === 0 && inline(li.children));
}
function listKind(el: El): BlockKind {
  const check = el.attrs.some(([k, v]) => k === 'class' && v === 'check');
  return el.tag === 'ul' ? (check ? 'checks' : 'bullets') : check ? 'numbered-checks' : 'numbered';
}

const CELL_ATTRS = new Set(['scope', 'colspan', 'rowspan']);
function row(tr: El): boolean {
  return tr.tag === 'tr' && (attrsAre(tr, []) || attrsAre(tr, [['class', 'grp']])) && onlyElements(tr) && elements(tr).length > 0
    && elements(tr).every((c) => (c.tag === 'th' || c.tag === 'td') && inline(c.children)
      && c.attrs.every(([k, v]) => CELL_ATTRS.has(k) && (c.tag === 'th' || k !== 'scope') && (k === 'scope' ? /^(?:col|row|colgroup|rowgroup)$/.test(v) : /^[1-9]\d*$/.test(v))));
}
function table(el: El): boolean {
  if (el.tag !== 'table' || el.attrs.length || !onlyElements(el)) return false;
  const parts = elements(el);
  let k = 0;
  if (parts[k]?.tag === 'caption') {
    if (parts[k].attrs.length || !inline(parts[k].children)) return false;
    k++;
  }
  const rest = parts.slice(k);
  if (rest.every(row)) return rest.length > 0;
  return rest.length > 0 && rest.every((g, i) => ((g.tag === 'thead' && i === 0) || g.tag === 'tbody') && g.attrs.length === 0
    && onlyElements(g) && elements(g).length > 0 && elements(g).every(row));
}

function pull(el: El): boolean {
  const kids = elements(el);
  return el.tag === 'aside' && cls(el) === 'pull' && onlyElements(el) && (kids.length === 1 || kids.length === 2)
    && kids[0].tag === 'p' && kids[0].attrs.length === 0 && inline(kids[0].children)
    && (kids.length === 1 || (kids[1].tag === 'cite' && kids[1].attrs.length === 0 && inline(kids[1].children)));
}
function quote(el: El): boolean {
  if (el.tag !== 'blockquote' || el.attrs.length) return false;
  const kids = elements(el);
  if (kids.some((k) => k.tag === 'p')) return onlyElements(el) && kids.every((k) => k.tag === 'p' && k.attrs.length === 0 && inline(k.children));
  return oneLine(el);
}
/** A featured quote (V, 2026-12-07): a quote in the pull quote's look, in the one-line form only. */
function featured(el: El): boolean {
  return el.tag === 'blockquote' && el.attrs.length === 1 && cls(el) === 'featured' && oneLine(el);
}
/** Words and inline marks, then at most one cite, last; empty while it is being written, as every block may be. */
function oneLine(el: El): boolean {
  const last = el.children[el.children.length - 1];
  const cite = typeof last !== 'string' && last?.tag === 'cite' ? last : null;
  const body = cite ? el.children.slice(0, -1) : el.children;
  return inline(body) && (!cite || (cite.attrs.length === 0 && inline(cite.children)));
}
/** A code block: <pre><code>, its lines as words with a <br /> between them, so the block stays on one stored line
 *  as every block does; no mark inside (V, 2026-12-20). Empty while it is being written. */
function code(el: El): boolean {
  const c = el.children[0];
  return el.tag === 'pre' && el.attrs.length === 0 && el.children.length === 1 && typeof c !== 'string' && c.tag === 'code' && c.attrs.length === 0
    && c.children.every((n) => typeof n === 'string' || (n.tag === 'br' && n.attrs.length === 0 && n.children.length === 0));
}
function example(el: El): boolean {
  return el.tag === 'div' && cls(el) === 'example' && onlyElements(el) && elements(el).length > 0
    && elements(el).every((k) => (k.tag === 'p' && (cls(k) === '' || cls(k) === 'label') && inline(k.children)) || ((k.tag === 'ul' || k.tag === 'ol') && list(k)));
}

/** A source: its title; then a <br /> and its publisher; then a <br /> and the writer's note (spec 2, block 18). */
function source(li: El, n: number): boolean {
  if (li.tag !== 'li' || !attrsAre(li, [['id', `s${n}`]]) || !onlyElements(li)) return false;
  const parts = elements(li);
  const span = (k: El | undefined, c: string) => !!k && k.tag === 'span' && attrsAre(k, [['class', c]]) && inline(k.children, true);
  if (!span(parts[0], 'src-title')) return false;
  let k = 1;
  for (const c of ['src-pub', 'src-note']) {
    if (parts[k]?.tag === 'br' && span(parts[k + 1], c)) k += 2;
  }
  return k === parts.length;
}
function sources(el: El): boolean {
  const kids = elements(el);
  return el.tag === 'section' && cls(el) === 'sources' && onlyElements(el) && kids.length === 2
    && kids[0].tag === 'h2' && kids[0].attrs.length === 0 && kids[0].children.length === 1 && kids[0].children[0] === 'Sources'
    && kids[1].tag === 'ol' && kids[1].attrs.length === 0 && onlyElements(kids[1]) && elements(kids[1]).every((li, i) => source(li, i + 1));
}

/** What kind of block an element is, or null: then it is kept locked. */
function kindOf(el: El): BlockKind | null {
  if (textBlock(el, 'p', '')) return 'paragraph';
  if (textBlock(el, 'p', 'lede')) return 'lede';
  if (textBlock(el, 'p', 'label')) return 'label';
  if (textBlock(el, 'h2', '')) return 'heading';
  if (textBlock(el, 'h3', '')) return 'subheading';
  if (el.tag === 'hr' && el.attrs.length === 0) return 'break';
  if (pull(el)) return 'pull';
  if (quote(el)) return 'quote';
  if (featured(el)) return 'featured';
  if (el.tag === 'blockquote' && cls(el) === 'excerpt' && onlyElements(el) && elements(el).length > 0
    && elements(el).every((k) => k.tag === 'p' && k.attrs.length === 0 && inline(k.children))) return 'excerpt';
  if ((el.tag === 'ul' || el.tag === 'ol') && list(el)) return listKind(el);
  if (example(el)) return 'example';
  if (el.tag === 'div' && cls(el) === 'tablewrap' && onlyElements(el) && elements(el).length === 1 && table(elements(el)[0])) return 'table';
  if (table(el)) return 'table';
  if (el.tag === 'figure' && new RegExp(`^${PICTURE_FORM.source}$`).test(serialize(el))) return 'picture';
  if (el.tag === 'figure' && new RegExp(`^${PAIR_FORM.source}$`).test(serialize(el))) return 'pair';
  if (code(el)) return 'code';
  if (sources(el)) return 'sources';
  return null;
}

// ---------------------------------------------------------------- the article

/** The stored lines of the body, grouped into blocks: a container standing alone on its line runs to the line
 *  that closes it (spec 1.3); every other line is a block of its own. */
function blockLines(body: string): string[] {
  const lines = body.split('\n');
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^<(ul|ol|table|thead|tbody|section|div|aside|blockquote)(?: [^<>]*)?>$/.exec(lines[i]);
    if (!m) {
      out.push(lines[i]);
      continue;
    }
    const open: string[] = [m[1]];
    let j = i + 1;
    for (; j < lines.length && open.length; j++) {
      const o = /^<(ul|ol|table|thead|tbody|section|div|aside|blockquote)(?: [^<>]*)?>$/.exec(lines[j]);
      if (o) open.push(o[1]);
      else if (lines[j] === `</${open[open.length - 1]}>`) open.pop();
    }
    if (open.length) {
      out.push(lines[i]); // never closed: this line alone, so the blocks after it stay readable
      continue;
    }
    out.push(lines.slice(i, j).join('\n'));
    i = j - 1;
  }
  return out;
}

function readBlock(raw: string): Block {
  let nodes: Node[];
  try {
    nodes = parseMarkup(raw);
  } catch (e) {
    return { kind: 'locked', el: null, raw, why: (e as Error).message };
  }
  const els = nodes.filter((n): n is El => typeof n !== 'string');
  if (els.length !== 1 || nodes.some((n) => typeof n === 'string' && n.length)) {
    return { kind: 'locked', el: els[0] ?? null, raw, why: 'more than one block on these lines, or words outside any block' };
  }
  const el = els[0];
  const kind = kindOf(el);
  if (!kind) return { kind: 'locked', el, raw, why: `<${el.tag}${el.attrs.map(([k, v]) => ` ${k}="${v}"`).join('')}> is not a block the desk offers, in this form` };
  if (serialize(el) !== raw) return { kind: 'locked', el, raw, why: 'the desk would write it back differently' };
  return { kind, el, raw };
}

/** A stored post.html read into its front matter and its blocks. */
export function parseArticle(text: string): Article {
  const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (!fm) throw new Error('post.html does not open with its front matter (---)');
  const front = fm[1].split('\n').map((line) => {
    const m = /^([A-Za-z]+): (.*)$/.exec(line);
    return m ? { key: m[1], value: m[2] } : { key: '', value: '', raw: line };
  });
  let body = text.slice(fm[0].length);
  if (!body.endsWith('\n')) throw new Error('post.html does not end with a line break');
  body = body.slice(0, -1);
  return { front, blocks: body ? blockLines(body).map(readBlock) : [] };
}

/** The article as post.html: a locked block as it was stored, every other as the importer writes it. */
export function serializeArticle(a: Article): string {
  const front = a.front.map((f) => f.raw ?? `${f.key}: ${f.value}`).join('\n');
  const body = a.blocks.map((b) => (b.kind === 'locked' || !b.el ? b.raw : serialize(b.el))).join('\n');
  return `---\n${front}\n---\n${body}\n`;
}

/** The heading of the closing section, as stored: the last <h2> before the sources, the section the renderer
 *  sets apart as the closer card (withCloser). The renderer reads the stored markup, so a heading kept locked
 *  counts too. null when the article has no heading, and so no card. */
export function closingHeading(a: Article): string | null {
  const headings = a.blocks.filter((b) => b.kind === 'heading' || (b.kind === 'locked' && /^<h2[\s>][^\n]*<\/h2>$/.test(b.raw)));
  return headings.length ? headings[headings.length - 1].raw : null;
}
