import 'fake-indexeddb/auto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { App } from '../src/App';
import { resetSidePrefsCache } from '../src/book/sidePrefs';
import { importToDevice } from '../src/book/store';
import { loadClosure, resetCloudFacts, setClosureLang, setClosureT, cloudFacts } from '../src/closure/index';
import { LocaleProvider } from '../src/i18n/LocaleProvider';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { desk } from '../src/environment/page';
import { styleReset } from '../src/style/session';
import { exportReset } from '../src/export/state';
import { cloudReset } from '../src/cloud/cloud';
import { resetCloudProbe } from '../src/pictures/stock';
import { fixtures } from './fixtures';
import { installCanvas } from './print-fixture';
import { browser, startShelf, type Shelf } from './cloud-server';

/* BEUK:share-look in the 2.0 studio: the writer's share list (1.0's betaRenderSection, lifted into the shelf's module)
   says under each ACTIVE share what its reader page looks like — the book's own look, still building, or the plain
   layout and why — and while one is building, 1.0's light poll (betaLookPoll) fetches the list's looks every 5 s for as
   long as the export screen is open. Against the REAL server (test/cloud-server.ts); its look build is off there, so
   each share's look is set in its database row (look_status, look_why, look_started_at: what the build writes). The
   share section sits in 2.0's Archive group, which is closed when the export screen opens (src/export/groups.ts).
   Harness: named-links-ui.test.tsx. */

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const PASSWORD = 'correct horse battery';
let off: Shelf;
const realFetch = globalThis.fetch;
let net: ReturnType<typeof browser>;
beforeAll(async () => {
  for (const P of [Range.prototype, Element.prototype, Text.prototype] as unknown as Record<string, unknown>[]) {
    if (typeof P.getClientRects !== 'function') P.getClientRects = () => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} });
    if (typeof P.getBoundingClientRect !== 'function') P.getBoundingClientRect = () => ({ x: 0, y: 0, top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 });
  }
  installCanvas();
  await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  off = await startShelf();
}, 60_000);
afterAll(async () => {
  await off.close();
});
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem('beuk.tour.v1', 'done');
  resetSidePrefsCache();
  styleReset();
  exportReset();
  resetCloudFacts();
  cloudReset();
  resetCloudProbe();
});
afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  globalThis.fetch = realFetch;
  cloudReset();
  resetCloudFacts();
  localStorage.clear();
  desk.ydoc = null;
  desk.active = null;
  for (const d of await indexedDB.databases()) {
    if (!d.name) continue;
    await new Promise<void>((res) => {
      const r = indexedDB.deleteDatabase(d.name!);
      r.onsuccess = r.onerror = r.onblocked = () => res();
    });
  }
});

const LANTERN = () => structuredClone(fixtures('real').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec;
const $ = (id: string) => document.getElementById(id) as HTMLElement;
const click = (el: Element | null) => act(() => void fireEvent.click(el!));
const isOpen = (id: string) => !!$(id) && $(id).classList.contains('open');
const toasts = () => Array.from(document.querySelectorAll('#toasts .toast')).map((x) => x.textContent || '');
const type = (id: string, v: string) => act(() => void fireEvent.input(Object.assign($(id) as HTMLInputElement, { value: v })));
let seq = 0;
const email = () => `look${++seq}-${Date.now()}@example.test`;

/** Signed up in 2.0, the book linked to the shelf (the export button enabled), the export screen not yet open. */
async function signedIn() {
  net = browser(off.base);
  globalThis.fetch = net.fetch;
  await importToDevice(LANTERN());
  render(
    <LocaleProvider initial="en">
      <App />
    </LocaleProvider>,
  );
  await waitFor(() => expect($('btnAccount')?.style.display).toBe(''), { timeout: 20_000 });
  await click($('btnAccount'));
  await waitFor(() => expect(isOpen('modalAuth')).toBe(true));
  await click($('authToggle'));
  await type('authEmail', email());
  await type('authPassword', PASSWORD);
  await click($('btnAuthSubmit'));
  await waitFor(() => expect(toasts()).toContain(t('auth.welcomeNew')));
  await waitFor(() => expect(isOpen('modalConfirm')).toBe(true));
  await click($('btnConfirmYes'));
  await waitFor(() => expect(cloudFacts.linkState).toBe('linked'));
  await waitFor(() => expect($('btnExport').getAttribute('aria-disabled')).toBeNull(), { timeout: 20_000 });
}
/** A reading copy of the linked book, made through the server's own route (the writer's session). */
async function share(): Promise<string> {
  const r = await net.fetch('/api/shares', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ manuscriptId: cloudFacts.linkedId, allowComments: true, readerNameRequired: false }) });
  expect(r.status).toBe(201);
  return ((await r.json()) as { share: { id: string } }).share.id;
}
/** The share's look as the look build writes it (src/shares/lookJob.ts). */
async function setLook(id: string, status: 'building' | 'ready' | 'plain', why: string | null = null) {
  await off.db.query(`update shares set look_status = $2, look_why = $3, look_started_at = now() where id = $1`, [id, status, why]);
}
async function openExport() {
  await click($('btnExport'));
  await waitFor(() => expect(isOpen('modalExport')).toBe(true));
}
const row = (id: string) => $('betaSec').querySelector<HTMLElement>(`[data-share-id="${id}"]`);
const lookLine = (id: string) => row(id)?.querySelector<HTMLElement>('[data-beta-look]') ?? null;
const listGets = () => net.requests.filter((r) => r.method === 'GET' && r.path.startsWith('/api/shares?manuscriptId=')).length;

