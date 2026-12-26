// @vitest-environment node
/* 2026-12-26 — more names for the pages of a book in the languages of India (the rights page, the dedication, the quotation before the
   first chapter, the thanks, the page about the author, a woman's too), and the numbers one to twenty as words. Found with eight novels
   written for testing: their front and back pages came in as a plain preface or appendix, and a Sanskrit book lost the two chapters whose
   numbers it wrote as words. Most of these names are everyday words ("rights", "thanks", "a favour", "a quotation"), so each is tried as
   well where it is a chapter's title. Every text here is made up for the test. */
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, docx, figures, importFile, setupImport, wp, written, type Got } from './import-given';

beforeAll(async () => { await setupImport('import-indic-page-names'); }, 180_000);

const EN = 'This is an ordinary paragraph of prose, long enough that nobody would take it for a heading.';
const md = (lines: string[]) => importFile('book.md', null, lines.join('\n\n'));
const word = async (ps: [string, boolean?][]) => importFile('book.docx', await docx(ps.map(([t, h]) => wp(t, h)).join('')), '');
const shape = (g: Got) => written(g).map((s) => [s.type, s.number || '', s.title]);
const text = (g: Got) => g.secs.map((s) => s.content || '').join('\n\n');

/* language: the words for its rights page, dedication, quotation, thanks and page about the author; of each, first the words that can
   only be that page, then the everyday ones, read as such a page only in a book that numbers its chapters. "_" stands for a space.
   All drafts (docs/strings-pending-signoff.md, 90). */
