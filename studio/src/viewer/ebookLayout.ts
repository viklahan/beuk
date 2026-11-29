/* The e-reader's arithmetic, the prototype's (book-viewer-proto/index.html 786–826, ebSizes / layoutEbook): pure. */

/** The 6-inch reader in a stage of vw × vh: device height min(availH, 1040), bezel 4.8%, screen ratio 0.74, scaled
 *  down when it is wider than the stage. */
export function ebookFrame(vw: number, vh: number) {
  const TOP = 64, BOTTOM = 114;
  const availH = Math.max(240, vh - TOP - BOTTOM), availW = Math.max(200, vw - 40);
  let devH = Math.min(availH, 1040), bez = devH * 0.048;
  let scrH = devH - 2 * bez, scrW = scrH * 0.74, devW = scrW + 2 * bez;
  if (devW > availW) {
    const k = availW / devW;
    devW *= k;
    devH *= k;
    bez *= k;
    scrH *= k;
    scrW *= k;
  }
  return { TOP, availH, devW, devH, bez, scrW: Math.round(scrW), scrH: Math.round(scrH) };
}

/** The text box inside the screen: padding x 7.5% of its width, top 7%, bottom 7.5% (rounded); the type
 *  17 × screenW / 560 px × the reader's scale; the column gap 2 × padX, so one screen width is exactly one page. */
export function ebookText(scrW: number, scrH: number, scale = 1) {
  const padX = Math.round(scrW * 0.075), padT = Math.round(scrH * 0.07), padB = Math.round(scrH * 0.075);
  return { padX, padT, padB, W: scrW - 2 * padX, H: scrH - padT - padB, gap: 2 * padX, fontPx: Math.round(17 * (scrW / 560) * scale * 100) / 100 };
}

/** Pages in a multicol flow: (its scrollWidth + the last gap) / one page's step, at least 1. */
export const ebookPageCount = (scrollWidth: number, padX: number, step: number): number => Math.max(1, Math.round((scrollWidth + 2 * padX) / Math.max(1, step)));

/** The page a section starts on, from its offset in the flow. */
export const ebookPageAt = (offsetX: number, step: number, pages: number): number => Math.max(0, Math.min(pages - 1, Math.round(offsetX / Math.max(1, step))));

/** The section shown on page p: the last whose start is at or before it. */
export function ebookSectionAt(starts: number[], p: number): number {
  let i = 0;
  starts.forEach((s, k) => {
    if (s <= p) i = k;
  });
  return i;
}
