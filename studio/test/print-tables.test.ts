import 'fake-indexeddb/auto';
import { beforeAll, describe, expect, it } from 'vitest';
import en from '../src/generated/packs/en.json';
import meta from '../src/generated/strings-meta.json';
import { loadClosure, setClosureLang, setClosureT, type Closure } from '../src/closure/index';
import { arriveForExport } from '../src/export/state';
import { exportSafe } from '../src/export/safe';
import { loadPrint, type PrintClosure } from '../src/print/print';
import { translate, type Pack, type PluralForms } from '../src/i18n/translate';
import { installStandIns } from './across-fixture';
import { fixtures } from './fixtures';

/* BEUK:printtables — a printed table's columns keep room for their longest words ("Henrik Lindholm", never
   "Henri / k / Lindh / olm"), what is held never adds up to more than the page, and a table that breaks no word is
   written as before. Widths in a real browser were measured apart (Chromium, the user's 21 books, 2026-12-26). */
type Rec = Record<string, unknown>;
const t = (k: string, p?: Rec) => translate({ packs: { en: en as Pack }, pluralForms: meta.pluralForms as PluralForms }, 'en', k, p);
let c: Closure;
let pc: PrintClosure;

beforeAll(async () => {
  installStandIns();
  c = await loadClosure();
  setClosureT(t);
  setClosureLang('en');
  pc = (await loadPrint())!;
}, 180_000);

/** The printed page's markup (without its stylesheet) of a book whose first chapter is `content`. */
function printed(content: string, over: Rec = {}): string {
  const book = Object.assign(structuredClone(fixtures('all').find((f) => f.name === 'real/lantern-coast-book-one')!.book) as Rec, over);
  const first = (book.sections as Rec[]).find((s) => s.kind === 'body')!;
  first.content = content;
  const st = arriveForExport(c, book) as unknown as Rec;
  exportSafe(c, st as never, book);
  c.setState(st as never);
  pc.setState(st as never);
  const html = String((pc.api as unknown as Record<string, () => unknown>).buildPrintHtml!());
  return html.slice(html.indexOf('<body>'));
}
const table = (html: string) => /<div class="tbl[^"]*"><table>[\s\S]*?<\/table><\/div>/.exec(html)![0];
const firstRow = (html: string) => /<tr>[\s\S]*?<\/tr>/.exec(table(html))![0];
const held = (html: string) => [...firstRow(html).matchAll(/min-width: ([\d.]+)em/g)].map((m) => Number(m[1]));

const LONG = 'Fracture of the left wrist sustained while boarding the steamer at Trieste, with a severe want of sleep in the weeks that followed; carried a pair of engraved brass dividers and the rubbing of one plate.';
const PEOPLE = ['::: table header', '| Officer | Role | Marks on file | Post |', `| Henrik Lindholm | Senior Archivist, whose papers were compromised in the tenth chapter | ${LONG} | VIE-04 |`, `| Bartholomew Featherstonehaugh | Cryptanalyst and courier, with a valid pass | ${LONG} | TRS-07 |`, ':::'].join('\n');

