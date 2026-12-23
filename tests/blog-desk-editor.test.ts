/* The blog desk's editor model (tools/blogeditor.spec, slice 2): every published post, read into the editor's
   document and written back, comes back byte for byte; an edit changes only the block it touches; and every save
   re-checks the blocks the writer did not touch against their bytes as read (spec 7). */
import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { blogDir, loadBlogContent } from '../src/blog/content.js';
import { parseArticle } from '../tools/blog/desk/article.js';
import { Fragment, Slice, type Node as PMNode } from 'prosemirror-model';
import { AllSelection, EditorState, NodeSelection, TextSelection, type Transaction } from 'prosemirror-state';
import { history, undo } from 'prosemirror-history';
import {
  addSection, addToBox, around, closerPlugin, closingIndex, current, deleteBlock, insertBlock, kindsHere, leaveList, moveBlock, moveSection, oneLinePaste, pairPictures, splitPair,
  findWords, PALETTE, placed, sections, selectionAt, setList, setTextKind, tableAct, toggleCite, whyNot, type Section,
} from '../tools/blog/desk/editor/blocks.js';
import { articleToDoc, blockToNode, docToText, flatten, newArticleText, nodeToEl, renumberSources } from '../tools/blog/desk/editor/convert.js';
import { fontStyle as deskFontStyle, FRONT_ORDER, getFront, POST_FONTS as DESK_FONTS, setFront } from '../tools/blog/desk/editor/front.js';
import { fontSheets, fontStyle, POST_FONTS } from '../src/blog/fonts.js';
import { renderBlogPost } from '../src/blog/render.js';
import { testConfig } from './helpers.js';
import { active, BOLD, ITALIC, linkRange, setLink, toggleOf } from '../tools/blog/desk/editor/marks.js';
import { schema } from '../tools/blog/desk/editor/schema.js';
import {
  addSource, addSourcesSection, citations, citeSource, keepSources, moveSource, readSources, removeSource, setSource, sourcesAt,
} from '../tools/blog/desk/editor/sources.js';
import { serialize } from '../tools/blog/desk/article.js';
import { checkArticle } from '../tools/blog/desk/rules.js';

const ROOT = blogDir('en');
const posts = () => readdirSync(ROOT, { withFileTypes: true })
  .filter((d) => d.isDirectory() && /^\d{4}-\d{2}-\d{2}-/.test(d.name))
  .map((d) => ({ folder: d.name, text: readFileSync(path.join(ROOT, d.name, 'post.html'), 'utf8') }));

test('every block of every post goes into the editor and back byte for byte, none of them locked', () => {
  const all = posts();
  assert.ok(all.length >= 26);
  const locked: string[] = [];
  let blocks = 0;
  for (const { folder, text } of all) {
    for (const b of parseArticle(text).blocks) {
      blocks++;
      const n = blockToNode(b);
      if (n.type.name === 'locked') {
        locked.push(`${folder}: ${n.attrs.why}: ${b.raw.slice(0, 90)}`);
        continue;
      }
      const el = nodeToEl(n);
      assert.ok(el, `${folder}: a ${n.type.name} wrote nothing`);
      assert.equal(serialize(el), b.raw, `${folder}: a ${b.kind} changed on the way through the editor`);
    }
  }
  assert.ok(blocks > 1000, `only ${blocks} blocks read`);
  assert.deepEqual(locked, [], 'blocks the editor would keep locked');
});

test('an untouched article saves byte for byte, with its closing section set apart', () => {
  for (const { folder, text } of posts()) {
    const a = parseArticle(text);
    const loaded = articleToDoc(a);
    const closers = [] as string[];
    loaded.doc.forEach((n) => closers.push(n.type.name));
    assert.equal(closers.filter((t) => t === 'closer').length, 1, `${folder}: one closing section`);
    const first = loaded.doc.child(closers.indexOf('closer')).firstChild!;
    assert.equal(first.type.name, 'heading', `${folder}: the closing section opens on its heading`);
    const saved = docToText(loaded.doc, a.front, loaded);
    assert.deepEqual(saved.problems, [], folder);
    assert.equal(saved.text, text, `${folder}: an untouched article came back different`);
  }
});

test('an edit changes the one block it touches, and the save re-checks the rest', () => {
  const { folder, text } = posts().find((p) => p.text.includes('\n<p>'))!;
  const a = parseArticle(text);
  const loaded = articleToDoc(a);
  // type into the first plain paragraph
  let at = -1;
  loaded.doc.descendants((n, pos) => {
    if (at < 0 && n.type.name === 'paragraph' && !n.attrs.cls && n.content.size) at = pos + 1;
    return at < 0;
  });
  const tr = loaded.state().tr.insertText('EDITED ', at);
  const saved = docToText(tr.doc, a.front, loaded);
  assert.deepEqual(saved.problems, [], folder);
  const before = text.split('\n');
  const after = saved.text!.split('\n');
  assert.equal(after.length, before.length);
  const changed = after.map((l, i) => (l === before[i] ? -1 : i)).filter((i) => i >= 0);
  assert.equal(changed.length, 1, `${folder}: one line changes`);
  assert.equal(after[changed[0]], before[changed[0]].replace('<p>', '<p>EDITED '));

  // a block the writer did not touch that would no longer write back as read stops the save, and says which
  const broken = new Map(loaded.raw);
  const victim = [...broken.keys()].find((n) => n.type.name === 'heading')!;
  broken.set(victim, `${broken.get(victim)}x`);
  const refused = docToText(tr.doc, a.front, { ...loaded, raw: broken });
  assert.equal(refused.text, null);
  assert.match(refused.problems.join('\n'), /did not touch/);
});

test('the three stored forms of a note mark are kept as written, and renumbering sources moves every mark', () => {
  const forms = [
    '<p>One<sup><a href="#s2">2</a></sup> two<a href="#s1"><sup>[1]</sup></a> three<sup><a href="#s2">[2]</a></sup> four<sup><a href="#s2">2</a>,<a href="#s1">1</a></sup>.</p>',
  ];
  const sources = '<section class="sources">\n<h2>Sources</h2>\n<ol>\n<li id="s1"><span class="src-title">A</span></li>\n<li id="s2"><span class="src-title">B</span></li>\n</ol>\n</section>';
  const text = `---\ntitle: T\n---\n${forms[0]}\n<h2>End</h2>\n<ul>\n<li>x</li>\n</ul>\n${sources}\n`;
  const a = parseArticle(text);
  const loaded = articleToDoc(a);
  const notes: number[][] = [];
  loaded.doc.descendants((n) => {
    if (n.type.name === 'note') notes.push(n.attrs.ids as number[]);
  });
  assert.deepEqual(notes, [[2], [1], [2], [2, 1]]);
  assert.equal(docToText(loaded.doc, a.front, loaded).text, text);

  // swap the two sources: s1 <-> s2, in the list and in every mark
  const tr = renumberSources(loaded.state(), [2, 1]);
  const out = docToText(tr.doc, a.front, loaded).text!;
  assert.match(out, /One<sup><a href="#s1">1<\/a><\/sup> two<a href="#s2"><sup>\[2\]<\/sup><\/a> three<sup><a href="#s1">\[1\]<\/a><\/sup> four<sup><a href="#s1">1<\/a>,<a href="#s2">2<\/a><\/sup>\./);
  assert.match(out, /<li id="s1"><span class="src-title">B<\/span><\/li>\n<li id="s2"><span class="src-title">A<\/span><\/li>/);
});

