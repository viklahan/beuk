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
type Page = [string, string, string, string, string, string];
const rest = ([, a, h, t, r, w]: Page) => ['# ' + r, '© 2026 ' + a, h + ', ' + t, `# ${w} 1: 1914`, EN, `# ${w} 2: 1915`, EN];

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
  it('a sentence under the page stays in the book', async () => {
    const [T, A, H, town] = BOOKS.hi!, said = 'यह उपन्यास एक नदी और उसके किनारे बसे लोगों की कहानी है, जो हर बाढ़ के बाद लौट आते हैं।';
    const g = await md(['# ' + T, T, A, H, town, said, ...rest(BOOKS.hi!)]);
    expect(meta(g)).toEqual([T, '', A]);
    expect(text(g)).toContain(said);
    expect(figures(g)).toEqual(CLEAR);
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
