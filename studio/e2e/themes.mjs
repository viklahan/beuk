#!/usr/bin/env node
/* Beuk 2.0 studio — every Typography Studio theme over the layout invariants (theme audit, V 2026-12-01: "Changing the
   themes in typography studio messes up the formatting. Changed to Science fiction and opening plate and text are on
   the same pages"). Against the production build (client/next/, `npm run build` first), served as e2e/book.mjs serves
   it (e2e/serve.mjs).

     CHROMIUM=<chrome>  PLAYWRIGHT_CORE=<playwright-core dir>  SHOTS=<dir>  [THEMES=classic,scifi]  node e2e/themes.mjs
     (book.mjs runs the same checks as its `themes` group: E2E_ONLY=themes)

   The book: the sample, The Lantern Coast (tests/fixtures/books/real/lantern-coast-book-one.json, its 1 x 1 pictures
   swapped for Beuk's own sample pictures, client/assets/sample, so the plates and backdrops have their real sizes),
   with a Part divider added before its first chapter and a margin note in its second. An Arabic copy (language "ar",
   Arabic prose in place of the English, the same breaks and note) is the right-to-left book.

   Every theme in the Style tab's gallery (#presetGrid, 1.0's PRESETS) is applied by its card, then each surface is
   measured:
     preview      the Style tab's device preview (#pageFlow), Android tablet, Kindle and phone, every body section
     viewer-ebook the book viewer's e-reader (Read the whole book on screen), the whole book's flow
     viewer-print the book viewer's print pages (Turn the print pages): each plated chapter's opening spread
     print-pdf    the print interior (buildPrintHtml, the press bake first) as Chromium prints it (page.pdf, the print
                  renderer's engine), each plate's and opening's page read from the PDF's named destinations
     epub-generic / epub-kdp   the EPUB (epubFiles), every chapter's file rendered in Chromium as a paged reader
     rtl          the Arabic book: the preview and the EPUB
     390          the studio at 390 px: the Style tab and the preview

   The invariants (each a fact measured, never inferred; the default theme, Classic, is the reference):
     plate-own-page   a chapter's opening plate stands alone on its page(s): nothing else of the book is drawn on a
                      page the plate is on, and it comes before the chapter title (in the EPUB: its own file, alone)
     opening          the chapter opening (header) starts on the page right after the plate, its parts in order,
                      none over another, the first paragraph below it
     dropcap-float    the drop cap is drawn as a float (BEUK:dropcapfloat, #121)
     dropcap-lines    the drop cap spans its setting's N lines: N lines set beside it, its baseline on line N (±0.15)
     leadin-smallcaps the lead-in words are set in small capitals
     scene-break      no scene-break ornament stands alone on a page
     part-page        the Part divider is one page of its own, its title whole
     no-clip          no line of text runs outside its page's column, no title is cut
     no-overflow-390  no sideways scroll at 390 px
     rtl-mirror       the Arabic book reads right to left: its flow and text run rtl, the drop cap floats right, a
                      flush-left heading style is set flush right
     margin-notes     the margin note is drawn
   Exit 1 when an invariant fails on any theme (each failure printed with its measured fact). */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ONE } from './serve.mjs';
import { startPages } from '../../deploy/renderer/spreads.mjs';
import { planted } from './planted.mjs';

const STUDIO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = path.resolve(STUDIO, '..');
const SAMPLE = path.join(REPO, 'client', 'assets', 'sample');

export const INVARIANTS = ['plate-own-page', 'opening', 'dropcap-float', 'dropcap-lines', 'leadin-smallcaps', 'scene-break', 'part-page', 'no-clip', 'no-overflow-390', 'rtl-mirror', 'margin-notes'];
export const SURFACES = ['preview', 'viewer-ebook', 'viewer-print', 'print-pdf', 'epub-generic', 'epub-kdp', 'rtl', '390'];
const PREVIEW_DEVICES = ['android', 'kindle'];
const ALL_DEVICES = ['android', 'kindle', 'phone', 'ipad', 'kobo', 'oasis', 'basic', 'colorsoft', 'iphone', 'forma'];
const PART_ID = 'theme-audit-part';
const NOTE = '::: margin M.\nNot so — he was *there*.\n:::';

/* ---- the book ---- */
/* The sample as the studio builds it (1.0's buildSampleBook, in its page `one`), its pictures from client/assets/sample
   (the studio fetches the same files), a Part divider before its first chapter and a margin note in its second. */
export async function auditBooks(one) {
  const book = await one.evaluate(() => JSON.parse(JSON.stringify(buildSampleBook())));
  const chart = readFileSync(path.join(SAMPLE, 'sample-img-chart.jpg')).toString('base64');
  for (const im of book.images || []) {
    const f = path.join(SAMPLE, im.id + '.jpg');
    Object.assign(im, { data: existsSync(f) ? readFileSync(f).toString('base64') : chart, mediaType: 'image/jpeg', ext: 'jpg' });
  }
  book.cover = { data: readFileSync(path.join(SAMPLE, 'sample-cover.jpg')).toString('base64'), mediaType: 'image/jpeg', ext: 'jpg', name: 'cover.jpg' };
  const firstCh = book.sections.findIndex((s) => s.type === 'chapter');
  const tmpl = book.sections[firstCh];
  const part = { ...JSON.parse(JSON.stringify(tmpl)), id: PART_ID, type: 'part', title: 'The Crossing', subtitle: 'Where the channel runs east', number: 'One', content: '', plateId: null, plateAlt: '', backdropId: null, backdropStrength: 'whisper', scenes: [] };
  book.sections.splice(firstCh, 0, part);
  const second = book.sections.filter((s) => s.type === 'chapter')[1];
  const blocks = second.content.split(/\n\s*\n/);
  blocks.splice(2, 0, NOTE);
  second.content = blocks.join('\n\n');
  /* the plate's other settings, each on one chapter: no backdrop, shown whole, across both pages (the Spread backdrop
     is the sample's own, on one chapter) */
  const chs = book.sections.filter((s) => s.type === 'chapter' && s.plateId && s.backdropStrength !== 'spread');
  if (chs[2]) { chs[2].backdropId = null; chs[2].title += ' (no backdrop)'; }
  if (chs[3]) { chs[3].plateFit = 'whole'; chs[3].title += ' (whole plate)'; }
  if (chs[4]) { chs[4].plateFit = 'across'; chs[4].title += ' (across)'; }
  const en = { format: 'beuk-backup', version: 1, exportedAt: new Date().toISOString(), book };
  // the Arabic book: the same sections, Arabic prose, the breaks and the note kept
  const ar = JSON.parse(JSON.stringify(en));
  ar.book.meta = { ...ar.book.meta, language: 'ar' };
  const para = 'كان لجدّتي بيتٌ أبيضُ صغير على صخرةٍ فوق البحر، وكانت الريح تحمل الملح إلى نوافذه كل صباح. ';
  for (const s of ar.book.sections) {
    if (s.kind !== 'body' || !s.content) continue;
    s.content = s.content.split(/\n\s*\n/).map((blk) => {
      const t = blk.trim();
      if (/^(\*\*\*|❦|⁂)$/.test(t)) return blk;
      if (t.startsWith(':::')) return '::: margin م.\nليس كذلك.\n:::';
      return para.repeat(Math.max(1, Math.round(t.length / para.length)));
    }).join('\n\n');
  }
  return { en, ar };
}

