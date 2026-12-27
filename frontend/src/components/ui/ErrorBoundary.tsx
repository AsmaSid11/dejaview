import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  /** What stopped working, for the message: "The map", "This panel". */
  what: string;
  children: ReactNode;
  /** A change clears the error, for example moving to another module. */
  resetKey?: string;
  className?: string;
}

/** Keeps one crash from blanking the app: the rest of the screen stays usable. */
export class ErrorBoundary extends Component<Props, { error: Error | null }> {
  state = { error: null as Error | null };

  static getDerivedStateFromError(error: Error) {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(`${this.props.what} crashed`, error, info.componentStack);
  }

  componentDidUpdate(previous: Props) {
    if (this.state.error && previous.resetKey !== this.props.resetKey)
      this.setState({ error: null });
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const button =
      "rounded-md border border-white/15 px-2.5 py-1.5 text-[12px] text-ink-1 hover:bg-white/5";
    return (
      <div role="alert" className={`space-y-3 ${this.props.className ?? ""}`}>
        <p className="text-sm font-medium text-alert">{this.props.what} stopped working</p>
        <p className="text-[13px] leading-relaxed text-ink-2">
          Nothing was lost. Try again, or reload if it keeps happening.
        </p>
        <p className="font-mono text-[11px] break-words text-ink-3">{error.message}</p>
        <div className="flex gap-2">
          <button type="button" className={button} onClick={() => this.setState({ error: null })}>
            Try again
          </button>
          <button type="button" className={button} onClick={() => window.location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}
