import { useLayoutEffect, useRef } from 'react';
import { PROGRESS_BOAT, progressSet } from './progress';

/** The Beuk progress bar in React (src/shell/progress.ts): measured when `total` > 0, else indeterminate. `text`: the words
 *  shown beside it (the track's aria-valuetext while measured). Keyed by the caller when a new count starts (a new stage),
 *  so the boat is put at the start of it rather than sailing back. */
export function BeukProgress({ label, done = 0, total = 0, text, id }: { label: string; done?: number; total?: number; text?: string; id?: string }) {
  const bar = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    progressSet(bar.current, done, total, text);
  }, [done, total, text]);
  return (
    <div ref={bar} className="bk-progress indeterminate" id={id} role="progressbar" aria-label={label}>
      <span className="bk-progress-fill" />
      {/* 1.0's BK_PROGRESS_BOAT (aria-hidden), extracted at build time and checked there: no script, no handler */}
      <span style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: PROGRESS_BOAT }} />
    </div>
  );
}