test('a new article is the blog shape in empty blocks, every one of them readable', () => {
  const text = newArticleText('2026-12-20');
  const a = parseArticle(text);
  assert.deepEqual(a.blocks.map((b) => b.kind), ['lede', 'pull', 'heading', 'paragraph', 'heading', 'paragraph', 'heading', 'paragraph', 'heading', 'bullets', 'sources']);
  assert.ok(!/>[^<\n]+</.test(text.slice(text.indexOf('\n---\n') + 5).replace('<h2>Sources</h2>', '')), 'it writes no words');
  assert.equal(a.front.find((f) => f.key === 'date')?.value, '2026-12-20');
  assert.deepEqual(a.front.map((f) => f.key), ['title', 'category', 'date', 'standfirst', 'readMinutes', 'made', 'thumbnail', 'thumbnailWidth', 'thumbnailHeight']);
  const loaded = articleToDoc(a);
  assert.equal(docToText(loaded.doc, a.front, loaded).text, text);
});

// ---------------------------------------------------------------- the article rules (spec 3), checked on every save

test('the article rules: every published article keeps all nineteen', () => {
  const blog = loadBlogContent('en');
  for (const p of blog.posts) {
    const checks = checkArticle({ text: readFileSync(path.join(p.dir, 'post.html'), 'utf8'), slug: p.slug, dir: p.dir, published: blog });
    assert.deepEqual(checks.map((c) => c.rule), [...'abcdefghijklmnoqrst']);
    assert.deepEqual(checks.filter((c) => c.status !== 'pass').map((c) => `${c.rule}: ${c.says}`), [], p.slug);
    assert.ok(checks.every((c) => c.says.length > 5), `${p.slug}: each check says something`);
  }
});

