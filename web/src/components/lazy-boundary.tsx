// Keeps a failed lazy mount to itself: a page or panel shows a way to try again in its own space, and an
// optional host draws nothing until it can. The rest of the window, with its open drafts, stays mounted.
import { Component, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { onWindowWake } from "@/lib/focus-wake";
import { t } from "@/lib/i18n";
import { BASE } from "@/lib/router";
import { reportError } from "@/lib/telemetry";
import { cn } from "@/lib/utils";

export type LazyMountKind = "page" | "panel" | "optional";

const MAX_WAKE_RETRIES = 3;

const isPrimitive = (value: unknown) => value === null || (typeof value !== "object" && typeof value !== "function");

/** Handlers and inline objects change on every render; only a new id, path or flag means a different mount. */
export function sameMount(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  if (a === b) return true;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if ((isPrimitive(a[key]) || isPrimitive(b[key])) && !Object.is(a[key], b[key])) return false;
  }
  return true;
}

export function LazyFailure({ kind, retryOn, onRetry }: { kind: LazyMountKind; retryOn?: string; onRetry(): void }) {
  // An optional host that opens on an event has nothing else on screen to say it failed.
  useEffect(() => {
    if (!retryOn) return;
    toast.error(t("shell.errorBoundary.title"));
    window.addEventListener(retryOn, onRetry);
    return () => window.removeEventListener(retryOn, onRetry);
  }, [retryOn, onRetry]);
  if (kind === "optional") return null;
  const action = "min-h-11 rounded-full px-5 text-sm font-medium transition hover:opacity-90 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";
  return (
    <div
      role="alert"
      data-lazy-failure={kind}
      className={cn("flex items-center justify-center bg-background px-6 text-foreground", kind === "panel" ? "sticky top-0 h-dvh w-80 max-w-full shrink-0" : "h-full min-h-[60dvh] w-full")}
    >
      <div className="max-w-sm py-6 text-center">
        <h1 className="text-lg font-semibold tracking-tight">{t("shell.errorBoundary.title")}</h1>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("shell.errorBoundary.body")}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {kind === "page" && (
            <button type="button" className={`${action} border hover:bg-accent`} onClick={() => location.assign(`${BASE}/?library=1`)}>
              {t("shell.errorBoundary.backToDecks")}
            </button>
          )}
          {/* Some browsers remember a failed module until the page reloads. */}
          <button type="button" className={`${action} border hover:bg-accent`} onClick={() => location.reload()}>
            {t("shell.errorBoundary.reload")}
          </button>
          <button type="button" className={`${action} bg-foreground text-background`} onClick={onRetry}>
            {t("home.error.tryAgain")}
          </button>
        </div>
      </div>
    </div>
  );
}

type Props = { kind: LazyMountKind; mount: Record<string, unknown>; retryOn?: string; children: ReactNode };
type State = { failed: boolean; mount: Record<string, unknown> };

export class LazyBoundary extends Component<Props, State> {
  state: State = { failed: false, mount: this.props.mount };
  private offWake: (() => void) | null = null;
  private wakeRetries = 0;

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }
  static getDerivedStateFromProps(props: Props, state: State): State | null {
    if (props.mount === state.mount) return null;
    return { failed: state.failed && sameMount(props.mount, state.mount), mount: props.mount };
  }
  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    reportMountError(error, info?.componentStack);
    if (this.props.kind !== "optional" || this.props.retryOn || this.offWake || this.wakeRetries >= MAX_WAKE_RETRIES) return;
    this.offWake = onWindowWake(() => {
      this.wakeRetries++;
      this.retry();
    }, { visibility: true });
  }
  componentWillUnmount() {
    this.offWake?.();
  }
  retry = () => {
    this.offWake?.();
    this.offWake = null;
    this.setState({ failed: false });
  };
  render() {
    if (!this.state.failed) return this.props.children;
    return <LazyFailure kind={this.props.kind} retryOn={this.props.retryOn} onRetry={this.retry} />;
  }
}

export function reportMountError(error: unknown, componentStack?: string | null) {
  const e = error as { name?: string; message?: string; stack?: string };
  reportError("react", { name: e?.name, message: e?.message ?? String(error), stack: `${e?.stack ?? ""}\n${componentStack ?? ""}`.trim() });
}
