import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { createBookViewer, type BookViewerHandle, type ViewerBook, type ViewerEnv } from '../src/viewer/viewer';

/* The viewer itself (src/viewer/viewer.ts) on a made-up book: what it does with keys, motion and its own DOM. The
   pages are stand-ins for 1.0's pivPageEl pages (the real ones are exercised in the browser runs). */
const t = (k: string, p?: Record<string, unknown>) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const frag = (html: string) => {
  const tpl = document.createElement('template');
  tpl.innerHTML = html;
  return tpl.content;
};
let built: number[] = [];
function book(n = 12): ViewerBook {
  return {
    title: 'The Lantern Coast', author: 'April Carooke', trimLabel: '6 × 9 in', cover: null,
    print: {
      pageW: 576, pageH: 864,
      pages: Array.from({ length: n }, (_, i) => ({ n: i + 1, blank: false, sectionId: i < 4 ? 's1' : 's2', title: i < 4 ? 'One' : 'Two', chapter: i < 4 ? 'One' : 'Two', kind: 'body', type: 'chapter' })),
      pageEl: (i) => {
        built.push(i);
        const d = document.createElement('div');
        d.className = 'piv-page';
        d.setAttribute('data-page', String(i + 1));
        d.textContent = 'page ' + (i + 1);
        return d;
      },
    },
    ebook: { sections: [{ id: 's1', title: 'One', kind: 'body', type: 'chapter', body: frag('<h1>One</h1><p>a</p>') }, { id: 's2', title: 'Two', kind: 'body', type: 'chapter', body: frag('<h1>Two</h1><p>b</p>') }], css: '', lang: 'en' },
  };
}
let modal: HTMLElement;
let v: BookViewerHandle | null = null;
let reduced = false;
const closed = vi.fn();
const open = (b = book(), extra: Partial<ViewerEnv> = {}) => {
  modal = document.createElement('div');
  modal.className = 'modal';
  const host = document.createElement('div');
  modal.appendChild(host);
  document.body.appendChild(modal);
  v = createBookViewer(host, b, { t, toggleTheme: () => undefined, close: closed, reduced: () => reduced, ...extra });
  return host;
};
const key = (k: string, o: Record<string, boolean> = {}) => {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...o });
  (modal.querySelector('.bv-viewer') as HTMLElement).dispatchEvent(e);
  return e.defaultPrevented;
};
const st = () => v!.state() as Record<string, unknown>;
const slotPages = () => [...modal.querySelectorAll('.bv-leafroot > .bv-slot')].map((s) => s.querySelector('.piv-page')?.getAttribute('data-page') ?? 'endpaper');

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'Date'] });
  built = [];
  reduced = false;
  closed.mockReset();
});
afterEach(() => {
  v?.destroy();
  v = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('the book viewer: the closed cover, the turn, the keys', () => {
  it('opens on the closed cover and says so; → opens it in 900 ms, on the first spread', () => {
    open();
    expect(st()).toMatchObject({ mode: 'print', open: false, pos: 'Cover · 12 pages', where: 'The Lantern Coast — April Carooke' });
    expect(modal.querySelector('.bv-cover')?.getAttribute('aria-label')).toBe('Open the book');
    expect(key('ArrowRight')).toBe(true);
    expect(st().moving).toBe(true);
    vi.advanceTimersByTime(950);
    expect(st()).toMatchObject({ open: true, moving: false, spread: 0, pos: 'p. 1 of 12' });
    expect(slotPages()).toEqual(['endpaper', '1']);
  });

  it('a key turn folds the live page: the leaf’s layers while it moves (hidden from screen readers), none once it lands', () => {
    open();
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    key('ArrowRight');
    vi.advanceTimersByTime(100);
    expect(st().turning).toBe(true);
    const layers = [...modal.querySelectorAll('.bv-turning')];
    expect(layers.length).toBeGreaterThan(0);
    for (const l of layers) expect(l.getAttribute('aria-hidden')).toBe('true');
    vi.advanceTimersByTime(420);
    expect(st()).toMatchObject({ turning: false, spread: 1, pos: 'pp. 2–3 of 12' });
    expect(modal.querySelector('.bv-turning')).toBeNull();
    expect(slotPages()).toEqual(['2', '3']);
    // the settled page carries nothing the turn wrote
    expect((modal.querySelectorAll('.bv-leafroot > .bv-slot')[1] as HTMLElement).style.getPropertyValue('clip-path')).toBe('');
  });

  it('a held key queues one turn (riffling), never more', () => {
    open();
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    for (let i = 0; i < 6; i++) key('ArrowRight');
    vi.advanceTimersByTime(2000);
    expect(st().spread).toBe(2);
  });

  it('← on the first spread closes the book; ← PageUp Shift+Space go back; Home and End', () => {
    open();
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    key('End');
    vi.advanceTimersByTime(800);
    expect(st().spread).toBe(6);
    expect(st().pos).toBe('p. 12 of 12');
    key('PageUp');
    vi.advanceTimersByTime(600);
    key(' ', { shiftKey: true });
    vi.advanceTimersByTime(600);
    expect(st().spread).toBe(4);
    key('Home');
    vi.advanceTimersByTime(800);
    expect(st().spread).toBe(0);
    key('ArrowLeft');
    vi.advanceTimersByTime(1000);
    expect(st().open).toBe(false);
  });

  it('reduced motion: the cover opens at once and every turn is a 240 ms cross-fade, no fold', () => {
    reduced = true;
    open();
    key('ArrowRight');
    expect(st().open).toBe(true);
    key('ArrowRight');
    expect(modal.querySelector('.bv-fade')).not.toBeNull();
    expect(modal.querySelector('.bv-turning')).toBeNull();
    vi.advanceTimersByTime(300);
    expect(modal.querySelector('.bv-fade')).toBeNull();
    expect(st().spread).toBe(1);
    expect(slotPages()).toEqual(['2', '3']);
  });

  it('keys with Ctrl/Alt/Meta held, and keys in a field, are left alone', () => {
    open();
    expect(key('ArrowRight', { ctrlKey: true })).toBe(false);
    expect(st().moving).toBe(false);
    const input = document.createElement('input');
    modal.querySelector('.bv-viewer')!.appendChild(input);
    const e = new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true });
    input.dispatchEvent(e);
    expect(e.defaultPrevented).toBe(false);
  });

  it('Escape closes the contents first (taken); with nothing open it is left to the dialog (closes it)', () => {
    open();
    key('c');
    expect(st().toc).toBe(true);
    expect(key('Escape')).toBe(true);
    expect(st().toc).toBe(false);
    expect(key('Escape')).toBe(false);
  });

  it('the contents list the sections with their first page, and jump there', () => {
    open();
    key('c');
    const items = [...modal.querySelectorAll('.bv-toc li')].map((li) => li.textContent);
    expect(items).toEqual(['One1', 'Two5']);
    (modal.querySelectorAll('.bv-toc li button')[1] as HTMLButtonElement).click();
    vi.advanceTimersByTime(1500);
    expect(st()).toMatchObject({ open: true, spread: 2, where: 'Two' });
  });

  it('M switches to the e-book and back; the switch says which is on', () => {
    open();
    key('m');
    expect(st().mode).toBe('ebook');
    const [p, e] = [...modal.querySelectorAll('.bv-seg button')];
    expect([p!.getAttribute('aria-pressed'), e!.getAttribute('aria-pressed')]).toEqual(['false', 'true']);
    key('m');
    expect(st().mode).toBe('print');
  });

  it('the close button closes the dialog', () => {
    open();
    (modal.querySelector('#btnBookViewerClose') as HTMLButtonElement).click();
    expect(closed).toHaveBeenCalledTimes(1);
  });

  it('closed mid-turn: no turning layer, no frame loop, nothing of the viewer left', () => {
    open();
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    key('ArrowRight');
    vi.advanceTimersByTime(100);
    expect(st().turning).toBe(true);
    const cancel = vi.spyOn(window, 'cancelAnimationFrame');
    v!.destroy();
    v = null;
    expect(cancel).toHaveBeenCalled();
    expect(document.querySelector('.bv-turning, .bv-viewer')).toBeNull();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('pages are built as they are needed: the current spread and its neighbours, not the whole book', () => {
    open(book(200));
    key('ArrowRight');
    vi.advanceTimersByTime(2000);
    const n = new Set(built).size;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThanOrEqual(10);
    expect(Math.max(...built)).toBeLessThan(10);
  });
});

/* ---- fix round 1 (review task-1-review.md: I1, I2, I3, M1, M2) ---- */
const LINKED = '<h1>One</h1><p>See the note<a id="toNote" href="#n1"><sup>1</sup></a> and <a id="ext" href="https://example.org/x">a site</a>.</p>';
function linkedBook(dir: 'ltr' | 'rtl' = 'ltr', lang = 'en'): ViewerBook {
  const b = book();
  b.ebook = {
    sections: [
      { id: 's1', title: 'One', kind: 'body', type: 'chapter', body: frag(LINKED) },
      { id: 's2', title: 'Two', kind: 'body', type: 'chapter', body: frag('<h1>Two</h1><p id="n1">The note.</p><button id="inBook">x</button><span tabindex="0" id="spanTab">y</span>') },
    ],
    css: '', lang, dir,
  };
  return b;
}
/** The e-book on screen, laid out as if 5 pages wide (jsdom lays nothing out: the flow's width and the note's place are
 *  given), with the reader's own page step. */
async function ebookOn(b: ViewerBook, pages = 5) {
  open(b);
  const flow = modal.querySelector('.bv-ebflow') as HTMLElement;
  let step = 0;
  Object.defineProperty(flow, 'scrollWidth', { configurable: true, get: () => pages * step });
  key('m');
  step = Number((v!.state() as Record<string, unknown>).ebStep) || 0;
  await vi.advanceTimersByTimeAsync(200);
  return { flow, step: Number(st().ebStep) };
}

describe('fix round 1: the e-book’s links never navigate (I1)', () => {
  it('an in-book link jumps to its target’s page, by click and by Enter; the address never changes', async () => {
    const { flow, step } = await ebookOn(linkedBook());
    expect(st()).toMatchObject({ mode: 'ebook', ebReady: true, ebPages: 5 });
    const target = flow.querySelector('#n1') as HTMLElement;
    target.getBoundingClientRect = () => ({ x: 3 * step, y: 0, left: 3 * step, top: 0, right: 0, bottom: 0, width: 0, height: 0, toJSON: () => ({}) }) as DOMRect;
    const before = location.href;
    const a = flow.querySelector('#toNote') as HTMLAnchorElement;
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(st().ebPage).toBe(3);
    expect(location.href).toBe(before);
    key('Home');
    await vi.advanceTimersByTimeAsync(400);
    expect(st().ebPage).toBe(0);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    a.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    await vi.advanceTimersByTimeAsync(400);
    expect(st().ebPage).toBe(3);
    expect(location.href).toBe(before);
  });

  it('a link out of the book does nothing (click or Enter), and says where it goes in its title', async () => {
    const { flow } = await ebookOn(linkedBook());
    const before = location.href;
    const a = flow.querySelector('#ext') as HTMLAnchorElement;
    expect(a.getAttribute('title')).toBe('https://example.org/x');
    const click = new MouseEvent('click', { bubbles: true, cancelable: true });
    a.dispatchEvent(click);
    expect(click.defaultPrevented).toBe(true);
    const enter = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true });
    a.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(true);
    expect(st().ebPage).toBe(0);
    expect(location.href).toBe(before);
  });

  it('nothing in the reading copy is in the tab order: links, buttons, tabindex elements', async () => {
    const { flow } = await ebookOn(linkedBook());
    const all = [...flow.querySelectorAll<HTMLElement>('a[href], area[href], button, input, select, textarea, [tabindex]')];
    expect(all.length).toBeGreaterThanOrEqual(4);
    for (const el of all) expect(el.tabIndex, el.id).toBe(-1);
  });
});

