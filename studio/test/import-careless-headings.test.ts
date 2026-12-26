// @vitest-environment node
/* 2026-12-26 — a book whose headings are typed carelessly (extra spaces, a full stop at the end, a number alone with its title
   on the next line), its pages before and after the chapters named in its own language, a scene break drawn as a ruled line, notes
   with no label over them, and what a plain file says at its head. Found with a 40,000-word Telugu novel written for testing and a
   Nepali one; every text here is made up for the test, and each rule is paired with the ordinary text it must leave alone. */
import { beforeAll, describe, expect, it } from 'vitest';
import { sectionName } from '../src/book/outlineRows';
import { CLEAR, docx, english, epub, figures, importFile, odt, op, page, setupImport, W_NS, wp, written, xml, type Got, type Sec } from './import-given';

beforeAll(async () => { await setupImport('import-careless-headings', ['parseManuscript', 'chapterOpeningHtml', 'sectionLabel', 'sectionToMarkdown', 'detectLanguageInText']); }, 180_000);

const TE = 'ఆ రోజు ఉదయం నది మీద పొగమంచు కమ్ముకుంది, ఊరి జనం ఇంకా నిద్ర లేవలేదు, అందుకే అతను ఒక్కడే రేవులో నిలబడ్డాడు.';
const HI = 'उस दिन सुबह नदी पर कोहरा था और गाँव के लोग अभी जागे नहीं थे, इसलिए वह घाट पर अकेला खड़ा था।';
const NE = 'त्यो बिहान नदीमाथि कुहिरो थियो र गाउँका मानिसहरू अझै उठेका थिएनन्, त्यसैले ऊ घाटमा एक्लै उभिएको थियो।';
const EN = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
type P = [string, boolean?];
const word = async (ps: P[]) => importFile('book.docx', await docx(ps.map(([t, h]) => wp(t, h)).join('')), '');
const md = (lines: string[]) => importFile('book.md', null, lines.join('\n\n'));
const txt = (lines: string[]) => importFile('book.txt', null, lines.join('\n\n'));
const heads = (g: Got) => written(g).filter((s) => s.kind === 'body').map((s) => [s.type, s.number || '', s.title]);
const shape = (g: Got) => written(g).map((s: Sec) => [s.kind + ':' + s.type, s.title]);
const text = (g: Got) => g.secs.map((s) => s.content || '').join('\n\n');
const meta = (g: Got) => (g.api.snapshotBookDoc!() as { meta: Record<string, string> }).meta;
const breaks = (g: Got) => (text(g).match(/^\*\*\*$/gm) || []).length;

describe('a chapter heading typed with extra spaces and a full stop', () => {
  /* [label word, 1 to 4 in its digits, four titles, prose, the mark that ends a sentence] */
  const BOOKS: Record<string, [string, string[], string[], string, string]> = {
    te: ['అధ్యాయం', ['౧', '౨', '౩', '౪'], ['రేవు', 'నీలం పుస్తకం', 'పాట', 'చెక్క పెట్టె'], TE, '.'],
    hi: ['अध्याय', ['१', '२', '३', '४'], ['घाट', 'नीली किताब', 'गीत', 'लकड़ी का बक्सा'], HI, '।'],
    ta: ['அத்தியாயம்', ['1', '2', '3', '4'], ['கரை', 'நீல ஏடு', 'பாடல்', 'மரப் பெட்டி'], 'அன்று காலை ஆற்றின் மீது மூடுபனி இருந்தது, ஊர் மக்கள் இன்னும் எழவில்லை, அதனால் அவன் தனியாக நின்றான்.', '.'],
    ur: ['باب', ['۱', '۲', '۳', '۴'], ['گھاٹ', 'نیلی کتاب', 'گیت', 'لکڑی کا صندوق'], 'اس دن صبح دریا پر دھند تھی اور گاؤں کے لوگ ابھی جاگے نہیں تھے، اس لیے وہ گھاٹ پر اکیلا کھڑا تھا۔', '۔'],
  };
  for (const [lang, [w, n, t, prose, stop]] of Object.entries(BOOKS)) {
    const lines = [`${w} ${n[0]}: ${t[0]}`, `${w}   ${n[1]}:   ${t[1]}${stop}`, `${w} ${n[2]}: ${t[2]}`, `${w}   ${n[3]}:   ${t[3]}${stop}`];
    const want = [['chapter', n[0], t[0]], ['chapter', n[1], t[1] + stop], ['chapter', n[2], t[2]], ['chapter', n[3], t[3] + stop]];
    it(lang + ': is that chapter, the last one too, as a Heading 1, a "#" line and a plain line', async () => {
      for (const g of [await word(lines.flatMap((l): P[] => [[l, true], [prose]])), await md(lines.flatMap((l) => ['# ' + l, prose])), await txt(lines.flatMap((l) => [l, prose]))]) {
        expect(heads(g)).toEqual(want);
        expect(figures(g)).toEqual(CLEAR);
      }
    }, 120_000);
  }
  it('the last chapter before the back pages is a chapter, not an appendix', async () => {
    const g = await word([['అధ్యాయం ౧: రేవు', true], [TE], ['అధ్యాయం ౨: పాట', true], [TE], ['అధ్యాయం   ౩:   దసరా దీపం.', true], [TE], ['పదకోశం', true], ['రేవు: నది ఒడ్డున పడవలు ఆగే చోటు.']]);
    expect(shape(g)).toEqual([['body:chapter', 'రేవు'], ['body:chapter', 'పాట'], ['body:chapter', 'దసరా దీపం.'], ['back:appendix', 'పదకోశం']]);
  }, 120_000);
  it('a sentence that opens with the word and a number stays a sentence, wherever its number does not fit the book', async () => {
    const said = 'అధ్యాయం ౯: అది ఎవరూ చదవలేదు.';
    const g = await txt(['అధ్యాయం ౧: రేవు', TE, said, TE, 'అధ్యాయం ౨: పాట', TE]);
    expect(heads(g)).toEqual([['chapter', '౧', 'రేవు'], ['chapter', '౨', 'పాట']]);
    expect(text(g)).toContain(said);
  }, 120_000);
});

