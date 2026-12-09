import { Component, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
}

/** Last-resort crash shield: keeps a broken view from blanking the app. */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false };

  static getDerivedStateFromError(): State {
    return { hasError: true };
  }

  componentDidCatch(): void {
    // Intentionally no telemetry sink yet; the UI shows a recovery path.
  }

  private reset = (): void => {
    this.setState({ hasError: false });
    window.location.assign('/');
  };

  render(): ReactNode {
    if (!this.state.hasError) return this.props.children;
    return (
      <div className="flex min-h-screen items-center justify-center bg-forest-950 p-6">
        <div className="max-w-md rounded-xl bg-forest-900 p-8 text-center ring-1 ring-forest-700">
          <h1 className="text-xl font-semibold text-ink">Something went wrong</h1>
          <p className="mt-2 text-sm text-ink-muted">
            An unexpected error interrupted this page. Reloading usually fixes it.
          </p>
          <button
            type="button"
            onClick={this.reset}
            className="mt-6 rounded-lg bg-lilac-300 px-4 py-2 text-sm font-medium text-forest-950 transition-colors hover:bg-lilac-200"
          >
            Go to home page
          </button>
        </div>
      </div>
    );
  }
}
