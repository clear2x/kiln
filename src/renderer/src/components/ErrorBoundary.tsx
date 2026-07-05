// src/renderer/src/components/ErrorBoundary.tsx
// 全局 ErrorBoundary：捕获 React 渲染异常，显示错误页而非白屏。
// 提供「重新加载」按钮（reload renderer）+ 错误摘要。
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error, info.componentStack);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, error: null });
    // 重新加载渲染进程
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black p-6 text-center">
          <div className="text-2xl">⚠️</div>
          <h1 className="text-sm font-medium text-ink">出了点问题</h1>
          <p className="max-w-md text-xs text-ink-faint">
            Kiln 遇到了一个渲染错误。这不会影响正在运行的 agent 会话——它们在后台继续工作。
            你可以重新加载界面恢复。
          </p>
          {this.state.error && (
            <pre className="max-w-md overflow-auto rounded bg-bg-panel p-2 text-left font-mono text-2xs text-err/70">
              {this.state.error.message.slice(0, 200)}
            </pre>
          )}
          <button
            className="rounded bg-accent px-4 py-1.5 text-sm text-black transition-base hover:bg-accent/90"
            onClick={this.handleReload}
          >
            重新加载
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
