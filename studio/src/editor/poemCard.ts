import type { PoemCardText } from '../closure/index';
import { loadBookFaces } from '../viewer/data';
import { exportRun } from '../export/state';
import { loadPrint } from '../print/print';

/* BEUK:poemcard — a poem as one picture (Poem Mode v1.1): the title, every line, the author, in the book's own
   typefaces and on the poem's own paper. Drawn on this device (a canvas), 1080 pixels wide.

   The engine reads the poem (client/index.html, poemCardOf: the same reading as every other surface, so a redacted
   stretch is its blocks and a note mark is not there). This file measures and draws.

   NOTHING IS CUT. The type is the largest at which no line has to be turned over and the card stays within a
   portrait's height; failing that the card grows taller; and only a line too long for the smallest type is turned
   over, its rest set in from the margin as printed verse is. A poem whose card would pass what a browser can draw
   (CARD_MAX_H) gets no card, and the dialog says so. */

export const CARD_W = 1080;
const CARD_MIN_H = 1080;
/** A portrait card (4:5), the tallest a card is while the type can still be made smaller. */
const CARD_FIT_H = 1350;
/** Browsers draw no canvas beyond some 16 million pixels (Safari on a phone): 1080 across, this is within it. */
export const CARD_MAX_H = 15_000;
const PAD = 104;
const SIZES = [46, 42, 38, 35, 32, 29, 26];
const LEAD = 1.5;
const TURN = 1.6; // em a turned-over line is set in

export type Run = { text: string; em: boolean; strong: boolean };
export type CardFaces = { body: string; head: string };
type Role = 'title' | 'body' | 'author';
type Measure = (text: string, font: string) => number;
export type CardLine = { y: number; x: number; w: number; size: number; role: Role; runs: Run[] };
export type CardPlan = { h: number; size: number; turned: boolean; lines: CardLine[]; rule: { y: number } | null };

/** A line's HTML (inlineMd's) as runs of roman, italic and bold words. */
export function runsOf(html: string): Run[] {
  const doc = new DOMParser().parseFromString('<body>' + html + '</body>', 'text/html');
  const out: Run[] = [];
  const walk = (n: Node, em: boolean, strong: boolean) => {
    n.childNodes.forEach((k) => {
      if (k.nodeType === 3) {
        const text = (k.nodeValue ?? '').replace(/\s+/g, ' ');
        const last = out[out.length - 1];
        if (!text) return;
        if (last && last.em === em && last.strong === strong) last.text += text;
        else out.push({ text, em, strong });
      } else if (k instanceof Element) walk(k, em || /^(em|i)$/i.test(k.tagName), strong || /^(strong|b)$/i.test(k.tagName));
    });
  };
  walk(doc.body, false, false);
  return out;
}
const words = (runs: Run[]) => runs.map((r) => r.text).join('');

export function fontOf(run: Pick<Run, 'em' | 'strong'>, role: Role, size: number, faces: CardFaces): string {
  return (run.em ? 'italic ' : '') + (run.strong ? 'bold ' : role === 'title' ? '600 ' : '') + size + 'px ' + (role === 'title' ? faces.head : faces.body);
}
const graphemes = (s: string): string[] =>
  typeof Intl !== 'undefined' && 'Segmenter' in Intl ? Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s), (x) => x.segment) : Array.from(s);

/** The runs set within `first` pixels, and `rest` for every line after the first; broken at spaces, and inside a word
 *  only when the word alone is wider than the line (or its script writes no spaces). */