describe('fix round 1: a right-to-left e-book (I2)', () => {
  it('each section carries the book’s direction and language; the flow does not, so its pages still count', async () => {
    const { flow } = await ebookOn(linkedBook('rtl', 'ar'));
    const secs = [...flow.querySelectorAll<HTMLElement>('.bv-ebsec')];
    expect(secs.length).toBe(2);
    for (const s of secs) {
      expect(s.getAttribute('dir')).toBe('rtl');
      expect(s.getAttribute('lang')).toBe('ar');
    }
    expect(flow.getAttribute('dir')).toBeNull();
    expect(st()).toMatchObject({ ebReady: true, ebPages: 5 });
  });
});

describe('fix round 1: what can take the focus is what can be seen (I3)', () => {
  it('the cover leaves the tab order once the book is open; the views not shown and the warm pages are inert', async () => {
    const { focusablesIn } = await import('../src/shell/Dialog');
    open();
    expect((modal.querySelector('.bv-cover') as HTMLElement).tabIndex).toBe(0);
    expect(modal.querySelector('.bv-ebookview')!.hasAttribute('inert')).toBe(true);
    expect(modal.querySelector('.bv-warm')!.hasAttribute('inert')).toBe(true);
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    expect((modal.querySelector('.bv-cover') as HTMLElement).tabIndex).toBe(-1);
    expect(focusablesIn(modal).some((el) => el.classList.contains('bv-cover'))).toBe(false);
    key('m');
    expect(modal.querySelector('.bv-printview')!.hasAttribute('inert')).toBe(true);
    expect(modal.querySelector('.bv-ebookview')!.hasAttribute('inert')).toBe(false);
    for (const el of focusablesIn(modal)) expect(el.closest('[inert]'), el.className).toBeNull();
  });
});

