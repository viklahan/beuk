import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  renderBadFormPage,
  renderClaimPage,
  renderClosedPage,
  renderCodePage,
  renderCopyGonePage,
  renderCopyPage,
  renderMailActionPage,
  renderMailDonePage,
  renderMailGonePage,
  renderMailUnavailablePage,
  renderUnknownPage,
  renderWaitingPage,
} from '../src/arc/pages.js';
import { ARC_LANGS, arcDir, type ArcLang } from '../src/arc/strings.js';

/*
 * The ARC reader pages in the site's house style (2026-11-28): the look
 * changed, nothing else. These are pure renders; tests/arc-claim.test.ts
 * and tests/arc-reader.test.ts keep the routes, headers and behaviour.
 */

const root = path.resolve(import.meta.dirname, '..');
const NONCE = 'bm9uY2UtdGVzdA==';

function view(lang: ArcLang, approval = false) {
  return {
    campaign: { approval_mode: approval ? 'approval' : 'instant', launch_date: '2027-02-14' },
    title: 'The Salt Road',
    author: 'Ada Moss',
    lang,
    blurb: 'A tide story.\n\nIt ends at sea.',
    hasCover: true,
  } as unknown as Parameters<typeof renderClaimPage>[0];
}
const short = { title: 'The Salt Road', author: 'Ada Moss', lang: 'en' as ArcLang };

/** Every page the reader can be shown, in one language. */
function allPages(lang: ArcLang): [string, string][] {
  const v = { ...short, lang };
  return [
    ['claim', renderClaimPage(view(lang), { nonce: NONCE, signup: 'sig' })],
    ['claim (approval, refused)', renderClaimPage(view(lang, true), { nonce: NONCE, signup: 'sig', error: 'bad-email', values: { name: 'S', email: 's@' } })],
    ['code', renderCodePage(v, { nonce: NONCE, signup: 'sig', ref: 'ref', email: 'sarah@example.com' })],
    ['waiting', renderWaitingPage(v, { nonce: NONCE, name: 'Sarah' })],
    ['closed', renderClosedPage(v, { nonce: NONCE })],
    ['copy', renderCopyPage({ ...v, name: 'Sarah' }, { nonce: NONCE, token: 'tok' })],
    ['copy gone', renderCopyGonePage(v, { nonce: NONCE })],
    ['not me', renderMailActionPage(v, { nonce: NONCE, mailToken: 'mt', action: 'not-me' })],
    ['stop done', renderMailDonePage({ ...v, copyOpen: true }, { nonce: NONCE, action: 'stop' })],
    ['unavailable', renderMailUnavailablePage(v, { nonce: NONCE, action: 'stop' })],
    ['mail gone', renderMailGonePage({ nonce: NONCE })],
    ['bad form', renderBadFormPage({ nonce: NONCE })],
    ['unknown', renderUnknownPage({ nonce: NONCE, lang })],
  ];
}

test('the reader pages wear the site\'s look through stylesheets the reader CSP allows, and no style attribute', () => {
  for (const [name, page] of allPages('en')) {
    // 'self' styles and fonts (readerHeaders: style-src 'self' 'nonce-…', font-src 'self').
    assert.ok(page.includes('<link rel="stylesheet" href="/assets/fonts/fonts-site.css" />'), `${name}: the site's faces`);
    assert.ok(page.includes('<link rel="stylesheet" href="/site/site.css" />'), `${name}: the site's tokens`);
    assert.doesNotMatch(page, /warmth\.css/, `${name}: off the warmth sheet`);
    assert.equal(page.match(/<style\b[^>]*>/g)?.length, 1, `${name}: one <style>`);
    assert.ok(page.includes(`<style nonce="${NONCE}">`), `${name}: under the nonce`);
    // A style="" attribute is not covered by a nonce: the CSP would drop it.
    assert.doesNotMatch(page, /\sstyle="/, `${name}: no style attribute`);
    for (const m of page.matchAll(/<script\b([^>]*)>/g)) assert.ok(m[1].includes(`nonce="${NONCE}"`), `${name}: every script under the nonce`);
    // Every stylesheet it links is a file of this origin.
    for (const m of page.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)) assert.ok(existsSync(path.join(root, 'client', m[1])), `${name}: ${m[1]}`);
    // Still unlisted; the Beuk mark is not a link; the footer is Privacy and Terms only.
    assert.match(page, /<meta name="robots" content="noindex, nofollow" \/>/, name);
    assert.ok(page.includes('<p class="arc-brand"><svg class="mark"'), `${name}: the mark, as a picture, not a link`);
    assert.match(page, /<footer class="arc-foot"><p class="foot-links"><a href="\/privacy" rel="noreferrer">Privacy<\/a> · <a href="\/terms" rel="noreferrer">Terms<\/a><\/p><\/footer>/, name);
  }
});

