// @vitest-environment node
import { beforeAll, describe, expect, it } from 'vitest';
import { CLEAR, epub, figures, freshApi, importFile, setupImport, standInCanvas, written, type Api, type Rec, type Sec } from './import-given';

/* BEUK:poemmode — a chapter marked as a poem in the files a writer takes
   away besides the EPUB: the Word export, the submission manuscript, the
   Markdown export, the narration script (its text and its Word file) and
   the print interior's file. Through 1.0's own functions.

   The rule: no file runs a poem's lines together. Word and the manuscript
   write a stanza as one Verse paragraph with a real line break after each
   line (the verse block's own Word form). Markdown writes the lines as the
   book stores them. The narration script gives each line a line. Print
   centres a left poem's block as a whole. And the same text with Poem Mode
   off is written exactly as prose always was.

   Every line of the books below was made up for the test. */

const BS = String.fromCharCode(92);
const NB = String.fromCharCode(160);
const POEM = 'The tide comes in on quiet feet.\nIt counts the *stones* along the street.\n\nThe gulls wake up and start to call.\n  The morning light is on the wall.';
const MARKED = POEM.replace('feet.\n', 'feet.' + BS + '\n');

type File = { path: string; content: string };
type Line = { k: string; text: string };
type Files = { word: string; manuscript: string; markdown: string; narration: string; narrationWord: string; print: string; stored: string };
let api: Api;

function files(content: string, opts: Rec = {}): Files {
  const doc = api.buildEmptyBook() as { sections: (Sec & Rec)[]; meta: Rec };
  const ch = doc.sections.find((s) => s.kind === 'body' && s.type === 'chapter')!;
  Object.assign(ch, { title: 'Tide', content, dropCap: true, smallCaps: true }, opts);
  Object.assign(doc.meta, { title: 'Lines', author: 'A. Writer', language: 'en' });
  api.applyBookDoc(doc);
  const sec = (api.snapshotBookDoc() as { sections: (Sec & Rec)[] }).sections.find((s) => s.id === ch.id)!;
  const plan = api.acxBuildPlan() as { files: { sectionId?: string; lines: Line[] }[] };
  const script = plan.files.find((f) => f.sectionId === ch.id)!;
  return {
    word: (api.buildDocxFiles() as File[]).find((f) => f.path === 'word/document.xml')!.content,
    manuscript: String(api.msDocumentXml(api.msPlan())),
    markdown: String(api.buildMarkdown()),
    narration: String(api.acxFileTxt(script)),
    narrationWord: String(api.acxDocxXml(script.lines)),
    print: String(api.buildPrintHtml()),
    stored: String(sec.content),
  };
}
const wt = (s: string, pr = '') => '<w:r>' + (pr ? '<w:rPr>' + pr + '</w:rPr>' : '') + '<w:t xml:space="preserve">' + s + '</w:t></w:r>';
const WBR = '<w:r><w:br/></w:r>';
/** the Verse paragraphs of a Word body, in order */
const verse = (xml: string) => xml.match(/<w:p><w:pPr><w:pStyle w:val="Verse"\/>[\s\S]*?<\/w:p>/g) || [];
const STANZA_1 = wt('The tide comes in on quiet feet.') + WBR + wt('It counts the ') + wt('stones', '<w:i/>') + wt(' along the street.') + '</w:p>';
const STANZA_2 = wt('The gulls wake up and start to call.') + WBR + wt(NB + NB) + wt('The morning light is on the wall.') + '</w:p>';

beforeAll(async () => {
  await setupImport('poem-mode-files', ['buildDocxFiles', 'msDocumentXml', 'msPlan', 'buildMarkdown', 'buildPrintHtml', 'acxBuildPlan', 'acxFileTxt', 'acxDocxXml', 'contentBlocksToHtml', 'irUndoItem']);
  standInCanvas();
  api = freshApi();
}, 180_000);

