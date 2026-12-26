/* The built renderer image prints a book: run INSIDE its container, on stdin, so that what is tried is the image as
   deploy/docker-compose.tools.yml runs it (no way out, read-only disk, its own Chromium, fonts and memory limit):

     docker compose -f docker-compose.yml -f deploy/docker-compose.tools.yml exec -T renderer \
       node --input-type=module - < tools/ci/renderer-image-check.mjs

   It asks for a long English book with a chapter in each script that has a face of its own here, and holds the answer
   to: a PDF, every section set by the engine, and every face from fonts.lock, none of them a stand-in. */
import { createRequire } from 'node:module';

const { PDFDocument, PDFName, PDFDict } = createRequire((process.env.RENDERER_HOME || '/renderer') + '/server.mjs')('pdf-lib');
const RENDERER = `http://127.0.0.1:${process.env.RENDER_PORT || 3100}`;
const WORDS = 'the harbour office stood on the ground floor of a building which had once been considerably more important and everyone in town remembered it while the rain came down across the valley'.split(' ');
const para = (n, k) => {
  const w = Array.from({ length: n }, (_, i) => WORDS[(i * 7 + k * 5 + ((i * k) % 11)) % WORDS.length]).join(' ');
  return `<p>${w[0].toUpperCase()}${w.slice(1)}.</p>`;
};
const SCRIPTS = [
  ['hi', 'Noto Serif Devanagari', 'नदी के किनारे छोटा सा घर था और वहाँ एक बूढ़ा आदमी रहता था'],
  ['bn', 'Noto Serif Bengali', 'নদীর ধারে একটি ছোট বাড়ি ছিল আর সেখানে এক বৃদ্ধ থাকতেন'],
  ['ta', 'Noto Serif Tamil', 'ஆற்றங்கரையில் ஒரு சிறிய வீடு இருந்தது அங்கே ஒரு முதியவர் வாழ்ந்தார்'],
  ['te', 'Noto Serif Telugu', 'నది ఒడ్డున చిన్న ఇల్లు ఉండేది అక్కడ ఒక ముసలాయన నివసించేవాడు'],
  ['gu', 'Noto Serif Gujarati', 'નદી કિનારે એક નાનું ઘર હતું અને ત્યાં એક વૃદ્ધ માણસ રહેતો હતો'],
  ['kn', 'Noto Serif Kannada', 'ನದಿಯ ದಡದಲ್ಲಿ ಒಂದು ಚಿಕ್ಕ ಮನೆ ಇತ್ತು ಅಲ್ಲಿ ಒಬ್ಬ ಮುದುಕ ವಾಸಿಸುತ್ತಿದ್ದ'],
  ['ml', 'Noto Serif Malayalam', 'പുഴയുടെ തീരത്ത് ഒരു ചെറിയ വീട് ഉണ്ടായിരുന്നു അവിടെ ഒരു വൃദ്ധൻ താമസിച്ചിരുന്നു'],
  ['pa', 'Noto Serif Gurmukhi', 'ਨਦੀ ਦੇ ਕੰਢੇ ਇੱਕ ਛੋਟਾ ਜਿਹਾ ਘਰ ਸੀ ਅਤੇ ਉੱਥੇ ਇੱਕ ਬੁੱਢਾ ਆਦਮੀ ਰਹਿੰਦਾ ਸੀ'],
  ['or', 'Noto Serif Oriya', 'ନଦୀ କୂଳରେ ଗୋଟିଏ ଛୋଟ ଘର ଥିଲା ସେଠାରେ ଜଣେ ବୃଦ୍ଧ ରହୁଥିଲେ'],
  ['mni', 'Noto Sans Meetei Mayek', 'ꯇꯨꯔꯦꯜ ꯃꯄꯥꯟꯗ ꯌꯨꯝ ꯑꯃ ꯂꯩꯔꯝꯃꯤ'],
  ['sat', 'Noto Sans Ol Chiki', 'ᱜᱟᱰᱟ ᱟᱲᱮ ᱨᱮ ᱢᱤᱫ ᱦᱩᱰᱤᱧ ᱚᱲᱟᱜ ᱛᱟᱦᱮᱸ ᱠᱟᱱᱟ'],
  ['ur', 'Noto Nastaliq Urdu', 'دریا کے کنارے ایک چھوٹا سا گھر تھا اور وہاں ایک بوڑھا آدمی رہتا تھا'],
  ['ar', 'Amiri', 'كان هناك بيت صغير على ضفة النهر وكان يعيش فيه رجل عجوز'],
  ['zh', 'Noto Serif SC', '河边有一座小房子里面住着一位老人'],
];
const CHAPTERS = [
  ['en', 'EB Garamond', Array.from({ length: 900 }, (_, k) => para(40 + ((k * 13) % 50), k)).join('\n')],
  ...SCRIPTS.map(([lang, face, text]) => [lang, face, Array.from({ length: 8 }, (_, k) => `<p>${Array(5 + k).fill(text).join(' ')}</p>`).join('\n')]),
];
const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><meta name="beuk-typeset" content="{}"/>
<style>@page { size: 6in 9in; margin: 0.75in; @bottom-center { content: counter(page); font-family: 'EB Garamond'; } }
body { margin: 0; font-family: 'EB Garamond'; font-size: 11pt; line-height: 16pt; text-align: justify; hyphens: auto; }
p { margin: 0; text-indent: 1.5em; } .print-sec { break-before: page; } .print-sec:first-of-type { break-before: auto; }</style></head><body>
${CHAPTERS.map(([lang, face, body], i) => `<section class="print-sec chapter-sec" id="ps-${i}"><div lang="${lang}"${/^(ur|ar)$/.test(lang) ? ' dir="rtl"' : ''} style="font-family: '${face}'${lang === 'ur' ? '; line-height: 2' : ''}">${body}</div></section>`).join('\n')}
</body></html>`;

const t = Date.now();
const res = await fetch(RENDERER + '/render', { method: 'POST', headers: { 'content-type': 'text/html' }, body: html });
const bytes = Buffer.from(await res.arrayBuffer());
console.log(`status ${res.status}, ${Date.now() - t} ms, ${bytes.length} bytes`);
for (const [k, v] of res.headers) if (k.startsWith('x-beuk')) console.log(`${k}: ${v}`);
if (res.status !== 200 || bytes.subarray(0, 5).toString() !== '%PDF-') {
  console.log('WRONG: no PDF. ' + bytes.toString('utf8').slice(0, 600));
  process.exit(1);
}

const pdf = await PDFDocument.load(bytes);
const faces = new Set();
for (const [, o] of pdf.context.enumerateIndirectObjects()) {
  if (!(o instanceof PDFDict) || !o.has(PDFName.of('FontName'))) continue; // the descriptor names the face, Type 3 or not
  faces.add(String(o.get(PDFName.of('FontName'))).replace(/^\/([A-Z]{6}\+)?/, ''));
}
const plain = (s) => s.replace(/[^A-Za-z]/g, '').toLowerCase();
const asked = CHAPTERS.map(([, face]) => face);
const wrong = [];
for (const face of asked) if (![...faces].some((f) => plain(f).startsWith(plain(face)))) wrong.push(`no ${face} in the PDF`);
for (const f of faces) if (!asked.some((face) => plain(f).startsWith(plain(face)))) wrong.push(`${f} was drawn: a stand-in, no face the book asked for`);
if (pdf.getPageCount() < 100) wrong.push(`only ${pdf.getPageCount()} pages`);
const set = Number(/(?:^|; )set=(\d+)/.exec(res.headers.get('x-beuk-typeset') ?? '')?.[1] ?? 0);
if (set !== CHAPTERS.length) wrong.push(`the engine set ${set} of ${CHAPTERS.length} sections`);
console.log(`${pdf.getPageCount()} pages; faces: ${[...faces].sort().join(', ')}`);
for (const w of wrong) console.log('WRONG: ' + w);
console.log(wrong.length ? 'the image is not fit to deploy' : 'the image prints');
process.exitCode = wrong.length ? 1 : 0;
