import { plainText, isRoman } from './page';
import { GIVEN, NOT_NAME, set } from './words';

/* What the voice is given: the marks gone, numbers, times, money and abbreviations written out as they are said. */

const ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(' ');
const TENS = '- - twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
const BIG: [number, string][] = [[1e12, 'trillion'], [1e9, 'billion'], [1e6, 'million'], [1e3, 'thousand']];

/** 1234 as "one thousand two hundred and thirty-four". */
export function cardinal(n: number): string {
  if (n < 20) return ONES[n]!;
  if (n < 100) return TENS[Math.floor(n / 10)]! + (n % 10 ? '-' + ONES[n % 10]! : '');
  if (n < 1000) return ONES[Math.floor(n / 100)]! + ' hundred' + (n % 100 ? ' and ' + cardinal(n % 100) : '');
  for (const [size, name] of BIG) if (n >= size) {
    const rest = n % size;
    return cardinal(Math.floor(n / size)) + ' ' + name + (rest ? (rest < 100 ? ' and ' : ' ') + cardinal(rest) : '');
  }
  return String(n);
}
const ODD: Record<string, string> = { one: 'first', two: 'second', three: 'third', five: 'fifth', eight: 'eighth', nine: 'ninth', twelve: 'twelfth' };
export function ordinal(n: number): string {
  return cardinal(n).replace(/[a-z]+$/, (w) => ODD[w] ?? (w.endsWith('y') ? w.slice(0, -1) + 'ieth' : w + 'th'));
}
const oh = (n: number): string => (n < 10 ? 'oh ' + ONES[n]! : cardinal(n));
/** 1984 as "nineteen eighty-four". */
export function year(n: number): string {
  const a = Math.floor(n / 100), b = n % 100;
  if (n >= 2000 && n < 2010) return 'two thousand' + (b ? ' and ' + ONES[b]! : '');
  if (n % 1000 === 0) return cardinal(n);
  return cardinal(a) + ' ' + (b ? oh(b) : 'hundred');
}
const digits = (s: string): string => [...s].filter((c) => /\d/.test(c)).map((c) => ONES[+c]!).join(' ');
const plural = (w: string): string => (w.endsWith('y') ? w.slice(0, -1) + 'ies' : /(?:x|s)$/.test(w) ? w + 'es' : w + 's');

const ROMAN: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
export function roman(w: string): number {
  let n = 0;
  for (let i = 0; i < w.length; i++) { const a = ROMAN[w[i]!]!, b = ROMAN[w[i + 1]!] ?? 0; n += a < b ? -a : a; }
  return n;
}

/** 1,234.5 as it is said. */
function plainNumber(s: string): string {
  const [whole, part] = s.replace(/,/g, '').split('.') as [string, string | undefined];
  if (whole.length > 1 && whole[0] === '0') return digits(whole) + (part ? ' point ' + digits(part) : '');
  if (whole.length > 15) return digits(whole);
  return cardinal(Number(whole || '0')) + (part ? ' point ' + digits(part) : '');
}

const MONTH = 'January|February|March|April|May|June|July|August|September|October|November|December|Jan\\.?|Feb\\.?|Mar\\.|Apr\\.?|Jun\\.|Jul\\.|Aug\\.?|Sept?\\.?|Oct\\.?|Nov\\.?|Dec\\.?';
const MONTHS: Record<string, string> = { jan: 'January', feb: 'February', mar: 'March', apr: 'April', jun: 'June', jul: 'July', aug: 'August', sep: 'September', sept: 'September', oct: 'October', nov: 'November', dec: 'December' };
const month = (m: string): string => MONTHS[m.toLowerCase().replace('.', '')] ?? m;

