import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'حدث خطأ غير متوقع.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('Application ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div
          dir="rtl"
          className="min-h-screen bg-canvas-grid flex items-center justify-center p-6"
        >
          <div className="game-card rounded-3xl p-8 max-w-md w-full text-center">
            <div className="mx-auto mb-4 w-16 h-16 rounded-2xl bg-[#FEF3C7] border-[2.5px] border-[#0F1D36] shadow-[0_3px_0_#0F1D36] flex items-center justify-center">
              <AlertTriangle className="w-8 h-8 text-[#D97706]" aria-hidden="true" />
            </div>
            <h1 className="font-display text-2xl font-extrabold text-[#0F1D36]">
              حدث خطأ مؤقت في التطبيق
            </h1>
            <p className="mt-2 text-sm font-medium text-[#263A5C] leading-relaxed">
              لا تقلق، بياناتك وجلساتك محفوظة. اضغط لإعادة تحميل الواجهة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-6 min-h-[48px] px-6 rounded-2xl game-btn game-btn-amber font-display font-extrabold text-base inline-flex items-center gap-2"
            >
              <RotateCcw className="w-4 h-4" aria-hidden="true" />
              <span>إعادة التحميل</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
