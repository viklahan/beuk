import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { useRef } from 'react';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { SplitDivider } from '../src/revision/SplitReferencePane';
import { getEditorialUi, resetEditorialUi, setSplitRatio } from '../src/revision/state';

/* Review M6: the split divider takes focus (role=separator, tabindex 0) and now also takes the keyboard. The ratio is the
   side pane's share of the desk (0.28 to 0.58). Arrow toward the page grows the pane, as dragging there does:
   ArrowLeft in a left-to-right desk, ArrowRight in a right-to-left one (the pane sits on the left there). Home and End go
   to the ends, Enter puts back the default (as a double-click does); aria-valuenow says where it is, in percent. */

function Shell({ rtl }: { rtl?: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  return (
    <div ref={ref} style={{ direction: rtl ? 'rtl' : 'ltr' }}>
      <SplitDivider containerRef={ref} />
    </div>
  );
}
const mount = (rtl?: boolean) => {
  render(
    <LocaleProvider initial="en">
      <Shell rtl={rtl} />
    </LocaleProvider>,
  );
  return document.querySelector<HTMLElement>('.split-divider')!;
};
const key = (el: HTMLElement, k: string) => act(async () => void fireEvent.keyDown(el, { key: k }));
const r = () => Math.round(getEditorialUi().splitRatio * 100);

beforeEach(() => {
  localStorage.clear();
  resetEditorialUi();
  setSplitRatio(0.4);
});
afterEach(() => {
  cleanup();
  resetEditorialUi();
  localStorage.clear();
});

describe('the split divider from the keyboard', () => {
  it('left to right: ArrowLeft grows the pane, ArrowRight shrinks it; Home, End, Enter; aria-value*', async () => {
    const d = mount();
    expect(d.getAttribute('aria-valuemin')).toBe('28');
    expect(d.getAttribute('aria-valuemax')).toBe('58');
    expect(d.getAttribute('aria-valuenow')).toBe('40');
    await key(d, 'ArrowLeft');
    expect(r()).toBe(42);
    expect(d.getAttribute('aria-valuenow')).toBe('42');
    await key(d, 'ArrowRight');
    await key(d, 'ArrowRight');
    expect(r()).toBe(38);
    await key(d, 'End');
    expect(r()).toBe(58);
    await key(d, 'Home');
    expect(r()).toBe(28);
    await key(d, 'Enter');
    expect(r()).toBe(40);
  });

  it('right to left: ArrowRight grows the pane', async () => {
    const d = mount(true);
    await key(d, 'ArrowRight');
    expect(r()).toBe(42);
    await key(d, 'ArrowLeft');
    await key(d, 'ArrowLeft');
    expect(r()).toBe(38);
  });
});
