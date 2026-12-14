import { useCallback, useEffect, useRef, useState } from 'react';

/** How long the Workshop's "Applied" / "Saved" / "Copied" flash stays on a card. */
export const FLASH_MS = 1800;

/**
 * The Workshop's flash: `show(id)` puts it on, and it clears itself after FLASH_MS unless a newer flash has
 * replaced it. Its timer is the hook's own: each flash replaces the last one's, and closing the panel clears
 * it, so no timer outlives the panel. (A timer left running used to call setState after the panel was gone;
 * in the test environment that fired with no window and turned CI red: main eba8a6ad, 2026-12-12.)
 */
export function useFlash(): [string | null, (id: string) => void] {
  const [flash, setFlash] = useState<string | null>(null);
  const timer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
    },
    [],
  );
  const show = useCallback((id: string) => {
    setFlash(id);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setFlash((f) => (f === id ? null : f));
    }, FLASH_MS);
  }, []);
  return [flash, show];
}
