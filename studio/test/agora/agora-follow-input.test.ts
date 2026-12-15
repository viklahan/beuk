/* I-4 (round-5 review): Follow stops on the follower's own scroll or typing, even while the followed writer is typing.
   Every move of the followed writer's caret jumped the view and opened a 500 ms window in which the follower's wheel,
   touch, keys and clicks were ignored; a writer who types renews it faster than it closes. Those four events are only
   ever the follower's own: a programmatic scroll (scrollIntoView) fires none of them. */
import { describe, expect, it } from 'vitest';
import { watchFollowerInput } from '../../src/agora/followInput';

const ev = (type: string, init: Record<string, unknown> = {}) => Object.assign(new Event(type), init);

describe('agora.follow.input', () => {
  for (const [name, make] of [
    ['a key', () => ev('keydown', { key: 'a' })],
    ['the wheel', () => ev('wheel')],
    ['a touch scroll', () => ev('touchmove')],
    ['a click in the text', () => ev('pointerdown')],
  ] as const) {
    it(`${name} stops Follow while the followed writer is typing`, () => {
      const target = new EventTarget();
      let stopped = 0;
      // the followed writer has just typed, and Follow has just jumped to their caret (AgoraHost's jumpToPeer): the
      // follower's own input right after it still stops Follow
      const remove = watchFollowerInput(target, () => stopped++);
      target.dispatchEvent(make());
      expect(stopped).toBe(1);
      remove();
    });
  }

  it('a modifier key alone, or a click on the circle\'s own controls, does not stop it', () => {
    const target = new EventTarget();
    let stopped = 0;
    const remove = watchFollowerInput(target, () => stopped++);
    target.dispatchEvent(ev('keydown', { key: 'Shift' }));
    const strip = { closest: (sel: string) => (sel.includes('#agoraModeStrip') ? {} : null) };
    const click = new Event('pointerdown');
    Object.defineProperty(click, 'target', { value: strip });
    target.dispatchEvent(click);
    expect(stopped).toBe(0);
    remove();
  });
});
