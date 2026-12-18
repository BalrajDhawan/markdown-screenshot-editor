import { Component, type ReactNode } from 'react';

interface State {
  error: Error | null;
}

/**
 * Last line of defence: an unexpected rendering error shows a calm message
 * instead of a blank page. Unsaved text is safe in the local write-ahead buffer
 * and is restored when the page reloads.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  override componentDidCatch(error: Error): void {
    console.error('Unexpected error', error);
  }

  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="empty-state" role="alert">
        <h1>Something went wrong.</h1>
        <p>
          Your writing is safe: unsaved changes are kept on this device and come back when the page
          reloads.
        </p>
        <button className="btn btn-primary" onClick={() => location.reload()}>
          Reload
        </button>
      </div>
    );
  }
}