type Two = [string, string];
const NAMES: Record<string, [Two, Two, Two, Two, Two]> = {
  as: [['স্বত্বাধিকাৰ', ''], ['', 'উছৰ্গা উৎসৰ্গ'], ['', 'মূলমন্ত্ৰ উদ্ধৃতি'], ['কৃতজ্ঞতা_স্বীকাৰ', 'ধন্যবাদ'], ['লেখিকা_পৰিচয় লেখিকাৰ_পৰিচয় লেখিকাৰ_বিষয়ে লেখক_পৰিচিতি লেখিকা_পৰিচিতি', '']],
  bn: [['স্বত্বাধিকার', ''], ['উৎসর্গপত্র', ''], ['', 'উদ্ধৃতি'], ['', 'ধন্যবাদ'], ['লেখিকা_পরিচয় লেখকের_পরিচয় লেখিকার_পরিচয় লেখিকা_সম্পর্কে', '']],
  brx: [['कॉपीराइट', ''], ['', 'बावसोमनाय'], ['', ''], ['', 'साबायखर'], ['', '']],
  doi: [['कापीराइट', ''], ['समर्पण', ''], ['', 'उद्धरण'], ['', 'धन्नवाद'], ['लेखिका_दे_बारे_च', '']],
  gu: [['કૉપીરાઇટ કોપિરાઇટ ગ્રંથસ્વામિત્વ', ''], ['', 'સમર્પણ'], ['', 'અવતરણ સુવાક્ય'], ['ઋણસ્વીકાર', 'ધન્યવાદ'], ['લેખકનો_પરિચય લેખિકાનો_પરિચય લેખક_વિષે લેખિકા_વિષે', '']],
  hi: [['स्वत्वाधिकार प्रतिलिपि_अधिकार सर्वाधिकार_सुरक्षित', 'सर्वाधिकार'], ['', ''], ['', 'उद्धरण सूक्ति'], ['कृतज्ञता_ज्ञापन आभार_ज्ञापन आभार_प्रदर्शन', 'धन्यवाद'], ['', '']],
  kn: [['ಕಾಪಿರೈಟ್ ಗ್ರಂಥಸ್ವಾಮ್ಯ', 'ಹಕ್ಕುಗಳು'], ['', 'ಸಮರ್ಪಣೆ'], ['', 'ಉದ್ಧರಣೆ ಸೂಕ್ತಿ'], ['', 'ಧನ್ಯವಾದಗಳು ಕೃತಜ್ಞತೆ'], ['ಲೇಖಕಿಯ_ಪರಿಚಯ ಲೇಖಕ_ಪರಿಚಯ ಲೇಖಕಿ_ಪರಿಚಯ ಲೇಖಕರ_ಕುರಿತು ಲೇಖಕಿಯ_ಕುರಿತು', '']],
  kok: [['', 'हक्क'], ['', ''], ['', 'उक्ती'], ['', 'उपकार'], ['लेखिकेविशीं लेखका_विशीं लेखिके_विशीं बरोवप्या_विशीं', '']],
  ks: [['', ''], ['', ''], ['', 'اقتباس'], ['', 'شکریہ شُکریہ'], ['مصنفہ_متعلق', '']],
  mai: [['', ''], ['', ''], ['', 'उद्धरण'], ['', 'धन्यवाद'], ['लेखिकाक_परिचय लेखिकाक_विषयमे', '']],
  ml: [['', ''], ['', ''], ['ആമുഖവാക്യം', 'ഉദ്ധരണി'], ['നന്ദിപ്രകാശനം', 'നന്ദി കടപ്പാട്'], ['ഗ്രന്ഥകാരിയെക്കുറിച്ച് രചയിത്രിയെക്കുറിച്ച് ഗ്രന്ഥകർത്താവിനെക്കുറിച്ച് ഗ്രന്ഥകർത്രിയെക്കുറിച്ച് എഴുത്തുകാരനെ_കുറിച്ച് എഴുത്തുകാരിയെ_കുറിച്ച് ഗ്രന്ഥകാരനെ_കുറിച്ച് ഗ്രന്ഥകാരിയെ_കുറിച്ച്', '']],
  mni: [['', ''], ['', 'ꯀꯠꯊꯣꯀꯄ'], ['', ''], ['', 'ꯊꯥꯒꯠꯆꯔꯤ'], ['', '']],
  mr: [['कॉपीराईट सर्व_हक्क_सुरक्षित सर्व_हक्क_राखीव', 'हक्क'], ['', ''], ['', 'अवतरण उद्धरण सुविचार'], ['', 'धन्यवाद'], ['लेखका_विषयी लेखिके_विषयी लेखकाचा_परिचय लेखिकेचा_परिचय लेखकाची_ओळख लेखिकेची_ओळख', '']],
  ne: [['प्रतिलिपि_अधिकार प्रतिलिपिअधिकार', 'सर्वाधिकार'], ['', ''], ['', 'उद्धरण'], ['', 'धन्यवाद'], ['लेखिकाको_बारेमा लेखिकाका_बारेमा लेखकको_परिचय लेखिकाको_परिचय लेखकबारे लेखिकाबारे', '']],
  or: [['ସ୍ୱତ୍ୱାଧିକାର ସ୍ବତ୍ବାଧିକାର କପିରାଇଟ୍', ''], ['', 'ଉତ୍ସର୍ଗ'], ['', 'ଉଦ୍ଧୃତି'], ['କୃତଜ୍ଞତା_ଜ୍ଞାପନ', 'ଧନ୍ୟବାଦ'], ['ଲେଖିକାଙ୍କ_ପରିଚୟ ଲେଖିକାଙ୍କ_ବିଷୟରେ ଲେଖକଙ୍କ_ସମ୍ପର୍କରେ ଲେଖିକାଙ୍କ_ସମ୍ପର୍କରେ', '']],
  pa: [['ਕਾਪੀਰਾਇਟ', ''], ['', ''], ['', 'ਮੁੱਖ-ਬੋਲ ਮੁੱਖ_ਬੋਲ'], ['', ''], ['ਲੇਖਿਕਾ_ਦੇ_ਬਾਰੇ ਲੇਖਿਕਾ_ਪਰਿਚੈ ਲੇਖਕਾ_ਬਾਰੇ', '']],
  sa: [['स्वत्वाधिकारः', 'सर्वाधिकारः'], ['', ''], ['', 'उद्धरणम् सुभाषितम् सूक्तिः'], ['कृतज्ञताज्ञापनम्', 'धन्यवादः धन्यवादाः'], ['लेखिकापरिचयः लेखकस्य_परिचयः लेखिकायाः_परिचयः ग्रन्थकारपरिचयः', '']],
  sat: [['', ''], ['', ''], ['', ''], ['', 'ᱥᱟᱨᱦᱟᱣ'], ['', '']],
  sd: [['ڪاپي_رائيٽس', 'حق_۽_واسطا'], ['', 'ارپنا'], ['', 'اقتباس'], ['', 'مهرباني شڪريو'], ['ليکڪا_بابت ليکڪا_جي_باري_۾ ليکڪ_جو_تعارف ليکڪا_جو_تعارف', '']],
  ta: [['', ''], ['', 'காணிக்கை'], ['', 'மேற்கோள்'], ['', 'நன்றி'], ['நூலாசிரியரைப்_பற்றி எழுத்தாளரைப்_பற்றி நூலாசிரியர்_அறிமுகம் ஆசிரியர்_குறிப்பு', '']],
  te: [['కాపీరైటు గ్రంథస్వామ్యం', 'హక్కులు'], ['', 'అంకితము'], ['', 'ఉల్లేఖనం సూక్తి'], ['', 'ధన్యవాదాలు కృతజ్ఞత'], ['', '']],
  ur: [['جملہ_حقوق_محفوظ حق_اشاعت', 'جملہ_حقوق حقوق'], ['', 'نذر'], ['سرورق_کی_عبارت', 'اقتباس'], ['اظہارِ_تشکر', 'شکریہ'], ['مصنف_کا_تعارف', '']],
};
/* the quotation stands before the dedication: the book's own order of its first pages, as in English */
const TYPES = ['copyright', 'dedication', 'epigraph', 'acknowledgments', 'aboutauthor'];
/* language: [the word for a chapter, words of its own to write a text of] */
const OWN: Record<string, [string, string]> = {
  as: ['অধ্যায়', 'নদী'], bn: ['অধ্যায়', 'নদী'], brx: ['अध्याय', 'दैमा'], doi: ['अध्याय', 'नदी'], gu: ['પ્રકરણ', 'નદી'], hi: ['अध्याय', 'नदी'], kn: ['ಅಧ್ಯಾಯ', 'ನದಿ'], kok: ['अध्याय', 'न्हंय'],
  ks: ['باب', 'اوٚس اَکھ لوٗکھ تہٕ دٔریاو منٛز چھُ کتھ ہٕنٛز'], mai: ['अध्याय', 'नदी'], ml: ['അധ്യായം', 'നദി'], mni: ['ꯄꯟꯗꯨꯞ', 'ꯇꯨꯔꯦꯜ'], mr: ['प्रकरण', 'नदी'], ne: ['अध्याय', 'नदी'], or: ['ଅଧ୍ୟାୟ', 'ନଦୀ'],
  pa: ['ਅਧਿਆਇ', 'ਨਦੀ'], sa: ['अध्यायः', 'नदी'], sat: ['ᱦᱟᱹᱴᱤᱧ', 'ᱜᱟᱰᱟ'], sd: ['باب', 'سنڌو درياھ جي ڪھاڻي ۽ ڳوٺ ۾ ماڻھو آهي'], ta: ['அத்தியாயம்', 'நதி'], te: ['అధ్యాయం', 'నది'], ur: ['باب', 'دریا کے کنارے کی کہانی ٹھہرے ہیں'],
};
const list = (s: string) => s.split(' ').filter(Boolean).map((w) => w.replace(/_/g, ' '));
const prose = (lang: string) => (OWN[lang]![1] + ' ').repeat(9).trim() + '. ' + EN;

