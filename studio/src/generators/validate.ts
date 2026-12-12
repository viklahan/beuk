/**
 * Re-export Beuk's single post-validator (src/generators/validate.ts) for the
 * offline Studio deterministic generator: zod, HTML/script, blocklist, and
 * real-public-figure rules.
 */
export {
  collectStrings,
  containsHtmlOrScript,
  normalizeForMatch,
  validateBookTitleItems,
  validateChapterNameItems,
  validateEpigraphItems,
  validateFrameItems,
  validateGeneratedItems,
  validateImagePromptItems,
  validateNameItems,
  validatePromptItems,
  type BlocklistConfig,
  type ValidationFailure,
  type ValidationResult,
  type ValidationSuccess,
} from '../../../src/generators/validate.js';