function wrap(runs: Run[], role: Role, size: number, faces: CardFaces, measure: Measure, first: number, rest: number): Run[][] {
  const width = (rs: Run[]) => rs.reduce((n, r) => n + measure(r.text, fontOf(r, role, size, faces)), 0);
  if (width(runs) <= first) return [runs];
  const lines: Run[][] = [];
  let cur: Run[] = [];
  const room = () => (lines.length ? rest : first);
  const trimmed = (rs: Run[]) => {
    const out = rs.map((r) => ({ ...r }));
    while (out.length && !(out[out.length - 1]!.text = out[out.length - 1]!.text.trimEnd())) out.pop();
    return out;
  };
  const push = () => {
    const l = trimmed(cur);
    if (l.length) lines.push(l);
    cur = [];
  };
  const put = (r: Run, text: string) => {
    const last = cur[cur.length - 1];
    if (last && last.em === r.em && last.strong === r.strong) last.text += text;
    else cur.push({ ...r, text });
  };
  const fits = (r: Run, text: string) => width(trimmed([...cur, { ...r, text }])) <= room();
  for (const r of runs)
    for (const tok of r.text.match(/\s+|\S+/g) ?? []) {
      if (!tok.trim()) {
        if (cur.length) put(r, tok);
        continue;
      }
      if (fits(r, tok)) {
        put(r, tok);
        continue;
      }
      if (cur.length && width([{ ...r, text: tok }]) <= rest) {
        push();
        put(r, tok);
        continue;
      }
      for (const g of graphemes(tok)) {
        if (cur.length && !fits(r, g)) push();
        put(r, g);
      }
    }
  push();
  return lines;
}

/** Where everything on the card goes; null when the poem's card would be taller than a browser can draw. */
export function planCard(card: PoemCardText, faces: CardFaces, measure: Measure): CardPlan | null {
  const inner = CARD_W - 2 * PAD;
  const title = runsOf(card.title), author = runsOf(card.author);
  const stanzas = card.stanzas.map((st) => (st.rule ? null : st.lines.map((l) => ({ indent: l.indent, runs: runsOf(l.html) })).filter((l) => words(l.runs).trim())));
  const at = (size: number): CardPlan => {
    const step = size * LEAD, titleSize = Math.round(size * 1.45), authorSize = Math.round(size * 0.78);
    const sp = measure(' ', fontOf({ em: false, strong: false }, 'body', size, faces));
    const lines: CardLine[] = [];
    let turned = false, y = 0, rule: CardPlan['rule'] = null;
    const across = (runs: Run[], role: Role, sz: number) => runs.reduce((n, r) => n + measure(r.text, fontOf(r, role, sz, faces)), 0);
    if (words(title).trim()) {
      for (const runs of wrap(title, 'title', titleSize, faces, measure, inner, inner)) {
        lines.push({ y: y + titleSize, x: 0, w: across(runs, 'title', titleSize), size: titleSize, role: 'title', runs });
        y += titleSize * 1.25;
      }
      rule = { y: y + size * 0.75 };
      y += size * 1.7;
    }
    const verse: CardLine[] = [];
    let any = false;
    for (const st of stanzas) {
      if (any) y += step * 0.75;
      any = true;
      if (st === null) {
        const runs = [{ text: '* * *', em: false, strong: false }];
        lines.push({ y: y + size, x: 0, w: across(runs, 'body', size), size, role: 'author', runs });
        y += step;
        continue;
      }
      for (const l of st) {
        const x = Math.min(l.indent * sp, inner / 3);
        const set = wrap(l.runs, 'body', size, faces, measure, inner - x, inner - x - TURN * size);
        if (set.length > 1) turned = true;
        set.forEach((runs, k) => {
          verse.push({ y: y + size, x: x + (k ? TURN * size : 0), w: across(runs, 'body', size), size, role: 'body', runs });
          y += step;
        });
      }
    }
    // the block of verse is as wide as its longest line and stands centred, its lines ranged as the poem's are
    const block = verse.reduce((n, l) => Math.max(n, l.x + l.w), 0);
    const end = card.align === 'right';
    for (const l of verse) l.x = card.align === 'center' ? (CARD_W - l.w + l.x) / 2 : (CARD_W - block) / 2 + (end ? block - l.w - l.x : l.x);
    if (words(author).trim()) {
      y += step * 0.9;
      for (const runs of wrap(author, 'author', authorSize, faces, measure, inner, inner)) {
        lines.push({ y: y + authorSize, x: 0, w: across(runs, 'author', authorSize), size: authorSize, role: 'author', runs });
        y += authorSize * LEAD;
      }
    }
    for (const l of lines) l.x = (CARD_W - l.w) / 2;
    const h = Math.max(CARD_MIN_H, Math.ceil(y + 2 * PAD));
    const top = (h - y) / 2;
    const all = [...lines, ...verse].map((l) => ({ ...l, y: l.y + top })).sort((a, b) => a.y - b.y);
    return { h, size, turned, lines: all, rule: rule && { y: rule.y + top } };
  };
  const plans = SIZES.map(at);
  const plan = plans.find((p) => !p.turned && p.h <= CARD_FIT_H) ?? plans.find((p) => !p.turned) ?? plans[plans.length - 1]!;
  return plan.h > CARD_MAX_H ? null : plan;
}

