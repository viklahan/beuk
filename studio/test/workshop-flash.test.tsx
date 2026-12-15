import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { FLASH_MS, useFlash } from '../src/workshop/useFlash';

/* The Workshop's "Applied" / "Saved" flash (WorkshopPanel.tsx) clears itself after FLASH_MS. Its timer used to
   outlive the panel: a panel closed (or a test torn down) inside those 1.8 s left a timer that later called
   setState with no window, and CI's studio suite went red on "window is not defined" from
   test/workshop-takeback-ui.test.tsx (main eba8a6ad, 2026-12-12) though every test passed. */

afterEach(() => {
  vi.useRealTimers();
});

describe('the Workshop flash', () => {
  it('shows the flash, then clears it after FLASH_MS', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useFlash());
    act(() => result.current[1]('nb:1'));
    expect(result.current[0]).toBe('nb:1');
    act(() => vi.advanceTimersByTime(FLASH_MS));
    expect(result.current[0]).toBeNull();
  });

  it('a newer flash is not cleared by the older one\'s timer', () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useFlash());
    act(() => result.current[1]('nb:1'));
    act(() => vi.advanceTimersByTime(FLASH_MS - 100));
    act(() => result.current[1]('title:2'));
    act(() => vi.advanceTimersByTime(150));
    expect(result.current[0]).toBe('title:2');
    act(() => vi.advanceTimersByTime(FLASH_MS));
    expect(result.current[0]).toBeNull();
  });

  it('closing the panel inside the flash leaves no timer behind', () => {
    vi.useFakeTimers();
    const { result, unmount } = renderHook(() => useFlash());
    act(() => result.current[1]('copy:3'));
    expect(vi.getTimerCount()).toBe(1);
    unmount();
    expect(vi.getTimerCount()).toBe(0);
  });
});