const COIN: Record<string, [string, string, string, string]> = {
  $: ['dollar', 'dollars', 'cent', 'cents'], '\u00a3': ['pound', 'pounds', 'penny', 'pence'], '\u20ac': ['euro', 'euros', 'cent', 'cents'], '\u00a5': ['yen', 'yen', '', ''], '\u20b9': ['rupee', 'rupees', 'paisa', 'paise'],
};
function money(sign: string, num: string, size: string, thing: string): string {
  const [one, many, bit, bits] = COIN[sign]!;
  const [w, c] = num.replace(/,/g, '').split('.') as [string, string | undefined];
  const n = Number(w || '0');
  if (size) return plainNumber(num) + ' ' + size.toLowerCase() + ' ' + many + thing;
  if (/^[ -](?:bill|note|cheque|check|coin|tip|ticket|fine|bet|a-)/i.test(thing)) return plainNumber(num) + '-' + one + thing;
  const cents = c === undefined ? 0 : Number(c.padEnd(2, '0').slice(0, 2));
  const head = n || !cents ? plainNumber(w || '0') + ' ' + (n === 1 ? one : many) : '';
  return head + (cents && bit ? (head ? ' and ' : '') + cardinal(cents) + ' ' + (cents === 1 ? bit : bits) : '') + thing;
}

const UNIT: Record<string, [string, string]> = {
  km: ['kilometre', 'kilometres'], cm: ['centimetre', 'centimetres'], mm: ['millimetre', 'millimetres'], kg: ['kilogram', 'kilograms'], lb: ['pound', 'pounds'], lbs: ['pound', 'pounds'],
  oz: ['ounce', 'ounces'], ft: ['foot', 'feet'], mph: ['mile an hour', 'miles an hour'], kph: ['kilometre an hour', 'kilometres an hour'], yd: ['yard', 'yards'], yds: ['yard', 'yards'],
  hrs: ['hour', 'hours'], hr: ['hour', 'hours'], mins: ['minute', 'minutes'], min: ['minute', 'minutes'], secs: ['second', 'seconds'], sec: ['second', 'seconds'], ml: ['millilitre', 'millilitres'], mg: ['milligram', 'milligrams'],
};

const TITLES: Record<string, string> = {
  Mr: 'Mister', Mrs: 'Missus', Ms: 'Miz', Messrs: 'Messers', Prof: 'Professor', Capt: 'Captain', Sgt: 'Sergeant', Lt: 'Lieutenant', Col: 'Colonel', Gen: 'General', Rev: 'Reverend',
  Hon: 'Honourable', Mme: 'Madame', Mlle: 'Mademoiselle', Cpl: 'Corporal', Maj: 'Major', Insp: 'Inspector', Supt: 'Superintendent', Gov: 'Governor', Sen: 'Senator', Fr: 'Father',
};
const TAILS: Record<string, string> = { Ave: 'Avenue', Rd: 'Road', Blvd: 'Boulevard', Ln: 'Lane', Sq: 'Square', Jr: 'Junior', Sr: 'Senior', Bros: 'Brothers', Co: 'Company', Ltd: 'Limited', Inc: 'Incorporated' };
const SHORT: [RegExp, string][] = [
  [/\betc\.?(?![\p{L}])/gu, 'et cetera'], [/\be\.\s?g\.,?/gi, 'for example,'], [/\bi\.\s?e\.,?/gi, 'that is,'], [/\bvs\.?(?![\p{L}])/gu, 'versus'], [/\bviz\.?(?=[\s,])/g, 'namely'],
  [/\bapprox\.(?=\s)/gi, 'approximately'], [/\bdept\.(?=\s)/gi, 'department'], [/\bMt\.?(?=\s+\p{Lu})/gu, 'Mount'], [/\bFt\.(?=\s+\p{Lu})/gu, 'Fort'],
];

