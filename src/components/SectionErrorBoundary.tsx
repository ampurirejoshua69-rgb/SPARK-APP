import React from 'react';

interface SectionErrorBoundaryProps {
  children: React.ReactNode;
  silent?: boolean;
  label?: string;
}

interface SectionErrorBoundaryState {
  hasError: boolean;
  retryKey: number;
}

export class SectionErrorBoundary extends React.Component<
  SectionErrorBoundaryProps,
  SectionErrorBoundaryState
> {
  constructor(props: SectionErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, retryKey: 0 };
  }

  static getDerivedStateFromError(): { hasError: boolean } {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error(
      `[SPARK Section Error${this.props.label ? `: ${this.props.label}` : ''}]`,
      error,
      info.componentStack
    );
  }

  private handleRetry = () => {
    this.setState((prev) => ({ hasError: false, retryKey: prev.retryKey + 1 }));
  };

  render() {
    if (this.state.hasError) {
      if (this.props.silent) {
        return null;
      }
      return (
        <div className="h-full w-full bg-black text-white flex flex-col items-center justify-center px-6 text-center gap-4">
          <p className="text-sm font-semibold text-zinc-200">
            {this.props.label ? `${this.props.label} paused briefly` : 'Something paused briefly'}
          </p>
          <button
            type="button"
            onClick={this.handleRetry}
            className="min-h-[42px] px-5 rounded-full bg-[#7C3AED] hover:bg-[#6D28D9] active:scale-95 text-white text-xs font-bold transition-all"
          >
            Open again
          </button>
        </div>
      );
    }
    return <React.Fragment key={this.state.retryKey}>{this.props.children}</React.Fragment>;
  }
}
