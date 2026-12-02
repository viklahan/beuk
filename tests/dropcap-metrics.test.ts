/* BEUK:dropcapheight — the metrics the drop cap is sized from are the shipped font files' own, read again here:
   client/index.html's DROPCAP_METRICS must equal what tools/fonts/dropcap-metrics.mjs reads from
   client/assets/fonts (head, hhea, OS/2), every face a book can wear must have a row, and an uploaded face's own
   bytes are read to the same numbers. The size itself (dropcapSize) is held to its geometry: the cap's height runs
   from line 1's capitals to line N's baseline, its baseline sits on line N's, its box ends just inside line N. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
/* the block's functions, with the two helpers it calls from the page given as the page has them */
function fns(uploaded: Record<string, unknown> = {}) {
  const make = new Function('bodyFaceOf', 'uploadedFontByFamily', block() + '\nreturn { dropcapSize, dropcapRule, dropcapSfntMetrics, DROPCAP_METRICS };');
  return make((f: string) => f, (f: string) => uploaded[f] ?? null) as {
    dropcapSize: (t: Record<string, unknown>, lh: number, rtl: boolean) => string | null;
    dropcapRule: (S: string, t: Record<string, unknown>, headFf: string, lh: number, rtl: boolean) => string;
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
        const css = f.dropcapSize({ dropDepth: N, bodyFont: body, headFont: head }, L, false)!;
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

test('right to left: the cap floats right, its space on the left; a face with no metrics keeps the rule as it was', () => {
  const f = fns();
  const rtl = f.dropcapRule('', { dropDepth: 3, bodyFont: 'EB Garamond', headFont: 'Libre Baskerville' }, 'X', 1.55, true);
  assert.match(rtl, /^\.dropcap \{ float: right; .* padding: 0 0 0 [\d.]+em; \}$/);
  assert.equal(f.dropcapRule('', { dropDepth: 3, bodyFont: 'Unknown Face', headFont: 'Libre Baskerville' }, 'X', 1.55, false),
    '.dropcap { float: left; font-family: X; font-weight: 600; font-size: 2.7600000000000002em; line-height: 0.82; padding: 0.06em 0.14em 0 0; }');
});