describe('a poem chapter in the files a writer takes away', () => {
  let centred: Files, left: Files, prose: Files, marked: Files;
  beforeAll(() => {
    centred = files(POEM, { mode: 'verse' });
    left = files(POEM, { mode: 'verse', verseAlign: 'left' });
    prose = files(POEM);
    marked = files(MARKED, { mode: 'verse' });
  });

  it('Word: a stanza is one Verse paragraph with a real line break after each line; a centred poem\'s are centred and set flush', () => {
    const c = verse(centred.word), l = verse(left.word);
    expect(c.length).toBe(2);
    expect(l.length).toBe(2);
    const CENTRED = '<w:p><w:pPr><w:pStyle w:val="Verse"/><w:ind w:left="0" w:firstLine="0"/><w:jc w:val="center"/></w:pPr>';
    const LEFT = '<w:p><w:pPr><w:pStyle w:val="Verse"/></w:pPr>';
    expect(c).toEqual([CENTRED + STANZA_1, CENTRED + STANZA_2]);
    expect(l).toEqual([LEFT + STANZA_1, LEFT + STANZA_2]);
    // the same text as prose: no Verse paragraph, the lines of a paragraph run on as they always did
    expect(verse(prose.word).length).toBe(0);
    expect(prose.word).toContain('quiet feet. It counts the </w:t></w:r>' + wt('stones', '<w:i/>') + wt(' along the street.') + '</w:p>');
  });

  it('the submission manuscript: Verse paragraphs too, each with one indent of its own, never two', () => {
    const c = verse(centred.manuscript), l = verse(left.manuscript);
    expect(c.length).toBe(2);
    expect(l.length).toBe(2);
    for (const p of [...c, ...l]) expect((p.match(/<w:br\/>/g) || []).length).toBe(1);
    for (const p of c) {
      expect((p.match(/<w:ind /g) || []).length).toBe(1);
      expect(p).toContain('<w:jc w:val="center"/>');
    }
    expect(verse(prose.manuscript).length).toBe(0);
  });

  it('Markdown: poem chapters fence with ::: verse [args] for lossless round-trip; prose lines run on without fencing', () => {
    expect(centred.markdown).toContain('::: verse\n' + POEM + '\n:::');
    expect(left.markdown).toContain('::: verse left\n' + POEM + '\n:::');
    expect(marked.markdown).toContain('::: verse\n' + MARKED + '\n:::'); // a mark the writer typed is left where it is
    expect(prose.markdown).not.toContain(POEM);
    expect(prose.markdown).not.toContain('::: verse');
    expect(prose.markdown).toMatch(/The tide comes in on quiet feet\. It counts the \*stones\* along the street\.\n\nThe gulls wake up and start to call\. +The morning light is on the wall\./);
  });

  it('the narration script: each line of the poem is a line of the script; prose is a paragraph a block, as it was', () => {
    const LINES = 'The tide comes in on quiet feet.\nIt counts the stones along the street.\n\nThe gulls wake up and start to call.\nThe morning light is on the wall.';
    expect(centred.narration).toContain(LINES);
    expect(left.narration).toContain(LINES);
    expect(marked.narration).toContain(LINES);
    expect(marked.narration.indexOf(BS)).toBe(-1);
    expect(prose.narration).toMatch(/The tide comes in on quiet feet\. It counts the stones along the street\.\n+The gulls wake up and start to call\. +The morning light is on the wall\./);
    expect((centred.narrationWord.match(/<w:br\/>/g) || []).length - (prose.narrationWord.match(/<w:br\/>/g) || []).length).toBe(2);
  });

  it('print: the file carries the poem as verse and the rule that centres a left poem\'s block; the EPUB\'s rules are in it too', () => {
    const rule = '.verse.poem-left { width: -moz-fit-content; width: fit-content; max-width: 100%; margin-left: auto; margin-right: auto; }';
    for (const p of [centred, left, prose]) expect(p.print).toContain(rule);
    expect(centred.print).toContain('<div class="verse poem poem-center">');
    expect(left.print).toContain('<div class="verse poem poem-left">');
    expect(left.print).toContain('.verse.poem-center .vl { padding-left: 0; padding-right: 0; text-indent: 0; }');
    expect(prose.print).not.toContain('<div class="verse');
  });

  it('no file changes the stored text', () => {
    expect(centred.stored).toBe(POEM);
    expect(left.stored).toBe(POEM);
    expect(marked.stored).toBe(MARKED);
  });
});