describe('fix round 1: M1 and M2', () => {
  it('M1: a resize (or full screen) while the cover opens leaves the open book centred, not shifted', () => {
    open();
    key('ArrowRight');
    vi.advanceTimersByTime(300);
    window.dispatchEvent(new Event('resize'));
    vi.advanceTimersByTime(700);
    expect(st().open).toBe(true);
    expect((modal.querySelector('.bv-bookwrap') as HTMLElement).style.getPropertyValue('transform')).toBe('none');
  });

  it('M2: keys pressed mid-drag (M, Home, End) are not taken, and the release finishes the drag without throwing', () => {
    open();
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    const pages = modal.querySelector('.bv-pages') as HTMLElement;
    const pe = (type: string, x: number, y: number) => {
      const e = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y });
      Object.defineProperty(e, 'pointerId', { value: 1 });
      Object.defineProperty(e, 'pointerType', { value: 'mouse' });
      pages.dispatchEvent(e);
    };
    // the leaf root's own px: the rhs page's outer edge, then a pull to the left
    const r = (modal.querySelector('.bv-leafroot') as HTMLElement).getBoundingClientRect();
    pe('pointerdown', r.left + 1, r.top + 1);
    pe('pointermove', r.left - 40, r.top + 1);
    expect(st().drag).toBe(true);
    for (const k of ['m', 'Home', 'End']) expect(key(k), k).toBe(false);
    expect(st().mode).toBe('print');
    expect(() => pe('pointerup', r.left - 40, r.top + 1)).not.toThrow();
    vi.advanceTimersByTime(600);
    expect(st()).toMatchObject({ turning: false, drag: false, mode: 'print' });
  });
});