/** Draw the plan. In a right-to-left book every line is mirrored: "left" ranges at the right, where its lines begin. */
export function drawCard(ctx: CanvasRenderingContext2D, plan: CardPlan, card: PoemCardText, faces: CardFaces): void {
  const p = card.paper, ink = p ? p.ink : '#1b1b1b';
  ctx.fillStyle = p ? p.bg : '#ffffff';
  ctx.fillRect(0, 0, CARD_W, plan.h);
  if (p) {
    const g = ctx.createRadialGradient(CARD_W / 2, 0, 0, CARD_W / 2, 0, Math.max(CARD_W, plan.h));
    g.addColorStop(0, p.bg);
    g.addColorStop(1, p.bg2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD_W, plan.h);
    if (p.framed) {
      ctx.strokeStyle = p.rule;
      ctx.lineWidth = 3;
      ctx.strokeRect(36, 36, CARD_W - 72, plan.h - 72);
    }
  }
  if (plan.rule) {
    ctx.fillStyle = p ? p.rule : '#bdbdbd';
    ctx.fillRect(CARD_W / 2 - 45, plan.rule.y, 90, 2);
  }
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  ctx.direction = card.rtl ? 'rtl' : 'ltr';
  ctx.textAlign = 'left';
  for (const l of plan.lines) {
    let x = card.rtl ? CARD_W - l.x : l.x;
    for (const r of l.runs) {
      ctx.font = fontOf(r, l.role, l.size, faces);
      const w = ctx.measureText(r.text).width;
      ctx.fillText(r.text, card.rtl ? x - w : x, l.y);
      x += card.rtl ? -w : w;
    }
  }
}

export type CardResult = { blob: Blob; src: string; w: number; h: number; leftOut: boolean; title: string } | { why: 'empty' | 'long' | 'failed' };

/** The card of the open book's section `id`, as a PNG: `blob` to save, `src` to show (the site's policy lets a page show
 *  data: pictures, never blob: ones). */
export async function makePoemCard(id: string): Promise<CardResult> {
  await loadPrint();
  await loadBookFaces();
  const got = exportRun((c) => {
    const st = c.getState() as unknown as { theme?: Record<string, unknown>; sections?: { id: unknown }[] } | null;
    const s = st?.sections?.find((x) => x.id === id);
    const card = s ? c.api.poemCardOf(s) : null;
    const th = st?.theme ?? {};
    const body = String(c.api.fontStack(th.bodyFont));
    return card && { card: structuredClone(card), faces: { body, head: th.headFont ? String(c.api.fontStack(th.headFont)) : body } };
  });
  if (!got || !got.card.stanzas.some((s) => s.lines.length)) return { why: 'empty' };
  const { card, faces } = got;
  // what the file and the picture are called: the poem's title, an untitled poem's first line
  const name = words(runsOf(card.title)).trim() || words(runsOf(card.stanzas.find((s) => s.lines.length)!.lines[0]!.html)).trim();
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) return { why: 'failed' };
  const measure: Measure = (text, font) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
  const plan = planCard(card, faces, measure);
  if (!plan) return { why: 'long' };
  canvas.width = CARD_W;
  canvas.height = plan.h;
  drawCard(ctx, plan, card, faces);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  return blob ? { blob, src: canvas.toDataURL('image/png'), w: CARD_W, h: plan.h, leftOut: card.leftOut, title: name } : { why: 'failed' };
}
