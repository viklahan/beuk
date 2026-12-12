import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkLookCss, redactionRules } from '../src/shares/lookCss.js';

/*
 * BEUK:booklook — the check a book's stylesheet passes before a beta reader's
 * browser gets it (src/shares/lookCss.ts). The reader page's CSP is the hard
 * gate; this is the second: nothing that loads from off-site, nothing outside
 * the scope class.
 */

const SCOPE = '.rd-booklook';

test("the book's own rules pass", () => {
  const kept =
    '.rd-booklook{font-size:17px}\n' +
    '.rd-booklook p{text-indent:1.5em;margin:0}\n' +
    '.rd-booklook.lay-wide p, .rd-booklook:lang(ar) p{text-align:right}\n' +
    '.rd-booklook :is(h2, h3){font-variant:small-caps}\n' +
    '.rd-booklook p::before{content:"\\201C {}, url(x)"}\n' +
    '@media (max-width:600px){.rd-booklook p{text-indent:1em}}\n' +
    '@supports (hyphens:auto){.rd-booklook p{hyphens:auto}}\n' +
    '@font-face{font-family:"Literata";src:url("/assets/fonts/literata/x.woff2") format("woff2")}\n' +
    '@font-face{font-family:"Literata";src:url( /assets/fonts/literata/y.woff2 ), url(\'/assets/fonts/literata/z.woff2\')}\n' +
    '.rd-booklook .orn{background:url(data:image/png;base64,AAAA) no-repeat}\n';
  const page = '@page{margin:1in}';
  const pageNested = '@page :first{margin:2in;@top-center{content:"x"}}';
  const r = checkLookCss(page + kept + pageNested, SCOPE);
  assert.deepEqual(r, { ok: true, css: kept });
  // An @page inside @media goes too; nothing else changes.
  const r2 = checkLookCss('@media print{@page{margin:0}.rd-booklook p{color:#000}}', SCOPE);
  assert.deepEqual(r2, { ok: true, css: '@media print{.rd-booklook p{color:#000}}' });
});

test('each of these refuses, and says which', () => {
  const cases: Array<[string, string, string]> = [
    // [name, css, token the why must contain]
    ['@import', '@import url(x);\n.rd-booklook p{color:red}', '@import'],
    ['off-site url', '.rd-booklook p{background:url(https://evil.example/x.woff2)}', 'https://evil.example/x.woff2'],
    ['scheme-relative url', '.rd-booklook p{background:url(//evil.example/x)}', '//evil.example/x'],
    ['javascript url', '.rd-booklook p{background:url(javascript:alert(1))}', 'javascript:alert(1'],
    ['expression(', '.rd-booklook p{width:expression(alert(1))}', 'expression('],
    ['</style', '.rd-booklook p{content:"</style><script>alert(1)</script>"}', '</style'],
    ['unscoped rule', 'body{color:red}', 'body'],
    ['unscoped inside a block', '@media print{p{}}', '"p"'],
    ['font-face data url', '@font-face{src:url(data:font/woff2;base64,AA)}', 'data:font/woff2;base64,AA'],
    ['escape in url(, unquoted', '.rd-booklook p{background:url(/assets/x\\29.png)}', '\\29'],
    ['escape in url(, quoted', '@font-face{src:url("/assets/fonts/\\2e\\2e/x.woff2")}', '\\2e'],
  ];
  for (const [name, css, token] of cases) {
    const r = checkLookCss(css, SCOPE);
    assert.equal(r.ok, false, `${name} should refuse`);
    if (r.ok) continue;
    assert.ok(r.why.includes(token), `${name}: why ${JSON.stringify(r.why)} should contain ${JSON.stringify(token)}`);
  }
});

test('the scope edge holds', () => {
  for (const css of [
    '.rd-booklookalike p{color:red}', // a longer class is not the scope
    '.rd-booklook ~ p{color:red}', // a sibling of the scope is outside it
    '.rd-booklook.x + p{color:red}',
    '.rd-booklook p, body{color:red}', // every selector of the list
    '.rd-booklook p{color:red;.x{color:blue}}', // no nesting
    '@keyframes spin{from{color:red}}', // refused until Task 3 measures the engine
    '.rd-booklook p{background:image-set("https://evil.example/x.png" 1x)}',
    '.rd-booklook p{color:red', // unbalanced
    '.rd-booklook p{content:"open}', // unterminated string
    '/* open .rd-booklook p{}', // unterminated comment
    '.rd-booklook p{} stray', // text that is not a rule
    '.rd-b\\6f oklook p{color:red}', // escapes outside strings
    '.rd-booklook p{background:url(/assets/../x.png)}',
  ]) {
    const r = checkLookCss(css, SCOPE);
    assert.equal(r.ok, false, `should refuse: ${css}`);
  }
  // Comments go (one space each), and the check sees what is served.
  assert.deepEqual(checkLookCss('/* note */.rd-booklook p{color:red}', SCOPE), { ok: true, css: ' .rd-booklook p{color:red}' });
  // A comment cannot splice a function name together: what is served has none.
  const split = checkLookCss('.rd-booklook p{width:expr/**/ession(1)}', SCOPE);
  assert.deepEqual(split, { ok: true, css: '.rd-booklook p{width:expr ession(1)}' });
});

