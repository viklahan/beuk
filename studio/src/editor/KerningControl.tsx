import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Editor } from '@tiptap/core';
import type * as Y from 'yjs';
import { TRACKING_EM, TRACKING_STEPS, getMetaValue, observeMetaKeys, type TrackingStep } from '@book/editor/index.js';
import { setMeta } from '../book/hooks';
import { useLocale } from '../i18n/LocaleProvider';
import type { UiKey } from '../i18n/strings';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { setTracking, trackingInfo, type TrackingInfo } from './tracking';
import { TRACKING_LABEL, emText, refusalKey, trackingTitle } from './trackingUi';

/* Writer's toolbar Spacing control (labelled Kerning until 2026-12-12; the id stays btnKerning): shown when Project Settings enables meta.kerningToolbar. Reads and writes the
   book's theme.kerning ("on" | "off", matching BEUK:finetune in the Style tab, EPUB, print and preview) so the writer
   can toggle optical kerning directly from the writing toolbar and see the pair-spacing change live on the page.

   BEUK:tracking (V, 2026-12-10; docs/superpowers/specs/2026-12-10-letter-spacing-design.md) — the popover grows:
   - Chapter headings: the book's theme.titleTracking, with EXACTLY the steps 1.0's renderer draws and its values
     (client/index.html TITLE_TRACKINGS: tight, standard, open, wide; HEADING_TRACKINGS below, pinned to it by
     studio/test/tracking-controls.test.tsx). Written as the Style tab's Fine-tune writes it: Standard takes the field
     away (the theme exactly as before), a step makes the theme the writer's own (activePreset off).
   - A live specimen of the chapter heading with those settings. Display only: it writes nothing. For Standard it
     claims no spacing (the heading keeps its look's own), so the readout says "Standard", never "0 em".
   - Selected text: the five steps and Clear on the words selected in the chapter, the same command as the selection
     bar's Spacing menu (setTracking: the editor's own transaction; refused in Suggest mode, or where the words cannot
     say the span back, with a toast). */

export type BookKerning = 'on' | 'off';
export type HeadingTracking = 'tight' | 'standard' | 'open' | 'wide';

/** 1.0's TITLE_TRACKINGS: each heading step and the em it sets (standard: none). */
export const HEADING_TRACKINGS: readonly (readonly [HeadingTracking, number])[] = [
  ['tight', -0.02],
  ['standard', 0],
  ['open', 0.03],
  ['wide', 0.07],
];
const HEADING_LABEL: Readonly<Record<HeadingTracking, UiKey>> = {
  tight: 'type.titleSpacingTight',
  standard: 'type.titleSpacingStandard',
  open: 'type.titleSpacingOpen',
  wide: 'type.titleSpacingWide',
};
const isHeadingStep = (v: unknown): v is HeadingTracking => typeof v === 'string' && HEADING_TRACKINGS.some(([k]) => k === v);

export type KerningState = {
  /** Project Settings toggle: whether the Kerning button is shown on the writer's toolbar. */
  toolbarOn: boolean;
  /** Book-wide optical kerning (theme.kerning === 'off' ? 'off' : 'on'). */
  kerning: BookKerning;
  /** The chapter headings' spacing as 1.0 reads it (titleTrackingOf: anything not a step reads as standard). */
  titleTracking: HeadingTracking;
  /** The book's heading face, for the specimen ('' when none is set). */
  headFont: string;
  /** Neither book-wide key is written (what Reset to default leaves): the Reset button is off. */
  spacingDefault: boolean;
};

function readKerningState(ydoc: Y.Doc | null): KerningState {
  if (!ydoc) return { toolbarOn: false, kerning: 'on', titleTracking: 'standard', headFont: '', spacingDefault: true };
  const meta = getMetaValue(ydoc, 'meta') as { kerningToolbar?: unknown } | undefined;
  const theme = getMetaValue(ydoc, 'theme') as { kerning?: unknown; titleTracking?: unknown; headFont?: unknown } | undefined;
  return {
    toolbarOn: meta?.kerningToolbar === true,
    kerning: theme?.kerning === 'off' ? 'off' : 'on',
    titleTracking: isHeadingStep(theme?.titleTracking) ? theme.titleTracking : 'standard',
    headFont: typeof theme?.headFont === 'string' ? theme.headFont : '',
    spacingDefault: !theme || (!Object.hasOwn(theme, 'kerning') && !Object.hasOwn(theme, 'titleTracking')),
  };
}

