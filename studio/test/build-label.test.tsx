import { describe, expect, it } from 'vitest';
import { buildLabel } from '../src/book/buildLabel';

/* V 2026-12-02: "add beuk versions on beuk studio somewhere small" — build + date, in the side strip. The label is
   the commit the bundle was built from; an unknown commit prints nothing rather than a guess. */
describe('buildLabel', () => {
  it('prints the short commit and the commit date in the interface language', () => {
    expect(buildLabel('aa8fcc66', '2026-12-02', 'en')).toBe('Beuk aa8fcc6 · Dec 2, 2026');
    const de = buildLabel('aa8fcc66', '2026-12-02', 'de')!;
    expect(de.startsWith('Beuk aa8fcc6 · ')).toBe(true);
    expect(de).toContain('2026');
    expect(de).not.toContain('Dec'); // German's own month
  });
  it('a full 40-character commit is shortened to 7', () => {
    expect(buildLabel('AA8FCC66B1D5CC81AA8FCC66B1D5CC81AA8FCC66', '2026-12-02', 'en')).toBe('Beuk aa8fcc6 · Dec 2, 2026');
  });
  it('no commit, or a dev stamp, prints nothing', () => {
    for (const sha of [undefined, '', 'dev-1a2b3c4d', 'unknown']) expect(buildLabel(sha, '2026-12-02', 'en'), String(sha)).toBeNull();
  });
  it('a commit without a usable date prints the commit alone', () => {
    for (const date of [undefined, '', 'yesterday', '2026-13-45']) expect(buildLabel('aa8fcc66', date, 'en'), String(date)).toBe('Beuk aa8fcc6');
  });
  it('every interface language formats the date without throwing', () => {
    for (const lang of ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'ja', 'zh-Hans', 'hi', 'mr']) {
      const s = buildLabel('aa8fcc66', '2026-12-02', lang)!;
      expect(s.startsWith('Beuk aa8fcc6 · '), lang).toBe(true);
      expect(s.length, lang).toBeGreaterThan('Beuk aa8fcc6 · '.length);
    }
  });
});
