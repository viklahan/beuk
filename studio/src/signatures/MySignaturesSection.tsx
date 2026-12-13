import { useEffect, useReducer, useState, useSyncExternalStore } from 'react';
import { cloudFacts } from '../closure/index';
import type { useLocale } from '../i18n/LocaleProvider';
import { useConfirmIfAny } from '../shell/Dialog';
import { Icon } from '../shell/Icon';
import { styleUi } from '../style/session';
import {
  bookInstalledFonts,
  downloadSignatureTtf,
  getTitlePageSignature,
  installSignatureInBook,
  setTitlePageSignature,
  SIG_DEVICE,
  sigDelete,
  sigList,
  sigLoad,
  sigOwner,
  sigOwnerNow,
  sigSubscribe,
  sigVersion,
  type SignatureRec,
} from './store';
import { SignatureStudioModal } from './SignatureStudioModal';
import { SIG_GLYPH_CHAR } from './ttfForge';
import '../styles/signatures.css';

type T = ReturnType<typeof useLocale>['t'];

/**
 * Style tab section:
 *  - Account-reusable Signature Fonts gallery (create, install in book, download .ttf, edit, delete)
 *  - Title Page author signature placement controls
 *  - Enhances the existing "Your Fonts" list (#fontList) with a Download .ttf button
 *    and renders signature fonts using their real signature glyph swatch.
 */