test('the forms are exactly as they were: fields, names, actions and the honeypot', () => {
  const [, claim] = allPages('en')[0];
  assert.match(claim, /<form method="post" action="\/arc\/sig" autocomplete="on">/);
  for (const f of [
    '<input type="text" id="arcName" name="name" maxlength="60" required autocomplete="name" value="" />',
    '<input type="email" id="arcEmail" name="email" maxlength="254" required autocomplete="email" value="" />',
    '<input type="hidden" id="arcTz" name="tz" value="" />',
    '<div class="hp" aria-hidden="true"><label for="arcWebsite">Leave this empty</label><input type="text" id="arcWebsite" name="website" tabindex="-1" autocomplete="off" /></div>',
    '<button type="submit">Get my copy</button>',
  ])
    assert.ok(claim.includes(f), f);
  const approval = allPages('en')[1][1];
  assert.ok(approval.includes('<input type="url" id="arcProfile" name="profile" maxlength="300" required inputmode="url" value="" />'));
  const code = allPages('en')[2][1];
  assert.ok(code.includes('<form method="post" action="/arc/sig/check" autocomplete="off">'));
  assert.ok(code.includes('<input type="text" class="code" id="arcCode" name="code" inputmode="numeric" pattern="[0-9 ]{6,9}" maxlength="9" required autocomplete="one-time-code" />'));
  const copy = allPages('en')[5][1];
  const hrefs = [...copy.matchAll(/<a\s[^>]*href="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(hrefs, ['/arc/r/tok/epub', '/read/tok', '/privacy', '/terms'], 'the device copy first, the browser second');
  const notMe = allPages('en')[7][1];
  assert.ok(notMe.includes('<form method="post" action="/arc/m/mt/not-me">') && notMe.includes('<input type="hidden" name="confirm" value="1" />'));
});

test('the book line leads each page that has a book; every language keeps its direction', () => {
  for (const lang of ARC_LANGS) {
    for (const [name, page] of allPages(lang)) {
      const dir = name === 'mail gone' || name === 'bad form' ? 'ltr' : arcDir(lang);
      const want = name === 'mail gone' || name === 'bad form' ? 'en' : lang;
      assert.match(page, new RegExp(`<html lang="${want}" dir="${dir}">`), `${lang} ${name}`);
      // The claim page's heading is the book line itself; the pages with no book have none.
      const hasBook = !['claim', 'claim (approval, refused)', 'mail gone', 'bad form', 'unknown'].includes(name);
      const book = page.indexOf('<p class="book">');
      assert.equal(book !== -1, hasBook, `${lang} ${name}: a book line only where there is a book`);
      if (hasBook) assert.ok(book < page.indexOf('<h1>'), `${lang} ${name}: the book line above the heading`);
    }
  }
});

// Found while drawing the Arabic preview (2026-11-28): on main the claim
// page's honeypot sat at left:-10000px, which in a right-to-left page widens
// the scrollable area by 10,000px (a 10,390px-wide screenshot at 390px).
test('nothing on the reader pages is pushed off the page by a physical offset (it would widen a right-to-left page)', () => {
  const [, claim] = allPages('ar')[0];
  const css = /<style nonce="[^"]+">([\s\S]*?)<\/style>/.exec(claim)?.[1] ?? '';
  assert.ok(css.length > 0);
  assert.doesNotMatch(css, /(?:left|right)\s*:\s*-\d/, 'no negative left/right offset');
  assert.match(css, /\.arc \.hp\{position:absolute;[^}]*clip-path:inset\(50%\)/, 'the honeypot is clipped in place');
});
