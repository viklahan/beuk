import { useEffect, useState, useSyncExternalStore } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Dialog } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import {
  bookInstalledFonts,
  installSignatureInBook,
  sigList,
  sigLoad,
  sigLoaded,
  sigSubscribe,
  sigVersion,
  type SignatureRec,
} from './store';
import { SignatureStudioModal } from './SignatureStudioModal';
import { SIG_GLYPH_CHAR } from './ttfForge';
import '../styles/signatures.css';

interface Props {
  open: boolean;
  onClose: () => void;
  onInsert: (blockText: string) => void;
}

export function InsertSignatureDialog({ open, onClose, onInsert }: Props) {
  const { t } = useLocale();
  const toast = useToast();
  useSyncExternalStore(sigSubscribe, sigVersion);

  const [selectedFamily, setSelectedFamily] = useState('');
  const [align, setAlign] = useState<'left' | 'center' | 'right'>('left');
  const [size, setSize] = useState<'sm' | 'md' | 'lg'>('md');
  const [caption, setCaption] = useState('');
  const [studioOpen, setStudioOpen] = useState(false);

  useEffect(() => {
    if (open && !sigLoaded()) {
      void sigLoad();
    }
  }, [open]);

  const accountSigs = sigList();
  const bookSigs = bookInstalledFonts().filter((f) => f.kind === 'signature');

  const options: Array<{ family: string; label: string; rec?: SignatureRec }> = [];
  const seen = new Set<string>();
  for (const s of accountSigs) {
    if (!seen.has(s.doc.family)) {
      seen.add(s.doc.family);
      options.push({ family: s.doc.family, label: s.name, rec: s });
    }
  }
  for (const f of bookSigs) {
    if (!seen.has(f.family)) {
      seen.add(f.family);
      options.push({ family: f.family, label: f.family });
    }
  }

  useEffect(() => {
    if (!open) return;
    if ((!selectedFamily || !seen.has(selectedFamily)) && options.length > 0) {
      setSelectedFamily(options[0]!.family);
    }
  }, [open, options.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleConfirm = async () => {
    const picked = options.find((o) => o.family === selectedFamily);
    if (!picked) return;
    // Ensure the signature .ttf is embedded in this book before inserting the block
    if (picked.rec && !(await installSignatureInBook(picked.rec))) {
      toast(t('sig.familyTaken', { name: picked.family }), 'AlertTriangle'); // BEUK:signatures (port): the writer's own font of that name stays
      return;
    }
    const cleanFamily = picked.family.replace(/[|\r\n]+/g, ' ').trim();
    const cleanCaption = caption.replace(/\r\n?/g, '\n').trim();
    const header = `::: signature ${cleanFamily} | ${align} | ${size}`;
    const block = cleanCaption ? `${header}\n${cleanCaption}\n:::` : `${header}\n:::`;
    onInsert(block);
    setCaption('');
    onClose();
  };

  return (
    <>
      <Dialog
        open={open && !studioOpen}
        onClose={onClose}
        id="modalInsertSignature"
        z={68}
        labelledBy="insertSigTitle"
      >
        <h3 id="insertSigTitle" className="studio-h" style={{ marginTop: 0 }}>
          <Icon name="Signature" />
          <span>{t('sig.insertTitle')}</span>
        </h3>
        <p className="studio-sub">{t('sig.insertSub')}</p>

        {options.length > 0 ? (
          <>
            <div className="sig-pick-list" role="radiogroup" aria-label={t('sig.chooseLabel')}>
              {options.map((opt) => (
                <button
                  key={opt.family}
                  type="button"
                  role="radio"
                  aria-checked={selectedFamily === opt.family}
                  className={`sig-pick-item${selectedFamily === opt.family ? ' active' : ''}`}
                  onClick={() => setSelectedFamily(opt.family)}
                >
                  <span
                    className="sig-glyph-sample"
                    style={{ fontFamily: `"${opt.family.replace(/"/g, '')}"`, fontSize: 36 }}
                    aria-hidden="true"
                  >
                    {SIG_GLYPH_CHAR}
                  </span>
                  <span className="sig-card-sub">{opt.label}</span>
                </button>
              ))}
            </div>

            <div className="ctl-grid">
              <div>
                <label className="field-lab" htmlFor="insSigAlign">
                  {t('sig.alignLabel')}
                </label>
                <select
                  id="insSigAlign"
                  className="txt-input"
                  value={align}
                  onChange={(e) => setAlign(e.target.value as 'left' | 'center' | 'right')}
                >
                  <option value="left">{t('sig.alignLeft')}</option>
                  <option value="center">{t('sig.alignCenter')}</option>
                  <option value="right">{t('sig.alignRight')}</option>
                </select>
              </div>
              <div>
                <label className="field-lab" htmlFor="insSigSize">
                  {t('sig.sizeLabel')}
                </label>
                <select
                  id="insSigSize"
                  className="txt-input"
                  value={size}
                  onChange={(e) => setSize(e.target.value as 'sm' | 'md' | 'lg')}
                >
                  <option value="sm">{t('sig.sizeSm')}</option>
                  <option value="md">{t('sig.sizeMd')}</option>
                  <option value="lg">{t('sig.sizeLg')}</option>
                </select>
              </div>
              <div className="full">
                <label className="field-lab" htmlFor="insSigCaption">
                  {t('sig.captionLabel')}
                </label>
                <input
                  id="insSigCaption"
                  className="txt-input"
                  type="text"
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder={t('sig.captionPh')}
                />
              </div>
            </div>
          </>
        ) : (
          <p className="studio-sub" style={{ margin: '12px 0' }}>
            {t('sig.noneYet')}
          </p>
        )}

        <div className="sig-modal-foot" style={{ marginTop: 16 }}>
          <button type="button" className="tb-btn" onClick={() => setStudioOpen(true)}>
            <Icon name="PenTool" />
            <span>{t('sig.createNewLink')}</span>
          </button>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="tb-btn" onClick={onClose}>
              {t('sig.cancel')}
            </button>
            <button
              type="button"
              className="tb-btn accent"
              disabled={!selectedFamily}
              onClick={() => void handleConfirm()}
            >
              <span>{t('sig.insertBtn')}</span>
            </button>
          </div>
        </div>
      </Dialog>

      <SignatureStudioModal
        t={t}
        open={studioOpen}
        onClose={() => setStudioOpen(false)}
        onSaved={(rec) => {
          setSelectedFamily(rec.doc.family);
          setStudioOpen(false);
        }}
      />
    </>
  );
}
