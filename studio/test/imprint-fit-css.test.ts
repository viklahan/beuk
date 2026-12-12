import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/* BEUK:imprintfit — the title page's and copyright page's fields sit in `.meta-grid.even`: two even columns, so the
   fields that are not `.wide` (ISBN, Year) share a line at the same width, and one column below 1024px as the plain
   grid does. The plain `.meta-grid` (92px + 1fr) stays the chapter heading's. */
const css = readFileSync(path.join(__dirname, '..', 'src', 'styles', 'pictures.css'), 'utf8');

describe('the imprint pages\' even grid', () => {
  it('two even columns, aligned at the foot, and one column on a narrow screen', () => {
    expect(css).toMatch(/\.meta-grid\.even\s*\{[^}]*grid-template-columns:\s*1fr 1fr;[^}]*align-items:\s*end;/);
    expect(css).toMatch(/@media \(max-width: 1023px\)\s*\{[^\n]*\.meta-grid\.even\s*\{\s*grid-template-columns:\s*1fr;/);
    expect(css).toMatch(/\.meta-grid\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*92px 1fr;/);
  });
});
