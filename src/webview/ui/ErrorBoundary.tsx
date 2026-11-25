// Catches an error thrown while rendering, so one broken panel shows a small card instead of a blank webview.
// The card names the error on one selectable line and can copy the details for a bug report.

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
  /**
   * Set for a boundary around one panel. The card then offers Close, which runs this and shows the
   * children again, instead of reloading the whole webview.
   */
  onClose?: () => void;
}

interface State {
  error: unknown;
  failed: boolean;
  componentStack: string;
  copy: 'idle' | 'done' | 'failed';
}

const LINE_MAX = 240;

function messageOf(error: unknown): string {
  const text = error instanceof Error ? (error.message || error.name) : String(error);
  const line = text.split(/\r?\n/).find((l) => l.trim() !== '') ?? 'Unknown error';
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line;
}

/** The text that "Copy details" puts on the clipboard: the message, the component stack, and the start of the JS stack. */
export function detailsOf(error: unknown, componentStack: string): string {
  const head = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const parts = [`Kiro Familiars: a panel threw while drawing.`, head];
  if (componentStack.trim() !== '') parts.push(`Component stack:${componentStack.replace(/\s+$/, '')}`);
  if (error instanceof Error && error.stack) parts.push(`Stack:\n${error.stack.split('\n').slice(0, 10).join('\n')}`);
  return parts.join('\n\n');
}

/** Copies text. The clipboard API first, then a hidden textarea for a webview that refuses it. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall through to the textarea.
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    area.remove();
    return ok;
  } catch {
    return false;
  }
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null, failed: false, componentStack: '', copy: 'idle' };

  static getDerivedStateFromError(error: unknown): Partial<State> {
    return { error, failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Kiro Familiars: a panel threw while drawing.', error, info.componentStack);
    this.setState({ componentStack: info.componentStack ?? '' });
  }

  private readonly copyDetails = (): void => {
    const { error, componentStack } = this.state;
    void copyText(detailsOf(error, componentStack)).then((ok) => this.setState({ copy: ok ? 'done' : 'failed' }));
  };

  private readonly close = (): void => {
    this.setState({ error: null, failed: false, componentStack: '', copy: 'idle' });
    this.props.onClose?.();
  };

  render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    const { onClose } = this.props;
    return (
      <div className="crash-card" role="alert">
        <p className="crash-card-text">Something broke &mdash; {onClose ? 'close the panel' : 'reload the panel'}</p>
        <p className="crash-card-error">{messageOf(this.state.error)}</p>
        <div className="crash-card-actions">
          <button type="button" className="button-candle" onClick={onClose ? this.close : () => window.location.reload()}>
            {onClose ? 'Close' : 'Reload'}
          </button>
          <button type="button" className="crash-card-copy" onClick={this.copyDetails}>
            {this.state.copy === 'done' ? 'Copied' : this.state.copy === 'failed' ? 'Copy failed' : 'Copy details'}
          </button>
        </div>
      </div>
    );
  }
}