describe('a page of the book by its name, in the 22 languages', () => {
  it('is tried in all of them', () => { expect(Object.keys(NAMES).sort()).toEqual(Object.keys(OWN).sort()); expect(Object.keys(NAMES)).toHaveLength(22); });
  for (const [lang, rows] of Object.entries(NAMES)) {
    const w = OWN[lang]![0], own = prose(lang);
    const words = rows.map(([sure, everyday]) => [...list(sure), ...list(everyday)]), everyday = rows.flatMap((r) => list(r[1]));
    it(lang + ': before the first chapter or after the last it is that page, under the name the writer gave it', async () => {
      for (let i = 0; i < Math.max(...words.map((l) => l.length)); i++) {
        const at = (k: number): [string, string][] => (words[k]![i] ? [[TYPES[k]!, words[k]![i]!]] : []);
        const front = [0, 2, 1].flatMap(at), back = [3, 4].flatMap(at);
        const g = await md([...front.flatMap(([, n]) => ['# ' + n, own]), `# ${w} 1: 1914`, own, `# ${w} 2: 1915`, own, ...back.flatMap(([, n]) => ['# ' + n, own])]);
        expect(shape(g)).toEqual([...front.map(([t, n]) => [t, '', n]), ['chapter', '1', '1914'], ['chapter', '2', '1915'], ...back.map(([t, n]) => [t, '', n])]);
        expect(figures(g)).toEqual(CLEAR);
      }
    }, 120_000);
    it(lang + ': as the title of a numbered chapter it is that chapter, on the same line and on the next', async () => {
      const all = words.flat(), want = all.map((n, i) => ['chapter', String(i + 1), n]);
      if (all.length < 2) { all.unshift('1914'); want.unshift(['chapter', '1', '1914']); want[1]![1] = '2'; }
      expect(shape(await md(all.flatMap((n, i) => [`# ${w} ${i + 1}: ${n}`, own])))).toEqual(want);
      expect(shape(await md(all.flatMap((n, i) => [`${w} ${i + 1}`, '# ' + n, own])))).toEqual(want);
    }, 120_000);
    if (everyday.length) it(lang + ': an everyday word between two chapters, over a part of a chapter, or in a book that numbers none, is not that page', async () => {
      const types = (g: Got) => shape(g).map((s) => s[0]);
      for (const n of everyday) {
        const mid = await md([`# ${w} 1: 1914`, own, '# ' + n, own, `# ${w} 2: 1915`, own]);
        for (const t of TYPES) expect(types(mid), n).not.toContain(t);
        const part = await md([`# ${w} 1: 1914`, own, `# ${w} 2: 1915`, own, '## ' + n, own]);
        expect(types(part), n).toEqual(['chapter', 'chapter']);
        expect(text(part)).toContain(n);
      }
      /* a list of chapters at the front, its last line right above the preface: no chapter two by that name */
      const toc = await md([`${w} 1`, `${w} 2`, '# ' + everyday[0], own, `${w} 1`, '# 1914', own, `${w} 2`, '# 1915', own]);
      expect(shape(toc).filter((s) => s[0] === 'chapter' && s[2] === everyday[0]), 'toc').toEqual([]);
      const some = everyday.slice(0, 2), g = await md([...some, '1914', '1915', ...some.map((n) => n + ' 1914'), ...some].flatMap((n) => ['# ' + n, own]));
      expect(types(g).every((t) => t === 'chapter')).toBe(true);
    }, 120_000);
  }
});

/* language: [a preface or prologue by a word that names nothing else, by an everyday word, a page after the chapters by such a word, by an
   everyday word]: the list of books, the afterword, the author's own words. Drafts too */
const MORE: Record<string, [string, string, string, string]> = {
  hi: ['', 'पूर्वकथा आरंभ', 'सन्दर्भसूची सन्दर्भ_सूची', 'लेखक_की_ओर_से लेखिका_की_ओर_से संदर्भ सन्दर्भ'],
  mr: ['', 'पूर्वकथा', '', 'लेखकाचे_म्हणणे लेखिकेचे_म्हणणे पुरवणी'],
  ne: ['', 'पूर्वकथा', 'सन्दर्भसूची', 'लेखकीय_टिप्पणी लेखकीय सन्दर्भ'],
  mai: ['', 'पूर्वकथा', 'सन्दर्भसूची', ''],
  kok: ['', 'आरंभ', '', 'लेखकाचें_म्हणणें लेखिकेचें_म्हणणें पुरवणी संदर्भ'],
  doi: ['', 'पूर्वकथा', '', ''],
  sa: ['', 'पूर्वकथा', '', 'पश्चात्कथा पश्चात्कथनम्'],
  bn: ['প্রাককথন', 'পূর্বকথা', 'সহায়ক_গ্রন্থ', 'লেখকের_কথা লেখিকার_কথা'],
  as: ['আগকথা', 'পূৰ্বকথা', 'সহায়ক_গ্ৰন্থ', 'লেখকৰ_কথা লেখিকাৰ_কথা'],
  gu: ['', 'પૂર્વકથા', 'ગ્રંથસૂચિ', ''],
  pa: ['ਪ੍ਰਸਤਾਵਨਾ', '', 'ਗ੍ਰੰਥ_ਸੂਚੀ ਗ੍ਰੰਥਸੂਚੀ', 'ਪਿਛਲੇ_ਸ਼ਬਦ ਉਪਸੰਘਾਰ ਸੂਚਕ ਸੂਚੀ'],
  or: ['ପ୍ରସ୍ତାବନା', 'ପୂର୍ବକଥା', '', 'ସୂଚୀ ଲେଖକଙ୍କ_କଥା ଲେଖିକାଙ୍କ_କଥା'],
  ta: ['அணிந்துரை முகவுரை', '', 'நூற்பட்டியல்', ''],
  te: ['ఉపోద్ఘాతం', '', 'ఉపయుక్త_గ్రంథాలు ఆధార_గ్రంథాలు', ''],
  kn: ['ಉಪೋದ್ಘಾತ', '', 'ಆಧಾರ_ಗ್ರಂಥಗಳು', ''],
  ml: ['മുഖവുര', '', 'സഹായക_ഗ്രന്ഥങ്ങൾ', ''],
  ur: ['', 'تمہید', 'حوالہ_جات', 'پس_نوشت'],
};
describe('a page named on a line of its own, in a file with no heading marked', () => {
  for (const [lang, [f1, f2, b1, b2]] of Object.entries(MORE)) it(lang + ': is a page, not text of the one before it; between two chapters it is text', async () => {
    const w = OWN[lang]![0], own = prose(lang), sure = list(NAMES[lang]![4][0])[0] || { hi: 'लेखक परिचय', te: 'రచయిత గురించి' }[lang]!;
    const front = [...list(f1), ...list(f2)], back = [...list(b1), ...list(b2)];
    const g = await importFile('b.txt', null, [...front.flatMap((n) => [n, own]), `${w} 1: 1914`, own, `${w} 2: 1915`, own, sure, own, ...back.flatMap((n) => [n, own])].join('\n\n'));
    expect(shape(g)).toEqual([...front.map((n) => ['preface', '', n]), ['chapter', '1', '1914'], ['chapter', '2', '1915'], ...back.map((n) => ['appendix', '', n]), ['aboutauthor', '', sure]]);
    expect(figures(g)).toEqual(CLEAR);
    for (const n of [...list(f2), ...list(b2)]) {
      const h = await importFile('b.txt', null, [`${w} 1: 1914`, own, n, own, `${w} 2: 1915`, own].join('\n\n'));
      expect(shape(h)).toEqual([['chapter', '1', '1914'], ['chapter', '2', '1915']]);
      expect(text(h)).toContain(n);
      expect(shape(await md(['1914', '1915', n].flatMap((x) => ['# ' + x, own]))).pop(), n).toEqual(['chapter', '3', n]); /* the book numbers none: Beuk's own 3 */
    }
  }, 120_000);
});