test('the article rules: each one names what is wrong, in words', () => {
  const blog = loadBlogContent('en');
  const p = blog.bySlug.get('the-most-overused-book-fonts')!;
  const dir = mkdtempSync(path.join(tmpdir(), 'desk-rules-'));
  try {
    cpSync(p.dir, dir, { recursive: true });
    const text = readFileSync(path.join(p.dir, 'post.html'), 'utf8');
    const fails = (t: string, slug = p.slug) => checkArticle({ text: t, slug, dir, published: blog }).filter((c) => c.status === 'fail').map((c) => `${c.rule}: ${c.says}`);
    assert.deepEqual(fails(text), []);
    const body = text.slice(text.indexOf('\n---\n') + 5);
    const sources = body.slice(body.indexOf('<section class="sources">'));
    const closing = body.slice(body.lastIndexOf('\n<h2>', body.indexOf('<section class="sources">')) + 1, body.indexOf('<section class="sources">'));
    const pic = body.match(/^<figure class="pic">.*$/m)![0];
    const one = (rule: string, t: string, words: RegExp, slug = p.slug) => {
      const got = fails(t, slug);
      assert.ok(got.some((f) => f.startsWith(`${rule}: `) && words.test(f)), `${rule}: ${got.join(' | ')}`);
    };
    // V, 2026-12-12: an article holds as many pull quotes as it likes, or none
    assert.ok(!fails(text.replace('<h2>', '<aside class="pull">\n<p>Two.</p>\n</aside>\n<h2>')).some((f) => f.startsWith('a: ')), 'a second pull quote passes');
    assert.ok(!fails(text.replace(/<aside class="pull">[\s\S]*?<\/aside>\n/, '')).some((f) => f.startsWith('a: ')), 'no pull quote passes');
    const nine = sources.replace(/<li id="s(\d+)">.*?<\/li>\n/g, (m, n) => (Number(n) > 9 ? '' : m));
    one('b', text.replace(sources, nine).replace(/<sup><a href="#s(1\d|[2-9]\d)">[^<]*<\/a><\/sup>/g, ''), /9 sources/);
    one('c', text.replace(closing, closing.replace(/<(ul|ol)( class="check")?>\n([\s\S]*?)<\/\1>\n/g, '<p>No list.</p>\n')), /holds no list/);
    one('d', text.replace(closing, `${closing}${pic}\n`), /closing section/);
    one('e', text.replace(/<ul class="check">\n<li>/, '<ul class="check"><li>'), /lines/);
    one('f', text.replace('</p>\n', '<sup><a href="#s99">99</a></sup></p>\n'), /#s99/);
    one('g', text.replace(/<br \/><span class="src-pub">[^\n]*?<\/span>(?=<br \/><span class="src-note">|<\/li>)/, ''), /publisher line/);
    // a publisher line with no site's name at its end: the example given is the link's own site, not a made-up one
    one('g', text.replace('The Web Almanac by HTTP Archive · almanac.httparchive.org', 'The Web Almanac by HTTP Archive'),
      /^g: s1's publisher line does not end in a site's name, as “· almanac\.httparchive\.org”\.$/);
    one('h', text.replace('<p>', '<p style="color:red">'), /style/);
    rmSync(path.join(dir, 'pic-1-640.jpg'));
    one('i', text, /pic-1-640\.jpg/);
    cpSync(path.join(p.dir, 'pic-1-640.jpg'), path.join(dir, 'pic-1-640.jpg'));
    one('j', text.replace(/^thumbnailHeight: \d+$/m, 'thumbnailHeight: 9999'), /taller than/);
    one('k', text.replace(/(<figure class="pic"><img src="pic-1\.jpg" width="\d+" height="\d+" alt=")[^"]*(")/, '$1$2'), /alt text/);
    // l, as tests/blog.test.ts checks it (review, 2026-12-07: the desk passed what the test fails). A page that placed
    // its own pictures (the test's PAGE_PLACED) has each right above its section's break, unless PAGE_BEFORE names
    // the paragraph it stands above; a new article's picture follows a paragraph or a list; none stands in the opening.
    const atHeading = text.replace(`${pic}\n`, '').replace(/(<h2>[^\n]*<\/h2>\n)/, `$1${pic}\n`);
    one('l', atHeading, /pic-1\.jpg does not close its section: its page put each picture right above its section's break/);
    one('l', atHeading, /heading/, 'a-new-article');
    const inOpening = text.replace(`${pic}\n`, '').replace(/(\n---\n<p>[^\n]*\n)/, `$1${pic}\n`);
    assert.ok(inOpening.indexOf(pic) < inOpening.indexOf('<h2>'), 'the picture is above the first heading');
    one('l', inOpening, /pic-1\.jpg stands in the opening, above the first heading: a picture goes in a section/, 'a-new-article');
    one('l', inOpening, /opening/);
    // PAGE_BEFORE read from the test as it is: short-form's pic-1 stands above "Judge the length…"
    const short = 'publishing-short-form-digital-books';
    one('l', text, /pic-1\.jpg stands above its section's break: its page put it above the paragraph that begins “Judge the length”/, short);
    const aboveJudge = text.replace(`${pic}\n<hr />`, `${pic}\n<p>Judge the length of it.</p>\n<hr />`);
    assert.notEqual(aboveJudge, text);
    const l = fails(aboveJudge, short).find((f) => f.startsWith('l: '))!;
    assert.ok(!l.includes('pic-1.jpg') && l.includes('pic-2.jpg'), l);
    one('m', text.replace('</p>\n', '<a href="/blog/no-such-post">x</a></p>\n'), /no-such-post/);
    one('n', text.replace(/^title: .*\n/m, ''), /title/);
    one('o', text.replace(/^date: .*$/m, `date: ${blog.posts.find((q) => q.slug !== p.slug)!.date}`), /already has/);
    // q to t, the v7 prompt's sourcing rules (V, 2026-12-07: "All sources go in the end - no links on the article text";
    // "Keep 1 beuk quote per article"; a pull quote never repeated; two sources never share a link)
    one('q', text.replace('</p>\n', ' <a href="https://example.org/guide">the guide</a></p>\n'), /^q: “the guide” links to example\.org in the article text: a source goes in the Sources list at the end/);
    assert.ok(!fails(text.replace('</p>\n', ' <a href="/blog/free-fonts-ebooks">fonts</a></p>\n')).some((f) => f.startsWith('q: ')), 'a link to another post is no source');
    const ours = '<aside class="pull">\n<p>Ours, one.</p>\n</aside>\n';
    assert.ok(!fails(text.replace('<h2>', `${ours}<h2>`)).some((f) => f.startsWith('r: ')), 'one Beuk line passes');
    one('r', text.replace('<h2>', `${ours}<h2>`).replace(/(<h2>[^\n]*<\/h2>\n<p>[^\n]*<\/p>\n)/, '$1<aside class="pull">\n<p>Ours, two.</p>\n</aside>\n'), /^r: 2 Beuk lines .*“Ours, one\.”, “Ours, two\.”; an article holds one at most\.$/);
    const pull = text.match(/<aside class="pull">[\s\S]*?<\/aside>\n/)![0];
    one('s', text.replace('<h2>', `${pull}<h2>`), /^s: The pull quote “I think people who don’t like Comic Sans/);
    const [l1, l2] = [...sources.matchAll(/<li id="(s\d+)">.*?href="([^"]+)"/g)].slice(0, 2).map((m) => m[2]);
    one('t', text.replace(`href="${l2}"`, `href="${l1}"`), /^t: Sources s1 and s2 share one link/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------- what the editor does to blocks

/** An article's state as the editor holds it, the closing section kept apart after every change. */
function editing(text: string) {
  const a = parseArticle(text);
  const loaded = articleToDoc(a);
  let state = EditorState.create({ doc: loaded.doc, plugins: [closerPlugin()] });
  const run = (tr: Transaction | null | string) => {
    assert.ok(tr && typeof tr !== 'string', `refused: ${tr}`);
    state = state.applyTransaction(tr as Transaction).state;
    return state;
  };
  const at = (pred: (n: PMNode) => boolean) => {
    const b = placed(state.doc).find((x) => pred(x.node))!;
    state = state.apply(state.tr.setSelection(selectionAt(state.doc, b.pos)));
    return b;
  };
  const save = () => docToText(state.doc, a.front, loaded);
  return { get state() { return state; }, run, at, save, loaded };
}
const fonts = () => readFileSync(path.join(ROOT, '2026-12-06-the-most-overused-book-fonts', 'post.html'), 'utf8');

test('the palette: the 20 blocks in their six groups, each one a block the blog reads', () => {
  assert.deepEqual([...new Set(PALETTE.map((e) => e.group))], ['Text', 'Quotes', 'Lists', 'Boxes and data', 'Pictures and breaks', 'Ending']);
  assert.deepEqual(PALETTE.map((e) => e.name), ['Paragraph', 'Lede', 'Heading', 'Sub-heading', 'Label', 'Pull quote', 'Quote', 'Excerpt', 'Featured quote',
    'Bullet list', 'Numbered list', 'Check list', 'Numbered checks', 'Example box', 'Table', 'Code block', 'Picture', 'Section break', 'Closing card', 'Sources']);
  const kinds: Record<string, string> = {
    Paragraph: 'paragraph', Lede: 'lede', Heading: 'heading', 'Sub-heading': 'subheading', Label: 'label', 'Pull quote': 'pull', Quote: 'quote',
    Excerpt: 'excerpt', 'Bullet list': 'bullets', 'Numbered list': 'numbered', 'Check list': 'checks', 'Numbered checks': 'numbered-checks',
    'Example box': 'example', Table: 'table', 'Section break': 'break', 'Featured quote': 'featured', 'Code block': 'code',
  };
  for (const e of PALETTE.filter((x) => x.make)) {
    const written = serialize(nodeToEl(e.make!())!);
    const [b] = parseArticle(`---\ntitle: T\n---\n${written}\n`).blocks;
    assert.equal(b.kind, kinds[e.name], `${e.name}: ${written}`);
    assert.equal(b.raw, written);
  }
  const ed = editing(fonts());
  const closing = closingIndex(flatten(ed.state.doc));
  const why = (name: string, i: number) => whyNot(PALETTE.find((e) => e.name === name)!, ed.state, i);
  assert.equal(why('Lede', 0), null);
  assert.match(why('Lede', 3)!, /opens the article/);
  assert.equal(why('Pull quote', 3), null, 'a second pull quote is offered (V, 2026-12-12)');
  assert.match(why('Picture', closing + 1)!, /closing section/);
  assert.equal(why('Picture', closing), null, 'right before the closing heading is the section before it');
  // review, 2026-12-07: the blog's test fails a picture above the first heading
  const first = flatten(ed.state.doc).findIndex((n) => n.type.name === 'heading');
  assert.match(why('Picture', first)!, /^No picture in the opening, above the first heading: it goes in a section\.$/);
  assert.equal(why('Picture', first + 1), null);
  assert.match(why('Closing card', 3)!, /Make this the closing section/);
  assert.match(why('Sources', 3)!, /Sources panel/);
});

test('the closing card takes no example box and no table, from the menu or by the arrows: blog.css sets their words cream on a light ground there (V, 2026-12-07)', () => {
  const ed = editing(fonts());
  const closing = closingIndex(flatten(ed.state.doc));
  const why = (name: string, i: number) => whyNot(PALETTE.find((e) => e.name === name)!, ed.state, i);
  for (const name of ['Example box', 'Table']) {
    assert.equal(why(name, closing + 1), 'Not in the closing card: the blog sets its words cream on a light ground there. It goes in a section before.', name);
    assert.equal(why(name, closing), null, `${name}: right before the closing heading is the section before it`);
  }
  // a featured quote: dark teal on the dark card (V, 2026-12-07)
  assert.equal(why('Featured quote', closing + 1), 'Not in the closing card: the blog sets its words dark teal on the dark card there. It goes in a section before.');
  assert.equal(why('Featured quote', closing), null);
  // what reads well in the card is offered there as before
  for (const name of ['Paragraph', 'Label', 'Sub-heading', 'Quote', 'Excerpt', 'Bullet list', 'Numbered list', 'Check list']) assert.equal(why(name, closing + 1), null, name);
  // a box right above the closing heading: down would put it in the card, so the arrow does nothing; up moves it
  ed.run(insertBlock(ed.state, closing, PALETTE.find((e) => e.name === 'Example box')!.make!()));
  assert.equal(current(ed.state)!.node.type.name, 'example');
  assert.equal(moveBlock(ed.state, 1), null);
  // nor does the closing heading move up past it, which would take it into the card the same way
  const heading = flatten(ed.state.doc)[current(ed.state)!.index + 1];
  assert.equal(heading.type.name, 'heading');
  ed.at((n) => n === heading);
  assert.equal(moveBlock(ed.state, -1), null);
  ed.at((n) => n.type.name === 'example');
  assert.notEqual(moveBlock(ed.state, -1), null);
});

test('a featured quote: read and written back byte for byte, its cite added and taken away, made from the menu (V, 2026-12-07)', () => {
  const src = fonts();
  const featured = '<blockquote class="featured">“Words worth a second look.”<cite>Someone, <i>A Book</i></cite></blockquote>';
  const at = src.indexOf('<hr />');
  const text = `${src.slice(0, at)}${featured}
${src.slice(at)}`;
  const block = parseArticle(text).blocks.find((b) => b.raw === featured)!;
  assert.equal(block.kind, 'featured');
  // a class the blog does not serve on a quote is not a featured quote: it stays as written, locked
  assert.equal(parseArticle(text.replace('class="featured"', 'class="shout"')).blocks.find((b) => b.raw.startsWith('<blockquote class="shout"'))!.kind, 'locked');
  const ed = editing(text);
  assert.deepEqual(ed.save().problems, []);
  assert.equal(ed.save().text, text, 'read and written back, byte for byte');
  ed.at((n) => n.type.name === 'featured');
  ed.run(toggleCite(ed.state));
  assert.ok(ed.save().text!.includes('<blockquote class="featured">“Words worth a second look.”</blockquote>'), 'its cite taken away');
  ed.run(toggleCite(ed.state));
  ed.run(ed.state.tr.insertText('Someone else'));
  assert.ok(ed.save().text!.includes('<blockquote class="featured">“Words worth a second look.”<cite>Someone else</cite></blockquote>'), 'and a new one added');
  // from the menu, after the first paragraph: an empty featured quote, as many as the writer likes
  const menu = PALETTE.find((e) => e.name === 'Featured quote')!;
  assert.equal(whyNot(menu, ed.state, 3), null, 'a second one is offered');
  assert.equal(serialize(nodeToEl(menu.make!())!), '<blockquote class="featured"></blockquote>');
  // saved empty and opened again, a quote or a featured quote is still one to write in: before caf0e32b an empty
  // quote came back locked ("the editor cannot hold it"), its missing last child read as a cite
  for (const empty of ['<blockquote></blockquote>', '<blockquote class="featured"></blockquote>']) {
    const doc = editing(`---\ntitle: T\n---\n<p>Words.</p>\n${empty}\n`);
    const kinds: string[] = [];
    doc.state.doc.forEach((n) => kinds.push(n.type.name));
    assert.deepEqual(kinds, ['paragraph', empty.includes('featured') ? 'featured' : 'quote'], empty);
    assert.equal(doc.save().text, `---\ntitle: T\n---\n<p>Words.</p>\n${empty}\n`);
  }
});

test('a code block: read and written back byte for byte, its lines, spaces and characters kept; typed into; made from the menu (V, 2026-12-20)', () => {
  const src = fonts();
  const code = '<pre><code>body {<br />  font-family: "Literata", Georgia, serif;<br />  margin: 0 &lt;auto&gt; &amp; more;<br /><br />}</code></pre>';
  const at = src.indexOf('<hr />');
  const text = `${src.slice(0, at)}${code}\n${src.slice(at)}`;
  assert.equal(parseArticle(text).blocks.find((b) => b.raw === code)!.kind, 'code');
  // anything else in a pre is not a code block the desk writes: kept as stored, locked
  for (const other of ['<pre class="x"><code>a</code></pre>', '<pre><code><b>a</b></code></pre>', '<pre>a</pre>', '<pre><code class="css">a</code></pre>']) {
    assert.equal(parseArticle(`---\ntitle: T\n---\n${other}\n`).blocks[0].kind, 'locked', other);
  }
  const ed = editing(text);
  assert.deepEqual(ed.save().problems, []);
  assert.equal(ed.save().text, text, 'read and written back, byte for byte');
  const node = flatten(ed.state.doc).find((n) => n.type.name === 'code_block')!;
  assert.equal(node.textContent, 'body {\n  font-family: "Literata", Georgia, serif;\n  margin: 0 <auto> & more;\n\n}', 'its lines as typed');
  // typed: new lines and leading spaces go in as written, the block still one stored line
  const b = ed.at((n) => n.type.name === 'code_block');
  ed.run(ed.state.tr.insertText('/* the body */\n', b.pos + 1));
  const saved = ed.save().text!;
  assert.ok(saved.includes('<pre><code>/* the body */<br />body {<br />  font-family'), 'a typed line, then the code');
  assert.equal(parseArticle(saved).blocks.filter((x) => x.kind === 'code').length, 1);
  // from the menu: an empty one, read back as a code block; not in the closing card
  const menu = PALETTE.find((e) => e.name === 'Code block')!;
  assert.equal(serialize(nodeToEl(menu.make!())!), '<pre><code></code></pre>');
  const closing = closingIndex(flatten(ed.state.doc));
  assert.match(whyNot(menu, ed.state, closing + 1)!, /^Not in the closing card/);
  assert.equal(whyNot(menu, ed.state, closing), null);
});

test('a picture pair: two pictures one after the other made a pair under the first one\'s caption, and two again (V, 2026-12-20)', () => {
  const src = fonts();
  const pic3 = src.split('\n').find((l) => l.includes('src="pic-3.jpg"'))!;
  const second = '<figure class="pic"><img src="pic-5.jpg" width="1600" height="1600" alt="A second picture, described for a reader who cannot see it." /></figure>';
  const text = src.replace(`${pic3}\n`, `${pic3}\n${second}\n`);
  const ed = editing(text);
  // only from a picture, and only with a picture right after it
  ed.at((n) => n.type.name === 'paragraph');
  assert.equal(pairPictures(ed.state), 'Select a picture first.');
  ed.at((n) => n.type.name === 'picture' && n.attrs.src === 'pic-5.jpg');
  assert.match(pairPictures(ed.state) as string, /two pictures one after the other/);
  // a pair has one caption: a second picture that has its own is refused, never dropped
  const captioned = editing(text.replace(second, second.replace('</figure>', '<figcaption>Its own words.</figcaption></figure>')));
  captioned.at((n) => n.type.name === 'picture' && n.attrs.src === 'pic-3.jpg');
  assert.match(pairPictures(captioned.state) as string, /take the second picture’s caption off first/);
  ed.at((n) => n.type.name === 'picture' && n.attrs.src === 'pic-3.jpg');
  ed.run(pairPictures(ed.state));
  const paired = ed.save().text!;
  const caption = /<figcaption>(.*?)<\/figcaption>/.exec(pic3)![1];
  const line = paired.split('\n').find((l) => l.startsWith('<figure class="pic pair">'))!;
  assert.equal(line, `<figure class="pic pair">${/<img [^>]*\/>/.exec(pic3)![0]}${/<img [^>]*\/>/.exec(second)![0]}<figcaption>${caption}</figcaption></figure>`);
  assert.equal(paired.split('\n').length, text.split('\n').length - 1, 'two lines became one');
  // read again, it is a pair, and comes back byte for byte
  assert.equal(parseArticle(paired).blocks.find((x) => x.raw === line)!.kind, 'pair');
  const again = editing(paired);
  assert.deepEqual(again.save(), { text: paired, problems: [] });
  // two pictures again: the caption goes back with the first, and the article is as it was
  again.at((n) => n.type.name === 'picture_pair');
  again.run(splitPair(again.state));
  assert.equal(again.save().text, text);
});

test('inserting, moving and deleting a block: the closing section follows, and every other block keeps its bytes', () => {
  const ed = editing(fonts());
  const before = fonts().split('\n');
  // move the first paragraph down past its neighbour, and back: the file is as it was
  ed.at((n) => n.type.name === 'paragraph' && !n.attrs.cls);
  const i = current(ed.state)!.index;
  const was = flatten(ed.state.doc);
  ed.run(moveBlock(ed.state, 1));
  assert.equal(current(ed.state)!.index, i + 1);
  const now = flatten(ed.state.doc);
  assert.equal(now[i + 1], was[i], 'the block went down one place');
  assert.equal(now[i], was[i + 1], 'and its neighbour came up');
  const moved = ed.save();
  assert.deepEqual(moved.problems, [], 'a moved block is still known as untouched, with its bytes');
  assert.notEqual(moved.text, fonts());
  assert.equal(moved.text!.split('\n').length, before.length);
  ed.run(moveBlock(ed.state, -1));
  assert.equal(ed.save().text, fonts());

  // a heading put after the closing heading makes a new closing section; deleting it gives the old one back
  const closing = closingIndex(flatten(ed.state.doc));
  ed.run(insertBlock(ed.state, closing + 2, PALETTE.find((e) => e.name === 'Heading')!.make!()));
  ed.run(ed.state.tr.insertText('A new end'));
  const wrapped: string[] = [];
  ed.state.doc.forEach((n) => wrapped.push(n.type.name));
  assert.equal(wrapped.filter((t) => t === 'closer').length, 1);
  let card: PMNode | null = null;
  ed.state.doc.forEach((n) => { if (n.type.name === 'closer') card = n; });
  assert.equal(card!.firstChild!.textContent, 'A new end', 'the new heading opens the closing card');
  assert.equal(current(ed.state)!.node.textContent, 'A new end', 'the cursor stays in the heading it typed into');
  ed.run(deleteBlock(ed.state));
  assert.equal(ed.save().text, fonts());
  // the sources are never moved or deleted as a block
  ed.at((n) => n.type.name === 'sources');
  assert.equal(deleteBlock(ed.state), null);
  assert.equal(moveBlock(ed.state, -1), null);
});

test('sections: moved, added, and made the closing one', () => {
  const ed = editing(fonts());
  const s0 = sections(ed.state.doc);
  assert.equal(s0[0].title, 'Opening');
  assert.equal(s0.filter((s) => s.closing).length, 1);
  const titles = (x: Section[]) => x.filter((s) => s.start >= 0).map((s) => s.title);
  const [first, second] = titles(s0);
  ed.run(moveSection(ed.state, s0[1].start, 1));
  assert.deepEqual(titles(sections(ed.state.doc)).slice(0, 2), [second, first]);
  ed.run(moveSection(ed.state, sections(ed.state.doc)[2].start, -1));
  assert.equal(ed.save().text, fonts(), 'moved back, the file is as it was');
  // made the closing section: it goes to the end, before the sources, and becomes the card
  ed.run(moveSection(ed.state, sections(ed.state.doc)[1].start, 'closing'));
  const s1 = sections(ed.state.doc);
  assert.equal(s1[s1.length - 1].title, first);
  assert.ok(s1[s1.length - 1].closing);
  let card = '';
  ed.state.doc.forEach((n) => { if (n.type.name === 'closer') card = n.firstChild!.textContent; });
  assert.equal(card, first);
  assert.equal(ed.state.doc.lastChild!.type.name, 'sources');
  // a new section goes in before the closing one
  ed.run(addSection(ed.state));
  const s2 = sections(ed.state.doc);
  assert.equal(s2[s2.length - 2].title, '');
  assert.equal(s2[s2.length - 1].title, first);
});

test('a block\'s kind, lists, cites, tables and example boxes, each written as a block the blog reads', () => {
  const ed = editing(fonts());
  const readable = () => {
    const out = ed.save();
    assert.deepEqual(out.problems, []);
    const locked = parseArticle(out.text!).blocks.filter((b) => b.kind === 'locked');
    assert.deepEqual(locked.map((b) => b.raw), []);
    return out.text!;
  };
  // a lede opens the article: this one opens with a plain paragraph, which may become one; nothing further down may
  ed.at((n) => n.type.name === 'paragraph');
  assert.equal(current(ed.state)!.index, 0);
  assert.ok(kindsHere(ed.state).includes('lede'));
  const later = placed(ed.state.doc).find((b) => b.index > 2 && b.node.type.name === 'paragraph' && !b.node.attrs.cls)!;
  ed.run(ed.state.tr.setSelection(selectionAt(ed.state.doc, later.pos)));
  assert.ok(!kindsHere(ed.state).includes('lede'));
  assert.equal(setTextKind(ed.state, 'lede'), null);
  ed.run(setTextKind(ed.state, 'subheading'));
  assert.match(readable(), /\n<h3>/);
  ed.run(setTextKind(ed.state, 'paragraph'));
  assert.equal(readable(), fonts());

  // a list: its kind and its start
  ed.at((n) => n.type.name === 'list');
  ed.run(setList(ed.state, 'numbered', 5));
  assert.match(readable(), /\n<ol start="5">\n<li>/);
  ed.run(setList(ed.state, 'numbered-checks', null));
  assert.match(readable(), /\n<ol class="check">\n<li>/);
  // Enter in an empty last item leaves the list
  const list = around(ed.state, schema.nodes.list)!;
  const items = list.node.childCount;
  assert.equal(leaveList(ed.state), false, 'a list item with words in it is not left');
  const end = list.pos + list.node.nodeSize - 1;
  const add = ed.state.tr.insert(end, schema.nodes.list_item.create());
  ed.run(add.setSelection(TextSelection.create(add.doc, end + 1)));
  let left: Transaction | null = null;
  assert.ok(leaveList(ed.state, (tr) => { left = tr; }));
  ed.run(left);
  assert.equal(ed.state.selection.$head.parent.type.name, 'paragraph');
  assert.equal(around(ed.state, schema.nodes.list), null, 'the cursor is out of the list');
  assert.equal(ed.state.doc.nodeAt(list.pos)!.childCount, items, 'the empty item went, the others stayed');
  assert.match(readable(), /<\/li>\n<\/ol>\n<p><\/p>\n/);

  // the pull quote's cite, off and on
  ed.at((n) => n.type.name === 'pull');
  const pullCited = (t: string) => /<aside class="pull">\n<p>[^\n]*<\/p>\n<cite>/.test(t);
  const had = pullCited(readable());
  ed.run(toggleCite(ed.state));
  assert.equal(pullCited(readable()), !had);

  // a table: a row, a column, a group row, a caption, then each taken away
  assert.equal(tableAct(ed.state, 'row'), null, 'outside a table there is nothing to change');
  ed.run(insertBlock(ed.state, 3, PALETTE.find((e) => e.name === 'Table')!.make!()));
  /** The cursor into the first cell of the table's head or body. */
  const inCell = (part: 'head' | 'body') => {
    const t = placed(ed.state.doc).find((b) => b.node.type === schema.nodes.table)!;
    const type = part === 'head' ? schema.nodes.table_head : schema.nodes.table_body;
    let at = -1;
    t.node.descendants((n, p, parent) => {
      if (at < 0 && n.type === schema.nodes.table_cell && parent) {
        const $p = ed.state.doc.resolve(t.pos + 1 + p);
        if ($p.node($p.depth - 1).type === type) at = t.pos + 1 + p;
      }
      return at < 0;
    });
    ed.run(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at + 1)));
  };
  inCell('head');
  assert.match(tableAct(ed.state, 'group') as string, /body of the table/);
  for (const [act, part] of [['row', 'body'], ['column', 'head'], ['caption', 'body']] as const) {
    inCell(part);
    ed.run(tableAct(ed.state, act));
  }
  inCell('body');
  ed.run(tableAct(ed.state, 'group'));
  const t1 = readable();
  assert.match(t1, /<div class="tablewrap">\n<table>\n<caption><\/caption>\n<thead>\n<tr><th><\/th><th><\/th><th><\/th><\/tr>\n<\/thead>\n<tbody>\n<tr class="grp"><td colspan="3"><\/td><\/tr>\n<tr><td><\/td><td><\/td><td><\/td><\/tr>\n<tr><td><\/td><td><\/td><td><\/td><\/tr>\n<\/tbody>\n<\/table>\n<\/div>/);
  inCell('body');
  ed.run(tableAct(ed.state, 'remove-column'));
  assert.match(readable(), /<tr class="grp"><td colspan="2"><\/td><\/tr>/);
  // an example box takes a list
  ed.run(insertBlock(ed.state, 3, PALETTE.find((e) => e.name === 'Example box')!.make!()));
  ed.at((n) => n.type.name === 'example');
  ed.run(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, current(ed.state)!.pos + 2)));
  assert.deepEqual(kindsHere(ed.state), ['paragraph', 'label'], 'inside a box, only paragraphs and labels');
  ed.run(addToBox(ed.state, 'list'));
  assert.match(readable(), /<div class="example">\n<p class="label"><\/p>\n<p><\/p>\n<ul>\n<li><\/li>\n<\/ul>\n<\/div>/);
});

// ---------------------------------------------------------------- the sources editor

test('the sources editor: each line read as its four parts, and one changed line written in the stored form', () => {
  const ed = editing(fonts());
  const lines = readSources(ed.state.doc);
  assert.equal(lines.length, (fonts().match(/<li id="s\d+">/g) ?? []).length);
  assert.deepEqual({ ...lines[0], note: '' }, { n: 1, title: 'Fonts', href: 'https://almanac.httparchive.org/en/2024/fonts', pub: 'The Web Almanac by HTTP Archive · almanac.httparchive.org', note: '', kept: false });
  assert.match(lines[0].note, /^Supports: web fonts on around 87% of sites/);

  ed.run(setSource(ed.state, 2, { title: 'A & B <x>', href: 'https://example.org/a?b=1&c=2', pub: 'Pub', note: 'Supports: it.' }));
  const saved = ed.save();
  assert.deepEqual(saved.problems, []);
  const was = fonts().split('\n');
  const now = saved.text!.split('\n');
  assert.equal(now.length, was.length);
  const changed = now.flatMap((l, i) => (l === was[i] ? [] : [l]));
  assert.deepEqual(changed, ['<li id="s2"><span class="src-title"><a href="https://example.org/a?b=1&amp;c=2">A &amp; B &lt;x&gt;</a></span><br /><span class="src-pub">Pub</span><br /><span class="src-note">Supports: it.</span></li>']);
  assert.deepEqual(readSources(ed.state.doc)[1], { n: 2, title: 'A & B <x>', href: 'https://example.org/a?b=1&c=2', pub: 'Pub', note: 'Supports: it.', kept: false });
  // a title with no link is the title alone
  ed.run(setSource(ed.state, 2, { title: 'Unlinked', href: '', pub: 'P', note: 'N' }));
  assert.match(ed.save().text!, /\n<li id="s2"><span class="src-title">Unlinked<\/span><br \/>/);
  // what the stored form cannot hold is refused, in words
  assert.match(setSource(ed.state, 2, { title: 'two\nlines', href: '', pub: '', note: '' }) as string, /one line/);
  assert.match(setSource(ed.state, 2, { title: 't', href: 'javascript:alert(1)', pub: '', note: '' }) as string, /https:\/\//);
  assert.match(setSource(ed.state, 999, { title: 't', href: '', pub: '', note: '' }) as string, /no source 999/);

  // a line with markup inside is kept as written: shown in words, never rewritten
  const cost = editing(readFileSync(path.join(ROOT, '2026-11-22-cost-to-self-publish', 'post.html'), 'utf8'));
  const kept = readSources(cost.state.doc).find((l) => l.kept)!;
  assert.ok(kept.title.length > 0, 'its title still reads, in words');
  assert.match(setSource(cost.state, kept.n, { title: 't', href: '', pub: '', note: '' }) as string, /kept as written/);
});

test('the sources editor: added, moved and removed, every note mark following its source', () => {
  const ed = editing(fonts());
  const count = readSources(ed.state.doc).length;
  const before = citations(ed.state.doc);
  assert.ok((before.get(1) ?? 0) > 0 && (before.get(2) ?? 0) > 0, 'the fonts article cites sources 1 and 2');
  const [t1, t2] = readSources(ed.state.doc).map((l) => l.title);

  // moved: source 1 becomes 2, and every mark goes with it
  ed.run(moveSource(ed.state, 1, 1));
  const after = citations(ed.state.doc);
  assert.equal(after.get(2), before.get(1));
  assert.equal(after.get(1), before.get(2));
  assert.deepEqual(readSources(ed.state.doc).slice(0, 2).map((l) => [l.n, l.title]), [[1, t2], [2, t1]]);
  assert.equal(moveSource(ed.state, 1, -1), null, 'the first cannot go up');
  assert.equal(moveSource(ed.state, count, 1), null, 'the last cannot go down');
  ed.run(moveSource(ed.state, 2, -1));
  assert.equal(ed.save().text, fonts(), 'moved back, the file is as it was');

  // added: an empty line, numbered next, that the rules will ask to fill
  ed.run(addSource(ed.state));
  assert.equal(readSources(ed.state.doc).length, count + 1);
  assert.match(ed.save().text!, new RegExp(`\n<li id="s${count + 1}"><span class="src-title"></span><br /><span class="src-pub"></span><br /><span class="src-note"></span></li>\n</ol>\n`));
  // removed: a cited source stays, saying why; one cited by nothing goes, and the ones after it move up
  assert.match(removeSource(ed.state, 1) as string, /cited/);
  ed.run(removeSource(ed.state, count + 1));
  assert.equal(ed.save().text, fonts());

  // cite a source: a note mark at the cursor, in the form the importer writes
  ed.at((n) => n.type.name === 'paragraph' && n.textContent.length > 0);
  assert.match(citeSource(ed.state, count + 5) as string, /no source/);
  ed.run(citeSource(ed.state, 3));
  assert.equal(citations(ed.state.doc).get(3), (before.get(3) ?? 0) + 1);
  assert.match(ed.save().text!, /<sup><a href="#s3">3<\/a><\/sup>/);
  ed.at((n) => n.type.name === 'hr');
  assert.match(citeSource(ed.state, 3) as string, /words/);

  // an article without Sources gets the section from the palette, empty, at the end
  const bare = editing(fonts().replace(/\n<section class="sources">[\s\S]*<\/section>\n/, '\n'));
  assert.equal(readSources(bare.state.doc).length, 0);
  assert.match(addSource(bare.state) as string, /Sources section/);
  bare.run(addSourcesSection(bare.state));
  assert.ok(bare.save().text!.endsWith('\n<section class="sources">\n<h2>Sources</h2>\n<ol></ol>\n</section>\n'));
  bare.run(addSource(bare.state));
  assert.equal(readSources(bare.state.doc).length, 1);
});

test('the front matter: a value changed where it stands, a new key put in the importer\'s order, a line the desk does not read kept', () => {
  const front = parseArticle(fonts()).front;
  const keys = (f: typeof front) => f.map((l) => l.key);
  const title = setFront(front, 'title', 'A New Title');
  assert.equal(getFront(title, 'title'), 'A New Title');
  assert.deepEqual(keys(title), keys(front));
  assert.equal(front.find((l) => l.key === 'title')!.value, 'The Most Overused Book Fonts', 'the old list is left as it was');
  // a key the article does not have yet goes where the importer writes it
  const without = front.filter((l) => l.key !== 'thumbnailCaption');
  const back = setFront(without, 'thumbnailCaption', 'A caption');
  assert.deepEqual(keys(back), keys(front));
  assert.equal(setFront(without, 'thumbnailCaption', ''), without, 'an empty value adds no line');
  const stamp = setFront(front, 'stampCaption', 'Set in Fraunces');
  assert.equal(keys(stamp).indexOf('stampCaption'), keys(stamp).indexOf('made') + 1);
  // a line the desk cannot read is kept, and stays where it was
  const odd = [...front.slice(0, 2), { key: '', value: '', raw: 'not a key line' }, ...front.slice(2)];
  assert.deepEqual(setFront(odd, 'category', 'Type')[2], { key: '', value: '', raw: 'not a key line' });
  // the article as written: the order the rules check
  assert.deepEqual(FRONT_ORDER.slice(0, 3), ['title', 'category', 'date']);
});

test('an article\'s own fonts: the desk offers the families the blog serves, the front matter keeps them, the page sets them (V, 2026-12-12)', () => {
  // the two lists are one list, and each family is declared by the sheet named for it
  assert.deepEqual(DESK_FONTS.map(([name, sheet, generic]) => [name, { sheet, generic }]), Object.entries(POST_FONTS));
  const sheetFile = { site: 'fonts-site.css', fonts: 'fonts.css', display: 'fonts-display.css', scripts: 'fonts-scripts.css' };
  const sheets = new Map(Object.entries(sheetFile).map(([k, f]) => [k, readFileSync(path.join(ROOT, '..', '..', '..', 'client', 'assets', 'fonts', f), 'utf8')]));
  for (const [name, sheet] of DESK_FONTS) assert.ok(sheets.get(sheet)!.includes(`font-family: '${name}'`), `${name} is declared in ${sheetFile[sheet]}`);
  assert.equal(deskFontStyle('Lora', 'Playfair Display'), fontStyle('Lora', 'Playfair Display'));
  assert.equal(deskFontStyle('', 'Cinzel'), fontStyle(null, 'Cinzel'));
  assert.equal(fontStyle(null, null), '');
  assert.deepEqual(fontSheets(['Karla', null]), [], 'a face of the blog\'s own sheet asks for no other');
  assert.deepEqual(fontSheets(['Lora', 'Pinyon Script']), ['/assets/fonts/fonts.css', '/assets/fonts/fonts-display.css']);

  const blog = loadBlogContent('en');
  const p = blog.posts[0];
  // an article that names none is the page it was
  const plain = renderBlogPost(testConfig(), blog, p);
  assert.ok(plain.includes('<article class="post">') && !plain.includes('/assets/fonts/fonts.css'));
  const set = renderBlogPost(testConfig(), blog, { ...p, bodyFont: 'Lora', headingFont: 'Abril Fatface' });
  assert.ok(set.includes(`<article class="post" style="--book:'Lora','Literata',serif;--post-head:'Abril Fatface','Literata',serif">`), set.match(/<article class="post"[^>]*>/)?.[0]);
  assert.ok(set.includes('<link rel="stylesheet" href="/assets/fonts/fonts.css" />') && set.includes('<link rel="stylesheet" href="/assets/fonts/fonts-display.css" />'));

  // the front matter: the two keys before importedFrom, a font the blog does not serve refused in words
  const text = readFileSync(path.join(p.dir, 'post.html'), 'utf8');
  const a = parseArticle(text);
  const front = setFront(setFront(a.front, 'headingFont', 'Cinzel'), 'bodyFont', 'Lora');
  const keys = front.map((l) => l.key);
  assert.equal(keys.indexOf('headingFont'), keys.indexOf('bodyFont') + 1);
  if (keys.includes('importedFrom')) assert.equal(keys.indexOf('importedFrom'), keys.indexOf('headingFont') + 1);
  const dir = mkdtempSync(path.join(tmpdir(), 'desk-fonts-'));
  try {
    cpSync(p.dir, dir, { recursive: true });
    const fails = (t: string) => checkArticle({ text: t, slug: p.slug, dir, published: blog }).filter((c) => c.status === 'fail').map((c) => `${c.rule}: ${c.says}`);
    const at = text.indexOf('\n---\n');
    const withFonts = (body: string) => (text.includes('\nimportedFrom: ') ? text.replace('\nimportedFrom: ', `\nbodyFont: ${body}\nimportedFrom: `) : `${text.slice(0, at)}\nbodyFont: ${body}${text.slice(at)}`);
    assert.deepEqual(fails(withFonts('Lora')), []);
    assert.ok(fails(withFonts('Comic Sans MS')).some((f) => f.startsWith('n: ') && /not a font the blog serves/.test(f)), fails(withFonts('Comic Sans MS')).join(' | '));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bold and italic: on writes strong and em, off takes away either stored form; a link is set, changed and taken away', () => {
  const doc = (inner: string) => editing(`---\ntitle: T\n---\n<p>${inner}</p>\n`);
  const select = (ed: ReturnType<typeof editing>, from: number, to: number) => ed.run(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, from, to)));
  const body = (ed: ReturnType<typeof editing>) => ed.save().text!.split('---\n')[2];

  const ed = doc('one two three');
  select(ed, 5, 8);
  assert.equal(active(ed.state, BOLD), false);
  assert.ok(toggleOf(BOLD)(ed.state, (tr) => ed.run(tr)));
  assert.equal(body(ed), '<p>one <strong>two</strong> three</p>\n');
  assert.ok(toggleOf(ITALIC)(ed.state, (tr) => ed.run(tr)));
  assert.equal(body(ed), '<p>one <strong><em>two</em></strong> three</p>\n');
  assert.ok(toggleOf(BOLD)(ed.state, (tr) => ed.run(tr)));
  assert.ok(toggleOf(ITALIC)(ed.state, (tr) => ed.run(tr)));
  assert.equal(body(ed), '<p>one two three</p>\n');

  // the article's own <b> and <i> show as on, and come off
  const old = doc('one <b>two</b> <i>three</i>');
  select(old, 5, 8);
  assert.ok(active(old.state, BOLD));
  toggleOf(BOLD)(old.state, (tr) => old.run(tr));
  select(old, 9, 14);
  assert.ok(active(old.state, ITALIC));
  toggleOf(ITALIC)(old.state, (tr) => old.run(tr));
  assert.equal(body(old), '<p>one two three</p>\n');

  // a link: set on the words selected, changed with the cursor inside it, taken away
  const ln = doc('see the guide here');
  select(ln, 9, 14);
  ln.run(setLink(ln.state, 'https://example.org/guide'));
  assert.equal(body(ln), '<p>see the <a href="https://example.org/guide">guide</a> here</p>\n');
  select(ln, 11, 11);
  assert.equal(linkRange(ln.state)?.href, 'https://example.org/guide');
  ln.run(setLink(ln.state, '/blog/free-fonts-ebooks'));
  assert.equal(body(ln), '<p>see the <a href="/blog/free-fonts-ebooks">guide</a> here</p>\n');
  select(ln, 14, 14);
  assert.equal(linkRange(ln.state)?.href, '/blog/free-fonts-ebooks', 'the cursor right after a link is still at it');
  ln.run(setLink(ln.state, ''));
  assert.equal(body(ln), '<p>see the guide here</p>\n');
  assert.match(setLink(ln.state, 'javascript:alert(1)') as string, /https:\/\//);
  assert.match(setLink(ln.state, 'https://example.org') as string, /Select the words/);

  // a double-click in Chrome on Windows selects the word and the space after it; no published link (0 of 576,
  // 2026-12-07) starts or ends with a space, so the link takes the words only
  const sp = doc('see the guide here');
  select(sp, 8, 15);
  sp.run(setLink(sp.state, 'https://example.org/guide'));
  assert.equal(body(sp), '<p>see the <a href="https://example.org/guide">guide</a> here</p>\n');
  select(sp, 4, 5);
  assert.match(setLink(sp.state, 'https://example.org') as string, /Select the words/, 'a selection of spaces only links nothing');
});

test('blog desk editor: the paste rules read what a document copied from Google Docs holds', () => {
  // the browser's own paste is in blog-desk-browser (it needs playwright-core); these are the rules it runs on
  type Rule = { tag?: string; style?: string; context?: string; skip?: boolean; getAttrs?: (x: unknown) => unknown };
  const rules = (spec: { parseDOM?: readonly unknown[] }) => (spec.parseDOM ?? []) as Rule[];
  const styled = (style: string) => ({ getAttribute: (n: string) => (n === 'style' ? style : null), classList: { contains: () => false } });
  const takes = (r: Rule | undefined, x: unknown) => !!r && (!r.getAttrs || r.getAttrs(x) !== false);

  // Docs wraps all it copies in <b style="font-weight:normal">: that b is no bold; an article's own <b> is
  const b = rules(schema.marks.b.spec).find((r) => r.tag === 'b');
  assert.equal(takes(b, styled('font-weight:normal;')), false);
  assert.equal(takes(b, styled('font-weight: 400')), false);
  assert.equal(takes(b, styled('')), true);
  // a <b> that says its weight is read by the weight alone: <b style="font-weight:700"> came in as both b and strong
  // (seen in the browser, 2026-12-07, written <strong><b>…</b></strong>)
  assert.equal(takes(b, styled('font-weight:700')), false);
  assert.equal(takes(b, styled('color: red; font-weight: bold')), false);
  assert.equal(takes(b, styled('color: red')), true);
  // Docs marks bold and italic with a style: they come in as the toolbar writes them, strong and em
  const weight = rules(schema.marks.strong.spec).find((r) => r.style === 'font-weight');
  for (const [value, bold] of [['700', true], ['bold', true], ['600', true], ['400', false], ['normal', false]] as const) {
    assert.equal(takes(weight, value), bold, `font-weight:${value}`);
  }
  assert.ok(rules(schema.marks.em.spec).some((r) => r.style === 'font-style=italic'));
  // Docs puts each list line in a <p>: inside a list item the <p> is passed over and its words kept
  assert.ok(rules(schema.nodes.list_item.spec).some((r) => r.tag === 'p' && r.context === 'list_item/' && r.skip === true));
});

test('blog desk editor: no key, cut or paste takes the Sources section away; Undo may take back an added one', () => {
  // review, 2026-12-07: ArrowDown onto the section node-selects it, and one typed letter replaced all 24 sources
  const refused: string[] = [];
  const plugins = [history(), closerPlugin(), keepSources(() => refused.push('refused'))];
  let state = EditorState.create({ doc: articleToDoc(parseArticle(fonts())).doc, plugins });
  const at = sourcesAt(state.doc)!;
  state = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, at.pos)));
  const before = state.doc;
  const x = () => schema.nodes.paragraph.create(null, schema.text('x'));
  // a letter typed, Backspace, and everything selected then typed over
  assert.ok(state.apply(state.tr.replaceSelectionWith(x())).doc.eq(before), 'a letter typed over the section');
  assert.ok(state.apply(state.tr.deleteSelection()).doc.eq(before), 'Backspace');
  assert.ok(state.apply(state.tr.setSelection(new AllSelection(state.doc)).replaceSelectionWith(x())).doc.eq(before), 'all typed over');
  assert.equal(refused.length, 3, 'each one is refused in words, not silently');
  // what changes the section and keeps it still goes through: the sources editor's own work
  const edited = state.apply(addSource(state) as Transaction);
  assert.equal(readSources(edited.doc).length, readSources(before).length + 1);

  // an article with no Sources section yet: "Add the Sources section", then Undo, takes it away again
  const bare = fonts().replace(/<section class="sources">[\s\S]*?<\/section>\n/, '');
  let fresh = EditorState.create({ doc: articleToDoc(parseArticle(bare)).doc, plugins });
  assert.equal(sourcesAt(fresh.doc), null);
  fresh = fresh.apply(addSourcesSection(fresh));
  assert.ok(sourcesAt(fresh.doc));
  assert.ok(undo(fresh, (tr) => { fresh = fresh.apply(tr); }));
  assert.equal(sourcesAt(fresh.doc), null);
});

test('blog desk editor: words pasted into a table\'s cell or caption stay in it, as one line', () => {
  // review, 2026-12-07: two paragraphs pasted into a cell split the table in two (a cell holds one line of words)
  const ed = editing(fonts());
  ed.run(insertBlock(ed.state, 3, PALETTE.find((e) => e.name === 'Table')!.make!()));
  const strong = schema.marks.strong.create();
  const pasted = new Slice(Fragment.from([
    schema.nodes.paragraph.create(null, [schema.text('One '), schema.text('bold', [strong])]),
    schema.nodes.paragraph.create(),
    schema.nodes.paragraph.create(null, schema.text('Two.')),
  ]), 1, 1);
  const tables = (doc: PMNode) => {
    let n = 0;
    doc.descendants((x) => {
      if (x.type.name === 'table') n += 1;
    });
    return n;
  };
  const into = (name: string, k = 0) => {
    const at: number[] = [];
    ed.state.doc.descendants((x, pos) => {
      if (x.type.name === name) at.push(pos);
    });
    ed.run(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, at[k] + 1)));
  };
  const before = tables(ed.state.doc);
  // as ProseMirror would paste it, the table is split: what the review saw
  into('table_cell', 2);
  assert.ok(tables(ed.state.tr.replaceSelection(pasted).doc) > before, 'ProseMirror alone splits the table');
  ed.run(ed.state.tr.replaceSelection(oneLinePaste(pasted, ed.state.selection.$from)));
  assert.equal(tables(ed.state.doc), before);
  let cell!: PMNode;
  ed.state.doc.descendants((x) => {
    if (x.type.name === 'table_cell' && x.textContent) cell = x;
  });
  assert.equal(cell.textContent, 'One bold Two.', 'the words, in order, a space between blocks');
  assert.ok(cell.child(1).marks.some((m) => m.type === strong.type) && cell.child(1).text === 'bold', 'and their marks');
  // a caption the same; anywhere else the paste is ProseMirror's own
  const table = placed(ed.state.doc).find((b) => b.node.type.name === 'table')!;
  ed.run(tableAct(ed.state, 'caption') as Transaction);
  into('table_caption');
  ed.run(ed.state.tr.replaceSelection(oneLinePaste(pasted, ed.state.selection.$from)));
  assert.equal(tables(ed.state.doc), before);
  assert.equal(placed(ed.state.doc).find((b) => b.pos === table.pos)!.node.firstChild!.textContent, 'One bold Two.');
  ed.at((n) => n.type.name === 'paragraph' && !n.attrs.cls);
  assert.equal(oneLinePaste(pasted, ed.state.selection.$from), pasted);
});

test('a finding opens in the editor at the words it quotes (slice 3: "Open in editor")', () => {
  const doc = articleToDoc(parseArticle(readFileSync(path.join(ROOT, '2026-12-06-the-most-overused-book-fonts', 'post.html'), 'utf8'))).doc;
  // the opening paragraph (not marked as the lede: the very thing the editor's shape.lede finding is about)
  const lede = 'You open your manuscript, look at the font menu, and pick the name you know.';
  const at = findWords(doc, lede)!;
  assert.equal(doc.textBetween(at.from, at.to), lede);
  assert.equal(doc.resolve(at.from).parent.type.name, 'paragraph');
  // the words as the editor quotes them may wrap or space differently
  assert.deepEqual(findWords(doc, '  You   open your\nmanuscript, '), { from: at.from, to: findWords(doc, 'You open your manuscript,')!.to });
  const h = findWords(doc, 'Before you publish: a short checklist')!;
  assert.equal(doc.resolve(h.from).parent.type.name, 'heading');
  // across a mark: words that run from plain text into marked text
  let needle = '';
  doc.descendants((n) => {
    if (needle || !n.isTextblock) return !needle;
    n.forEach((c, _o, i) => {
      const prev = i > 0 ? n.child(i - 1) : null;
      if (!needle && c.isText && c.marks.length && prev?.isText && !prev.marks.length && prev.text!.length > 12 && c.text!.length > 4) needle = prev.text!.slice(-12) + c.text!.slice(0, 5);
    });
    return false;
  });
  assert.ok(needle, 'the article has a marked run after plain words');
  const across = findWords(doc, needle)!;
  assert.equal(doc.textBetween(across.from, across.to), needle);
  // nothing to find: the editor opens as it always does
  assert.equal(findWords(doc, 'words that are nowhere in this article'), null);
  assert.equal(findWords(doc, '1. How a font becomes overused | 2. Times New Roman: the newspaper serif'), null);
  assert.equal(findWords(doc, '   '), null);
});