describe('poem enhancements across Print, DOCX, and Markdown: right-align, stanza spacing, keep-together, and archival page backgrounds', () => {
  it('exports right-align, airy spacing, split-allowed stanzas, and parchment/linen backgrounds faithfully across Print, DOCX, and Markdown', () => {
    const styled = files(POEM, { mode: 'verse', verseAlign: 'right', stanzaGap: 'airy', stanzaKeep: false, poemBg: 'parchment' });
    expect(styled.print).toContain('poem-page poem-bg-parchment');
    expect(styled.print).toContain('<div class="verse poem poem-right poem-gap-airy poem-break-ok">');
    expect(styled.print).toContain('print-color-adjust: exact');
    expect(styled.word).toContain('<w:jc w:val="right"/>');
    expect(styled.word).toContain('<w:spacing w:after="340"/>');
    expect(styled.word).toContain('<w:keepLines w:val="0"/>');
    expect(styled.word).toContain('<w:shd w:val="clear" w:color="auto" w:fill="FAF4E6"/>');
    expect(styled.markdown).toContain('::: verse right gap=airy keep=auto bg=parchment\n' + POEM + '\n:::');
    expect(styled.stored).toBe(POEM);

    const linen = files(POEM, { mode: 'verse', stanzaGap: 'tight', poemBg: 'linen' });
    expect(linen.print).toContain('poem-page poem-bg-linen');
    expect(linen.print).toContain('poem-gap-tight');
    expect(linen.word).toContain('<w:spacing w:after="100"/>');
    expect(linen.word).toContain('<w:shd w:val="clear" w:color="auto" w:fill="FDFCF8"/>');
    expect(linen.word).toContain('<w:pBdr>');
    expect(linen.markdown).toContain('::: verse gap=tight bg=linen\n' + POEM + '\n:::');
    expect(linen.stored).toBe(POEM);
  });

  it('the look is read only for a poem: the same fields on a prose chapter change no file', () => {
    const plain = files(POEM);
    const dressed = files(POEM, { verseAlign: 'right', stanzaGap: 'airy', stanzaKeep: false, poemBg: 'parchment' });
    expect(dressed.word).toBe(plain.word);
    expect(dressed.markdown).toBe(plain.markdown);
    expect(dressed.print).toBe(plain.print);
  });
});

