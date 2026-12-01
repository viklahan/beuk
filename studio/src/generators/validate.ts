/**
 * Re-export Beuk's single shared post-validator so the offline Studio
 * deterministic provider and the server Gemini provider enforce identical
 * zod, HTML/script, blocklist, and real-public-figure rules.
 */
export {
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
