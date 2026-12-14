import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class AppErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): State {
    return { hasError: true, message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[TOUCHLINE] Unhandled UI error', error, info);
  }

  private clearAndReload = () => {
    try {
      localStorage.removeItem('touchline.career.v1');
    } catch {
      // ignore
    }
    window.location.reload();
  };

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <div
        style={{
          height: '100dvh',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 18,
          padding: 32,
          background: '#07100c',
          color: '#f3f0e5',
          textAlign: 'center',
          fontFamily: "'Manrope', 'Microsoft YaHei', sans-serif",
        }}
      >
        <div style={{ fontSize: 11, letterSpacing: '0.2em', color: '#d2ff5c', fontWeight: 700 }}>TOUCHLINE · 边线</div>
        <h1 style={{ fontSize: 30, margin: 0, fontWeight: 800 }}>比赛中断了，但我们还能重来。</h1>
        <p style={{ maxWidth: 520, fontSize: 13, lineHeight: 1.8, color: '#94a49a', margin: 0 }}>
          页面遇到了一个未预期的错误。你可以先重新加载；如果问题持续出现，可以清除本机存档后重新开始生涯。
        </p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{ height: 42, padding: '0 20px', borderRadius: 999, border: 0, background: '#d2ff5c', color: '#0b1607', fontWeight: 700, cursor: 'pointer' }}
          >
            重新加载
          </button>
          <button
            type="button"
            onClick={this.clearAndReload}
            style={{ height: 42, padding: '0 20px', borderRadius: 999, border: '1px solid rgba(235,241,225,0.2)', background: 'transparent', color: '#f3f0e5', fontWeight: 700, cursor: 'pointer' }}
          >
            清除存档并重新开始
          </button>
        </div>
        <code style={{ fontSize: 10, color: '#65766c', maxWidth: 700, wordBreak: 'break-word' }}>{this.state.message}</code>
      </div>
    );
  }
}
