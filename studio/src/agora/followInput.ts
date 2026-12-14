/* Follow mode stops on the follower's own input (AgoraHost's Follow effect).

   I-4 (round-5 review): every jump to the followed writer's caret opened a 500 ms window in which this input was
   ignored, and a writer who types renews it faster than it closes, so Follow never stopped. The window guarded against
   nothing: wheel, touchmove, keydown and pointerdown are only ever the follower's own; Follow's jump scrolls with
   scrollIntoView, which fires none of them. */

/** Listen on `target` for the follower's own scroll, typing or clicking, and call `stop` on the first. Returns the
 *  remover. */
export function watchFollowerInput(target: EventTarget, stop: () => void): () => void {
  const cancelIfManual = () => stop();
  const onKeyDown = (e: Event) => {
    const key = (e as KeyboardEvent).key;
    if (key === 'Shift' || key === 'Control' || key === 'Alt' || key === 'Meta') return;
    cancelIfManual();
  };
  const onPointerDown = (e: Event) => {
    const el = e.target as HTMLElement | null;
    if (el && typeof el.closest === 'function' && el.closest('#agoraModeStrip, #modalAgoraCircle, #agoraFeedbackPanel')) return;
    cancelIfManual();
  };
  target.addEventListener('wheel', cancelIfManual, { passive: true });
  target.addEventListener('touchmove', cancelIfManual, { passive: true });
  target.addEventListener('keydown', onKeyDown, true);
  target.addEventListener('pointerdown', onPointerDown, true);
  return () => {
    target.removeEventListener('wheel', cancelIfManual);
    target.removeEventListener('touchmove', cancelIfManual);
    target.removeEventListener('keydown', onKeyDown, true);
    target.removeEventListener('pointerdown', onPointerDown, true);
  };
}
