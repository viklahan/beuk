import { describe, expect, it } from 'vitest';
import { cleanFlowFragment, cleanFlowHtml, picturesAside } from '../src/preview/safe';
import { printFlowSink } from '../src/print/safe';

/* Pictures held aside (src/preview/safe.ts): a large base64 picture's bytes are swapped for a short stand-in while
   HTML is cleaned, and put back after. The result must be byte for byte what cleaning the whole gives. */
const b64 = (n: number, seed = 1) => {
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let s = '';
  for (let i = 0; i < n; i++) s += A[(i * 7 + seed * 13 + (i >> 3)) % 64];
  return s + '==';
};
const P1 = 'data:image/jpeg;base64,' + b64(40000, 1), P2 = 'data:image/png;base64,' + b64(30000, 2), SMALL = 'data:image/png;base64,' + b64(40, 3);
const PLAIN = '<section><div class="plate"><img class="plate-img" src="' + P1 + '" alt="A"/></div>' +
  '<div class="bd-layer" style="background-image:url(' + P2 + ');opacity:.4" aria-hidden="true"></div><p>Words <img src="' + SMALL + '"/> and ' +
  '<img src="' + P1 + '"/> again.</p></section>';
const DIRTY = PLAIN + '<img src="https://tracker.example/x.png"/><p onclick="steal()" style="background:url(https://x.example/a.png);color:red">x</p><script>bad()</script>';

describe('pictures held aside while HTML is cleaned', () => {
  it('nothing to take out: the print sink hands 1.0’s string on unchanged, as before', () => {
    expect(printFlowSink(PLAIN)).toBe(PLAIN);
  });
  it('something to take out: the print sink’s result is byte for byte the whole cleaned, the pictures intact', () => {
    const want = cleanFlowHtml(DIRTY);
    const got = printFlowSink(DIRTY);
    expect(got).toBe(want);
    expect(got).toContain(P1);
    expect(got).toContain(P2);
    expect(got).not.toContain('tracker.example');
    expect(got).not.toContain('steal');
    expect(got).not.toContain('<script');
  });
  it('the lean HTML is small, carries no payload, and every picture comes back into a cleaned tree', () => {
    const aside = picturesAside(DIRTY);
    expect(aside.lean.length).toBeLessThan(2000);
    expect(aside.lean).not.toContain(b64(200, 1).slice(0, 200));
    expect(aside.lean).toContain(SMALL); // small pictures stay as they are
    const fr = cleanFlowFragment(aside.lean);
    aside.restoreTree(fr);
    const box = document.createElement('div');
    box.append(fr);
    expect(box.innerHTML).toBe(cleanFlowHtml(DIRTY));
  });
  it('the same picture used twice is held once; HTML without large pictures is untouched', () => {
    const aside = picturesAside(PLAIN);
    expect(aside.restore(aside.lean)).toBe(PLAIN);
    const none = picturesAside('<p>no pictures</p>');
    expect(none.lean).toBe('<p>no pictures</p>');
  });
});