describe('fix round 1: a long book (I4)', () => {
  it('opening in print builds no e-book: its data is made, and laid out, on the first switch', async () => {
    const b = book();
    const made = vi.fn(() => b.ebook);
    const lazy: ViewerBook = { ...b, ebook: null, ebookLater: made };
    open(lazy);
    key('ArrowRight');
    await vi.advanceTimersByTimeAsync(3000);
    expect(made).not.toHaveBeenCalled();
    expect(modal.querySelectorAll('.bv-ebsec').length).toBe(0);
    expect((modal.querySelectorAll('.bv-seg button')[1] as HTMLButtonElement).disabled).toBe(false);
    key('m');
    expect(made).toHaveBeenCalledTimes(1);
    expect(st().mode).toBe('ebook');
    expect(modal.querySelectorAll('.bv-ebsec').length).toBe(2);
    key('m');
    key('m');
    expect(made).toHaveBeenCalledTimes(1);
  });

  /* Agora 0B: a chapter on its way in this tab makes the export refuse, so a half built later can come back null. That
     half is asked for again at the next switch, never left blank for the rest of the viewer. */
  it('0B: an e-book half that comes back null is not switched to (the print stays) and is asked for again at the next M', () => {
    const b = book();
    let ready = false;
    const made = vi.fn(() => (ready ? b.ebook : null));
    open({ ...b, ebook: null, ebookLater: made });
    key('m');
    expect(made).toHaveBeenCalledTimes(1);
    expect(st().mode).toBe('print');
    ready = true;
    key('m');
    expect(made).toHaveBeenCalledTimes(2);
    expect(st().mode).toBe('ebook');
    expect(modal.querySelectorAll('.bv-ebsec').length).toBe(2);
  });

  it('0B: a print half that comes back null (at once, or later) leaves the e-book on and is asked for again at the next M', async () => {
    const b = book();
    let ready = 0;
    const made = vi.fn(() => (ready === 0 ? null : ready === 1 ? Promise.resolve(null) : { book: b.print!, trimLabel: '6 × 9 in' }));
    open({ ...b, print: null, printLater: made, trimLabel: '' });
    v!.setMode('ebook');
    key('m');
    await vi.advanceTimersByTimeAsync(0);
    expect(st().mode).toBe('ebook');
    ready = 1;
    key('m');
    await vi.advanceTimersByTimeAsync(0);
    expect(st().mode).toBe('ebook');
    ready = 2;
    key('m');
    await vi.advanceTimersByTimeAsync(0);
    expect(made).toHaveBeenCalledTimes(3);
    expect(st()).toMatchObject({ mode: 'print', spreads: 7 });
  });

  it('opening as an e-book builds no print model: it is made on the first switch to print, and the place is kept', async () => {
    const b = book();
    const made = vi.fn(() => ({ book: b.print!, trimLabel: '6 × 9 in' }));
    const lazy: ViewerBook = { ...b, print: null, printLater: made, trimLabel: '' };
    open(lazy);
    v!.setMode('ebook'); // as BookViewer does for the Read button
    expect(st().mode).toBe('ebook');
    expect(made).not.toHaveBeenCalled();
    expect((modal.querySelectorAll('.bv-seg button')[0] as HTMLButtonElement).disabled).toBe(false);
    key('m');
    expect(made).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(st()).toMatchObject({ mode: 'print', spreads: 7 });
    expect(modal.querySelector('.bv-bookname')!.textContent).toContain('6 × 9 in');
  });

  it('a switch to print waits for the print model (re-review 2: it waits for the faces and the across bake): the e-book stays, says it is preparing, then print', async () => {
    const b = book();
    let release: (v: { book: NonNullable<ViewerBook['print']>; trimLabel: string }) => void = () => undefined;
    const made = vi.fn(() => new Promise<{ book: NonNullable<ViewerBook['print']>; trimLabel: string }>((r) => { release = r; }));
    open({ ...b, print: null, printLater: made });
    v!.setMode('ebook');
    key('m');
    key('m'); // a second press while it is being made asks for nothing more
    expect(made).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(300);
    expect(st().mode).toBe('ebook');
    expect(modal.querySelector('.bv-hint')!.textContent).toBe(t('proof.preparing'));
    release({ book: b.print!, trimLabel: '' });
    await vi.advanceTimersByTimeAsync(0);
    expect(st()).toMatchObject({ mode: 'print', spreads: 7 });
  });

  it('pages are not built ahead while the cover opens (they wait until nothing moves)', () => {
    open(book(200));
    key('ArrowRight');
    vi.advanceTimersByTime(600);
    expect(st().moving).toBe(true);
    expect([...new Set(built)]).toEqual([0]);
    vi.advanceTimersByTime(2000);
    expect(new Set(built).size).toBeGreaterThan(1);
  });
});

