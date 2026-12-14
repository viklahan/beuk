// @vitest-environment jsdom
/**
 * Agora Round 5 — Studio 2.0 unit test suite.
 *
 * Covers:
 * - Reviewer role read-only prose enforcement + commenting permission (owner/co_author/reviewer vs viewer/lapsed)
 * - @mention query extraction and active circle member filtering
 * - Whole-book & per-chapter feedback collection from Yjs spine (including server wire anchor format + attribution)
 * - Local-only Follow mode state and auto-clear when followed peer leaves
 * - Agora-mode interception of `openCommentComposer` (never opens direct-Yjs solo composer)
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as Y from 'yjs';
import { importBook, sectionByKey, sectionKeys, writeNoteField } from '@book/editor/index.js';
import {
  canAgoraComment,
  collectBookFeedback,
  extractAtMentionQuery,
  filterMentionMembers,
  getAgoraState,
  isAgoraEditorReadOnly,
  registerAgoraActions,
  resetAgoraState,
  setActiveAgoraBook,
  setAgoraPeers,
  setFollowingPeerId,
  stopFollowingPeer,
  type AgoraBookDetails,
  type AgoraMember,
  type AgoraPeerPresence,
} from '../../src/agora/index';
import { closeCommentComposer, getEditorialUi, openCommentComposer } from '../../src/revision/state';

function makeBookDetails(overrides: Partial<AgoraBookDetails> = {}): AgoraBookDetails {
  const members: AgoraMember[] = overrides.members ?? [
    {
      userId: 'u-owner',
      email: 'owner@example.com',
      name: 'Alice Owner',
      role: 'owner',
      addedAt: '2026-12-01T00:00:00.000Z',
    },
    {
      userId: 'u-co',
      email: 'bob@example.com',
      name: 'Bob CoAuthor',
      role: 'co_author',
      addedAt: '2026-12-01T00:01:00.000Z',
    },
    {
      userId: 'u-rev',
      email: 'carol@example.com',
      name: 'Carol Reviewer',
      role: 'reviewer',
      addedAt: '2026-12-01T00:02:00.000Z',
    },
    {
      userId: 'u-view',
      email: 'dave@example.com',
      name: 'Dave Viewer',
      role: 'viewer',
      addedAt: '2026-12-01T00:03:00.000Z',
    },
  ];
  return {
    agoraBookId: 'book-r5-1',
    manuscriptId: 'ms-r5-1',
    ownerId: 'u-owner',
    title: 'Round 5 Novel',
    role: 'co_author',
    readOnly: false,
    readOnlyReason: null,
    readOnlyMessage: null,
    paid: true,
    accessState: 'subscribed',
    members,
    invites: [],
    maxMembers: 25,
    ...overrides,
  };
}

describe('Agora Round 5 — Studio 2.0', () => {
  beforeEach(() => {
    resetAgoraState();
    registerAgoraActions(null);
    closeCommentComposer();
  });

  afterEach(() => {
    resetAgoraState();
    registerAgoraActions(null);
    closeCommentComposer();
  });

  it('R5-Studio-1: reviewer cannot edit chapter prose but CAN comment; viewer and lapsed members cannot comment', () => {
    setActiveAgoraBook(makeBookDetails({ role: 'owner', readOnly: false, readOnlyReason: null }));
    expect(isAgoraEditorReadOnly()).toBe(false);
    expect(canAgoraComment()).toBe(true);

    setActiveAgoraBook(makeBookDetails({ role: 'co_author', readOnly: false, readOnlyReason: null }));
    expect(isAgoraEditorReadOnly()).toBe(false);
    expect(canAgoraComment()).toBe(true);

    setActiveAgoraBook(makeBookDetails({ role: 'reviewer', readOnly: true, readOnlyReason: 'reviewer' }));
    expect(isAgoraEditorReadOnly()).toBe(true);
    expect(canAgoraComment()).toBe(true);

    setActiveAgoraBook(makeBookDetails({ role: 'viewer', readOnly: true, readOnlyReason: 'viewer' }));
    expect(isAgoraEditorReadOnly()).toBe(true);
    expect(canAgoraComment()).toBe(false);

    setActiveAgoraBook(
      makeBookDetails({ role: 'reviewer', readOnly: true, readOnlyReason: 'plan_lapsed', paid: false }),
    );
    expect(isAgoraEditorReadOnly()).toBe(true);
    expect(canAgoraComment()).toBe(false);
  });

  it('R5-Studio-2: @mention query extraction ignores email addresses and filters strictly active circle members', () => {
    expect(extractAtMentionQuery('Hello @car', 10)).toEqual({ start: 6, end: 10, query: 'car' });
    expect(extractAtMentionQuery('@', 1)).toEqual({ start: 0, end: 1, query: '' });
    expect(extractAtMentionQuery('Email alice@example.com please', 23)).toBeNull();
    expect(extractAtMentionQuery('Look at @Alice Owner next', 21)).toBeNull();

    const members = makeBookDetails().members;
    const matched = filterMentionMembers(members, 'car', ['u-owner']);
    expect(matched.map((m) => m.userId)).toEqual(['u-rev']);

    const noAlready = filterMentionMembers(members, '', ['u-owner']);
    expect(noAlready.some((m) => m.userId === 'u-owner')).toBe(false);
    expect(noAlready.length).toBe(3);

    // Enforces maxMentions cap
    expect(filterMentionMembers(members, '', ['u-1', 'u-2'], 2)).toEqual([]);
  });

  it('R5-Studio-3: collectBookFeedback gathers chapter & whole-book comments with server anchors and author attribution', () => {
    const spine = new Y.Doc();
    importBook(
      {
        meta: { title: 'Test Book' },
        sections: [
          { id: 'sec-1', title: 'Chapter One', content: 'First chapter text.' },
          { id: 'sec-2', title: 'Chapter Two', content: 'Second chapter text.' },
        ],
      },
      spine,
    );
    const keys = sectionKeys(spine);
    const map1 = sectionByKey(spine, keys[0]!) as Y.Map<unknown>;
    const map2 = sectionByKey(spine, keys[1]!) as Y.Map<unknown>;

    // Write server-wire anchor format ({ offset, before, after, quote }) into chapter 1
    writeNoteField(spine, map1, 'comments', undefined, [
      {
        id: 'cmt-1',
        authorId: 'u-rev',
        authorName: 'Carol Reviewer',
        category: 'prose',
        body: 'Tighten this opening sentence @Bob CoAuthor.',
        mentions: ['u-co'],
        resolved: false,
        anchor: { offset: 0, quote: 'First chapter', before: '', after: ' text.' },
        replies: [
          {
            id: 'rep-1',
            authorId: 'u-co',
            authorName: 'Bob CoAuthor',
            body: 'Good catch!',
            mentions: [],
            createdAt: '2026-12-12T10:05:00.000Z',
          },
        ],
        createdAt: '2026-12-12T10:00:00.000Z',
        updatedAt: '2026-12-12T10:05:00.000Z',
      },
    ]);

    // Write a second comment into chapter 2
    writeNoteField(spine, map2, 'comments', undefined, [
      {
        id: 'cmt-2',
        authorId: 'u-owner',
        authorName: 'Alice Owner',
        category: 'continuity',
        body: 'Check timeline here.',
        mentions: [],
        resolved: true,
        anchor: { offset: 7, quote: 'chapter', before: 'Second ', after: ' text.' },
        replies: [],
        createdAt: '2026-12-12T11:00:00.000Z',
        updatedAt: '2026-12-12T11:00:00.000Z',
      },
    ]);

    const all = collectBookFeedback(spine, 'Untitled');
    expect(all.length).toBe(2);
    expect(all[0]!.sectionKey).toBe(keys[0]);
    expect(all[0]!.sectionTitle).toBe('Chapter One');
    expect(all[0]!.comment.authorName).toBe('Carol Reviewer');
    expect(all[0]!.comment.anchor.start).toBe(0);
    expect(all[0]!.comment.anchor.end).toBe('First chapter'.length);
    expect(all[0]!.comment.anchor.suffix).toBe(' text.');
    expect(all[0]!.comment.replies[0]?.authorName).toBe('Bob CoAuthor');

    expect(all[1]!.sectionKey).toBe(keys[1]);
    expect(all[1]!.sectionTitle).toBe('Chapter Two');
    expect(all[1]!.comment.resolved).toBe(true);
    expect(all[1]!.comment.anchor.start).toBe(7);

    spine.destroy();
  });

  it('R5-Studio-4: follow mode is local state and auto-clears when the followed peer disconnects', () => {
    const peerA: AgoraPeerPresence = {
      clientId: '101',
      userId: 'u-co',
      name: 'Bob CoAuthor',
      role: 'co_author',
      colorIndex: 0,
      updatedAt: 0,
      chapterKey: 'sec-1',
      caretOffset: 12,
    };
    const peerB: AgoraPeerPresence = {
      clientId: '102',
      userId: 'u-rev',
      name: 'Carol Reviewer',
      role: 'reviewer',
      colorIndex: 1,
      updatedAt: 0,
      chapterKey: 'sec-2',
      caretOffset: 4,
    };

    setAgoraPeers([peerA, peerB]);
    setFollowingPeerId('u-co');
    expect(getAgoraState().followingPeerId).toBe('u-co');

    // Peer A moves — follow persists
    setAgoraPeers([{ ...peerA, caretOffset: 48 }, peerB]);
    expect(getAgoraState().followingPeerId).toBe('u-co');

    // Peer A leaves — follow auto-clears
    setAgoraPeers([peerB]);
    expect(getAgoraState().followingPeerId).toBeNull();

    // Explicit stop clears follow immediately
    setFollowingPeerId('u-rev');
    expect(getAgoraState().followingPeerId).toBe('u-rev');
    stopFollowingPeer();
    expect(getAgoraState().followingPeerId).toBeNull();
  });

  it('R5-Studio-5: openCommentComposer routes to Agora Feedback panel in Agora mode and preserves solo composer in solo mode', () => {
    const openFeedback = vi.fn();
    registerAgoraActions({
      saveShelfFirst: async () => ({ ok: false, error: 'noop' }),
      refreshStatus: async () => {},
      openDrawer: () => {},
      openFeedback,
      jumpToPeer: () => {},
      toggleFollowPeer: () => {},
    });

    // Solo mode: opens local editorial composer as before
    setActiveAgoraBook(null);
    openCommentComposer({ start: 0, end: 5, quote: 'Hello', prefix: '', suffix: '' });
    expect(getEditorialUi().composer?.quote).toBe('Hello');
    expect(openFeedback).not.toHaveBeenCalled();

    closeCommentComposer();

    // Agora mode: routes strictly to Feedback panel, never opens local Yjs composer
    setActiveAgoraBook(makeBookDetails({ role: 'co_author' }));
    openCommentComposer({ start: 0, end: 5, quote: 'Hello', prefix: '', suffix: '' });
    expect(getEditorialUi().composer).toBeNull();
    expect(openFeedback).toHaveBeenCalledWith('chapter');
  });
});
