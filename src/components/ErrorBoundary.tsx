import React, { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  name?: string;
  variant?: 'page' | 'panel';
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const message = error instanceof Error ? error.message : '页面渲染时发生意外错误。';
    return { hasError: true, message };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    const scope = this.props.name || 'App';
    console.error(`[ErrorBoundary:${scope}]`, error, info.componentStack);
  }

  private handleRetry = () => {
    this.setState({ hasError: false, message: '' });
    this.props.onReset?.();
  };

  render() {
    if (!this.state.hasError) return this.props.children;

    const { name = '页面', variant = 'page' } = this.props;
    if (variant === 'panel') {
      return (
        <div
          role="alert"
          className="pointer-events-auto rounded-2xl border border-amber-300/70 bg-m3-surface/96 p-4 text-slate-800 shadow-lg backdrop-blur-md"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
            <div className="min-w-0 flex-1 space-y-2">
              <p className="text-xs font-bold text-slate-900">{name}加载遇到异常</p>
              <p className="text-[11px] leading-relaxed text-slate-600">
                可点击重试恢复，不影响地图其余功能。
              </p>
              <button
                type="button"
                onClick={this.handleRetry}
                className="inline-flex items-center gap-1.5 rounded-xl bg-m3-primary px-3 py-1.5 text-xs font-bold text-white transition hover:opacity-90 cursor-pointer"
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                重试
              </button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div
        role="alert"
        className="flex min-h-dvh w-full items-center justify-center bg-[#f6f1e7] p-6 text-slate-900"
      >
        <div className="w-full max-w-md rounded-3xl border border-slate-200/80 bg-white/95 p-6 shadow-xl">
          <div className="mb-3 flex items-center gap-2.5 text-amber-600">
            <AlertTriangle className="h-5 w-5 shrink-0" aria-hidden="true" />
            <h1 className="text-base font-black text-slate-900">{name}遇到了一点问题</h1>
          </div>
          <p className="mb-4 text-xs leading-relaxed text-slate-600">
            页面渲染时发生异常，您可以尝试重新加载该模块或刷新整个页面。
          </p>
          {this.state.message && (
            <p className="mb-4 rounded-xl bg-slate-100 px-3 py-2 font-mono text-[11px] text-slate-500 break-all">
              {this.state.message}
            </p>
          )}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={this.handleRetry}
              className="inline-flex items-center gap-1.5 rounded-xl bg-m3-primary px-4 py-2 text-xs font-bold text-white transition hover:opacity-90 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              重试
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-700 transition hover:bg-slate-50 cursor-pointer"
            >
              刷新页面
            </button>
          </div>
        </div>
      </div>
    );
  }
}
