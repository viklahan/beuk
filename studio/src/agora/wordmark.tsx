/**
 * Named wordmark slot for Agora.
 *
 * Per design spec: do NOT draw a logo. Render a named slot that accepts the
 * provided wordmark asset (defaulting to `/assets/agora-wordmark.png`) and
 * falls back cleanly to crisp serif typography ("Agora") if the image asset
 * is not present yet.
 */

import { useState } from 'react';

export interface AgoraWordmarkProps {
  src?: string;
  className?: string;
}

export function AgoraWordmark({
  src = '/assets/agora-wordmark.png',
  className,
}: AgoraWordmarkProps) {
  const [imgFailed, setImgFailed] = useState(false);

  if (imgFailed) {
    return (
      <span className={'agora-wordmark-text' + (className ? ' ' + className : '')} aria-label="Agora">
        Agora
      </span>
    );
  }

  return (
    <img
      src={src}
      alt="Agora"
      className={'agora-wordmark-img' + (className ? ' ' + className : '')}
      onError={() => setImgFailed(true)}
    />
  );
}
