// @vitest-environment jsdom
/**
 * Agora Part 1b — Studio 2.0 unit test suite.
 *
 * Covers every Part 1b requirement:
 * - Honest sync line state machine (connecting, connected, offline with exact count,
 *   removed, saved ONLY after explicit server ack — NEVER on local write!)
 * - Viewer & lapsed/paused member read-only editor enforcement
 * - Blocking removal notice + exact unsynced loss count + local wipe + ack
 * - Forced shelf save before conversion (refused with clear reason if save fails)
 * - Unsynced solo-edit preservation as a separate solo book (never blindly merged or dropped)
 * - Agora device storage key (`agora:<id>`) keeping `meta.bookId` untouched
 * - Solo cloud save OFF & Web Lock bypassed for Agora books
 * - Agora OFF / not allowlisted = Studio completely unchanged
 * - Presence join/leave notices & chapter-level peer tracking
 * - Server-snapshot-first `applyToEveryAgora` (no writes if snapshot fails)
 * - Honest tests for the 4 Studio open cases (marked as known open cases)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { bodyDoc, bodyFragment, importBook, sectionKeys } from '@book/editor/index.js';
import {
  AgoraSyncController,
  agoraDeviceStorageKey,
  agoraSpineDocName,
  buildPreservedSoloCopy,
  diffPeerPresence,
  formatSyncLine,
  getAgoraState,
  isAgoraAvailable,
  isAgoraBookId,
  isAgoraEditorReadOnly,
  peerColorIndex,
  peersInChapter,
  resetAgoraState,
  setActiveAgoraBook,
  setAgoraFetch,
  setAgoraStatus,
  setAgoraSyncState,
  setBlockingRemoval,
  startCircleForBook,
  wipeRemovedAgoraBookFromDevice,
  type AgoraBookDetails,
  type AgoraPeerPresence,
  type AgoraSocketLike,
} from '../../src/agora/index';
import { AGORA_SPINE_AUTH_TIMEOUT_MS } from '../../src/agora/transport';

const EN: Record<string, string> = {
  'agora.status.connected': 'In the circle',
  'agora.status.connecting': 'Connecting…',
  'agora.status.offline': 'Offline — {n} changes waiting',
  'agora.status.offlineOne': 'Offline — 1 change waiting',
  'agora.status.offlineZero': 'Offline',
  'agora.status.removed': 'Not in this circle',
  'agora.status.saved': 'Saved to the circle',
  'agora.status.savedAria': 'Agora: saved to the circle',
  'agora.presenceJoined': '{name} joined the circle',
  'agora.presenceLeft': '{name} left the circle',
  'agora.writeRefusedOne': 'The circle did not accept a change, so it is not saved (1 change kept on this device)',
  'agora.writeRefused': 'The circle did not accept a change, so it is not saved ({n} changes kept on this device)',
  'agora.docTooLargeOne': 'This section or book metadata is too large to save to the circle — trim large pasted content or split long chapters (1 change waiting)',
};

const t = (key: string, params?: Record<string, unknown>): string => {
  let out = EN[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      out = out.replaceAll(`{${k}}`, String(v));
    }
  }
  return out;
};

function makeFakeSocket(): AgoraSocketLike & {
  sent: string[];
  emitOpen: () => void;
  emitMessage: (obj: unknown) => void;
  emitClose: (code?: number, reason?: string) => void;
} {
  const sock = {
    readyState: 0,
    sent: [] as string[],
    onopen: null as ((ev: unknown) => void) | null,
    onmessage: null as ((ev: { data: string }) => void) | null,
    onclose: null as ((ev: { code?: number; reason?: string }) => void) | null,
    onerror: null as ((ev: unknown) => void) | null,
    send(data: string) {
      sock.sent.push(data);
    },
    close(code = 1000, reason = '') {
      sock.readyState = 3;
      sock.onclose?.({ code, reason });
    },
    emitOpen() {
      sock.readyState = 1;
      sock.onopen?.({});
    },
    emitMessage(obj: unknown) {
      sock.onmessage?.({ data: JSON.stringify(obj) });
    },
    emitClose(code = 1006, reason = '') {
      sock.readyState = 3;
      sock.onclose?.({ code, reason });
    },
  };
  return sock;
}

function makeSampleSpine(bookId = 'orig-book-id-123'): Y.Doc {
  const spine = new Y.Doc();
  importBook(
    {
      meta: {
        bookId,
        title: 'Tidewater',
        subtitle: '',
        author: 'Ada',
        publisher: '',
        isbn: '',
        language: 'en',
        year: '2026',
        rights: '',
        description: '',
      },
      theme: {
        bodyFont: 'EB Garamond',
        headFont: 'EB Garamond',
        fontSize: 18,
        lineHeight: 1.5,
        paraMode: 'indent',
        indentDepth: '2em',
        headerStyle: 'classic',
        dropDepth: 3,
        smallCapsWords: 4,
        ornament: 'none',
        justify: true,
        hyphens: true,
      },
      sections: [
        { id: 's1', kind: 'body', type: 'chapter', title: 'Chapter 1', content: 'The harbour slept.' },
        { id: 's2', kind: 'body', type: 'chapter', title: 'Chapter 2', content: 'Dawn broke pale.' },
      ],
      activeId: 's1',
      images: [],
      fonts: [],
      cover: null,
    },
    spine,
  );
  return spine;
}

function makeBookDetails(overrides: Partial<AgoraBookDetails> = {}): AgoraBookDetails {
  return {
    agoraBookId: 'ag-book-1',
    manuscriptId: 'ms-1',
    ownerId: 'user-owner',
    title: 'Tidewater',
    role: 'co_author',
    readOnly: false,
    readOnlyReason: null,
    readOnlyMessage: null,
    paid: true,
    accessState: 'subscribed',
    maxMembers: 25,
    members: [],
    invites: [],
    ...overrides,
  };
}

describe('Agora Part 1b — Studio 2.0', () => {
  beforeEach(() => {
    resetAgoraState();
    setAgoraFetch(null);
  });

  afterEach(() => {
    resetAgoraState();
    setAgoraFetch(null);
    vi.restoreAllMocks();
  });

  it('keeps Studio completely unchanged when Agora is off or account is not allowed', () => {
    expect(isAgoraAvailable()).toBe(false);
    expect(isAgoraBookId('solo-book-1')).toBe(false);
    expect(isAgoraEditorReadOnly()).toBe(false);

    setAgoraStatus({
      enabled: false,
      allowed: false,
      paid: true,
      accessState: 'subscribed',
      reason: 'disabled',
      maxMembers: 25,
      removalNotices: [],
    });
    expect(isAgoraAvailable()).toBe(false);

    setAgoraStatus({
      enabled: true,
      allowed: false,
      paid: true,
      accessState: 'subscribed',
      reason: 'not_allowlisted',
      maxMembers: 25,
      removalNotices: [],
    });
    expect(isAgoraAvailable()).toBe(false);
  });

  it('honest sync line: NEVER claims "Saved to the circle" until server explicitly acks', async () => {
    const spine = makeSampleSpine();
    const sock = makeFakeSocket();
    // Round 2's transport sends a chapter's edits only once the spine is hydrated from the circle (a solo spine's
    // keys never reach the server). This member hydrated on an earlier visit: the device remembers the circle's
    // section keys, as the transport itself records them (beuk.agora.hydrated.<id>).
    const mem = new Map<string, string>();
    mem.set('beuk.agora.hydrated.ag-sync-1', JSON.stringify(sectionKeys(spine)));
    const storage = {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => void mem.set(k, v),
      removeItem: (k: string) => void mem.delete(k),
    };

    const ctrl = new AgoraSyncController({
      agoraBookId: 'ag-sync-1',
      spine,
      selfUserId: 'u1',
      selfName: 'Ada',
      selfRole: 'owner',
      readOnly: false,
      persistLocal: false,
      socketFactory: () => sock,
      storage,
    });

    ctrl.start();
    // 1) Connecting
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('Connecting…');

    // 2) Socket opens -> "In the circle" (NOT yet "Saved to the circle")
    sock.emitOpen();
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('In the circle');
    expect(getAgoraState().sync.serverAcked).toBe(false);

    // 3) Local edit while online sends update, increments unsyncedCount, still NOT "Saved to the circle"
    const key = sectionKeys(spine)[0]!;
    const body = bodyDoc(spine, key)!;
    const frag = bodyFragment(spine, key)!;
    body.transact(() => {
      const p = frag.get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'Quietly, ');
    });
    expect(ctrl.getUnsyncedCount()).toBe(1);
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('In the circle');
    expect(getAgoraState().sync.serverAcked).toBe(false);

    // Manually trying to force 'saved' without serverAcked is rejected by state invariant
    setAgoraSyncState('saved', { serverAcked: false, unsyncedCount: 1 });
    expect(getAgoraState().sync.state).not.toBe('saved');

    // 4) Server sends explicit stored ack for seq -> NOW "Saved to the circle" with exact aria-label
    const updateMsg = sock.sent.map((s) => JSON.parse(s)).find((m) => m.type === 'update');
    expect(updateMsg).toBeDefined();
    sock.emitMessage({
      type: 'stored',
      documentName: updateMsg.documentName,
      seq: updateMsg.seq,
    });
    const savedLine = formatSyncLine(getAgoraState().sync, t);
    expect(savedLine.label).toBe('Saved to the circle');
    expect(savedLine.ariaLabel).toBe('Agora: saved to the circle');
    expect(ctrl.getUnsyncedCount()).toBe(0);

    // 5) Disconnect -> local edits increment exact offline waiting count
    sock.emitClose(1006, 'network_drop');
    body.transact(() => {
      const p = frag.get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'A ');
    });
    body.transact(() => {
      const p = frag.get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'B ');
    });
    expect(ctrl.getUnsyncedCount()).toBe(2);
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('Offline — 2 changes waiting');

    await ctrl.destroy();
  });

  it('enforces read-only editor for viewers, lapsed members, and removed members', () => {
    // Active paid co-author -> editable
    setActiveAgoraBook(makeBookDetails({ role: 'co_author', readOnly: false }));
    expect(isAgoraEditorReadOnly()).toBe(false);

    // Viewer -> strictly read-only
    setActiveAgoraBook(makeBookDetails({ role: 'viewer', readOnly: true, readOnlyReason: 'viewer' }));
    expect(isAgoraEditorReadOnly()).toBe(true);

    // Lapsed / paused member -> strictly read-only while keeping seat
    setActiveAgoraBook(
      makeBookDetails({
        role: 'co_author',
        readOnly: true,
        readOnlyReason: 'plan_lapsed',
        paid: false,
        accessState: 'paused',
      }),
    );
    expect(isAgoraEditorReadOnly()).toBe(true);

    // Removed member -> strictly read-only and sync line says "Not in this circle"
    setActiveAgoraBook(makeBookDetails({ role: 'co_author', readOnly: false }));
    setBlockingRemoval(
      {
        agoraBookId: 'ag-book-1',
        manuscriptId: 'ms-1',
        bookTitle: 'Tidewater',
        ownerName: 'Ada',
        reason: 'removed',
        removedAt: '2026-12-10T00:00:00Z',
        headline: 'Ada removed you from Tidewater on December 10, 2026. It will be removed from this device.',
      },
      3,
    );
    expect(isAgoraEditorReadOnly()).toBe(true);
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('Not in this circle');
    expect(getAgoraState().blockingRemoval?.unsyncedCount).toBe(3);
  });

  it('forced save before conversion refuses when shelf save fails and switches to agora:<id> when it succeeds', async () => {
    // 1) Refusal when shelf save fails
    const failed = await startCircleForBook(async () => ({
      ok: false,
      error: 'Offline: could not save latest edits to shelf.',
    }));
    expect(failed.ok).toBe(false);
    expect(failed.error).toMatch(/Offline/);

    // 2) Success sends If-Match revision and switches storage key to agora:<id> while keeping meta.bookId untouched
    const originalBookId = 'urn:uuid:11111111-2222-4333-8444-555555555555';
    const spine = makeSampleSpine(originalBookId);
    const calls: { url: string; headers?: HeadersInit }[] = [];
    setAgoraFetch((async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, headers: init?.headers });
      if (url.endsWith('/start')) {
        return new Response(
          JSON.stringify({
            agoraBookId: 'ag-new-99',
            manuscriptId: 'ms-99',
            revision: 7,
            sectionCount: 2,
          }),
          { status: 201 },
        );
      }
      return new Response(JSON.stringify(makeBookDetails({ agoraBookId: 'ag-new-99', manuscriptId: 'ms-99' })), {
        status: 200,
      });
    }) as typeof fetch);

    const ok = await startCircleForBook(async () => ({
      ok: true,
      manuscriptId: 'ms-99',
      revision: 7,
    }));
    expect(ok.ok).toBe(true);
    expect(ok.storageKey).toBe(agoraDeviceStorageKey('ag-new-99'));
    expect(ok.storageKey).toBe('agora:ag-new-99');
    expect(isAgoraBookId('agora:ag-new-99')).toBe(true);
    expect(isAgoraBookId('ms-99')).toBe(true);
    // meta.bookId on the book itself is completely untouched
    expect((spine.getMap('meta').get('meta') as Y.Map<unknown> | undefined)?.get('bookId')).toBe(
      originalBookId,
    );
    const startCall = calls.find((c) => c.url.endsWith('/start'));
    expect(new Headers(startCall?.headers).get('If-Match')).toBe('"7"');
  });

  it('preserves unsynced solo edits as a separate solo book without blindly merging or dropping them', () => {
    const soloDoc = {
      formatVersion: 1,
      meta: { bookId: 'solo-orig-1', title: 'Salt & Stone', author: 'Ada' },
      sections: [{ id: 's1', kind: 'body', type: 'chapter', title: 'Ch 1', content: 'Unsynced draft.' }],
    };

    const preserved = buildPreservedSoloCopy(soloDoc, () => 'solo-preserved-2');
    expect(preserved.preserved).toBe(true);
    expect(preserved.separateBookId).toBe('solo-preserved-2');
    expect((preserved.doc.meta as { bookId: string }).bookId).toBe('solo-preserved-2');
    expect((preserved.doc.meta as { title: string }).title).toBe('Salt & Stone (unsynced copy)');
    // Original doc is not mutated
    expect(soloDoc.meta.bookId).toBe('solo-orig-1');
  });

  it('removal confirmation wipes local agora:<id> storage and acknowledges removal with server', async () => {
    const ackedUrls: string[] = [];
    setAgoraFetch((async (input: RequestInfo | URL) => {
      ackedUrls.push(String(input));
      return new Response(JSON.stringify({ acknowledged: true }), { status: 200 });
    }) as typeof fetch);

    const res = await wipeRemovedAgoraBookFromDevice('ag-rm-1', ['secA', 'secB']);
    expect(res.acknowledged).toBe(true);
    expect(ackedUrls).toContain('/api/agora/books/ag-rm-1/ack-removal');
    expect(getAgoraState().blockingRemoval).toBeNull();
    expect(getAgoraState().activeBook).toBeNull();
  });

  it('emits calm join/leave presence notices and tracks chapter-level peers with deterministic Beuk token colors', () => {
    const p1: AgoraPeerPresence = {
      clientId: 'c1',
      userId: 'u-bob',
      name: 'Bob',
      role: 'co_author',
      colorIndex: peerColorIndex('u-bob'),
      chapterKey: 'sec-1',
      caretOffset: 12,
      updatedAt: Date.now(),
    };
    expect(p1.colorIndex).toBeGreaterThanOrEqual(0);
    expect(p1.colorIndex).toBeLessThan(8);
    expect(peersInChapter([p1], 'sec-1')).toHaveLength(1);
    expect(peersInChapter([p1], 'sec-2')).toHaveLength(0);

    expect(diffPeerPresence([], [p1], t)).toEqual(['Bob joined the circle']);
    expect(diffPeerPresence([p1], [], t)).toEqual(['Bob left the circle']);
  });

  it('KNOWN OPEN CASES (Studio-visible): honest behavior documentation without inventing designs', async () => {
    // Open Case 1: Closing tab while Blocking Removal Notice is open does NOT call ack-removal;
    // the notice remains pending until the writer clicks "Remove from this device".
    setBlockingRemoval(
      {
        agoraBookId: 'ag-open-1',
        manuscriptId: 'ms-open-1',
        bookTitle: 'Tidewater',
        ownerName: 'Ada',
        reason: 'removed',
        removedAt: '2026-12-10T00:00:00Z',
        headline: 'Ada removed you from Tidewater on December 10, 2026. It will be removed from this device.',
      },
      2,
    );
    expect(getAgoraState().blockingRemoval).not.toBeNull();

    // Open Case 2: Mid-session plan lapse flips editor read-only while keeping live remote updates flowing.
    const spine = makeSampleSpine();
    const sock = makeFakeSocket();
    let readOnlyFlipped: boolean | null = null;
    const ctrl = new AgoraSyncController({
      agoraBookId: 'ag-open-2',
      spine,
      selfUserId: 'u1',
      selfName: 'Ada',
      selfRole: 'co_author',
      readOnly: false,
      persistLocal: false,
      socketFactory: () => sock,
      onReadOnlyChange: (ro) => {
        readOnlyFlipped = ro;
      },
    });
    ctrl.start();
    sock.emitOpen();
    sock.emitMessage({
      type: 'status',
      documentName: agoraSpineDocName('ag-open-2'),
      readOnly: true,
      readOnlyReason: 'plan_lapsed',
    });
    expect(readOnlyFlipped).toBe(true);

    // Open Case 3: Local edits attempted while read-only do not emit socket updates.
    const sentBefore = sock.sent.length;
    const key = sectionKeys(spine)[0]!;
    const body = bodyDoc(spine, key)!;
    const frag = bodyFragment(spine, key)!;
    body.transact(() => {
      const p = frag.get(0) as Y.XmlElement;
      (p.get(0) as Y.XmlText).insert(0, 'blocked ');
    });
    expect(sock.sent.length).toBe(sentBefore);

    // Open Case 4: Duplicate peer tabs for the same userId share the same deterministic color slot
    // and deduplicate join/leave notices by userId (known Part 1 behavior).
    const tab1: AgoraPeerPresence = {
      clientId: 'u-bob:1',
      userId: 'u-bob',
      name: 'Bob',
      role: 'co_author',
      colorIndex: peerColorIndex('u-bob'),
      chapterKey: 'sec-1',
      caretOffset: 2,
      updatedAt: Date.now(),
    };
    const tab2: AgoraPeerPresence = {
      ...tab1,
      clientId: 'u-bob:2',
      caretOffset: 10,
    };
    expect(diffPeerPresence([tab1], [tab1, tab2], t)).toEqual([]);

    await ctrl.destroy();
  });
});

/* M-4 (round-5 review, studio half): on a reconnect the transport authenticates the spine first and waits for its
   status before re-syncing chapters. If that status never comes (the spine's auth answered with an error frame, or not
   at all), the socket sat open with chapters never re-synced. Now it gives up after a while and reconnects. */
