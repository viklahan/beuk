/* The book viewer's shared types. Erasable TypeScript only: the gate serves these modules type-stripped. */

/** A point in the stage's own CSS px (unscaled: the fit scale sits on a wrapper above). */
export type Pt = { x: number; y: number };
/** A page's box in the same coordinates. */
export type Box = { x: number; y: number; w: number; h: number };
/** The binding: its x and the page block's top and bottom. */
export type Spine = { x: number; top: number; bottom: number };
/**
 * One frame of a fold. `flat` is the part of the leaf still lying on its page, `fold` the part lifted over (both in
 * stage coordinates); the fold line runs through `M` perpendicular to `n` (unit, from P towards G). `matrix` is the
 * reflection across that line as [a, b, c, d, e, f] (canvas/CSS order, c = b). `depth` is the shading bands' depth.
 */
export type FoldFrame = { flat: Pt[]; fold: Pt[]; M: Pt; n: Pt; matrix: [number, number, number, number, number, number]; depth: number };

export type Progression = 'ltr' | 'rtl';
export type Layout = 'spread' | 'single';
export type Dir = 1 | -1;
export type ViewMode = 'print' | 'ebook';
