/* The blog desk editor's side columns (V, 2026-12-16: "The left and right columns on blog editor needs drag when
   needed and collapse when wanted"): the arithmetic of a grip's drag, a fold, and the widths kept between visits,
   and the page and stylesheet that carry them. The dragging itself is a browser's; tools/blog/desk/editor/columns.ts. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { DEFAULT, dragTo, LIMITS, parse, SHEET_MIN, SNAP, toggle } from '../tools/blog/desk/editor/columns.js';

const file = (...p: string[]) => readFileSync(path.resolve(import.meta.dirname, '..', ...p), 'utf8');

test('blog desk columns: a grip drags its column wider or narrower, within its limits and never squeezing the page', () => {
  const wide = 1600;
  assert.deepEqual(dragTo(DEFAULT, 'left', 300, wide), { ...DEFAULT, left: 300 });
  assert.deepEqual(dragTo(DEFAULT, 'right', 450, wide), { ...DEFAULT, right: 450 });
  assert.equal(dragTo(DEFAULT, 'left', 2000, wide).left, LIMITS.left.max, 'no wider than its widest');
  assert.equal(dragTo(DEFAULT, 'right', 2000, wide).right, LIMITS.right.max);
  assert.equal(dragTo(DEFAULT, 'left', LIMITS.left.min - 10, wide).left, LIMITS.left.min, 'a little under its narrowest stops there');
  // on a narrow screen the page keeps its room
  const narrow = 1100;
  const c = dragTo(DEFAULT, 'left', 480, narrow);
  assert.equal(c.left, narrow - DEFAULT.right - SHEET_MIN);
  // with the other column folded, there is more room
  assert.equal(dragTo({ ...DEFAULT, rightShut: true }, 'left', 480, narrow).left, 480);
});

test('blog desk columns: dragged almost shut, a column folds away; dragged out again or its button pressed, it comes back', () => {
  const shut = dragTo(DEFAULT, 'left', LIMITS.left.min - SNAP - 1, 1600);
  assert.equal(shut.leftShut, true);
  assert.equal(shut.left, DEFAULT.left, 'it keeps its width for when it comes back');
  assert.deepEqual(dragTo(shut, 'left', 260, 1600), { ...DEFAULT, left: 260 }, 'dragged out, it opens');
  assert.deepEqual(toggle(shut, 'left'), DEFAULT, 'its button brings it back at its width');
  assert.deepEqual(toggle(DEFAULT, 'right'), { ...DEFAULT, rightShut: true });
});

test('blog desk columns: the widths and folds kept in the browser are read back, and anything odd falls back', () => {
  assert.deepEqual(parse(JSON.stringify({ left: 300, right: 420, leftShut: false, rightShut: true })), { left: 300, right: 420, leftShut: false, rightShut: true });
  assert.deepEqual(parse(null), DEFAULT);
  assert.deepEqual(parse('not json'), DEFAULT);
  assert.deepEqual(parse(JSON.stringify({ left: 5, right: 99999, leftShut: 'yes' })), DEFAULT);
});

test('blog desk columns: the stylesheet sets the columns from the grips and folds them, and the editor mounts them', () => {
  const css = file('tools', 'blog', 'desk', 'editor', 'editor.css');
  assert.match(css, /\n\.ed\{[^}]*grid-template-columns:var\(--ed-left,240px\) minmax\(0,1fr\) var\(--ed-right,360px\)/);
  assert.match(css, /\n\.ed-grip\.left\{left:var\(--ed-left,240px\)\}/);
  assert.match(css, /\n\.ed-grip\.right\{left:calc\(100% - var\(--ed-right,360px\)\)\}/);
  assert.match(css, /\n\.ed-left-shut \.ed-sections,\.ed-right-shut \.ed-inspector\{visibility:hidden;/);
  assert.match(css, /\n\.ed-focus \.ed-grip\{display:none\}/, 'Focus hides the grips with the columns');
  const app = file('tools', 'blog', 'desk', 'editor', 'app.ts');
  assert.match(app, /mountColumns\(root, /);
  const cols = file('tools', 'blog', 'desk', 'editor', 'columns.ts');
  assert.match(cols, /setAttribute\('role', 'separator'\)/, 'each grip is a separator a keyboard can reach');
  assert.match(cols, /e\.key === 'Enter'/);
});
