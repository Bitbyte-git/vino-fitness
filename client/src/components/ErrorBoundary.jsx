import React from 'react';
import { safeSessionStorage } from '../utils/safeStorage';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, isChunkError: false };
  }

  static getDerivedStateFromError(error) {
    const isChunkError =
      error?.message?.includes('Failed to fetch dynamically imported module') ||
      error?.message?.includes('error loading dynamically imported module') ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Unexpected token') ||
      error?.name === 'ChunkLoadError';

    return { hasError: true, error, isChunkError };
  }

  componentDidCatch(error, errorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);

    const isChunkError =
      error?.message?.includes('Failed to fetch dynamically imported module') ||
      error?.message?.includes('error loading dynamically imported module') ||
      error?.message?.includes('Loading chunk') ||
      error?.message?.includes('Unexpected token') ||
      error?.name === 'ChunkLoadError';

    if (isChunkError) {
      const lastReload = safeSessionStorage.getItem('eb_chunk_reload');
      const now = Date.now();
      // If we haven't reloaded within the last 15 seconds, reload automatically to get the fresh deployment
      if (!lastReload || now - parseInt(lastReload, 10) > 15000) {
        safeSessionStorage.setItem('eb_chunk_reload', String(now));
        window.location.reload();
      }
    }
  }

  render() {
    if (this.state.hasError) {
      const { isChunkError } = this.state;

      return (
        <div style={{
          minHeight: '100vh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
          background: 'var(--bg-app, #000000)',
          color: 'var(--color-text-primary, #F5F7F2)',
          fontFamily: 'var(--body, sans-serif)',
          textAlign: 'center'
        }}>
          <h2 style={{ fontSize: '24px', marginBottom: '12px', color: 'var(--color-primary, #C6FF00)' }}>
            {isChunkError ? 'New Update Available' : 'Something went wrong'}
          </h2>
          <p style={{ maxWidth: '480px', color: 'var(--color-text-secondary, #A5ADA0)', marginBottom: '20px', lineHeight: 1.5 }}>
            {isChunkError
              ? 'A fresh update of Vino Fitness Studio is available. Reloading will sync the latest version.'
              : (this.state.error?.message || 'An unexpected error occurred in this view.')}
          </p>
          <div style={{ display: 'flex', gap: '12px' }}>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: 'var(--btn-primary-bg, #C6FF00)',
                color: 'var(--btn-primary-text, #101400)',
                border: 'none',
                padding: '10px 20px',
                borderRadius: '8px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              {isChunkError ? 'Update & Refresh' : 'Reload Page'}
            </button>
            <button
              onClick={() => { window.location.href = '/'; }}
              style={{
                background: 'var(--btn-secondary-bg, #080B07)',
                color: 'var(--btn-secondary-text, #F5F7F2)',
                border: '1px solid var(--btn-secondary-border, #647044)',
                padding: '10px 20px',
                borderRadius: '8px',
                fontWeight: 600,
                cursor: 'pointer'
              }}
            >
              Go to Home
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
