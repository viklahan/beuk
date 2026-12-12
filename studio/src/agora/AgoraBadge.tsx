/**
 * Agora Part 1 — Olive & Cream circle badge in Studio's top bar.
 *
 * Uses the named wordmark slot (`alt="Agora"`) and displays the live circle
 * count (`Agora · N in the circle`). Opens the Circle Drawer on click.
 */

import { useLocale } from '../i18n/LocaleProvider';
import { AgoraWordmark } from './wordmark';

export interface AgoraBadgeProps {
  /** Total writers currently active (self + live peers, or member count). */
  inCircleCount: number;
  onClick: () => void;
}

export function AgoraBadge({ inCircleCount, onClick }: AgoraBadgeProps) {
  const { t } = useLocale();
  const count = Math.max(1, inCircleCount);

  const countLabel = t('agora.badgeCount', { n: count });

  return (
    <button
      type="button"
      className="agora-badge"
      id="btnAgoraBadge"
      aria-label={`Agora · ${countLabel}`}
      onClick={onClick}
    >
      <span className="agora-badge-dot" aria-hidden="true" />
      <AgoraWordmark />
      <span className="agora-badge-count">· {countLabel}</span>
    </button>
  );
}
