import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon, type IconName } from '../shell/Icon';
import { stopsForTrack, type TourCenterTab, type TourStop, type TourTrackId } from './tracks';
import type { ImportedBookContext, TourPhase } from './state';

type BoxRect = {
  x: number;
  y: number;
  w: number;
  h: number;
};

type Props = {
  phase: TourPhase;
  track: TourTrackId;
  step: number;
  replay: boolean;
  imported: ImportedBookContext | null;
  blocked: boolean;
  emptyDesk: boolean;
  sampleLoaded: boolean;
  importReady: boolean;
  canWrite: boolean;
  onStartSpotlight: (track: TourTrackId, replay?: boolean) => void;
  onLoadSampleAndTour: () => void;
  onStep: (nextStep: number) => void;
  onSkip: () => void;
  onFinish: (action?: 'import' | 'sample' | 'write') => void;
  onClosePicker: () => void;
  onEnsureTab: (tab: TourCenterTab) => void;
};

const PAD = 6;
const MARGIN = 14;
const CARD_MAX_W = 360;
const MOBILE_BP = 640;

function isElVisible(el: Element | null): el is HTMLElement {
  if (!el || !el.isConnected || !el.getClientRects().length) return false;
  const cs = getComputedStyle(el);
  if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const vw = document.documentElement.clientWidth || window.innerWidth;
  const vh = window.innerHeight;
  return r.right > 0 && r.bottom > 0 && r.left < vw && r.top < vh;
}

function findTarget(stop: TourStop): HTMLElement | null {
  for (const sel of stop.selectors) {
    const el = document.querySelector(sel);
    if (isElVisible(el)) return el;
  }
  return null;
}

function formatStepCounter(step: number, total: number): string {
  const a = String(step + 1).padStart(2, '0');
  const b = String(total).padStart(2, '0');
  return `${a} / ${b}`;
}

