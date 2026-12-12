import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { App } from '../../src/App';
import { LocaleProvider } from '../../src/i18n/LocaleProvider';
import { setAgoraFetch } from '../../src/agora/api';
import { getAgoraState, resetAgoraState } from '../../src/agora/state';

/* The switch, from the studio's side (Agora Part 1 port, 2026-12-12). With AGORA_ENABLED off the server has no
   /api/agora route at all (src/app.ts mounts none; tests/agora-off.test.ts proves the 404), so the studio's one
   status question is answered 404. The studio must then show nothing of Agora: no badge, no sync line, no drawer,
   no "Start a circle", no banner, and no Agora book. */

afterEach(() => {
  cleanup();
  setAgoraFetch(null);
  resetAgoraState();
});

describe('Agora off: the studio shows nothing', () => {
  it('asks /api/agora/status once, takes the 404, and renders no Agora element or word', async () => {
    const asked: string[] = [];
    setAgoraFetch((async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return new Response('Not found', { status: 404 });
    }) as typeof fetch);
    const { container } = render(
      <LocaleProvider initial="en">
        <App />
      </LocaleProvider>,
    );
    await vi.waitFor(() => expect(asked).toContain('/api/agora/status'));
    // let the refused answer settle into the state
    await new Promise((r) => setTimeout(r, 0));
    expect(asked.filter((p) => p !== '/api/agora/status'), 'no other Agora request while it is off').toEqual([]);
    expect(getAgoraState().status).toBeNull();
    expect(getAgoraState().activeBook).toBeNull();
    const html = document.body.innerHTML;
    expect(container.querySelector('#app')).not.toBeNull();
    expect(document.querySelector('[class*="agora"], [id^="agora"]'), 'no Agora element').toBeNull();
    expect(html).not.toMatch(/Start a circle|in the circle|Saved to the circle/i);
  });
});
