#!/usr/bin/env node
/* Does the studio's preview show what the print-ready PDF prints? Every page, line by line.

     node tools/typeset/parity.mjs [--renderer http://127.0.0.1:3000/render] [--binary /path/to/chrome] [--phone] book[+setting…] …

   `book`: SAMPLE, or a book file (a name in tests/fixtures/books/real, or a path). Settings: trim=5x8, preset=noir,
   notes=page, off (fine typesetting turned back), and any state key as key=value. --phone opens the studio as a phone
   does, whose browser never draws the engine's frame; run it with a whole Chrome.

   The studio is 1.0's page (client/index.html), whose print code is 2.0's too: the book is put on its desk, the Print
   Interior View opened and left to settle, and each page drawn as the view draws it (pivPageEl). The same print document
   goes to a running renderer (deploy/renderer/server.mjs). Both pages are read the same way: every word where it stands
   (the preview's from the browser's own layout, the PDF's from pdftotext -bbox), put into lines by height. A page
   agrees when its lines hold the same words; the largest distance between a word and its twin is reported beside it.
   Needs PLAYWRIGHT_CORE (a path to playwright-core or playwright), poppler's pdftotext and pdftoppm, and mupdf's
   mutool. Exit 1 when a page differs. */
import { execFileSync } from 'node:child_process';
import { createReadStream, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CLIENT = path.join(REPO, 'client');
const args = process.argv.slice(2);
const opt = (name, d) => { const i = args.indexOf('--' + name); return i < 0 ? d : args.splice(i, 2)[1]; };
const RENDERER = opt('renderer', 'http://127.0.0.1:3000/render'), BIN = opt('binary', process.env.CHROMIUM || undefined);
const PHONE = args.includes('--phone') && !!args.splice(args.indexOf('--phone'), 1);
const showMax = Number(opt('show', 6));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || 'playwright-core');

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp' };
// (under the policy the site is served with: the frame, its script and its faces must live under it)
const CSP = /header \?Content-Security-Policy "([^"]+)"/.exec(readFileSync(path.join(REPO, 'Caddyfile'), 'utf8'))[1].replace(/; report-uri.*$/, '');
const server = http.createServer((q, r) => {
  let p = path.join(CLIENT, decodeURIComponent(new URL(q.url, 'http://x').pathname));
  if (existsSync(p) && statSync(p).isDirectory()) p += '/index.html';
  if (!p.startsWith(CLIENT) || !existsSync(p)) { r.writeHead(404).end(); return; }
  r.writeHead(200, { 'content-type': TYPES[path.extname(p)] || 'application/octet-stream', 'content-security-policy': CSP });
  createReadStream(p).pipe(r);
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/index.html`;
const browser = await chromium.launch({ executablePath: BIN });
const tmp = mkdtempSync(path.join(os.tmpdir(), 'beuk-parity-'));

/** Words into lines: those whose middles stand within a third of the taller one's height of each other. */
function lines(words) {
  const out = [];
  for (const w of [...words].sort((a, b) => a.y - b.y || a.x - b.x)) {
    const l = out.find((o) => Math.abs(o.y - w.y) < 2.2);
    if (l) l.words.push(w); else out.push({ y: w.y, words: [w] });
  }
  for (const l of out) l.words.sort((a, b) => a.x - b.x);
  return out.sort((a, b) => a.y - b.y);
}
const plain = (s) => s.normalize('NFKC').replace(/[\u2010\u2011\u00ad-]/g, '-').replace(/\s+/g, '');

function pdfPages(file) {
  const xml = execFileSync('pdftotext', ['-bbox', file, '-'], { maxBuffer: 1 << 30 }).toString('utf8');
  const un = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&');
  return xml.split('<page ').slice(1).map((p) => [...p.matchAll(/<word xMin="([\d.-]+)" yMin="([\d.-]+)" xMax="([\d.-]+)" yMax="([\d.-]+)">([\s\S]*?)<\/word>/g)]
    .map((m) => ({ x: Number(m[1]), r: Number(m[3]), y: (Number(m[2]) + Number(m[4])) / 2, t: un(m[5]) })));
}

/** A line from a little before where it leaves the other. */
function around(a = '', b = '') { let i = 0; while (i < a.length && a[i] === b[i]) i += 1; return (i > 12 ? '…' : '') + a.slice(Math.max(0, i - 12), i + 40); }

let bad = 0;
for (const spec of args) {
  const [book, ...sets] = spec.split('+');
  const page = await browser.newPage(PHONE ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true } : { viewport: { width: 1440, height: 1000 } });
  await page.goto(base);
  await page.waitForFunction(() => typeof buildPrintHtml === 'function' && typeof applyBookDoc === 'function', null, { timeout: 60000 });
  const file = [book, path.join(REPO, 'tests/fixtures/books/real', book + '.json')].find((f) => existsSync(f));
  if (book !== 'SAMPLE' && !file) throw new Error('no such book: ' + book);
  const doc = book === 'SAMPLE' ? null : ((x) => x.book || x)(JSON.parse(readFileSync(file, 'utf8')));
  const got = await page.evaluate(async ([doc, sets]) => {
    const d = doc || (await samplePicsEnsure(), buildSampleBook());
    applyBookDoc(d);
    if (!doc) samplePicsFill();
    for (const m of sets) {
      const [k, v] = m.split('=');
      if (k === 'trim') state.printTrim = v;
      else if (k === 'notes') state.printNotes = v;
      else if (k === 'off') state.printTypeset = false;
      else if (k === 'preset') { state.theme = Object.assign({}, state.theme, PRESETS.find((x) => x.id === v).theme); state.activePreset = v; }
      else state[k] = JSON.parse(v);
    }
    try { await ensureScriptFonts(); } catch (e) { /* none */ }
    openPrintInteriorView();
    piv.guides = false;
    await document.fonts.ready;
    const t0 = performance.now();
    for (let quiet = 0; quiet < 3;) {
      await new Promise((r) => setTimeout(r, 200));
      if (piv.setting) await piv.setting;
      await piv.baking;
      const s = typesetSay(piv.model).state;
      quiet = s === 'busy' ? 0 : quiet + 1;
      if (performance.now() - t0 > 120000) break;
    }
    const model = piv.model, say = typesetSay(model);
    const host = document.createElement('div');
    host.style.cssText = 'position:absolute;left:0;top:0;transform:none';
    document.body.append(host);
    const words = [];
    const readPage = (p, letters) => {
      const side = (p.n % 2 === 0) !== pivMirrored() ? 'left' : 'right';
      const el = pivPageEl(p, side, model);
      host.replaceChildren(el);
      const at = el.getBoundingClientRect(), out = [];
      const bpx = model.g.bleedPx || 0, ox = at.left + (side === 'left' ? bpx : 0), oy = at.top + bpx;
      const read = (root, box) => {
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          if (n.nodeType === 1) { if (n.shadowRoot) read(n.shadowRoot, n.parentElement.getBoundingClientRect()); continue; }
          if (/^(STYLE|SCRIPT)$/.test(n.parentElement.tagName)) continue;
          const clip = box || (n.parentElement.closest('.piv-clip, .piv-fnfrag, .piv-fnotes') || el).getBoundingClientRect();
          if (letters) {
            const upper = getComputedStyle(n.parentElement).textTransform === 'uppercase';
            for (let i = 0; i < n.data.length; i++) {
              if (/[\s\u00ad\u200b\u2060\ufeff]/.test(n.data[i])) continue;
              const c = document.createRange();
              c.setStart(n, i); c.setEnd(n, i + 1);
              const b = [...c.getClientRects()].filter((q) => q.width && q.height).pop();
              if (b && b.right > clip.left && b.left < clip.right && b.top < clip.bottom - 2 && b.bottom > clip.top + 2) out.push({ c: upper ? n.data[i].toUpperCase() : n.data[i], x: b.left - ox, r: b.right - ox, t: b.top - oy, b: b.bottom - oy });
            }
            continue;
          }
          for (const m of n.data.matchAll(/\S+/g)) {
            const cs = getComputedStyle(n.parentElement);
            if (cs.visibility === 'hidden') continue;
            const put = (from, to) => {
              const r = document.createRange();
              r.setStart(n, from); r.setEnd(n, to);
              const at = [...r.getClientRects()].filter((q) => q.width && q.height);
              if (!at.length) return;
              const last = at[at.length - 1], b = { left: Math.min(...at.map((q) => q.left)), right: last.right, top: last.top, bottom: last.bottom, width: 1, height: 1 }, t = n.data.slice(from, to);
              if (!b.width || !b.height || b.right < clip.left || b.left > clip.right || b.top > clip.bottom - 2 || b.bottom < clip.top + 2) return;
              out.push({ x: b.left - ox, r: b.right - ox, y: (b.top + b.bottom) / 2 - oy, t: cs.textTransform === 'uppercase' ? t.toUpperCase() : t });
            };
            const whole = document.createRange(), end = m.index + m[0].length;
            whole.setStart(n, m.index); whole.setEnd(n, end);
            if (whole.getClientRects().length < 2) { put(m.index, end); continue; }
            // a word the browser itself divided: its pieces, each where it stands
            let from = m.index, last = null;
            for (let i = m.index; i < end; i++) {
              const c = document.createRange();
              c.setStart(n, i); c.setEnd(n, i + 1);
              const b = [...c.getClientRects()].pop() ?? { width: 0 };
              if (last && b.width && Math.abs(b.top - last.top) + Math.max(0, last.left - b.left) > 4) { put(from, i); from = i; }
              if (b.width) last = b;
            }
            put(from, end);
          }
        }
      };
      read(el, null);
      return out;
    };
    globalThis.parityLetters = (k) => { document.body.append(host); const out = readPage(model.pages[k], true); host.remove(); return out; };
    globalThis.parityShow = (k) => {
      const p = model.pages[k];
      document.body.append(host);
      host.style.cssText = 'position:fixed;left:0;top:0;transform:none;z-index:2147483647;background:#fff';
      host.replaceChildren(pivPageEl(p, (p.n % 2 === 0) !== pivMirrored() ? 'left' : 'right', model));
      host.firstElementChild.style.boxShadow = 'none';
      const b = host.firstElementChild.getBoundingClientRect();
      return { x: b.left, y: b.top, width: b.width, height: b.height };
    };
    globalThis.parityHide = () => host.remove();
    for (const p of model.pages) {
      const out = readPage(p, false);
      words.push({ n: p.n, blank: p.blank, section: p.section ? typesetName(p.section) : '', col: p.col, out, left: !!(p.section && model.typeset && !model.typeset.set.has(p.section.id) && !printIsDisplaySec(p.section)) });
    }
    host.remove();
    await preparePrintPress();
    return { html: buildPrintHtmlForPress(), words, say, count: { n: printCounts.n, from: printCounts.from }, estimate: printPageEstimate(), stats: typesetSt.host ? { ...typesetSt.host.stats } : null, left: model.typeset ? model.typeset.left : [] };
  }, [doc, sets]);
  const res = await fetch(RENDERER, { method: 'POST', headers: { 'content-type': 'text/html; charset=utf-8' }, body: got.html });
  if (res.status !== 200) throw new Error('the renderer answered ' + res.status + ': ' + (await res.text()).slice(0, 300));
  const pdf = path.join(tmp, 'x.pdf');
  writeFileSync(pdf, Buffer.from(await res.arrayBuffer()));
  const pdfP = pdfPages(pdf);
  let missed = '', letterly = 0;
  /* Lines that stand beside each other, letter-spaced words, text on its side: read into other lines on one side than on
     the other. Such a page is held letter by letter (mutool, when it is there): the same letters, each within 1.5 pt. */
  const byLetter = async (k) => {
    if (!got.words[k] || !pdfP[k]) return false;
    let xml = '';
    try { xml = execFileSync('mutool', ['draw', '-F', 'stext', pdf, String(k + 1)], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }).toString('utf8'); } catch { return false; }
    // (a ligature is its letters, all of them where it stands, the later ones without width at its end; a small capital made by the browser is a capital in the PDF)
    const flat = (c) => c.normalize('NFKC').replace(/[\u2010\u2011]/g, '-').replace(/\u02bc/g, '\u2019').replace(/\u02bb/g, '\u2018').toLowerCase();
    const un = (s) => s.replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
    const B = [...xml.matchAll(/<char quad="([^"]*)"[^>]*? y="([\d.-]+)"[^>]*? c="([^"]*)"/g)].flatMap((m) => {
      const q = m[1].split(' ').map(Number), xs = q.filter((_, i) => i % 2 === 0), ys = q.filter((_, i) => i % 2);
      return [...flat(un(m[3]))].filter((c) => c.trim()).map((c) => ({ x: Math.min(...xs), r: Math.max(...xs), t: Math.min(...ys), b: Math.max(...ys), y: Number(m[2]), c, side: Math.abs(q[0] - q[4]) > 0.1 }));
    });
    for (const a of (await page.evaluate((k) => parityLetters(k), k)).flatMap((a) => [...flat(a.c)].map((c) => ({ ...a, c })))) {
      const i = B.findIndex((o) => o.c === a.c && o.x < a.r * 0.75 + (o.r - o.x < 0.01 ? 8 : 1.5) && o.r > a.x * 0.75 - 1.5 && o.t < a.b * 0.75 && o.b > a.t * 0.75 && Math.abs(o.t + o.b - (a.t + a.b) * 0.75) < (o.side ? 12 : 6));
      if (i < 0) { missed = `${a.c} at ${(a.x * 0.75).toFixed(1)}, ${(a.b * 0.75).toFixed(1)}`; if (process.env.BEUK_PARITY_WORDS) console.log(a, B.filter((o) => o.c === a.c && Math.abs(o.y - a.b * 0.75) < 12)); return false; }
      B.splice(i, 1);
    }
    // what the PDF has besides: the hyphens and the items' numbers, which the page draws and does not hold as text
    const over = B.filter((o) => !/[-\u2010\d.•◦▪]/.test(o.c));
    missed = over.map((o) => `the PDF's ${o.c} at ${o.x.toFixed(1)}, ${o.y.toFixed(1)}`).join('; ');
    letterly += over.length ? 0 : 1;
    return !over.length;
  };
  /* Letters that join or stack (Arabic, the Indic scripts) come out of a PDF as other characters, in another order: such a
     page is held by its ink. Every dark dot of one lies within 2 px of a dark dot of the other, but for one in 100: the page number stands
     2 px off, a hair of a mark is drawn on one side only; one line set another way is 3 in 100. */
  let inked = 0;
  const byInk = async (k) => {
    if (!pdfP[k] || !got.words[k]) return false;
    const box = await page.evaluate((k) => parityShow(k), k);
    await page.evaluate(() => document.fonts.ready);
    const a = (await page.screenshot({ clip: box })).toString('base64');
    await page.evaluate(() => parityHide());
    execFileSync('pdftoppm', ['-r', '96', '-f', String(k + 1), '-l', String(k + 1), '-singlefile', '-png', pdf, path.join(tmp, 'ink')], { stdio: 'ignore' });
    const b = readFileSync(path.join(tmp, 'ink.png')).toString('base64');
    const apart = await page.evaluate(async (pics) => {
      const W = 1200, H = 1200;
      const [A, B] = await Promise.all(pics.map(async (d) => {
        const i = await createImageBitmap(new Blob([Uint8Array.from(atob(d), (c) => c.charCodeAt(0))], { type: 'image/png' })), c = new OffscreenCanvas(W, H).getContext('2d', { willReadFrequently: true });
        c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); c.drawImage(i, 0, 0);
        const px = c.getImageData(0, 0, W, H).data, out = new Uint8Array(W * H);
        for (let n = 0; n < out.length; n++) out[n] = px[4 * n] + px[4 * n + 1] + px[4 * n + 2] < 330 ? 1 : 0;
        return out;
      }));
      const stray = (one, two) => {
        let all = 0, off = 0;
        for (let y = 3; y < H - 3; y++) for (let x = 3; x < W - 3; x++) {
          if (!one[y * W + x]) continue;
          all += 1;
          let near = false;
          for (let v = -2; v <= 2 && !near; v++) for (let u = -2; u <= 2; u++) if (two[(y + v) * W + x + u]) { near = true; break; }
          if (!near) off += 1;
        }
        return off > 60 ? off / all : 0; // (60 dots: a page number; the shortest line has hundreds)
      };
      return Math.max(stray(A, B), stray(B, A));
    }, [a, b]);
    if (apart > 0.01) { missed = `ink: ${(100 * apart).toFixed(1)}% of it elsewhere`; if (process.env.BEUK_PARITY_INK) for (const [n, d] of [['preview', a], ['pdf', b]]) writeFileSync(path.join(process.env.BEUK_PARITY_INK, `p${k + 1}-${n}.png`), Buffer.from(d, 'base64')); return false; }
    inked += 1;
    return true;
  };
  const JOINED = /[\u0590-\u08ff\u0900-\u0dff]/;
  let same = 0, all = 0, linesAll = 0, linesSame = 0, worst = 0, where = '', shown = 0, leftPages = 0;
  for (let i = 0; i < Math.max(pdfP.length, got.words.length); i++) {
    const A = lines((got.words[i]?.out ?? []).map((w) => ({ ...w, x: w.x * 0.75, r: w.r * 0.75, y: w.y * 0.75 })));
    const B = lines(pdfP[i] ?? []);
    const a = A.map((l) => plain(l.words.map((w) => w.t).join(''))), b = B.map((l) => plain(l.words.map((w) => w.t).join('')));
    all += 1;
    if (got.words[i]?.left) leftPages += 1;
    linesAll += b.length;
    // (a divided word's hyphen and a list item's number are drawn, not written: in the PDF's text, not in the page's)
    const eq = (x, y) => x === y || x + '-' === y || (/^(\d+\.|[•◦▪])/.test(y) && [x, x + '-'].includes(y.replace(/^(\d+\.|[•◦▪])/, '')));
    const inLines = a.length === b.length && a.every((l, k) => eq(l, b[k]));
    const ok = inLines || (JOINED.test(a.join('')) ? await byInk(i) : await byLetter(i));
    linesSame += ok ? b.length : b.filter((l) => a.some((x) => eq(x, l))).length;
    if (ok) {
      same += 1;
      if (inLines) A.forEach((l, k) => {
        if (a[k] !== b[k]) return;
        const d = Math.max(Math.abs(l.words[0].x - B[k].words[0].x), Math.abs(l.words.at(-1).r - B[k].words.at(-1).r));
        if (d > worst) { worst = d; where = `p. ${i + 1} "${b[k].slice(0, 30)}"`; }
      });
    } else if (shown++ < showMax) {
      const k = a.findIndex((l, j) => !eq(l, b[j] ?? ''));
      console.log(`  p. ${i + 1} (${got.words[i]?.section}${got.words[i]?.left ? ', left to the browser' : ''}): ${a.length} lines, the PDF ${b.length}; line ${k + 1}: "${around(a[k], b[k])}" / "${around(b[k], a[k])}"; no twin for ${missed}`);
      if (process.env.BEUK_PARITY_WORDS) console.log(JSON.stringify([A, B].map((s) => s.map((l) => [Math.round(l.y * 10) / 10, l.words.map((w) => `${w.t}@${w.x.toFixed(1)}`).join(' ')]))));
    }
  }
  await page.close();
  bad += all - same;
  console.log(`${spec}: ${same}/${all} pages, ${linesSame}/${linesAll} lines agree (sides within ${worst.toFixed(2)} pt, ${where}); preview ${got.words.length} pages, PDF ${pdfP.length}, counted ${got.count.n} (${got.count.from}), estimate ${got.estimate}; says "${got.say.state}"; ${leftPages} pages left to the browser ${JSON.stringify(got.left)}; ${letterly} read letter by letter${inked ? `, ${inked} by their ink` : ''}; engine ${got.stats ? got.stats.set + ' sections, ' + Math.round(got.stats.ms) + ' ms' : 'not run'}; PDF: ${res.headers.get('x-beuk-typeset')}`);
}
await browser.close();
server.close();
rmSync(tmp, { recursive: true, force: true });
process.exitCode = bad ? 1 : 0;