describe('poem auto-detection & lossless round-trip on import (EPUB, Markdown, plain text)', () => {
  it('EPUB poem import restores Poem Mode, alignment, spacing, keep-together, background theme, and clean unwrapped text', async () => {
    const body = '<h1>Tide</h1><div class="poem-page poem-bg-sage"><div class="verse poem poem-left poem-gap-airy poem-break-ok"><p class="stanza"><span class="vl">The tide comes in on quiet feet.</span><br/><span class="vl">It counts the stones along the street.</span></p><p class="stanza"><span class="vl">The gulls wake up and start to call.</span></p></div></div>';
    const got = await importFile('tide.epub', await epub([{ title: 'Tide', body }]), '');
    const secs = written(got) as (Sec & Rec)[];
    const ch = secs.find((s) => String(s.content).includes('quiet feet'))!;
    expect(ch).toBeTruthy();
    expect(ch.mode).toBe('verse');
    expect(ch.verseAlign).toBe('left');
    expect(ch.stanzaGap).toBe('airy');
    expect(ch.stanzaKeep).toBe(false);
    expect(ch.poemBg).toBe('sage');
    expect(ch.content).toBe('The tide comes in on quiet feet.\nIt counts the stones along the street.\n\nThe gulls wake up and start to call.');
  });

  it('Markdown export -> re-import round-trips Poem Mode and its look, the lines unchanged, and its undo puts the fence back exactly', async () => {
    const exported = files(POEM, { mode: 'verse', verseAlign: 'right', stanzaGap: 'tight', stanzaKeep: false, poemBg: 'moonlight' });
    const got = await importFile('lines.md', null, exported.markdown);
    const secs = written(got) as (Sec & Rec)[];
    const ch = secs.find((s) => String(s.content).includes('quiet feet'))!;
    expect(ch).toBeTruthy();
    expect(ch.mode).toBe('verse');
    expect(ch.verseAlign).toBe('right');
    expect(ch.stanzaGap).toBe('tight');
    expect(ch.stanzaKeep).toBe(false);
    expect(ch.poemBg).toBe('moonlight');
    expect(ch.content).toBe(POEM);
    // the report records it, with the text as it arrived, and the tally finds nothing missing
    const item = (got.rep.items as Rec[]).find((it) => it.kind === 'poemDetected')!;
    expect(item).toBeTruthy();
    expect((item.data as Rec).reason).toBe('markup');
    expect((item.data as Rec).was).toBe('::: verse right gap=tight keep=auto bg=moonlight\n' + POEM + '\n:::');
    expect(figures(got)).toEqual(CLEAR);
    // its undo: the chapter is prose again, holding the fence exactly as the file gave it
    const res = got.api.irUndoItem(item.id) as Rec;
    expect(res.ok).toBe(true);
    const back = (got.api.snapshotBookDoc() as { sections: (Sec & Rec)[] }).sections.find((s) => s.id === ch.id)!;
    expect(back.mode).toBeUndefined();
    expect('verseAlign' in back || 'stanzaGap' in back || 'stanzaKeep' in back || 'poemBg' in back).toBe(false);
    expect(back.content).toBe('::: verse right gap=tight keep=auto bg=moonlight\n' + POEM + '\n:::');
  });

  it('plain text with clear stanzaic poetry auto-detects Poem Mode and logs it in Import Report, while ordinary prose stays prose', async () => {
    const txtPoem = [
      'Chapter 1',
      '',
      'The rain taps soft upon the pane',
      'And traces silver down the glass',
      'A quiet song of summer rain',
      'As evening shadows slowly pass',
      '',
      'The lantern flickers by the door',
      'And warms the cedar on the floor',
      'We listen till the winds subside',
      'And watch the turning of the tide',
    ].join('\n');
    const gotPoem = await importFile('rain.txt', null, txtPoem);
    const poemSec = (written(gotPoem) as (Sec & Rec)[]).find((s) => String(s.content).includes('lantern flickers'))!;
    expect(poemSec).toBeTruthy();
    expect(poemSec.mode).toBe('verse');
    expect(poemSec.verseAlign).toBe('left');
    // the detection marks the chapter and never touches its text: the lines as the import stores them, a line break it
    // marked as kept (a backslash before the newline) left where it is (the poem's page sets it as the end of its line
    // and shows no backslash), so setting it back as prose gives the chapter back exactly as it arrived
    expect(String(poemSec.content).split(BS + '\n').join('\n')).toBe(txtPoem.split('\n').slice(2).join('\n'));
    expect(String(poemSec.content)).toContain(BS + '\n');
    expect(String(gotPoem.api.contentBlocksToHtml(poemSec.content, poemSec, true, true))).not.toContain(BS);
    const item = (gotPoem.rep.items as Rec[]).find((it) => it.kind === 'poemDetected')!;
    expect((item.data as Rec).reason).toBe('structure');
    const before = poemSec.content;
    expect((gotPoem.api.irUndoItem(item.id) as Rec).ok).toBe(true);
    const back = (gotPoem.api.snapshotBookDoc() as { sections: (Sec & Rec)[] }).sections.find((s) => s.id === poemSec.id)!;
    expect(back.mode).toBeUndefined();
    expect(back.verseAlign).toBeUndefined();
    expect(back.content).toBe(before);
    const poemItems = (gotPoem.rep.items as Rec[]).filter((it) => it.kind === 'poemDetected');
    expect(poemItems.length).toBeGreaterThanOrEqual(1);

    const txtProse = [
      'Chapter 1',
      '',
      'She walked down the long cobblestone road beside the harbor, carrying the brown satchel under her left arm while the fog rolled steadily across the pier and swallowed the bells.',
      '',
      '"Did you lock the boathouse before leaving?" he asked, pulling his collar tight against the salt breeze.',
      '',
      '"Of course I locked it," she replied without turning her head. "Nobody gets in there after dark."',
    ].join('\n');
    const gotProse = await importFile('harbor.txt', null, txtProse);
    const proseSec = (written(gotProse) as (Sec & Rec)[]).find((s) => String(s.content).includes('cobblestone'))!;
    expect(proseSec).toBeTruthy();
    expect(proseSec.mode).toBeUndefined();
    const prosePoemItems = (gotProse.rep.items as Rec[]).filter((it) => it.kind === 'poemDetected');
    expect(prosePoemItems.length).toBe(0);
  });
});

