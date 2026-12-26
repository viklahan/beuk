// @vitest-environment node
/* BEUK:indicheads (2026-12-25) — chapters, appendices and named pages in the languages of India, read by the rules that
   read "Chapter 2", "Appendix B" and "Preface". Measured on Valhalla's 22 languages: "प्रकरण २" on a line of its own over the
   chapter's heading stayed as the last words of the chapter before it, a text file of "अध्याय १: …" came in as one chapter,
   and the preface, the appendices, the bibliography and the index were numbered chapters. And the other half of it: the
   words are ordinary words too (प्रकरण is a matter, a case), so a sentence that begins with one stays a sentence.
   Every text here is made up for the test; the labels are those of the 22 languages' own books (Valhalla). */
import { beforeAll, describe, expect, it } from 'vitest';
import { sectionName } from '../src/book/outlineRows';
import { CLEAR, docx, english, epub, figures, importFile, odt, oh, op, rtfDoc, rtfH, rtfP, setupImport, wp, written, type Got, type Sec } from './import-given';

beforeAll(async () => { await setupImport('import-indic-headings', ['parseManuscript', 'chapterOpeningHtml', 'sectionLabel', 'epubFiles', 'sectionToMarkdown']); }, 180_000);

const EN = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const MR = 'त्या दिवशी सकाळी नदीवर धुके होते आणि गावातले लोक अजून जागे झाले नव्हते, म्हणून तो एकटाच घाटावर उभा होता.';
const HI = 'उस दिन सुबह नदी पर कोहरा था और गाँव के लोग अभी जागे नहीं थे, इसलिए वह घाट पर अकेला खड़ा था।';
const shape = (g: Got) => written(g).map((s: Sec) => [s.kind + ':' + s.type, s.number || '', s.title]);
const text = (g: Got) => g.secs.map((s) => s.content || '').join('\n\n');
const md = (lines: string[]) => importFile('book.md', null, lines.join('\n\n'));
const txt = (lines: string[]) => importFile('book.txt', null, lines.join('\n\n'));
type P = [string, boolean?];
const h2 = (t: string) => wp(t, true).replace('Heading1', 'Heading2');
const word = async (ps: P[]) => importFile('book.docx', await docx(ps.map(([t, h]) => wp(t, h)).join('')), '');

/* (Hindi's and Marathi's Valhalla books open on "प्रारंभिक पृष्ठ", "front pages", which names no page, as "Front Matter" names
   none: left to the title page in every language, so a page's name stands here in its place.)
   language: [chapter 1, 2, 3 as the books label them, appendix, front page, bibliography, index, a word to make titles of] */
