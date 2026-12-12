/* What the import needs from the repair (BEUK:importrepair). manuscript-repair.mjs is kept as it was handed over; this
   is Beuk's own seam around it. repairText is the one call the import makes on the text (where it was measured, at the
   top of parseManuscript); repairManuscript, run on the same lines, gives each line's fate (the ledger), which the
   import's tally needs to name what the repair took out: the page headers, the scene-break lines in another shape, and
   each heading as the file gave it beside the heading the repair wrote. Where the two do not line up exactly, nothing
   is handed over and the tally shows the difference, never a guess. */
import { isSetApartText, repairManuscript, repairText } from './manuscript-repair.mjs';

const SENTINEL_RE = /^\ue000[A-Z]+\d+\ue000$/;

/**
 * @param {string} text the text a reader hands to parseManuscript
 * @param {object} [options] the repair's options
 * @returns {{ text: string, report: object, meta: object,
 *   headers: string[], breaks: string[], headings: { made: string, given: string }[], joined: number, fromContents: string[] }}
 */
export function repairForImport(text, options = {}) {
  const out = repairText(text, options);
  const lines = String(text == null ? '' : text).replace(/\r\n?/g, '\n').split('\n');
  const setApart = options.layout === 'setApart' || (options.layout !== 'asGiven' && isSetApartText(lines));
  const paras = setApart ? lines.filter((s) => String(s == null ? '' : s).trim() !== '') : lines;
  const r = repairManuscript(lines, options);
  const none = { ...out, headers: [], breaks: [], headings: [], joined: 0, fromContents: [] };
  if (!r.ledger || r.ledger.length !== paras.length) return none;
  const headers = [], breaks = [];
  let joined = 0; /* lines the repair joined to the line before (a paragraph the file broke at the page's width) */
  r.ledger.forEach((l, i) => {
    if (l.fate === 'removed' && l.reason === 'runningHeader') headers.push(paras[i]);
    else if (l.fate === 'joined') joined++;
    else if (l.fate === 'sceneBreak' && !SENTINEL_RE.test(paras[i]) && paras[i].trim() !== '***') breaks.push(paras[i]);
  });
  /* each heading the repair wrote ("# Chapter 3: A Missing Clearance Flag"), in order, beside the file's own line, and
     the title line under it where the title stood on a line of its own */
  const made = out.text.split('\n').filter((s) => /^# /.test(s)).map((s) => s.slice(2));
  const heads = r.pieces.filter((p) => p._at !== undefined).sort((a, b) => a._at - b._at);
  let headings = [];
  if (made.length === heads.length) {
    headings = heads.map((p, k) => {
      const at = p._at, given = [paras[at].trim()];
      for (let j = at + 1; j < paras.length; j++) {
        const l = r.ledger[j];
        if (l.fate === 'removed' && (l.reason === 'blank' || l.reason === 'whitespaceOnly')) continue;
        if (l.fate === 'heading' && l.line === 'title') given.push(paras[j].trim());
        break;
      }
      return { made: made[k], given: given.join('\n') };
    });
  }
  /* a title the file's heading line does not hold (a heading that is only a number): the repair took it from the
     contents page, so it stands in the book and is no part of the contents page set aside */
  const fromContents = heads.filter((p) => p.title && headings.length && !headings[heads.indexOf(p)].given.toLowerCase().includes(String(p.title).toLowerCase())).map((p) => String(p.title));
  return { ...out, headers, breaks, headings, joined, fromContents };
}
