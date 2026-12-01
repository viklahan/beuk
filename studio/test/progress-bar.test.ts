import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROGRESS_BOAT, progressElement, progressSet } from '../src/shell/progress';

/* The Beuk progress bar (client/index.html BEUK:progressbar; V, 2026-11-30: "make that our default progress bar for
   beuk"): one drawing and one setter for 1.0 and the studio, never two that drift.
   - the studio's boat IS 1.0's BK_PROGRESS_BOAT (the extract copies it), in token colours, aria-hidden;
   - 1.0's bkProgressSet and the studio's progressSet, run on the same bars with the same values, leave the same
     attributes, classes and --bk-at (measured: the value on the track; indeterminate: no value at all);
   - 1.0's bkProgressHtml and the studio's progressElement build the same bar;
   - every progress bar 1.0's page draws is this one (no other role="progressbar" in its markup or its code). */
const ROOT = path.join(import.meta.dirname, '..', '..');
const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
const fnSource = (name: string): string => {
  const at = html.indexOf(`      function ${name}(`);
  expect(at, name).toBeGreaterThan(0);
  const end = html.indexOf('\n      }\n', at);
  return html.slice(at, end + 8);
};
const boat1 = /\n\s*const BK_PROGRESS_BOAT = '([^'\n]+)';\n/.exec(html)?.[1];
const esc = (s: unknown) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
// 1.0's own two functions, as its page runs them
const one = new Function('BK_PROGRESS_BOAT', 'esc', `${fnSource('bkProgressSet')}\n${fnSource('bkProgressHtml')}\nreturn { bkProgressSet, bkProgressHtml };`)(boat1, esc) as {
  bkProgressSet: (bar: HTMLElement, done: number, total: number, text?: string) => void;
  bkProgressHtml: (id: string, label: string) => string;
};
const bar = (): HTMLElement => {
  const d = document.createElement('div');
  d.innerHTML = one.bkProgressHtml('x', 'Progress');
  return d.firstElementChild as HTMLElement;
};
const state = (el: HTMLElement) => ({
  cls: el.className,
  at: el.style.getPropertyValue('--bk-at'),
  attrs: Object.fromEntries([...el.attributes].filter((a) => a.name.startsWith('aria-') || a.name === 'role').map((a) => [a.name, a.value])),
});

describe('the Beuk progress bar: one for 1.0 and the studio', () => {
  it("the studio's boat is 1.0's BK_PROGRESS_BOAT: aria-hidden, token colours only, the hull that turns in RTL", () => {
    expect(boat1).toBeTruthy();
    expect(PROGRESS_BOAT).toBe(boat1);
    expect(PROGRESS_BOAT.startsWith('<span class="bk-progress-boat" aria-hidden="true"><span class="bk-progress-hull">')).toBe(true);
    expect(PROGRESS_BOAT).not.toMatch(/#[0-9a-f]{3,8}\b|rgb|hsl/i);
    // the landing page's colours, mapped to the studio's tokens: sail --panel-2, jib --gold, pennant --bad, hull --accent
    for (const v of ['var(--ink)', 'var(--panel-2)', 'var(--gold)', 'var(--bad)', 'var(--accent)']) expect(PROGRESS_BOAT).toContain(v);
    expect(html).toContain('[dir="rtl"] .bk-progress-hull { transform: scaleX(-1); }');
  });

  it("1.0's bkProgressSet and the studio's progressSet leave the same bar, case by case", () => {
    const cases: [number, number, string | undefined][] = [
      [0, 0, undefined],
      [3, 10, 'Loading the chapters: 3 of 10…'],
      [10, 10, undefined],
      [12, 10, 'more than the whole'],
      [-1, 4, ''],
      [1, 3, 'a third'],
      [5, 0, 'no total: indeterminate'],
    ];
    for (const [done, total, text] of cases) {
      const a = bar(), b = bar();
      one.bkProgressSet(a, 2, 7, 'before'); // from a measured bar, so going back to indeterminate is tested too
      progressSet(b, 2, 7, 'before');
      one.bkProgressSet(a, done, total, text);
      progressSet(b, done, total, text);
      expect(state(b), `${done} of ${total}`).toEqual(state(a));
    }
    const m = bar();
    progressSet(m, 1, 3, 'a third');
    expect(m.style.getPropertyValue('--bk-at')).toBe('33.3');
    expect(m.getAttribute('aria-valuenow')).toBe('1');
    const i = bar();
    progressSet(i, 0, 0);
    expect(i.classList.contains('indeterminate')).toBe(true);
    expect(i.hasAttribute('aria-valuenow')).toBe(false);
  });

  it("1.0's bkProgressHtml and the studio's progressElement build the same bar", () => {
    const a = bar();
    const b = progressElement('Progress', 'x');
    expect(b.outerHTML).toBe(a.outerHTML);
  });

  it("every progress bar 1.0's page draws is the Beuk progress bar", () => {
    const roles = [...html.matchAll(/role="progressbar"/g)].length;
    const ours = [...html.matchAll(/class="bk-progress( indeterminate)?"[^>]*role="progressbar"/g)].length;
    expect(roles).toBe(ours);
  });
});
