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
import { articleToDoc, blockToNode, docToText, newArticleText, nodeToEl, renumberSources } from '../tools/blog/desk/editor/convert.js';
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
  const after = saved.text.split('\n');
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

test('the article rules: every published article keeps all fifteen', () => {
  const blog = loadBlogContent('en');
  for (const p of blog.posts) {
    const checks = checkArticle({ text: readFileSync(path.join(p.dir, 'post.html'), 'utf8'), slug: p.slug, dir: p.dir, published: blog });
    assert.deepEqual(checks.map((c) => c.rule), [...'abcdefghijklmno']);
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
    one('a', text.replace('<h2>', '<aside class="pull">\n<p>Two.</p>\n</aside>\n<h2>'), /2 pull quotes/);
    const nine = sources.replace(/<li id="s(\d+)">.*?<\/li>\n/g, (m, n) => (Number(n) > 9 ? '' : m));
    one('b', text.replace(sources, nine).replace(/<sup><a href="#s(1\d|[2-9]\d)">[^<]*<\/a><\/sup>/g, ''), /9 sources/);
    one('c', text.replace(closing, closing.replace(/<(ul|ol)( class="check")?>\n([\s\S]*?)<\/\1>\n/g, '<p>No list.</p>\n')), /holds no list/);
    one('d', text.replace(closing, `${closing}${pic}\n`), /closing section/);
    one('e', text.replace(/<ul class="check">\n<li>/, '<ul class="check"><li>'), /lines/);
    one('f', text.replace('</p>\n', '<sup><a href="#s99">99</a></sup></p>\n'), /#s99/);
    one('g', text.replace(/<br \/><span class="src-pub">[^\n]*?<\/span>(?=<br \/><span class="src-note">|<\/li>)/, ''), /publisher line/);
    one('h', text.replace('<p>', '<p style="color:red">'), /style/);
    rmSync(path.join(dir, 'pic-1-640.jpg'));
    one('i', text, /pic-1-640\.jpg/);
    cpSync(path.join(p.dir, 'pic-1-640.jpg'), path.join(dir, 'pic-1-640.jpg'));
    one('j', text.replace(/^thumbnailHeight: \d+$/m, 'thumbnailHeight: 9999'), /taller than/);
    one('k', text.replace(/(<figure class="pic"><img src="pic-1\.jpg" width="\d+" height="\d+" alt=")[^"]*(")/, '$1$2'), /alt text/);
    // a page that placed its own pictures (the test's PAGE_PLACED) may stand one above a paragraph; a new article's may not
    const atHeading = text.replace(`${pic}\n`, '').replace(/(<h2>[^\n]*<\/h2>\n)/, `$1${pic}\n`);
    assert.ok(!fails(atHeading).some((f) => f.startsWith('l: ')), 'page-placed: a picture above a paragraph');
    one('l', atHeading, /heading/, 'a-new-article');
    one('m', text.replace('</p>\n', '<a href="/blog/no-such-post">x</a></p>\n'), /no-such-post/);
    one('n', text.replace(/^title: .*\n/m, ''), /title/);
    one('o', text.replace(/^date: .*$/m, `date: ${blog.posts.find((q) => q.slug !== p.slug)!.date}`), /already has/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