const sameState = (a: KerningState, b: KerningState): boolean =>
  a.toolbarOn === b.toolbarOn && a.kerning === b.kerning && a.titleTracking === b.titleTracking && a.headFont === b.headFont && a.spacingDefault === b.spacingDefault;

export function useKerningState(ydoc: Y.Doc | null): KerningState {
  const [state, setState] = useState<KerningState>(() => readKerningState(ydoc));
  useEffect(() => {
    setState(readKerningState(ydoc));
    if (!ydoc) return;
    return observeMetaKeys(ydoc, (keys) => {
      if (keys.has('meta') || keys.has('theme')) {
        const next = readKerningState(ydoc);
        setState((cur) => (sameState(cur, next) ? cur : next));
      }
    });
  }, [ydoc]);
  return state;
}

/** Update theme.kerning in Yjs (matching BEUK:finetune: "on" removes the key so untouched defaults stay clean). */
export function setBookKerning(ydoc: Y.Doc, value: BookKerning): void {
  const cur = (getMetaValue(ydoc, 'theme') as Record<string, unknown> | undefined) ?? {};
  const currentVal: BookKerning = cur.kerning === 'off' ? 'off' : 'on';
  if (currentVal === value) return;
  const next: Record<string, unknown> = { ...cur };
  if (value === 'off') next.kerning = 'off';
  else delete next.kerning;
  ydoc.transact(() => {
    setMeta(ydoc, 'theme', next as never);
    setMeta(ydoc, 'activePreset', null as never);
  }, 'kerning-toolbar');
}

/** Update theme.titleTracking in Yjs, as 1.0's setTitleFineTune does: "standard" removes the key, so the theme is
 *  again exactly what it was; the step already shown changes nothing. */
export function setBookTitleTracking(ydoc: Y.Doc, value: HeadingTracking): void {
  const cur = (getMetaValue(ydoc, 'theme') as Record<string, unknown> | undefined) ?? {};
  const shown: HeadingTracking = isHeadingStep(cur.titleTracking) ? cur.titleTracking : 'standard';
  const had = Object.hasOwn(cur, 'titleTracking') ? cur.titleTracking : undefined;
  const want = value === 'standard' ? undefined : value;
  if (had === want && shown === value) return;
  const next: Record<string, unknown> = { ...cur };
  if (want === undefined) delete next.titleTracking;
  else next.titleTracking = want;
  ydoc.transact(() => {
    setMeta(ydoc, 'theme', next as never);
    setMeta(ydoc, 'activePreset', null as never);
  }, 'kerning-toolbar');
}

/** Both of this popover's book-wide settings are at their defaults (kerning on, headings Standard). */
export function spacingIsDefault(ydoc: Y.Doc): boolean {
  const cur = (getMetaValue(ydoc, 'theme') as Record<string, unknown> | undefined) ?? {};
  return !Object.hasOwn(cur, 'kerning') && !Object.hasOwn(cur, 'titleTracking');
}

/** Reset to default (V, 2026-12-12): ONLY the two book-wide settings this popover owns, theme.kerning and
 *  theme.titleTracking, go back to what a theme without them means ("on", "standard": the keys removed). No other theme
 *  key, no Fine-tune step, no {trk:} spacing in the text. One transaction, one undo step, as the setters; and
 *  activePreset goes off for the same reason theirs does (the theme is no longer the preset's as it was chosen). */
export function resetBookSpacing(ydoc: Y.Doc): void {
  if (spacingIsDefault(ydoc)) return;
  const cur = (getMetaValue(ydoc, 'theme') as Record<string, unknown> | undefined) ?? {};
  const next: Record<string, unknown> = { ...cur };
  delete next.kerning;
  delete next.titleTracking;
  ydoc.transact(() => {
    setMeta(ydoc, 'theme', next as never);
    setMeta(ydoc, 'activePreset', null as never);
  }, 'kerning-toolbar');
}

