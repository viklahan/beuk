/* Beuk's typesetting engine: line breaks, page breaks and hyphenation, with no DOM and no dependencies.
   dom/adapter.ts applies it to a print document inside a browser page; docs/typesetting-engine.md is the overview. */
export { DEFAULTS, typesetOptions, type TypesetOptions } from './config.js';
export { compilePatterns, Hyphenators, type Hyphenator, type PatternFile, type Patterns } from './hyphenate.js';
export { compose, composeSparing, fitLine, pairCost, type Break, type Composed, type Paragraph, type SetLine, type Setting } from './lines.js';
export { pageNotes, type NoteRoom, type PageNotes } from './notes.js';
export { COST, paginate, spreadGive, type Item, type Page, type Paged, type PageSetup, type Variant } from './pages.js';
export { foreignScript, prepare, wordBreaks, type Measure, type Prepared, type Run } from './text.js';