export function MySignaturesSection({ t }: { t: T }) {
  useSyncExternalStore(sigSubscribe, sigVersion);
  const [, bump] = useReducer((n: number) => n + 1, 0);
  // the Style tab's frame is drawn on its own too (its tests): toasts go the frame's way (styleUi, as My themes),
  // and a delete with no one to ask is refused
  const toast = (msg: string, icon: string) => styleUi.toast(msg, icon);
  const confirm = useConfirmIfAny();
  const [studioOpen, setStudioOpen] = useState(false);
  const [editing, setEditing] = useState<SignatureRec | null>(null);

  const signatures = sigList();
  const owner = sigOwner();
  const signedIn = owner !== SIG_DEVICE && !!cloudFacts.user;

  useEffect(() => {
    if (sigOwnerNow() !== sigOwner()) void sigLoad();
  });

  // Enhance 1.0's #fontList rows with a Download button and readable signature glyph preview
  useEffect(() => {
    const list = document.getElementById('fontList');
    if (!list) return;
    const enhance = () => {
      const installed = bookInstalledFonts();
      const byId = new Map(installed.map((f) => [f.id, f]));
      for (const row of Array.from(list.querySelectorAll<HTMLElement>('.font-row'))) {
        const rmBtn = row.querySelector<HTMLElement>('[data-fontremove]');
        const id = rmBtn?.getAttribute('data-fontremove') ?? '';
        const font = byId.get(id);
        if (!font) continue;

        // If this is a signature glyph font, display the actual signature glyph beside its plain label
        const nameEl = row.querySelector<HTMLElement>('.fl-name');
        if (nameEl && font.kind === 'signature' && !nameEl.dataset.sigStyled) {
          nameEl.dataset.sigStyled = '1';
          nameEl.style.fontFamily = 'var(--ui-font)';
          const swatch = document.createElement('span');
          swatch.className = 'sig-font-swatch';
          swatch.style.fontFamily = `"${font.family.replace(/"/g, '')}"`;
          swatch.textContent = SIG_GLYPH_CHAR;
          swatch.setAttribute('aria-hidden', 'true');
          nameEl.prepend(swatch);
        }

        // Add one-click Download .ttf / .otf button next to Remove
        if (rmBtn && !row.querySelector('[data-fontdl]')) {
          const dl = document.createElement('button');
          dl.type = 'button';
          dl.className = 'tb-btn';
          dl.setAttribute('data-fontdl', id);
          dl.textContent = t('sig.downloadShort', { ext: font.ext.toUpperCase() });
          dl.addEventListener('click', () => downloadSignatureTtf(font.family, font.data));
          rmBtn.parentElement?.insertBefore(dl, rmBtn);
        }
      }
      bump();
    };
    enhance();
    const mo = new MutationObserver(enhance);
    mo.observe(list, { childList: true });
    return () => mo.disconnect();
  }, [t]);

  const installedFonts = bookInstalledFonts();
  const installedFamilies = new Set(installedFonts.map((f) => f.family));
  const installedSignatureFonts = installedFonts.filter((f) => f.kind === 'signature');
  const tpSig = getTitlePageSignature();

  const handleInstall = async (rec: SignatureRec) => {
    const ok = await installSignatureInBook(rec);
    if (ok) {
      toast(t('sig.installed', { name: rec.name }), 'signature');
      bump();
    } else toast(t('sig.familyTaken', { name: rec.doc.family }), 'alert-triangle');
  };

  const handleUseOnTitlePage = async (rec: SignatureRec) => {
    if (!installedFamilies.has(rec.doc.family) && !(await installSignatureInBook(rec))) {
      toast(t('sig.familyTaken', { name: rec.doc.family }), 'alert-triangle');
      return;
    }
    setTitlePageSignature({
      family: rec.doc.family,
      placement: tpSig?.placement ?? 'below-author',
      size: tpSig?.size ?? 'md',
    });
    toast(t('sig.tpApplied', { name: rec.name }), 'signature');
    bump();
  };

  const handleDelete = async (rec: SignatureRec) => {
    if (!confirm) return;
    const ok = await confirm({
      title: t('sig.deleteTitle'),
      body: t('sig.deleteBody', { name: rec.name }),
      yes: t('sig.deleteYes'),
      no: t('sig.cancel'),
      defaultNo: true,
    });
    if (ok !== true) return;
    await sigDelete(rec.key);
    toast(t('sig.deleted', { name: rec.name }), 'trash-2');
  };

  const updateTp = (
    family: string,
    placement: 'below-author' | 'above-author' | 'replace-author',
    size: 'sm' | 'md' | 'lg',
  ) => {
    if (!family) {
      setTitlePageSignature(null);
      bump();
      return;
    }
    // If chosen from account library and not yet installed in book, install automatically
    const accountMatch = signatures.find((s) => s.doc.family === family);
    if (accountMatch && !installedFamilies.has(family)) {
      void installSignatureInBook(accountMatch).then((ok) => {
        if (!ok) {
          toast(t('sig.familyTaken', { name: family }), 'alert-triangle');
          return;
        }
        setTitlePageSignature({ family, placement, size });
        bump();
      });
      return;
    }
    setTitlePageSignature({ family, placement, size });
    bump();
  };

  // Deduplicated family choices for Title Page dropdown (installed + account signatures)
  const tpChoices: Array<{ family: string; label: string }> = [];
  const seenFam = new Set<string>();
  for (const f of installedSignatureFonts) {
    if (!seenFam.has(f.family)) {
      seenFam.add(f.family);
      tpChoices.push({ family: f.family, label: f.family });
    }
  }
  for (const s of signatures) {
    if (!seenFam.has(s.doc.family)) {
      seenFam.add(s.doc.family);
      tpChoices.push({ family: s.doc.family, label: s.name });
    }
  }

  return (
    <div className="sig-section">
      <h3 className="studio-h">
        <Icon name="Signature" />
        {t('sig.sectionH')}
      </h3>
      <p className="studio-sub">
        {signedIn ? t('sig.sectionSubAccount') : t('sig.sectionSubLocal')}
      </p>

      <div style={{ marginTop: 10 }}>
        <button
          type="button"
          className="tb-btn accent"
          id="btnOpenSignatureStudio"
          onClick={() => {
            setEditing(null);
            setStudioOpen(true);
          }}
        >
          <Icon name="PenTool" />
          <span>{t('sig.createBtn')}</span>
        </button>
      </div>

      {signatures.length > 0 && (
        <div className="sig-grid">
          {signatures.map((rec) => {
            const inBook = installedFamilies.has(rec.doc.family);
            const onTitlePage = tpSig?.family === rec.doc.family;
            return (
              <div className="sig-card" key={rec.key}>
                <div className="sig-card-preview">
                  <span
                    className="sig-glyph-sample"
                    style={{ fontFamily: `"${rec.doc.family.replace(/"/g, '')}"` }}
                    aria-label={rec.name}
                  >
                    {SIG_GLYPH_CHAR}
                  </span>
                </div>
                <div className="sig-card-meta">
                  <span className="sig-card-name">{rec.name}</span>
                  <span className="sig-card-sub">
                    {inBook ? t('sig.inThisBook') : t('sig.accountSaved')}
                    {onTitlePage ? ` · ${t('sig.onTitlePage')}` : ''}
                  </span>
                </div>
                <div className="sig-card-actions">
                  {!inBook && (
                    <button type="button" className="tb-btn accent" onClick={() => void handleInstall(rec)}>
                      {t('sig.addToBook')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => void handleUseOnTitlePage(rec)}
                  >
                    {onTitlePage ? t('sig.tpActive') : t('sig.useTitlePage')}
                  </button>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => downloadSignatureTtf(rec.doc.family, rec.ttfBase64)}
                    title={t('sig.downloadTtf')}
                  >
                    <Icon name="Download" />
                    <span>.TTF</span>
                  </button>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => {
                      setEditing(rec);
                      setStudioOpen(true);
                    }}
                    title={t('sig.retrace')}
                    aria-label={t('sig.retrace')}
                  >
                    <Icon name="PencilLine" />
                  </button>
                  <button
                    type="button"
                    className="tb-btn"
                    onClick={() => void handleDelete(rec)}
                    title={t('flourish.remove')}
                    aria-label={t('flourish.remove')}
                  >
                    <Icon name="Trash2" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Title Page Signature Controls */}
      {tpChoices.length > 0 && (
        <div className="sig-tp-box">
          <div className="ctl-grid">
            <div className="full">
              <label className="field-lab" htmlFor="selTitlePageSig">
                {t('sig.tpLabel')}
              </label>
              <select
                id="selTitlePageSig"
                className="txt-input"
                value={tpSig?.family ?? ''}
                onChange={(e) =>
                  updateTp(
                    e.target.value,
                    tpSig?.placement ?? 'below-author',
                    tpSig?.size ?? 'md',
                  )
                }
              >
                <option value="">{t('sig.tpNone')}</option>
                {tpChoices.map((c) => (
                  <option key={c.family} value={c.family}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            {tpSig && (
              <>
                <div>
                  <label className="field-lab" htmlFor="selTpSigPlace">
                    {t('sig.tpPlacement')}
                  </label>
                  <select
                    id="selTpSigPlace"
                    className="txt-input"
                    value={tpSig.placement}
                    onChange={(e) =>
                      updateTp(
                        tpSig.family,
                        e.target.value as 'below-author' | 'above-author' | 'replace-author',
                        tpSig.size,
                      )
                    }
                  >
                    <option value="below-author">{t('sig.tpBelow')}</option>
                    <option value="above-author">{t('sig.tpAbove')}</option>
                    <option value="replace-author">{t('sig.tpReplace')}</option>
                  </select>
                </div>
                <div>
                  <label className="field-lab" htmlFor="selTpSigSize">
                    {t('sig.sizeLabel')}
                  </label>
                  <select
                    id="selTpSigSize"
                    className="txt-input"
                    value={tpSig.size}
                    onChange={(e) =>
                      updateTp(tpSig.family, tpSig.placement, e.target.value as 'sm' | 'md' | 'lg')
                    }
                  >
                    <option value="sm">{t('sig.sizeSm')}</option>
                    <option value="md">{t('sig.sizeMd')}</option>
                    <option value="lg">{t('sig.sizeLg')}</option>
                  </select>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      <SignatureStudioModal
        t={t}
        open={studioOpen}
        editing={editing}
        onClose={() => setStudioOpen(false)}
        onSaved={() => bump()}
      />
    </div>
  );
}
