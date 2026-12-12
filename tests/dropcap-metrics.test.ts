/* BEUK:dropcapheight — the metrics the drop cap is sized from are the shipped font files' own, read again here:
   client/index.html's DROPCAP_METRICS must equal what tools/fonts/dropcap-metrics.mjs reads from
   client/assets/fonts (head, hhea, OS/2), every face a book can wear must have a row, and an uploaded face's own
   bytes are read to the same numbers. The size itself (dropcapSize, src/book/css/bookCss.ts) is held to its geometry:
   the cap's height runs from line 1's capitals to line N's baseline, its baseline sits on line N's, its box ends just
   inside line N; and composeBookCss writes it into the one drop cap rule. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { composeBookCss, dropcapSize, type BookCssInput, type DropcapFaceMetrics } from '../src/book/css/bookCss.js';
// @ts-expect-error — a plain .mjs tool, no types
import { dropcapTable, bookFamilies } from '../tools/fonts/dropcap-metrics.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(path.join(ROOT, 'client', 'index.html'), 'utf8');
type Row = { b: number[]; d: number[] };

function block(): string {
  const a = html.indexOf('const DROPCAP_METRICS = {');
  const z = html.indexOf('/* ==== /BEUK:dropcapheight ==== */');
  assert.ok(a > 0 && z > a, 'the BEUK:dropcapheight block');
  return html.slice(a, z);
}
const shipped = (): Record<string, Row> => {
  const b = block();
  const text = b.slice(b.indexOf('{'), b.indexOf('};') + 1);
  return new Function('return ' + text)() as Record<string, Row>;
};
/* the page block's functions, with the two helpers it calls from the page given as the page has them */
function fns(uploaded: Record<string, unknown> = {}) {
  const make = new Function('bodyFaceOf', 'uploadedFontByFamily', block() + '\nreturn { dropcapFacesOf, dropcapSfntMetrics, DROPCAP_METRICS };');
  return make((f: string) => f, (f: string) => uploaded[f] ?? null) as {
    dropcapFacesOf: (t: Record<string, unknown>) => { body: DropcapFaceMetrics | null; cap: DropcapFaceMetrics | null };
    dropcapSfntMetrics: (f: unknown) => number[] | null;
    DROPCAP_METRICS: Record<string, Row>;
  };
}

test('DROPCAP_METRICS is what the shipped font files say, for every face a book can wear', () => {
  const { table, notes } = dropcapTable() as { table: Record<string, Row>; notes: string[] };
  assert.deepEqual(notes, [], 'every face read, every vertical metric agreeing across tables');
  const rows = shipped();
  const want = Object.fromEntries(Object.entries(table).map(([f, r]) => [f, { b: r.b, d: r.d }]));
  assert.deepEqual(rows, want);
  const fam = bookFamilies() as { body: string[]; head: string[]; display: string[] };
  for (const f of new Set([...fam.body, ...fam.head, ...fam.display])) assert.ok(rows[f], `a row for ${f}`);
});

test('an uploaded face is read from its own bytes to the numbers its file holds', () => {
  const buf = readFileSync(path.join(ROOT, 'client', 'assets', 'fonts', 'pinyonscript', 'Pinyon_Script-normal-400.ttf'));
  const f = fns();
  const got = f.dropcapSfntMetrics({ id: 'up1', family: 'Mine', data: buf.toString('base64') });
  assert.ok(got);
  const want = f.DROPCAP_METRICS['Pinyon Script'].b;
  got!.forEach((x, i) => assert.ok(Math.abs(x - want[i]!) < 1e-3, `metric ${i}: ${x} against the woff2's ${want[i]}`));
  assert.equal(f.dropcapSfntMetrics({ id: 'up2', family: 'Broken', data: 'AAAA' }), null);
});

