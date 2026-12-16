/* Agora Part 3 (Conversations), the studio's half of assigning a comment (design approved by V 2026-12-16): who may
   assign (the owner and co-authors any comment; an editor or reviewer only their own; a viewer none), who can be
   assigned (a member who can comment: never a viewer), the "Assigned to me" filter (open comments only), the card's
   line, and the request the picker sends. The server keeps the same rules (tests/agora/agora-part3-assign.test.ts). */
import { afterEach, describe, expect, it } from 'vitest';
import en from '../../src/generated/packs/en.json';
import meta from '../../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../../src/i18n/translate';
import { setAgoraFetch, updateAgoraComment } from '../../src/agora/api';
import { assignableMembers, assignedLabel, canAssignComment, commentDoorFilter, filterFeedback, type FeedbackEntry } from '../../src/agora/FeedbackPanel';
import type { AgoraComment, AgoraMember } from '../../src/agora/types';
import { normalizeComments } from '../../src/revision/model';

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const ME = '11111111-2222-4333-8444-555555555555';
const CO = '22222222-2222-4333-8444-555555555555';

const member = (userId: string, name: string, role: AgoraMember['role']): AgoraMember => ({ userId, name, email: `${name.toLowerCase().replace(/ /g, '.')}@example.com`, role, addedAt: '2026-12-16T00:00:00Z' });
const comment = (id: string, over: Partial<AgoraComment> = {}): AgoraComment => ({
  id, body: `Comment ${id}`, category: 'general', anchor: { quote: '', before: '', after: '', offset: 0 }, replies: [],
  resolved: false, resolvedAt: null, createdAt: '2026-12-16T00:00:00Z', updatedAt: '2026-12-16T00:00:00Z', ...over,
} as AgoraComment);
const entry = (c: AgoraComment): FeedbackEntry => ({ comment: c as unknown as FeedbackEntry['comment'], sectionKey: 'k1', sectionIndex: 0, sectionTitle: 'Chapter 1' });

afterEach(() => setAgoraFetch(null));

describe('agora.part3.assign', () => {
  it('who may assign: the owner and co-authors any comment; an editor or reviewer their own; a viewer none', () => {
    for (const role of ['owner', 'co_author'] as const) {
      expect(canAssignComment(role, false), role).toBe(true);
      expect(canAssignComment(role, true), role).toBe(true);
    }
    for (const role of ['editor', 'reviewer'] as const) {
      expect(canAssignComment(role, false), role).toBe(false);
      expect(canAssignComment(role, true), role).toBe(true);
    }
    expect(canAssignComment('viewer', true)).toBe(false);
  });

  it('who can be assigned: every member who can comment, by name; never a viewer', () => {
    const members = [member(ME, 'Zoe Owner', 'owner'), member('v', 'Ann Viewer', 'viewer'), member(CO, 'Bea Co', 'co_author'), member('r', 'Cy Reviewer', 'reviewer')];
    expect(assignableMembers(members).map((m) => m.name)).toEqual(['Bea Co', 'Cy Reviewer', 'Zoe Owner']);
  });

  it('"Assigned to me" lists my open comments only; Open and Resolved stay as they were', () => {
    const list = [
      entry(comment('a', { assignedTo: ME })),
      entry(comment('b', { assignedTo: ME, resolved: true, resolvedAt: '2026-12-16T01:00:00Z' })),
      entry(comment('c', { assignedTo: CO })),
      entry(comment('d')),
    ];
    const ids = (f: Parameters<typeof filterFeedback>[1]) => filterFeedback(list, f, ME).map((e) => e.comment.id);
    expect(ids('mine')).toEqual(['a']);
    expect(ids('open')).toEqual(['a', 'c', 'd']);
    expect(ids('resolved')).toEqual(['b']);
    expect(filterFeedback(list, 'mine', null)).toEqual([]);
  });

  it('the card says whose it is: "Assigned to you" for mine, the name otherwise, nothing when nobody\'s', () => {
    expect(assignedLabel(comment('a', { assignedTo: ME, assignedName: 'Zoe Owner' }), ME, t)).toBe(t('agora.assignedToYou'));
    expect(assignedLabel(comment('a', { assignedTo: CO, assignedName: 'Bea Co' }), ME, t)).toBe(t('agora.assignedTo', { name: 'Bea Co' }));
    expect(assignedLabel(comment('a'), ME, t)).toBeNull();
    expect(t('agora.assignedTo', { name: 'Bea Co' })).toBe('Assigned to Bea Co');
  });

  it('the studio reads a stored assignment and keeps it: the four fields pass the comment reader; junk does not', () => {
    const stored = { id: 'a', body: 'x', anchor: {}, replies: [], resolved: false, createdAt: '', updatedAt: '', assignedTo: CO, assignedName: 'Bea Co', assignedBy: ME, assignedAt: '2026-12-16T10:00:00.000Z' };
    const [c] = normalizeComments([stored]);
    expect(c).toMatchObject({ assignedTo: CO, assignedName: 'Bea Co', assignedBy: ME, assignedAt: '2026-12-16T10:00:00.000Z' });
    const [d] = normalizeComments([{ ...stored, assignedTo: 42, assignedName: '', assignedBy: null, assignedAt: {} }]);
    for (const f of ['assignedTo', 'assignedName', 'assignedBy', 'assignedAt']) expect(f in d!, f).toBe(false);
  });

  it('the comment door: an open comment shows under Open, a resolved one under Resolved; one not (yet) here, nothing', () => {
    const list = [entry(comment('a')), entry(comment('b', { resolved: true, resolvedAt: '2026-12-16T01:00:00Z' }))];
    expect(commentDoorFilter(list, 'a')).toBe('open');
    expect(commentDoorFilter(list, 'b')).toBe('resolved');
    expect(commentDoorFilter(list, 'zzz')).toBeNull();
    expect(commentDoorFilter(list, null)).toBeNull();
  });

  it('the picker sends assignedTo with the chapter key; Nobody sends null', async () => {
    const sent: Rec[] = [];
    setAgoraFetch(async (_url, init) => {
      sent.push(JSON.parse(String((init as RequestInit).body)) as Rec);
      return new Response(JSON.stringify({ comment: comment('a'), sectionKey: 'k1', sectionId: 's1' }), { status: 200 });
    });
    await updateAgoraComment('book-1', 'a', { assignedTo: CO, sectionKey: 'k1' });
    await updateAgoraComment('book-1', 'a', { assignedTo: null, sectionKey: 'k1' });
    expect(sent).toEqual([{ assignedTo: CO, sectionKey: 'k1' }, { assignedTo: null, sectionKey: 'k1' }]);
  });
});
