/* The live preview beside a drop's form (V, 2026-12-16: "Can we have 2 views where we change on the left and the
   preview gets updated on the right?"). As the form is typed in, the desk renders the drop from the form's fields,
   unsaved, and this redraws the frame and the checks above it. Nothing is saved until Save: the page says so while the
   form holds changes. A picture chosen and not saved yet shows from this machine, never sent until Save.
   The desk serves this file to the browser as JavaScript (desk.ts, browserModule); it reads nothing but the form. */

const side = document.querySelector<HTMLElement>('.drop-side[data-live]');
const formEl = document.querySelector<HTMLFormElement>('form.drop-form');
const frame = document.querySelector<HTMLIFrameElement>('.drop-frame iframe');
const box = document.querySelector<HTMLElement>('.drop-frame');
const checks = document.getElementById('drop-checks');
const state = document.getElementById('drop-peek-state');
const views = document.querySelector<HTMLElement>('.drop-views');
const dirty = document.querySelector<HTMLElement>('.drop-dirty');

/** The site's desktop and phone widths, as the desk's full preview shows them (pages.ts, VIEW_WIDTH). */
const WIDTH = { desktop: 1280, phone: 390 } as const;
type View = keyof typeof WIDTH;

if (side && formEl && frame && box && checks && state) start(side, formEl, frame, box, checks, state);

function start(side: HTMLElement, form: HTMLFormElement, frame: HTMLIFrameElement, box: HTMLElement, checks: HTMLElement, state: HTMLElement): void {
  const url = side.dataset.live!;
  let view: View = 'desktop';
  let timer = 0;
  let asked = 0;
  let pictureUrl: string | null = null;
  let changed = false;

  // the desktop width, scaled down to the column; a phone's, at its own size
  const fit = () => {
    box.classList.toggle('desktop', view === 'desktop');
    box.classList.toggle('phone', view === 'phone');
    box.classList.add('scaled');
    const s = view === 'desktop' ? Math.min(1, box.clientWidth / WIDTH.desktop) : 1;
    box.style.setProperty('--s', String(s));
    box.style.setProperty('--w', `${WIDTH[view]}px`);
  };
  new ResizeObserver(fit).observe(box);
  if (views) {
    views.hidden = false;
    for (const b of views.querySelectorAll<HTMLButtonElement>('button[data-view]')) {
      b.addEventListener('click', () => {
        view = b.dataset.view === 'phone' ? 'phone' : 'desktop';
        for (const o of views.querySelectorAll('button[data-view]')) o.setAttribute('aria-pressed', String(o === b));
        fit();
      });
    }
  }
  fit();

  const chosen = (name: string): File | null => {
    const input = form.elements.namedItem(name);
    return input instanceof HTMLInputElement && input.files?.length ? input.files[0] : null;
  };

  async function redraw(): Promise<void> {
    const mine = ++asked;
    const body = new URLSearchParams();
    for (const [k, v] of new FormData(form)) if (typeof v === 'string') body.append(k, v);
    const pic = chosen('picture');
    const file = chosen('file');
    if (pic) body.set('pictureChosen', pic.name);
    if (file) body.set('fileChosen', file.name);
    state.textContent = 'updating…';
    let got: { html: string | null; problems: string[]; picture: string | null };
    try {
      const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() });
      if (!r.ok) throw new Error(String(r.status));
      got = await r.json();
    } catch {
      if (mine === asked) state.textContent = 'could not update: the desk did not answer';
      return;
    }
    if (mine !== asked) return; // a newer change is on its way
    checks.innerHTML = drawChecks(got.problems);
    if (pictureUrl) URL.revokeObjectURL(pictureUrl);
    pictureUrl = pic ? URL.createObjectURL(pic) : null;
    if (got.html === null) {
      state.textContent = 'live, but the page cannot be drawn yet: see the list above';
      return;
    }
    const y = frame.contentWindow?.scrollY ?? 0;
    frame.addEventListener('load', () => {
      const doc = frame.contentDocument;
      if (doc && got.picture && pictureUrl) for (const img of doc.querySelectorAll<HTMLImageElement>('img')) if (img.getAttribute('src') === got.picture) img.src = pictureUrl;
      frame.contentWindow?.scrollTo(0, y);
    }, { once: true });
    frame.srcdoc = got.html;
    state.textContent = changed ? 'live, not saved yet' : 'live';
  }

  const soon = () => {
    changed = true;
    if (dirty) dirty.hidden = false;
    clearTimeout(timer);
    timer = window.setTimeout(redraw, 300);
  };
  form.addEventListener('input', soon);
  form.addEventListener('change', soon);
  form.addEventListener('submit', () => { changed = false; });
  window.addEventListener('beforeunload', (e) => { if (changed) e.preventDefault(); });
  void redraw();
}

/** The same box the desk draws (droppages.ts, dropChecks), from the list the live preview gets back. */
function drawChecks(problems: string[]): string {
  if (!problems.length) return '<section class="drop-checks ok"><h2>The Bodega’s checks pass</h2><p>Save it, then preview it and publish it as a pull request.</p></section>';
  return `<section class="drop-checks bad"><h2>Before it can be published</h2><ul>\n${problems.map((p) => `<li>${esc(p)}</li>`).join('\n')}\n</ul></section>`;
}

function esc(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