describe('the same in a Word file', () => {
  it('Konkani, whose pages were a preface, a preface, an appendix and an appendix', async () => {
    const own = prose('kok'), book = ['हक्क', 'उक्ती', 'समर्पण', 'प्रस्तावना', 'अध्याय एक: पावस', 'अध्याय 2: हक्क', 'उपसंहार', 'उपकार', 'लेखिके विशीं'].flatMap((h): [string, boolean?][] => [[h, true], [own]]);
    const g = await word(book);
    expect(shape(g)).toEqual([['copyright', '', 'हक्क'], ['epigraph', '', 'उक्ती'], ['dedication', '', 'समर्पण'], ['preface', '', 'प्रस्तावना'], ['chapter', 'एक', 'पावस'], ['chapter', '2', 'हक्क'], ['appendix', '', 'उपसंहार'], ['acknowledgments', '', 'उपकार'], ['aboutauthor', '', 'लेखिके विशीं']]);
    expect(g.secs.filter((s) => ['copyright', 'epigraph', 'acknowledgments', 'aboutauthor'].includes(s.type)).length).toBe(4);
    expect(figures(g)).toEqual(CLEAR);
  }, 120_000);
  it('a hyphen where another writer sets a space', async () => {
    const own = prose('hi');
    expect(shape(await md(['# अध्याय 1: घाट', own, '# अध्याय 2: गीत', own, '# लेखिका-परिचय', own])).pop()).toEqual(['aboutauthor', '', 'लेखिका-परिचय']);
  }, 120_000);
});

