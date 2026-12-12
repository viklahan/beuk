// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src', import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((f) => {
    const p = path.join(dir, f);
    if (statSync(p).isDirectory()) return f === 'generated' ? [] : files(p);
    return [p];
  });
const rel = (p: string) => path.relative(SRC, p).split(path.sep).join('/');
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');

/* Colours come only from the tokens extracted from 1.0. If a literal
   colour is ever truly needed, it goes here with the reason. */
const COLOUR_ALLOWLIST: { file: string; text: string; why: string }[] = [
  { file: 'styles/notebook.css', text: '#fff', why: "1.0's .rs-pdf: a PDF page frame is white in both themes (the PDF viewer paints its own page)" },
  { file: 'styles/outline.css', text: 'rgba(20,44,52,.08)', why: "1.0's .ol-card shadow, verbatim (1.0 keeps it literal in both themes; no token holds it)" },
  { file: 'styles/outline.css', text: 'rgba(20,44,52,.13)', why: "1.0's .ol-card:hover / .active shadow, verbatim (as above)" },
  /* the book viewer: the page is paper in both themes, so its light is 1.0's paper-page colours, not theme tokens
     (--ink turns light in Candlelight); plan preflight ruling P3 */
  { file: 'styles/viewer.css', text: 'rgba(20,14,6,.42)', why: "1.0's .hc-shadow, verbatim (client/index.html: the hardcover's shadow, literal in Paper): the viewer's fold and gutter shade" },
  { file: 'styles/viewer.css', text: '#fff', why: "1.0's .piv-page background, verbatim (client/index.html: the print page is white in both themes): the leaf's highlight and plain paper" },
  { file: 'styles/viewer.css', text: 'rgba(30,20,8,.30)', why: "1.0's .hc-gutter, verbatim: the gutter's shade on the paper" },
  { file: 'styles/viewer.css', text: '#e9dcc0', why: "1.0's .hc-endpaper / .hc-inner, verbatim: the endpaper" },
  { file: 'styles/viewer.css', text: '#efe5d0', why: "1.0's .hc-stack, verbatim: the page block's edges" },
  { file: 'styles/viewer.css', text: 'rgba(110,90,60,.22)', why: "1.0's .hc-stack leaves, verbatim" },
  { file: 'styles/viewer.css', text: '#f8f1e1', why: "1.0's .hc-paper-cream page, verbatim: the paper's tone" },
  { file: 'styles/viewer.css', text: 'rgba(0,0,0,.30)', why: "1.0's .hc-hinge shade, verbatim: the cover's spine and hinge, the reader's shadow" },
  { file: 'styles/viewer.css', text: 'rgba(255,255,255,.18)', why: "1.0's .hc-hinge light, verbatim: the cover's hinge and sheen" },
  { file: 'styles/viewer.css', text: '#000000', why: "1.0's .frame-phone .screen, verbatim: Candlelight's dimming of the book (× 0.93)" },
  { file: 'styles/viewer.css', text: '#2b3a55', why: "1.0's .hc-cloth default, verbatim: the case when the cover has no art" },
  { file: 'styles/viewer.css', text: '#2c2c2e', why: "1.0's .frame-kindle, verbatim: the e-reader's bezel" },
  { file: 'styles/viewer.css', text: '#454547', why: "1.0's .frame-kindle inset, verbatim: the e-reader's bevel" },
  { file: 'styles/viewer.css', text: '#f6f4ee', why: "1.0's .frame-kindle .screen, verbatim: the e-reader's screen" },
  { file: 'styles/viewer.css', text: '#1c1c1c', why: "1.0's .frame-kindle .screen ink, verbatim" },
  { file: 'styles/viewer.css', text: 'rgba(20,14,4,.38)', why: "1.0's .hc-casebg shadow, verbatim (Paper)" },
  { file: 'styles/viewer.css', text: 'rgba(20,14,4,.25)', why: "1.0's .hc-casebg shadow, verbatim (Paper)" },
  { file: 'styles/viewer.css', text: 'rgba(0,0,0,.72)', why: "1.0's .hc-casebg shadow, verbatim (Candlelight)" },
  { file: 'styles/viewer.css', text: 'rgba(0,0,0,.5)', why: "1.0's .hc-casebg shadow, verbatim (Candlelight)" },
  /* Agora Part 1: Olive & Cream palette scoped strictly to Agora's own top-bar badge (.agora-badge), per approved Agora design */
  { file: 'agora/agora.css', text: '#45450C', why: "Agora's Olive & Cream badge border/dot, verbatim from approved Agora design" },
  { file: 'agora/agora.css', text: '#F9F1DD', why: "Agora's Olive & Cream badge cream surface, verbatim from approved Agora design" },
  { file: 'agora/agora.css', text: '#2B2B1E', why: "Agora's Olive & Cream badge ink, verbatim from approved Agora design" },
];

