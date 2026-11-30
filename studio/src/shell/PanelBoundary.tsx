import { Component, useState, type ErrorInfo, type ReactNode } from 'react';
import { useLocale } from '../i18n/LocaleProvider';
import { Icon } from './Icon';

/* R35d: a net under each of the studio's main panels (the desk, the Type and Outline tabs, the preview, the rooms). A
   throw while one draws no longer unmounts the whole studio: that panel shows a calm note (the book is safe on this
   device — nothing was written by the failed draw) and a way to continue (draw it again). The other panels, the
   outline, the device save and the shelf keep running. The error still reaches the console (React reports it). */

type State = { failed: boolean };
class Boundary extends Component<{ children: ReactNode; fallback: (retry: () => void) => ReactNode; onRetry: () => void }, State> {
  state: State = { failed: false };
  static getDerivedStateFromError(): State {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('a studio panel could not be drawn', error, info.componentStack);
  }
  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return this.props.fallback(() => {
      this.setState({ failed: false });
      this.props.onRetry();
    });
  }
}

/** One panel under its net. `id`: names the panel (the note's data-panel), so a test and the e2e can find it. */
export function PanelBoundary({ id, children }: { id: string; children: ReactNode }) {
  const { t, lang, dir } = useLocale();
  const [round, setRound] = useState(0);
  return (
    <Boundary
      key={round}
      onRetry={() => setRound((n) => n + 1)}
      fallback={(retry) => (
        <div className="panel-failed" role="alert" data-panel={id} lang={lang} dir={dir}>
          <p className="ms-note">
            <Icon name="Info" />
            <span>{t('next.panelFailed')}</span>
          </p>
          <button type="button" className="tb-btn" onClick={retry}>
            {t('next.panelRetry')}
          </button>
        </div>
      )}
    >
      {children}
    </Boundary>
  );
}