describe('the import tally reads a fence as markup on both sides', () => {
  it('a Markdown chapter holding a letter fence and a verse fence with an argument: nothing unaccounted', async () => {
    // before this port the file's side counted the fence lines and the book's side did not (36 unaccounted, 2026-12-11)
    const md = ['# One', '', 'Some prose here.', '', '::: letter', 'Dear you,', '', 'Yours.', ':::', '', '::: verse left gap=tight', 'a line', 'another', ':::', '', 'More prose.'].join('\n');
    const g = await importFile('fences.md', null, md);
    expect(figures(g)).toEqual(CLEAR);
    const one = (written(g) as (Sec & Rec)[]).find((s) => String(s.content).includes('Some prose'))!;
    expect(one.mode).toBeUndefined(); // a chapter that is not one fence is no poem
    expect(String(one.content)).toContain('::: verse left gap=tight\na line\nanother\n:::');
  });
});

describe('a known limit, written down: a stanza whose lines open with a list mark, ">" or "#"', () => {
  const ODD = 'quiet feet\n\n- a dash line\n- another\n\n> a quoted line\n\n# a hash line';
  it('the page and Word set them as lines of verse, the marks as typed (the editor still shows a list, a quotation and a heading)', () => {
    const doc = api.buildEmptyBook() as { sections: (Sec & Rec)[]; meta: Rec };
    const ch = doc.sections.find((s) => s.kind === 'body' && s.type === 'chapter')!;
    Object.assign(ch, { title: 'Odd', content: ODD, mode: 'verse' });
    api.applyBookDoc(doc);
    const sec = (api.snapshotBookDoc() as { sections: (Sec & Rec)[] }).sections.find((s) => s.id === ch.id)!;
    const html = String(api.contentBlocksToHtml(sec.content, sec, true, true));
    expect(html).toBe('<div class="verse poem poem-center"><p class="stanza"><span class="vl">quiet feet</span></p><p class="stanza"><span class="vl">- a dash line</span><br/><span class="vl">- another</span></p><p class="stanza"><span class="vl">&gt; a quoted line</span></p><p class="stanza"><span class="vl"># a hash line</span></p></div>');
    expect(html).not.toMatch(/<ul|<ol|<blockquote|<h[1-6]/);
    const word = (api.buildDocxFiles() as File[]).find((f) => f.path === 'word/document.xml')!.content;
    expect(verse(word).length).toBe(4);
    expect(word).toContain(wt('- a dash line') + WBR + wt('- another') + '</w:p>');
    expect(String(api.buildMarkdown())).toContain('::: verse\n' + ODD + '\n:::');
  });
});