const LABELS: Record<string, [string, string, string, string, string, string, string, string]> = {
  as: ['অধ্যায় ১', 'অধ্যায় ২', 'অধ্যায় ৩', 'পৰিশিষ্ট ক', 'আৰম্ভণি', 'গ্ৰন্থপঞ্জী', 'সূচী', 'নদী'],
  bn: ['অধ্যায় ১', 'অধ্যায় ২', 'অধ্যায় ৩', 'পরিশিষ্ট ক', 'প্রারম্ভিকা', 'গ্রন্থপঞ্জি', 'নির্দেশিকা', 'নদী'],
  brx: ['अध्याय १', 'अध्याय २', 'अध्याय ३', 'दाजाबदेर क', 'सिगां बाथ्रा', 'बिजाब फारिलाइ', 'दिन्थिफारि', 'दैमा'],
  doi: ['अध्याय १', 'अध्याय २', 'अध्याय ३', 'परिशिष्ट क', 'भूमिका', 'संदर्भ सूची', 'अनुक्रमणिका', 'नदी'],
  gu: ['પ્રકરણ ૧', 'પ્રકરણ ૨', 'પ્રકરણ ૩', 'પરિશિષ્ટ અ', 'પ્રસ્તાવના', 'સંદર્ભસૂચિ', 'અનુક્રમણિકા', 'નદી'],
  hi: ['अध्याय १', 'अध्याय २', 'अध्याय ३', 'परिशिष्ट क', 'प्रस्तावना', 'संदर्भ ग्रंथसूची', 'अनुक्रमणिका', 'नदी'],
  kn: ['ಅಧ್ಯಾಯ ೧', 'ಅಧ್ಯಾಯ ೨', 'ಅಧ್ಯಾಯ ೩', 'ಅನುಬಂಧ ಅ', 'ಮುನ್ನುಡಿ', 'ಗ್ರಂಥಸೂಚಿ', 'ಅನುಕ್ರಮಣಿಕೆ', 'ನದಿ'],
  kok: ['अध्याय १', 'अध्याय २', 'अध्याय ३', 'परिशिश्ट क', 'प्रस्तावना', 'संदर्भसूची', 'सूची', 'न्हंय'],
  ks: ['باب ۱', 'باب ۲', 'باب ۳', 'ضمیمہ الف', 'ابتدائیہ', 'کتابیات', 'اشاریہ', 'دٔریاو ہٕنٛز کتھ تہٕ لوٗکھ'],
  mai: ['अध्याय १', 'अध्याय २', 'अध्याय ३', 'परिशिष्ट क', 'प्रस्तावना', 'सन्दर्भग्रन्थसूची', 'अनुक्रमणिका', 'नदी'],
  ml: ['അധ്യായം 1', 'അധ്യായം 2', 'അധ്യായം 3', 'അനുബന്ധം എ', 'ആമുഖം', 'ഗ്രന്ഥസൂചി', 'സൂചിക', 'നദി'],
  mni: ['ꯄꯟꯗꯨꯞ ꯱', 'ꯄꯟꯗꯨꯞ ꯲', 'ꯄꯟꯗꯨꯞ ꯳', 'ꯇꯤꯟꯁꯤꯟ ꯀ', 'ꯍꯧꯔꯛꯄ', 'ꯂꯥꯏꯔꯤꯛ ꯄꯔꯤꯡ', 'ꯏꯟꯗꯦꯛꯁ', 'ꯇꯨꯔꯦꯜ'],
  mr: ['प्रकरण १', 'प्रकरण २', 'प्रकरण ३', 'परिशिष्ट अ', 'मनोगत', 'संदर्भसूची', 'सूची', 'नदी'],
  ne: ['अध्याय १', 'अध्याय २', 'अध्याय ३', 'परिशिष्ट क', 'भूमिका', 'सन्दर्भग्रन्थसूची', 'अनुक्रमणिका', 'नदी'],
  or: ['ଅଧ୍ୟାୟ ୧', 'ଅଧ୍ୟାୟ ୨', 'ଅଧ୍ୟାୟ ୩', 'ପରିଶିଷ୍ଟ କ', 'ମୁଖବନ୍ଧ', 'ଗ୍ରନ୍ଥସୂଚୀ', 'ନିର୍ଘଣ୍ଟ', 'ନଦୀ'],
  pa: ['ਅਧਿਆਇ ੧', 'ਅਧਿਆਇ ੨', 'ਅਧਿਆਇ ੩', 'ਅੰਤਿਕਾ ੳ', 'ਭੂਮਿਕਾ', 'ਪੁਸਤਕ ਸੂਚੀ', 'ਤਤਕਰਾ', 'ਨਦੀ'],
  sa: ['अध्यायः १', 'अध्यायः २', 'अध्यायः ३', 'परिशिष्टम् क', 'प्राक्कथनम्', 'सन्दर्भग्रन्थसूची', 'अनुक्रमणिका', 'नदी'],
  sat: ['ᱦᱟᱹᱴᱤᱧ ᱑', 'ᱦᱟᱹᱴᱤᱧ ᱒', 'ᱦᱟᱹᱴᱤᱧ ᱓', 'ᱡᱚᱲᱟᱣ ᱠ', 'ᱩᱯᱨᱩᱢ', 'ᱯᱩᱛᱷᱤ ᱛᱟᱹᱞᱠᱟᱹ', 'ᱥᱩᱪᱤ', 'ᱜᱟᱰᱟ'],
  sd: ['باب ۱', 'باب ۲', 'باب ۳', 'ضميمو الف', 'مھاڳ', 'ڪتابيات', 'اشاريو', 'سنڌو درياھ جي ڪھاڻي'],
  ta: ['அத்தியாயம் 1', 'அத்தியாயம் 2', 'அத்தியாயம் 3', 'பிற்சேர்க்கை அ', 'முன்னுரை', 'துணைநூற் பட்டியல்', 'பொருளடக்கச் சுட்டி', 'நதி'],
  te: ['అధ్యాయం ౧', 'అధ్యాయం ౨', 'అధ్యాయం ౩', 'అనుబంధం అ', 'ముందుమాట', 'గ్రంథసూచి', 'సూచిక', 'నది'],
  ur: ['باب ۱', 'باب ۲', 'باب ۳', 'ضمیمہ الف', 'ابتدائیہ', 'کتابیات', 'اشاریہ', 'دریا کے کنارے کی کہانی'],
};
const numberOf = (label: string) => label.split(' ')[1]!;

describe('a label on a line of its own over the title set as a heading, in each of the 22 languages', () => {
  for (const [lang, [c1, c2, c3, app, front, bib, idx, w]] of Object.entries(LABELS)) {
    const list: [string, string, string][] = [[front, w + ' 11', 'front:preface'], [c1, w + ' 12', 'body'], [c2, w + ' 13', 'body'], [c3, w + ' 14', 'body'], [app, w + ' 15', 'back:appendix'], [bib, w + ' 16', 'back:appendix'], [idx, w + ' 17', 'back:appendix']];
    const want = list.map(([label, title, kind]) => (kind === 'body' ? ['body:chapter', numberOf(label), title] : [kind, '', label + ' ' + title]));
    it(lang + ': Word, chapters numbered as the writer numbered them, pages kept as pages, no line left over, no word lost', async () => {
      const g = await word(list.flatMap(([label, title]): P[] => [[label], [title, true], [w + ' ' + w + ' ' + EN]]));
      expect(shape(g)).toEqual(want);
      for (const [label] of list) expect(text(g)).not.toContain(label);
      expect(figures(g)).toEqual(CLEAR);
    }, 120_000);
    it(lang + ': the same book as a plain text file of "label: title" lines', async () => {
      const g = await txt([c1, c2, c3].flatMap((label, i) => [label + ': ' + w + ' 1' + i, w + ' ' + EN]));
      expect(shape(g)).toEqual([c1, c2, c3].map((label, i) => ['body:chapter', numberOf(label), w + ' 1' + i]));
      expect(figures(g)).toEqual(CLEAR);
    }, 120_000);
  }
});

