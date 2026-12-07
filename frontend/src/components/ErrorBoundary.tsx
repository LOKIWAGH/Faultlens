import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            maxWidth: 640,
            margin: '64px auto',
            padding: 24,
            backgroundColor: '#fef2f2',
            border: '1px solid #fecaca',
            borderRadius: 10,
            color: '#991b1b',
            fontFamily: 'var(--font-sans)',
          }}
        >
          <h2 style={{ fontSize: 18, fontWeight: 700, marginBottom: 8 }}>
            Something went wrong in the UI
          </h2>
          <p style={{ fontSize: 14, marginBottom: 16 }}>{this.state.message}</p>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, message: '' })}
            style={{
              padding: '8px 14px',
              borderRadius: 6,
              border: '1px solid #fca5a5',
              backgroundColor: '#ffffff',
              color: '#991b1b',
              fontWeight: 600,
              fontSize: 13,
            }}
          >
            Recover View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