/* one to twenty as each language writes them, "/" between two forms of one number, "_" for a space; and "first", "second" where they stand before the word */
const COUNT: Record<string, string> = {
  hi: 'एक दो तीन चार पाँच/पांच छह/छः/छ/छै सात आठ नौ दस ग्यारह बारह तेरह चौदह पंद्रह/पन्द्रह/पंदरह सोलह सत्रह अठारह/अट्ठारह उन्नीस बीस',
  mr: 'एक दोन तीन चार पाच सहा सात आठ नऊ दहा अकरा बारा तेरा चौदा पंधरा सोळा सतरा अठरा एकोणीस/एकोणवीस वीस',
  ne: 'एक दुई/दुइ तीन चार पाँच/पाँच छ सात आठ नौ दस/दश एघार बाह्र तेह्र चौध पन्ध्र सोह्र सत्र अठार उन्नाइस/उन्नाईस बीस',
  mai: 'एक दू/दुइ तीन चारि/चार पाँच छओ/छौ/छह सात आठ नौ दस एगारह बारह तेरह चौदह पन्द्रह सोलह सत्रह अठारह उन्नैस बीस',
  kok: 'एक दोन तीन चार पांच स सात आठ णव धा इकरा बारा तेरा चवदा पंदरा सोळा सतरा अठरा एकुणीस वीस',
  doi: 'इक/इक्क दो त्रै/त्रे चार पंज छे सत्त अट्ठ नौ दस यारां/जारां बारां तेरां चौदां पंदरां सोलां सतारां ठारां/अठारां उन्नी बीह',
  brx: 'से नै थाम ब्रै बा द स्नि दाइन गु जि जिसे जिनै जिथाम जिब्रै जिबा जिद जिस्नि जिदाइन जिगु नैजि',
  sa: 'एकः/एकम्/एका द्वौ/द्वे/द्वि त्रयः/त्रीणि/तिस्रः/त्रि चत्वारः/चत्वारि/चतस्रः पञ्च/पंच षट्/षड् सप्त अष्ट/अष्टौ नव दश एकादश द्वादश त्रयोदश चतुर्दश पञ्चदश/पंचदश षोडश सप्तदश अष्टादश नवदश/एकोनविंशतिः/ऊनविंशतिः विंशतिः/विंशति',
  bn: 'এক দুই তিন চার পাঁচ ছয় সাত আট নয় দশ এগারো/এগার বারো/বার তেরো/তের চোদ্দ/চৌদ্দ পনেরো/পনের ষোলো/ষোল সতেরো/সতের আঠারো/আঠার উনিশ/ঊনিশ বিশ/কুড়ি',
  as: 'এক দুই/দুটা তিনি চাৰি পাঁচ ছয় সাত আঠ ন/নয় দহ এঘাৰ বাৰ তেৰ চৈধ্য পোন্ধৰ ষোল্ল/ষোল সোতৰ ওঠৰ ঊনৈশ/উনৈশ বিশ',
  gu: 'એક બે ત્રણ ચાર પાંચ/પાઁચ છ/છઃ સાત આઠ નવ દસ/દશ અગિયાર બાર તેર ચૌદ પંદર સોળ સત્તર અઢાર ઓગણીસ વીસ',
  pa: 'ਇੱਕ/ਇਕ ਦੋ ਤਿੰਨ ਚਾਰ ਪੰਜ ਛੇ/ਛੇਂ ਸੱਤ ਅੱਠ ਨੌਂ/ਨੌ ਦਸ/ਦੱਸ ਗਿਆਰਾਂ/ਗਿਆਰਾ ਬਾਰਾਂ/ਬਾਰਾ ਤੇਰਾਂ ਚੌਦਾਂ ਪੰਦਰਾਂ ਸੋਲਾਂ ਸਤਾਰਾਂ ਅਠਾਰਾਂ ਉੱਨੀ/ਉਨੀ ਵੀਹ',
  or: 'ଏକ ଦୁଇ ତିନି/ତିନ ଚାରି/ଚାର ପାଞ୍ଚ ଛଅ ସାତ ଆଠ ନଅ ଦଶ ଏଗାର ବାର ତେର ଚଉଦ ପନ୍ଦର ଷୋଳ ସତର ଅଠର ଉଣେଇଶ/ଊଣେଇଶ କୋଡ଼ିଏ',
  ta: 'ஒன்று இரண்டு மூன்று நான்கு/நாலு ஐந்து ஆறு ஏழு எட்டு ஒன்பது பத்து பதினொன்று பன்னிரண்டு/பன்னிரெண்டு பதின்மூன்று/பதிமூன்று பதினான்கு பதினைந்து பதினாறு பதினேழு பதினெட்டு பத்தொன்பது இருபது',
  te: 'ఒకటి రెండు మూడు నాలుగు ఐదు/అయిదు ఆరు ఏడు ఎనిమిది తొమ్మిది పది పదకొండు పన్నెండు పదమూడు పద్నాలుగు/పదునాలుగు పదిహేను/పదునైదు పదహారు/పదునారు పదిహేడు పద్దెనిమిది/పదునెనిమిది పంతొమ్మిది/పందొమ్మిది ఇరవై',
  kn: 'ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು ಆರು ಏಳು ಎಂಟು ಒಂಬತ್ತು ಹತ್ತು ಹನ್ನೊಂದು ಹನ್ನೆರಡು ಹದಿಮೂರು ಹದಿನಾಲ್ಕು ಹದಿನೈದು ಹದಿನಾರು ಹದಿನೇಳು ಹದಿನೆಂಟು ಹತ್ತೊಂಬತ್ತು/ಹತ್ತೊಂಭತ್ತು ಇಪ್ಪತ್ತು',
  ml: 'ഒന്ന്/ഒന്നു രണ്ട്/രണ്ടു മൂന്ന്/മൂന്നു നാല്/നാലു അഞ്ച്/അഞ്ചു ആറ്/ആറു ഏഴ്/ഏഴു എട്ട്/എട്ടു ഒമ്പത്/ഒൻപത് പത്ത്/പത്തു പതിനൊന്ന് പന്ത്രണ്ട് പതിമൂന്ന് പതിനാല് പതിനഞ്ച് പതിനാറ് പതിനേഴ് പതിനെട്ട് പത്തൊമ്പത്/പത്തൊൻപത് ഇരുപത്',
  ur: 'ایک دو تین چار پانچ چھ/چھے/چھہ سات آٹھ نو دس گیارہ بارہ تیرہ چودہ پندرہ سولہ سترہ اٹھارہ انیس بیس',
  ks: 'اَکھ/اکھ زٕ ترٛے ژور پانٛژھ/پانژھ شےٚ ستھ/سَتھ ٲٹھ نَو دٔہ/دَہ کاہ باہ ترُٛواہ ژۄداہ پنداہ/پَنٛداہ شُراہ سَداہ ارداہ کُنوُہ وُہ',
  sd: 'هڪ ٻه ٽي چار پنج ڇهه/ڇھ ست اٺ نو/نوَ ڏهه/ڏھ يارهن/يارنهن ٻارهن/ٻارنهن تيرهن/تيرنهن چوڏهن پندرهن/پندرنهن سورهن/سورنهن سترهن/سترنهن ارڙهن/ارڙنهن اوڻيهه/اڻويهه ويهه',
  sat: 'ᱢᱤᱫ/ᱢᱤᱫᱴᱟᱝ ᱵᱟᱨ ᱯᱮ ᱯᱩᱱ ᱢᱚᱬᱮ ᱛᱩᱨᱩᱭ ᱮᱭᱟᱭ ᱤᱨᱟᱹᱞ ᱟᱨᱮ ᱜᱮᱞ ᱜᱮᱞ_ᱢᱤᱫ ᱜᱮᱞ_ᱵᱟᱨ ᱜᱮᱞ_ᱯᱮ ᱜᱮᱞ_ᱯᱩᱱ ᱜᱮᱞ_ᱢᱚᱬᱮ ᱜᱮᱞ_ᱛᱩᱨᱩᱭ ᱜᱮᱞ_ᱮᱭᱟᱭ ᱜᱮᱞ_ᱤᱨᱟᱹᱞ ᱜᱮᱞ_ᱟᱨᱮ ᱤᱥᱤ/ᱵᱟᱨ_ᱜᱮᱞ/ᱢᱤᱫ_ᱤᱥᱤ',
  mni: 'ꯑꯃ ꯑꯅꯤ ꯑꯍꯨꯝ ꯃꯔꯤ ꯃꯉꯥ ꯇꯔꯨꯛ ꯇꯔꯦꯠ ꯅꯤꯄꯥꯟ ꯃꯥꯄꯟ ꯇꯔꯥ ꯇꯔꯥꯃꯥꯊꯣꯏ ꯇꯔꯥꯅꯤꯊꯣꯏ ꯇꯔꯥꯍꯨꯝꯗꯣꯏ ꯇꯔꯥꯃꯔꯤ ꯇꯔꯥꯃꯉꯥ ꯇꯔꯥꯇꯔꯨꯛ ꯇꯔꯥꯇꯔꯦꯠ ꯇꯔꯥꯅꯤꯄꯥꯟ ꯇꯔꯥꯃꯥꯄꯟ ꯀꯨꯟ',
};
const ORDER: Record<string, string> = {
  sa: 'प्रथमः/प्रथमम् द्वितीयः/द्वितीयम् तृतीयः/तृतीयम् चतुर्थः/चतुर्थम् पञ्चमः/पञ्चमम्/पंचमः षष्ठः/षष्ठम् सप्तमः/सप्तमम् अष्टमः/अष्टमम् नवमः/नवमम् दशमः/दशमम् एकादशः/एकादशम् द्वादशः/द्वादशम् त्रयोदशः/त्रयोदशम् चतुर्दशः/चतुर्दशम् पञ्चदशः/पञ्चदशम् षोडशः/षोडशम् सप्तदशः/सप्तदशम् अष्टादशः/अष्टादशम् नवदशः/एकोनविंशः/नवदशम् विंशः/विंशम्',
  hi: 'पहला दूसरा तीसरा चौथा पाँचवाँ/पांचवां/पाँचवां छठा/छठवाँ/छठवां सातवाँ/सातवां आठवाँ/आठवां नौवाँ/नौवां/नवाँ/नवां दसवाँ/दसवां ग्यारहवाँ/ग्यारहवां बारहवाँ/बारहवां तेरहवाँ/तेरहवां चौदहवाँ/चौदहवां पंद्रहवाँ/पंद्रहवां/पन्द्रहवाँ/पन्द्रहवां सोलहवाँ/सोलहवां सत्रहवाँ/सत्रहवां अठारहवाँ/अठारहवां उन्नीसवाँ/उन्नीसवां बीसवाँ/बीसवां',
  mr: 'पहिले/पहिला दुसरे/दुसरा तिसरे/तिसरा चौथे/चौथा पाचवे/पाचवा सहावे/सहावा सातवे/सातवा आठवे/आठवा नववे/नववा दहावे/दहावा अकरावे/अकरावा बारावे/बारावा तेरावे/तेरावा चौदावे/चौदावा पंधरावे/पंधरावा सोळावे/सोळावा सतरावे/सतरावा अठरावे/अठरावा एकोणिसावे/एकोणिसावा/एकोणीसावे विसावे/विसावा',
  ne: 'पहिलो दोस्रो तेस्रो चौथो पाँचौं/पाँचौँ छैटौं/छैठौं/छैटौँ सातौं/सातौँ आठौं/आठौँ नवौं/नवौँ/नौवौं दसौं/दशौं/दसौँ एघारौं/एघारौँ बाह्रौं/बाह्रौँ तेह्रौं/तेह्रौँ चौधौं/चौधौँ पन्ध्रौं/पन्ध्रौँ सोह्रौं/सोह्रौँ सत्रौं/सत्रौँ अठारौं/अठारौँ उन्नाइसौं/उन्नाइसौँ बीसौं/बीसौँ',
  bn: 'প্রথম দ্বিতীয় তৃতীয় চতুর্থ পঞ্চম ষষ্ঠ সপ্তম অষ্টম নবম দশম একাদশ দ্বাদশ ত্রয়োদশ চতুর্দশ পঞ্চদশ ষোড়শ সপ্তদশ অষ্টাদশ ঊনবিংশ/উনবিংশ বিংশ',
  as: 'প্ৰথম দ্বিতীয় তৃতীয় চতুৰ্থ পঞ্চম ষষ্ঠ সপ্তম অষ্টম নৱম/নবম দশম একাদশ দ্বাদশ ত্ৰয়োদশ চতুৰ্দশ পঞ্চদশ ষোড়শ সপ্তদশ অষ্টাদশ ঊনবিংশ বিংশ',
  gu: 'પહેલું/પહેલો બીજું/બીજો ત્રીજું/ત્રીજો ચોથું/ચોથો પાંચમું/પાંચમો છઠ્ઠું/છઠ્ઠો સાતમું/સાતમો આઠમું/આઠમો નવમું/નવમો દસમું/દસમો/દશમું અગિયારમું/અગિયારમો બારમું/બારમો તેરમું/તેરમો ચૌદમું/ચૌદમો પંદરમું/પંદરમો સોળમું/સોળમો સત્તરમું/સત્તરમો અઢારમું/અઢારમો ઓગણીસમું/ઓગણીસમો વીસમું/વીસમો',
  pa: 'ਪਹਿਲਾ ਦੂਜਾ ਤੀਜਾ ਚੌਥਾ ਪੰਜਵਾਂ ਛੇਵਾਂ ਸੱਤਵਾਂ ਅੱਠਵਾਂ ਨੌਵਾਂ ਦਸਵਾਂ ਗਿਆਰਵਾਂ/ਗਿਆਰ੍ਹਵਾਂ/ਗਿਆਰਾਂਵਾਂ ਬਾਰ੍ਹਵਾਂ/ਬਾਰਵਾਂ ਤੇਰ੍ਹਵਾਂ/ਤੇਰਵਾਂ ਚੌਦ੍ਹਵਾਂ/ਚੌਦਵਾਂ ਪੰਦਰ੍ਹਵਾਂ/ਪੰਦਰਵਾਂ ਸੋਲ੍ਹਵਾਂ/ਸੋਲਵਾਂ ਸਤਾਰ੍ਹਵਾਂ/ਸਤਾਰਵਾਂ ਅਠਾਰ੍ਹਵਾਂ/ਅਠਾਰਵਾਂ ਉੱਨੀਵਾਂ/ਉਨ੍ਹੀਵਾਂ ਵੀਹਵਾਂ',
  or: 'ପ୍ରଥମ ଦ୍ୱିତୀୟ/ଦ୍ବିତୀୟ ତୃତୀୟ ଚତୁର୍ଥ ପଞ୍ଚମ ଷଷ୍ଠ ସପ୍ତମ ଅଷ୍ଟମ ନବମ ଦଶମ ଏକାଦଶ ଦ୍ୱାଦଶ/ଦ୍ବାଦଶ ତ୍ରୟୋଦଶ ଚତୁର୍ଦ୍ଦଶ/ଚତୁର୍ଦଶ ପଞ୍ଚଦଶ ଷୋଡ଼ଶ ସପ୍ତଦଶ ଅଷ୍ଟାଦଶ ଊନବିଂଶ ବିଂଶ',
  ta: 'முதல்/முதலாம் இரண்டாம் மூன்றாம் நான்காம் ஐந்தாம் ஆறாம் ஏழாம் எட்டாம் ஒன்பதாம் பத்தாம் பதினொன்றாம்/பதினோராம் பன்னிரண்டாம் பதின்மூன்றாம்/பதிமூன்றாம் பதினான்காம் பதினைந்தாம் பதினாறாம் பதினேழாம் பதினெட்டாம் பத்தொன்பதாம் இருபதாம்',
  te: 'మొదటి రెండవ/రెండో మూడవ/మూడో నాలుగవ/నాలుగో/నాల్గవ ఐదవ/ఐదో ఆరవ/ఆరో ఏడవ/ఏడో ఎనిమిదవ/ఎనిమిదో తొమ్మిదవ/తొమ్మిదో పదవ/పదో పదకొండవ/పదకొండో పన్నెండవ/పన్నెండో పదమూడవ/పదమూడో పద్నాలుగవ/పద్నాలుగో పదిహేనవ/పదిహేనో పదహారవ/పదహారో పదిహేడవ/పదిహేడో పద్దెనిమిదవ/పద్దెనిమిదో పంతొమ్మిదవ/పంతొమ్మిదో ఇరవయ్యవ/ఇరవయ్యో/ఇరవైవ',
  kn: 'ಮೊದಲ/ಮೊದಲನೆಯ/ಮೊದಲನೇ/ಒಂದನೆಯ/ಒಂದನೇ ಎರಡನೆಯ/ಎರಡನೇ ಮೂರನೆಯ/ಮೂರನೇ ನಾಲ್ಕನೆಯ/ನಾಲ್ಕನೇ ಐದನೆಯ/ಐದನೇ ಆರನೆಯ/ಆರನೇ ಏಳನೆಯ/ಏಳನೇ ಎಂಟನೆಯ/ಎಂಟನೇ ಒಂಬತ್ತನೆಯ/ಒಂಬತ್ತನೇ ಹತ್ತನೆಯ/ಹತ್ತನೇ ಹನ್ನೊಂದನೆಯ/ಹನ್ನೊಂದನೇ ಹನ್ನೆರಡನೆಯ/ಹನ್ನೆರಡನೇ ಹದಿಮೂರನೆಯ/ಹದಿಮೂರನೇ ಹದಿನಾಲ್ಕನೆಯ/ಹದಿನಾಲ್ಕನೇ ಹದಿನೈದನೆಯ/ಹದಿನೈದನೇ ಹದಿನಾರನೆಯ/ಹದಿನಾರನೇ ಹದಿನೇಳನೆಯ/ಹದಿನೇಳನೇ ಹದಿನೆಂಟನೆಯ/ಹದಿನೆಂಟನೇ ಹತ್ತೊಂಬತ್ತನೆಯ/ಹತ್ತೊಂಬತ್ತನೇ ಇಪ್ಪತ್ತನೆಯ/ಇಪ್ಪತ್ತನೇ',
  ml: 'ഒന്നാം രണ്ടാം മൂന്നാം നാലാം അഞ്ചാം ആറാം ഏഴാം എട്ടാം ഒമ്പതാം/ഒൻപതാം പത്താം പതിനൊന്നാം പന്ത്രണ്ടാം പതിമൂന്നാം പതിനാലാം പതിനഞ്ചാം പതിനാറാം പതിനേഴാം പതിനെട്ടാം പത്തൊമ്പതാം/പത്തൊൻപതാം ഇരുപതാം',
  ur: 'پہلا/اول دوسرا/دوم تیسرا/سوم چوتھا/چہارم پانچواں/پنجم چھٹا/ششم ساتواں/ہفتم آٹھواں/ہشتم نواں/نہم دسواں/دہم گیارہواں بارہواں تیرہواں چودہواں پندرہواں سولہواں سترہواں اٹھارہواں انیسواں بیسواں',
  sd: 'پهريون ٻيو ٽيون چوٿون پنجون ڇهون ستون اٺون نائون ڏهون',
};
describe('a chapter whose number is written as a word, one to twenty', () => {
  it('is tried in all the 22 languages', () => { expect(Object.keys(COUNT).sort()).toEqual(Object.keys(OWN).sort()); });
  const forms = (row: string) => row.split(' ').map((n) => n.split('/').map((x) => x.replace(/_/g, ' ')));
  const read = async (heads: string[], own: string) => { const g = await md(heads.flatMap((h) => ['# ' + h, own])); expect(figures(g)).toEqual(CLEAR); return shape(g).map((s) => [s[0], s[2]]); };
  for (const [lang, row] of Object.entries(COUNT)) it(lang + ': after the word for a chapter, in every form', async () => {
    const n = forms(row), w = OWN[lang]![0], own = prose(lang);
    expect(n).toHaveLength(20);
    const want = n.map((_, i) => ['chapter', String(1914 + i)]);
    for (let k = 0; k < Math.max(...n.map((f) => f.length)); k++) {
      const g = await md(n.flatMap((f, i) => [`# ${w} ${f[k] || f[0]}: ${1914 + i}`, own]));
      expect(shape(g)).toEqual(n.map((f, i) => ['chapter', f[k] || f[0], String(1914 + i)]));
      expect(figures(g)).toEqual(CLEAR);
    }
    /* the first and the seventh in words, the rest in digits: the first was a preface, and the seventh was lost in the sixth */
    expect(await read(n.map((f, i) => `${w} ${i === 0 || i === 6 ? f[0] : i + 1}: ${1914 + i}`), own)).toEqual(want);
  }, 180_000);
  for (const [lang, row] of Object.entries(ORDER)) it(lang + ': before it ("first chapter"), in every form', async () => {
    const n = forms(row), w = OWN[lang]![0], own = prose(lang);
    for (let k = 0; k < Math.max(...n.map((f) => f.length)); k++) expect(await read(n.map((f, i) => `${f[k] || f[0]} ${w}: ${1914 + i}`), own)).toEqual(n.map((_, i) => ['chapter', String(1914 + i)]));
  }, 180_000);
  it('the word and a sentence that goes on is a sentence; a number that is another word too needs a mark after it', async () => {
    const own = prose('sa'), said = 'अध्यायः सप्त दिनानि यावत् तेन न पठितः।';
    const g = await md(['# अध्यायः 1: 1914', own, said, own, '# अध्यायः 2: 1915', own]);
    expect(shape(g)).toEqual([['chapter', '1', '1914'], ['chapter', '2', '1915']]);
    expect(text(g)).toContain(said);
    /* "from the chapter before", "a new chapter of life": no chapter one, no chapter nine */
    const hi = await md(['# अध्याय से पहले', prose('hi'), '# अध्याय 1: 1914', prose('hi'), '# अध्याय 2: 1915', prose('hi'), '# अध्याय नव जीवन', prose('hi')]);
    expect(shape(hi).filter((s) => s[1])).toEqual([['chapter', '1', '1914'], ['chapter', '2', '1915']]);
    expect(shape(hi).map((s) => s[2])).toEqual(['अध्याय से पहले', '1914', '1915', 'अध्याय नव जीवन']);
  }, 120_000);
});

