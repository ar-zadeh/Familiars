// Catches an error thrown while rendering, so one broken panel shows a small card instead of a blank webview.

import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  failed: boolean;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Kiro Familiars: a panel threw while drawing.', error, info.componentStack);
  }

  render(): ReactNode {
    if (!this.state.failed) {
      return this.props.children;
    }
    return (
      <div className="crash-card" role="alert">
        <p className="crash-card-text">Something broke &mdash; reload the panel</p>
        <button type="button" className="button-candle" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
