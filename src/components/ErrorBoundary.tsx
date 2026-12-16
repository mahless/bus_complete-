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
          <div className="ticket-surface rounded-3xl p-8 max-w-md w-full text-center">
            <AlertTriangle className="w-10 h-10 text-amber-600 mx-auto mb-3" aria-hidden="true" />
            <h1 className="font-display text-xl font-black text-[#0F1D36]">
              حدث خطأ مؤقت في التطبيق
            </h1>
            <p className="mt-2 text-sm text-slate-600 leading-relaxed">
              لا تقلق، بياناتك وجلساتك محفوظة. اضغط لإعادة تحميل الواجهة.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 min-h-[46px] px-6 rounded-xl bg-[#1D4ED8] text-white font-bold text-sm inline-flex items-center gap-2 btn-tactile"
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
