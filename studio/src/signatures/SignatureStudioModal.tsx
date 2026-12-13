import { useCallback, useEffect, useRef, useState, type ChangeEvent, type DragEvent, type PointerEvent as ReactPointerEvent } from 'react';
import type { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { styleUi } from '../style/session';
import { styleRun } from '../style/session';
import {
  downloadSignatureTtf,
  installSignatureInBook,
  sigSave,
  uniqueSignatureFamily,
  type SignatureRec,
} from './store';
import {
  forgeSignatureFontFromImageData,
  loadImageFromFile,
  rasterizeImage,
  rasterizeStrokes,
  sanitizeSignatureFamily,
  SIG_GLYPH_CHAR,
  toArrayBuffer,
  verifyTtfLoads,
  type ForgedSignatureFont,
  type InkPoint,
  type InkStroke,
} from './ttfForge';
import '../styles/signatures.css';

type Mode = 'draw' | 'upload';
type Surface = 'paper' | 'dark';
type ContextView = 'letter' | 'titlepage' | 'dedication';

interface Props {
  /** The Style tab's t (its frame is drawn without a LocaleProvider in its tests, so it is handed down). */
  t: ReturnType<typeof useLocale>['t'];
  open: boolean;
  onClose: () => void;
  /** Optional existing signature to re-forge / update. */
  editing?: SignatureRec | null;
  /** Called after saving to My Signatures (and installing into the current book). */
  onSaved?: (rec: SignatureRec) => void;
}

const PAD_W = 600;
const PAD_H = 220;

export function SignatureStudioModal({ t, open, onClose, editing = null, onSaved }: Props) {
  // mounted with the Style tab (closed until asked): its toasts go the frame's way (styleUi), as My themes'
  const toast = (msg: string, icon: string) => styleUi.toast(msg, icon);

  const [mode, setMode] = useState<Mode>('draw');
  const [name, setName] = useState('');
  const [penWeight, setPenWeight] = useState<number>(3.2);
  const [strokes, setStrokes] = useState<InkStroke[]>([]);
  const [uploadedImg, setUploadedImg] = useState<HTMLImageElement | null>(null);
  const [uploadThumb, setUploadThumb] = useState<string>('');
  const [dragOver, setDragOver] = useState(false);

  const [autoThreshold, setAutoThreshold] = useState(true);
  const [threshold, setThreshold] = useState(168);
  const [despeckle, setDespeckle] = useState(true);
  const [rotationDeg, setRotationDeg] = useState(0);
  const [smoothness, setSmoothness] = useState(0.55);

  const [surface, setSurface] = useState<Surface>('paper');
  const [contextView, setContextView] = useState<ContextView>('letter');
  const [forged, setForged] = useState<ForgedSignatureFont | null>(null);
  const [probeFamily, setProbeFamily] = useState<string>('');
  const [verified, setVerified] = useState(false);
  const [forgeError, setForgeError] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const activeStrokeRef = useRef<InkStroke | null>(null);
  const lastSampleRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const probeSeqRef = useRef(0);
  const activeProbeFaceRef = useRef<FontFace | null>(null);

  // Pull book metadata (author & title) for realistic specimen preview
  const bookMeta = (() => {
    const m = styleRun((c) => {
      const st = c.getState() as unknown as { meta?: { title?: string; author?: string } };
      return {
        title: String(st?.meta?.title ?? '').trim() || 'The Lantern Coast',
        author: String(st?.meta?.author ?? '').trim() || 'Author Name',
      };
    });
    return m ?? { title: 'The Lantern Coast', author: 'Author Name' };
  })();

  // Reset workshop state when opened
  useEffect(() => {
    if (!open) return;
    const defaultName = editing?.name || (bookMeta.author && bookMeta.author !== 'Author Name' ? `${bookMeta.author} Signature` : 'My Signature');
    setName(defaultName);
    setMode('draw');
    setStrokes([]);
    setUploadedImg(null);
    setUploadThumb('');
    setAutoThreshold(true);
    setThreshold(168);
    setDespeckle(true);
    setRotationDeg(0);
    setSmoothness(0.55);
    setForged(null);
    setForgeError('');
    setVerified(false);
  }, [open, editing?.key]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cleanup temporary probe FontFace on close
  useEffect(() => {
    if (open) return;
    if (activeProbeFaceRef.current && typeof document !== 'undefined') {
      document.fonts.delete(activeProbeFaceRef.current);
      activeProbeFaceRef.current = null;
    }
  }, [open]);

  // Repaint the drawing pad whenever strokes change
  const paintPad = useCallback((list: InkStroke[]) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#1b1713';
    for (const stroke of list) {
      if (!stroke.length) continue;
      if (stroke.length === 1) {
        const p = stroke[0]!;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(1.2, p.r), 0, Math.PI * 2);
        ctx.fill();
        continue;
      }
      for (let i = 1; i < stroke.length; i++) {
        const a = stroke[i - 1]!;
        const b = stroke[i]!;
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        const steps = Math.max(1, Math.ceil(dist / 1.2));
        for (let s = 0; s <= steps; s++) {
          const frac = s / steps;
          const x = a.x + (b.x - a.x) * frac;
          const y = a.y + (b.y - a.y) * frac;
          const r = Math.max(1, a.r + (b.r - a.r) * frac);
          ctx.beginPath();
          ctx.arc(x, y, r, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }, []);

  useEffect(() => {
    if (open && mode === 'draw') paintPad(strokes);
  }, [open, mode, strokes, paintPad]);

  const padCoords = (e: ReactPointerEvent<HTMLCanvasElement>): { x: number; y: number } => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / Math.max(1, rect.width)) * canvas.width,
      y: ((e.clientY - rect.top) / Math.max(1, rect.height)) * canvas.height,
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const { x, y } = padCoords(e);
    const pressure = e.pressure && e.pressure > 0 && e.pressure < 1 ? e.pressure : 0.65;
    const pt: InkPoint = { x, y, r: Math.max(1.3, penWeight * (0.65 + pressure * 0.55)) };
    const nextStroke: InkStroke = [pt];
    activeStrokeRef.current = nextStroke;
    lastSampleRef.current = { x, y, t: performance.now() };
    paintPad([...strokes, nextStroke]);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const cur = activeStrokeRef.current;
    if (!cur) return;
    const { x, y } = padCoords(e);
    const last = lastSampleRef.current;
    const now = performance.now();
    if (last && Math.hypot(x - last.x, y - last.y) < 1.5) return;
    const dt = last ? Math.max(4, now - last.t) : 16;
    const dist = last ? Math.hypot(x - last.x, y - last.y) : 0;
    const velocity = dist / dt; // px/ms
    // Fountain-pen feel: slower turns slightly thicker, fast flicks taper crisply
    const velFactor = Math.max(0.55, Math.min(1.18, 1.12 - velocity * 0.32));
    const pressure = e.pressure && e.pressure > 0 && e.pressure < 1 ? 0.5 + e.pressure * 0.85 : 1;
    const prevR = cur[cur.length - 1]?.r ?? penWeight;
    const targetR = Math.max(1.1, penWeight * velFactor * pressure);
    const smoothR = prevR * 0.55 + targetR * 0.45;
    cur.push({ x, y, r: smoothR });
    lastSampleRef.current = { x, y, t: now };
    paintPad([...strokes, cur]);
  };

  const finishStroke = () => {
    const cur = activeStrokeRef.current;
    if (!cur) return;
    activeStrokeRef.current = null;
    lastSampleRef.current = null;
    if (cur.length) setStrokes((prev) => [...prev, cur]);
  };

  const handleFile = async (file: File | null | undefined) => {
    if (!file) return;
    try {
      setForgeError('');
      const img = await loadImageFromFile(file);
      setUploadedImg(img);
      const canvas = document.createElement('canvas');
      const s = Math.min(1, 400 / Math.max(1, img.naturalWidth || img.width), 160 / Math.max(1, img.naturalHeight || img.height));
      canvas.width = Math.max(16, Math.round((img.naturalWidth || img.width) * s));
      canvas.height = Math.max(16, Math.round((img.naturalHeight || img.height) * s));
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        setUploadThumb(canvas.toDataURL('image/png'));
      }
      setAutoThreshold(true);
      setMode('upload');
    } catch (err) {
      setForgeError(err instanceof Error ? err.message : 'Could not read image.');
    }
  };

  const onFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    void handleFile(e.target.files?.[0]);
    e.target.value = '';
  };

  const onDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragOver(false);
    void handleFile(e.dataTransfer.files?.[0]);
  };

  // Debounced live forging of the real .ttf font + FontFace verification
  useEffect(() => {
    if (!open) return;
    const hasInput = mode === 'draw' ? strokes.length > 0 : !!uploadedImg;
    if (!hasInput) {
      setForged(null);
      setVerified(false);
      setForgeError('');
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const imgData =
          mode === 'draw'
            ? rasterizeStrokes(strokes, PAD_W, PAD_H)
            : rasterizeImage(uploadedImg!, rotationDeg);
        const result = forgeSignatureFontFromImageData(imgData, {
          familyName: uniqueSignatureFamily(sanitizeSignatureFamily(name || 'Author Signature'), editing?.key),
          autoThreshold: mode === 'draw' ? false : autoThreshold,
          threshold: mode === 'draw' ? 180 : threshold,
          despeckle: mode === 'draw' ? false : despeckle,
          smoothness,
        });
        if (cancelled) return;
        if (mode === 'upload' && autoThreshold && result.computedThreshold !== threshold) {
          setThreshold(result.computedThreshold);
        }
        const seq = ++probeSeqRef.current;
        const pFam = `BeukSigProbe_${seq}`;
        const ok = await verifyTtfLoads(result.ttfBytes, pFam);
        if (cancelled) return;
        if (ok && typeof FontFace !== 'undefined') {
          const face = new FontFace(pFam, toArrayBuffer(result.ttfBytes));
          await face.load();
          if (cancelled) return;
          if (activeProbeFaceRef.current) document.fonts.delete(activeProbeFaceRef.current);
          document.fonts.add(face);
          activeProbeFaceRef.current = face;
          setProbeFamily(pFam);
        }
        setForged(result);
        setVerified(ok);
        setForgeError('');
      } catch (err) {
        if (!cancelled) {
          setForged(null);
          setVerified(false);
          setForgeError(err instanceof Error ? err.message : 'Could not trace signature.');
        }
      }
    }, 110);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, mode, strokes, uploadedImg, autoThreshold, threshold, despeckle, rotationDeg, smoothness, name]);

  const handleSave = async () => {
    if (!forged || saving) return;
    setSaving(true);
    try {
      const rec = await sigSave(name.trim() || forged.family, forged, editing?.key);
      if (await installSignatureInBook(rec)) toast(t('sig.saved', { name: rec.name }), 'signature');
      else toast(t('sig.familyTaken', { name: rec.doc.family }), 'alert-triangle'); // kept in My signatures; this book holds a font of that name
      onSaved?.(rec);
      onClose();
    } catch {
      toast(t('sig.saveFail'), 'alert-triangle');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = () => {
    if (!forged) return;
    downloadSignatureTtf(forged.family, forged.ttfBase64);
  };

  const kb = forged ? (forged.ttfBytes.length / 1024).toFixed(1) : '0';

  return (
    <Dialog
      open={open}
      onClose={onClose}
      id="modalSignatureStudio"
      z={72}
      labelledBy="sigStudioTitle"
      className="sig-modal"
    >
      <div className="sig-modal-head">
        <h2 id="sigStudioTitle">
          <Icon name="Signature" />
          <span>{t('sig.studioTitle')}</span>
        </h2>
        <button type="button" className="tb-btn" onClick={onClose} aria-label={t('sig.close')}>
          <Icon name="X" />
        </button>
      </div>

      <div className="sig-modal-body">
        {/* Left Column: Capture & Refine */}
        <div className="sig-col">
          <div>
            <label className="field-lab" htmlFor="sigFontName">
              {t('sig.nameLabel')}
            </label>
            <input
              id="sigFontName"
              className="txt-input"
              type="text"
              maxLength={80}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={t('sig.namePh')}
            />
          </div>

          <div className="sig-row-bar">
            <div className="seg" role="tablist" aria-label={t('sig.inputMode')}>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'draw'}
                className={mode === 'draw' ? 'active' : undefined}
                onClick={() => setMode('draw')}
              >
                {t('sig.modeDraw')}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'upload'}
                className={mode === 'upload' ? 'active' : undefined}
                onClick={() => setMode('upload')}
              >
                {t('sig.modeUpload')}
              </button>
            </div>

            {mode === 'draw' && (
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="tb-btn"
                  disabled={!strokes.length}
                  onClick={() => setStrokes((s) => s.slice(0, -1))}
                >
                  <Icon name="Undo2" />
                  <span>{t('sig.undo')}</span>
                </button>
                <button
                  type="button"
                  className="tb-btn"
                  disabled={!strokes.length}
                  onClick={() => setStrokes([])}
                >
                  <span>{t('sig.clear')}</span>
                </button>
              </div>
            )}
          </div>

          {mode === 'draw' ? (
            <>
              <div className="sig-pad-wrap">
                <div className="sig-pad-baseline" aria-hidden="true" />
                {!strokes.length && <div className="sig-pad-hint">{t('sig.drawHint')}</div>}
                <canvas
                  ref={canvasRef}
                  width={PAD_W}
                  height={PAD_H}
                  className="sig-pad-canvas"
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={finishStroke}
                  onPointerCancel={finishStroke}
                />
              </div>
              <div className="sig-controls">
                <div>
                  <label className="field-lab" htmlFor="sigPenWeight">
                    {t('sig.penWeight')}
                  </label>
                  <input
                    id="sigPenWeight"
                    type="range"
                    min="1.6"
                    max="6"
                    step="0.2"
                    value={penWeight}
                    onChange={(e) => setPenWeight(Number(e.target.value))}
                  />
                </div>
                <div>
                  <label className="field-lab" htmlFor="sigSmoothDraw">
                    {t('sig.smoothness')}
                  </label>
                  <input
                    id="sigSmoothDraw"
                    type="range"
                    min="0"
                    max="1"
                    step="0.05"
                    value={smoothness}
                    onChange={(e) => setSmoothness(Number(e.target.value))}
                  />
                </div>
              </div>
            </>
          ) : (
            <>
              <div
                className={`sig-dropzone${dragOver ? ' over' : ''}`}
                role="button"
                tabIndex={0}
                onClick={() => fileInputRef.current?.click()}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={onDrop}
              >
                {uploadThumb ? (
                  <>
                    <img src={uploadThumb} alt={t('sig.uploadedAlt')} className="sig-upload-thumb" />
                    <span className="sig-card-sub">{t('sig.replacePhoto')}</span>
                  </>
                ) : (
                  <>
                    <Icon name="Upload" />
                    <strong>{t('sig.uploadPrompt')}</strong>
                    <span className="sig-card-sub">{t('sig.uploadFormats')}</span>
                  </>
                )}
              </div>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml,.png,.jpg,.jpeg,.webp,.svg"
                style={{ display: 'none' }}
                onChange={onFileChange}
              />

              {uploadedImg && (
                <div className="sig-controls">
                  <div>
                    <label className="field-lab" htmlFor="sigThreshold">
                      {t('sig.contrast')} · {threshold}
                    </label>
                    <input
                      id="sigThreshold"
                      type="range"
                      min="35"
                      max="235"
                      step="1"
                      value={threshold}
                      onChange={(e) => {
                        setAutoThreshold(false);
                        setThreshold(Number(e.target.value));
                      }}
                    />
                  </div>
                  <div>
                    <label className="field-lab" htmlFor="sigRotate">
                      {t('sig.straighten')} · {rotationDeg > 0 ? `+${rotationDeg}°` : `${rotationDeg}°`}
                    </label>
                    <input
                      id="sigRotate"
                      type="range"
                      min="-15"
                      max="15"
                      step="0.5"
                      value={rotationDeg}
                      onChange={(e) => setRotationDeg(Number(e.target.value))}
                    />
                  </div>
                  <div>
                    <label className="field-lab" htmlFor="sigSmoothUpload">
                      {t('sig.smoothness')}
                    </label>
                    <input
                      id="sigSmoothUpload"
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={smoothness}
                      onChange={(e) => setSmoothness(Number(e.target.value))}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, paddingTop: 18 }}>
                    <input
                      id="sigDespeckle"
                      type="checkbox"
                      checked={despeckle}
                      onChange={(e) => setDespeckle(e.target.checked)}
                    />
                    <label className="field-lab" htmlFor="sigDespeckle" style={{ margin: 0 }}>
                      {t('sig.despeckle')}
                    </label>
                  </div>
                </div>
              )}
            </>
          )}

          {forgeError && <p className="sig-error" role="alert">{forgeError}</p>}
        </div>

        {/* Right Column: Real Compiled .ttf Specimen Preview */}
        <div className="sig-col">
          <div className="sig-row-bar">
            <div className="seg" role="group" aria-label={t('sig.specimenContext')}>
              <button
                type="button"
                className={contextView === 'letter' ? 'active' : undefined}
                onClick={() => setContextView('letter')}
              >
                {t('sig.ctxLetter')}
              </button>
              <button
                type="button"
                className={contextView === 'titlepage' ? 'active' : undefined}
                onClick={() => setContextView('titlepage')}
              >
                {t('sig.ctxTitlePage')}
              </button>
              <button
                type="button"
                className={contextView === 'dedication' ? 'active' : undefined}
                onClick={() => setContextView('dedication')}
              >
                {t('sig.ctxDedication')}
              </button>
            </div>

            <div className="seg" role="group" aria-label={t('sig.surface')}>
              <button
                type="button"
                className={surface === 'paper' ? 'active' : undefined}
                onClick={() => setSurface('paper')}
              >
                {t('sig.surfacePaper')}
              </button>
              <button
                type="button"
                className={surface === 'dark' ? 'active' : undefined}
                onClick={() => setSurface('dark')}
              >
                {t('sig.surfaceDark')}
              </button>
            </div>
          </div>

          <div className={`sig-specimen-stage ${surface}`}>
            {!forged || !probeFamily ? (
              <p className="studio-sub" style={{ textAlign: 'center', margin: 0, color: 'inherit', opacity: 0.65 }}>
                {t('sig.specimenEmpty')}
              </p>
            ) : contextView === 'letter' ? (
              <div className="sig-specimen-letter">
                <p className="closing">Yours faithfully,</p>
                <span
                  className="sig-specimen-glyph"
                  style={{ fontFamily: `"${probeFamily}"`, fontSize: 52 }}
                  aria-label={name || bookMeta.author}
                >
                  {SIG_GLYPH_CHAR}
                </span>
                <p className="printed">{bookMeta.author}</p>
              </div>
            ) : contextView === 'titlepage' ? (
              <div className="sig-specimen-tp">
                <p className="tp-t">{bookMeta.title}</p>
                <p className="tp-a">{bookMeta.author}</p>
                <span
                  className="sig-specimen-glyph"
                  style={{ fontFamily: `"${probeFamily}"`, fontSize: 48 }}
                  aria-label={name || bookMeta.author}
                >
                  {SIG_GLYPH_CHAR}
                </span>
              </div>
            ) : (
              <div className="sig-specimen-ded">
                <p style={{ margin: '0 0 12px 0' }}>For every reader who leaves notes in the margin.</p>
                <span
                  className="sig-specimen-glyph"
                  style={{ fontFamily: `"${probeFamily}"`, fontSize: 46 }}
                  aria-label={name || bookMeta.author}
                >
                  {SIG_GLYPH_CHAR}
                </span>
              </div>
            )}
          </div>

          <div className="sig-stats">
            {forged ? (
              <span>
                {t('sig.statsLine', {
                  contours: forged.contourCount,
                  kb,
                  family: forged.family,
                })}
                {verified ? ` · ${t('sig.verified')}` : ''}
              </span>
            ) : (
              <span>{t('sig.glyphNote')}</span>
            )}
          </div>
          <p className="studio-sub" style={{ margin: 0 }}>
            {t('sig.usageHint')}
          </p>
        </div>
      </div>

      <div className="sig-modal-foot">
        <button type="button" className="tb-btn" disabled={!forged} onClick={handleDownload}>
          <Icon name="Download" />
          <span>{t('sig.downloadTtf')}</span>
        </button>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="tb-btn" onClick={onClose}>
            {t('sig.cancel')}
          </button>
          <button type="button" className="tb-btn accent" disabled={!forged || saving} onClick={() => void handleSave()}>
            <Icon name="Check" />
            <span>{saving ? t('sig.saving') : t('sig.saveAndAdd')}</span>
          </button>
        </div>
      </div>
    </Dialog>
  );
}