/* ---- the measurement, in the page: a paginated flow's sections, each fact read from the boxes drawn ---- */
/* o: { flow (Element) | flowSel, secSel (sections in the flow; none: the flow is one section), step (layout px from one
   column to the next), perPage (columns per page), colW, colH (one column's box), originX (layout px before the first
   column), scale (forced; else the flow's drawn scale), ids (section ids in order, for secSel) } */
export const MEASURE = function measure(o) {
  const flow = o.flowSel ? document.querySelector(o.flowSel) : window.__mflow;
  if (!flow) return { error: 'no flow ' + o.flowSel };
  const fr = flow.getBoundingClientRect();
  const scale = o.scale || (flow.offsetWidth ? fr.width / flow.offsetWidth : 1) || 1;
  const frtl = (flow.dir || getComputedStyle(flow).direction) === 'rtl';
  const ox = o.originX || 0;
  const off = (r) => ((frtl ? fr.right - r.right : r.left - fr.left) / scale) - ox;
  const colOf = (r) => Math.floor(off(r) / o.step + 1e-3);
  const pageOf = (r) => Math.floor(colOf(r) / (o.perPage || 1));
  const live = (r) => r.width > 0.5 && r.height > 0.5;
  const rectsOf = (el) => Array.from(el.getClientRects()).filter(live);
  const pagesOf = (el) => Array.from(new Set(rectsOf(el).map(pageOf))).sort((a, b) => a - b);
  const textRects = (root, skip) => {
    const out = [];
    const tw = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let t; (t = tw.nextNode());) {
      if (!t.nodeValue.trim()) continue;
      const host = t.parentElement;
      if (skip && skip.some((s) => s && s.contains(host))) continue;
      if (!o.anyVisibility && getComputedStyle(host).visibility === 'hidden') continue;
      const rg = document.createRange();
      rg.selectNodeContents(t);
      for (const r of rg.getClientRects()) if (live(r)) out.push({ r, text: t.nodeValue.trim().slice(0, 40), host });
    }
    return out;
  };
  const secs = o.secSel ? Array.from(flow.querySelectorAll(o.secSel)) : [flow];
  const all = textRects(flow, []);
  const imgs = Array.from(flow.querySelectorAll('img')).filter((im) => rectsOf(im).length);
  const out = [];
  secs.forEach((s, i) => {
    const f = { id: o.ids ? o.ids[i] : null, title: '', pages: 0 };
    const sr = rectsOf(s);
    const sp = new Set();
    for (const x of textRects(s, [])) sp.add(pageOf(x.r));
    for (const im of s.querySelectorAll('img')) for (const r of rectsOf(im)) sp.add(pageOf(r));
    const pl = Array.from(sp).sort((a, b) => a - b);
    f.firstPage = pl.length ? pl[0] : null;
    f.pages = pl.length ? pl[pl.length - 1] - pl[0] + 1 : 0;
    const title = s.querySelector('.chapter-title, .part-title');
    f.title = title ? title.textContent.trim() : '';
    const plate = s.querySelector('.plate-page, .plate-full');
    const opening = s.querySelector('header.chapter-opening');
    if (plate) {
      const pp = pagesOf(plate);
      const ph = Math.max(0, ...rectsOf(plate).map((r) => r.height / scale));
      const others = [];
      for (const x of all) if (!plate.contains(x.host) && pp.includes(pageOf(x.r))) others.push(x.text);
      for (const im of imgs) if (!plate.contains(im) && rectsOf(im).some((r) => pp.includes(pageOf(r)))) others.push('<img ' + (im.getAttribute('alt') || '') + '>');
      f.plate = { pages: pp, h: Math.round(ph), colH: o.colH, beforeOpening: opening ? !!(plate.compareDocumentPosition(opening) & 4) : null, others: others.slice(0, 6), othersN: others.length };
    }
    if (opening) {
      const op = pagesOf(opening);
      const kids = Array.from(opening.children).filter((k) => !k.classList.contains('bd-layer') && rectsOf(k).length);
      const stack = [];
      for (let k = 1; k < kids.length; k++) {
        const a = rectsOf(kids[k - 1]), b = rectsOf(kids[k]);
        const ar = a[a.length - 1], br = b[0];
        if (pageOf(ar) === pageOf(br) && br.top + 1 < ar.bottom) stack.push(kids[k - 1].className + ' over ' + kids[k].className + ' by ' + ((ar.bottom - br.top) / scale).toFixed(1) + 'px');
      }
      const or = rectsOf(opening);
      const firstP = Array.from(s.querySelectorAll('p')).find((p) => !p.closest('header.chapter-opening, .plate-page, .plate-full, figure') && rectsOf(p).length);
      let below = null;
      if (firstP && or.length) {
        const pr = rectsOf(firstP)[0], ol = or[or.length - 1];
        below = pageOf(pr) !== pageOf(ol) || pr.top + 1 >= ol.bottom ? true : 'first paragraph ' + ((ol.bottom - pr.top) / scale).toFixed(1) + 'px under the opening';
      }
      f.opening = { page: op.length ? op[0] : null, stack, below };
    }
    const part = s.querySelector('.part-divider');
    if (part) {
      const pt = s.querySelector('.part-title');
      f.part = { pages: pagesOf(part), titleCut: pt ? pt.scrollWidth > pt.clientWidth + 1 : null };
    }
    const dc = s.querySelector('.dropcap');
    if (dc) {
      const cs = getComputedStyle(dc), p = dc.closest('p');
      const lh = p ? parseFloat(getComputedStyle(p).lineHeight) : NaN;
      const r = rectsOf(dc)[0];
      f.dropcap = { float: cs.float, side: cs.float, hLines: r && lh ? Math.round((r.height / scale / lh) * 100) / 100 : null };
      /* BEUK:dropcapheight — the lines set beside the cap (each line's first word past it), and where its baseline
         sits in lines (1 + its distance below line 1's baseline in line pitches; each baseline read from a zero-size
         inline-block placed on it, then taken away) */
      if (p && lh && r) {
        const rtlP = getComputedStyle(p).direction === 'rtl';
        const words = [];
        const tw2 = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        for (let t; (t = tw2.nextNode());) {
          if (dc.contains(t)) continue;
          const re = /\S+/g;
          for (let m; (m = re.exec(t.nodeValue));) {
            const rg = document.createRange();
            rg.setStart(t, m.index); rg.setEnd(t, m.index + m[0].length);
            // every piece of the word: a word hyphenated over two lines starts the second with its tail
            Array.from(rg.getClientRects()).filter((wr) => wr.width > 0).forEach((wr, k) => words.push({ node: t, off: m.index, top: wr.top, left: wr.left, right: wr.right, tail: k > 0 }));
          }
        }
        const lines = [];
        for (const w of words) {
          const last = lines[lines.length - 1];
          if (!last || Math.abs(w.top - last.top) > (lh * scale) / 2) lines.push({ top: w.top, first: w.tail ? null : w, left: w.left, right: w.right });
          else { last.left = Math.min(last.left, w.left); last.right = Math.max(last.right, w.right); if (!last.first && !w.tail) last.first = w; }
        }
        const dr = dc.getBoundingClientRect();
        const past = (l) => (rtlP ? l.right <= dr.left + 1 : l.left >= dr.right - 1);
        let beside = 0;
        while (beside < lines.length && past(lines[beside])) beside++;
        const probe = () => { const x = document.createElement('span'); x.setAttribute('style', 'display:inline-block;width:0;height:0;margin:0;padding:0;border:0'); return x; };
        const cp = probe();
        dc.appendChild(cp);
        let lp = null;
        if (lines.length && lines[0].first) {
          const w = lines[0].first;
          const rest = w.off > 0 ? w.node.splitText(w.off) : w.node;
          lp = probe();
          rest.parentNode.insertBefore(lp, rest);
        }
        const spans = lp ? Math.round((1 + (cp.getBoundingClientRect().top - lp.getBoundingClientRect().top) / scale / lh) * 100) / 100 : null;
        cp.remove();
        if (lp) lp.remove();
        p.normalize();
        Object.assign(f.dropcap, { beside, spans, lines: lines.length });
      }
    }
    const li = s.querySelector('.leadin');
    if (li) f.leadin = { caps: getComputedStyle(li).fontVariantCaps, text: li.textContent.trim().slice(0, 30) };
    // scene breaks: each drawn one shares its page with prose
    const prose = Array.from(s.querySelectorAll('p')).filter((p) => !p.closest('header.chapter-opening, .scene-break, .mnote'));
    const prosePages = new Set();
    for (const p of prose) for (const r of rectsOf(p)) prosePages.add(pageOf(r));
    const breaks = Array.from(s.querySelectorAll('.scene-break')).filter((b) => rectsOf(b).length);
    f.breaks = { n: breaks.length, alone: breaks.filter((b) => !rectsOf(b).some((r) => prosePages.has(pageOf(r)))).length };
    // no clip: every line inside its column (o.colW wide, o.colH tall), every title whole
    const outside = [];
    if (o.colW) {
      for (const x of textRects(s, [])) {
        const c = colOf(x.r);
        const left = off(x.r) - c * o.step, w = x.r.width / scale;
        const top = (x.r.top - fr.top) / scale - (o.originY || 0), h = x.r.height / scale;
        if (left < -1.5 || left + w > o.colW + 1.5 || (o.colH && (top < -1.5 || top + h > o.colH + 1.5))) outside.push(x.text + ' @' + left.toFixed(0) + ',' + top.toFixed(0) + ' ' + w.toFixed(0) + 'x' + h.toFixed(0));
      }
    }
    const cut = Array.from(s.querySelectorAll('.chapter-title, .part-title, .chapter-number, .chapter-subtitle')).filter((t) => rectsOf(t).length && t.scrollWidth > t.clientWidth + 1).map((t) => t.className);
    f.clip = { outside: outside.slice(0, 4), outsideN: outside.length, cut };
    f.notes = Array.from(s.querySelectorAll('.mnote')).filter((n) => rectsOf(n).length && (o.anyVisibility || getComputedStyle(n).visibility !== 'hidden')).length;
    const firstText = prose[0] || s.querySelector('p');
    f.dir = firstText ? getComputedStyle(firstText).direction : getComputedStyle(s).direction;
    if (title) f.titleAlign = getComputedStyle(title).textAlign;
    out.push(f);
  });
  return { scale, frtl, sections: out, step: o.step };
};
/* put on the page by the DevTools protocol (Playwright's evaluate), never by the page's own eval: CSP grants none */
const installMeasure = (p) => p.evaluate(`window.__measure = ${MEASURE.toString()}`);
const measureOn = async (p, o) => { await installMeasure(p); return p.evaluate((o) => window.__measure(o), o); };

