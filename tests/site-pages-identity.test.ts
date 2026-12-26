import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { changeConfirmEmail, changeNoticeEmail, signupConfirmEmail } from '../src/account/confirm.js';
import type { AccountOverview } from '../src/account/data.js';
import { accountPage, confirmPage, confirmResultPage, deletedPage, helpSection, signedOutPage } from '../src/account/page.js';
import type { AccountPlan } from '../src/account/plan.js';
import { arcAuthorWaitingEmail } from '../src/arc/emails.js';
import type { Config } from '../src/config.js';
import { INVITE_SUBJECT, inviteEmail, inviteHtml, inviteText } from '../src/email/invite.js';
import { accountFooter, html, link, para, renderEmail } from '../src/email/layout.js';
import { appConnectedEmail, newSignInEmail, recoveryNewEmail, recoveryUsedEmail, twoStepOffEmail, twoStepOnEmail } from '../src/email/security.js';
import { welcomeEmail } from '../src/email/welcome.js';
import type { Guide, HelpContent, HelpError } from '../src/help/content.js';
import { chrome, renderErrorPage, renderErrorsIndex, renderGuide, renderHome, renderNotFound, renderSearchPage, resultsHtml, searchForm, type PageCtx } from '../src/help/render.js';
import type { SearchResult } from '../src/help/search.js';
import type { ShelfStatus } from '../src/help/status.js';
import { legalSitePage, pendingNotice, renderLegalBody, type LegalDoc } from '../src/legal/render.js';
import { consentPage, errorPage, returnPage, signInPage } from '../src/oauth/pages.js';
import { resetEmail } from '../src/routes/account.js';
import { inviteClosedPage, invitePage } from '../src/routes/invite.js';
import type { Course, Lesson, SchoolContent } from '../src/school/content.js';
import { renderCourse, renderLesson, renderSchoolHome, renderSchoolNotFound, schoolPage, type SchoolCtx } from '../src/school/render.js';
import { renderGonePage, renderNotFoundPage as readerNotFound, renderReaderPage, type ReaderPageInput } from '../src/shares/reader.js';
import type { Snapshot } from '../src/shares/render.js';
import { trialEndingMessage } from '../src/trial-mail.js';
import { fillSlots, kofiJarHtml, pageChrome, renderDocPage, renderNotFoundPage, siteFootLinksHtml, siteNavHtml, supportNavHtml } from '../src/warmth/pages.js';
import { testConfig } from './helpers.js';

/* BEUK:l10n-extract — the byte-identity pin for the server pages and emails
   whose English moved into src/i18n/site/*.json (2026-12-03). Every sample
   below renders a page or an email through its own renderer, with fixed
   inputs, and its sha256 must equal tests/fixtures/site-pages-identity.json,
   which was recorded on main b8106c22 BEFORE any page changed. So the
   extraction, and any later change to how those strings are read (a new
   language, a new t()), is proven to leave the English output byte for byte
   as it was.

   The inputs are synthetic on purpose (a made-up Help guide, School course,
   reading copy, legal text): the pin is about the pages' own words and
   markup, so a new guide or course in content/ does not move it. A sample
   whose page you change ON PURPOSE is re-recorded in its own commit:

     BEUK_RECORD_SITE_PAGES=1 node --import tsx --test tests/site-pages-identity.test.ts

   BEUK_DUMP_SITE_PAGES=<dir> also writes each sample's output there, to diff
   a red against a dump taken before the change. */

