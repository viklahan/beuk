/* A section's opening small caps end with its first sentence (V, 2026-12-16: "The small caps has to end where the
   period is. We are starting the 2nd sentence in small caps on the same line."). blog.css still sets the first line
   in small caps; the renderer and the desk's editor wrap the words after the first sentence in span.rest, which
   blog.css sets back to plain letters. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { loadBlogContent } from '../src/blog/content.js';
import { leadInEnd, withLeadInEnds, withRestSpan } from '../src/blog/leadin.js';
import { renderBlogPost } from '../src/blog/render.js';
import { leadInEnd as editorLeadInEnd, restOf } from '../tools/blog/desk/editor/leadin.js';
import { schema } from '../tools/blog/desk/editor/schema.js';
import { testConfig } from './helpers.js';

const at = (s: string) => { const i = leadInEnd(s); return i === null ? null : s.slice(0, i); };

test('leadin: the first sentence ends at its full stop, question or exclamation mark, with its closing quotes', () => {
  assert.equal(at('Defaults do not die. They are replaced.'), 'Defaults do not die.');
  assert.equal(at('Is it late? Never.'), 'Is it late?');
  assert.equal(at('Stop! Now.'), 'Stop!');
  assert.equal(at('He said “wait.” Then he left.'), 'He said “wait.”');
  assert.equal(at('It trailed off… And then?'), 'It trailed off…');
  assert.equal(at('(As noted.) Next one.'), '(As noted.)');
  assert.equal(at('One sentence only.'), null);
  assert.equal(at('One sentence, then a space. '), null);
  assert.equal(at('No full stop at all'), null);
});

test('leadin: a short form, an initial, a number or a lower-case word after it ends nothing', () => {
  assert.equal(at('Ask Mr. Smith about it. He knows.'), 'Ask Mr. Smith about it.');
  assert.equal(at('Fonts, e.g. Garamond, last. They do.'), 'Fonts, e.g. Garamond, last.');
  assert.equal(at('J. K. Rowling wrote it. Then more.'), 'J. K. Rowling wrote it.');
  assert.equal(at('It costs 3.50 a month. Or less.'), 'It costs 3.50 a month.');
  assert.equal(at('Books, films etc. and more. Then this.'), 'Books, films etc. and more.');
  assert.equal(at('See ch. 4 for it. Then go on.'), 'See ch. 4 for it.');
});

test('leadin: the rest is wrapped, and an element open at the cut is closed before the span and opened again in it', () => {
  assert.equal(withRestSpan('First one. Second one.'), 'First one.<span class="rest"> Second one.</span>');
  assert.equal(withRestSpan('<em>First one. Second</em> one.'), '<em>First one.</em><span class="rest"><em> Second</em> one.</span>');
  assert.equal(withRestSpan('<b>Pandoc</b> is quiet. It <a href="/x">runs</a>.'), '<b>Pandoc</b> is quiet.<span class="rest"> It <a href="/x">runs</a>.</span>');
  assert.equal(withRestSpan('Tom &amp; Jerry ran. Then&nbsp;stopped.'), 'Tom &amp; Jerry ran.<span class="rest"> Then&nbsp;stopped.</span>');
  assert.equal(withRestSpan('Line one.<br />Line two.'), 'Line one.<br />Line two.', 'a sentence ends only before a space');
  assert.equal(withRestSpan('Only one.'), 'Only one.');
  // only a plain paragraph straight after a section heading, the one blog.css sets in small caps
  assert.equal(withLeadInEnds('<h2>A</h2>\n<p>One. Two.</p>\n<p>Three. Four.</p>\n<h2>B</h2>\n<p class="label">Five. Six.</p>'),
    '<h2>A</h2>\n<p>One.<span class="rest"> Two.</span></p>\n<p>Three. Four.</p>\n<h2>B</h2>\n<p class="label">Five. Six.</p>');
});

test('leadin: on every published post, each section opening of more than one sentence has its small caps end at the first sentence', () => {
  const blog = loadBlogContent('en');
  let openings = 0;
  let wrapped = 0;
  for (const p of blog.posts) {
    const html = renderBlogPost(testConfig(), blog, p);
    for (const m of html.matchAll(/<\/h2>\n<p>([\s\S]*?)<\/p>/g)) {
      openings += 1;
      const inner = m[1];
      const plain = inner.replace(/<[^>]+>/g, '');
      const cut = inner.indexOf('<span class="rest">');
      if (cut < 0) {
        assert.equal(leadInEnd(plain.replace(/&[a-z#0-9]+;/gi, '_')), null, `${p.slug}: "${plain.slice(0, 80)}" is one sentence`);
        continue;
      }
      wrapped += 1;
      assert.equal((inner.match(/<span class="rest">/g) ?? []).length, 1, p.slug);
      assert.ok(inner.endsWith('</span>'), `${p.slug}: the rest runs to the paragraph's end`);
      assert.match(inner.slice(0, cut).replace(/<[^>]+>/g, ''), /[.!?…][’”"')\]»]*$/, `${p.slug}: the cut is at a sentence's end`);
      // the markup stays balanced: as many of each element open as close
      for (const tag of ['em', 'i', 'b', 'strong', 'a', 'span', 'code']) {
        assert.equal((inner.match(new RegExp(`<${tag}\\b`, 'g')) ?? []).length, (inner.match(new RegExp(`</${tag}>`, 'g')) ?? []).length, `${p.slug}: <${tag}>`);
      }
    }
  }
  assert.ok(openings > 50 && wrapped > openings / 2, `${wrapped} of ${openings} section openings wrapped`);
});

test('leadin: blog.css sets the rest back to plain letters, and keeps one small caps rule', () => {
  const css = readFileSync(path.resolve(import.meta.dirname, '..', 'client', 'site', 'blog.css'), 'utf8');
  assert.match(css, /\n\.post-body h2\+p:not\(\[class\]\)::first-line\{font-variant-caps:small-caps;letter-spacing:\.04em\}\n/);
  assert.match(css, /\n\.post-body h2\+p:not\(\[class\]\) \.rest\{font-variant-caps:normal;letter-spacing:normal\}\n/);
});

test('leadin: the editor finds the same place with a byte-for-byte copy of the same function', () => {
  const block = (f: string) => {
    const s = readFileSync(path.resolve(import.meta.dirname, '..', f), 'utf8');
    return s.slice(s.indexOf('// BEGIN leadInEnd'), s.indexOf('// END leadInEnd'));
  };
  assert.ok(block('src/blog/leadin.ts').length > 500);
  assert.equal(block('tools/blog/desk/editor/leadin.ts').replace(/^.*\n/, ''), block('src/blog/leadin.ts').replace(/^.*\n/, ''));
  for (const s of ['A. B.', 'Mr. X went. Yes.', 'One “two.” Three.', 'none']) assert.equal(editorLeadInEnd(s), leadInEnd(s), s);
});

test('leadin: the editor wraps the rest of a section opening only, as a decoration that writes nothing', () => {
  const p = (text: string, cls = '') => schema.nodes.paragraph.create({ cls }, text ? schema.text(text) : undefined);
  const h2 = schema.nodes.heading.create({ level: 2 }, schema.text('A heading'));
  const doc = schema.nodes.doc.create(null, [p('Lede one. Lede two.', 'lede'), h2, p('First one. Second one.'), p('Next. Para.')]);
  const rests: string[] = [];
  doc.descendants((n, pos, parent, index) => {
    const d = restOf(n, pos, parent, index);
    if (d) rests.push(doc.textBetween(d.from, d.to));
    return !n.isTextblock;
  });
  assert.deepEqual(rests, [' Second one.']);
  // the sheet's decorations take it: views.ts placeholders adds what restOf finds, for every block it walks
  const views = readFileSync(path.resolve(import.meta.dirname, '..', 'tools', 'blog', 'desk', 'editor', 'views.ts'), 'utf8');
  assert.match(views, /const rest = restOf\(n, pos, parent, index\);\n\s*if \(rest\) marks\.push\(rest\);/);
  // a sub-heading's paragraph has none
  const h3 = schema.nodes.heading.create({ level: 3 }, schema.text('Sub'));
  const doc3 = schema.nodes.doc.create(null, [h3, p('First. Second.')]);
  let none = 0;
  doc3.descendants((n, pos, parent, index) => { if (restOf(n, pos, parent, index)) none += 1; return !n.isTextblock; });
  assert.equal(none, 0);
});