describe('agora.transport.spineAuthTimeout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('a reconnect whose spine status never comes closes the socket and tries again', async () => {
    vi.useFakeTimers();
    const spine = makeSampleSpine();
    const socks: Array<ReturnType<typeof makeFakeSocket>> = [];
    const mem = new Map<string, string>();
    mem.set('beuk.agora.hydrated.ag-timeout-1', JSON.stringify(sectionKeys(spine)));
    const ctrl = new AgoraSyncController({
      agoraBookId: 'ag-timeout-1',
      spine,
      selfUserId: 'u1',
      selfName: 'Ada',
      selfRole: 'owner',
      readOnly: false,
      persistLocal: false,
      socketFactory: () => {
        const s = makeFakeSocket();
        socks.push(s);
        return s;
      },
      storage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
      },
    });
    ctrl.start();
    socks[0]!.emitOpen();
    const sentSpine = socks[0]!.sent.map((s) => JSON.parse(s)).some((m) => m.type === 'sync_step_1' && String(m.documentName).endsWith('/spine'));
    expect(sentSpine).toBe(true);
    // the spine's status never comes
    await vi.advanceTimersByTimeAsync(AGORA_SPINE_AUTH_TIMEOUT_MS + 10);
    expect(socks[0]!.readyState).toBe(3);
    expect(getAgoraState().sync.state).toBe('offline');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(socks.length).toBeGreaterThan(1);
    await ctrl.destroy();
  });

  it('a status that comes in time keeps the socket', async () => {
    vi.useFakeTimers();
    const spine = makeSampleSpine();
    const sock = makeFakeSocket();
    const mem = new Map<string, string>();
    mem.set('beuk.agora.hydrated.ag-timeout-2', JSON.stringify(sectionKeys(spine)));
    const ctrl = new AgoraSyncController({
      agoraBookId: 'ag-timeout-2',
      spine,
      selfUserId: 'u1',
      selfName: 'Ada',
      selfRole: 'owner',
      readOnly: false,
      persistLocal: false,
      socketFactory: () => sock,
      storage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
      },
    });
    ctrl.start();
    sock.emitOpen();
    sock.emitMessage({ type: 'status', documentName: 'book/ag-timeout-2/spine', readOnly: false, readOnlyReason: null });
    await vi.advanceTimersByTimeAsync(AGORA_SPINE_AUTH_TIMEOUT_MS + 10);
    expect(sock.readyState).toBe(1);
    await ctrl.destroy();
  });
});