const FIXTURE = path.join(import.meta.dirname, 'fixtures', 'site-pages-identity.json');
const RECORD = process.env.BEUK_RECORD_SITE_PAGES === '1';
const DUMP = process.env.BEUK_DUMP_SITE_PAGES || '';
/** A stylesheet's or script's ?v= is its own bytes' hash (src/warmth/asset-href.ts): editing the file must not move a page's pin. */
const unversioned = (s: string) => s.replace(/(\.(?:css|js))\?v=[0-9a-f]{10}"/g, '$1"');
const sha = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/* ------------------------------------------------ inputs */

const tmp = mkdtempSync(path.join(os.tmpdir(), 'beuk-identity-'));
/** A config with fixed values only (testConfig's temp dirs never reach a page). */
function cfg(over: Partial<Config> = {}): Config {
  return testConfig({ appBaseUrl: 'https://beuk.example', mailFrom: 'Beuk <hello@beuk.example>', schoolMediaDir: path.join(tmp, 'media'), ...over });
}
const FULL = () => cfg({ supportEmail: 'help@beuk.example', supportName: 'Ada', supportReplyPromise: 'a reply within two working days', kofiUrl: 'https://ko-fi.com/beuk' });
const BARE = () => cfg({ supportEmail: null, supportName: null, supportReplyPromise: null, kofiUrl: null, mailFrom: null });
const NAMED_ONLY = () => cfg({ supportEmail: 'help@beuk.example', supportName: null, supportReplyPromise: null });

function overview(over: Partial<AccountOverview> = {}): AccountOverview {
  return {
    user: { id: 'u1', email: 'writer@beuk.example', createdAt: '2026-10-01T09:30:00.000Z', emailConfirmedAt: '2026-10-02T10:00:00.000Z' },
    pendingEmail: null,
    books: [
      { id: 'b1', title: 'The Salt Road', words: 1, revision: 3, createdAt: '2026-10-03T00:00:00.000Z', updatedAt: '2026-11-04T08:05:00.000Z' },
      { id: 'b 2', title: '', words: 123456, revision: 1, createdAt: '2026-10-05T00:00:00.000Z', updatedAt: '2026-11-05T23:59:00.000Z' },
    ],
    archive: [
      { id: 'x1', manuscriptId: 'b1', format: 'epub', preset: 'kdp', filename: 'salt-road.epub', byteSize: 512, sha256: 'a', createdAt: '2026-11-01T00:00:00.000Z' },
      { id: 'x2', manuscriptId: 'b1', format: 'pdfx', preset: null, filename: 'salt-road.pdf', byteSize: 4096, sha256: 'b', createdAt: '2026-11-02T00:00:00.000Z' },
      { id: 'x3', manuscriptId: null, format: 'odd', preset: null, filename: 'odd.bin', byteSize: 3_500_000, sha256: 'c', createdAt: '2026-11-03T00:00:00.000Z' },
    ],
    shares: { total: 3, active: 2, comments: 5, openComments: 1 },
    streak: { current: 4, todayCovered: true, longest: 12, freezesAvailable: 1, pausedToday: false } as unknown as AccountOverview['streak'],
    ...over,
  };
}
const sub = (over: Partial<AccountPlan['subscription']> = {}): AccountPlan['subscription'] => ({
  status: 'none', granted: false, entitlements: [], label: null, renewsAt: null, cancelAtPeriodEnd: false, graceEndsAt: null, livemode: null, ...over,
});
function plan(over: Partial<AccountPlan> = {}): AccountPlan {
  return {
    billingConfigured: true, mode: 'live', subscription: sub(), trial: null, access: 'trial', priceLabel: '$20 a month',
    hasBillingAccount: false, firstChargeWaits: false, liveSubscriptions: 0, canCancel: true, ...over,
  };
}
const trial = (daysLeft: number) => ({ startedAt: '2026-11-01T00:00:00.000Z', endsAt: '2026-11-22T00:00:00.000Z', active: daysLeft > 0, daysLeft });

const STATUS_WELL: ShelfStatus = {
  checkedAt: '2026-11-28T12:34:00.000Z', db: 'up', queue: { queued: 2, running: 1 }, epubcheck: 'installed',
  selfChecks: { overall: 'pass', at: '2026-11-27T05:00:00.000Z', passed: 500, failed: 0 }, selfChecksUnreadable: false, headline: 'well', gaps: [],
};
const STATUSES: Record<string, ShelfStatus> = {
  well: STATUS_WELL,
  partial: { ...STATUS_WELL, queue: null, epubcheck: 'not-installed', selfChecks: null, headline: 'partial', gaps: ['job queue unreadable', 'EPUBCheck not installed', 'no self-check run yet'] },
  tidy: { ...STATUS_WELL, selfChecks: { overall: 'fail', at: '2026-11-27T05:00:00.000Z', passed: 498, failed: 2 }, headline: 'tidy' },
  down: { ...STATUS_WELL, db: 'down', queue: null, selfChecks: null, headline: 'down', gaps: ['the database did not answer'] },
  unreadable: { ...STATUS_WELL, selfChecks: null, selfChecksUnreadable: true, headline: 'partial', gaps: ['self-check history unreadable'] },
};

function guide(slug: string, over: Partial<Guide> = {}): Guide {
  return {
    slug, title: `Guide ${slug}`, blurb: `What ${slug} is for.`, group: 'write', audience: ['new'], updated: '2026-11-20', readMinutes: 4, related: [], isNew: false,
    lede: [{ html: 'A lede with <b>bold</b>.', text: 'A lede with bold.' }],
    steps: [], explanation: [], troubleshooting: [], panes: [], plainText: '', wordCount: 10, file: `${slug}.md`, ...over,
  };
}
const G1 = guide('cover', {
  isNew: true, related: ['epub', 'nope'],
  steps: [
    { html: 'Open the cover panel.', text: 'Open the cover panel.', tech: null, techHtml: null, pane: 'opf', highlight: ['2', '3'] },
    { html: 'Check the size.', text: 'Check the size.', tech: 'px', techHtml: '1600 × 2560 <code>px</code>', pane: null, highlight: [] },
  ],
  explanation: [{ heading: 'Why & how', blocks: [{ kind: 'p', html: 'A <i>paragraph</i>.', text: 'A paragraph.' }, { kind: 'says', text: 'RSC-005 says "x"' }, { kind: 'ul', items: [{ html: 'One', text: 'One', codes: ['BEUK-E001'], pane: 'opf', highlight: ['1'] }, { html: 'Two', text: 'Two', codes: [], pane: null, highlight: [] }] }] }],
  troubleshooting: [{ heading: 'It still fails', blocks: [{ kind: 'ol', items: [{ html: 'Retry', text: 'Retry', codes: [], pane: null, highlight: [] }] }] }],
  panes: [
    { id: 'opf', label: 'content.opf', caption: 'The package file', source: 'a sample book', lines: ['<package>', '', '</package>'] },
    { id: 'log', label: 'EPUBCheck', caption: 'The report', source: 'a run', lines: ['ERROR(RSC-005)'] },
  ],
});
const G2 = guide('epub', { group: 'ship', title: 'Make an EPUB' });
const G3 = guide('keep', { group: 'keep', title: 'Keep a backup' });
function herr(code: string, over: Partial<HelpError> = {}): HelpError {
  return {
    code, category: 'package', title: `Title of ${code}`, severity: 'error', says: [], cause: `The cause of ${code}.`, steps: ['Do this.', 'Then that.'], guide: 'cover',
    maps: { epubcheck: [], validator: [], http: [], store: [] }, sources: ['https://www.w3.org/publishing/epubcheck/ the docs', 'Beuk source: src/x.ts'], ...over,
  };
}
const ERRS: HelpError[] = [
  herr('BEUK-E001', { says: [{ from: 'epubcheck', code: 'RSC-005', text: 'Error while parsing' }, { from: 'store', text: 'Rejected' }, { from: 'studio', text: 'x' }, { from: 'server', text: 'y' }], maps: { epubcheck: ['RSC-005', 'RSC-006', 'OPF-001'], validator: ['v1'], http: [{ status: 422, route: 'POST /api/epub' }], store: ['KDP'] } }),
  herr('BEUK-E002', { category: 'store', guide: 'missing', severity: 'warning', maps: { epubcheck: [], validator: [], http: [{ status: 413, route: 'PUT /x' }, { status: 429, route: 'GET /y' }], store: [] } }),
  herr('BEUK-E003', { category: 'jobs', maps: { epubcheck: [], validator: [], http: [], store: ['Apple', 'Kobo'] } }),
  herr('BEUK-E004', { category: 'saving', maps: { epubcheck: [], validator: ['v2'], http: [], store: [] } }),
  herr('BEUK-E005', { category: 'sharing', says: [{ from: 'validator', text: 'z' }] }),
  herr('BEUK-E006', { category: 'unknown-cat' }),
];
const HELP: HelpContent = {
  guides: [G1, G2, G3], guideBySlug: new Map([G1, G2, G3].map((g) => [g.slug, g])), errors: ERRS, errorByCode: new Map(ERRS.map((e) => [e.code, e])),
  home: { suggestions: [{ label: 'RSC-005', mono: true }, { label: 'cover too small' }], paths: [{ kicker: 'New here', title: 'Start a book', links: [{ label: 'Import', href: '/help/import' }] }] },
  stamp: 'fixed',
};
const hctx = (config: Config, status: ShelfStatus = STATUS_WELL): PageCtx => ({ config, content: HELP, status });
const hit = (kind: 'error' | 'guide' | 'section', match: 'code' | 'text' | 'similar') => ({
  kind, ref: `${kind}-ref`, title: `A ${kind} & more`, url: `/help/${kind}`, snippet: 'before «hit» after', match, code: kind === 'error' ? 'BEUK-E001' : undefined, matchedCode: 'RSC-005',
});
const RESULT: SearchResult = { q: 'cover <too> small', codes: ['RSC-005'], errors: [hit('error', 'code')], guides: [hit('guide', 'similar')], sections: [hit('section', 'text')], total: 3, trigram: 'pg_trgm', logId: 'log-1' };
const NO_RESULT: SearchResult = { q: 'zzz', codes: [], errors: [], guides: [], sections: [], total: 0, trigram: 'fallback', logId: null };
const EMPTY_Q: SearchResult = { ...NO_RESULT, q: '' };

function lesson(course: string, n: number, over: Partial<Lesson> = {}): Lesson {
  const slug = `lesson-${n}`;
  return {
    course, slug, n, title: `Lesson ${n} title`, blurb: `Lesson ${n} blurb.`, guide: null, setup: null,
    lede: [{ html: 'Lesson <b>lede</b>.', text: 'Lesson lede.' }],
    steps: [{ html: 'Click <b>Import</b>.', text: 'Click Import.', say: 'Click Import.', shots: [] }, { html: 'Type a title.', text: 'Type a "title".', say: 'Type.', shots: [] }],
    takeaway: { html: 'In <i>short</i>.', text: 'In short.' },
    sources: null,
    script: [{ id: 'intro', text: 'Hello & welcome.' }, { id: 'step-1', text: 'Click Import.' }, { id: 'step-2', text: 'Type.' }, { id: 'takeaway', text: 'In short.' }],
    readMinutes: 3, file: `${slug}.md`, ...over,
  };
}
function course(slug: string, over: Partial<Course> = {}, lessons: Lesson[] = [lesson(slug, 1, { guide: 'cover' }), lesson(slug, 2), lesson(slug, 3)]): Course {
  return {
    lang: 'en', slug, title: `Course ${slug}`, blurb: `About ${slug}.`, cover: null, section: 'Start', level: 'beginner', order: 1, stages: ['idea', 'draft'], setup: 'sample',
    lede: [{ html: 'Course <i>lede</i>.', text: 'Course lede.' }], lessons, lessonBySlug: new Map(lessons.map((l) => [l.slug, l])), ...over,
  };
}
const C1 = course('first-book');
const C2 = course('covers', { cover: '/site/school/x.webp', level: null, stages: ['ship'] });
const C3 = course('empty', { level: 'advanced' }, []);
const SCHOOL: SchoolContent = {
  sections: [{ name: 'Start here', blurb: 'The basics.', courses: [C1, C2] }, { name: 'Later', blurb: '', courses: [C3] }],
  courses: [C1, C2, C3], courseBySlug: new Map([C1, C2, C3].map((c) => [c.slug, c])), stamp: 'fixed',
};
/* Lesson 1 of first-book has a full recording (video, audio, shots, cues); lesson 2 audio only, no voice or date. */
function writeMedia(dir: string): void {
  const put = (lessonDir: string, manifest: unknown, files: string[]) => {
    mkdirSync(lessonDir, { recursive: true });
    for (const f of files) writeFileSync(path.join(lessonDir, f), 'x');
    writeFileSync(path.join(lessonDir, 'manifest.json'), JSON.stringify(manifest));
  };
  put(path.join(dir, 'en', 'first-book', 'lesson-1'), {
    video: { file: 'lesson.mp4', seconds: 245 }, audio: { file: 'lesson.mp3', seconds: 61 }, shots: ['s1.webp', null],
    cues: { intro: 0, 'step-1': 12.5, 'step-2': 70, takeaway: 230 }, voice: 'Narrator <A>', recordedAt: '2026-11-30T10:00:00Z', studioBuild: 'abc',
  }, ['lesson.mp4', 'lesson.mp3', 's1.webp']);
  put(path.join(dir, 'en', 'first-book', 'lesson-2'), { audio: { file: 'l2.mp3', seconds: 30 }, shots: [], cues: { 'step-1': 3 } }, ['l2.mp3']);
}
writeMedia(path.join(tmp, 'media'));
const sctx = (config: Config = cfg()): SchoolCtx => ({ config, content: SCHOOL });

const SNAP: Snapshot = {
  v: 1, title: 'The Salt <Road>', subtitle: 'A tide story', author: 'Ada Moss', language: 'en-GB',
  sections: [
    { id: 's1', kind: 'body', type: 'chapter', label: 'One', html: '<p>It began with the tide.</p>' },
    { id: 's2', kind: 'body', type: 'chapter', label: 'Two & three', html: '<p>Then the moon.</p>' },
    { id: 's3', kind: 'body', type: 'chapter', label: 'Four', html: '<p>And the end.</p>' },
  ],
};
const reader = (over: Partial<ReaderPageInput> = {}): string =>
  renderReaderPage({ nonce: 'NONCE', token: 'tok-1', snapshot: SNAP, chapter: 1, allowComments: true, readerNameRequired: false, ...over });

const LEGAL_DOC: LegalDoc = {
  title: 'Privacy',
  updated: '2026-11-20',
  note: 'a note -- with dashes',
  body: [
    '# How Beuk handles your data',
    '',
    '{{whoruns}}',
    '',
    '## Who to ask',
    '',
    'Write to {{contact}}.{{hosting}} Sessions last {{sessiondays}} days; backups every {{backuphours}} hours, {{keepdaily}}/{{keepweekly}}/{{keepmonthly}}. {{unknown}}',
    '',
    '{{jurisdiction}}',
    '',
    '[[if billing]]',
    'Billing is on.',
    '[[end]]',
    '[[if noschedule]]',
    'No schedule.',
    '[[end]]',
    '',
  ].join('\n'),
};
const LEGAL_FULL = () => cfg({ legal: { operatorName: 'Ada Moss', contactEmail: 'legal@beuk.example', jurisdiction: 'Ireland', postalAddress: '1 Quay St, Galway', hostingLocation: 'Germany', effectiveDate: '2026-12-01' } });
const LEGAL_BARE = () => cfg({ supportEmail: null, legal: { operatorName: null, contactEmail: null, jurisdiction: null, postalAddress: null, hostingLocation: null, effectiveDate: null } });

/* ------------------------------------------------ the samples */

type Sample = () => string | Promise<string>;
const email = (m: { subject: string; text: string; html: string }) => `${m.subject}\n----\n${m.text}\n----\n${m.html}`;
const AT = new Date('2026-11-28T12:00:00Z');

function samples(): Record<string, Sample> {
  const s: Record<string, Sample> = {};

  /* src/account/page.ts */
  s['account/signed-out'] = () => signedOutPage(FULL());
  s['account/signed-out-bare'] = () => signedOutPage(BARE());
  s['account/help-section'] = () => helpSection(FULL()) + helpSection(BARE());
  const acct = (name: string, o: Partial<AccountOverview>, p: Partial<AccountPlan>, opts: Parameters<typeof accountPage>[3], c: () => Config = FULL) => {
    s[`account/page/${name}`] = () => accountPage(c(), overview(o), plan(p), opts);
  };
  acct('trial', {}, { trial: trial(5), firstChargeWaits: true }, { emailConfigured: true });
  acct('trial-1-day', {}, { trial: trial(1), priceLabel: null }, { emailConfigured: true, billingReturn: 'success' });
  acct('trial-cancelled-return', {}, { trial: trial(9), mode: 'test' }, { emailConfigured: true, billingReturn: 'cancelled' });
  acct('subscribed', {}, { access: 'subscribed', subscription: sub({ status: 'active', label: 'Beuk <Pro>', renewsAt: '2026-12-20T00:00:00Z' }), hasBillingAccount: true, liveSubscriptions: 1 }, { emailConfigured: true });
  acct('subscribed-trialing-ends', {}, { access: 'subscribed', subscription: sub({ status: 'trialing', renewsAt: '2026-12-20T00:00:00Z', cancelAtPeriodEnd: true }), liveSubscriptions: 1, canCancel: false }, { emailConfigured: true });
  acct('subscribed-no-support-cancel', {}, { access: 'subscribed', subscription: sub({ status: 'active' }), liveSubscriptions: 1, canCancel: false }, { emailConfigured: true }, BARE);
  acct('grace', {}, { access: 'grace', subscription: sub({ status: 'past_due', graceEndsAt: '2026-12-05T00:00:00Z' }), hasBillingAccount: true, liveSubscriptions: 1 }, { emailConfigured: true });
  acct('paused-after-trial', {}, { access: 'paused', trial: trial(0), subscription: sub({ status: 'canceled' }) }, { emailConfigured: true });
  acct('paused-no-trial', {}, { access: 'paused', trial: null, priceLabel: null }, { emailConfigured: true, twoStep: { on: false, since: null, recoveryLeft: 0 } });
  acct('billing-off', {}, { billingConfigured: false, access: 'open', mode: null }, { emailConfigured: true });
  acct('billing-off-status', {}, { billingConfigured: false, access: 'open', subscription: sub({ status: 'active', label: 'Old <plan>' }) }, { emailConfigured: true });
  acct('billing-off-status-nolabel', {}, { billingConfigured: false, access: 'open', subscription: sub({ status: 'past_due' }) }, { emailConfigured: false });
  acct('access-open-billing-on', {}, { access: 'open' }, { emailConfigured: true });
  acct('unconfirmed-pending', { user: { id: 'u1', email: 'w@beuk.example', createdAt: '2026-10-01T00:00:00Z', emailConfirmedAt: null }, pendingEmail: 'new<@>beuk.example' }, { trial: trial(3) }, { emailConfigured: true });
  acct('unconfirmed-mail-off', { user: { id: 'u1', email: 'w@beuk.example', createdAt: '2026-10-01T00:00:00Z', emailConfirmedAt: null } }, { trial: trial(3) }, { emailConfigured: false });
  acct('empty-shelf', { books: [], archive: [], shares: { total: 0, active: 0, comments: 0, openComments: 0 }, streak: { current: 0, todayCovered: false, longest: 0, freezesAvailable: 0, pausedToday: true } as unknown as AccountOverview['streak'] }, { trial: trial(20) }, { emailConfigured: true });
  acct('one-of-each', { shares: { total: 1, active: 1, comments: 1, openComments: 1 }, streak: { current: 1, todayCovered: false, longest: 1, freezesAvailable: 2, pausedToday: false } as unknown as AccountOverview['streak'] }, { trial: trial(20) }, { emailConfigured: true });
  acct('shares-no-comments', { shares: { total: 2, active: 0, comments: 0, openComments: 0 } }, { trial: trial(20) }, { emailConfigured: true });
  acct('twostep-on', {}, { trial: trial(5) }, { emailConfigured: true, twoStep: { on: true, since: '2026-11-10T00:00:00Z', recoveryLeft: 7 } });
  acct('twostep-on-1-left-bare', {}, { trial: trial(5) }, { emailConfigured: true, twoStep: { on: true, since: '2026-11-10T00:00:00Z', recoveryLeft: 1 } }, BARE);
  acct('twostep-paused', {}, { access: 'paused', trial: trial(0) }, { emailConfigured: true, twoStep: { on: false, since: null, recoveryLeft: 0 } });
  s['account/confirm-token'] = () => confirmPage(FULL(), 'tok"<en>');
  s['account/confirm-no-token'] = () => confirmPage(FULL(), null);
  s['account/confirmed-signup'] = () => confirmResultPage(FULL(), { ok: true, purpose: 'signup', email: 'a<b>@beuk.example' });
  s['account/confirmed-change'] = () => confirmResultPage(FULL(), { ok: true, purpose: 'change', email: 'c@beuk.example' });
  for (const reason of ['invalid', 'taken', 'busy'] as const) s[`account/confirm-${reason}`] = () => confirmResultPage(BARE(), { ok: false, reason });
  s['account/deleted'] = () => deletedPage(FULL());
  s['account/deleted-sub-left'] = () => deletedPage(FULL(), { subscriptionLeft: true });
  s['account/deleted-sub-left-bare'] = () => deletedPage(BARE(), { subscriptionLeft: true });

  /* src/email/layout.ts (the account emails' shared layout) */
  s['email/layout/synthetic'] = () =>
    email(renderEmail(FULL(), { subject: 'A <subject> & more', text: ['Line one', '', 'Line two'], html: html`${para('Hello <you>')}${para(link('https://beuk.example/x?a=1&b=2', 'a link'))}`, reason: 'you asked for it <here>' }));
  s['email/layout/no-mail-from'] = () => email(renderEmail(BARE(), { subject: 'S', text: ['T'], html: para('H'), reason: 'R' }));
  s['email/layout/footer'] = () => JSON.stringify([accountFooter(FULL(), 'a reason'), accountFooter(BARE(), 'another')]);
  s['email/signup-confirm'] = () => email(signupConfirmEmail(FULL(), 'https://beuk.example/account/confirm?token=T'));
  s['email/change-confirm'] = () => email(changeConfirmEmail(FULL(), 'https://beuk.example/account/confirm?token=T', 'old@beuk.example'));
  s['email/change-notice'] = () => email(changeNoticeEmail(FULL(), 'new@beuk.example'));
  s['email/reset'] = () => email(resetEmail(FULL(), 'https://beuk.example/reset?token=T'));
  s['email/welcome'] = () => email(welcomeEmail(FULL(), 'https://beuk.example/account/confirm?token=T', { billingOn: true, trial: { active: true, startedAt: '2026-11-01T00:00:00Z', endsAt: '2026-11-22T00:00:00Z', daysLeft: 21 }, priceLabel: '$20' }));
  s['email/security'] = () =>
    [newSignInEmail(FULL(), 'Firefox on Windows', AT), twoStepOnEmail(FULL(), AT), twoStepOffEmail(FULL(), AT), recoveryUsedEmail(FULL(), 3, AT), recoveryNewEmail(FULL(), AT), appConnectedEmail(FULL(), { clientName: 'An <app>', redirectHost: 'app.example.com', scopes: ['beuk:read'] }, AT)]
      .map(email)
      .join('\n====\n');
  s['email/trial-ending'] = () => email(trialEndingMessage(FULL(), 'w@beuk.example', '2026-12-01T12:00:00Z'));
  s['email/arc-author-waiting'] = () => email(arcAuthorWaitingEmail(FULL(), 'The Tide <Clock>', 3)) + email(arcAuthorWaitingEmail(BARE(), 'One', 1));

  /* src/email/invite.ts and src/routes/invite.ts */
  s['invite/html'] = () => inviteHtml(FULL(), 'Myra <M>', 'cid:beuk-logo');
  s['invite/html-note'] = () => inviteHtml(cfg({ appBaseUrl: 'https://beuk.example/' }), 'Myra', '/assets/icon-192.png', '  A note & more\r\nsecond <line>  ');
  s['invite/text'] = () => inviteText(FULL(), 'Myra') + '\n====\n' + inviteText(FULL(), 'Myra', 'A note.');
  s['invite/subject'] = () => INVITE_SUBJECT;
  s['invite/email'] = async () => {
    const m = await inviteEmail(FULL(), '  Marcus Vane ', 'Hi.');
    return `${m.subject}\n${m.text}\n${m.html}\n${m.attachments.map((a) => `${a.filename}:${a.cid}:${a.contentType}`).join(',')}`;
  };
  s['invite/page'] = () => invitePage(FULL(), { me: 'owner@beuk.example', mail: { configured: true, from: 'Beuk <hello@beuk.example>' } });
  s['invite/page-mail-off'] = () => invitePage(BARE(), { me: 'owner@beuk.example', mail: { configured: false, from: null } });
  s['invite/closed'] = () => inviteClosedPage(FULL(), null) + inviteClosedPage(FULL(), 'writer@beuk.example');

  /* src/help/render.ts */
  for (const [name, st] of Object.entries(STATUSES)) s[`help/home/${name}`] = () => renderHome(hctx(FULL(), st));
  s['help/home-bare'] = () => renderHome(hctx(BARE()));
  s['help/home-named-only'] = () => renderHome(hctx(NAMED_ONLY()));
  s['help/guide'] = () => renderGuide(hctx(FULL()), G1);
  s['help/guide-plain'] = () => renderGuide(hctx(BARE()), G2);
  s['help/errors'] = () => renderErrorsIndex(hctx(FULL()));
  for (const e of ERRS) s[`help/error/${e.code}`] = () => renderErrorPage(hctx(e.code === 'BEUK-E002' ? BARE() : FULL()), e);
  s['help/error-named-only'] = () => renderErrorPage(hctx(NAMED_ONLY()), ERRS[0]);
  s['help/search-results'] = () => renderSearchPage(hctx(FULL()), RESULT, null);
  s['help/search-none'] = () => renderSearchPage(hctx(FULL()), NO_RESULT, null);
  s['help/search-none-bare'] = () => renderSearchPage(hctx(BARE()), NO_RESULT, null);
  s['help/search-empty'] = () => renderSearchPage(hctx(FULL()), EMPTY_Q, null);
  s['help/search-limited'] = () => renderSearchPage(hctx(FULL()), { ...EMPTY_Q, q: 'x' }, { retryAfterSec: 12 }) + renderSearchPage(hctx(FULL()), { ...EMPTY_Q, q: 'x' }, { retryAfterSec: 1 });
  s['help/results-fragment'] = () => resultsHtml(hctx(FULL()), RESULT) + resultsHtml(hctx(FULL()), EMPTY_Q);
  s['help/search-form'] = () => searchForm('a "q" <b>', { big: true, autofocus: true }) + searchForm();
  s['help/not-found'] = () => renderNotFound(hctx(FULL()), 'That guide is not on the shelf.');
  s['help/chrome-changelog'] = () => chrome(hctx(FULL()), { title: 'Changelog — Beuk', description: 'What changed in Beuk, newest first.', active: 'changelog', body: '<p>body</p>', wide: true });
  s['help/chrome-roadmap'] = () => chrome(hctx(BARE()), { title: 'Roadmap — Beuk', active: 'roadmap', body: '<p>body</p>' });

  /* src/legal/render.ts */
  for (const page of ['privacy', 'terms'] as const) {
    s[`legal/${page}-full`] = () => legalSitePage(LEGAL_FULL(), page, LEGAL_DOC.title, renderLegalBody(page, LEGAL_DOC, LEGAL_FULL()));
    s[`legal/${page}-bare`] = () => legalSitePage(LEGAL_BARE(), page, 'Terms <of> use', renderLegalBody(page, { ...LEGAL_DOC, note: '', updated: null }, LEGAL_BARE()));
  }
  s['legal/body-dated'] = () => renderLegalBody('terms', LEGAL_DOC, LEGAL_BARE());
  s['legal/pending'] = () => pendingNotice('The governing law') + pendingNotice('A postal address', '');

  /* src/oauth/pages.ts */
  s['oauth/sign-in'] = () => signInPage('Claude <Desktop>');
  s['oauth/consent'] = () => consentPage({ clientName: 'Claude & co', redirectHost: 'claude.ai', email: 'w@beuk.example', scopes: ['beuk:read', 'beuk:write', 'beuk:export', 'beuk:other'], consentToken: 'ct"1' });
  s['oauth/return'] = () => returnPage('https://claude.ai/cb?code=a&state="b"');
  s['oauth/error'] = () => errorPage('this client is not registered with Beuk') + errorPage('a <tagged> & message');

  /* src/school/render.ts */
  s['school/home'] = () => renderSchoolHome(sctx());
  s['school/home-empty'] = () => renderSchoolHome({ config: cfg(), content: { sections: [], courses: [], courseBySlug: new Map(), stamp: 'x' } });
  s['school/course'] = () => renderCourse(sctx(), C1);
  s['school/course-cover'] = () => renderCourse(sctx(), C2);
  s['school/course-empty'] = () => renderCourse(sctx(), C3);
  for (const n of [1, 2, 3]) s[`school/lesson-${n}`] = () => renderLesson(sctx(), C1, C1.lessons[n - 1]);
  s['school/not-found'] = () => renderSchoolNotFound(sctx(), 'There is no lesson at that address.');
  s['school/shell-weekly'] = () => schoolPage(cfg(), { title: 'W', description: 'D', path: '/school/weekly', body: '<p>w</p>', tab: 'weekly', css: ['/a.css'], scripts: ['/a.js'], bodyClass: 'weekly x', data: ' data-x="1"' });
  s['school/shell-bowmarket'] = () => schoolPage(cfg(), { title: 'B', description: 'D', path: '/school/bowmarket', body: '', tab: 'bowmarket' });

  /* src/shares/reader.ts */
  s['reader/open'] = () => reader();
  s['reader/first-chapter-required'] = () => reader({ chapter: 0, readerNameRequired: true });
  s['reader/last-no-comments'] = () => reader({ chapter: 99, allowComments: false });
  s['reader/named'] = () => reader({ recipient: { name: 'Rhea <Fox>', createdAt: '2026-11-03T10:00:00Z' } });
  s['reader/named-long'] = () => reader({ recipient: { name: 'Rhea Fox-Longname of the Very Long Family Name Indeed', createdAt: '2026-01-31T23:00:00Z' } });
  s['reader/empty-book'] = () => reader({ snapshot: { ...SNAP, subtitle: '', author: '', sections: [] } });
  s['reader/gone'] = () => renderGonePage('N', 'revoked') + renderGonePage('N', 'expired');
  s['reader/not-found'] = () => readerNotFound('N');

  /* src/warmth/pages.ts */
  s['warmth/chrome'] = () => pageChrome(FULL(), 'A <title>', '<p>b</p>', { description: 'A "description"' });
  s['warmth/chrome-bare'] = () => pageChrome(BARE(), 'T', '<p>b</p>', { titleSuffix: 'Beuk' });
  s['warmth/not-found'] = () => renderNotFoundPage(FULL());
  s['warmth/not-found-bare'] = () => renderNotFoundPage(BARE());
  s['warmth/doc'] = async () => {
    const f = path.join(tmp, 'doc.md');
    writeFileSync(f, '# Changes & more\n\nA line.\n');
    const g = path.join(tmp, 'doc2.md');
    writeFileSync(g, 'No heading.\n');
    return (await renderDocPage(FULL(), f, 'Fallback')) + (await renderDocPage(BARE(), g, 'Fallback <t>'));
  };
  s['warmth/nav'] = () => [siteNavHtml(), siteNavHtml({ signedIn: true, current: '/account' }), siteNavHtml({ current: '/help' }), siteFootLinksHtml(), supportNavHtml(FULL()), supportNavHtml(BARE()), kofiJarHtml(FULL()), kofiJarHtml(BARE())].join('\n--\n');
  s['warmth/fill-slots'] = () => {
    const page = '<!--BEUK_IF_SUPPORT--><a href="mailto:{{SUPPORT_EMAIL}}">{{SUPPORT_NAME}}</a> {{SUPPORT_REPLY_PROMISE}}<!--/BEUK_IF_SUPPORT--><nav><!--BEUK_SUPPORT_NAV--></nav><!--BEUK_KOFI_JAR--><a href="{{KOFI_URL}}">k</a><!--BEUK_BILLING_GATE--><p><!--BEUK_VERSION--></p>';
    return fillSlots(page, FULL()) + '\n--\n' + fillSlots(page, BARE());
  };

  return s;
}

/* ------------------------------------------------ the pin */

type Pin = Record<string, { sha256: string; bytes: number }>;

test('the server pages and emails render byte for byte as recorded before the extraction', async () => {
  const now: Pin = {};
  for (const [name, render] of Object.entries(samples())) {
    const rendered = await render();
    assert.equal(typeof rendered, 'string', name);
    const out = unversioned(rendered);
    now[name] = { sha256: sha(out), bytes: Buffer.byteLength(out, 'utf8') };
    if (DUMP) {
      const f = path.join(DUMP, `${name}.txt`);
      mkdirSync(path.dirname(f), { recursive: true });
      writeFileSync(f, out);
    }
  }
  if (RECORD) {
    writeFileSync(FIXTURE, JSON.stringify(now, null, 1) + '\n');
    return;
  }
  const pinned = JSON.parse(readFileSync(FIXTURE, 'utf8')) as Pin;
  assert.deepEqual(Object.keys(now).sort(), Object.keys(pinned).sort(), 'the same samples as recorded');
  const moved = Object.keys(pinned).filter((k) => now[k].sha256 !== pinned[k].sha256);
  assert.deepEqual(moved, [], 'these samples no longer render byte for byte as recorded');
  assert.ok(Object.keys(pinned).length > 100, `${Object.keys(pinned).length} samples`);
});