test('the size spans N lines: cap height from line 1 capitals to line N baseline, baseline on line N, box inside line N', () => {
  const f = fns();
  for (const [body, head] of [['EB Garamond', 'Libre Baskerville'], ['Newsreader', 'Montserrat'], ['Cormorant Garamond', 'Cinzel'], ['Source Sans 3', 'Inter']])
    for (const N of [2, 3, 4])
      for (const L of [1.5, 1.6, 1.75]) {
        const faces = f.dropcapFacesOf({ bodyFont: body, headFont: head });
        const css = dropcapSize(N, L, false, faces.body, faces.cap)!;
        const F = parseFloat(/font-size: ([\d.]+)em/.exec(css)![1]!), lh = parseFloat(/line-height: ([\d.-]+);/.exec(css)![1]!), mb = parseFloat(/margin: 0 0 ([\d.-]+)em 0/.exec(css)![1]!);
        const [ab, db, cb] = f.DROPCAP_METRICS[body]!.b, [ac, dc, cc] = f.DROPCAP_METRICS[head]!.d;
        const base1 = L / 2 + (ab! - db!) / 2;
        const capBase = (lh * F) / 2 + ((ac! - dc!) * F) / 2;
        assert.ok(Math.abs(capBase - ((N - 1) * L + base1)) < 0.002, `${body}/${head} N${N} L${L}: the cap's baseline on line ${N}'s`);
        assert.ok(Math.abs(cc! * F - ((N - 1) * L + cb!)) < 0.002, 'its cap height reaches line 1\'s capitals');
        const box = lh * F + mb * F;
        assert.ok(box > (N - 1) * L && box < N * L, `its box ends inside line ${N} (${box.toFixed(3)} of ${(N * L).toFixed(3)})`);
      }
});

/* composeBookCss with the representative input tests/book-css.test.ts uses, and the faces handed in */
const input = (o: Partial<BookCssInput> = {}): BookCssInput => ({
  scope: '', theme: { fontSize: 17, paraMode: 'indent', indentDepth: '1.5em', justify: true, hyphens: true, dropDepth: 3 },
  sections: [{ content: 'Plain prose.' }], boxSetVolumes: undefined,
  bodyFf: "'EB Garamond', Georgia, serif", headFf: "'Libre Baskerville', Georgia, serif", leading: 1.55, rtl: false,
  wholePlate: false, noBackdrops: false, insertCardLook: '', marginInks: [], chapterTitleEm: { base: 1.85, small: 1.45, editorial: 2.05 },
  marginColumn: [], headerRules: [], fineTuneRules: [], displayRules: [], colourRules: [], ...o,
});
const dropLines = (o: Partial<BookCssInput> = {}) => composeBookCss(input(o)).split('\n').filter((l) => /\.dropcap \{ float/.test(l));

test('the stylesheet\'s one drop cap rule carries the size; right to left it floats right, its space on the left', () => {
  const faces = fns().dropcapFacesOf({ bodyFont: 'EB Garamond', headFont: 'Libre Baskerville' });
  const size = dropcapSize(3, 1.55, false, faces.body, faces.cap)!;
  assert.deepEqual(dropLines({ dropcapFaces: faces }), [".dropcap { float: left; font-family: 'Libre Baskerville', Georgia, serif; font-weight: 600; " + size + ' }']);
  const rtl = dropLines({ dropcapFaces: faces, rtl: true });
  assert.equal(rtl.length, 1);
  assert.match(rtl[0]!, /^\.dropcap \{ float: right; .* padding: 0 0 0 [\d.]+em; \}$/);
  assert.match(dropLines({ dropcapFaces: faces, scope: '.fc-page' })[0]!, /^\.fc-page \.dropcap \{ float: left; /);
});

test('a face with no metrics keeps the rule as it was (mirrored right to left); so does no faces handed in', () => {
  const was = ".dropcap { float: left; font-family: 'Libre Baskerville', Georgia, serif; font-weight: 600; font-size: 2.76em; line-height: 0.82; padding: 0.06em 0.14em 0 0; }";
  const faces = fns().dropcapFacesOf({ bodyFont: 'Unknown Face', headFont: 'Libre Baskerville' });
  assert.equal(faces.body, null);
  assert.equal(dropcapSize(3, 1.55, false, faces.body, faces.cap), null);
  assert.deepEqual(dropLines({ dropcapFaces: faces }), [was]);
  assert.deepEqual(dropLines(), [was]);
  assert.deepEqual(dropLines({ dropcapFaces: null, rtl: true }), [".dropcap { float: right; font-family: 'Libre Baskerville', Georgia, serif; font-weight: 600; font-size: 2.76em; line-height: 0.82; padding: 0.06em 0 0 0.14em; }"]);
});
