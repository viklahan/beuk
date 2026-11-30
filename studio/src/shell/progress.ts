import progress from '../generated/progress.json';

/* The Beuk progress bar (client/index.html BEUK:progressbar; V, 2026-11-30: "reuse the simple animation for the progress
   bar we created on the landing page, the boat moves forward", then "Excellent, make that our default progress bar for
   beuk"). One drawing for 1.0 and the studio: the boat is 1.0's own BK_PROGRESS_BOAT (extracted at build time into
   src/generated/progress.json), its look 1.0's rules (src/generated/progress.css). progressSet is 1.0's bkProgressSet,
   line for line; studio/test/progress-bar.test.ts runs both on the same cases and holds them equal.

   - Measured (total > 0): the boat at `done` of `total` with the fill behind it; the track (role progressbar) carries
     aria-valuemin / max / now, and aria-valuetext when the words beside the bar are given.
   - Indeterminate (no fraction known): no fill, the boat bobbing at the start, no value at all. The words beside the
     bar carry the meaning; never a made-up number.
   - Reduced motion: no bob, no sailing (the boat jumps). In right-to-left pages it still sails inline-start to inline-end,
     the hull turned to face the way it goes.
   ENGINEERING.md "The Beuk progress bar" says when to use it. */

/** 1.0's BK_PROGRESS_BOAT: the boat (aria-hidden), in token colours. */
export const PROGRESS_BOAT: string = (progress as { boat: string }).boat;

/** 1.0's bkProgressSet. */
export function progressSet(bar: HTMLElement | null, done: number, total: number, text?: string): void {
  if (!bar) return;
  const counted = typeof total === 'number' && total > 0;
  bar.classList.toggle('indeterminate', !counted);
  if (counted) {
    const n = Math.max(0, Math.min(Number(done) || 0, total));
    bar.style.setProperty('--bk-at', String(Math.round((1000 * n) / total) / 10));
    bar.setAttribute('aria-valuemin', '0');
    bar.setAttribute('aria-valuemax', String(total));
    bar.setAttribute('aria-valuenow', String(n));
    if (text) bar.setAttribute('aria-valuetext', String(text));
    else bar.removeAttribute('aria-valuetext');
  } else {
    bar.style.removeProperty('--bk-at');
    for (const a of ['aria-valuemin', 'aria-valuemax', 'aria-valuenow', 'aria-valuetext']) bar.removeAttribute(a); // an indeterminate bar has no value
  }
}

/** A whole bar for code that builds the DOM by hand (1.0's bkProgressHtml): indeterminate until progressSet. */
export function progressElement(label: string, id?: string): HTMLDivElement {
  const bar = document.createElement('div');
  bar.className = 'bk-progress indeterminate';
  if (id) bar.id = id;
  bar.setAttribute('role', 'progressbar');
  bar.setAttribute('aria-label', label);
  const fill = document.createElement('span');
  fill.className = 'bk-progress-fill';
  bar.appendChild(fill);
  bar.insertAdjacentHTML('beforeend', PROGRESS_BOAT); // 1.0's own static markup, checked by the extract (no script, no handler)
  return bar;
}
