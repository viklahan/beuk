// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { studioDoor, takeDoorReturn } from '../src/cloud/doors';
import { getAgoraState, resetAgoraState } from '../src/agora/state';

/* Task 2 (studio-2 cutover): 1.0's studioDoorFromUrl and portalDoorBook, each behaviour of the brief. */

const ID = '0b9a3c1e-5d2f-4a7b-8c61-9e0f1a2b3c4d';
const at = (url: string) => history.replaceState({ keep: 1 }, '', url);
const mk = () => ({ openAuth: vi.fn(), setAuthMode: vi.fn(), cloudOpenBook: vi.fn() });
const flush = () => new Promise((r) => setTimeout(r, 0));
const out = { available: true, user: null as unknown };
const inn = { available: true, user: { id: 'u1' } };
afterEach(() => at('/'));

describe('the entry doors', () => {
  it('?signup signed out opens the dialog in register mode', () => {
    at('/studio/?signup');
    const a = mk();
    studioDoor(a, out, null, vi.fn());
    expect(a.openAuth).toHaveBeenCalledTimes(1);
    expect(a.setAuthMode).toHaveBeenCalledWith('register');
  });
  it('?signin signed out opens it in login mode (no mode switch)', () => {
    at('/studio/?signin');
    const a = mk();
    studioDoor(a, out, null, vi.fn());
    expect(a.openAuth).toHaveBeenCalledTimes(1);
    expect(a.setAuthMode).not.toHaveBeenCalled();
  });
  it('either one signed in clicks the account button, as 1.0 does', () => {
    for (const w of ['?signin', '?signup']) {
      at('/studio/' + w);
      const a = mk(), click = vi.fn();
      studioDoor(a, inn, null, click);
      expect(click).toHaveBeenCalledTimes(1);
      expect(a.openAuth).not.toHaveBeenCalled();
    }
  });
  it('?book=<uuid> signed out opens sign-in only', async () => {
    at('/studio/?book=' + ID);
    const a = mk();
    studioDoor(a, out, null, vi.fn());
    await flush();
    expect(a.openAuth).toHaveBeenCalledTimes(1);
    expect(a.cloudOpenBook).not.toHaveBeenCalled();
  });
  it('?book=<uuid> signed in opens it after the sign-in work settles, even if that work failed', async () => {
    at('/studio/?book=' + ID);
    const a = mk();
    let done!: (v?: unknown) => void;
    studioDoor(a, inn, new Promise((_, rej) => (done = rej)), vi.fn());
    await flush();
    expect(a.cloudOpenBook).not.toHaveBeenCalled();
    done(new Error('x'));
    await flush();
    expect(a.cloudOpenBook).toHaveBeenCalledWith(ID);
    expect(a.openAuth).not.toHaveBeenCalled();
  });
  it('a malformed ?book= is ignored: nothing opens signed in; signed out still opens sign-in (1.0); the word goes', async () => {
    for (const bad of ['', 'nope', ID + 'x', '../x']) {
      at('/studio/?book=' + encodeURIComponent(bad));
      const a = mk();
      studioDoor(a, inn, null, vi.fn());
      await flush();
      expect(a.cloudOpenBook).not.toHaveBeenCalled();
      expect(location.search).toBe('');
    }
    at('/studio/?book=nope');
    const a = mk();
    studioDoor(a, out, null, vi.fn());
    expect(a.openAuth).toHaveBeenCalledTimes(1);
  });
  it('the door word leaves the address, other query and hash and state stay, under any base', () => {
    for (const base of ['/studio/', '/next/', '/']) {
      at(base + '?a=1&signup&book=' + ID + '&b=2&signin#h');
      studioDoor(mk(), out, null, vi.fn());
      expect(location.pathname).toBe(base);
      expect(location.search).toBe('?a=1&b=2');
      expect(location.hash).toBe('#h');
      expect(history.state).toEqual({ keep: 1 });
    }
  });
  it('?signin&then=ai-key: signed out, the key page waits for the sign-in and is given once; signed in, it opens now', () => {
    at('/studio/?signin&then=ai-key');
    studioDoor(mk(), out, null, vi.fn());
    expect(location.search).toBe('');
    expect(takeDoorReturn()).toBe('/account#ai-key');
    expect(takeDoorReturn()).toBeNull();
    at('/studio/?signup&then=ai-key');
    const click = vi.fn(), go = vi.fn();
    studioDoor(mk(), inn, null, click, go);
    expect(go).toHaveBeenCalledWith('/account#ai-key');
    expect(click).not.toHaveBeenCalled();
  });
  it('?signin&then=invite: the owner comes back to the invite page after signing in', () => {
    at('/studio/?signin&then=invite');
    studioDoor(mk(), out, null, vi.fn());
    expect(takeDoorReturn()).toBe('/account/invite');
  });
  it('?signin&then=access: the owner comes back to the access page after signing in', () => {
    at('/studio/?signin&then=access');
    studioDoor(mk(), out, null, vi.fn());
    expect(takeDoorReturn()).toBe('/account/access');
  });
  it('?then= takes only a known name: an address, a path or an object key leads nowhere', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/account', 'javascript:alert(1)', 'constructor', '']) {
      at('/studio/?signin&then=' + encodeURIComponent(bad));
      studioDoor(mk(), out, null, vi.fn());
      expect(takeDoorReturn()).toBeNull();
      at('/studio/?signin&then=' + encodeURIComponent(bad));
      const go = vi.fn();
      studioDoor(mk(), inn, null, vi.fn(), go);
      expect(go).not.toHaveBeenCalled();
      expect(location.search).toBe('');
    }
  });
  it('offline (no shelf): nothing opens, the word still goes', () => {
    at('/studio/?signup');
    const a = mk();
    studioDoor(a, { available: false, user: null }, null, vi.fn());
    expect(a.openAuth).not.toHaveBeenCalled();
    expect(location.search).toBe('');
  });
  it('no door word: nothing happens and the address is untouched', () => {
    at('/studio/?x=1');
    const a = mk();
    studioDoor(a, out, null, vi.fn());
    expect(a.openAuth).not.toHaveBeenCalled();
    expect(location.search).toBe('?x=1');
  });
  // Agora Part 3: the "assigned to you" email's button opens the book at the comment
  it('?book=<uuid>&comment=<uuid> opens the book and leaves the comment for the Feedback panel; both words go', async () => {
    resetAgoraState();
    const C = '5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b';
    at(`/studio/?book=${ID}&comment=${C}&x=1#h`);
    const a = mk();
    studioDoor(a, inn, null, vi.fn());
    await flush();
    expect(a.cloudOpenBook).toHaveBeenCalledWith(ID);
    expect(getAgoraState().pendingCommentId).toBe(C);
    expect(location.search + location.hash).toBe('?x=1#h');
  });
  it('a malformed ?comment= is dropped from the address and remembered nowhere; ?comment= alone is no door', async () => {
    resetAgoraState();
    at(`/studio/?book=${ID}&comment=not-an-id`);
    studioDoor(mk(), inn, null, vi.fn());
    await flush();
    expect(getAgoraState().pendingCommentId).toBeNull();
    expect(location.search).toBe('');
    at('/studio/?comment=5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b');
    studioDoor(mk(), inn, null, vi.fn());
    expect(getAgoraState().pendingCommentId).toBeNull();
    expect(location.search).toBe('?comment=5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b');
  });
});