describe('a book whose headings are marked, but for one or two', () => {
  const KN = 'ಆ ದಿನ ಬೆಳಿಗ್ಗೆ ನದಿಯ ಮೇಲೆ ಮಂಜು ಕವಿದಿತ್ತು, ಊರಿನ ಜನ ಇನ್ನೂ ಎದ್ದಿರಲಿಲ್ಲ, ಆದ್ದರಿಂದ ಅವನು ಒಬ್ಬನೇ ದಡದಲ್ಲಿ ನಿಂತಿದ್ದನು.';
  /* the chapter's words, its title typed as each careless writer types it, front pages and Parts before, a page after */
  const body = (third: string[], fifth: string[] = ['# ಅಧ್ಯಾಯ ೫: ಕೊನೆಯ ದೋಣಿ']) => ['# ಮುನ್ನುಡಿ', KN, '# ಪ್ರಸ್ತಾವನೆ', KN, '# ಭಾಗ ೧: ಮಳೆ', KN, '# ಅಧ್ಯಾಯ ಒಂದು: ದಡ', KN, '# ಅಧ್ಯಾಯ 2: ನೀಲಿ ಪುಸ್ತಕ', KN, ...third, KN, '# ಭಾಗ ೨: ಬಿಸಿಲು', KN, '# ಅಧ್ಯಾಯ ೪:', 'ಮರದ ಪೆಟ್ಟಿಗೆ', KN, ...fifth, KN, '# ಪದಕೋಶ', 'ದಡ: ನದಿಯ ಅಂಚು.'];
  const want = (third: string[][]) => [['front:preface', '', 'ಮುನ್ನುಡಿ'], ['front:preface', '', 'ಪ್ರಸ್ತಾವನೆ'], ['body:part', '೧', 'ಮಳೆ'], ['body:chapter', 'ಒಂದು', 'ದಡ'], ['body:chapter', '2', 'ನೀಲಿ ಪುಸ್ತಕ'], ...third, ['body:part', '೨', 'ಬಿಸಿಲು'], ['body:chapter', '೪', 'ಮರದ ಪೆಟ್ಟಿಗೆ'], ['body:chapter', '೫', 'ಕೊನೆಯ ದೋಣಿ'], ['back:appendix', '', 'ಪದಕೋಶ']];
  const all = (g: Got) => written(g).map((s) => [s.kind + ':' + s.type, s.number || '', s.title]);
  it('a gap in the numbers turns no other label off: the preface is a preface and Chapter 1 is Chapter 1', async () => {
    const g = await md(body([]));
    expect(all(g)).toEqual(want([]));
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('the plain line whose number is the very one missing is that chapter, and the last one too', async () => {
    for (const line of ['ಅಧ್ಯಾಯ ೩: ಹಾಡು', 'ಅಧ್ಯಾಯ ೩: ಹಾಡು ಸಿಗುವುದೇ?']) expect(all(await md(body([line])))).toEqual(want([['body:chapter', '೩', line.split(': ')[1]!]]));
    expect(all(await md(body(['# ಅಧ್ಯಾಯ ೩: ಹಾಡು'], ['ಅಧ್ಯಾಯ ೫: ಕೊನೆಯ ದೋಣಿ'])))).toEqual(want([['body:chapter', '೩', 'ಹಾಡು']]));
  }, 120_000);
  it('also as the last line of a paragraph, after a line break, and no break is left behind', async () => {
    const br = '</w:t><w:br/><w:t>';
    const ps = body(['X']).filter((l) => l !== 'X').map((l) => (l.startsWith('# ') ? wp(l.slice(2), true) : wp(l)));
    ps[ps.findIndex((p) => p.includes('ನೀಲಿ')) + 1] = '<w:p><w:r><w:t>' + KN + br + 'ಅಧ್ಯಾಯ ೩: ಹಾಡು</w:t></w:r></w:p>';
    const g = await importFile('b.docx', await docx(ps.join('')), '');
    expect(all(g)).toEqual(want([['body:chapter', '೩', 'ಹಾಡು']]));
    expect(g.secs.find((s) => s.number === '2')!.content!.trim()).toBe(KN);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('a sentence, a number that is not missing, a line said twice or run into its paragraph stay text', async () => {
    for (const lines of [['ಅಧ್ಯಾಯ ೩ ಎಲ್ಲರಿಗೂ ಇಷ್ಟವಾಯಿತು'], ['ಅಧ್ಯಾಯ ೭: ಹಾಡು'], ['ಅಧ್ಯಾಯ ೨: ಹಾಡು'], ['ಅಧ್ಯಾಯ ೩: ಹಾಡು', KN, 'ಅಧ್ಯಾಯ ೩: ಹಾಡು'], ['ಅಧ್ಯಾಯ ೩: ಹಾಡು\n' + KN]]) {
      const g = await md(body(lines));
      expect(all(g)).toEqual(want([]));
      expect(text(g)).toContain(lines[0]!.split('\n')[0]!);
    }
  }, 120_000);
  it('with no heading marked at all: Parts, the pages before them and a long title closed with a full stop', async () => {
    const long = 'ಅಜ್ಜಿ ಬರೆದ ಪತ್ರವನ್ನು ಓದಿದ ರಾತ್ರಿ ಮನೆಯ ಹಿಂಭಾಗದ ಹಳೆಯ ಬಾವಿಯ ಬಳಿ ಕುಳಿತು ನಾವು ಕೇಳಿದ ಕಥೆ.';
    const plain = body(['ಅಧ್ಯಾಯ ೩: ' + long]).map((l) => l.replace(/^# /, ''));
    expect(all(await txt(plain))).toEqual(want([['body:chapter', '೩', long]]));
    /* one Part alone, or Parts that do not count up, are not told from text */
    const odd = await txt(plain.map((l) => l.replace('ಭಾಗ ೨', 'ಭಾಗ ೫')));
    expect(all(odd).filter((s) => s[0] === 'body:part')).toEqual([]);
    expect(text(odd)).toContain('ಭಾಗ ೫: ಬಿಸಿಲು');
  }, 120_000);
});

/* language: [chapter, Part, preface, 1 to 5 as it writes them, words of its own to make titles and text of, the mark that ends a sentence].
   Manipuri and Santali: no word for a Part is on the import's list yet, so none is tried. */
const RULES: Record<string, [string, string, string, string, string, string]> = {
  en: ['Chapter', 'Part', 'Preface', '12345', 'River', '.'],
  as: ['অধ্যায়', 'খণ্ড', 'প্ৰস্তাৱনা', '১২৩৪৫', 'নদী', '।'], bn: ['অধ্যায়', 'খণ্ড', 'মুখবন্ধ', '১২৩৪৫', 'নদী', '।'], brx: ['अध्याय', 'खण्ड', 'सिगां बाथ्रा', '१२३४५', 'दैमा', '।'],
  doi: ['अध्याय', 'भाग', 'भूमिका', '१२३४५', 'नदी', '।'], gu: ['પ્રકરણ', 'ભાગ', 'પ્રસ્તાવના', '૧૨૩૪૫', 'નદી', '.'], hi: ['अध्याय', 'भाग', 'प्रस्तावना', '१२३४५', 'नदी', '।'],
  kn: ['ಅಧ್ಯಾಯ', 'ಭಾಗ', 'ಮುನ್ನುಡಿ', '೧೨೩೪೫', 'ನದಿ', '.'], kok: ['अध्याय', 'भाग', 'प्रस्तावना', '१२३४५', 'न्हंय', '.'], ks: ['باب', 'حصہ', 'ابتدائیہ', '۱۲۳۴۵', 'دٔریاو ہٕنٛز کتھ تہٕ لوٗکھ', '۔'],
  mai: ['अध्याय', 'खण्ड', 'प्रस्तावना', '१२३४५', 'नदी', '।'], ml: ['അധ്യായം', 'ഭാഗം', 'ആമുഖം', '12345', 'നദി', '.'], mni: ['ꯄꯟꯗꯨꯞ', '', 'ꯍꯧꯔꯛꯄ', '꯱꯲꯳꯴꯵', 'ꯇꯨꯔꯦꯜ', '.'],
  mr: ['प्रकरण', 'भाग', 'मनोगत', '१२३४५', 'नदी', '.'], ne: ['अध्याय', 'खण्ड', 'भूमिका', '१२३४५', 'नदी', '।'], or: ['ଅଧ୍ୟାୟ', 'ଭାଗ', 'ମୁଖବନ୍ଧ', '୧୨୩୪୫', 'ନଦୀ', '।'],
  pa: ['ਅਧਿਆਇ', 'ਭਾਗ', 'ਭੂਮਿਕਾ', '੧੨੩੪੫', 'ਨਦੀ', '।'], sa: ['अध्यायः', 'भागः', 'प्राक्कथनम्', '१२३४५', 'नदी', '।'], sat: ['ᱦᱟᱹᱴᱤᱧ', '', 'ᱩᱯᱨᱩᱢ', '᱑᱒᱓᱔᱕', 'ᱜᱟᱰᱟ', '.'],
  sd: ['باب', 'حصو', 'مھاڳ', '۱۲۳۴۵', 'سنڌو درياھ جي ڪھاڻي', '۔'], ta: ['அத்தியாயம்', 'பாகம்', 'முன்னுரை', '12345', 'நதி', '.'], te: ['అధ్యాయం', 'భాగం', 'ముందుమాట', '౧౨౩౪౫', 'నది', '.'],
  ur: ['باب', 'حصہ', 'ابتدائیہ', '۱۲۳۴۵', 'دریا کے کنارے کی کہانی', '۔'],
};
describe('each rule in English and in the 22 languages', () => {
  it('is tried in all of them', () => { expect(Object.keys(RULES)).toHaveLength(23); });
  for (const [lang, [c, part, preface, digits, w, stop]] of Object.entries(RULES)) {
    const n = Array.from(digits), t = (k: number) => w + ' ' + (10 + k), label = (k: number) => c + ' ' + n[k - 1];
    const prose = w + ' ' + w + ' ' + EN, ch = (k: number, title = t(k)) => ['body:chapter', n[k - 1]!, title];
    const all = (g: Got) => written(g).map((s) => [s.kind + ':' + s.type, s.number || '', s.title]);
    const book = (lines: Record<number, string[]>) => md(['# ' + preface, prose, ...[1, 2, 3, 4, 5].flatMap((k) => (lines[k] || ['# ' + label(k) + ': ' + t(k), prose]))]);
    const front = ['front:preface', '', preface];
    it(lang + ': a preface before chapter one, in a book whose numbers have a gap, is no numbered chapter, and every label is still read', async () => {
      const g = await book({ 3: [] });
      expect(all(g)).toEqual([front, ch(1), ch(2), ch(4), ch(5)]);
      expect(figures(g)).toEqual(CLEAR);
    }, 120_000);
    it(lang + ': also where every second chapter is missing, marked or on plain lines', async () => {
      const gaps = await book({ 2: [], 4: [] });
      const plain = await txt([preface, prose, ...[1, 3, 5].flatMap((k) => [label(k) + ': ' + t(k), prose])]);
      for (const g of [gaps, plain]) {
        expect(all(g)).toEqual([front, ch(1), ch(3), ch(5)]);
        expect(figures(g)).toEqual(CLEAR);
      }
    }, 120_000);
    it(lang + ': the chapter whose heading lost its mark is found by the missing number', async () => {
      const g = await book({ 3: [label(3) + ': ' + t(3), prose] });
      expect(all(g)).toEqual([front, ch(1), ch(2), ch(3), ch(4), ch(5)]);
      expect(figures(g)).toEqual(CLEAR);
    }, 120_000);
    it(lang + ': extra spaces and a full stop, on a marked heading and on a plain line', async () => {
      const loose = (k: number) => c + '   ' + n[k - 1] + ':   ' + w + ' ' + w + stop, want = [front, ch(1), ch(2, w + ' ' + w + stop), ch(3, w + ' ' + w + stop), ch(4), ch(5)];
      const g = await book({ 2: ['#   ' + loose(2), prose], 3: [loose(3), prose] });
      expect(all(g)).toEqual(want);
      expect(figures(g)).toEqual(CLEAR);
    }, 120_000);
    it(lang + ': a number alone takes its title from the next line', async () => {
      const g = await book({ 4: ['# ' + label(4) + ':', w + ' ' + w, prose] });
      expect(all(g)).toEqual([front, ch(1), ch(2), ch(3), ch(4, w + ' ' + w), ch(5)]);
      expect(figures(g)).toEqual(CLEAR);
    }, 120_000);
    it(lang + ': a sentence that opens with the word and the missing number, or with the name of a page, stays a sentence', async () => {
      /* in English a line that opens "Chapter 3" has always opened that chapter, whatever follows, and does still */
      const said = [preface + ' ' + w + ' ' + w + ' ' + w + stop, c + ' ' + w + ' ' + w + stop, ...(lang === 'en' ? [] : [label(3) + ' ' + w + ' ' + w + ' ' + w + ' ' + w + stop])];
      const lines = (h: string) => [h + preface, prose, ...[1, 2, 4, 5].flatMap((k) => [h + label(k) + ': ' + t(k), prose, ...(k === 2 ? said.flatMap((x) => [x, prose]) : [])])];
      for (const g of [await md(lines('# ')), await txt(lines(''))]) {
        expect(all(g)).toEqual([front, ch(1), ch(2), ch(4), ch(5)]);
        for (const x of said) expect(written(g)[2]!.content).toContain(x);
        expect(figures(g)).toEqual(CLEAR);
      }
    }, 120_000);
    if (part) it(lang + ': Parts on plain lines, in a file with no heading marked', async () => {
      const g = await txt([part + ' ' + n[0] + ': ' + t(8), prose, label(1) + ': ' + t(1), prose, label(2) + ': ' + t(2), prose, part + ' ' + n[1] + ': ' + t(9), prose, label(3) + ': ' + t(3), prose]);
      expect(all(g)).toEqual([['body:part', n[0], t(8)], ch(1), ch(2), ['body:part', n[1], t(9)], ch(3)]);
      expect(figures(g)).toEqual(CLEAR);
      const gap = await txt([part + ' ' + n[0] + ': ' + t(8), prose, label(1) + ': ' + t(1), prose, part + ' ' + n[2] + ': ' + t(9), prose, label(2) + ': ' + t(2), prose]);
      expect(all(gap)).toEqual([['body:part', n[0], t(8)], ch(1), ['body:part', n[2], t(9)], ch(2)]);
    }, 120_000);
  }
});

describe('Parts on plain lines in English', () => {
  const book = (a: string, b: string) => txt([a, EN, 'Chapter 1: Fog', EN, b, EN, 'Chapter 2: Rain', EN]);
  it('in words, in roman numerals, with a title or without', async () => {
    for (const [a, b, want] of [['PART ONE', 'PART TWO', [['', 'PART ONE'], ['', 'PART TWO']]], ['Part I — Ebb', 'Part II — Flood', [['I', 'Ebb'], ['II', 'Flood']]]] as [string, string, string[][]][]) {
      const g = await book(a, b);
      expect(written(g).filter((s) => s.type === 'part').map((s) => [s.number || '', s.title])).toEqual(want);
      expect(written(g).map((s) => s.type)).toEqual(['part', 'chapter', 'part', 'chapter']);
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('a sentence, a number out of order or one alone is text', async () => {
    for (const [a, b] of [['Part one: he never came back.', 'Part two: she did.'], ['Part 2: Ebb', 'Part 3: Flood'], ['Part of the quay fell', 'Part 1: Ebb']] as [string, string][]) {
      const g = await book(a, b);
      expect(g.secs.filter((s) => s.type === 'part')).toEqual([]);
      expect(text(g)).toContain(b);
    }
  }, 120_000);
});

describe('labels that do not count one by one', () => {
  const HI5 = ['१', '२', '३', '४', '५', '६', '७', '८', '९'], h = (k: number, title: string) => '# अध्याय ' + HI5[k - 1] + title;
  const got = async (hs: string[]) => written(await md(['# भूमिका', HI, ...hs.flatMap((x) => [x, HI])])).map((s) => [s.type, s.number || '', s.title]);
  it('one label out of place turns no other off', async () => {
    expect(await got([h(1, ': घाट'), h(2, ': गीत'), h(7, ': नाव'), h(3, ': दीया'), h(5, ': पुल')])).toEqual([['preface', '', 'भूमिका'], ['chapter', '१', 'घाट'], ['chapter', '२', 'गीत'], ['chapter', '७', 'नाव'], ['chapter', '३', 'दीया'], ['chapter', '५', 'पुल']]);
  }, 120_000);
  it('a gap in headings with no mark after the number', async () => {
    expect(await got([h(1, ' घाट'), h(2, ' गीत'), h(4, ' नाव')])).toEqual([['preface', '', 'भूमिका'], ['chapter', '१', 'घाट'], ['chapter', '२', 'गीत'], ['chapter', '४', 'नाव']]);
  }, 120_000);
  it('an extract that starts later in the book', async () => {
    expect(await got([h(4, ': घाट'), h(6, ': गीत'), h(9, ': नाव')])).toEqual([['preface', '', 'भूमिका'], ['chapter', '४', 'घाट'], ['chapter', '६', 'गीत'], ['chapter', '९', 'नाव']]);
  }, 120_000);
  it('the cases of a detective are titles still, and a case named in the text is text', async () => {
    const MR = 'त्या दिवशी सकाळी नदीवर धुके होते आणि गावातले लोक अजून उठले नव्हते, म्हणून तो घाटावर एकटाच उभा होता.';
    const cases = await md(['# प्रकरण ४५: साक्षीदार', MR, '# प्रकरण १२: घाट', MR, '# धुके', MR]);
    expect(written(cases).map((s) => s.title)).toEqual(['प्रकरण ४५: साक्षीदार', 'प्रकरण १२: घाट', 'धुके']);
    const g = await txt(['प्रकरण १: धुके', MR, 'प्रकरण ४५: साक्षीदार', MR]);
    expect(written(g).map((s) => s.title)).not.toContain('साक्षीदार');
    expect(text(g)).toContain('प्रकरण ४५: साक्षीदार');
  }, 120_000);
});

describe('a chapter named by its number alone, its title on the next line', () => {
  const book = (third: string[]) => ['# అధ్యాయం ౧: రేవు', TE, '# అధ్యాయం ౨: నీలం పుస్తకం', TE, '# అధ్యాయం ౩', ...third, '# అధ్యాయం ౪: చెక్క పెట్టె', TE];
  it('takes the line as its title, over prose and over a smaller heading', async () => {
    for (const under of [[TE], ['## మొదటి గది', TE]]) {
      const g = await md(book(['అమ్మమ్మ పాట', ...under]));
      expect(heads(g)[2]).toEqual(['chapter', '౩', 'అమ్మమ్మ పాట']);
      expect(g.secs.find((s) => s.number === '౩')!.content).not.toContain('అమ్మమ్మ పాట');
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('the same in English', async () => {
    const g = await md(['# Chapter 1: The Quay', EN, '# Chapter 2: The Blue Book', EN, '# Chapter 3', 'The Old Song', EN]);
    expect(heads(g)[2]).toEqual(['chapter', '3', 'The Old Song']);
  }, 120_000);
  it('leaves a sentence, a date and a first paragraph where they are', async () => {
    for (const line of ['అతను రాలేదు.', '౧౪ అక్టోబర్ ౧౯౬౨', TE]) {
      const g = await md(book([line, TE]));
      expect(heads(g)[2]![2]).toBe('అధ్యాయం ౩');
      expect(text(g)).toContain(line);
    }
  }, 120_000);
  it('leaves the line in a book whose chapters all open so (a place, a voice), and in one whose chapters have no titles at all', async () => {
    const slug = await md([1, 2, 3, 4].flatMap((n) => [n === 3 ? '# Chapter 3' : `# Chapter ${n}: Part of It ${'ABCD'[n - 1]}`, ['The Quay', 'The Mill', 'The Ferry', 'The Tower'][n - 1]!, EN]));
    expect(heads(slug)[2]![2]).toBe('Chapter 3');
    expect(text(slug)).toContain('The Ferry');
    const bare = await md(['# Chapter 1', 'London', EN, '# Chapter 2', 'Paris', EN]);
    expect(heads(bare).map((h) => h[2])).toEqual(['Chapter 1', 'Chapter 2']);
    expect(text(bare)).toContain('Paris');
  }, 120_000);
});

describe('a number written before the word', () => {
  it('is printed as the writer wrote it: the English word is not set before it', async () => {
    const g = await md(['# మొదటి అధ్యాయం: రేవు', TE, '# రెండో అధ్యాయం: పాట', TE]);
    expect(heads(g)).toEqual([['chapter', 'మొదటి అధ్యాయం', 'రేవు'], ['chapter', 'రెండో అధ్యాయం', 'పాట']]);
    const one = written(g)[0]!;
    expect(sectionName(one, english)).toBe('మొదటి అధ్యాయం — రేవు');
    expect(g.api.sectionLabel!(one)).toBe('మొదటి అధ్యాయం · రేవు');
    const open = String(g.api.chapterOpeningHtml!(one, '', true));
    expect(open).toContain('మొదటి అధ్యాయం');
    expect(open).not.toContain('Chapter');
  }, 120_000);
  it('a number after its word is printed as before', async () => {
    const g = await md(['# అధ్యాయం ౧: రేవు', TE, '# అధ్యాయం ౨: పాట', TE]);
    expect(g.api.sectionLabel!(written(g)[0]!)).toBe('Chapter ౧ · రేవు');
  }, 120_000);
});

/* language: [chapter word, the rights page, the page about the author] as drafted for it (docs/strings-pending-signoff.md, 88) */
/* Kashmiri and Sindhi are told from Arabic by their own words, so their books here are written in them */
const OWN: Record<string, string> = { ks: 'اوٚس اَکھ لوٗکھ تہٕ دٔریاو منٛز چھُ کتھ ہٕنٛز', sd: 'سنڌو درياھ جي ڪھاڻي ۽ ڳوٺ ۾ ماڻھو آهي' };
const PAGES: Record<string, [string, string, string]> = {
  hi: ['अध्याय', 'प्रकाशन विवरण', 'लेखक परिचय'], mr: ['प्रकरण', 'प्रकाशन तपशील', 'लेखकाविषयी'], ne: ['अध्याय', 'प्रतिलिप्यधिकार', 'लेखकको बारेमा'], mai: ['अध्याय', 'कॉपीराइट', 'लेखकक परिचय'],
  kok: ['अध्याय', 'कॉपीराइट', 'बरोवप्याविशीं'], doi: ['अध्याय', 'कॉपीराइट', 'लेखक दे बारे च'], brx: ['अध्याय', 'कपिराइट', 'लिरगिरिनि सोमोन्दै'], sa: ['अध्यायः', 'प्रकाशनविवरणम्', 'लेखकपरिचयः'],
  bn: ['অধ্যায়', 'প্রকাশনা তথ্য', 'লেখক পরিচিতি'], as: ['অধ্যায়', 'প্ৰকাশনৰ তথ্য', 'লেখকৰ বিষয়ে'], gu: ['પ્રકરણ', 'પ્રકાશન વિગત', 'લેખક પરિચય'], pa: ['ਅਧਿਆਇ', 'ਪ੍ਰਕਾਸ਼ਨ ਵੇਰਵੇ', 'ਲੇਖਕ ਬਾਰੇ'],
  or: ['ଅଧ୍ୟାୟ', 'ପ୍ରକାଶନ ବିବରଣୀ', 'ଲେଖକ ପରିଚୟ'], ta: ['அத்தியாயம்', 'பதிப்புரிமை', 'ஆசிரியர் பற்றி'], te: ['అధ్యాయం', 'ప్రచురణ వివరాలు', 'రచయిత గురించి'], kn: ['ಅಧ್ಯಾಯ', 'ಪ್ರಕಾಶನ ವಿವರಗಳು', 'ಲೇಖಕರ ಬಗ್ಗೆ'],
  ml: ['അധ്യായം', 'പകർപ്പവകാശം', 'എഴുത്തുകാരനെക്കുറിച്ച്'], ur: ['باب', 'حقوق اشاعت', 'مصنف کے بارے میں'], ks: ['باب', 'کاپی رائٹ', 'مصنف متعلق'], sd: ['باب', 'اشاعت جا حق', 'ليکڪ بابت'],
  mni: ['ꯄꯟꯗꯨꯞ', 'ꯀꯣꯄꯤꯔꯥꯏꯠ', 'ꯏꯕ ꯃꯤꯒꯤ ꯃꯔꯃꯗ'], sat: ['ᱦᱟᱹᱴᱤᱧ', 'ᱠᱚᱯᱤᱨᱟᱭᱤᱴ', 'ᱚᱱᱚᱞᱤᱭᱟᱹ ᱵᱟᱵᱚᱛ'],
};
describe("the book's pages before and after its chapters, named in its own language", () => {
  it('ಸೂಚಿ is the index at the back, and an everyday word anywhere else', async () => {
    const g = await txt(['ಅಧ್ಯಾಯ ೧: ದಡ', EN, 'ಸೂಚಿ', EN, 'ಅಧ್ಯಾಯ ೨: ಮಳೆ', EN, 'ಗ್ರಂಥಸೂಚಿ', EN, 'ಸೂಚಿ', EN]);
    expect(shape(g)).toEqual([['body:chapter', 'ದಡ'], ['body:chapter', 'ಮಳೆ'], ['back:appendix', 'ಗ್ರಂಥಸೂಚಿ'], ['back:appendix', 'ಸೂಚಿ']]);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  for (const [lang, [w, rights, author]] of Object.entries(PAGES)) it(lang + ': the rights page and the page about the author are those pages, and no empty one stands beside them', async () => {
    const own = OWN[lang] ? (OWN[lang] + '. ').repeat(3) : w + ' ' + EN;
    const g = await word([[rights, true], [w + ' ' + w + ' 2026'], [w + ' 1: ' + rights.split(' ')[0], true], [own], [w + ' 2: ' + author.split(' ')[0], true], [own], [author, true], [own]]);
    expect(written(g).map((s) => s.kind + ':' + s.type)).toEqual(['front:copyright', 'body:chapter', 'body:chapter', 'back:aboutauthor']);
    expect(g.secs.filter((s) => s.type === 'aboutauthor' || s.type === 'copyright').length).toBe(2);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('an afterword is one in a book that counts its chapters; as a chapter\'s name in one that does not, it is that chapter', async () => {
    const last = await word([['అధ్యాయం ౧: రేవు', true], [TE], ['అధ్యాయం ౨: పాట', true], [TE], ['చివరి మాట', true], [TE]]);
    expect(shape(last).pop()).toEqual(['back:appendix', 'చివరి మాట']);
    for (const name of ['చివరి మాట', 'ముగింపు']) expect(shape(await word([['రేవు', true], [TE], ['పాట', true], [TE], [name, true], [TE]])).pop()).toEqual(['body:chapter', name]);
  }, 120_000);
});

describe('the title page', () => {
  const rest: P[] = [['అధ్యాయం ౧: దీపం', true], [TE], ['అధ్యాయం ౨: పాట', true], [TE]];
  const front: P[] = [['నది ఒడ్డున దీపం', true], ['సుజాత రావు'], ['నవల'], ['ప్రచురణ వివరాలు', true], ['నది ఒడ్డున దీపం'], ['రచన: సుజాత రావు']];
  it("the book's own title as a heading over the author and \"a novel\" is the title page, and the author is no subtitle", async () => {
    const g = await word([...front, ...rest]);
    expect(shape(g)).toEqual([['front:copyright', 'Copyright'], ['body:chapter', 'దీపం'], ['body:chapter', 'పాట']].map((x, i) => (i ? x : [x[0], shape(g)[0]![1]])));
    expect([meta(g).title, meta(g).subtitle || '', meta(g).author]).toEqual(['నది ఒడ్డున దీపం', '', 'సుజాత రావు']);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('the title said again under itself is no text of a preface named after the book', async () => {
    const p = (t: string) => '<p>' + t + '</p>', T = 'ನದಿಯಾಚೆಯ ಹಾಡು';
    const body = '<h1>' + T + '</h1>' + [T, 'ವಸುಧಾ ಕಿರಣ್', 'ಕಾಳಿಂಗಿ ನದಿಯ ದಡದ ಒಂದು ಕಥೆ', 'ಮುನ್ನುಡಿ', EN, 'ಅಧ್ಯಾಯ ೧: ದಡ', EN, 'ಅಧ್ಯಾಯ ೨: ಮಳೆ', EN].map(p).join('');
    const opf = '<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>' + T + '</dc:title><dc:creator>ವಸುಧಾ ಕಿರಣ್</dc:creator></metadata><manifest><item id="c0" href="c0.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="c1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="c0"/><itemref idref="c1"/></spine></package>';
    const e = await epub([{ title: T, body: '<section epub:type="titlepage" class="titlepage"><h1 class="title">' + T + '</h1><p class="author">ವಸುಧಾ ಕಿರಣ್</p></section>' }, { title: 'c1.xhtml', body }], { 'OEBPS/content.opf': opf });
    for (const g of [await importFile('book.html', null, '<html><head><title>' + T + '</title><meta name="author" content="ವಸುಧಾ ಕಿರಣ್"/></head><body>' + body + '</body></html>'), await importFile('book.epub', e, '')]) {
      expect(shape(g)).toEqual([['front:preface', 'ಮುನ್ನುಡಿ'], ['body:chapter', 'ದಡ'], ['body:chapter', 'ಮಳೆ']]);
      expect([meta(g).title, meta(g).author]).toEqual([T, 'ವಸುಧಾ ಕಿರಣ್']);
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('a heading the book says nothing more about is not taken for it', async () => {
    const g = await word([['నది ఒడ్డున దీపం', true], ['ఊరి జ్ఞాపకం'], ...rest]);
    expect(text(g) + shape(g).join()).toContain('నది ఒడ్డున దీపం');
    expect(meta(g).title).not.toBe('నది ఒడ్డున దీపం');
  }, 120_000);
  it("an author's name under the title is not its subtitle too, in a Word file that names both in its details", async () => {
    const core = '<?xml version="1.0"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>The Salt Quay</dc:title><dc:creator>Mira Okonjo</dc:creator></cp:coreProperties>';
    const g = await importFile('b.docx', await docx([wp('The Salt Quay'), wp('Mira Okonjo'), wp('Chapter 1: Fog', true), wp(EN), wp('Chapter 2: Rain', true), wp(EN)].join(''), { 'docProps/core.xml': core }), '');
    expect([meta(g).title, meta(g).subtitle || '', meta(g).author]).toEqual(['The Salt Quay', '', 'Mira Okonjo']);
  }, 120_000);
  it('the name that opens the page about the author, on a line under the first heading, says whose book it is and that the words over it are its title', async () => {
    const book = (name: string) => ['The Salt Quay', name, 'A story of the river', 'Chapter 1: Fog', EN, 'Chapter 2: Rain', EN, 'About the Author', 'Mira Okonjo lives by the sea and mends boats.'];
    const mark = (l: string) => (/^(?:The Salt|Chapter|About)/.test(l) ? '# ' + l : l);
    for (const g of [await md(book('Mira Okonjo').map(mark)), await txt(book('Mira Okonjo'))]) {
      expect([meta(g).title, meta(g).subtitle, meta(g).author]).toEqual(['The Salt Quay', 'A story of the river', 'Mira Okonjo']);
      expect(shape(g)).toEqual([['body:chapter', 'Fog'], ['body:chapter', 'Rain'], ['back:aboutauthor', 'About the Author']]);
      expect(figures(g)).toEqual(CLEAR);
    }
    const other = await md(book('Harbour Lights').map(mark));
    expect([meta(other).title, meta(other).author]).toEqual(['book', '']);
    expect(text(other)).toContain('Harbour Lights');
  }, 120_000);
});

describe('a plain file that says at its head what it is', () => {
  const RULE = '═'.repeat(60);
  const tail = (w: string, prose: string) => [w + ' १: घाट', prose, w + ' २: गीत', prose].join('\n\n');
  const head = (by: string) => [RULE, 'नदी किनारको बत्ती', 'एउटा गाउँको कथा', by + ' · पाटन साहित्य · ISBN 978-0-306-40615-7', 'Language: ne-IN · Direction: LTR', 'Words: 5200 · Footnotes: 0', RULE].join('\n');
  it('the title above "By <name> · <press> · ISBN" is the title, not the file\'s name', async () => {
    const g = await importFile('book-ne.txt', null, head('By सरिता राई') + '\n\n' + tail('अध्याय', NE));
    expect([meta(g).title, meta(g).subtitle, meta(g).author, meta(g).language]).toEqual(['नदी किनारको बत्ती', 'एउटा गाउँको कथा', 'सरिता राई', 'ne']);
    expect(meta(g).isbn).toContain('978');
    expect(written(g).map((s) => s.type)).toEqual(['chapter', 'chapter']);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('the same in English, and the plain "By <name>" in letters without capitals', async () => {
    const g = await importFile('draft-7.txt', null, ['The Salt Quay\nA Village Story\nBy Mira Okonjo · Harbour Press · ISBN 978-0-306-40615-7', 'Chapter 1: Fog', EN, 'Chapter 2: Rain', EN].join('\n\n'));
    expect([meta(g).title, meta(g).author]).toEqual(['The Salt Quay', 'Mira Okonjo']);
    const t = await importFile('draft-8.txt', null, ['నది ఒడ్డున దీపం', 'By సుజాత రావు', 'అధ్యాయం ౧: రేవు', TE, 'అధ్యాయం ౨: పాట', TE].join('\n\n'));
    expect([meta(t).title, meta(t).author]).toEqual(['నది ఒడ్డున దీపం', 'సుజాత రావు']);
  }, 120_000);
  it('opening prose is no credit block', async () => {
    const g = await importFile('draft-9.txt', null, ['The fog came in\nBy noon it had covered the quay · and the mill', 'Chapter 1: Fog', EN, 'Chapter 2: Rain', EN].join('\n\n'));
    expect(meta(g).title).toBe('draft 9');
    expect(text(g)).toContain('The fog came in');
  }, 120_000);
  it('"Language: <code>" helps only where the text does not say surely, and only in its own script', async () => {
    const names = 'सरिता प्रतीक्षा दीपेन्द्र नारायण बागमती पाटन शंखमूल गोरखा पोखरा धनगढी इलाम झापा';
    const lang = async (line: string, body: string) => meta(await importFile('x.txt', null, [line, 'Chapter 1', body, 'Chapter 2', body].join('\n\n'))).language;
    expect(await lang('Language: ne-IN', names)).toBe('ne');
    expect(await lang('Language: ne-IN', TE)).toBe('te');
    expect(await lang('Language: fr', HI + ' ' + HI)).toBe('hi');
    expect(await lang('Language: a gift of the river', names)).toBe('en');
    expect(await lang('Language: te', names)).toBe('en');
  }, 120_000);
});

describe('Nepali and its neighbours', () => {
  const lang = (g: Got['api'], t: string) => (g.detectLanguageInText!(t) || {}) as { code?: string; strong?: boolean };
  it('को standing apart and कि are Nepali words too: a Nepali text full of them is Nepali, surely', async () => {
    const g = await txt([EN, EN]);
    const ne = 'उनले १९७४ को पुरानो खाता खोले र भने कि पाटन को घाट यो सालको बाढीमा डुबेको थियो। शंखमूल घाट, पाटन को ढुंगामा बसेर उनी सोच्थे कि नदी को आवाज पनि एउटा सम्झना हो।';
    expect(lang(g.api, ne.repeat(6))).toMatchObject({ code: 'ne', strong: true });
    expect(lang(g.api, HI.repeat(6))).toMatchObject({ code: 'hi', strong: true });
    expect(lang(g.api, (HI + ' राम को बताओ कि यो और र दोनों छ शब्द पुराने हैं। ').repeat(6))).toMatchObject({ code: 'hi' });
  }, 120_000);
});

describe('a scene break drawn as a ruled line', () => {
  const O = ' xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office"';
  const rule = '<w:p><w:r><w:pict' + O + '><v:rect style="width:0;height:1.5pt" o:hralign="center" o:hrstd="t" o:hr="t"/></w:pict></w:r></w:p>';
  const border = (t: string, sides = '<w:bottom w:val="single" w:sz="6" w:space="1" w:color="auto"/>') => '<w:p><w:pPr><w:pBdr>' + sides + '</w:pBdr></w:pPr>' + (t ? '<w:r><w:t>' + xml(t) + '</w:t></w:r>' : '') + '</w:p>';
  const sub = '<w:p><w:pPr><w:outlineLvl w:val="1"/></w:pPr><w:r><w:t>The Mill</w:t></w:r></w:p>';
  const A = 'The boats came in before dark and nobody spoke on the quay.', B = 'In the morning the fog had gone and the mill was turning.';
  const w = async (body: string) => importFile('b.docx', await docx(wp('Chapter One', true) + body + wp('Chapter Two', true) + wp(EN)), '');
  it('Word: the horizontal line, the border Word makes of "---", on an empty paragraph and under the words above', async () => {
    for (const body of [wp(A) + rule + wp(B), wp(A) + border('') + wp(B), border(A) + wp(B), wp(A) + rule + sub + wp(B)]) {
      const g = await w(body);
      expect(breaks(g)).toBe(1);
      expect(text(g).indexOf('***')).toBeGreaterThan(text(g).indexOf(A));
      expect(text(g).indexOf('***')).toBeLessThan(text(g).indexOf(B));
      expect(figures(g)).toEqual(CLEAR);
      const row = g.tally.rows.find((r) => r.key === 'breaks')!;
      expect([row.file, row.book]).toEqual([1, 1]);
    }
  }, 120_000);
  it('Word: a frame, a line of a form, a rule under a heading, at a chapter\'s end or beside a typed break adds none', async () => {
    const box = ['top', 'left', 'bottom', 'right'].map((s) => '<w:' + s + ' w:val="single" w:sz="4"/>').join('');
    for (const [body, n] of [[wp(A) + border(A, box) + wp(B), 0], [border('Name and address') + wp(B), 0], [rule + wp(A) + wp(B), 0], [wp(A) + wp(B) + rule, 0], [wp(A) + rule + wp('* * *') + wp(B), 1]] as [string, number][]) expect(breaks(await w(body))).toBe(n);
  }, 120_000);
  it('OpenDocument: the "Horizontal Line" style and a border under the words', async () => {
    const auto = '<style:style style:name="P9" style:family="paragraph"><style:paragraph-properties fo:border-bottom="0.5pt solid #000000" fo:border-top="none" fo:border-left="none" fo:border-right="none"/></style:style>';
    const h = (t: string) => '<text:h text:outline-level="1">' + t + '</text:h>';
    for (const body of [op(A) + '<text:p text:style-name="Horizontal_20_Line"/>' + op(B), '<text:p text:style-name="P9">' + A + '</text:p>' + op(B)]) {
      const g = await importFile('b.odt', await odt(h('Chapter One') + body + h('Chapter Two') + op(EN), auto), '');
      expect(breaks(g)).toBe(1);
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('an EPUB: the rule that opens the page\'s notes is the notes\' own', async () => {
    const g = await importFile('b.epub', await epub([{ title: 'One', body: '<h1>Chapter One</h1><p>' + A + '<a href="#fn1" id="r1" epub:type="noteref" role="doc-noteref">1</a></p><hr/><p>' + B + '</p><section id="footnotes" class="footnotes" epub:type="footnotes"><hr/><aside epub:type="footnote" id="fn1"><p><a href="#r1" role="doc-backlink">1</a>. A quay is a landing place.</p></aside></section>' }, { title: 'Two', body: '<h1>Chapter Two</h1><p>' + EN + '</p>' }]), '');
    expect(breaks(g)).toBe(1);
    expect(text(g)).toContain('A quay is a landing place.');
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
});

describe('notes at the end of a text file with no label over them', () => {
  const book = (a: string, b: string, end: string[]) => txt(['Chapter 1: Fog', 'The boats came to the quay' + a + ' before dark and nobody spoke.', 'Chapter 2: Rain', 'The mill' + b + ' was turning when the rain began to fall.', ...end]);
  it('are notes when every number stands once in the text, in order', async () => {
    const g = await book('[1]', '[2]', ['[1] A landing place.', '[2] It ground barley\nuntil 1950.']);
    expect(text(g)).toContain('quay[^1] before');
    expect(text(g)).toContain('[^2]: It ground barley until 1950.');
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('two marks side by side, and a second paragraph in a note that is not the last', async () => {
    const g = await book('[1][2]', '[3]', ['[1] A landing place.', 'It is of stone.', '[2] By hand.', '[3] It ground barley.']);
    expect(text(g)).toContain('quay[^1][^2] before');
    expect(text(g)).toContain('A landing place. It is of stone.');
    expect(text(g)).toContain('[^3]: It ground barley.');
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('and stay text otherwise: a list of sources, a number cited twice, one missing, text after them', async () => {
    const N = ['[1] A landing place.', '[2] It ground barley.'];
    for (const g of [await book('[1]', '[2]', ['References', ...N]), await book('[1]', '[1]', N), await book('[2]', '[1]', N), await book('[1]', '', N), await book('[1]', '[2]', [...N, 'And so the winter came and went, and nobody spoke of it.']), await book('[1984]', '[1]', [N[0]!])]) {
      expect(text(g)).not.toContain('[^');
      expect(text(g)).toContain('[1] A landing place.');
    }
  }, 120_000);
});

describe('verse set as a quotation keeps its lines', () => {
  const L = ['The river takes the light', 'and gives it back at dawn', 'to anyone who waits'];
  const quoted = L.map((l, i) => '> ' + l + (i < L.length - 1 ? '\\' : '')).join('\n');
  const styles = '<?xml version="1.0"?><w:styles ' + W_NS + '><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/></w:style><w:style w:type="paragraph" w:styleId="BlockText"><w:name w:val="Block Text"/></w:style></w:styles>';
  it('from Word (Block Text), a web page, an EPUB and OpenDocument', async () => {
    const d = await importFile('b.docx', await docx(wp('Chapter One', true) + '<w:p><w:pPr><w:pStyle w:val="BlockText"/></w:pPr>' + L.map((l) => '<w:r><w:t>' + l + '</w:t></w:r>').join('<w:r><w:br/></w:r>') + '</w:p>' + wp(EN), { 'word/styles.xml': styles }), '');
    const html = '<h1>Chapter One</h1><blockquote><p>' + L.join('<br/>') + '</p></blockquote><p>' + EN + '</p>';
    const w = await importFile('b.html', null, page(html));
    const e = await importFile('b.epub', await epub([{ title: 'x', body: html }]), '');
    const o = await importFile('b.odt', await odt('<text:h text:outline-level="1">Chapter One</text:h><text:p text:style-name="Quotations">' + L.join('<text:line-break/>') + '</text:p>' + op(EN)), '');
    for (const g of [d, w, e, o]) { expect(text(g)).toContain(quoted); expect(figures(g)).toEqual(CLEAR); }
  }, 120_000);
});
