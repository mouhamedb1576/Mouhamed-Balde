import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Une erreur inattendue est survenue.',
    };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo): void {
    console.error('Application ErrorBoundary:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-lk-canvas flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-lk-surface border border-lk-border rounded-xl p-8">
            <h2 className="font-display text-2xl font-semibold text-lk-ink mb-2">
              Une interruption est survenue
            </h2>
            <p className="text-sm text-lk-ink-muted mb-6 leading-relaxed">
              L’application a rencontré un problème lors de la synchronisation des données. Vous pouvez recharger la page pour reprendre normalement.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-5 py-2.5 bg-lk-primary text-white text-sm font-medium rounded-lg border border-lk-accent-line/25 hover:bg-lk-primary-hover transition-colors cursor-pointer"
            >
              Recharger la page
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
