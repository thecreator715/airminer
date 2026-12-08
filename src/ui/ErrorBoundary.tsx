import { Component, type ReactNode } from 'react';

export class ErrorBoundary extends Component<{ children: ReactNode }, { error?: Error }> {
  declare props: { children: ReactNode };
  state: { error?: Error } = {};
  static getDerivedStateFromError(error: Error) { return { error }; }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div style={{ padding: 32, maxWidth: 560, margin: '10vh auto', color: '#e2e8f0', fontFamily: 'system-ui' }}>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Something broke on this page</h1>
        <p style={{ margin: '12px 0', color: '#94a3b8' }}>Your wallets and miners are still saved in this browser.</p>
        <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12, color: '#f87171' }}>{this.state.error.message}</pre>
        <button onClick={() => location.reload()} style={{ marginTop: 16, padding: '10px 18px', borderRadius: 12, background: '#2563eb', color: '#fff', fontWeight: 700 }}>Reload</button>
      </div>
    );
  }
}