describe("a printed table's columns", () => {
  it('a column of names beside long sentences keeps the width of its longest word', () => {
    const html = printed(PEOPLE);
    const cell = /<th[^>]*>Officer/.exec(firstRow(html))![0];
    expect(Number(/min-width: ([\d.]+)em/.exec(cell)?.[1])).toBeGreaterThan(7); /* "Featherstonehaugh" */
  });
  it('what is held never adds up to more than the page, at the smallest page and the largest type too', () => {
    const wide = ['::: table header', `| ${Array.from({ length: 4 }, (_, i) => `Counterrevolutionary${i}`).join(' | ')} |`, `| ${Array.from({ length: 4 }, () => 'https://www.example.org/catalogue/a-very-long-address-of-one-page').join(' | ')} |`, ':::'].join('\n');
    for (const [over, room] of [[{}, 33], [{ printLargePrint: true }, 20]] as [Rec, number][]) {
      for (const text of [PEOPLE, wide]) {
        const html = printed(text, over);
        expect(held(html).reduce((a, b) => a + b, 0) + 3 * 1.5).toBeLessThan(room);
      }
    }
  });
  it('a header wider than the page may break; it used to push the table past the text', () => {
    const html = printed(['::: table header', '| Counterrevolutionary | Uncharacteristically | Incomprehensibilities | Institutionalization |', '| a river | a road | a field | a hill of stone |', ':::'].join('\n'), { printLargePrint: true });
    expect(firstRow(html)).toMatch(/<th scope="col" style="[^"]*overflow-wrap: anywhere">Counterrevolutionary/);
  });
  it('a table with room for its words is written as before', () => {
    const html = printed(['::: table header', '| Name | Port |', '| Henrik Lindholm | Trieste |', '| Marta | Vienna |', ':::'].join('\n'));
    expect(table(html)).not.toContain('style=');
  });
  it('a table with no room at all is still printed when a cell says "nb"; the search for that class used to take the word for it and never end', () => {
    const figures = Array.from({ length: 12 }, (_, i) => `1,${234 + i},567`).join(' | ');
    const html = printed(['::: table header', `| Edition | ${Array.from({ length: 12 }, (_, i) => `M${i}`).join(' | ')} |`, `| nb | ${figures} |`, `| sv | ${figures} |`, ':::'].join('\n'));
    expect(table(html)).toContain('>nb</td>');
    expect(table(html).match(/567/g)).toHaveLength(24);
  });
  it('the EPUB is left as it was: its page has no width to reckon with', () => {
    printed(PEOPLE);
    const files = (c.api as unknown as Record<string, (p: string) => Rec[]>).epubFiles!('generic');
    const text = files.map((f) => Object.values(f).filter((v) => typeof v === 'string').join('\n')).join('\n');
    expect(text).toContain('Henrik Lindholm');
    expect(text).not.toContain('min-width: ' + held(printed(PEOPLE))[0]);
  });
});

/* BEUK:keepnext — a caption stays on the page of the table or the formula under it: the paragraph right above one carries
   class "keep-next" and break-after: avoid. Read from the text, so nothing new is stored in a book. */
describe('a caption stays with what it names', () => {
  const T = ['::: table header', '| Name | Port |', '| Henrik | Trieste |', ':::'].join('\n');
  const F = ['::: center', 'Δα = Δλ · sin(φ) **(1.1)**', ':::'].join('\n');
  const kept = (html: string) => [...html.matchAll(/<p([^>]*)>((?:(?!<\/p>)[\s\S])*)<\/p>/g)].filter((m) => /\bkeep-next\b/.test(m[1]!)).map((m) => m[2]!.replace(/<[^>]*>/g, ''));
  it('a line all in bold, or a numbered caption, above a table', () => {
    for (const line of ['**List of plates**', '**तालिका 1.१ — अभिलेखीय समन्वय**', 'Table 3. Ports of call', '*Table IV: Ports of call*', '**جدول ۱.۱ — سفری رجسٹر**']) {
      const html = printed(`Some prose first, a sentence.\n\n${line}\n\n${T}\n\nMore prose.`);
      expect(kept(html), line).toEqual([line.replace(/\*/g, '')]);
      expect(html).toMatch(/<p[^>]*style="break-after: avoid; page-break-after: avoid"/);
    }
  });
  it('a numbered caption above a formula', () => {
    expect(kept(printed(`Prose.\n\n**समीकरण 1.1 — Geodetic Azimuth**\n\n${F}\n\nProse.`))).toEqual(['समीकरण 1.1 — Geodetic Azimuth']);
  });
  it('prose above a table, a bold line above prose, a centred line that is no formula: as before', () => {
    expect(kept(printed(`He laid the list on the table.\n\n${T}`))).toEqual([]);
    expect(kept(printed(`**Table 1. Ports**\n\nHe laid the list down.\n\n**Vienna**\n\nIt rained.`))).toEqual([]);
    expect(kept(printed(`**Vienna**\n\n::: center\nThe end of the line\n:::`))).toEqual([]);
  });
});
