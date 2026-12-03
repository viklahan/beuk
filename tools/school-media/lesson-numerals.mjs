#!/usr/bin/env node
/* The School's lesson-number tablets (V's artwork: one square stone tablet per numeral, I to XII, in
   school-media/Courses Covers/<NUMERAL>.webp — that folder is gitignored source material). Each becomes the
   thumbnail a lesson row shows while the lesson has no recorded screenshot (src/school/render.ts): cropped to the
   row's 16:10 box (client/site/school.css `.ls .tn`, 136 px wide) around the tablet, at twice that size for sharp
   screens, as WebP in client/site/school/lessons/<numeral>.webp (lower case).

     node tools/school-media/lesson-numerals.mjs [<source folder>]

   The crop: the full width, and a 16:10 band centred on the tablet, which in V's 1600×1600 art sits between y≈285 and
   y≈1300 (measured on II, V and XII). It's computed from the source's own size, so a re-export at another size
   crops the same way. */
import { mkdirSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCanvas, loadImage } from '@napi-rs/canvas';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SRC = process.argv[2] || path.join(ROOT, 'school-media', 'Courses Covers');
const OUT = path.join(ROOT, 'client', 'site', 'school', 'lessons');
const NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const W = 272, H = 170; // 2 × the 136 px row box at 16:10
const CENTRE_Y = 0.496; // the tablet's centre, as a fraction of the source height ((285 + 1300) / 2 / 1600)
const TALL_FRAC = 0.74; // the band's height, as a fraction of the source height: the tablet (~0.63) and its splashes

mkdirSync(OUT, { recursive: true });
const have = new Set(readdirSync(SRC));
for (const n of NUMERALS) {
  const file = [n + '.webp', n + '.png', n + '.jpg', n + '.jpeg'].find((f) => have.has(f));
  if (!file) { console.log(`skip ${n}: no ${n}.webp/.png/.jpg in ${SRC}`); continue; }
  const img = await loadImage(path.join(SRC, file));
  // the whole tablet with a little paper around it: a band TALL_FRAC of the source high (the tablet is ~0.63 of
  // it, its splashes a little more), widened to 16:10 past the source's own width; the strips beyond the source's
  // edges take the paper's colour, read from the source's own left and right edges
  const bandH = Math.round(img.height * TALL_FRAC);
  const bandW = Math.round(bandH * (W / H));
  const x = Math.round((img.width - bandW) / 2); // negative: the band is wider than the source
  let y = Math.round(img.height * CENTRE_Y - bandH / 2);
  y = Math.max(0, Math.min(img.height - bandH, y));
  const probe = createCanvas(img.width, img.height);
  const pg = probe.getContext('2d');
  pg.drawImage(img, 0, 0);
  const edge = (sx) => {
    const d = pg.getImageData(sx, y, 4, bandH).data;
    let r = 0, gg = 0, b = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; n++; }
    return `rgb(${Math.round(r / n)},${Math.round(gg / n)},${Math.round(b / n)})`;
  };
  const c = createCanvas(W, H);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  const k = W / bandW; // source px → output px
  g.fillStyle = edge(0);
  g.fillRect(0, 0, W / 2, H);
  g.fillStyle = edge(img.width - 4);
  g.fillRect(W / 2, 0, W / 2, H);
  g.drawImage(img, 0, y, img.width, bandH, -x * k, 0, img.width * k, H);
  const out = path.join(OUT, n.toLowerCase() + '.webp');
  const buf = await c.encode('webp', 82);
  writeFileSync(out, buf);
  console.log(`${n}: ${img.width}×${img.height} → ${W}×${H} (band y ${y}–${y + bandH}), ${buf.length} bytes → ${path.relative(ROOT, out)}`);
}
console.log(existsSync(path.join(OUT, 'i.webp')) ? 'I is there.' : 'No I yet: lesson 1 rows keep an empty box until school-media/Courses Covers/I.webp exists and this is run again.');