/* 2026-12-26, found by a Kannada novel: "ಅನುಬಂಧ" with a sub-heading right under it took the sub-heading for its name, and
   what it took was the import's own placeholder for it. The title read "ಅನುಬಂಧ SUB9" and the sub-heading was gone. An
   English "Appendix A" had done the same since before the languages of India were read. */
const WITH_ENGLISH = Object.assign({ en: ['Chapter 1', 'Chapter 2', 'Chapter 3', 'Appendix A', 'Preface', 'Bibliography', 'Index', 'River'] }, LABELS) as typeof LABELS;
describe('a page whose first line is a sub-heading or a scene break keeps its own name, in English and each of the 22 languages', () => {
  const PLACEHOLDER = /[\ue000-\uf8ff]|\b(?:SUB|SCENE|IMG|TABLE)\d+\b/;
  for (const [lang, [c1, c2, , app, front, bib, idx, w]] of Object.entries(WITH_ENGLISH)) {
    const bare = app.split(' ')[0]!;
    const pages: [string, string][] = [[front, w + ' 21'], [c1 + ': ' + w + ' 1', w + ' 22'], [c2 + ': ' + w + ' 2', w + ' 23'], [app, w + ' 24'], [bare, w + ' 25'], [bib, w + ' 26'], [idx, w + ' 27']];
    const check = (g: Got) => {
      for (const s of g.secs) expect(s.title + ' ' + (s.subtitle || '')).not.toMatch(PLACEHOLDER);
      expect(text(g)).not.toMatch(PLACEHOLDER);
      const secs = written(g);
      for (const [name, sub] of pages) {
        const at = secs.filter((s) => (s.content || '').split('\n').some((l) => l.replace(/^#+\s/, '') === sub && l.startsWith('#')));
        expect(at.length, name + ' keeps the sub-heading ' + sub).toBe(1);
        expect(at[0]!.title).not.toContain(sub);
      }
      expect(secs.map((s) => s.title)).toContain(bare);
      expect(figures(g)).toEqual(CLEAR);
    };
    it(lang + ': Word', async () => { check(await importFile('book.docx', await docx(pages.map(([t, sub]) => wp(t, true) + h2(sub) + wp(w + ' ' + EN)).join('')), '')); }, 120_000);
    it(lang + ': Markdown', async () => { check(await md(pages.flatMap(([t, sub]) => ['# ' + t, '## ' + sub, w + ' ' + EN]))); }, 120_000);
    it(lang + ': a scene break first', async () => {
      const g = await md(pages.flatMap(([t]) => ['# ' + t, '* * *', w + ' ' + EN]));
      for (const s of g.secs) expect(s.title + ' ' + (s.content || '')).not.toMatch(PLACEHOLDER);
      expect(written(g).map((s) => s.title)).toContain(bare);
    }, 120_000);
  }
});

/* The other old fault, asked for by the owner: the preface came in as Chapter 1, and then Chapter 1 began again. */
describe('a preface before the first chapter is the preface, and there is one Chapter 1, in English and each of the 22 languages', () => {
  for (const [lang, [c1, c2, c3, , front, , , w]] of Object.entries(WITH_ENGLISH)) {
    const body = w + ' ' + EN, titled = [c1, c2, c3].map((c, i) => c + ': ' + w + ' 1' + i), plainTitles = [1, 2, 3].map((i) => w + ' 1' + i);
    const books: [string, string[], string[]][] = [
      ['number and title', titled, [c1, c2, c3].map(numberOf)],
      ['number alone', [c1, c2, c3], [c1, c2, c3].map(numberOf)],
      ['title alone', plainTitles, ['1', '2', '3']],
    ];
    for (const [what, heads, numbers] of books) it(lang + ': ' + what, async () => {
      const rows: P[] = [front, ...heads].flatMap((t): P[] => [[t, true], [body], [body]]);
      const got: [string, Got][] = [
        ['Word', await word(rows)],
        ['OpenDocument', await importFile('b.odt', await odt(rows.map(([t, h]) => (h ? oh(t) : op(t))).join('')), '')],
        ['Markdown', await md(rows.map(([t, h]) => (h ? '# ' : '') + t))],
        ['EPUB', await importFile('b.epub', await epub([front, ...heads].map((t) => ({ title: t, body: '<h1>' + t + '</h1><p>' + body + '</p><p>' + body + '</p>' }))), '')],
      ];
      for (const [format, g] of got) {
        const secs = written(g);
        expect([format, secs[0]!.kind, secs[0]!.type, secs[0]!.title, secs[0]!.number || '']).toEqual([format, 'front', 'preface', front, '']);
        expect([format, ...secs.slice(1).map((s) => s.kind + ':' + s.type + ' ' + s.number)]).toEqual([format, ...numbers.map((n) => 'body:chapter ' + n)]);
        expect([format, figures(g)]).toEqual([format, CLEAR]);
      }
    }, 120_000);
  }
});

describe('the ways a chapter is labelled', () => {
  const two = (a: string, b: string) => [a, MR, b, MR];
  const cases: [string, string, string, string[][]][] = [
    ['a heading "# label: title"', '# प्रकरण १: धुके', '# प्रकरण २: घाट', [['१', 'धुके'], ['२', 'घाट']]],
    ['a dash', '# अध्याय १ — धुके', '# अध्याय २ - घाट', [['१', 'धुके'], ['२', 'घाट']]],
    ['a stop', '# अध्याय १. धुके', '# अध्याय २. घाट', [['१', 'धुके'], ['२', 'घाट']]],
    ['Latin digits', '# प्रकरण 1: धुके', '# प्रकरण 2: घाट', [['1', 'धुके'], ['2', 'घाट']]],
    ['a hyphen in the label', '# प्रकरण-१: धुके', '# प्रकरण-२: घाट', [['१', 'धुके'], ['२', 'घाट']]],
    ['no mark at all, the numbers counting up', '# अध्याय १ धुके', '# अध्याय २ घाट', [['१', 'धुके'], ['२', 'घाट']]],
    ['number words after the label', '# प्रकरण एक: धुके', '# प्रकरण दोन: घाट', [['एक', 'धुके'], ['दोन', 'घाट']]],
    /* a number written before its word is kept with it (2026-12-26): the book printed "Chapter पहिले" */
    ['ordinals before the label', '# पहिले प्रकरण: धुके', '# दुसरे प्रकरण: घाट', [['पहिले प्रकरण', 'धुके'], ['दुसरे प्रकरण', 'घाट']]],
    ['Bengali ordinals', '# প্রথম অধ্যায়: নদী', '# দ্বিতীয় অধ্যায়: ঘাট', [['প্রথম অধ্যায়', 'নদী'], ['দ্বিতীয় অধ্যায়', 'ঘাট']]],
    ['Malayalam ordinals', '# ഒന്നാം അധ്യായം: നദി', '# രണ്ടാം അധ്യായം: കടവ്', [['ഒന്നാം അധ്യായം', 'നദി'], ['രണ്ടാം അധ്യായം', 'കടവ്']]],
    ['Tamil ordinals', '# முதல் அத்தியாயம்: நதி', '# இரண்டாம் அத்தியாயம்: கரை', [['முதல் அத்தியாயம்', 'நதி'], ['இரண்டாம் அத்தியாயம்', 'கரை']]],
    ['Urdu words', '# پہلا باب: دریا کے پار', '# دوسرا باب: گھاٹ', [['پہلا باب', 'دریا کے پار'], ['دوسرا باب', 'گھاٹ']]],
    ["Beuk's own export brought back", '## Chapter १: धुके', '## Chapter २: घाट', [['१', 'धुके'], ['२', 'घाट']]],
  ];
  for (const [what, a, b, want] of cases) it(what, async () => {
    const g = await md(two(a, b));
    expect(shape(g)).toEqual(want.map(([n, title]) => ['body:chapter', n, title]));
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('a label alone is the chapter\'s name and stands once, as "Chapter One" does', async () => {
    const g = await txt(['अध्याय १', HI, 'अध्याय २', HI]);
    expect(shape(g)).toEqual([['body:chapter', '१', 'अध्याय १'], ['body:chapter', '२', 'अध्याय २']]);
    expect(figures(g)).toEqual(CLEAR);
    const one = written(g)[0]!;
    expect(sectionName(one, english)).toBe('अध्याय १');
    expect(g.api.sectionLabel!(one)).toBe('अध्याय १');
    expect(String(g.api.chapterOpeningHtml!(one, '', true))).not.toContain('chapter-number');
  }, 120_000);

  it('the same from OpenDocument, RTF and an EPUB', async () => {
    const rows: P[] = [['प्रकरण १'], ['धुके', true], [MR], ['प्रकरण २'], ['घाट', true], [MR]];
    const want = [['body:chapter', '१', 'धुके'], ['body:chapter', '२', 'घाट']];
    const o = await importFile('b.odt', await odt(rows.map(([t, h]) => (h ? oh(t) : op(t))).join('')), '');
    expect(shape(o)).toEqual(want); expect(figures(o)).toEqual(CLEAR);
    const r = rtfDoc(rows.map(([t, h]) => (h ? rtfH(t) : rtfP(t))).join(''));
    const rt = await importFile('b.rtf', new TextEncoder().encode(r), r);
    expect(shape(rt)).toEqual(want); expect(figures(rt)).toEqual(CLEAR);
    const e = await importFile('b.epub', await epub([1, 2].map((k) => ({ title: 'x', body: '<p>' + rows[k * 3 - 3]![0] + '</p><h1>' + rows[k * 3 - 2]![0] + '</h1><p>' + MR + '</p>' }))), '');
    expect(shape(e)).toEqual(want); expect(figures(e)).toEqual(CLEAR);
  }, 120_000);

  it('Heading 2 chapters under Heading 1 Parts stay chapters, and the Parts are Parts', async () => {
    const g = await md(['# भाग १: उगम', '## प्रकरण १: धुके', MR, '## प्रकरण २: घाट', MR, '# भाग २: संगम', '## प्रकरण ३: पूर', MR]);
    expect(shape(g)).toEqual([['body:part', '१', 'उगम'], ['body:chapter', '१', 'धुके'], ['body:chapter', '२', 'घाट'], ['body:part', '२', 'संगम'], ['body:chapter', '३', 'पूर']]);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);

  it('a list of contents before the chapters is set aside and said so, as an English one is', async () => {
    const g = await txt(['अनुक्रमणिका', 'प्रकरण १: धुके\nप्रकरण २: घाट', 'प्रकरण १: धुके', MR, 'प्रकरण २: घाट', MR]);
    expect(shape(g)).toEqual([['body:chapter', '१', 'धुके'], ['body:chapter', '२', 'घाट']]);
    expect(g.rep.items.some((i) => i.kind === 'toc')).toBe(true);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
});

/** A PDF of lines in Devanagari: Helvetica's codes, with a ToUnicode map that says which letters they are (as a real PDF's
 *  embedded font does; the shapes drawn do not matter to a reader of the text). One inner list is one page. */
function devaPdf(pages: { t: string; size: number; gap?: number }[][]): Uint8Array {
  const codes = new Map<string, string>();
  const code = (c: string) => { if (!codes.has(c)) codes.set(c, (0x21 + codes.size).toString(16).padStart(2, '0')); return codes.get(c)!; };
  const streams = pages.map((ls) => { let y = 540; return ls.map((l) => { y -= l.gap ?? 16; return 'BT /F1 ' + l.size + ' Tf 1 0 0 1 60 ' + y + ' Tm <' + Array.from(l.t).map(code).join('') + '> Tj ET'; }).join('\n'); });
  const cmap = '/CIDInit /ProcSet findresource begin 12 dict begin begincmap /CMapName /D def /CMapType 2 def 1 begincodespacerange <00> <FF> endcodespacerange\n'
    + [...codes].map(([c, x]) => '1 beginbfchar <' + x + '> <' + c.charCodeAt(0).toString(16).padStart(4, '0') + '> endbfchar').join('\n') + '\nendcmap CMapName currentdict /CMap defineresource pop end end';
  const stream = (s: string) => '<< /Length ' + s.length + ' >>\nstream\n' + s + '\nendstream';
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_, i) => (5 + i * 2) + ' 0 R').join(' ') + '] >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /FirstChar 33 /LastChar 255 /Widths [' + Array(223).fill(400).join(' ') + '] /ToUnicode 4 0 R >>', stream(cmap)];
  streams.forEach((s, i) => objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 620 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ' + (6 + i * 2) + ' 0 R >>', stream(s)));
  let out = '%PDF-1.4\n';
  const at = objs.map((o, i) => { const k = out.length; out += (i + 1) + ' 0 obj\n' + o + '\nendobj\n'; return k; });
  const x = out.length;
  out += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n' + at.map((k) => String(k).padStart(10, '0') + ' 00000 n \n').join('') + 'trailer << /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + x + '\n%%EOF';
  return new TextEncoder().encode(out);
}

describe('the other readers', () => {
  it('a PDF: a small label line over a large title is the chapter\'s label', async () => {
    const place = ['घाटावर', 'पुलावर', 'शेतात', 'वाड्यात', 'माळावर', 'रानात', 'गावात', 'देवळात', 'बाजारात'];
    const pages = [['१', 'धुके'], ['२', 'घाट'], ['३', 'पूर']].map(([n, title], k) => [{ t: 'प्रकरण ' + n, size: 11 }, { t: title!, size: 22, gap: 40 },
      ...[0, 1, 2].map((j) => ({ t: 'तो सकाळी ' + place[k * 3 + j] + ' उभा होता आणि नदीचे पाणी शांतपणे पाहत होता.', size: 11, gap: j ? 16 : 50 }))]);
    const g = await importFile('b.pdf', devaPdf(pages), '');
    expect(shape(g)).toEqual([['body:chapter', '१', 'धुके'], ['body:chapter', '२', 'घाट'], ['body:chapter', '३', 'पूर']]);
    expect(text(g)).not.toContain('प्रकरण');
    for (const p of place) expect(text(g)).toContain(p);
    expect(g.tally.unaccounted).toBe(0);
  }, 120_000);
  it('an EPUB\'s label in the heading\'s own group, and Beuk\'s own EPUB of such a book brought back', async () => {
    const e = await importFile('b.epub', await epub(['१', '२'].map((n) => ({ title: 'x', body: '<header><p>प्रकरण ' + n + '</p><h1>धुके ' + n + '</h1></header><p>' + MR + '</p>' }))), '');
    const want = [['body:chapter', '१', 'धुके १'], ['body:chapter', '२', 'धुके २']];
    expect(shape(e)).toEqual(want);
    const own = (e.api.epubFiles!('generic') as { path: string; content: string }[]).filter((f) => typeof f.content === 'string' && /chapter-number/.test(f.content) && /धुके/.test(f.content)).map((f) => /<body[^>]*>([\s\S]*)<\/body>/.exec(f.content)![1]!);
    expect(own).toHaveLength(2);
    expect(shape(await importFile('c.epub', await epub(own.map((b) => ({ title: 'x', body: b }))), ''))).toEqual(want);
  }, 120_000);
  it('a text file that frames its headings with rules', async () => {
    const R = '════════════════';
    const g = await txt([R + '\nअध्याय १: धुके\n' + R, HI, R + '\nअध्याय २: घाट\n' + R, HI]);
    expect(shape(g)).toEqual([['body:chapter', '१', 'धुके'], ['body:chapter', '२', 'घाट']]);
    expect(text(g)).not.toContain('═');
  }, 120_000);
});

describe('the language of a Word file', () => {
  const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
  /* Word's own defaults, as every file has them whose writer never set a language */
  const styles = '<?xml version="1.0" encoding="UTF-8"?><w:styles ' + W + '><w:docDefaults><w:rPrDefault><w:rPr><w:lang w:val="en-US" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>';
  const language = async (body: string) => {
    const g = await importFile('b.docx', await docx(wp('Chapter 1', true) + wp(body), { 'word/styles.xml': styles }), '');
    return (g.api.snapshotBookDoc!() as { meta: { language: string } }).meta.language;
  };
  it('Word\'s default "English" over Marathi, Hindi or Russian text is not the book\'s language: the text is', async () => {
    expect(await language((MR + ' ते आहे आणि नाही, पण त्याने मला सांगितले होते. ').repeat(3))).toBe('mr');
    expect(await language((HI + ' ').repeat(3))).toBe('hi');
    expect(await language('Он вышел к реке рано утром, когда в деревне ещё никто не проснулся, и долго стоял на берегу. '.repeat(3))).toBe('ru');
  }, 120_000);
  it('over English text it is, as it was', async () => { expect(await language((EN + ' ').repeat(3))).toBe('en'); }, 120_000);
});

describe('named pages', () => {
  it('stand where they stand in the book, under the name the writer gave them, numbered chapters or not', async () => {
    const g = await md(['# अर्पणपत्रिका', 'आईला, जिने नदी दाखवली.', '# प्रस्तावना', MR, '# धुके', MR, '# घाट', MR, '# ऋणनिर्देश', MR, '# संदर्भसूची', MR, '# सूची', MR]);
    expect(shape(g)).toEqual([['front:dedication', '', 'अर्पणपत्रिका'], ['front:preface', '', 'प्रस्तावना'], ['body:chapter', '1', 'धुके'], ['body:chapter', '2', 'घाट'],
      /* the book keeps a place of its own for the acknowledgments, as it does for English ones */
      ['back:appendix', '', 'संदर्भसूची'], ['back:appendix', '', 'सूची'], ['back:acknowledgments', '', 'ऋणनिर्देश']]);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('the same word as a chapter\'s title inside the book is that chapter\'s title (भूमिका is also a role)', async () => {
    const g = await md(['# धुके', MR, '# भूमिका', MR, '# सूची', MR, '# घाट', MR]);
    expect(shape(g)).toEqual([['body:chapter', '1', 'धुके'], ['body:chapter', '2', 'भूमिका'], ['body:chapter', '3', 'सूची'], ['body:chapter', '4', 'घाट']]);
  }, 120_000);
});

describe('prose that begins with the word stays prose', () => {
  const PROSE = [
    'प्रकरण गंभीर होते, आणि पोलिसांनी ते हातात घेतले.', 'प्रकरण २ वर्षे चालले.', 'प्रकरण २ वर्षे चालले', 'प्रकरण १०२/२०२४', 'प्रकरण क्रमांक ४५ न्यायालयात आहे.', 'प्रकरण मिटले', 'प्रकरण: खून', 'प्रकरण एक वर्ष चालले.',
    'एक प्रकरण', 'दोन प्रकरणे', 'प्रकरण संपले', 'प्रकरण ४५: साक्षीदार फुटला', 'प्रकरण १२', 'परिशिष्ट पहा', 'भाग २', 'भूमिका', 'सूची', 'आभार',
    'अध्याय संपला.', 'अध्याय २ मध्ये हे सांगितले आहे.', 'पहिले प्रकरण मिटले, दुसरे सुरू झाले.',
  ];
  for (const [what, hash] of [['a book of "#" headings', '# '], ['a text file of "Chapter 1" lines', '']] as const) it('Marathi, each on a line of its own, in ' + what, async () => {
    const lines = hash ? ['# धुके', ...PROSE.flatMap((p) => [MR, p, MR]), '# घाट', MR] : ['Chapter 1: धुके', ...PROSE.flatMap((p) => [MR, p, MR]), 'Chapter 2: घाट', MR];
    const g = await (hash ? md(lines) : txt(lines));
    expect(shape(g)).toEqual([['body:chapter', '1', 'धुके'], ['body:chapter', '2', 'घाट']]);
    for (const p of PROSE) expect(text(g).split('\n')).toContain(p);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('in a book whose own chapters are "प्रकरण १", "प्रकरण २", sentences and a court\'s case numbers stay where they stood', async () => {
    const inside = PROSE.filter((p) => !['प्रकरण ४५: साक्षीदार फुटला', 'प्रकरण १२'].includes(p));
    const g = await word([['प्रकरण १'], ['धुके', true], ...inside.flatMap((p): P[] => [[p], [MR]]), ['प्रकरण ४५: साक्षीदार फुटला'], [MR], ['प्रकरण १२'], [MR], ['प्रकरण २'], ['घाट', true], [MR]]);
    expect(shape(g)).toEqual([['body:chapter', '१', 'धुके'], ['body:chapter', '२', 'घाट']]);
    for (const p of [...inside, 'प्रकरण ४५: साक्षीदार फुटला', 'प्रकरण १२']) expect(text(g).split('\n')).toContain(p);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('one "प्रकरण ४५: …" among headings with no label is a case, and that heading\'s title', async () => {
    const g = await md(['# धुके', MR, '# प्रकरण ४५: साक्षीदार', MR, '# घाट', MR]);
    expect(shape(g)).toEqual([['body:chapter', '1', 'धुके'], ['body:chapter', '2', 'प्रकरण ४५: साक्षीदार'], ['body:chapter', '3', 'घाट']]);
    const w = await word([['धुके', true], [MR], ['घाट', true], [MR], ['प्रकरण १२'], ['पूर', true], [MR]]);
    expect(shape(w).map((x) => x[2])).toEqual(['धुके', 'घाट', 'पूर']);
    expect(text(w)).toContain('प्रकरण १२');
  }, 120_000);
  it('"पहिले प्रकरण", "दुसरे प्रकरण" as lines inside a book of "Chapter 1", "Chapter 2" are its text', async () => {
    const g = await txt(['Chapter 1: धुके', MR, 'पहिले प्रकरण', MR, 'दुसरे प्रकरण', MR, 'Chapter 2: घाट', MR]);
    expect(shape(g)).toEqual([['body:chapter', '1', 'धुके'], ['body:chapter', '2', 'घाट']]);
    expect(text(g)).toContain('दुसरे प्रकरण');
  }, 120_000);
  it('"# भाग २: उगम" is a Part also where the chapters are plain label lines above their titles', async () => {
    const g = await md(['# भाग १: उगम', 'प्रकरण १', '# धुके', MR, '# भाग २: संगम', 'प्रकरण २', '# घाट', MR]);
    expect(shape(g)).toEqual([['body:part', '१', 'उगम'], ['body:chapter', '१', 'धुके'], ['body:part', '२', 'संगम'], ['body:chapter', '२', 'घाट']]);
  }, 120_000);
  it('a wrapped line that happens to begin with a label is the paragraph\'s', async () => {
    const g = await importFile('b.txt', null, 'Chapter 1\n\n' + MR + '\nहे त्यांनी मागे सांगितले होते, पाहा\nप्रकरण २\nत्यात सगळे आले आहे.\n\nChapter 2\n\n' + MR);
    expect(shape(g).map((s) => s[1])).toEqual(['1', '2']);
    expect(text(g)).toContain('प्रकरण २');
  }, 120_000);
  it('Hindi, Bengali and Urdu sentences', async () => {
    const S = ['अध्याय २ में यह बताया गया है।', 'प्रकरण २ साल चला।', 'অধ্যায় শেষ হল।', 'অধ্যায় ২ এ বলা হয়েছে', 'باب بند ہو گیا۔', 'باب ۲ میں یہ لکھا ہے'];
    const g = await md(['# कोहरा', ...S.flatMap((p) => [p, HI]), '# घाट', HI]);
    expect(shape(g)).toEqual([['body:chapter', '1', 'कोहरा'], ['body:chapter', '2', 'घाट']]);
    for (const p of S) expect(text(g).split('\n')).toContain(p);
  }, 120_000);
});

describe('what is read exactly as before', () => {
  it('"a word and a number over a heading" in no known language is not guessed at: Day 1, Letter 1, Chapitre 1 keep their words', async () => {
    /* the language-free rule was weighed and left out: it cannot tell a chapter's label from a diary's date line, and the word would be lost */
    for (const w of ['Day', 'Letter', 'Chapitre', 'Kapitel']) {
      const g = await word([[w + ' 1'], ['Mist', true], [EN], [w + ' 2'], ['The Quay', true], [EN]]);
      expect(text(g)).toContain(w + ' 2');
    }
  }, 120_000);
  it('Sindhi whose headings hold none of its own letters: the text says whose باب it is, for chapters and for chapters under Parts', async () => {
    const SD = 'هو درياهه جي ڪناري تي بيٺو هو ۽ ان سان گڏ ڪير به نه هو. ڳوٺ ۾ سڀ ماڻهو ستل آهن ۽ هڪ گھر ۾ ڏيئو ٻري ٿو.';
    const g = await md(['# باب ۱: نصف النهار', SD, '# باب ۲: نصف الليل', SD]);
    expect(shape(g)).toEqual([['body:chapter', '۱', 'نصف النهار'], ['body:chapter', '۲', 'نصف الليل']]);
    const p = await importFile('b.docx', await docx([wp('حصو ۱: صبح', true), h2('باب ۱: نصف النهار'), wp(SD), h2('باب ۲: نصف الليل'), wp(SD), wp('حصو ۲: شام', true), h2('باب ۳: سحر'), wp(SD)].join('')), '');
    expect(shape(p).map((x) => x.slice(1))).toEqual([['۱', 'صبح'], ['۱', 'نصف النهار'], ['۲', 'نصف الليل'], ['۲', 'شام'], ['۳', 'سحر']]);
  }, 120_000);
  it('an Arabic book that quotes a line of Urdu stays an Arabic book', async () => {
    const AR9 = 'كان حارس المنارة العجوز يصعد كل صباح الدرجات الحجرية وينظر إلى البحر الذي يلمع تحت الشمس. '.repeat(8);
    const g = await word([['باب ۱'], ['النهر', true], [AR9], ['یہ گاؤں ہے'], ['باب ۲'], ['الضفة', true], [AR9]]);
    expect(text(g)).toContain('باب ۲');
  }, 120_000);
  it('Arabic and Persian: باب is a door there, and a chapter that Beuk leaves as it was', async () => {
    const AR = 'كان الصباح باردا على النهر ولم يكن أحد من أهل القرية قد استيقظ بعد فوقف وحده على الضفة ينتظر.';
    const g = await word([['باب ۱'], ['النهر', true], [AR], ['باب ۲'], ['الضفة', true], [AR]]);
    expect(text(g)).toContain('باب ۲');
    expect(shape(g).filter((s) => s[0] === 'body:chapter' && s[2] === 'الضفة')).toHaveLength(1);
  }, 120_000);
});

/* A text file that frames each chapter's heading with typed rules, its dateline under it (the 22 languages' own text files).
   The frames were read one line at a time, where باب is never a label (it is an Arabic and a Persian word too): the rules
   stayed, the heading had no empty line above it, and an Urdu, a Kashmiri or a Sindhi book came in as one chapter. */
describe("a text file's framed headings, from right to left", () => {
  const R = '═'.repeat(48);
  const PROSE: Record<string, string> = {
    ur: 'صبح کی ٹرام گزرنے سے پہلے وہ دریا کے کنارے پہنچ گئے تھے اور گاؤں کے لوگ ابھی جاگے نہیں تھے۔',
    ks: 'صبحٕچ ٹرام گژھنہٕ برٛونٛہہ ٲسۍ تِم دٔریاوس نِش واتؠمٕت تہٕ گامٕکؠ لوٗکھ ٲسؠ نہٕ وُنہِ ہُشار گمٕتؠ۔',
    sd: 'صبح جي ٽرام گذرڻ کان اڳ هو درياهه جي ڪناري تي پهچي ويا هئا ۽ ڳوٺ جا ماڻهو اڃا جاڳيا نه هئا.',
    ar: 'وصلوا إلى ضفة النهر قبل أن يمر ترام الصباح، ولم يكن أهل القرية قد استيقظوا بعد.',
    fa: 'پیش از گذشتن تراموای صبح به کنار رودخانه رسیدند و مردم روستا هنوز بیدار نشده بودند.',
    he: 'הם הגיעו אל גדת הנהר לפני שעברה החשמלית של הבוקר, ואנשי הכפר עוד לא התעוררו.',
  };
  /* [language, the chapters' labels, does Beuk take the label out of the title (it reads that language's word for a chapter); where not, it counts the chapters itself] */
  const BOOKS: [string, string[], boolean][] = [
    ['ur', ['باب ۱', 'باب ۲', 'باب ۳'], true], ['ks', ['باب ۱', 'باب ۲', 'باب ۳'], true], ['sd', ['باب ۱', 'باب ۲', 'باب ۳'], true],
    ['ar', ['الفصل ١', 'الفصل ٢', 'الفصل ٣'], false], ['ar', ['الباب ١', 'الباب ٢', 'الباب ٣'], false], ['fa', ['فصل ۱', 'فصل ۲', 'فصل ۳'], false], ['fa', ['باب ۱', 'باب ۲', 'باب ۳'], false],
    ['he', ['פרק 1', 'פרק 2', 'פרק 3'], false], ['he', ['פרק א', 'פרק ב', 'פרק ג'], false],
  ];
  const TITLE: Record<string, string> = { ur: 'دریا کا کنارا', ks: 'دٔریاوُک بٔٹھ', sd: 'درياهه جو ڪنارو', ar: 'ضفة النهر', fa: 'کنار رودخانه', he: 'גדת הנהר' };
  const frame = (label: string, l: string) => `${R}\n${label} — ${TITLE[l]}\n${label.split(' ')[1]} · 1962\n${R}`;
  for (const [l, labels, known] of BOOKS) {
    it(`${l}, "${labels[0]} — …": a chapter each, its rules taken out, no letter lost`, async () => {
      const g = await importFile('book.txt', null, labels.map((x) => `${frame(x, l)}\n\n${PROSE[l]}\n\n${PROSE[l]}`).join('\n\n'));
      expect(written(g).map((s) => [s.kind, s.number || '', s.title])).toEqual(labels.map((x, i) => ['body', known ? x.split(' ')[1]! : String(i + 1), known ? TITLE[l]! : `${x} — ${TITLE[l]}`]));
      expect(text(g)).not.toContain('═');
      expect(text(g).split(PROSE[l]!).length - 1).toBe(6);
      expect(figures(g)).toEqual(CLEAR);
      if (!known) { /* as the same book reads from a Markdown file: the title as its writer typed it */
        const m = await importFile('book.md', null, labels.map((x) => `# ${x} — ${TITLE[l]}\n\n${PROSE[l]}`).join('\n\n'));
        expect(written(m).map((s) => [s.number || '', s.title])).toEqual(written(g).map((s) => [s.number || '', s.title]));
      }
    });
  }
  it('a sentence that begins with باب or فصل stays a sentence, and a box that numbers nothing stays as it is', async () => {
    const lines = ['باب ۲ میں ہم نے دیکھا کہ دریا کا پانی اترنے لگا تھا اور لوگ لوٹ آئے تھے۔', 'باب کھلا تو سامنے دریا تھا۔'];
    const g = await importFile('book.txt', null, [frame('باب ۱', 'ur'), PROSE.ur, ...lines, frame('باب ۲', 'ur'), PROSE.ur].join('\n\n'));
    expect(written(g).map((s) => s.title)).toEqual([TITLE.ur, TITLE.ur]);
    for (const x of lines) expect(text(g)).toContain(x);
    const fa = ['باب ۲ را که خواندیم دیدیم آب رودخانه پایین رفته است.', 'فصل ۱ — بهار بود و باران می‌آمد.'];
    const p = await importFile('book.txt', null, [frame('فصل ۱', 'fa'), PROSE.fa, ...fa, frame('فصل ۲', 'fa'), PROSE.fa].join('\n\n'));
    expect(written(p).length).toBe(2);
    for (const x of fa) expect(text(p)).toContain(x);
    const one = await importFile('book.txt', null, [PROSE.fa, `${R}\nفصل ۴ — بسته است\n${R}`, PROSE.fa].join('\n\n'));
    expect(written(one).length).toBe(1);
    expect(text(one)).toContain('فصل ۴ — بسته است');
  });
});
