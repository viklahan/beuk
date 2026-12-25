import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
// @ts-expect-error — a plain ES module, no type declarations
import { footnoteConfig, sectionNotes as rendererNotes } from '../deploy/renderer/footnotes.mjs';
import { noteRoom, sectionNotes } from '../studio/src/typesetting/notes.js';

/* The typesetting engine beside the studio (studio/src/typesetting, client/assets/typeset) against the renderer's: the
   notes read the same, the faces those the renderer sets in. (That the pages come out the same is measured in a
   browser against a running renderer: tools/typeset/parity.mjs.) */

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PT = 96 / 72;

test("a section's notes and the room for them are what the renderer's footnotes.mjs reads", () => {
  const note = (n: number, body: string) => `<p class="endnote" id="fn-${n}"><a class="note-back" href="#ref-${n}" aria-label="Back">${n}</a> ${body}</p>`;
  const sections = [
    '<section id="ps-3"><p>No notes.</p></section>',
    `<section id="ps-4"><p>Text<a class="noteref" id="ref-1" href="#fn-1">1</a></p><div class="endnotes fn-page"><h2 class="endnotes-h">Notes</h2>${note(1, '<em>Ibid.</em>, p. 4.')}${note(2, 'Another &amp; longer.')}</div></section>`,
    `<section id="ps-5">${note(7, 'before the block: not a page note')}<div class="endnotes"><p>kept at the end</p></div></section>`,
  ];
  for (const html of sections) {
    assert.deepEqual(sectionNotes(html), (rendererNotes(html) as { id: string; ref: string; body: string }[]).map(({ id, ref, body }) => ({ id, ref, body })));
  }
  const c = { trimW: 432, trimH: 648, top: 54, bottom: 57.6, inside: 54, outside: 45, pitch: 16.5, noteLine: 11.2, rtl: false, justify: true };
  for (const cap of [undefined, 0.4, 0.9, 0]) {
    const json = JSON.stringify({ ...c, cap });
    const cfg = footnoteConfig(`<meta name="beuk-footnotes" content="${json.replace(/"/g, '&quot;')}"/>`) as { sep: number; noteLine: number; cap: number; contentH: number; colW: number };
    const r = noteRoom(json)!;
    assert.deepEqual([r.line, r.sep, r.width].map((v) => +(v / PT).toFixed(6)), [cfg.noteLine, cfg.sep, cfg.colW].map((v) => +v.toFixed(6)));
    assert.equal(+(r.cap / PT).toFixed(6), +(cfg.cap * cfg.contentH).toFixed(6));
  }
  assert.equal(noteRoom(''), null);
  assert.equal(noteRoom(JSON.stringify({ ...c, noteLine: 'x' })), null);
});

test("faces.json: every face is one the renderer has, whole files are there, no other lies beside them", () => {
  const dir = path.join(REPO, 'client/assets/typeset');
  const faces = JSON.parse(readFileSync(path.join(dir, 'faces.json'), 'utf8')) as { family: string; style: string; weight: string; data?: string; file?: string }[];
  const lock = readFileSync(path.join(REPO, 'deploy/renderer/fonts.lock'), 'utf8');
  for (const f of faces) {
    assert.ok(lock.includes(`/${f.family.replace(/ /g, '_')}-${f.style}-${f.weight}.ttf`), `${f.family} ${f.style} ${f.weight} is not in fonts.lock`);
    assert.equal(!!f.data, !f.file);
    if (f.file) assert.ok(existsSync(path.join(dir, f.file)), f.file);
  }
  assert.deepEqual(readdirSync(path.join(dir, 'print')).sort(), faces.filter((f) => f.file).map((f) => path.basename(f.file!)).sort());
  // a family is measured whole in the renderer's files, or in the studio's
  const whole = new Set(faces.filter((f) => f.file).map((f) => f.family));
  assert.ok(faces.every((f) => !!f.file === whole.has(f.family)));
});