/** The open chapter's title, for the specimen. */
function useSectionTitle(sectionMap: Y.Map<unknown> | null): string {
  const read = () => {
    const v = sectionMap?.get('title');
    return typeof v === 'string' ? v.trim() : '';
  };
  const [title, setTitle] = useState(read);
  useEffect(() => {
    setTitle(read());
    if (!sectionMap) return;
    const on = () => setTitle(read());
    sectionMap.observe(on);
    return () => sectionMap.unobserve(on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sectionMap]);
  return title;
}

const NO_SEL: TrackingInfo = { selected: false, step: null, any: false };

/** The chapter selection's letter spacing, followed while the popover is open. */
function useSelectionTracking(editor: Editor | null, active: boolean): TrackingInfo {
  const [info, setInfo] = useState<TrackingInfo>(NO_SEL);
  useEffect(() => {
    if (!active || !editor || editor.isDestroyed) {
      setInfo(NO_SEL);
      return;
    }
    const sync = () => {
      const k = editor.isDestroyed ? NO_SEL : trackingInfo(editor.state);
      setInfo((c) => (c.selected === k.selected && c.step === k.step && c.any === k.any ? c : k));
    };
    sync();
    editor.on('selectionUpdate', sync);
    editor.on('transaction', sync);
    return () => {
      editor.off('selectionUpdate', sync);
      editor.off('transaction', sync);
    };
  }, [editor, active]);
  return info;
}

type Props = {
  ydoc: Y.Doc | null;
  /** The open chapter's editor (the "Selected text" part acts on its selection). */
  editor?: Editor | null;
  /** The open section (its title is the specimen's). */
  sectionMap?: Y.Map<unknown> | null;
};

export function KerningButton({ ydoc, editor = null, sectionMap = null }: Props) {
  const { t, lang } = useLocale();
  const toast = useToast();
  const { toolbarOn, kerning, titleTracking, headFont, spacingDefault } = useKerningState(ydoc);
  const title = useSectionTitle(sectionMap);
  const [open, setOpen] = useState(false);
  const sel = useSelectionTracking(editor, open);
  const wrapRef = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toolbarOn) setOpen(false);
  }, [toolbarOn]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node | null;
      if (wrapRef.current && target && !wrapRef.current.contains(target)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current || !popRef.current) return;
    const br = btnRef.current.getBoundingClientRect();
    const pop = popRef.current;
    const pw = pop.offsetWidth || 300;
    const ph = pop.offsetHeight || 420;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(8, Math.min(br.left, vw - pw - 8));
    const top = Math.min(br.bottom + 6, Math.max(8, vh - ph - 8));
    pop.style.left = `${left}px`;
    pop.style.top = `${top}px`;
  }, [open]);

  if (!toolbarOn || !ydoc) return null;

  const stateLabel = t(kerning === 'off' ? 'type.kerningOff' : 'type.kerningOn');
  const headingEm = HEADING_TRACKINGS.find(([k]) => k === titleTracking)![1];
  const headingTitle = (k: HeadingTracking, em: number) => (k === 'standard' ? t(HEADING_LABEL[k]) : t('next.kerning.trackedState', { label: t(HEADING_LABEL[k]), em: emText(lang, em) }));
  const canSpace = !!editor && !editor.isDestroyed && sel.selected;
  const space = (step: TrackingStep | null) => {
    if (!editor || editor.isDestroyed) return;
    setTracking(editor, step, (why) => toast(t(refusalKey(why)), 'Info'));
  };
  // the selection's step ("Wide · +0.12 em"); words selected with none: nothing to say; none selected: how to begin
  const selectedHint = sel.step ? trackingTitle(t, lang, sel.step) : sel.selected ? '' : t('next.kerning.highlightHint');

  return (
    <div className="kn-wrap" ref={wrapRef}>
      <button
        ref={btnRef}
        type="button"
        className="tool-btn"
        id="btnKerning"
        data-collapse={3}
        data-kerning={kerning}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-pressed={kerning === 'off'}
        title={t('next.kerning.title', { state: stateLabel })}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((o) => !o)}
      >
        <Icon name="Type" />
        <span className="tl">{t('next.kerning.btn')}</span>
      </button>
      {open && (
        <div
          className="cp-pop kn-pop"
          id="knPop"
          role="dialog"
          aria-label={t('next.kerning.popTitle')}
          ref={popRef}
          // the chapter's selection stays the writer's while the popover's controls are used
          onMouseDown={(e) => e.preventDefault()}
        >
          <div className="kn-head">
            <span className="cp-gname">{t('next.kerning.popTitle')}</span>
            <button
              type="button"
              className="kn-close"
              id="knClose"
              aria-label={t('next.kerning.close')}
              onClick={() => {
                setOpen(false);
                btnRef.current?.focus();
              }}
            >
              <Icon name="X" />
            </button>
          </div>

          <div className="kn-sample-box kn-heading-box">
            <div className="kn-sample-row">
              <span className="kn-sample-lab">{t('next.kerning.specimenLabel')}</span>
              <span className="kn-readout" id="knSpecimenReadout">
                {t('next.kerning.specimenReadout', { state: stateLabel, em: titleTracking === 'standard' ? t('type.titleSpacingStandard') : emText(lang, headingEm) })}
              </span>
            </div>
            <div
              className="kn-heading-specimen"
              id="knSpecimen"
              data-kerning={kerning}
              aria-hidden="true"
              style={{
                ...(headFont && { fontFamily: `"${headFont.replace(/["\\]/g, '')}", "EB Garamond", Georgia, serif` }),
                ...(titleTracking !== 'standard' && { letterSpacing: `${headingEm}em` }),
              }}
            >
              {title || t('next.kerning.fallbackTitle')}
            </div>
          </div>

          <div className="kn-sec">
            <span className="kn-sec-h">{t('next.kerning.opticalLabel')}</span>
            <span className="kn-sec-sub">{t('next.kerning.opticalDesc')}</span>
            <div className="seg kn-seg" role="group" aria-label={t('type.kerning')}>
              <button
                type="button"
                className={kerning === 'on' ? 'active' : ''}
                aria-pressed={kerning === 'on'}
                data-kn-opt="on"
                onClick={() => setBookKerning(ydoc, 'on')}
              >
                {t('type.kerningOn')}
              </button>
              <button
                type="button"
                className={kerning === 'off' ? 'active' : ''}
                aria-pressed={kerning === 'off'}
                data-kn-opt="off"
                onClick={() => setBookKerning(ydoc, 'off')}
              >
                {t('type.kerningOff')}
              </button>
            </div>
            <div className="kn-sample-box">
              <span className="kn-sample-lab">{t('next.kerning.sampleLabel')}</span>
              <div className="kn-specimen" data-kerning={kerning} aria-hidden="true">
                AV · To · We · Ty · Va
              </div>
            </div>
            <p className="kn-hint">{t('type.kerningHint')}</p>
          </div>

          <div className="kn-sec">
            <span className="kn-sec-h" id="knHeadingsLab">
              {t('next.kerning.headingsLabel')}
            </span>
            <div className="kn-tiles kn-tiles-4" role="group" aria-labelledby="knHeadingsLab">
              {HEADING_TRACKINGS.map(([k, em]) => (
                <button
                  key={k}
                  type="button"
                  className={'kn-tile' + (titleTracking === k ? ' active' : '')}
                  aria-pressed={titleTracking === k}
                  data-kn-heading={k}
                  title={headingTitle(k, em)}
                  onClick={() => setBookTitleTracking(ydoc, k)}
                >
                  {t(HEADING_LABEL[k])}
                </button>
              ))}
            </div>
          </div>

          <div className="kn-sec">
            <button
              type="button"
              className="kn-tile"
              id="knReset"
              data-kn-reset
              title={t('next.kerning.resetTitle')}
              disabled={spacingDefault}
              onClick={() => resetBookSpacing(ydoc)}
            >
              {t('next.kerning.reset')}
            </button>
          </div>

          <div className="kn-sec">
            <div className="kn-sec-row">
              <span className="kn-sec-h" id="knSelectedLab">
                {t('next.kerning.selectedLabel')}
              </span>
              <span className="kn-readout" id="knSelectedHint">
                {selectedHint}
              </span>
            </div>
            <div className="kn-tiles kn-tiles-3" role="group" aria-labelledby="knSelectedLab">
              {TRACKING_STEPS.map((k) => (
                <button
                  key={k}
                  type="button"
                  className={'kn-tile' + (sel.step === k ? ' active' : '')}
                  aria-pressed={sel.step === k}
                  data-kn-track={k}
                  title={trackingTitle(t, lang, k)}
                  disabled={!canSpace}
                  onClick={() => space(k)}
                >
                  <span style={{ letterSpacing: TRACKING_EM[k] + 'em' }}>{t(TRACKING_LABEL[k])}</span>
                </button>
              ))}
              <button
                type="button"
                className="kn-tile"
                data-kn-track="clear"
                title={t('next.kerning.clear')}
                disabled={!canSpace || !sel.any}
                onClick={() => space(null)}
              >
                {t('next.kerning.clear')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