describe('the look: tokens only, logical properties only (review focus #3, #1)', () => {
  const css = files(SRC).filter((f) => f.endsWith('.css'));
  const tsx = files(SRC).filter((f) => /\.(tsx?|jsx?)$/.test(f));

  it('there is ported CSS to check', () => {
    expect(css.map(rel)).toContain('styles/shell.css');
  });

  it('no hex, rgb() or hsl() colour outside src/generated/tokens.css', () => {
    const bad: string[] = [];
    for (const f of css) {
      const text = stripComments(readFileSync(f, 'utf8'));
      for (const m of text.matchAll(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/g)) {
        if (!COLOUR_ALLOWLIST.some((a) => a.file === rel(f) && text.slice(m.index!, m.index! + a.text.length) === a.text)) bad.push(`${rel(f)}: ${m[0]}`);
      }
    }
    for (const f of tsx) {
      const text = readFileSync(f, 'utf8');
      for (const m of text.matchAll(/\b(?:fill|stroke|color|background(?:Color)?|borderColor)\s*[:=]\s*[{"'`]*\s*(#[0-9a-fA-F]{3,8}\b|(?:rgba?|hsla?)\()/g)) bad.push(`${rel(f)}: ${m[0]}`);
    }
    expect(bad).toEqual([]);
  });

  it('no physical left/right property (the Arabic chrome mirrors on its own)', () => {
    const bad: string[] = [];
    const physical = /(?:^|[\s;{])((?:margin|padding|border)-(?:left|right)(?:-[a-z]+)?|(?:left|right)|border-(?:top|bottom)-(?:left|right)-radius)\s*:|text-align\s*:\s*(?:left|right)|float\s*:\s*(?:left|right)|clear\s*:\s*(?:left|right)/g;
    for (const f of css) for (const m of stripComments(readFileSync(f, 'utf8')).matchAll(physical)) bad.push(`${rel(f)}: ${m[0].trim()}`);
    // A line marked `look: data, not a style` holds data keys named left/right (1.0's saved shapes), not styles.
    const styleLines = (src: string) => src.split(/\r?\n/).filter((l) => !l.includes('look: data, not a style')).join('\n');
    for (const f of tsx) for (const m of styleLines(readFileSync(f, 'utf8')).matchAll(/\b(?:marginLeft|marginRight|paddingLeft|paddingRight|left|right|borderLeft\w*|borderRight\w*)\s*:/g)) bad.push(`${rel(f)}: ${m[0]}`);
    expect(bad).toEqual([]);
  });

  it('every token the shell reads is declared by 1.0 (or locally)', () => {
    const tokens = readFileSync(path.join(SRC, 'generated', 'tokens.css'), 'utf8');
    const declared = new Set([...tokens.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
    const missing: string[] = [];
    for (const f of css) {
      const text = stripComments(readFileSync(f, 'utf8'));
      const local = new Set([...text.matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
      for (const m of text.matchAll(/var\(\s*(--[\w-]+)/g)) if (!declared.has(m[1]) && !local.has(m[1])) missing.push(`${rel(f)}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
});
