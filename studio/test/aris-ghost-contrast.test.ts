import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/* Aris's ghost (a proposal shown in the editor) was the accent mixed to 75% with transparent: 3.91:1 on Paper and
   4.28:1 on Candlelight (audited 2026-12-12), under the 4.5:1 body text needs. It is now the full accent, in italic
   (italic says "proposed"; the faded mix said it by failing contrast). The rule is pinned here, and the accent is
   measured on every studio ground in both themes. */

const SRC = join(__dirname, '..', 'src');
const css = readFileSync(join(SRC, 'aris', 'aris.css'), 'utf8');
const tokens = readFileSync(join(SRC, 'generated', 'tokens.css'), 'utf8');

const rule = (sel: string): string => {
  const m = new RegExp(`^\\[data-aris='${sel}'\\]\\s*\\{([^}]*)\\}`, 'm').exec(css);
  return m ? m[1] : '';
};
const lum = (hex: string): number => {
  const v = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
};
const ratio = (a: string, b: string): number => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
const block = (head: string): string => {
  const i = tokens.indexOf(head);
  return tokens.slice(i, tokens.indexOf('}', i));
};
const tok = (b: string, name: string): string => new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`).exec(b)![1];

describe('the ghost is legible', () => {
  it('wears the full accent in italic, not a faded mix', () => {
    const ghost = css.split(/\r?\n/).join('\n');
    // the ghost block that sets display: block (the one that carries the colour)
    const blocks = [...ghost.matchAll(/^\[data-aris='ghost'\]\s*\{([^}]*)\}/gm)].map((m) => m[1]);
    const colour = blocks.find((b) => /\bcolor:/.test(b))!;
    expect(colour).toMatch(/(^|[\s;])color:\s*var\(--accent\)\s*;/);
    expect(colour).toMatch(/font-style:\s*italic\s*;/);
    expect(colour).not.toMatch(/color-mix|opacity/);
    expect(rule('ghost')).not.toBe(''); // the rule is still found by its selector
  });

  it('the text a writer edits inside the ghost is set upright', () => {
    expect(css).toMatch(/\[data-aris='ghost'\] textarea\s*\{[^}]*font-style:\s*normal/);
  });

  it('the full accent reaches 4.5:1 on every studio ground, Paper and Candlelight', () => {
    const bad: string[] = [];
    for (const [theme, head] of [['Paper', ':root {'], ['Candlelight', ':root[data-theme="candlelight"] {']] as const) {
      const b = block(head);
      const accent = tok(b, 'accent');
      for (const g of ['bg', 'panel', 'panel-2', 'panel-3']) {
        const r = ratio(accent, tok(b, g));
        if (r < 4.5) bad.push(`${theme} ${accent} on --${g} ${tok(b, g)}: ${r.toFixed(2)}:1`);
      }
    }
    expect(bad).toEqual([]);
  });
});
