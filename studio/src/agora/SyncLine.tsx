/**
 * Agora Part 1 — Honest sync line for an open Agora book.
 *
 * Never claims "Saved to the circle" until the server explicitly acknowledges
 * storage. Surfaces connecting, live, offline-with-count, oversized-update
 * warning, and removed states.
 */

import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from '../shell/Icon';
import { formatSyncLine } from './transport';
import type { AgoraSyncSnapshot } from './types';

export interface SyncLineProps {
  sync: AgoraSyncSnapshot;
}

export function SyncLine({ sync }: SyncLineProps) {
  const { t } = useLocale();
  const { label, ariaLabel } = formatSyncLine(
    sync,
    t as (k: string, p?: Record<string, unknown>) => string,
  );

  const iconName = sync.oversizedError
    ? 'TriangleAlert'
    : sync.state === 'saved'
      ? 'CheckCircle2'
      : sync.state === 'offline'
        ? 'CloudOff'
        : sync.state === 'removed'
          ? 'Lock'
          : sync.state === 'connecting'
            ? 'RefreshCw'
            : 'Cloud';

  return (
    <span
      className="agora-sync-line"
      id="agoraSyncLine"
      role="status"
      aria-live="polite"
      aria-label={ariaLabel}
      data-sync-state={sync.oversizedError ? 'offline' : sync.state}
      data-unsynced={sync.unsyncedCount}
      data-oversized={sync.oversizedError ? 'true' : undefined}
    >
      <Icon name={iconName} />
      <span>{label}</span>
    </span>
  );
}