describe('a chapter whose heading lost its mark, with its quotation right under it', () => {
  it('is that chapter, with text right above it too', async () => {
    const own = prose('ne');
    for (const w of ['अध्याय', 'ଅଧ୍ୟାୟ']) for (const gap of ['\n\n', '\n']) {
      const g = await md([`# ${w} 1: 1914`, `${own}${gap}${w} 2: 1915?\n> 1916\n> 1917`, own, `# ${w} 3: 1918`, own]);
      expect(shape(g)).toEqual([['chapter', '1', '1914'], ['chapter', '2', '1915?'], ['chapter', '3', '1918']]);
      expect(text(g)).toContain('> 1916');
      expect(figures(g)).toEqual(CLEAR);
    }
  }, 120_000);
});

describe('what the count of characters said wrongly', () => {
  it('"[^20]" typed in a Word file is the mark of a note, there as in the book', async () => {
    const g = await word([['Chapter 1: Ink', true], [EN + '[^20] More of it.'], ['[^20]: A note of 7 words.'], ['Chapter 2: Salt', true], [EN + '[^21]']]);
    expect(figures(g)).toEqual(CLEAR);
    expect(text(g)).toContain('A note of 7 words.');
  }, 120_000);
  it('a bracket of a formula beside its second writing, in a web page', async () => {
    const m = '<math xmlns="http://www.w3.org/1998/Math/MathML"><semantics><mrow><mi>L</mi><mo>=</mo><msqrt><mrow><msup><mi>L</mi><mn>2</mn></msup><mo>+</mo><msup><mrow><mo>(</mo><mn>2</mn><mi>f</mi><mo>)</mo></mrow><mn>2</mn></msup></mrow></msqrt></mrow><annotation encoding="application/x-tex">L = \\sqrt{L^2 + (2f)^2}</annotation></semantics></math>';
    const g = await importFile('b.html', null, `<html><body><h1>Chapter 1: Ink</h1><p>${EN} ${m} ${EN}</p><h1>Chapter 2: Salt</h1><p>${EN}</p></body></html>`);
    expect(figures(g)).toEqual(CLEAR);
    expect(text(g)).toContain('√(');
  }, 120_000);
});