/** Put `word` in for an abbreviation, keeping the stop when it also ended the sentence. */
const stopped = (word: string, after: string): string => word + (/^\s*(?:["\u201d\u2019')\]]*\s*$|["\u201d\u2019')\]]*\s+["\u201c\u2018(]?\p{Lu})/u.test(after) ? '.' : '');

function abbreviations(t: string): string {
  t = t.replace(/\b(Mrs?|Ms|Messrs|Prof|Capt|Sgt|Lt|Col|Gen|Rev|Hon|Mme|Mlle|Cpl|Maj|Insp|Supt|Gov|Sen|Fr)\.(?=\s*\p{L})/gu, (_, w: string) => TITLES[w]!);
  t = t.replace(/\b(Mrs?|Ms|Messrs|Mme|Mlle)(?=\s+\p{Lu})/gu, (_, w: string) => TITLES[w]!);
  if (t.includes('M.')) t = t.replace(/(\p{L}+\.?\s+)?\bM\.(?=\s+\p{Lu}\p{Ll})/gu, (m, was: string | undefined) => (was && (/^\p{Lu}\./u.test(was) || GIVEN.has(was.trim().toLowerCase())) ? m : (was ?? '') + 'Monsieur'));
  // Doctor before a name, Drive after one.
  t = t.replace(/\bDr\b\.?/g, (m: string, at: number) => {
    const name = /\p{Lu}\p{Ll}+\s+$/u.exec(t.slice(Math.max(0, at - 40), at))?.[0], line = t.indexOf('\n', at), rest = t.slice(at + m.length, line < 0 ? undefined : line);
    const drive = !!name && !/^\s*\p{Lu}/u.test(rest) && !/^(?:And|But|The|Old|Dear|Poor|Good|Then|When|If|So|For|With|Even|Only|To)\s/.test(name);
    return drive ? stopped('Drive', rest) : 'Doctor';
  });
  // Saint before a name, Street after one: "St. Mary's", "Baker St."
  t = t.replace(/\bSt\b\.?/g, (m: string, at: number) => {
    const before = t.slice(Math.max(0, at - 60), at), after = t.slice(at + m.length);
    const named = /(?:\p{Lu}[\p{L}'’]*|\d(?:st|nd|rd|th)|\p{Ll}+-\p{Ll}+)\s+$/u.test(before) && !/(?:^|[.!?"\u201c]\s*)(?:The|In|At|To|From|Near|And|But|Old|On|By|Of|For|Is|Was)\s+$/.test(before) && !/\b(?:Mount|Fort|Sainte?|Port|East|Lake|Father|Sister|Mister|Missus|Miss|Lady|Lord)\s+$/.test(before);
    const saint = /^\s+\p{Lu}/u.test(after);
    if (named && (!saint || /^\s+(?:And|But|The|He|She|It|They|We|I|A|There|Then|His|Her|At|In|On|When|You|No|Yes|Its|This|That|What)\b/.test(after))) return m === 'St' && !/^\s*(?:$|[,.;:!?])|^\s+\p{Ll}/u.test(after) ? m : stopped('Street', after);
    return saint ? 'Saint' : m;
  });
  t = t.replace(/(?<=\p{L}\s|\p{L},\s)(Ave|Rd|Blvd|Ln|Sq|Jr|Sr|Bros|Co|Ltd|Inc)\.(?=([\s\S]*))/gu, (_, w: string, after: string) => stopped(TAILS[w]!, after));
  // "No. 5" is a number; "No." alone is a no.
  t = t.replace(/\b(No|no|Nos|nos)\.\s*(?=\d)/g, (_, w: string) => (w[0] === 'N' ? 'Number' : 'number') + (/s$/.test(w) ? 's ' : ' '));
  t = t.replace(/#\s?(?=\d)/g, 'number ').replace(/\b[Vv]ol\.\s*(?=[\dIVX])/g, 'volume ').replace(/\bpp?\.\s*(?=\d)/g, 'page ').replace(/\b[Cc]h\.\s*(?=\d)/g, 'chapter ');
  for (const [re, to] of SHORT) t = t.replace(re, (m: string, ...x: unknown[]) => (m.endsWith('.') && /etc|vs/.test(m) ? stopped(to, String(x[x.length - 1]).slice((x[x.length - 2] as number) + m.length)) : to));
  return t;
}

const REGNAL = set(`henry edward george william charles james richard john louis philip pius elizabeth mary catherine alexander nicholas peter paul frederick wilhelm leopold ferdinand
francis napoleon benedict gregory clement innocent urban leo robert david malcolm haakon christian gustav ivan rameses ramses ptolemy thutmose amenhotep cleopatra victor
alfonso carlos pedro juan umberto harald olaf magnus otto rudolf joseph constantine boniface`);

function romans(t: string): string {
  t = t.replace(/\b(Chapter|CHAPTER|Part|PART|Book|BOOK|Act|ACT|Scene|SCENE|Volume|VOLUME|Section|SECTION|World War|Type|Phase|Class|Article|Canto|Appendix)\s+([IVXLCDM]+)\b(?!')/g, (m, w: string, r: string) => (isRoman(r) ? w + ' ' + cap(cardinal(roman(r))) : m));
  return t.replace(/\b(\p{Lu}\p{Ll}+)\s+([IVXL]+)\b(?!['\u2019])/gu, (m, w: string, r: string) => {
    if (!isRoman(r)) return m;
    const king = REGNAL.has(w.toLowerCase());
    if (r.length === 1 && (r === 'I' || !king)) return m;
    if (king) return w + ' the ' + cap(ordinal(roman(r)));
    return GIVEN.has(w.toLowerCase()) || NOT_NAME.has(w.toLowerCase()) || roman(r) > 39 ? m : w + ' ' + cap(cardinal(roman(r)));
  });
}
const cap = (w: string): string => w.replace(/^\p{L}/u, (c) => c.toUpperCase());

function clock(h: string, m: string, half: string | undefined): string {
  const a = Number(h), b = Number(m), tail = half ? (/^p/i.test(half) ? ' p.m.' : ' a.m.') : '';
  if (a > 24 || b > 59) return cardinal(a) + ' ' + cardinal(b);
  if (!b) return cardinal(a) + (tail || (a > 0 && a <= 12 ? " o'clock" : ' hundred hours'));
  return cardinal(a) + ' ' + oh(b) + tail;
}

const HALF = '(?:\\s?([AaPp])\\.?\\s?[Mm]\\b\\.?)';
const FRACTION: Record<string, string> = { '\u00bd': 'a half', '\u00bc': 'a quarter', '\u00be': 'three quarters', '\u2153': 'a third', '\u2154': 'two thirds' };

function numbers(t: string): string {
  if (!/[\d\u00bd\u00bc\u00be\u2153\u2154]/.test(t)) return t;
  const end = (m: string, after: string): string => (m.endsWith('.') && /^\s*(?:$|["\u201d\u2019']|\p{Lu})/u.test(after) ? '.' : '');
  // Times.
  t = t.replace(new RegExp(`\\b(\\d{1,2})[:.](\\d{2})${HALF}`, 'g'), (m, h: string, x: string, p: string, at: number) => clock(h, x, p).replace(/\.$/, '') + (end(m, t.slice(at + m.length)) || '.'));
  t = t.replace(new RegExp(`\\b(\\d{1,2})${HALF}(?![\\p{L}])`, 'gu'), (m, h: string, p: string) => (Number(h) <= 12 ? cardinal(Number(h)) + ' ' + p.toLowerCase() + '.m.' : m));
  t = t.replace(/\b(\d{1,2}):(\d{2})\b(?!:)/g, (_, h: string, x: string) => clock(h, x, undefined));
  t = t.replace(/\b(\d{1,2})\s+o['\u2019]clock/g, (_, h: string) => cardinal(Number(h)) + " o'clock");
  // Money.
  t = t.replace(/([$\u00a3\u20ac\u00a5\u20b9])\s?(\d[\d,]*(?:\.\d+)?|\.\d+)(?:\s?(hundred|thousand|million|billion|trillion|[mk](?![\p{L}])|bn\b))?([ -][\p{L}-]+)?/giu, (_, s: string, n: string, size: string | undefined, thing: string | undefined) => {
    const trail = /,$/.test(n) ? ',' : '';
    const big = size ? ({ k: 'thousand', m: 'million', bn: 'billion' } as Record<string, string>)[size.toLowerCase()] ?? size : '';
    return money(s, n.replace(/,$/, ''), big, trail + (thing ?? ''));
  });
  t = t.replace(/\b(\d+)\s?(?:p|c|\u00a2)(?![\p{L}]|\.\s?m)/gu, (m, n: string) => (m.endsWith('p') ? cardinal(Number(n)) + (n === '1' ? ' penny' : ' pence') : m.endsWith('c') ? m : cardinal(Number(n)) + (n === '1' ? ' cent' : ' cents')));
  // Days of the month.
  t = t.replace(new RegExp(`\\b(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?![:\\d%])`, 'g'), (m, mo: string, d: string) => (Number(d) >= 1 && Number(d) <= 31 ? month(mo) + ' ' + ordinal(Number(d)) : m));
  t = t.replace(new RegExp(`\\b(the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})(?![\\p{L}])`, 'giu'), (m, the: string | undefined, d: string, mo: string) => (Number(d) >= 1 && Number(d) <= 31 && /^\p{Lu}/u.test(mo) ? (the ?? 'the ') + ordinal(Number(d)) + ' of ' + month(mo) : m));
  t = t.replace(/\b(\d[\d,]*)(?:st|nd|rd|th)\b/gi, (_, n: string) => ordinal(Number(n.replace(/,/g, ''))));
  // Years.
  t = t.replace(/\b(1[1-9]\d0|20\d0)['\u2019]?s\b/g, (_, y: string) => { const b = Number(y) % 100; return cardinal(Math.floor(Number(y) / 100)) + ' ' + (b ? plural(cardinal(b)) : 'hundreds'); });
  t = t.replace(/(?:['\u2018\u2019]|\b)([2-9]0)['\u2019]?s\b/g, (_, d: string) => plural(cardinal(Number(d))));
  t = t.replace(/\b(1[1-9]\d\d|20\d\d)\s?[-\u2013\u2014]\s?(\d\d|1[1-9]\d\d|20\d\d)\b(?![\d,])/g, (_, a: string, b: string) => year(Number(a)) + ' to ' + (b.length === 2 ? cardinal(Number(b)) : year(Number(b))));
  t = t.replace(/(\p{L}+\.?,?\s+|\(|^)?\b(1[1-9]\d\d|20\d\d)\b(?![,.]\d|[-:/%])(\s+\p{L}+)?/gu, (_, pre: string | undefined, y: string, post: string | undefined) => {
    const n = Number(y), by = (pre ?? '').trim().toLowerCase().replace(/[,.]$/, '');
    const dated = /^(?:in|since|of|by|from|until|till|before|after|during|early|late|mid|year|circa|around|about|spring|summer|autumn|fall|winter|christmas|and|or|to|class|\(|january|february|march|april|may|june|july|august|september|october|november|december|first|second|third|\w+th)$/.test(by);
    const counted = /^\s+(?:\p{Ll}+s|people|men|women|children|feet|dollars|pounds)$/u.test(post ?? '') && !/^\s+(?:was|is|as|his|its|has|this|across|always|perhaps|towards)$/.test(post!);
    return (pre ?? '') + ((dated && !(counted && /^(?:of|about|around|and|or|to|from|by|after|before)$/.test(by))) || (!counted && n < 2000) ? year(n) : cardinal(n)) + (post ?? '');
  });
  // Rooms and flights are read by their figures.
  t = t.replace(/\b(Room|room|Flight|flight|Apartment|apartment|Suite|suite|Flat|flat|Extension|extension)\s+(\d)(\d\d)\b/g, (_, w: string, a: string, b: string) => w + ' ' + ONES[+a]! + ' ' + (b === '00' ? 'hundred' : oh(Number(b))));
  t = t.replace(/(?<![\d-])\+?(?:\(?\d{3,4}\)?[ -])?\d{3,4}-\d{4}\b/g, (m) => (m.match(/\d+/g) ?? []).map(digits).join(', '));
  // Fractions, shares, measures.
  t = t.replace(/(\d+)?\s?([\u00bd\u00bc\u00be\u2153\u2154])/g, (_, n: string | undefined, f: string) => (n ? cardinal(Number(n)) + ' and ' : '') + FRACTION[f]!);
  t = t.replace(/\b(\d+)\s+1\/([24])\b/g, (_, n: string, b: string) => cardinal(Number(n)) + ' and a ' + (b === '2' ? 'half' : 'quarter'));
  t = t.replace(/(?<![\d/])\b1\/([234])\b(?!\/)/g, (_, b: string) => ({ 2: 'one half', 3: 'one third', 4: 'one quarter' })[b]!).replace(/(?<![\d/])\b3\/4\b(?!\/)/g, 'three quarters').replace(/(?<![\d/])\b2\/3\b(?!\/)/g, 'two thirds');
  t = t.replace(/(?<!\d)(\d[\d,]*(?:\.\d+)?)\s?%/g, (_, n: string) => plainNumber(n) + ' percent');
  t = t.replace(/(?<![\d.])(\d[\d,]*(?:\.\d+)?)\s?\u00b0\s?([CF])?\b/g, (_, n: string, s: string | undefined) => plainNumber(n) + ' degrees' + (s === 'C' ? ' Celsius' : s === 'F' ? ' Fahrenheit' : ''));
  t = t.replace(/(?<![\d.])(\d[\d,]*(?:\.\d+)?)\s?(km|cm|mm|kg|lbs?|oz|ft|mph|kph|yds?|hrs?|mins?|secs?|ml|mg)\b(\.(?!\s+\p{Lu}|\s*$|["\u201d]))?/gu, (_, n: string, u: string) => plainNumber(n) + ' ' + UNIT[u]![n === '1' ? 0 : 1]);
  // Whatever is left.
  t = t.replace(/(?<=\d)\s?[-\u2013]\s?(?=\d)/g, ' to ');
  t = t.replace(/(?<=^|\s)[-\u2212](?=\d)/g, 'minus ');
  t = t.replace(/\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?/g, (n) => plainNumber(n));
  return t;
}

/** Words written alike and said two ways: only where the words round them leave no doubt. The new spelling is for the voice alone. */
const TWO_WAYS: [RegExp, string][] = [
  [/\b(had|has|have|having|been|was|were|be|being|'d|'ve|he|she|who)(\s+(?:just|never|once|only|already|always|often|not|also|since))?\s+read\b(?!\s+(?:to|by)\s+(?:be|do)\b)/gi, '$1$2 red'],
  [/\blead(?=[ -](?:pipes?|piping|pencils?|shot|weights?|paint|roof|coffin|bullets?|soldiers?|lining|lined|sinkers?|poisoning)\b)/gi, 'led'],
  [/\b((?:made |full |lump |sheet |sheets |piece |pieces |weight |colour |color |feet )of|like|heavy as) lead\b(?=[,.;:!?]|$)/gi, '$1 led'],
  [/\b(to|will|would|could|can|must|should|'ll|and|didn't|don't|please) wind (?=(?:up|down|back|it|the (?:clock|watch|wool|yarn|rope|bandage|scarf|window|handle)|(?:his|her|my|its|their|our|your) (?:way|watch|clock|scarf))\b)/gi, '$1 wined '],
  [/\b(he|she|it|they|I|we|path|road|river|stream|lane|track|stairs?|staircase|had|been|and|procession|trail|street) wound (?=(?:up|down|around|round|through|along|back|its|their|between|among|past|off|on|the (?:clock|watch|wool|yarn|rope|bandage|scarf))\b)/gi, '$1 wownd '],
  [/\b(to|will|would|could|can|might|must|'ll|don't|didn't|and|they|I|you) tear (?=(?:it|them|him|her|me|us|you|up|off|down|apart|open|out|away|through|at|the|his|my|your|their|a (?:strip|page|piece|hole))\b)/gi, '$1 tare '],
  [/\b(a|the|this|that|small|long|little) tear (?=in (?:the|his|her|my|its|their|your) (?:\w+ )?(?:dress|shirt|sleeve|coat|skirt|fabric|cloth|canvas|sail|curtain|paper|page|trousers|jacket|tights|tent|knee|hem|seam|screen)\b)/gi, '$1 tare '],
  [/\bbow(?= and arrows?\b|[ -]ties?\b)/gi, 'beau'],
  [/\b(tied (?:in|into|with) an? (?:\w+ )?|(?:violin|cello|fiddle|satin|ribbon|velvet|silk|hair|pink|longbow or cross) )bow\b/gi, '$1beau'],
  [/\b(took|take|taking|takes) (a|his|her|their|another|one last) (\w+ )?bow\b/gi, '$1 $2 $3bough'],
  [/\bbow(?= (?:his|her|my|your|their|our) heads?\b| of the (?:boat|ship|vessel|canoe|dinghy|ferry|yacht)\b)/gi, 'bough'],
];

const ACRONYM = set('OK TV FBI CIA USA UK EU UN BBC CNN NASA DNA RNA CEO CFO PhD MD ID IQ GPS PC CD DVD VIP DIY HIV AIDS NHS RAF USSR KGB SOS ER ICU CCTV SUV ATM PM BC BCE MP GP PE HR PR LA NYC DC NYPD LAPD MI5 MI6 SAS SS II III IV VI VII VIII IX XI XII');
const LOUD = /(?<![\p{L}\d])(\p{Lu}[\p{Lu}'\u2019-]*\p{Lu}|\p{Lu})(?![\p{L}\d])/gu;

/** Words set in capitals are shouted, not spelled. */
function lowerLoud(t: string, heading: boolean): string {
  // "US" and "IT" are words only among other loud words.
  const among = /\p{Lu}{2,}[^\p{L}]+(?:US|IT|AM|AD)\b|\b(?:US|IT|AM|AD)[^\p{L}]+\p{Lu}{2,}/u.test(t);
  const runs = [...t.matchAll(LOUD)].filter((m) => m[0].length > 1 && !ACRONYM.has(m[0]) && (among || !/^(?:US|IT|AM|AD)$/.test(m[0])) && !(isRoman(m[0]) && m[0].length < 5 && !/^(?:MIX|DIM|MILD|LID|DID)$/.test(m[0])) && /[AEIOUY]/.test(m[0]));
  if (!runs.length) return t;
  const caps = runs.length, words = (t.match(/\p{L}+/gu) ?? []).length;
  return t.replace(LOUD, (m: string, _w: string, at: number) => {
    if (m.length === 1 || ACRONYM.has(m) || !runs.some((x) => x.index === at)) return m;
    const known = NOT_NAME.has(m.toLowerCase()) || m.length > 4 || caps > 1 || heading || words === 1 || t[at + m.length] === '!';
    if (!known) return m;
    const low = m.toLowerCase();
    const starts = !t.slice(0, at).trim() || /[.!?\u2026]["\u201d')]*\s+$/.test(t.slice(0, at));
    return starts || (heading && low.length > 3) ? cap(low) : low;
  });
}

/** What the voice says for a stretch of the text. `text` is as written, marks and markup included. */
export function sayIt(text: string, opt: { heading?: boolean; speech?: boolean } = {}): string {
  let t = plainText(text).replace(/\r/g, '');
  t = t.replace(/[\u00a0\u2009\u202f\u200a]/g, ' ').replace(/[\u200b\u00ad\ufeff]/g, '');
  t = t.replace(/(\p{L})\u2019/gu, "$1'").replace(/\u2019(?=\p{L})/gu, "'");
  if (!/[\p{L}\d]/u.test(t)) return /^\W*[$\u00a3\u20ac]?\W*$/.test(t) ? '' : t.trim();
  t = t.trim().replace(/\s*\n\s*/g, opt.heading ? '. ' : ' ');
  // Quotation marks are for the eye.
  if (opt.speech) t = t.replace(/^\s*['\u2018](?=[^'\u2018\u2019]|['\u2019](?:tis|twas|em)\b)([\s\S]*)['\u2019]\s*$/u, '$1');
  t = t.replace(/(^|[\s(\u2014"\u201c-])[\u2018']((?:[^\u2018\u2019'\n]|(?<=\p{L})'(?=\p{L}))+)(?<!s)['\u2019](?=[\s.,;:!?)"\u201d]|$)/gu, '$1$2');
  t = t.replace(/["\u201c\u201d\u201e\u00ab\u00bb\u2039\u203a]/g, ' ').replace(/(^|[\s(\u2014-])[\u2018'](?=[\p{L}\d\u2026.])(?!(?:tis|twas|em|til|cause|bout|round)\b)/gu, (m, p: string) => (/^[\u2018']\d/.test(m.slice(p.length) + t) ? m : p)).replace(/([.,!?;:\u2026\u2014-])['\u2019](?=\s|$)/g, '$1');
  // "Mr. B----": a name held back.
  t = t.replace(/\b(\p{Lu})(?:-{2,}|[\u2013\u2014\u2e3a\u2e3b]+)(?=[\s.,']|$)/gu, (m, w: string, at: number, all: string) => (w === 'I' || at + m.length === all.length ? m : w));
  // Dashes: a pause between words, a break at the end.
  t = t.replace(/-{2,}|[\u2013\u2014\u2015\u2e3a\u2e3b]+/g, (m: string, at: number, all: string) => (m === '\u2013' && /\d\s?$/.test(all.slice(0, at)) && /^\s?\d/.test(all.slice(at + 1)) ? m : '\u2014'));
  t = t.replace(/(?:\.\s?){3,}|\u2026(?:\s?\.)?/g, '\u2026 ');
  if (opt.heading) {
    const w = t.trim();
    const bare = /^([IVXLCDM]+)([.:)]?)(\s+.*)?$/s.exec(w);
    if (bare && isRoman(bare[1]!) && !(bare[1] === 'I' && bare[3] && !bare[2])) t = cap(cardinal(roman(bare[1]!))) + (bare[3] ? '. ' + bare[3].trim() : '');
    else if (/^\d{1,3}\.?$/.test(w)) t = cap(cardinal(parseInt(w, 10)));
  }
  t = romans(t);
  t = lowerLoud(t, !!opt.heading);
  t = abbreviations(t);
  t = numbers(t);
  t = t.replace(/\s?&\s?/g, ' and ').replace(/(\p{L})\s?@\s?(?=\p{L})/gu, '$1 at ').replace(/\s\+\s/g, ' plus ').replace(/\s=\s/g, ' equals ');
  for (const [re, to] of TWO_WAYS) t = t.replace(re, to);
  t = t.replace(/\s*\u2014\s*(?=\S)/g, ' \u2014 ').replace(/\s+\u2014\s*$/, '\u2014').replace(/\s+/g, ' ').replace(/\s+([,.;:!?\u2026](?![\p{L}\d]))/gu, '$1').replace(/\(\s+/g, '(').replace(/\s+\)/g, ')').trim();
  t = t.replace(/^\u2014\s*/, '').replace(/^[,;:.]\s+/, '').replace(/\u2026 ?(?=[!?,])/g, '\u2026');
  return /[\p{L}\d]/u.test(t) ? t : '';
}