/* ---- verdicts: one measured section -> the invariants it can speak to ---- */
/* the theme's drop cap depth, for the verdicts (set as each theme's measuring begins) */
const DEPTH = { n: 0 };
function verdicts(f, { plated, isPart, wantNote, rtl, epub }) {
  const v = {};
  if (plated) {
    const p = f.plate;
    if (!p) v['plate-own-page'] = { ok: false, why: 'no plate drawn' };
    else {
      const op = f.opening && f.opening.page;
      const own = p.othersN === 0 && p.beforeOpening !== false && (op == null || p.pages.every((x) => x < op));
      v['plate-own-page'] = { ok: own, why: `plate on page(s) ${p.pages.join('/')} (${p.h}px of ${p.colH || '?'}), opening on ${op}; ${p.othersN} other thing(s) on the plate's page${p.othersN ? ': ' + p.others.join(' | ') : ''}` };
    }
  }
  if (f.opening) {
    const o = f.opening;
    const after = !plated || !f.plate || epub ? o.page === 0 || o.page === f.firstPage : f.plate.pages.length && o.page === Math.max(...f.plate.pages) + 1;
    v.opening = { ok: !!after && o.stack.length === 0 && o.below === true, why: `opening on page ${o.page}${plated && f.plate ? ' (plate ' + f.plate.pages.join('/') + ')' : ''}; ${o.stack.length ? 'overlaps: ' + o.stack.join('; ') : 'parts in order'}; ${o.below === true ? 'text below it' : o.below}` };
  }
  if (f.dropcap) v['dropcap-float'] = { ok: f.dropcap.float === (rtl ? 'right' : 'left'), why: `float ${f.dropcap.float}, ${f.dropcap.hLines} lines tall` };
  /* BEUK:dropcapheight — the setting's N lines: N lines set beside the cap and its baseline on line N (within 0.15 of
     a line); a paragraph shorter than N + 1 lines is not judged. In the EPUB the reader sets the text in its own faces:
     Beuk's package carries no library face (epubFonts: uploaded, script and display faces only), so the size, worked
     out for the theme's faces, cannot put the baseline exactly on line N there. The wrap (N lines beside the cap) is
     what the CSS holds in any face, so that is what is judged; the baseline is measured and printed. */
  if (f.dropcap && f.dropcap.spans != null && DEPTH.n && f.dropcap.lines > DEPTH.n) v['dropcap-lines'] = epub
    ? { ok: f.dropcap.beside === DEPTH.n, why: `depth ${DEPTH.n}: ${f.dropcap.beside} line(s) beside the cap; its baseline on line ${f.dropcap.spans} in the reader's own faces (not judged: the EPUB carries no library face)` }
    : { ok: f.dropcap.beside === DEPTH.n && Math.abs(f.dropcap.spans - DEPTH.n) <= 0.15, why: `depth ${DEPTH.n}: ${f.dropcap.beside} line(s) beside the cap, its baseline on line ${f.dropcap.spans}` };
  if (f.leadin) v['leadin-smallcaps'] = { ok: /small-caps/.test(f.leadin.caps), why: `font-variant-caps ${f.leadin.caps} ("${f.leadin.text}")` };
  if (f.breaks && f.breaks.n) v['scene-break'] = { ok: f.breaks.alone === 0, why: `${f.breaks.n} break(s), ${f.breaks.alone} alone on a page` };
  if (isPart) v['part-page'] = { ok: !!f.part && f.part.pages.length === 1 && f.pages === 1 && !f.part.titleCut, why: f.part ? `divider on page(s) ${f.part.pages.join('/')}, section ${f.pages} page(s), title cut ${f.part.titleCut}` : 'no divider drawn' };
  v['no-clip'] = { ok: f.clip.outsideN === 0 && f.clip.cut.length === 0, why: `${f.clip.outsideN} line(s) outside the column${f.clip.outsideN ? ': ' + f.clip.outside.join(' | ') : ''}; cut: ${f.clip.cut.join(', ') || 'none'}` };
  if (wantNote) v['margin-notes'] = { ok: f.notes > 0, why: `${f.notes} note(s) drawn` };
  if (rtl) v['rtl-mirror'] = { ok: f.dir === 'rtl' && (!f.dropcap || f.dropcap.float === 'right') && (!f.titleAlign || f.titleAlign !== 'left'), why: `text ${f.dir}, drop cap ${f.dropcap ? f.dropcap.float : '-'}, title ${f.titleAlign || '-'}` };
  return v;
}

