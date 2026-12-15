/* M-7 (V's ruling, 2026-12-14): a circle member who deleted their Beuk account keeps their name on their comments and
   replies, shown with "deactivated" next to it. The server names those authors (GET .../comments,
   deactivatedAuthorIds); the stored authorId and authorName are never rewritten. */
import { afterEach, describe, expect, it } from 'vitest';
import en from '../../src/generated/packs/en.json';
import meta from '../../src/generated/strings-meta.json';
import { translate, type Pack, type PluralForms } from '../../src/i18n/translate';
import { setAgoraFetch } from '../../src/agora/api';
import { authorLabel, fetchDeactivatedAuthors } from '../../src/agora/FeedbackPanel';

type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
const GONE = '7d1e8a40-1c2b-4c3d-8e9f-0a1b2c3d4e5f';
const HERE = '11111111-2222-4333-8444-555555555555';

afterEach(() => setAgoraFetch(null));

describe('agora.deactivated', () => {
  it('a deleted account\'s name is shown with "deactivated"; a live one as it is', () => {
    const gone = new Set([GONE]);
    expect(authorLabel('Mara Jones', GONE, gone, t)).toBe('Mara Jones · deactivated');
    expect(authorLabel('Sam Lee', HERE, gone, t)).toBe('Sam Lee');
    expect(authorLabel('Mara Jones', GONE.toUpperCase(), gone, t)).toBe('Mara Jones · deactivated');
    expect(authorLabel('Sam Lee', undefined, gone, t)).toBe('Sam Lee');
  });

  it('the set comes from the server\'s comments list, and a failed request marks nobody', async () => {
    setAgoraFetch(async () => new Response(JSON.stringify({ comments: [], deactivatedAuthorIds: [GONE] }), { status: 200 }));
    expect([...(await fetchDeactivatedAuthors('book-1'))]).toEqual([GONE]);
    setAgoraFetch(async () => new Response('{"error":"nope"}', { status: 500 }));
    expect([...(await fetchDeactivatedAuthors('book-1'))]).toEqual([]);
  });
});