describe("the share list's look line in the 2.0 studio (1.0's BEUK:share-look)", () => {
  it('each active share says its look — ready, building, plain and why; a revoked share says none', async () => {
    await signedIn();
    const ready = await share();
    const building = await share();
    const plain = await share();
    const revoked = await share();
    const rv = await net.fetch(`/api/shares/${revoked}/revoke`, { method: 'POST' });
    expect(rv.status).toBe(200);
    await setLook(ready, 'ready');
    await setLook(building, 'building');
    await setLook(plain, 'plain', 'timeout');
    // a revoked share whose row still says building: readers cannot open it, so it says no look
    await setLook(revoked, 'building');
    await openExport();
    // 1.0's betaInjectDom put #betaSec in 2.0's export screen (the element 1.0's poll looks for), after the archive
    expect($('betaSec')).not.toBe(null);
    expect($('betaSec').closest('#modalExport')).not.toBe(null);
    await waitFor(() => expect($('betaSec').querySelectorAll('[data-share-id]').length).toBe(4), { timeout: 20_000 });
    // the English of src/i18n/strings/beta.json, through 2.0's own t
    expect(t('beta.look.ready')).toBe('In the book’s look');
    expect(lookLine(ready)?.textContent).toBe(t('beta.look.ready'));
    expect(lookLine(ready)?.getAttribute('data-beta-look')).toBe('ready');
    expect(lookLine(building)?.textContent).toBe(t('beta.look.building'));
    expect(lookLine(building)?.getAttribute('data-beta-look')).toBe('building');
    expect(lookLine(plain)?.textContent).toBe(t('beta.look.plain') + ' ' + t('beta.look.why.timeout'));
    expect(lookLine(plain)?.getAttribute('data-beta-look')).toBe('plain');
    expect(row(revoked)).not.toBe(null);
    expect(lookLine(revoked)).toBe(null);
    expect(row(revoked)!.textContent).not.toContain(t('beta.look.building'));
    // (stop the poll the building share started: the export screen closes)
    await click($('btnCloseExport'));
  }, 90_000);

  it("while a look builds, the list's looks are fetched again with the Archive group closed, and the line turns ready", async () => {
    await signedIn();
    const id = await share();
    await setLook(id, 'building');
    await openExport();
    await waitFor(() => expect(lookLine(id)?.textContent).toBe(t('beta.look.building')), { timeout: 20_000 });
    // 2.0 opens the export screen with every group closed: the share section is in the closed Archive group
    expect($('betaSec').closest<HTMLElement>('.exg-body')?.hidden).toBe(true);
    const before = listGets();
    await setLook(id, 'ready');
    // 1.0's poll: 5 s later the list's looks again (no reload of the section), the line redrawn on the change
    await waitFor(() => expect(lookLine(id)?.textContent).toBe(t('beta.look.ready')), { timeout: 15_000 });
    expect(listGets()).toBeGreaterThan(before);
    // nothing builds now: the poll has stopped on its own
    const settled = listGets();
    await new Promise((r) => setTimeout(r, 6_000));
    expect(listGets()).toBe(settled);
    await click($('btnCloseExport'));
  }, 90_000);

  it('the poll stops when the export screen closes', async () => {
    await signedIn();
    const id = await share();
    await setLook(id, 'building');
    await openExport();
    await waitFor(() => expect(lookLine(id)?.textContent).toBe(t('beta.look.building')), { timeout: 20_000 });
    await click($('btnCloseExport'));
    expect(isOpen('modalExport')).toBe(false);
    const closed = listGets();
    await new Promise((r) => setTimeout(r, 6_500));
    expect(listGets()).toBe(closed);
    // opening it again loads the list afresh (1.0's betaInit line on the export button)
    await setLook(id, 'ready');
    await openExport();
    await waitFor(() => expect(lookLine(id)?.textContent).toBe(t('beta.look.ready')), { timeout: 20_000 });
    await click($('btnCloseExport'));
  }, 90_000);
});
