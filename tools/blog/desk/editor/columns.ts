/* The editor's side columns (V, 2026-12-16: "The left and right columns on blog editor needs drag when needed and
   collapse when wanted"). A grip on each column's inner edge: drag it to make the column wider or narrower, drag it
   almost shut and the column folds away; its round button folds the column away or brings it back, and so does a
   double click on the grip. From the keyboard the grip takes the arrow keys (wider, narrower) and Enter (fold, unfold).
   The widths and folds are kept in this browser for the next time. No Node imports: the tests run the arithmetic. */

export type Side = 'left' | 'right';
export interface Columns { left: number; right: number; leftShut: boolean; rightShut: boolean }

export const DEFAULT: Columns = { left: 240, right: 360, leftShut: false, rightShut: false };
/** Each column's narrowest and widest; dragged more than SNAP narrower than its narrowest, it folds away. */
export const LIMITS: Record<Side, { min: number; max: number }> = { left: { min: 180, max: 480 }, right: { min: 280, max: 640 } };
export const SNAP = 60;
/** The page between the columns is never squeezed narrower than this. */
export const SHEET_MIN = 420;
const KEY = 'blog-desk-columns';
const STEP = 24;

const shutKey = (side: Side): 'leftShut' | 'rightShut' => (side === 'left' ? 'leftShut' : 'rightShut');

/** The columns once a grip is at `want` pixels from its outer edge, in an editor `total` pixels wide. */
export function dragTo(c: Columns, side: Side, want: number, total: number): Columns {
  const { min, max } = LIMITS[side];
  if (want < min - SNAP) return { ...c, [shutKey(side)]: true };
  const other = side === 'left' ? (c.rightShut ? 0 : c.right) : (c.leftShut ? 0 : c.left);
  const room = Math.max(min, total - other - SHEET_MIN);
  return { ...c, [side]: Math.round(Math.min(Math.max(want, min), max, room)), [shutKey(side)]: false };
}

/** Folded away, or brought back at its last width. */
export function toggle(c: Columns, side: Side): Columns {
  return { ...c, [shutKey(side)]: !c[shutKey(side)] };
}

/** Kept columns, read back: anything missing or out of range falls back to the default. */
export function parse(saved: string | null): Columns {
  try {
    const o = JSON.parse(saved ?? '') as Partial<Columns>;
    const width = (side: Side) => {
      const v = o[side];
      return typeof v === 'number' && v >= LIMITS[side].min && v <= LIMITS[side].max ? Math.round(v) : DEFAULT[side];
    };
    return { left: width('left'), right: width('right'), leftShut: o.leftShut === true, rightShut: o.rightShut === true };
  } catch {
    return { ...DEFAULT };
  }
}

const NAME: Record<Side, string> = { left: 'the sections', right: 'the side panel' };

/** Sets the grips on the editor's columns. `moved` runs after each change, so the sheet places its toolbar again. */
export function mountColumns(root: HTMLElement, moved: () => void): void {
  let cols = parse(safeGet());
  const grips = {} as Record<Side, { grip: HTMLElement; fold: HTMLButtonElement }>;

  const apply = (save = true) => {
    root.style.setProperty('--ed-left', `${cols.leftShut ? 0 : cols.left}px`);
    root.style.setProperty('--ed-right', `${cols.rightShut ? 0 : cols.right}px`);
    document.body.classList.toggle('ed-left-shut', cols.leftShut);
    document.body.classList.toggle('ed-right-shut', cols.rightShut);
    for (const side of ['left', 'right'] as Side[]) {
      const shut = cols[shutKey(side)];
      const { grip, fold } = grips[side];
      grip.setAttribute('aria-valuenow', String(shut ? 0 : cols[side]));
      grip.title = shut ? `Drag or double click to bring back ${NAME[side]}` : `Drag to resize ${NAME[side]}; double click to hide it`;
      fold.setAttribute('aria-expanded', String(!shut));
      fold.setAttribute('aria-label', `${shut ? 'Show' : 'Hide'} ${NAME[side]}`);
      fold.title = `${shut ? 'Show' : 'Hide'} ${NAME[side]}`;
      // the chevron points the way the column will go
      fold.textContent = (side === 'left') === shut ? '›' : '‹';
    }
    if (save) safeSet(JSON.stringify(cols));
    moved();
  };

  for (const side of ['left', 'right'] as Side[]) {
    const { min, max } = LIMITS[side];
    const grip = document.createElement('div');
    grip.className = `ed-grip ${side}`;
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'vertical');
    grip.setAttribute('aria-label', `Resize ${NAME[side]}`);
    grip.setAttribute('aria-controls', side === 'left' ? 'ed-sections' : 'ed-inspector');
    grip.setAttribute('aria-valuemin', String(min));
    grip.setAttribute('aria-valuemax', String(max));
    grip.tabIndex = 0;
    const fold = document.createElement('button');
    fold.type = 'button';
    fold.className = 'ed-fold';
    fold.setAttribute('aria-controls', grip.getAttribute('aria-controls')!);
    grip.append(fold);
    root.append(grip);
    grips[side] = { grip, fold };

    fold.addEventListener('click', (e) => {
      e.stopPropagation();
      cols = toggle(cols, side);
      apply();
    });
    fold.addEventListener('pointerdown', (e) => e.stopPropagation());
    grip.addEventListener('dblclick', (e) => {
      if (e.target === fold) return;
      cols = toggle(cols, side);
      apply();
    });
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      grip.setPointerCapture(e.pointerId);
      document.body.classList.add('ed-resizing');
      const box = root.getBoundingClientRect();
      const move = (ev: PointerEvent) => {
        const want = side === 'left' ? ev.clientX - box.left : box.right - ev.clientX;
        const next = dragTo(cols, side, want, box.width);
        if (JSON.stringify(next) === JSON.stringify(cols)) return;
        cols = next;
        apply(false);
      };
      const up = () => {
        grip.removeEventListener('pointermove', move);
        grip.removeEventListener('pointerup', up);
        grip.removeEventListener('pointercancel', up);
        document.body.classList.remove('ed-resizing');
        apply();
      };
      grip.addEventListener('pointermove', move);
      grip.addEventListener('pointerup', up);
      grip.addEventListener('pointercancel', up);
    });
    grip.addEventListener('keydown', (e) => {
      if (e.target === fold) return;
      const total = root.getBoundingClientRect().width;
      // the arrow toward the page makes the column wider
      const wider = side === 'left' ? 'ArrowRight' : 'ArrowLeft';
      const narrower = side === 'left' ? 'ArrowLeft' : 'ArrowRight';
      if (e.key === 'Enter') cols = toggle(cols, side);
      else if (e.key === wider) cols = dragTo(cols, side, (cols[shutKey(side)] ? min : cols[side]) + (cols[shutKey(side)] ? 0 : STEP), total);
      else if (e.key === narrower && !cols[shutKey(side)]) cols = dragTo(cols, side, Math.max(min, cols[side] - STEP), total);
      else return;
      e.preventDefault();
      apply();
    });
  }
  apply(false);
}

function safeGet(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}
function safeSet(v: string): void {
  try {
    localStorage.setItem(KEY, v);
  } catch {
    // a browser that keeps nothing: the columns are as set until the page is left
  }
}