test('a selector may lead with exactly [dir="rtl"] or [dir="ltr"] before the scope', () => {
  // The engine writes `[dir="rtl"] <scope> .bd-spread` (a book's direction set on an ancestor).
  for (const css of [
    '[dir="rtl"] .rd-booklook .bd-spread{mask-image:linear-gradient(to left, #000 0%, rgba(0,0,0,0) 36%)}',
    '[dir="ltr"] .rd-booklook p{text-align:left}',
    '[dir="rtl"] .rd-booklook .bd-spread, .rd-booklook [dir="rtl"] .bd-spread{color:red}',
  ]) {
    const r = checkLookCss(css, SCOPE);
    assert.equal(r.ok, true, `should pass: ${css} (${r.ok ? '' : r.why})`);
  }
  for (const css of [
    '[dir=rtl] .rd-booklook p{color:red}', // unquoted value
    '[dir="rtl"].rd-booklook p{color:red}', // no space: not an ancestor
    '[lang="ar"] .rd-booklook p{color:red}', // only dir
    '[dir="rtl"] body{color:red}', // the scope must follow
    '[dir="rtl"] [dir="rtl"] .rd-booklook p{color:red}', // exactly one
    '[dir="rtl"] ~ .rd-booklook p{color:red}', // no combinator before the scope
    '[dir="rtl"] form{color:red}',
  ]) {
    const r = checkLookCss(css, SCOPE);
    assert.equal(r.ok, false, `should refuse: ${css}`);
  }
});

test('a removed comment cannot make a new one', () => {
  // `/` + `/**/` + `*` once became `/*` in the output: the check read the
  // following `"` as a string, the browser read a comment and then live rules.
  const probe = '.rd-booklook p{a://**/*"*/}body{color:red;background:url(https://evil.example/x)}.rd-booklook q{b:"}';
  const r = checkLookCss(probe, SCOPE);
  assert.ok(!r.ok || !r.css.includes('/*'), `served ${JSON.stringify(r.ok && r.css)}`);
  // A comment is a token separator: it leaves one space behind.
  assert.deepEqual(checkLookCss('.rd-booklook/**/p{color:red}', SCOPE), { ok: true, css: '.rd-booklook p{color:red}' });
});

test('a quote inside an unquoted url( in a selector is not a string', () => {
  // The browser reads `url(x"` as a bad url swallowing to the next `)`; the
  // check once read the quote as a string and missed a live `body` rule.
  const probe = '.rd-booklook url(x"){}body{color:red;background:url(https://evil.example/x)}.rd-booklook p{"){}';
  const r = checkLookCss(probe, SCOPE);
  assert.equal(r.ok, false, `served ${JSON.stringify(r.ok && r.css)}`);
  // Functions in a selector only as pseudo-classes.
  for (const css of ['.rd-booklook URL(x){}', '.rd-booklook p:lang(ar) foo(x){}', '.rd-booklook (x){}']) {
    assert.equal(checkLookCss(css, SCOPE).ok, false, `should refuse: ${css}`);
  }
  assert.equal(checkLookCss('.rd-booklook p:not(.x):nth-child(2n+1){color:red}', SCOPE).ok, true);
});

test('</style is checked on the text that is served', () => {
  for (const css of ['.rd-booklook </sty/**/le><p>{}', '.rd-booklook p{a:</sty/**/le>}', '.rd-booklook p{a:<b}']) {
    const r = checkLookCss(css, SCOPE);
    assert.equal(r.ok, false, `should refuse: ${css} (served ${JSON.stringify(r.ok && r.css)})`);
    if (!r.ok) assert.ok(r.why.includes('<'), `why ${JSON.stringify(r.why)} should name the "<"`);
  }
  // `>` as a combinator still passes.
  assert.equal(checkLookCss('.rd-booklook .texts > .tx:first-child{margin-top:0}', SCOPE).ok, true);
});

test('redaction widths become scoped rules', () => {
  assert.equal(
    redactionRules([150, 50, 150], '.rd-booklook'),
    '.rd-booklook .rw-50{width:0.5em}\n.rd-booklook .rw-150{width:1.5em}',
  );
  assert.equal(redactionRules([], '.rd-booklook'), '');
  // What it makes passes the check.
  const rules = redactionRules([7, 1234], SCOPE);
  assert.deepEqual(checkLookCss(rules, SCOPE), { ok: true, css: rules });
});