describe('the remembered place (V, 2026-11-29: "where you left off")', () => {
  it('none: the closed cover; a remembered open spread: opened there at once, with no cover motion', () => {
    open(book(), { place: { print: null } });
    expect(st()).toMatchObject({ open: false, spread: 0 });
    v!.destroy();
    document.body.innerHTML = '';
    open(book(), { place: { print: { spread: 3, open: true } } });
    expect(st()).toMatchObject({ open: true, moving: false, spread: 3, pos: 'pp. 6–7 of 12' });
    expect(slotPages()).toEqual(['6', '7']);
  });

  it('a book left on its cover opens on its cover; a stored spread past the end opens on the last', () => {
    open(book(), { place: { print: { spread: 4, open: false } } });
    expect(st()).toMatchObject({ open: false, spread: 4 });
    v!.destroy();
    document.body.innerHTML = '';
    open(book(), { place: { print: { spread: 99, open: true } } });
    expect(st()).toMatchObject({ open: true, spread: 6 });
  });

  it('the settled place is handed over as it settles, and on close; closed mid-turn, the settled spread', () => {
    const remember = vi.fn();
    open(book(), { remember });
    key('ArrowRight');
    vi.advanceTimersByTime(950);
    expect(remember).toHaveBeenLastCalledWith('print', { spread: 0, open: true });
    key('ArrowRight');
    vi.advanceTimersByTime(500);
    expect(remember).toHaveBeenLastCalledWith('print', { spread: 1, open: true });
    key('ArrowRight');
    vi.advanceTimersByTime(100);
    expect(st().turning).toBe(true);
    v!.destroy();
    v = null;
    expect(remember).toHaveBeenLastCalledWith('print', { spread: 1, open: true });
  });

  it('the e-book: the first time it is entered, it opens on the remembered section and place in it', async () => {
    const remember = vi.fn();
    open(book(), { place: { ebook: { section: 's2', frac: 0.6 } }, remember });
    const flow = modal.querySelector('.bv-ebflow') as HTMLElement;
    let step = 0;
    Object.defineProperty(flow, 'scrollWidth', { configurable: true, get: () => 5 * step });
    key('m');
    step = Number(st().ebStep);
    await vi.advanceTimersByTimeAsync(200);
    expect(st()).toMatchObject({ mode: 'ebook', ebReady: true, ebPage: 3 });
    expect(remember).toHaveBeenLastCalledWith('ebook', { section: 's2', frac: 0.6 });
  });
});
