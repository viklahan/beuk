// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, docx, figures, importFile, setupImport, wp, written, type Got } from './import-given';

/* 2026-12-26 — the title page of a file that declares no title (Markdown, plain text): the title, the title again, the author's name with no
   "By", the publishing house, its town, the year. The book took the file's name for its title and the page became a preface, or the
   publishing house became the subtitle. The author's line is known by the copyright page, or by the page about the author.
   Every name, house and town here is made up for the test. */
beforeAll(async () => { await setupImport('import-title-page-lines'); }, 180_000);

const EN = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const meta = (g: Got) => { const m = (g.api.snapshotBookDoc!() as { meta: Record<string, string> }).meta; return [m.title, m.subtitle || '', m.author || '']; };
const types = (g: Got) => written(g).map((s) => s.type);
const text = (g: Got) => g.secs.map((s) => s.content || '').join('\n\n');
const FILE = 'book', md = (ls: string[]) => importFile(FILE + '.md', null, ls.join('\n\n')), txt = (ls: string[]) => importFile(FILE + '.txt', null, ls.map((l) => l.replace(/^# /, '')).join('\n\n'));

/* language: title, author, house, town, the copyright page's name, the word for a chapter */
const BOOKS: Record<string, [string, string, string, string, string, string]> = {
  en: ['The Salt Quay', 'Mira Okonjo', 'Harbour Press', 'Northbridge', 'Copyright', 'Chapter'],
  as: ['নৈপাৰৰ চাকি', 'ৰূপালী ডেকা', 'কপৌ প্ৰকাশন', 'সোণপুৰ', 'স্বত্বাধিকাৰ', 'অধ্যায়'],
  bn: ['ঘাটের বাতি', 'রূপা সেনগুপ্ত', 'শিউলি প্রকাশনী', 'নদীগ্রাম', 'স্বত্বাধিকার', 'অধ্যায়'],
  brx: ['दैमानि बाथि', 'रुपालि बसुमतारी', 'बाथौ प्रकाशन', 'दैमागुरि', 'कॉपीराइट', 'अध्याय'],
  doi: ['नदी दा दीआ', 'कमला शर्मा', 'तवी प्रकाशन', 'रामपुर', 'कापीराइट', 'अध्याय'],
  gu: ['નદીનો દીવો', 'હેતલ પટેલ', 'કિનારો પ્રકાશન', 'રામપુર', 'કૉપીરાઇટ', 'પ્રકરણ'],
  hi: ['नदी का दीया', 'कमला वर्मा', 'किनारा प्रकाशन', 'रामपुर', 'स्वत्वाधिकार', 'अध्याय'],
  kn: ['ನದಿಯ ದೀಪ', 'ವಸುಧಾ ರಾವ್', 'ತೀರ ಪ್ರಕಾಶನ', 'ರಾಂಪುರ', 'ಗ್ರಂಥಸ್ವಾಮ್ಯ', 'ಅಧ್ಯಾಯ'],
  kok: ['न्हंयेचो दिवो', 'सुनिता गांवकार', 'दर्या प्रकाशन', 'रामपूर', 'कॉपीराइट', 'अध्याय'],
  ks: ['دٔریاوُک ژونٛگ', 'مہتاب بیگم', 'چنار پبلشرز', 'رامپور', 'کاپی رائٹ', 'باب'],
  mai: ['नदीक दीप', 'कमला झा', 'कोसी प्रकाशन', 'रामपुर', 'कॉपीराइट', 'अध्याय'],
  ml: ['പുഴയിലെ വിളക്ക്', 'ലീല മേനോൻ', 'തീരം പ്രസിദ്ധീകരണം', 'രാംപൂർ', 'പകർപ്പവകാശം', 'അധ്യായം'],
  mni: ['ꯇꯨꯔꯦꯜꯒꯤ ꯃꯩꯔꯥ', 'ꯂꯩꯃꯥ ꯆꯅꯨ', 'ꯂꯣꯛꯇꯥꯛ ꯐꯣꯡꯗꯣꯛ', 'ꯔꯥꯝꯄꯨꯔ', 'Copyright', 'ꯄꯟꯗꯨꯞ'],
  mr: ['नदीचा दिवा', 'कमल जोशी', 'किनारा प्रकाशन', 'रामपूर', 'सर्व हक्क सुरक्षित', 'प्रकरण'],
  ne: ['नदीको बत्ती', 'सरिता राई', 'किनार प्रकाशन', 'रामपुर', 'प्रतिलिपि अधिकार', 'अध्याय'],
  or: ['ନଦୀର ଦୀପ', 'ସୁନୀତା ଦାସ', 'କୂଳ ପ୍ରକାଶନୀ', 'ରାମପୁର', 'ସ୍ୱତ୍ୱାଧିକାର', 'ଅଧ୍ୟାୟ'],
  pa: ['ਨਦੀ ਦਾ ਦੀਵਾ', 'ਕਮਲਜੀਤ ਕੌਰ', 'ਕੰਢਾ ਪ੍ਰਕਾਸ਼ਨ', 'ਰਾਮਪੁਰ', 'ਕਾਪੀਰਾਈਟ', 'ਅਧਿਆਇ'],
  sa: ['नदीदीपः', 'माधवी शास्त्री', 'तीरप्रकाशनम्', 'रामपुरम्', 'स्वत्वाधिकारः', 'अध्यायः'],
  sat: ['ᱜᱟᱰᱟ ᱨᱮᱱᱟᱜ ᱢᱟᱨᱥᱟᱞ', 'ᱥᱩᱱᱤᱛᱟ ᱢᱩᱨᱢᱩ', 'ᱥᱟᱞᱜᱟ ᱪᱷᱟᱯᱟ ᱯᱨᱚᱠᱟᱥᱚᱱ', 'ᱨᱟᱢᱯᱩᱨ', 'Copyright', 'ᱦᱟᱹᱴᱤᱧ'],
  sd: ['درياھ جو ڏيئو', 'سنڌيا راڻي', 'ڪنارو پبليڪيشن', 'رامپور', 'ڪاپي رائيٽس', 'باب'],
  ta: ['நதியின் விளக்கு', 'மீனா சுந்தரம்', 'கரை பதிப்பகம்', 'ராம்பூர்', 'பதிப்புரிமை', 'அத்தியாயம்'],
  te: ['నది దీపం', 'సుజాత రావు', 'తీరం ప్రచురణలు', 'రాంపురం', 'గ్రంథస్వామ్యం', 'అధ్యాయం'],
  ur: ['دریا کا چراغ', 'نسرین بیگم', 'کنارہ پبلشرز', 'رامپور', 'کاپی رائٹ', 'باب'],
};
/* a chapter's text: باب is a chapter in Kashmiri, Sindhi and Urdu, and a door in Arabic, so theirs is written in the language */
const OWN: Record<string, string> = { ks: 'اوٚس اَکھ لوٗکھ تہٕ دٔریاو منٛز چھُ کتھ ہٕنٛز', sd: 'سنڌو درياھ جي ڪھاڻي ۽ ڳوٺ ۾ ماڻھو آهي', ur: 'دریا کے کنارے کی کہانی ٹھہرے ہیں' };
type Page = [string, string, string, string, string, string];
const prose = (b: Page) => { const own = OWN[Object.keys(BOOKS).find((k) => BOOKS[k] === b)!]; return own ? (own + ' ').repeat(9).trim() + '. ' + EN : EN; };
const rest = (b: Page) => { const [, a, h, t, r, w] = b; return ['# ' + r, '© 2026 ' + a, h + ', ' + t, `# ${w} 1: 1914`, prose(b), `# ${w} 2: 1915`, prose(b)]; };

describe('the title page of a file that declares no title', () => {
  it('is tried in English and the 22 languages', () => { expect(Object.keys(BOOKS)).toHaveLength(23); });
  for (const [lang, b] of Object.entries(BOOKS)) {
    const [T, A, H, town] = b;
    it(lang + ': the title, not the file\'s name; the author; the house, its town and the year are no subtitle and no preface', async () => {
      for (const page of [['# ' + T, T, A, H, town, '2026'], ['# ' + T, T, A, H, town], ['# ' + T, T, A, H + ', ' + town], ['# ' + T, '*' + T + '*', A, '*' + H + '*'], ['# ' + T, A, H]]) for (const file of [md, txt]) {
        const g = await file([...page, ...rest(b)]);
        expect(meta(g), page.join(' / ')).toEqual([T, '', A]);
        expect(types(g)).toEqual(['copyright', 'chapter', 'chapter']);
        expect(figures(g)).toEqual(CLEAR);
      }
    }, 120_000);
  }
  it('the author is known by the page about the author too, and the title then takes a line between them as its subtitle', async () => {
    const [, A, H, town] = BOOKS.en!;
    const about = ['# About the Author', A + ' lives by the sea and mends boats.'];
    for (const file of [md, txt]) {
      const g = await file(['# The Salt Quay', 'The Salt Quay', 'A Story of the River', A, H, town, '2026', '# Chapter 1: Fog', EN, '# Chapter 2: Rain', EN, ...about]);
      expect(meta(g)).toEqual(['The Salt Quay', 'A Story of the River', A]);
      expect(types(g)).toEqual(['chapter', 'chapter', 'aboutauthor']);
    }
  }, 120_000);
  it('a sentence under the page, or between the title and the author, stays in the book', async () => {
    const [T, A, H, town] = BOOKS.hi!, said = 'यह उपन्यास एक नदी और उसके किनारे बसे लोगों की कहानी है, जो हर बाढ़ के बाद लौट आते हैं।';
    for (const page of [[A, H, town, said], [said, A, H, town]]) {
      const g = await md(['# ' + T, T, ...page, ...rest(BOOKS.hi!)]);
      expect(meta(g)).toEqual([T, '', A]);
      expect(text(g)).toContain(said);
      expect(types(g)).toEqual(['copyright', 'dedication', 'chapter', 'chapter']);
      expect(text(g).split(H)).toHaveLength(2); /* the house stands on the copyright page alone */
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('a Word file that declares nothing is read the same', async () => {
    const [T, A, H, town] = BOOKS.te!;
    const g = await importFile('book.docx', await docx([wp(T, true), ...[T, A, H, town].map((l) => wp(l)), ...rest(BOOKS.te!).map((l) => wp(l.replace(/^# /, ''), l[0] === '#'))].join('')), '');
    expect(meta(g)).toEqual([T, '', A]);
    expect(types(g)).toEqual(['copyright', 'chapter', 'chapter']);
  }, 120_000);
});

describe('what is not such a page stays as it was', () => {
  const [, A, H, town] = BOOKS.en!, story = ['# Chapter 1: Fog', EN, '# Chapter 2: Rain', EN];
  it('no page of the book names the author: the file\'s name, and every line kept', async () => {
    const g = await md(['# The Salt Quay', 'The Salt Quay', A, H, town, '2026', ...story]);
    expect(meta(g)).toEqual([FILE, '', '']);
    for (const l of [A, H, town]) expect(text(g)).toContain(l);
  }, 120_000);
  it('the house that holds the copyright is not the author', async () => {
    const g = await md(['# The Salt Quay', 'The Salt Quay', H, town, '# Copyright', '© 2026 ' + H, ...story]);
    expect(meta(g)[2]).toBe('');
    expect(text(g)).toContain(H);
  }, 120_000);
  it('a page of prose signed by the author is a page of the book', async () => {
    const g = await md(['# A Word Before We Start', EN, 'I have tried to write it as it was told to me.', A, '# Copyright', '© 2026 ' + A, ...story]);
    expect(meta(g)).toEqual([FILE, '', '']);
    expect(written(g).map((s) => s.title)).toContain('A Word Before We Start');
    expect(text(g)).toContain('I have tried to write it');
  }, 120_000);
  it('"House" in a subtitle does not make it a publishing house', async () => {
    const g = await md(['# The Salt Quay', 'The House by the River', 'By ' + A, '# Copyright', '© 2026 ' + A, ...story]);
    expect(meta(g)).toEqual(['The Salt Quay', 'The House by the River', A]);
  }, 120_000);
  it('a file that declares its title keeps it', async () => {
    const g = await importFile('book.md', null, ['---\ntitle: The Long Quay\nauthor: ' + A + '\n---', '# The Salt Quay', 'The Salt Quay', A, H, '# Copyright', '© 2026 ' + A, ...story].join('\n\n'));
    expect(meta(g)[0]).toBe('The Long Quay');
  }, 120_000);
});

/* 2026-12-28 — the title set as the first heading of a Markdown file, with the subtitle as the heading or the line under it. Every shape below
   was tried on the page before this: the title was the file's name, and the heading an empty preface, an empty chapter 1, or in the book nowhere. */
const SUBTITLE: Record<string, string> = {
  en: 'A Story of the River', as: 'নৈপাৰৰ এখন গাঁৱৰ কাহিনী', bn: 'নদীর ধারে একটি গ্রামের কাহিনী', brx: 'दैमा सेराव मोनसे गामिनि सल', doi: 'इक ग्रां दी कत्थ', gu: 'નદી કિનારે એક ગામની વાત', hi: 'एक गाँव की कहानी', kn: 'ನದಿ ದಡದ ಒಂದು ಊರಿನ ಕಥೆ',
  kok: 'न्हंये देगेवयल्या एका गांवाची काणी', ks: 'دٔریاوس پؠٹھ اکہِ گامٕچ کَتھ', mai: 'नदी कातक एकटा गामक कथा', ml: 'പുഴയോരത്തെ ഒരു ഗ്രാമത്തിന്റെ കഥ', mni: 'ꯇꯨꯔꯦꯜ ꯃꯄꯥꯟꯒꯤ ꯈꯨꯡꯒꯪ ꯑꯃꯒꯤ ꯋꯥꯔꯤ', mr: 'नदीकाठच्या एका गावाची गोष्ट', ne: 'नदी किनारको एउटा गाउँको कथा', or: 'ନଦୀ କୂଳର ଗୋଟିଏ ଗାଁର କଥା',
  pa: 'ਇੱਕ ਪਿੰਡ ਦੀ ਕਹਾਣੀ', sa: 'नदीतीरे स्थितस्य ग्रामस्य कथा', sat: 'ᱢᱤᱫ ᱟᱹᱛᱩ ᱨᱮᱱᱟᱜ ᱠᱟᱹᱦᱱᱤ', sd: 'هڪ ڳوٺ جي ڪهاڻي', ta: 'ஆற்றங்கரையில் ஒரு கிராமத்தின் கதை', te: 'నది ఒడ్డున ఒక ఊరి కథ', ur: 'ایک گاؤں کی کہانی',
};
const RTL = new Set(['ks', 'sd', 'ur']), set = (lang: string, l: string) => (RTL.has(lang) ? '\u200F' + l + '\u200F' : l); /* as a right-to-left editor leaves its unseen marks round a line */
const titles = (g: Got) => written(g).map((s) => s.title);

describe('the title set as the first heading of a Markdown file', () => {
  for (const [lang, b] of Object.entries(BOOKS)) {
    const [T, , , , , w] = b, sub = SUBTITLE[lang]!;
    it(lang + ': the title, and the subtitle as a heading or a line under it, over numbered chapters', async () => {
      const ch = (h: string) => [`${h} ${w} 1: 1914`, prose(b), `${h} ${w} 2: 1915`, prose(b)], t2 = set(lang, sub);
      const shapes: [string[], string][] = [
        [['# ' + T, ...ch('##')], ''], [['# ' + T, ...ch('#')], ''],
        [['# ' + T, '## ' + t2, ...ch('##')], sub], [['# ' + T, '### ' + t2, ...ch('##')], sub],
        [['# ' + T, t2, ...ch('##')], sub], [['# ' + T, '*' + sub + '*', ...ch('##')], sub],
      ];
      for (const [page, want] of shapes) {
        const g = await md(page);
        expect(meta(g), page.slice(0, 3).join(' / ')).toEqual([T, want, '']);
        expect(types(g)).toEqual(['chapter', 'chapter']);
        expect(figures(g)).toEqual(CLEAR);
      }
      const plain = await txt([T, t2, `${w} 1: 1914`, prose(b), `${w} 2: 1915`, prose(b)]); /* a text file has no headings: its first lines say it */
      expect(meta(plain)).toEqual([T, sub, '']);
      expect(figures(plain)).toEqual(CLEAR);
    }, 120_000);
    it(lang + ': the subtitle between the title and the author, and under the author', async () => {
      const [, A, H, town] = b;
      for (const page of [['# ' + T, set(lang, sub), set(lang, A), H, town], ['# ' + T, '## ' + sub, A], ['# ' + T, A, sub, H, town, '2026']]) for (const file of [md, txt]) {
        const g = await file([...page.map((l) => (file === txt ? l.replace(/^## /, '') : l)), ...rest(b)]);
        expect(meta(g), page.join(' / ')).toEqual([T, sub, A]);
        expect(types(g)).toEqual(['copyright', 'chapter', 'chapter']);
        expect(figures(g)).toEqual(CLEAR);
      }
    }, 120_000);
  }
  const deep = ['## Fog', EN, '## Rain', EN];
  it('over chapters one level down that have no numbers it is the title, not an empty chapter 1', async () => {
    for (const page of [['# The Salt Quay', ...deep], ['# رصيف الملح', '### \u200Fقصة قرية على النهر\u200F', '## الضباب', EN, '## المطر', EN]]) {
      const g = await md(page);
      expect(meta(g)[0]).toBe(page[0]!.slice(2));
      expect(written(g).map((s) => s.number)).toEqual(['1', '2']);
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('"By" as a heading or a line is the author; the title page before Parts, and before pages with a name of their own, is read too', async () => {
    const ch = ['## Chapter 1: Fog', EN, '## Chapter 2: Rain', EN];
    expect(meta(await md(['# The Salt Quay', '## A Story of the River', '## By Mira Okonjo', ...ch]))).toEqual(['The Salt Quay', 'A Story of the River', 'Mira Okonjo']);
    expect(meta(await md(['# The Salt Quay', '*A Story of the River*', 'by Mira Okonjo', ...ch]))).toEqual(['The Salt Quay', 'A Story of the River', 'Mira Okonjo']);
    const parts = await md(['# The Salt Quay', '# Part One', ...ch, '# Part Two', '## Chapter 3: Snow', EN]);
    expect([meta(parts)[0], ...types(parts)]).toEqual(['The Salt Quay', 'part', 'chapter', 'chapter', 'part', 'chapter']);
    const pages = await md(['# The Salt Quay', '## Dedication', 'For my mother', ...ch]);
    expect([meta(pages)[0], ...types(pages)]).toEqual(['The Salt Quay', 'dedication', 'chapter', 'chapter']);
  }, 120_000);
  it('a file named like its title reads the lines under it as any other file does', async () => {
    const read = (name: string, ls: string[]) => importFile(name, null, ls.join('\n\n'));
    expect(meta(await read('The Salt Quay.md', ['# The Salt Quay', '## A Story of the River', '## Chapter 1: Fog', EN, '## Chapter 2: Rain', EN]))).toEqual(['The Salt Quay', 'A Story of the River', '']);
    const g = await read('The Salt Quay.md', ['# The Salt Quay', 'Mira Okonjo', 'Harbour Press', 'Northbridge', ...rest(BOOKS.en!)]);
    expect(meta(g)).toEqual(['The Salt Quay', '', 'Mira Okonjo']);
    expect(types(g)).toEqual(['copyright', 'chapter', 'chapter']);
  }, 120_000);
  it('a publishing house over the subtitle does not take it away', async () => {
    const g = await md(['# The Salt Quay', 'Harbour Press', 'A Village Story', 'By Mira Okonjo', ...rest(BOOKS.en!)]);
    expect(meta(g)).toEqual(['The Salt Quay', 'A Village Story', 'Mira Okonjo']);
  }, 120_000);
  it('the report says the title came from the title page', async () => {
    const g = await md(['# The Salt Quay', '## A Story of the River', '## Chapter 1: Fog', EN, '## Chapter 2: Rain', EN]);
    const said = g.rep.items.filter((x) => x.kind === 'meta').map((x) => (x.data as { via?: string }).via);
    expect(said.length).toBeGreaterThan(0);
    expect(new Set(said)).toEqual(new Set(['titlepage']));
  }, 120_000);
});

describe('a file with no title, or none that is sure, imports as it did', () => {
  const about = ['# About the Author', 'Mira Okonjo lives by the sea and mends boats.'], ch = ['## Chapter 1: Fog', EN, '## Chapter 2: Rain', EN];
  const same: [string, string[], string[]][] = [
    ['a first chapter', ['# Fog', EN, '# Rain', EN], ['Fog', 'Rain']],
    ['a first chapter not yet written', ['# Fog', '# Rain', EN, '# Snow', EN], ['Fog', 'Rain', 'Snow']],
    ['a first chapter with sections', ['# The Arrival', EN, '## Morning', EN, '## Evening', EN], ['The Arrival', 'Morning', 'Evening']],
    ['a first chapter that opens on a place', ['# The Arrival', 'Lisbon 1914', '## Morning', EN, '## Evening', EN], ['The Arrival', 'Morning', 'Evening']],
    ['a numbered first chapter', ['# Chapter 1: Fog', EN, '# Chapter 2: Rain', EN], ['Fog', 'Rain']],
    ['a poem under its poet\'s name', ['# Morning', 'Mira Okonjo', 'The boats go out', 'before the light', 'and nobody waves', 'from the wall', '# Evening', 'The boats come in', 'and nobody counts', ...about], ['Morning', 'Evening', 'About the Author']],
    ['poems, each under a name', ['# Morning', 'Mira Okonjo', 'The boats go out', '# Evening', 'Mira Okonjo', 'The boats come in', ...about], ['Morning', 'Evening', 'About the Author']],
    ['a page of prose before chapter 1', ['# Before We Start', EN, ...ch], ['Before We Start', 'Fog', 'Rain']],
    ['a heading over a name, with nothing to say whose it is', ['# The Salt Quay', 'Mira Okonjo', ...ch], ['The Salt Quay', 'Fog', 'Rain']],
    ['Parts without the word', ['# The Island', ...ch, '# The Mainland', '## Chapter 3: Snow', EN], ['Fog', 'Rain', 'Snow']],
  ];
  for (const [what, page, want] of same) it(what + ' is not the title', async () => {
    const g = await md(page);
    expect(meta(g)).toEqual([FILE, '', '']);
    expect(titles(g).filter((x) => x !== 'The Island')).toEqual(want);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('a heading that may be a name is no subtitle: the title is read, and the heading stays', async () => {
    for (const [T, A, w] of [['The Salt Quay', 'Mira Okonjo', 'Chapter'], ['नदी का दीया', 'कमला वर्मा', 'अध्याय']]) {
      const g = await md(['# ' + T, '## ' + A, `## ${w} 1: 1914`, EN, `## ${w} 2: 1915`, EN]);
      expect(meta(g)).toEqual([T, '', '']);
      expect(g.secs.map((s) => s.title)).toContain(A);
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
  it('a short line under the author\'s that may be a town stays in the book', async () => {
    const [T, A] = BOOKS.en!;
    const g = await md(['# ' + T, T, A, 'Northbridge', '# Copyright', '© 2026 ' + A, ...ch]);
    expect(meta(g)).toEqual([T, '', A]);
    expect(text(g)).toContain('Northbridge');
  }, 120_000);
  it('a heading with nothing under it keeps its words when another page follows it', async () => {
    for (const page of [['# The Salt Quay', '## Lanterns'], ['# The Salt Quay', '# Before We Start', EN]]) {
      const g = await importFile('book.md', null, ['---\ntitle: The Long Road\n---', ...page, ...ch].join('\n\n'));
      expect(meta(g)[0]).toBe('The Long Road');
      expect(g.secs.map((s) => s.title)).toEqual(expect.arrayContaining(page.filter((l) => l[0] === '#').map((l) => l.replace(/^#+ /, ''))));
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
});
