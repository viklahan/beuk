import { TRACKING_EM, type TrackingStep } from '@book/editor/index.js';
import type { UiKey } from '../i18n/strings';
import type { TrackingRefusal } from './tracking';

/* BEUK:tracking — what the two letter-spacing controls (the selection bar's Spacing menu, the Kerning popover's
   "Selected text") say about a step: its name, its em in the interface's own digits, and why a change was refused.
   Tight, Open and Wide are the Fine-tune names the Style tab already uses for a title's spacing; Snug and Display are
   the two steps only words take. */

export const TRACKING_LABEL: Readonly<Record<TrackingStep, UiKey>> = {
  tight: 'type.titleSpacingTight',
  snug: 'next.kerning.stepSnug',
  open: 'type.titleSpacingOpen',
  wide: 'type.titleSpacingWide',
  display: 'next.kerning.stepDisplay',
};

/** "+0.12 em", "-0.02 em": the sign always shown, at most two decimals, in `lang`'s digits. */
export const emText = (lang: string, em: number): string =>
  new Intl.NumberFormat(lang, { signDisplay: 'exceptZero', maximumFractionDigits: 2 }).format(em) + ' em';

/** A step's tooltip: "Wide · +0.12 em". */
export const trackingTitle = (t: (k: UiKey, p?: Record<string, unknown>) => string, lang: string, step: TrackingStep): string =>
  t('next.kerning.trackedState', { label: t(TRACKING_LABEL[step]), em: emText(lang, TRACKING_EM[step]) });

/** The toast for a refusal: Suggest mode's own (spacing is a change of form), or why these words cannot take it. */
export const refusalKey = (why: TrackingRefusal): UiKey => (why === 'suggest' ? 'next.rev.suggestKeepsWords' : 'next.kerning.refused');