export function TourOverlay({
  phase,
  track,
  step,
  replay,
  imported,
  blocked,
  emptyDesk,
  sampleLoaded,
  importReady,
  canWrite,
  onStartSpotlight,
  onLoadSampleAndTour,
  onStep,
  onSkip,
  onFinish,
  onClosePicker,
  onEnsureTab,
}: Props) {
  const { t } = useLocale();
  const stops = useMemo(() => stopsForTrack(track), [track]);
  const safeStep = Math.max(0, Math.min(stops.length - 1, step));
  const currentStop = stops[safeStep]!;

  const cardRef = useRef<HTMLDivElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const [targetBox, setTargetBox] = useState<BoxRect | null>(null);
  const [cardPos, setCardPos] = useState<{ x: number; y: number; mobile: boolean }>({ x: 24, y: 24, mobile: false });
  const [vp, setVp] = useState<{ w: number; h: number }>({
    w: typeof window !== 'undefined' ? document.documentElement.clientWidth || window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  });

  // Switch the studio's center tab live whenever a spotlight stop asks for a specific workspace tab
  useEffect(() => {
    if (phase !== 'spotlight' || blocked) return;
    onEnsureTab(currentStop.tab);
  }, [phase, blocked, currentStop.tab, currentStop.id, onEnsureTab]);

  const measure = useCallback(() => {
    if (phase !== 'spotlight' || blocked) return;
    const vw = document.documentElement.clientWidth || window.innerWidth || 1280;
    const vh = window.innerHeight || 800;
    setVp({ w: vw, h: vh });
    const el = findTarget(currentStop);
    const mobile = vw <= MOBILE_BP;

    let box: BoxRect | null = null;
    if (el) {
      const r = el.getBoundingClientRect();
      const x1 = Math.max(4, r.left - PAD);
      const y1 = Math.max(4, r.top - PAD);
      const x2 = Math.min(vw - 4, r.right + PAD);
      const y2 = Math.min(vh - 4, r.bottom + PAD);
      box = { x: Math.round(x1), y: Math.round(y1), w: Math.max(0, Math.round(x2 - x1)), h: Math.max(0, Math.round(y2 - y1)) };
    }
    setTargetBox(box);

    const cw = cardRef.current?.offsetWidth || Math.min(CARD_MAX_W, vw - MARGIN * 2);
    const ch = cardRef.current?.offsetHeight || 240;
    const rtl = document.documentElement.getAttribute('dir') === 'rtl';

    if (mobile) {
      const cx = MARGIN;
      const cy = box && box.y + box.h / 2 > vh * 0.54 ? MARGIN : Math.max(MARGIN, vh - ch - MARGIN);
      setCardPos({ x: Math.round(cx), y: Math.round(cy), mobile: true });
      return;
    }

    let cx = (vw - cw) / 2;
    let cy = (vh - ch) / 2;
    if (box) {
      const gap = 14;
      const afterX = rtl ? box.x - gap - cw : box.x + box.w + gap;
      const beforeX = rtl ? box.x + box.w + gap : box.x - gap - cw;
      const fitsX = (x: number) => x >= MARGIN && x + cw <= vw - MARGIN;

      if (box.y + box.h + gap + ch <= vh - MARGIN) {
        cy = box.y + box.h + gap;
        cx = rtl ? box.x + box.w - cw : box.x;
      } else if (box.y - gap - ch >= MARGIN) {
        cy = box.y - gap - ch;
        cx = rtl ? box.x + box.w - cw : box.x;
      } else if (fitsX(afterX)) {
        cx = afterX;
        cy = box.y;
      } else if (fitsX(beforeX)) {
        cx = beforeX;
        cy = box.y;
      }
    }
    cx = Math.max(MARGIN, Math.min(vw - cw - MARGIN, cx));
    cy = Math.max(MARGIN, Math.min(vh - ch - MARGIN, cy));
    setCardPos({ x: Math.round(cx), y: Math.round(cy), mobile: false });
  }, [phase, blocked, currentStop]);

  useLayoutEffect(() => {
    if (phase !== 'spotlight' || blocked) return;
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      measure();
      raf2 = requestAnimationFrame(measure);
    });
    const onResize = () => measure();
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onResize, true);
    const id = window.setInterval(measure, 450);
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onResize, true);
      window.clearInterval(id);
    };
  }, [phase, blocked, measure, safeStep, track]);

  // Focus heading politely when phase or spotlight step changes
  useEffect(() => {
    if (phase === 'idle' || blocked) return;
    const timer = window.setTimeout(() => {
      try {
        titleRef.current?.focus({ preventScroll: true });
      } catch {
        titleRef.current?.focus();
      }
    }, 30);
    return () => window.clearTimeout(timer);
  }, [phase, safeStep, track, blocked]);

  // Keyboard shortcuts: Escape closes/skips; ArrowRight / ArrowLeft navigate spotlight
  useEffect(() => {
    if (phase === 'idle' || blocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        if (phase === 'picker') onClosePicker();
        else onSkip();
        return;
      }
      if (phase !== 'spotlight') return;
      const tag = (document.activeElement?.tagName ?? '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        if (safeStep < stops.length - 1) onStep(safeStep + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        if (safeStep > 0) onStep(safeStep - 1);
      }
    };
    document.addEventListener('keydown', onKey, true);
    return () => document.removeEventListener('keydown', onKey, true);
  }, [phase, blocked, safeStep, stops.length, onSkip, onClosePicker, onStep]);

  if (phase === 'idle' || blocked || typeof document === 'undefined') return null;

  /* ---- Phase 1: Hybrid Welcome Invite (Login or Post-Import) ---- */
  if (phase === 'invite') {
    const isImport = track === 'import';
    const previewRows: { icon: IconName; title: string; desc: string }[] = isImport
      ? [
          { icon: 'BookOpen', title: t('next.tour.inv.impRow1Title'), desc: t('next.tour.inv.impRow1Desc') },
          { icon: 'SlidersHorizontal', title: t('next.tour.inv.impRow2Title'), desc: t('next.tour.inv.impRow2Desc') },
          { icon: 'PackageCheck', title: t('next.tour.inv.impRow3Title'), desc: t('next.tour.inv.impRow3Desc') },
        ]
      : [
          { icon: 'PenLine', title: t('next.tour.inv.row1Title'), desc: t('next.tour.inv.row1Desc') },
          { icon: 'Type', title: t('next.tour.inv.row2Title'), desc: t('next.tour.inv.row2Desc') },
          { icon: 'BookMarked', title: t('next.tour.inv.row3Title'), desc: t('next.tour.inv.row3Desc') },
          { icon: 'Download', title: t('next.tour.inv.row4Title'), desc: t('next.tour.inv.row4Desc') },
        ];

    const chapterSummary =
      isImport && imported
        ? imported.title
          ? t('next.tour.inv.importMetaNamed', { title: imported.title, n: String(imported.chapters || 1) })
          : t('next.tour.inv.importMetaCount', { n: String(imported.chapters || 1) })
        : t('next.tour.inv.loginMeta');

    return createPortal(
      <div className="tour-invite-back" id="tourInviteBack" role="presentation">
        <div
          className="tour-invite-card"
          id="tourInviteCard"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tourInviteTitle"
          aria-describedby="tourInviteLead"
        >
          <div className="tour-invite-head">
            <span className="tour-invite-kicker">
              <Icon name={isImport ? 'BookOpen' : 'Feather'} />
              <span>{isImport ? t('next.tour.inv.importKicker') : t('next.tour.inv.loginKicker')}</span>
            </span>
            <button
              type="button"
              className="tour-x"
              id="tourInviteSkipX"
              aria-label={t('next.tour.closeTip')}
              data-tip="next.tour.closeTip"
              onClick={onSkip}
            >
              <Icon name="X" />
            </button>
          </div>

          <h2 id="tourInviteTitle" ref={titleRef} tabIndex={-1} className="tour-serif-title">
            {isImport ? t('next.tour.inv.importTitle') : t('next.tour.inv.loginTitle')}
          </h2>

          <p className="tour-invite-meta">{chapterSummary}</p>

          <p id="tourInviteLead" className="tour-invite-lead">
            {isImport ? t('next.tour.inv.importLead') : t('next.tour.inv.loginLead')}
          </p>

          <div className="tour-invite-grid">
            {previewRows.map((row) => (
              <div className="tour-invite-row" key={row.title}>
                <span className="tour-invite-ico" aria-hidden="true">
                  <Icon name={row.icon} />
                </span>
                <div className="tour-invite-row-copy">
                  <strong>{row.title}</strong>
                  <span>{row.desc}</span>
                </div>
              </div>
            ))}
          </div>

          <div className="tour-invite-actions">
            <button
              type="button"
              className="tb-btn primary tour-cta-main"
              id="btnTourStart"
              data-tip="next.tour.startTip"
              onClick={() => onStartSpotlight(track, false)}
            >
              <span>{isImport ? t('next.tour.inv.startImport') : t('next.tour.inv.startLogin')}</span>
              <Icon name="ArrowRight" />
            </button>

            {!isImport && emptyDesk && !sampleLoaded && (
              <button
                type="button"
                className="tb-btn tour-cta-alt"
                id="btnTourSampleStart"
                data-tip="next.tour.sampleStartTip"
                onClick={onLoadSampleAndTour}
              >
                <Icon name="BookOpen" />
                <span>{t('next.tour.inv.startWithSample')}</span>
              </button>
            )}

            <button
              type="button"
              className="tour-later-btn"
              id="btnTourNotNow"
              data-tip="next.tour.notNowTip"
              onClick={onSkip}
            >
              {isImport ? t('next.tour.inv.skipImport') : t('next.tour.notNow')}
            </button>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  /* ---- Replay Track Picker (from sidebar #btnTourAgain) ---- */
  if (phase === 'picker') {
    return createPortal(
      <div className="tour-invite-back" id="tourPickerBack" role="presentation" onClick={(e) => e.target === e.currentTarget && onClosePicker()}>
        <div
          className="tour-invite-card tour-picker-card"
          id="tourPickerCard"
          role="dialog"
          aria-modal="true"
          aria-labelledby="tourPickerTitle"
        >
          <div className="tour-invite-head">
            <span className="tour-invite-kicker">
              <Icon name="Map" />
              <span>{t('next.tour.picker.kicker')}</span>
            </span>
            <button
              type="button"
              className="tour-x"
              id="tourPickerClose"
              aria-label={t('next.tour.close')}
              data-tip="next.tour.closeTip"
              onClick={onClosePicker}
            >
              <Icon name="X" />
            </button>
          </div>

          <h2 id="tourPickerTitle" ref={titleRef} tabIndex={-1} className="tour-serif-title">
            {t('next.tour.picker.title')}
          </h2>

          <p className="tour-invite-lead">{t('next.tour.picker.lead')}</p>

          <div className="tour-picker-list">
            <button
              type="button"
              className="tour-picker-item"
              id="btnPickLoginTour"
              onClick={() => onStartSpotlight('login', true)}
            >
              <span className="tour-invite-ico" aria-hidden="true">
                <Icon name="Feather" />
              </span>
              <span className="tour-picker-copy">
                <strong>{t('next.tour.picker.loginName')}</strong>
                <span>{t('next.tour.picker.loginDesc')}</span>
              </span>
              <span className="tour-picker-meta">{t('next.tour.picker.stops', { n: String(stopsForTrack('login').length) })}</span>
            </button>

            <button
              type="button"
              className="tour-picker-item"
              id="btnPickImportTour"
              onClick={() => onStartSpotlight('import', true)}
            >
              <span className="tour-invite-ico" aria-hidden="true">
                <Icon name="BookOpen" />
              </span>
              <span className="tour-picker-copy">
                <strong>{t('next.tour.picker.importName')}</strong>
                <span>{t('next.tour.picker.importDesc')}</span>
              </span>
              <span className="tour-picker-meta">{t('next.tour.picker.stops', { n: String(stopsForTrack('import').length) })}</span>
            </button>
          </div>
        </div>
      </div>,
      document.body,
    );
  }

  /* ---- Phase 2: Live Spotlight Walkthrough ---- */
  const progress = (safeStep + 1) / stops.length;
  const isFinal = !!currentStop.isFinal || safeStep === stops.length - 1;
  const trackLabel = track === 'import' ? t('next.tour.trackImport') : t('next.tour.trackLogin');
  const stepTitle = t(currentStop.titleKey);
  const stepBody = t(currentStop.bodyKey);
  const stepTip = t(currentStop.tipKey);

  const ringStyle = targetBox
    ? ({
        '--tour-rx': `${targetBox.x}px`,
        '--tour-ry': `${targetBox.y}px`,
        '--tour-rw': `${targetBox.w}px`,
        '--tour-rh': `${targetBox.h}px`,
      } as React.CSSProperties)
    : undefined;

  const popStyle = {
    '--tour-x': `${cardPos.x}px`,
    '--tour-y': `${cardPos.y}px`,
  } as React.CSSProperties;

  return createPortal(
    <>
      {/* Smooth SVG Cutout Scrim — dims surrounding chrome while keeping the real highlighted control crisp */}
      <svg className="tour-scrim-svg" aria-hidden="true" width={vp.w} height={vp.h} viewBox={`0 0 ${vp.w} ${vp.h}`}>
        <defs>
          <mask id="beukTourSpotlightMask">
            <rect x="0" y="0" width={vp.w} height={vp.h} fill="white" />
            {targetBox && (
              <rect
                x={targetBox.x}
                y={targetBox.y}
                width={targetBox.w}
                height={targetBox.h}
                rx="10"
                ry="10"
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect
          className="tour-scrim-fill"
          x="0"
          y="0"
          width={vp.w}
          height={vp.h}
          mask="url(#beukTourSpotlightMask)"
        />
      </svg>

      {targetBox && <div className="tour-spotlight-ring" style={ringStyle} aria-hidden="true" />}

      <div
        ref={cardRef}
        id="tourCard"
        className={'tour-pop' + (cardPos.mobile ? ' is-mobile' : '')}
        style={popStyle}
        role="dialog"
        aria-modal="false"
        aria-labelledby="tourTitle"
        aria-describedby="tourBody"
        data-track={track}
        data-step={currentStop.id}
      >
        <div className="tour-pop-top">
          <div className="tour-pop-meta">
            <span className="tour-step-num" id="tourCount">
              {formatStepCounter(safeStep, stops.length)}
            </span>
            <span className="tour-sep" aria-hidden="true">·</span>
            <span className="tour-track-name">{trackLabel}</span>
          </div>
          <button
            type="button"
            className="tour-x"
            id="tourSkip"
            aria-label={t('next.tour.close')}
            data-tip="next.tour.closeTip"
            onClick={onSkip}
          >
            <Icon name="X" />
          </button>
        </div>

        <div className="tour-progress-track" aria-hidden="true">
          <div
            className="tour-progress-fill"
            style={{ transform: `scaleX(${progress.toFixed(4)})` }}
          />
        </div>

        <div className="tour-pop-head">
          <span className="tour-pop-ico" aria-hidden="true">
            <Icon name={currentStop.icon} />
          </span>
          <h2 id="tourTitle" ref={titleRef} tabIndex={-1} className="tour-serif-step">
            {stepTitle}
          </h2>
        </div>

        <p id="tourBody" className="tour-pop-body">
          {stepBody}
        </p>

        {stepTip && (
          <p className="tour-pop-tip">
            <Icon name="Sparkles" />
            <span>{stepTip}</span>
          </p>
        )}

        {isFinal && (
          <div className="tour-final-acts" id="tourActs">
            {track === 'login' ? (
              <>
                {importReady && (
                  <button
                    type="button"
                    className="tb-btn primary"
                    data-tour-act="import"
                    onClick={() => onFinish('import')}
                  >
                    <Icon name="Upload" />
                    <span>{t('next.tour.act.import')}</span>
                  </button>
                )}
                {!sampleLoaded && (
                  <button
                    type="button"
                    className="tb-btn"
                    data-tour-act="sample"
                    onClick={() => onFinish('sample')}
                  >
                    <Icon name="BookOpen" />
                    <span>{t('next.tour.act.sample')}</span>
                  </button>
                )}
                {canWrite && (
                  <button
                    type="button"
                    className="tb-btn"
                    data-tour-act="write"
                    onClick={() => onFinish('write')}
                  >
                    <Icon name="PenLine" />
                    <span>{t('next.tour.act.write')}</span>
                  </button>
                )}
              </>
            ) : (
              <button
                type="button"
                className="tb-btn primary"
                data-tour-act="write"
                onClick={() => onFinish('write')}
              >
                <Icon name="Check" />
                <span>{t('next.tour.act.startEditing')}</span>
              </button>
            )}
          </div>
        )}

        <div className="tour-pop-nav">
          <button
            type="button"
            className="tb-btn"
            id="tourBack"
            hidden={safeStep === 0}
            data-tip="next.tour.backTip"
            onClick={() => onStep(safeStep - 1)}
          >
            <Icon name="ArrowLeft" />
            <span>{t('next.tour.back')}</span>
          </button>

          {!isFinal ? (
            <button
              type="button"
              className="tb-btn primary"
              id="tourNext"
              data-tip="next.tour.nextTip"
              onClick={() => onStep(safeStep + 1)}
            >
              <span>{t('next.tour.next')}</span>
              <Icon name="ArrowRight" />
            </button>
          ) : (
            <button
              type="button"
              className="tb-btn"
              id="tourDoneBtn"
              data-tip="next.tour.doneTip"
              onClick={() => onFinish()}
            >
              <Icon name="Check" />
              <span>{replay ? t('next.tour.close') : t('next.tour.done')}</span>
            </button>
          )}
        </div>
      </div>

      <div className="tour-live" id="tourLive" role="status" aria-live="polite">
        {t('next.tour.live', {
          step: String(safeStep + 1),
          total: String(stops.length),
          title: stepTitle,
        })}
      </div>
    </>,
    document.body,
  );
}
