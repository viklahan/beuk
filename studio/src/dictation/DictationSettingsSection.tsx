/* BEUK:dictlocal — Per-device dictation setting & model cache management inside Project Settings
   ("Beuk on this device"). Hidden on phones and browsers without WASM/AudioWorklet support. */

import { useEffect, useState } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { useToast } from '../shell/Toasts';
import { canRunLocalDictation } from './device';
import { dictationDownloadSizeMb } from './modelCache';
import { useLocalDictationPref, writeLocalDictationPref } from './prefs';
import { openDownloadDialog, refreshModelCachedStatus, removeModelAndRefresh, useDictLocalUi } from './router';

export function DictationSettingsSection() {
  const { t } = useLocale();
  const toast = useToast();
  const localPref = useLocalDictationPref();
  const ui = useDictLocalUi();
  const [removing, setRemoving] = useState(false);

  const eligible = canRunLocalDictation();
  const sizeMb = dictationDownloadSizeMb();

  useEffect(() => {
    if (eligible) void refreshModelCachedStatus();
  }, [eligible]);

  if (!eligible) return null;

  const handleToggle = (checked: boolean) => {
    writeLocalDictationPref(checked);
    if (checked && !ui.modelCached) {
      openDownloadDialog({ reason: 'settings' });
    }
  };

  const handleRemove = async () => {
    if (removing) return;
    setRemoving(true);
    try {
      await removeModelAndRefresh();
      toast(t('dictlocal.removedToast'), 'Check');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div id="dictLocalRow" className="dictlocal-settings">
      <label className="acx-check dictlocal-check">
        <input
          type="checkbox"
          id="setDictLocal"
          checked={localPref}
          onChange={(e) => handleToggle(e.target.checked)}
        />
        <span>{t('dictlocal.settingLabel')}</span>
      </label>
      <p className="cover-note dictlocal-setting-desc">{t('dictlocal.settingDesc', { mb: String(sizeMb) })}</p>
      <div className="dictlocal-model-bar">
        {ui.modelCached ? (
          <>
            <span className="cover-note dictlocal-status">{t('dictlocal.modelReady', { mb: String(sizeMb) })}</span>
            <button
              type="button"
              className="tb-btn"
              id="btnDictLocalRemove"
              onClick={() => void handleRemove()}
              disabled={removing}
            >
              <Icon name="Trash2" />
              <span>{t('dictlocal.removeModel')}</span>
            </button>
          </>
        ) : localPref ? (
          <button
            type="button"
            className="tb-btn"
            id="btnDictLocalDownloadNow"
            onClick={() => openDownloadDialog({ reason: 'settings' })}
          >
            <Icon name="Download" />
            <span>{t('dictlocal.download', { mb: String(sizeMb) })}</span>
          </button>
        ) : null}
      </div>
    </div>
  );
}