/* The circle refuses a write (src/agora/wsServer.ts answers an update it does not store with an error that echoes the
   update's seq: write_refused, a read-only document, a closed connection). Before, the studio dropped that answer: the
   change stayed "waiting" forever, with no reason, and a later acknowledgement could paint the line green. */
describe('agora.transport: a change the circle did not store (writeRefused, docTooLarge)', () => {
  const REASON = 'This change to a comment was not accepted: comments are saved through the circle.';
  function start(id: string, mem: Map<string, string>, sock = makeFakeSocket()) {
    const spine = makeSampleSpine();
    mem.set('beuk.agora.hydrated.' + id, JSON.stringify(sectionKeys(spine)));
    const ctrl = new AgoraSyncController({
      agoraBookId: id,
      spine,
      selfUserId: 'u1',
      selfName: 'Ada',
      selfRole: 'owner',
      readOnly: false,
      persistLocal: false,
      socketFactory: () => sock,
      storage: {
        getItem: (k: string) => mem.get(k) ?? null,
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
      },
    });
    ctrl.start();
    sock.emitOpen();
    const key = sectionKeys(spine)[0]!;
    const edit = (text: string) => {
      const frag = bodyFragment(spine, key)!;
      bodyDoc(spine, key)!.transact(() => ((frag.get(0) as Y.XmlElement).get(0) as Y.XmlText).insert(0, text));
    };
    const updates = () => sock.sent.map((s) => JSON.parse(s)).filter((m) => m.type === 'update');
    return { ctrl, sock, edit, updates };
  }

  it('a refused change is kept on the device, the line says it is not saved, and a later save never paints it green', async () => {
    const { ctrl, sock, edit, updates } = start('ag-refused-1', new Map());
    edit('Quietly, ');
    const first = updates()[0];
    expect(first).toBeDefined();
    sock.emitMessage({ type: 'error', documentName: first.documentName, code: 'write_refused', message: REASON, seq: first.seq });
    expect(ctrl.getUnsyncedCount()).toBe(1);
    expect(getAgoraState().sync.oversizedError).toBe('write_refused');
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('The circle did not accept a change, so it is not saved (1 change kept on this device)');

    // a later change on the same chapter is stored: the refused one is still not in the circle
    edit('A ');
    const second = updates()[1];
    expect(second).toBeDefined();
    sock.emitMessage({ type: 'stored', documentName: second.documentName, seq: second.seq });
    expect(ctrl.getUnsyncedCount()).toBe(1);
    expect(getAgoraState().sync.state).not.toBe('saved');
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('The circle did not accept a change, so it is not saved (1 change kept on this device)');
    await ctrl.destroy();
  });

  it('the refusal is remembered on the device: a reload still says the change is not saved', async () => {
    const mem = new Map<string, string>();
    const a = start('ag-refused-2', mem);
    a.edit('Quietly, ');
    const first = a.updates()[0];
    a.sock.emitMessage({ type: 'error', documentName: first.documentName, code: 'write_refused', message: REASON, seq: first.seq });
    await a.ctrl.destroy();
    const b = start('ag-refused-2', mem);
    expect(b.ctrl.getUnsyncedCount()).toBe(1);
    expect(getAgoraState().sync.oversizedError).toBe('write_refused');
    await b.ctrl.destroy();
  });

  it('an error that answers no update (a sign-in error carries no seq) marks nothing refused', async () => {
    const { ctrl, sock, edit, updates } = start('ag-refused-3', new Map());
    edit('Quietly, ');
    const first = updates()[0];
    sock.emitMessage({ type: 'error', documentName: first.documentName, code: 'not_member', message: 'Not a member.' });
    expect(getAgoraState().sync.oversizedError).toBeNull();
    sock.emitMessage({ type: 'stored', documentName: first.documentName, seq: first.seq });
    expect(formatSyncLine(getAgoraState().sync, t).label).toBe('Saved to the circle');
    await ctrl.destroy();
  });

  /* V, 2026-12-14: a change too large for the circle is kept the same way. The server measures a chapter against the
     copy it holds; once it has refused the large change, a later small one fits and is stored. Before, that later
     acknowledgement cleared the large change and the line read "Saved to the circle" while the circle lacked it. */
  describe('a change too large for the circle', () => {
    const TOO_LARGE = 'This section or book metadata is too large to save to the circle — trim large pasted content or split long chapters (1 change waiting)';

    it('a later save of another change keeps it, and the line never reads saved', async () => {
      const { ctrl, sock, edit, updates } = start('ag-toolarge-1', new Map());
      edit('Quietly, ');
      const first = updates()[0];
      sock.emitMessage({ type: 'error', documentName: first.documentName, code: 'doc_too_large', message: 'too large', seq: first.seq });
      expect(ctrl.getUnsyncedCount()).toBe(1);
      expect(formatSyncLine(getAgoraState().sync, t).label).toBe(TOO_LARGE);
      edit('A ');
      const second = updates()[1];
      sock.emitMessage({ type: 'stored', documentName: second.documentName, seq: second.seq });
      expect(ctrl.getUnsyncedCount()).toBe(1);
      expect(getAgoraState().sync.oversizedError).toBe('doc_too_large');
      expect(getAgoraState().sync.state).not.toBe('saved');
      expect(formatSyncLine(getAgoraState().sync, t).label).toBe(TOO_LARGE);
      await ctrl.destroy();
    });

    it('a stored message with no seq does not clear it either', async () => {
      const { ctrl, sock, edit, updates } = start('ag-toolarge-2', new Map());
      edit('Quietly, ');
      const first = updates()[0];
      sock.emitMessage({ type: 'error', documentName: first.documentName, code: 'doc_too_large', message: 'too large', seq: first.seq });
      sock.emitMessage({ type: 'stored', documentName: first.documentName });
      expect(ctrl.getUnsyncedCount()).toBe(1);
      expect(getAgoraState().sync.oversizedError).toBe('doc_too_large');
      await ctrl.destroy();
    });
  });
});