/* ---- the audit ---- */
/* quick (book.mjs's group, CI): the preview on its default device (Android tablet) and the Kindle for the first chapter
   only; the other devices are the stand-alone run's. */
export async function themesAudit({ browser, origin, out, check = () => {}, note = console.log, themes = null, quick = false }) {
  mkdirSync(out, { recursive: true });
  const shots = path.join(out, 'shots');
  mkdirSync(shots, { recursive: true });
  const matrix = {}; // theme -> surface -> invariant -> { ok, why: [] }
  const put = (th, surf, inv, ok, why) => {
    const m = ((matrix[th] ||= {})[surf] ||= {});
    const c = (m[inv] ||= { ok: true, why: [], fails: [], n: 0 });
    c.ok = c.ok && ok;
    c.n++;
    if (!ok) c.fails.push(why);
    else if (c.why.length < 2) c.why.push(why);
  };
  const putAll = (th, surf, where, v) => { for (const [k, x] of Object.entries(v)) put(th, surf, k, x.ok, where + ': ' + x.why); };
  const errors = [];
  const facts = {}; // theme -> what was measured beside the invariants (the drop cap's height against its setting)

  // ---- 1.0's page: the theme list, the print interior and the EPUB (2.0 builds both with this same code) ----
  const ctx1 = await browser.newContext({ viewport: { width: 1280, height: 900 }, serviceWorkers: 'block' });
  await ctx1.addInitScript(() => { try { localStorage.setItem('beuk.tour.v1', 'done'); } catch { /* none */ } });
  const one = await ctx1.newPage();
  one.on('pageerror', (e) => { if (!planted(e)) errors.push('1.0: ' + e); });
  await one.goto(origin + ONE);
  await one.waitForFunction(() => typeof applyBookDoc === 'function' && typeof epubFiles === 'function' && typeof PRESETS !== 'undefined', null, { timeout: 60_000 });
  const presets = await one.evaluate(() => PRESETS.map((p) => ({ id: p.id, name: p.name, theme: p.theme })));
  const { en, ar } = await auditBooks(one);
  const files = mkdtempSync(path.join(os.tmpdir(), 'beuk-themes-'));
  const enFile = path.join(files, 'lantern-audit.beuk-backup.json');
  const arFile = path.join(files, 'lantern-audit-ar.beuk-backup.json');
  writeFileSync(enFile, JSON.stringify(en));
  writeFileSync(arFile, JSON.stringify(ar));
  const book = en.book;
  // the body sections, and the front or back matter that leads with a plate (the dedication faces its own)
  const body = book.sections.filter((s) => s.included !== false && (s.kind === 'body' || s.plateId));
  const plated = new Set(body.filter((s) => s.plateId).map((s) => s.id));
  const noteId = book.sections.filter((s) => s.type === 'chapter')[1].id;
  const inBookIds = await one.evaluate((doc) => { applyBookDoc(JSON.parse(JSON.stringify(doc))); return state.sections.filter(inBook).map((s) => s.id); }, book);
  /* the quick run's sections: every kind of opening once (a plated front page, the prologue, a Part, chapter one, the
     note's chapter, the Spread chapter, no backdrop, whole, across) */
  const keyIds = new Set([body.find((s) => s.kind !== 'body'), body.find((s) => s.type === 'prologue'), body.find((s) => s.type === 'part'), body.find((s) => s.type === 'chapter'), body.find((s) => / \((no backdrop|whole plate|across)\)$/.test(s.title))].filter(Boolean).map((s) => s.id));
  for (const s of body) if (/ \((no backdrop|whole plate|across)\)$/.test(s.title) || s.backdropStrength === 'spread') keyIds.add(s.id);
  const spreadId = (body.find((s) => s.backdropStrength === 'spread') || {}).id;
  note(`book: ${body.length} body sections, ${plated.size} plated, the Spread chapter ${spreadId ? book.sections.find((s) => s.id === spreadId).title : 'none'}`);
  const list = presets.filter((p) => !themes || themes.includes(p.id));
  note(`themes: ${list.map((p) => p.id).join(', ')}`);
  const rdr = await browser.newContext({ viewport: { width: 600, height: 900 }, serviceWorkers: 'block' });
  const rp = await rdr.newPage();
  const pdfPage = await ctx1.newPage();

  for (const pr of list) {
    const th = pr.id;
    DEPTH.n = Number(pr.theme.dropDepth) || 0;
    for (const [lang, env] of [['en', en], ['ar', ar]]) {
      const surfP = lang === 'en' ? null : 'rtl';
      // the book wearing the theme, as the preset card leaves it: state.theme = a copy of the preset's theme
      await one.evaluate(async ({ doc, theme, id }) => {
        const d = JSON.parse(JSON.stringify(doc));
        d.theme = JSON.parse(JSON.stringify(theme));
        d.activePreset = id;
        applyBookDoc(d);
        await ensureScriptFonts(state.sections, state.meta.language, state.meta);
        await document.fonts.ready;
      }, { doc: env.book, theme: pr.theme, id: th });

      // ---- print interior: the PDF Chromium prints from buildPrintHtml, its pages read back from named destinations ----
      /* As the print renderer measures (deploy/renderer/spreads.mjs startPages): a zero-height marker at the top of
         each plate, at the top of the opening that follows it, and at the top and foot of each Part divider, each the
         target of a hidden link, so Chromium writes a named destination for it and the PDF says its page. */
      if (lang === 'en') {
        const html = await one.evaluate(async () => { try { await preparePrintPress(); } catch { /* unbaked prints as before */ } return buildPrintHtml(); });
        const secIds = await one.evaluate(() => state.sections.filter((s) => inBook(s) && s.type !== 'cover').map((s) => s.id));
        await pdfPage.setContent(html, { waitUntil: 'load' });
        await pdfPage.evaluate(() => document.fonts.ready);
        await pdfPage.evaluate(() => {
          const mark = (el, id, where) => {
            if (!el) return;
            const m = document.createElement('span');
            m.id = id;
            m.setAttribute('style', 'display:block;height:0;margin:0;padding:0;overflow:hidden');
            if (where === 'end') el.appendChild(m); else el.insertBefore(m, el.firstChild);
          };
          const links = [];
          document.querySelectorAll('section.print-sec').forEach((sec) => {
            const k = sec.id;
            const plate = sec.querySelector('figure.plate-page');
            if (plate) {
              mark(plate, 'ta-plate-' + k);
              // a chapter's opening, or (a plated front page) whatever stands after the plate
              const opening = sec.querySelector('header.chapter-opening') || plate.nextElementSibling;
              mark(opening, 'ta-open-' + k);
              links.push('ta-plate-' + k, 'ta-open-' + k);
            }
            const part = sec.querySelector('.part-divider');
            if (part) { mark(part, 'ta-part-' + k); mark(part, 'ta-partend-' + k, 'end'); links.push('ta-part-' + k, 'ta-partend-' + k); }
          });
          const box = document.createElement('div');
          box.setAttribute('style', 'position:absolute;width:1px;height:1px;overflow:hidden');
          box.innerHTML = links.map((id) => '<a href="#' + id + '">.</a>').join('');
          document.body.insertBefore(box, document.body.firstChild);
        });
        const pdfFile = path.join(out, `print-${th}.pdf`);
        await pdfPage.pdf({ path: pdfFile, preferCSSPageSize: true, printBackground: true });
        const starts = await startPages(readFileSync(pdfFile));
        const pg = (id) => (starts.has(id) ? starts.get(id) : null);
        secIds.forEach((id, k) => {
          const s = book.sections.find((x) => x.id === id);
          if (!s) return;
          if (s.type === 'part') {
            const a = pg('ta-part-ps-' + k), z = pg('ta-partend-ps-' + k), nextOpen = secIds.slice(k + 1).map((_, j) => pg('ta-plate-ps-' + (k + 1 + j)) ?? pg('ta-open-ps-' + (k + 1 + j))).find((x) => x != null);
            put(th, 'print-pdf', 'part-page', a != null && a === z && (nextOpen == null || nextOpen > a), `part "${s.title}": divider from PDF page ${a == null ? '?' : a + 1} to ${z == null ? '?' : z + 1}; the next plated section from page ${nextOpen == null ? '?' : nextOpen + 1}`);
            return;
          }
          if (!plated.has(id)) return;
          const p = pg('ta-plate-ps-' + k), o = pg('ta-open-ps-' + k);
          put(th, 'print-pdf', 'plate-own-page', p != null && o === p + 1, `${s.title}: plate on PDF page ${p == null ? '?' : p + 1}, what follows it from page ${o == null ? '?' : o + 1}`);
        });
      }

      // ---- the print view's pages (1.0's pivSectionFlow: the flow the viewer's print pages are windows onto) ----
      await installMeasure(one);
      const pv = await one.evaluate(() => {
        pivEnsureStyle();
        const g = pivGeometry();
        const box = $('pivMeasure');
        const res = [];
        for (const s of state.sections.filter((x) => inBook(x) && (x.kind === 'body' || plateImage(x)))) {
          box.innerHTML = '';
          const flow = pivSectionFlow(s, g);
          box.appendChild(flow);
          window.__mflow = flow;
          const m = window.__measure({ step: g.contentW + 96, colW: g.contentW, colH: g.contentH, scale: 1, anyVisibility: true });
          res.push({ id: s.id, m: m.sections[0], scale: m.scale });
        }
        box.innerHTML = '';
        window.__mflow = null;
        return res;
      });
      for (const x of pv) {
        const s = book.sections.find((y) => y.id === x.id);
        putAll(th, surfP || 'viewer-print', 'print view ' + s.title, verdicts(x.m, { plated: plated.has(s.id), isPart: s.type === 'part', wantNote: s.id === noteId, rtl: lang === 'ar' }));
      }

      // ---- EPUB: generic and KDP, every file hashed (parity) and every chapter rendered as a paged reader ----
      for (const preset of lang === 'en' ? ['generic', 'kdp'] : ['generic']) {
        const surf = lang === 'en' ? 'epub-' + preset : 'rtl';
        const pk = await one.evaluate(async (preset) => {
          const files = epubFiles(preset);
          const plan = epubPlan().map((p) => ({ id: p.section.id, plate: !!p.plate, file: 'OEBPS/' + p.file }));
          const hashes = [];
          for (const f of files) {
            const c = String(f.content).replace(/<meta property="dcterms:modified">[^<]*<\/meta>/, '<meta property="dcterms:modified">MASKED</meta>');
            const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(c));
            hashes.push({ path: f.path, sha256: Array.from(new Uint8Array(h)).map((x) => x.toString(16).padStart(2, '0')).join('') });
          }
          return { files: files.map((f) => ({ path: f.path, binary: !!f.binary, content: String(f.content) })), plan, hashes };
        }, preset);
        if (lang === 'en') {
          mkdirSync(path.join(out, 'epub-parity'), { recursive: true });
          writeFileSync(path.join(out, 'epub-parity', `${th}--${preset}.json`), JSON.stringify(pk.hashes, null, 1) + '\n');
        }
        const byPath = new Map(pk.files.map((f) => [f.path, f]));
        await rp.unroute('**/*').catch(() => undefined);
        await rp.route('http://epub.test/**', (route) => {
          const p = decodeURIComponent(new URL(route.request().url()).pathname.slice(1));
          const f = byPath.get(p);
          if (!f) return route.fulfill({ status: 404, body: '' });
          const ext = path.extname(p).toLowerCase();
          const type = { '.xhtml': 'application/xhtml+xml', '.css': 'text/css', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' }[ext] || 'application/octet-stream';
          return route.fulfill({ status: 200, contentType: type, body: f.binary ? Buffer.from(f.content, 'base64') : f.content });
        });
        for (const s of quick ? body.filter((x) => keyIds.has(x.id) || x.id === noteId) : body) {
          const entries = pk.plan.filter((p) => p.id === s.id);
          const plateE = entries.find((p) => p.plate), secE = entries.find((p) => !p.plate);
          if (plated.has(s.id)) {
            if (!plateE) { put(th, surf, 'plate-own-page', false, `${s.title}: no plate file in the package`); }
            else {
              const pf = byPath.get(plateE.file);
              const own = !!pf && /class="plate-full/.test(pf.content) && !/chapter-opening|<p[ >]/.test(pf.content.replace(/<p class="plate-caption"[\s\S]*?<\/p>/, ''));
              const inChapter = secE && /class="plate-(page|full)/.test(byPath.get(secE.file)?.content || '');
              put(th, surf, 'plate-own-page', own && !inChapter && pk.plan.indexOf(plateE) < pk.plan.indexOf(secE), `${s.title}: plate file ${plateE.file.replace('OEBPS/Text/', '')} ${own ? 'holds the plate alone' : 'holds more than the plate'}${inChapter ? '; the chapter file carries a plate too' : ''}; it reads before the chapter file`);
            }
          }
          if (!secE) continue;
          await rp.goto('http://epub.test/' + secE.file);
          await rp.addStyleTag({ content: 'html { margin: 0 !important; padding: 40px 36px !important; height: 820px !important; width: 528px !important; column-width: 528px !important; column-gap: 72px !important; column-fill: auto !important; overflow: hidden !important; box-sizing: content-box !important; } body { margin: 0 !important; }' });
          await rp.evaluate(() => document.fonts.ready);
          await installMeasure(rp);
          const m = await rp.evaluate(() => { window.__mflow = document.documentElement; return window.__measure({ step: 600, colW: 528, colH: 820, originX: 36, originY: 40, scale: 1 }); });
          const f = m.sections[0];
          const v = verdicts(f, { plated: false, isPart: s.type === 'part', wantNote: s.id === noteId, rtl: lang === 'ar', epub: true });
          if (plated.has(s.id)) delete v['plate-own-page'];
          putAll(th, surf, `${preset} ${secE.file.replace('OEBPS/Text/', '')}`, v);
          if (s.type === 'chapter' && s === body.find((x) => x.type === 'chapter')) {
            await rp.screenshot({ path: path.join(shots, `${th}-${lang}-${preset}-chapter1-p1.png`) });
            if (plateE) {
              await rp.goto('http://epub.test/' + plateE.file);
              await rp.addStyleTag({ content: 'html { margin: 0 !important; padding: 40px 36px !important; height: 820px !important; width: 528px !important; column-width: 528px !important; column-gap: 72px !important; column-fill: auto !important; overflow: hidden !important; box-sizing: content-box !important; } body { margin: 0 !important; }' });
              await rp.screenshot({ path: path.join(shots, `${th}-${lang}-${preset}-chapter1-plate.png`) });
            }
          }
        }
      }
    }
  }
  await ctx1.close();
  await rdr.close();

  // ---- 2.0: the Style tab's preview, the book viewer and 390 px, the theme applied by its card ----
  const openStudio = async (ctx, file) => {
    const page = await ctx.newPage();
    page.on('pageerror', (e) => { if (!planted(e)) errors.push('2.0: ' + e); });
    await page.goto(origin + '/studio/');
    await page.waitForSelector('#topbar');
    await page.waitForSelector('#btnOpenBackup', { state: 'attached', timeout: 30_000 });
    await page.setInputFiles('#btnOpenBackup + input', file);
    await page.waitForSelector('#btnOpenBackup', { state: 'detached', timeout: 60_000 });
    await page.waitForFunction(() => !!window.beukPreview && document.getElementById('btnExport')?.getAttribute('aria-disabled') === null, null, { timeout: 60_000 });
    return page;
  };
  const applyPreset = async (page, id) => {
    await page.click('#tabBtnType');
    await page.waitForFunction(() => document.querySelectorAll('#presetGrid [data-preset]').length === 15, null, { timeout: 60_000 });
    await page.click(`#presetGrid [data-preset="${id}"]`);
    await page.waitForFunction((id) => document.querySelector('#presetGrid .preset-card.active')?.getAttribute('data-preset') === id, id, { timeout: 10_000 });
    await page.waitForTimeout(500);
  };
  const choose = async (page, i, title) => {
    await page.click('#tabBtnContent');
    await page.locator(`#structureList .sec-item[data-index="${i}"]`).click();
    await page.waitForFunction((t) => (document.getElementById('previewSectionName')?.textContent || '').includes(t) && document.getElementById('pageFlow').childElementCount > 0, title, { timeout: 30_000 });
    await page.waitForTimeout(300);
  };
  const previewMeasure = async (page, device) => {
    await page.evaluate(async (d) => {
      window.beukPreview.call('setDevice', d);
      await new Promise((r) => setTimeout(r, 800));
      await document.fonts.ready;
      window.beukPreview.call('goToPage', 1, true);
    }, device);
    const geo = await page.evaluate(() => {
      const flow = document.getElementById('pageFlow');
      const w = parseFloat(flow.style.width), colW = parseFloat(flow.style.columnWidth);
      return { colW, colH: parseFloat(flow.style.height) || flow.clientHeight, twoUp: colW < w / 1.5 };
    });
    return measureOn(page, { flowSel: '#pageFlow', step: geo.colW + 64, perPage: 1, colW: geo.colW, colH: geo.colH });
  };
  const indexOf = (doc, id) => doc.book.sections.findIndex((s) => s.id === id);

  for (const pr of list) {
    const th = pr.id;
    DEPTH.n = Number(pr.theme.dropDepth) || 0;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, serviceWorkers: 'block', reducedMotion: 'reduce', acceptDownloads: true });
    await ctx.addInitScript(() => { try { localStorage.setItem('beuk.tour.v1', 'done'); } catch { /* none */ } });
    try {
      const page = await openStudio(ctx, enFile);
      await applyPreset(page, th);
      // ---- the preview, every body section, three devices ----
      for (const s of quick ? body.filter((x) => keyIds.has(x.id) || x.id === noteId) : body) {
        await choose(page, indexOf(en, s.id), s.title);
        const first = s === body.find((x) => x.type === 'chapter');
        for (const d of quick ? (first ? PREVIEW_DEVICES : ['android']) : first || s.id === spreadId ? ALL_DEVICES : PREVIEW_DEVICES) {
          const m = await previewMeasure(page, d);
          if (m.error) { put(th, 'preview', 'plate-own-page', false, `${s.title} ${d}: ${m.error}`); continue; }
          putAll(th, 'preview', `${d} ${s.title}`, verdicts(m.sections[0], { plated: plated.has(s.id), isPart: s.type === 'part', wantNote: s.id === noteId }));
          if (d === 'android' && s === body.find((x) => x.type === 'chapter')) {
            { const dcm = m.sections[0].dropcap; facts[th] = { dropDepth: pr.theme.dropDepth, dropcapBox: dcm ? dcm.hLines : null, dropcapBaselineLine: dcm ? dcm.spans : null, dropcapBeside: dcm ? dcm.beside : null, previewPages: m.sections[0].pages }; }
            for (const pg of [1, 2]) {
              await page.evaluate((p) => window.beukPreview.call('goToPage', p, true), pg);
              await page.waitForTimeout(250);
              await page.locator('#deviceFrame').screenshot({ path: path.join(shots, `${th}-preview-android-chapter1-p${pg}.png`) });
            }
          }
        }
      }
      // ---- the book viewer: the e-reader, then the print pages ----
      await page.click('#btnExport');
      await page.waitForFunction(() => document.getElementById('modalExport')?.classList.contains('open'), null, { timeout: 30_000 });
      await page.click('#btnProofRead');
      await page.waitForFunction(() => window.beukViewer && window.beukViewer.state() && window.beukViewer.state().ebReady, null, { timeout: 120_000 });
      await page.waitForTimeout(400);
      const ids = await page.evaluate(() => Array.from(document.querySelectorAll('.bv-toc li[data-key]')).map((l) => l.getAttribute('data-key')));
      const ebStep = await page.evaluate(() => window.beukViewer.state().ebStep);
      const eb = await measureOn(page, { flowSel: '.bv-ebflow', secSel: '.bv-ebsec', step: ebStep });
      const flowGeo = await page.evaluate(() => { const f = document.querySelector('.bv-ebflow'); return { w: f.clientWidth, h: f.clientHeight }; });
      const ebIdx = await page.evaluate(() => Array.from(document.querySelectorAll('.bv-ebsec')).map((x) => Number(x.getAttribute('data-i'))));
      eb.sections.forEach((f, k) => {
        const s = body.find((x) => x.id === inBookIds[ebIdx[k]]);
        if (!s) return;
        // a column is the flow's own width; one step is the screen
        f.clip.outsideN = 0;
        putAll(th, 'viewer-ebook', s.title, verdicts(f, { plated: plated.has(s.id), isPart: s.type === 'part', wantNote: s.id === noteId }));
      });
      const ebNoClip = await page.evaluate(() => {
        const f = document.querySelector('.bv-ebflow'), st = window.beukViewer.state();
        const fr = f.getBoundingClientRect(), bad = [];
        const tw = document.createTreeWalker(f, NodeFilter.SHOW_TEXT);
        for (let t; (t = tw.nextNode());) {
          if (!t.nodeValue.trim()) continue;
          const rg = document.createRange(); rg.selectNodeContents(t);
          for (const r of rg.getClientRects()) {
            if (r.width < 0.5) continue;
            const x = r.left - fr.left, col = Math.floor(x / st.ebStep + 1e-3), left = x - col * st.ebStep;
            if (left < -1.5 || left + r.width > f.clientWidth + 1.5 || r.top < fr.top - 1.5 || r.bottom > fr.top + f.clientHeight + 1.5) bad.push(t.nodeValue.trim().slice(0, 30));
          }
        }
        return bad;
      });
      put(th, 'viewer-ebook', 'no-clip', ebNoClip.length === 0, `whole book: ${ebNoClip.length} line(s) outside the screen's column${ebNoClip.length ? ': ' + ebNoClip.slice(0, 3).join(' | ') : ''} (${flowGeo.w}x${flowGeo.h})`);
      const ch1 = body.find((x) => x.type === 'chapter');
      await page.evaluate((id) => document.querySelector(`.bv-toc li[data-key="${id}"] button`)?.click(), ch1.id);
      await page.waitForTimeout(700);
      await page.locator('.bv-reader').screenshot({ path: path.join(shots, `${th}-viewer-ebook-chapter1-p1.png`) });
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(700);
      await page.locator('.bv-reader').screenshot({ path: path.join(shots, `${th}-viewer-ebook-chapter1-p2.png`) });
      // the print pages: each plated chapter's opening spread
      await page.evaluate(() => document.querySelectorAll('.bv-seg button')[0].click());
      await page.waitForFunction(() => window.beukViewer.state().mode === 'print' && window.beukViewer.state().spreads > 0, null, { timeout: 120_000 });
      await page.waitForTimeout(600);
      for (const s of body.filter((x) => plated.has(x.id) && (!quick || keyIds.has(x.id)))) {
        await page.evaluate((id) => document.querySelector(`.bv-toc li[data-key="${id}"] button`)?.click(), s.id);
        await page.waitForFunction(() => { const st = window.beukViewer.state(); return st.open && !st.moving && !st.turning && !st.fading; }, null, { timeout: 30_000 });
        await page.waitForTimeout(500);
        const sp = await page.evaluate(() => {
          const pages = Array.from(document.querySelectorAll('.bv-slot .piv-page'));
          return pages.map((pg) => {
            const clip = pg.querySelector('.piv-clip');
            const r = { n: Number(pg.getAttribute('data-page')), plateLeaf: pg.classList.contains('piv-plate-leaf'), blank: pg.classList.contains('piv-blank') };
            if (clip) {
              const cr = clip.getBoundingClientRect();
              const leaf = clip.classList.contains('piv-set') ? clip.firstElementChild.shadowRoot : clip; // (a page the engine set stands in a shadow root of its own)
              const inClip = (el) => !!el && Array.from(el.getClientRects()).some((x) => x.width > 0.5 && x.height > 0.5 && x.right > cr.left + 1 && x.left < cr.right - 1 && x.bottom > cr.top + 1 && x.top < cr.bottom - 1);
              r.opening = inClip(leaf.querySelector('header.chapter-opening'));
              r.plateInClip = inClip(leaf.querySelector('.plate-page'));
              r.title = (leaf.querySelector('.chapter-title')?.textContent || '').trim();
              const tw = document.createTreeWalker(leaf, NodeFilter.SHOW_TEXT);
              r.text = false;
              for (let t; !r.text && (t = tw.nextNode());) { if (!t.nodeValue.trim()) continue; const rg = document.createRange(); rg.selectNodeContents(t); r.text = Array.from(rg.getClientRects()).some((x) => x.width > 0.5 && x.right > cr.left + 1 && x.left < cr.right - 1 && x.bottom > cr.top + 1 && x.top < cr.bottom - 1); }
            }
            return r;
          });
        });
        const left = sp[0], right = sp[1];
        const ok = !!left && !!right && left.plateLeaf && !right.plateLeaf && right.plateInClip === false && right.text === true && (s.kind !== 'body' || (right.opening === true && right.title === s.title));
        put(th, 'viewer-print', 'plate-own-page', ok, `${s.title}: spread ${JSON.stringify(sp.map((x) => ({ n: x.n, plateLeaf: x.plateLeaf, opening: x.opening, plateInClip: x.plateInClip, text: x.text })))}`);
        if (s === ch1) await page.locator('.bv-pages').screenshot({ path: path.join(shots, `${th}-viewer-print-chapter1-spread.png`) });
      }
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      // ---- 390 px: the Style tab and the preview, no sideways scroll ----
      await page.setViewportSize({ width: 390, height: 844 });
      await page.waitForTimeout(600);
      const wide = () => page.evaluate(() => {
        const se = document.scrollingElement;
        const bad = Array.from(document.querySelectorAll('body *')).filter((el) => {
          const r = el.getBoundingClientRect();
          if (r.width < 1 || r.height < 1) return false;
          const cs = getComputedStyle(el);
          if (cs.position === 'fixed' || cs.visibility === 'hidden') return false;
          if (el.closest('#pageFlow, #deskFlow, #deskMeasure, #pivMeasure, [aria-hidden="true"], .modal-back:not(.open)')) return false;
          return r.right > window.innerWidth + 1 || r.left < -1;
        }).slice(0, 4).map((el) => (el.id ? '#' + el.id : el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0]));
        return { scroll: se.scrollWidth, win: window.innerWidth, bad };
      });
      await page.evaluate(() => document.querySelector('#mobileTabs [data-mstyle="1"]')?.click());
      await page.waitForTimeout(600);
      const w1 = await wide();
      await page.screenshot({ path: path.join(shots, `${th}-390-style.png`) });
      await page.evaluate(() => document.querySelector('#mobileTabs [data-mpane="preview"]')?.click());
      await page.waitForTimeout(900);
      const w2 = await wide();
      await page.screenshot({ path: path.join(shots, `${th}-390-preview.png`) });
      put(th, '390', 'no-overflow-390', w1.scroll <= w1.win && w2.scroll <= w2.win, `Style tab: scrollWidth ${w1.scroll} at ${w1.win}${w1.bad.length ? ' (past the edge: ' + w1.bad.join(', ') + ')' : ''}; preview: ${w2.scroll}${w2.bad.length ? ' (past the edge: ' + w2.bad.join(', ') + ')' : ''}`);
      // ---- the Arabic book in the preview ----
      const ctxA = await browser.newContext({ viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1, serviceWorkers: 'block', reducedMotion: 'reduce' });
      await ctxA.addInitScript(() => { try { localStorage.setItem('beuk.tour.v1', 'done'); } catch { /* none */ } });
      const pa = await openStudio(ctxA, arFile);
      await applyPreset(pa, th);
      for (const s of body.filter((x) => x.type === 'part' || x === ch1 || x.id === noteId)) {
        await choose(pa, indexOf(ar, s.id), s.title);
        const m = await previewMeasure(pa, 'android');
        putAll(th, 'rtl', `preview ${s.title}`, verdicts(m.sections[0], { plated: plated.has(s.id), isPart: s.type === 'part', wantNote: s.id === noteId, rtl: true }));
        if (s === ch1) for (const pg of [1, 2]) {
          await pa.evaluate((p) => window.beukPreview.call('goToPage', p, true), pg);
          await pa.waitForTimeout(250);
          await pa.locator('#deviceFrame').screenshot({ path: path.join(shots, `${th}-rtl-preview-chapter1-p${pg}.png`) });
        }
      }
      await ctxA.close();
    } catch (e) {
      put(th, 'preview', 'plate-own-page', false, 'the run threw: ' + (e && e.stack ? e.stack.split('\n').slice(0, 3).join(' ') : e));
    } finally {
      await ctx.close();
    }
  }

  // ---- the matrix ----
  writeFileSync(path.join(out, 'facts.json'), JSON.stringify(facts, null, 1) + '\n');
  note('drop caps (preview Android, chapter one; setting: the line its baseline sits on / lines beside it / its box in lines): ' + Object.entries(facts).map(([k, f]) => k + ' ' + f.dropDepth + ': ' + f.dropcapBaselineLine + ' / ' + f.dropcapBeside + ' / ' + f.dropcapBox).join(', '));
  writeFileSync(path.join(out, 'matrix.json'), JSON.stringify(matrix, null, 1) + '\n');
  const md = ['| theme | ' + SURFACES.join(' | ') + ' |', '|---|' + SURFACES.map(() => '---').join('|') + '|'];
  for (const pr of list) {
    const row = SURFACES.map((sf) => {
      const m = (matrix[pr.id] || {})[sf] || {};
      const fails = INVARIANTS.filter((k) => m[k] && !m[k].ok);
      const n = INVARIANTS.filter((k) => m[k]).length;
      return n === 0 ? 'n/a' : fails.length ? 'FAIL: ' + fails.join(', ') : `pass (${n})`;
    });
    md.push(`| ${pr.name} (${pr.id}) | ${row.join(' | ')} |`);
  }
  writeFileSync(path.join(out, 'matrix.md'), md.join('\n') + '\n');
  note(md.join('\n'));
  for (const pr of list) for (const sf of SURFACES) for (const k of INVARIANTS) {
    const c = ((matrix[pr.id] || {})[sf] || {})[k];
    if (c) check(c.ok, `themes ${pr.id} ${sf} ${k}: ${c.ok ? c.n + ' measured, e.g. ' + c.why.join(' || ') : c.fails.length + ' of ' + c.n + ' failed: ' + c.fails.slice(0, 6).join(' || ')}`);
  }
  check(errors.length === 0, `themes: no page errors${errors.length ? ': ' + errors.slice(0, 3).join(' | ') : ''}`);
  return matrix;
}

