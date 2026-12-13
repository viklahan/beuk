import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgoraInviteEmail } from '../../src/agora/email.js';

/* The Agora invite says what V approved, word for word (restored 2026-12-12: the round-2 drop had replaced it
   with a headline, a footer and a claim nothing proves, "every keystroke merges cleanly, even offline"). A drop
   that rewrites the invite fails here; a change to this wording is V's call. */

const params = {
  to: 'member@example.test',
  ownerName: 'Ada',
  bookTitle: 'The Lantern Coast',
  role: 'co_author' as const,
  inviteUrl: 'https://beuk.studio/agora/invite/abc',
  expiryDays: 14,
};

test('the invite is V\'s approved wording: subject, one sentence, the button, how long it keeps', () => {
  const m = buildAgoraInviteEmail(params);
  assert.equal(m.subject, 'Ada invited you to write The Lantern Coast with them in Agora');
  assert.equal(
    m.text,
    [
      "Ada asked you into the circle of The Lantern Coast, as a co-author. Let's collaborate and write together.",
      '',
      'Join the circle: https://beuk.studio/agora/invite/abc',
      '',
      'This invitation keeps for 14 days.',
    ].join('\n'),
  );
  assert.match(m.html, /Ada asked you into the circle of The Lantern Coast, as a co-author\. Let&#39;s collaborate and write together\./);
  assert.match(m.html, />\s*Join the circle\s*</);
  assert.match(m.html, /This invitation keeps for 14 days\./);
});

test('the invite carries no headline, no footer and no claim of its own', () => {
  const m = buildAgoraInviteEmail(params);
  for (const s of [m.text, m.html]) {
    assert.doesNotMatch(s, /keystroke|merges cleanly|offline/i);
    assert.doesNotMatch(s, /You.re invited into the circle/);
    assert.doesNotMatch(s, /You received this invitation because/);
  }
});

test('a language with no translation yet sends the approved English, not another text', () => {
  const m = buildAgoraInviteEmail({ ...params, lang: 'fr' });
  assert.equal(m.subject, 'Ada invited you to write The Lantern Coast with them in Agora');
  assert.match(m.text, /^Ada asked you into the circle of The Lantern Coast, as a /);
  assert.match(m.text, /Let's collaborate and write together\./);
});