describe('a Markdown table with an empty line between its lines', () => {
  const T = ['| Port | Ships |', '|---|---|', '| Leith | 14 |', '| Hull | 22 |'], BLOCK = '::: table header\n| Port | Ships |\n| Leith | 14 |\n| Hull | 22 |\n:::';
  const book = (t: string) => importFile('b.md', null, ['# Chapter 1: Ink', EN, t, EN, '# Chapter 2: Salt', EN].join('\n\n'));
  it('is the table it is with none, and no line of hyphens is left in the book', async () => {
    for (const t of [T.join('\n'), T.join('\n\n'), T[0] + '\n\n' + T.slice(1).join('\n')]) {
      const g = await book(t);
      expect(text(g)).toContain(BLOCK);
      expect(text(g)).not.toContain('---');
      expect(figures(g)).toEqual(CLEAR);
      expect(g.tally.rows.filter((r) => /^table/.test(r.key)).every((r) => r.file === r.book)).toBe(true);
    }
  }, 120_000);
  it('two such tables stay two, and a row of another width stays out', async () => {
    const g = await book([...T, ...T].join('\n\n'));
    expect(text(g).split(BLOCK)).toHaveLength(3);
    const h = await book([...T, '| a | b | c |'].join('\n\n'));
    expect(text(h)).toContain(BLOCK);
    expect(figures(h)).toEqual(CLEAR);
  }, 120_000);
});
