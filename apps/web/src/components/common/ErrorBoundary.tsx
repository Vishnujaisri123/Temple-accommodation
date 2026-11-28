import { Component } from 'react';
import type { ErrorInfo, ReactNode } from 'react';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
  onReset?: () => void;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

/**
 * Top-Level Application Error Boundary
 * Catches JavaScript runtime and unhandled rendering errors in child components,
 * preventing total app crashes and rendering a graceful, devotee-themed fallback.
 */
export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null
  };

  public static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('🛡️ [ErrorBoundary] Unhandled UI error caught:', error, errorInfo);
  }

  public handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  public handleGoHome = () => {
    this.setState({ hasError: false, error: null });
    window.location.href = '/';
  };

  public render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div
          role="alert"
          style={{
            minHeight: '60vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '2.5rem 1.5rem',
            textAlign: 'center',
            backgroundColor: 'var(--bg-main, #FFFDF9)'
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: '560px',
              width: '100%',
              padding: '2.5rem 2rem',
              borderRadius: '16px',
              border: '1.5px solid var(--color-secondary, #C5A059)',
              boxShadow: '0 10px 30px rgba(0,0,0,0.08)',
              backgroundColor: '#FFFFFF'
            }}
          >
            <div style={{ fontSize: '3rem', marginBottom: '1rem' }}>🛕</div>

            <h2
              style={{
                fontSize: '1.5rem',
                color: 'var(--color-primary, #6B1D2F)',
                marginBottom: '0.75rem',
                fontFamily: 'var(--font-serif, serif)'
              }}
            >
              Temporary Display Notice
            </h2>

            <p
              style={{
                color: 'var(--text-muted, #6B5B52)',
                fontSize: '0.95rem',
                lineHeight: 1.6,
                marginBottom: '1.75rem'
              }}
            >
              An unexpected display issue occurred in this section. Your booking status, reservations, and sacred pilgrim services remain safe and operational.
            </p>

            <div
              style={{
                display: 'flex',
                gap: '1rem',
                justifyContent: 'center',
                flexWrap: 'wrap'
              }}
            >
              <button
                type="button"
                onClick={this.handleReset}
                className="btn btn-secondary"
                style={{
                  padding: '0.65rem 1.4rem',
                  fontSize: '0.9rem',
                  borderRadius: '8px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                🔄 Try Again
              </button>

              <button
                type="button"
                onClick={this.handleGoHome}
                className="btn btn-primary"
                style={{
                  padding: '0.65rem 1.4rem',
                  fontSize: '0.9rem',
                  borderRadius: '8px',
                  fontWeight: 600,
                  cursor: 'pointer'
                }}
              >
                🏠 Return to Home
              </button>
            </div>

            {import.meta.env.DEV && this.state.error && (
              <details
                style={{
                  marginTop: '1.75rem',
                  textAlign: 'left',
                  fontSize: '0.78rem',
                  color: '#991B1B',
                  backgroundColor: '#FEF2F2',
                  padding: '0.85rem',
                  borderRadius: '8px',
                  overflowX: 'auto'
                }}
              >
                <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
                  Developer Diagnostics
                </summary>
                <pre style={{ marginTop: '0.5rem', whiteSpace: 'pre-wrap' }}>
                  {this.state.error.message}
                </pre>
              </details>
            )}
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
