import { Component } from 'react';

/**
 * Global Error Boundary Component
 * Catches JavaScript errors anywhere in the child component tree
 */
class GlobalErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('GlobalErrorBoundary caught an error:', error, errorInfo);
    if (typeof window !== 'undefined' && window.Sentry?.captureException) {
      window.Sentry.captureException(error, { extra: errorInfo });
    }
    this.setState({ error, errorInfo });
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="error-boundary-page" role="alert">
          <div className="error-boundary-orb" aria-hidden="true" />
          <div className="error-boundary-card">
            <div className="error-boundary-icon" aria-hidden="true">⚠️</div>
            <h1 className="error-boundary-title">Oops! Something went wrong</h1>
            <p className="error-boundary-subtitle">
              We&apos;re sorry for the inconvenience. The application encountered an unexpected error.
            </p>

            {import.meta.env.MODE === 'development' && this.state.error && (
              <details style={{ marginBottom: '1.5rem', textAlign: 'left' }}>
                <summary style={{ cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600, marginBottom: '0.5rem' }}>
                  Error Details (Development Mode)
                </summary>
                <pre className="error-boundary-detail">
                  {this.state.error.toString()}
                  {this.state.errorInfo && this.state.errorInfo.componentStack}
                </pre>
              </details>
            )}

            <div className="error-boundary-actions">
              <button
                type="button"
                className="error-boundary-btn primary"
                onClick={() => window.location.reload()}
              >
                Reload Page
              </button>
              <button
                type="button"
                className="error-boundary-btn secondary"
                onClick={() => { window.location.href = '/'; }}
              >
                Go to Home
              </button>
            </div>

            <p style={{ marginTop: '1.5rem', fontSize: '0.8rem', color: 'var(--color-text-secondary)' }}>
              If this problem persists, please contact support or try again later.
            </p>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default GlobalErrorBoundary;