/* ---- run by itself ---- */
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { startServer } = await import('./serve.mjs');
  if (!existsSync(path.join(REPO, 'client', 'next', 'index.html'))) {
    console.error('client/next/ has no build: run `npm run build` in studio/ first');
    process.exit(2);
  }
  const OUT = path.resolve(process.env.SHOTS || mkdtempSync(path.join(os.tmpdir(), 'beuk-themes-out-')));
  const pw = await import(process.env.PLAYWRIGHT_CORE ? pathToFileURL(path.join(process.env.PLAYWRIGHT_CORE, 'index.mjs')).href : 'playwright-core');
  const chromium = pw.chromium || pw.default.chromium;
  const browser = await chromium.launch({ headless: true, ...(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {}) });
  const srv = await startServer({ repo: REPO });
  const failures = [];
  const check = (ok, what) => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}`); if (!ok) failures.push(what); };
  try {
    await themesAudit({ browser, origin: srv.origin, out: OUT, check, themes: process.env.THEMES ? process.env.THEMES.split(',') : null });
  } catch (e) {
    check(false, 'the audit threw: ' + (e && e.stack ? e.stack : e));
  } finally {
    await browser.close();
    await srv.stop().catch(() => undefined);
  }
  console.log(`\n${failures.length ? 'FAILED' : 'PASSED'}: ${failures.length} failing check(s); output in ${OUT}`);
  process.exit(failures.length ? 1 : 0);
}
