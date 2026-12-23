// When a screen throws while rendering: a calm page with a way back instead of a blank window, and an anonymous
// error report (when they're on; lib/telemetry.ts).
import { Component, type ReactNode } from "react";
import { reportError } from "@/lib/telemetry";
import { BASE } from "@/lib/router";
import { t } from "@/lib/i18n";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown, info: { componentStack?: string | null }) {
    const e = error as { name?: string; message?: string; stack?: string };
    reportError("react", { name: e?.name, message: e?.message ?? String(error), stack: `${e?.stack ?? ""}\n${info?.componentStack ?? ""}`.trim() });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const action = "min-h-11 rounded-full px-5 text-sm font-medium transition hover:opacity-90 active:scale-95 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-foreground";
    return (
      <div role="alert" className="flex min-h-dvh items-center justify-center bg-background px-6 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] text-foreground">
        <div className="max-w-sm py-6 text-center">
          <h1 className="text-lg font-semibold tracking-tight">{t("shell.errorBoundary.title")}</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{t("shell.errorBoundary.body")}</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <button type="button" className={`${action} border hover:bg-accent`} onClick={() => location.assign(`${BASE}/?library=1`)}>
              {t("shell.errorBoundary.backToDecks")}
            </button>
            <button type="button" className={`${action} bg-foreground text-background`} onClick={() => location.reload()}>
              {t("shell.errorBoundary.reload")}
            </button>
          </div>
        </div>
      </div>
    );
  }
}
