// Routine updates live in Settings → About. Only an install in progress or an urgent
// update needs a persistent affordance in the shell.
// The CLI is `etude update [--check]`. In the desktop app the app's own updater speaks instead (kind "desktop").
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowDownToLine, Check, CircleArrowUp, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { api, relative, type UpdateStatus } from "@/lib/api";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { desktopApp, isNativeApp, type DesktopUpdateState } from "@/lib/platform";
import { fmtNumber, t, useI18n } from "@/lib/i18n";

type Phase = "idle" | "checking" | "updating" | "restarting";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const versionOf = (st: UpdateStatus) => (st.kind === "git" ? `${st.version} (${st.commit})` : st.version);
const behindOf = (st: UpdateStatus) => (st.kind === "git" ? st.behind : st.kind === "desktop" && st.mode === "self" ? (st.ready ? 1 : 0) : st.latest ? 1 : 0);
const DOWNLOAD = "https://etude.study/download";

/** The news in a few words: "3 updates available", "Etude 2.5.1 is out", "Etude 2.5.1 is ready". */
const headline = (st: UpdateStatus) =>
  st.kind === "git"
    ? t("shell.update.availableCount", { count: st.behind, n: fmtNumber(st.behind) })
    : st.kind === "desktop" && st.ready
      ? t("shell.update.versionReady", { version: st.latest ?? "" })
      : t("shell.update.versionOut", { version: st.latest ?? "" });

// Older bridges omit these optional flags. A ready download alone isn't urgent.
function urgency(st: DesktopUpdateState | UpdateStatus) {
  return {
    required: "required" in st && st.required === true,
    security: "security" in st && st.security === true,
  };
}

function fromDesktop(d: DesktopUpdateState): Extract<UpdateStatus, { kind: "desktop" }> {
  return {
    ...urgency(d),
    kind: "desktop",
    mode: d.mode as "self" | "link" | "system",
    version: d.version,
    latest: d.latest,
    ready: d.ready,
    percent: d.percent,
    url: DOWNLOAD,
    canRestart: false,
    checked: d.checked,
    ...(d.error ? { checkError: d.error } : {}),
  };
}

/** In the desktop app: its own updater, or (link, system) the desktop shell's check (with engine fallback on older shells). */
async function fetchStatus(force: boolean): Promise<UpdateStatus> {
  const d = await desktopApp()?.updates.status(force);
  if (!d || d.mode === "none") return api.updateStatus(true, force);
  if (d.mode === "self") return fromDesktop(d);
  if (d.checked || d.latest || d.error) return fromDesktop(d);
  const st = await api.updateStatus(true, force);
  return { ...urgency(st), kind: "desktop", mode: d.mode, version: d.version || st.version, latest: st.kind === "package" ? st.latest : null, ready: false, percent: null, url: DOWNLOAD, canRestart: false, checked: st.checked, ...(st.checkError ? { checkError: st.checkError } : {}) };
}

// One status for the whole app, so the sidebar, the tab bar and Settings agree and GitHub is asked once.
let state: { st: UpdateStatus | null; phase: Phase } = { st: null, phase: "idle" };
const listeners = new Set<() => void>();
const set = (patch: Partial<typeof state>) => {
  state = { ...state, ...patch };
  listeners.forEach((l) => l());
};
let started = false;

async function check(force = false) {
  if (isNativeApp()) return;
  set({ phase: "checking" });
  try {
    set({ st: await fetchStatus(force) });
  } catch (e) {
    if (force) toast.error(t("shell.update.checkFailed"), { description: (e as Error).message });
  } finally {
    if (state.phase === "checking") set({ phase: "idle" });
  }
}

async function update(onDone?: () => void) {
  set({ phase: "updating" });
  try {
    const r = await api.applyUpdate();
    if (r.result === "current") {
      toast.success(t("shell.update.alreadyUpToDate"));
      onDone?.();
      set({ phase: "idle" });
      await check();
      return;
    }
    if (!r.restarting) {
      toast.success(t("shell.update.updatedTo", { version: r.to }), { description: t("shell.update.restartToRun") });
      onDone?.();
      set({ phase: "idle" });
      await check();
      return;
    }
    set({ phase: "restarting" });
    // Wait for the server to come back on the new commit, then load the new app.
    for (let i = 0; i < 120; i++) {
      await sleep(i < 10 ? 300 : 1000);
      try {
        const now = await api.updateStatus();
        if (now.kind === "git" && now.commit === r.to) {
          location.reload();
          return;
        }
      } catch {}
    }
    toast.error(t("shell.update.notBackYet"), { description: t("shell.update.notBackYetDesc") });
    set({ phase: "idle" });
  } catch (e) {
    toast.error(t("shell.update.failed"), { description: (e as Error).message.slice(0, 400) });
    set({ phase: "idle" });
    check();
  }
}

export function useUpdater() {
  const s = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => state,
  );
  useEffect(() => {
    // The server throttles automatic checks, so this doesn't hammer GitHub. With no server (browser
    // build, phone apps) the host updates the app: the web page on deploy, the stores on release.
    if (!started && !serverless() && !isNativeApp()) {
      started = true;
      check();
      // The desktop app downloads in the background and pushes state changes directly.
      desktopApp()?.updates.onChange((d) => {
        if (d && d.mode !== "none") set({ st: fromDesktop(d) });
        else void check();
      });
    }
  }, []);
  const busy = s.phase === "updating" || s.phase === "restarting";
  return { ...s, busy, behind: !isNativeApp() && s.st ? behindOf(s.st) : 0, check, update };
}

function openDownloadOutside(e: React.MouseEvent, url: string) {
  const outside = desktopApp()?.web?.outside;
  if (!outside) return;
  e.preventDefault();
  void outside(url);
}

function DesktopDetails({ st }: { st: Extract<UpdateStatus, { kind: "desktop" }> }) {
  const { t } = useI18n();
  const text =
    st.mode === "self"
      ? t("shell.update.desktopSelfDetail")
      : st.mode === "system"
        ? t("shell.update.desktopSystemDetail")
        : t("shell.update.desktopLinkDetail");
  return (
    <div className="px-4 py-3 text-sm">
      <div className="font-medium">{headline(st)}</div>
      <div className="mt-1 text-xs text-muted-foreground">{text}</div>
      {st.mode === "self" ? (
        <Button size="sm" className="mt-3" onClick={() => void desktopApp()?.updates.restart()}>
          {t("shell.update.restartNow")}
        </Button>
      ) : st.mode === "link" ? (
        <Button size="sm" className="mt-3" asChild>
          <a href={st.url} target="_blank" rel="noreferrer" onClick={(e) => openDownloadOutside(e, st.url)}>
            {t("shell.update.download")}
          </a>
        </Button>
      ) : null}
    </div>
  );
}

function UpdateDetails({ st, onUpdate }: { st: UpdateStatus; onUpdate(): void }) {
  const { t, fmtNumber } = useI18n();
  const version = versionOf(st);
  if (st.kind === "desktop") return <DesktopDetails st={st} />;
  if (st.kind !== "git")
    return (
      <div className="px-4 py-3 text-sm">
        <div className="font-medium">{t("shell.update.versionOut", { version: st.latest ?? "" })}</div>
        <div className="mt-1 text-xs text-muted-foreground">{t("shell.update.packageDetail")}</div>
        <Button size="sm" className="mt-3" asChild>
          <a href={st.url} target="_blank" rel="noreferrer" onClick={(e) => openDownloadOutside(e, st.url)}>
            {t("shell.update.openReleases")}
          </a>
        </Button>
      </div>
    );
  const keptCount = st.kept?.length ?? 0;
  const gitNote =
    st.blocked ??
    (keptCount
      ? t(st.canRestart ? "shell.update.gitKeptCanRestart" : "shell.update.gitKeptRestartAfter", { count: keptCount, n: fmtNumber(keptCount) })
      : t(st.canRestart ? "shell.update.gitTakesMinute" : "shell.update.gitRestartAfter"));
  const extraCount = st.behind - st.incoming.length;
  return (
    <>
      <div className="border-b px-4 py-3">
        <div className="text-sm font-medium">
          {t("shell.update.gitCommitsHeader", { count: st.behind, n: fmtNumber(st.behind), upstream: st.upstream })}
        </div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {t("shell.update.gitCommitsDetail", { count: st.behind, version })}
        </div>
      </div>
      <ul className="max-h-56 overflow-y-auto px-4 py-2 text-xs">
        {st.incoming.map((c) => (
          <li key={c.sha} className="flex gap-2 py-1">
            <span className="shrink-0 font-mono text-muted-foreground">{c.sha}</span>
            <span className="min-w-0 flex-1">{c.subject}</span>
          </li>
        ))}
        {extraCount > 0 && <li className="py-1 text-muted-foreground">{t("shell.update.andMore", { count: extraCount, n: fmtNumber(extraCount) })}</li>}
      </ul>
      <div className="flex items-center justify-between gap-3 border-t px-4 py-3">
        <span className="text-xs text-muted-foreground">{gitNote}</span>
        <Button size="sm" className="shrink-0" disabled={!!st.blocked} onClick={onUpdate}>
          {t("shell.update.updateButton")}
        </Button>
      </div>
    </>
  );
}

/** Accent-tinted surface for the sidebar button: theme tokens only, no gradient. */
const TINT = "bg-sidebar-accent/70 text-foreground";

function urgent(st: UpdateStatus | null) {
  if (!st) return false;
  const flags = urgency(st);
  return flags.required || flags.security;
}

export function SidebarUpdate({ collapsed }: { collapsed: boolean }) {
  const { t, fmtNumber } = useI18n();
  const { st, busy, behind, phase } = useUpdater();
  const [open, setOpen] = useState(false);
  if (!st || (!busy && !(behind && urgent(st)))) return null;
  const label = busy ? (phase === "updating" ? t("shell.update.updating") : t("shell.update.restarting")) : st.kind === "git" ? t("shell.update.updateEtude") : headline(st);
  const aria = busy ? label : st.kind === "git" ? t("shell.update.gitAvailableAria", { count: st.behind, n: fmtNumber(st.behind) }) : label;
  const button = (
    <button
      type="button"
      data-update-button
      aria-label={aria}
      disabled={busy}
      className={cn(
        "sb-item relative flex h-10 w-full shrink-0 items-center rounded-[12px] text-[13.5px] font-medium transition-colors outline-ring hover:bg-sidebar-accent focus-visible:outline-2 disabled:opacity-90",
        TINT,
        "gap-3 px-4",
      )}
    >
      {busy ? <Loader2 className="size-5 shrink-0 animate-spin text-highlight" strokeWidth={1.8} /> : <CircleArrowUp className="size-5 shrink-0 text-highlight" strokeWidth={1.8} />}
      {!busy && <span className="sb-rail-only sb-dot absolute top-1 left-[38px] size-2 rounded-full bg-highlight ring-2 ring-sidebar" aria-hidden />}
      {/* The count lives in the tooltip/popover: "3 new" read as new cards next to the New column. */}
      <span className="sb-fade sb-slide min-w-0 flex-1 truncate text-left">{label}</span>
    </button>
  );
  // The Tooltip stays mounted in both shapes so the button isn't remounted when the sidebar folds.
  if (busy)
    return (
      <Tooltip disabled={!collapsed}>
        <TooltipTrigger asChild>{button}</TooltipTrigger>
        <TooltipContent side="right">{label}</TooltipContent>
      </Tooltip>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip disabled={!collapsed || open}>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>{button}</PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="right">
          {label}
          {st.kind === "git" && <span className="opacity-60"> · {t("shell.update.newCount", { count: st.behind, n: fmtNumber(st.behind) })}</span>}
        </TooltipContent>
      </Tooltip>
      <PopoverContent side="right" align="end" sideOffset={10} className="w-[22rem] max-w-[calc(100vw-2rem)] p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <UpdateDetails st={st} onUpdate={() => update(() => setOpen(false))} />
      </PopoverContent>
    </Popover>
  );
}

/** Match the sidebar on phones. */
export function useUpdateDot() {
  const { st, behind, busy } = useUpdater();
  return busy || (behind > 0 && urgent(st));
}

/** Settings → About: whether Etude is current, and "Check for updates" / "Review update". */
export function UpdateSettingsRow() {
  const { t, fmtNumber } = useI18n();
  const { st, phase, busy, behind } = useUpdater();
  const [open, setOpen] = useState(false);
  if (serverless() || isNativeApp()) return null;
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm" data-update-settings>
      <span className="flex min-w-0 items-center gap-1.5">
        {!st ? (
          <span className="text-muted-foreground">{t("shell.update.checking")}</span>
        ) : busy ? (
          <>
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
            {phase === "updating" ? t("shell.update.updating") : t("shell.update.restarting")}
          </>
        ) : behind ? (
          <>
            <span className="size-1.5 rounded-full bg-highlight" aria-hidden />
            {headline(st)}
          </>
        ) : st.kind === "desktop" && st.mode === "self" && st.latest ? (
          <>
            <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
            {t("shell.update.downloadingDesktop", { version: st.latest, percent: fmtNumber(st.percent ?? 0) })}
          </>
        ) : st.checkError ? (
          <span className="text-muted-foreground">{t("shell.update.checkError", { error: st.checkError })}</span>
        ) : (
          <>
            <Check className="size-3.5 text-muted-foreground" />
            {t("shell.update.upToDate")}
            {st.checked && <span className="text-muted-foreground">· {t("shell.update.checkedAgo", { when: relative(st.checked) })}</span>}
          </>
        )}
      </span>
      <div className="flex-1" />
      {st && behind > 0 && !busy ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <Button size="sm" variant="outline">
              <ArrowDownToLine />
              {t("shell.update.reviewButton", { count: st.kind === "git" ? st.behind : 1 })}
            </Button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[22rem] max-w-[calc(100vw-2rem)] p-0">
            <UpdateDetails st={st} onUpdate={() => update(() => setOpen(false))} />
          </PopoverContent>
        </Popover>
      ) : (
        <Button size="sm" variant="outline" disabled={phase !== "idle"} onClick={() => check(true)}>
          {phase === "checking" ? <Loader2 className="animate-spin" /> : <RefreshCw />}
          {t("shell.update.checkButton")}
        </Button>
      )}
    </div>
  );
}

const WEB_UPDATE_EVENT = "etude:web-update";
const WEB_UPDATE_TOAST_ID = "etude-web-update";

interface WebUpdateHandle {
  readonly ready: boolean;
  apply(): void;
}

/** In the web edition (etude.study/app/), prompt once a waiting service worker is ready to activate. */
export function WebUpdatePrompt() {
  const { locale } = useI18n();
  const shownRef = useRef(false);
  const dismissedRef = useRef(false);

  useEffect(() => {
    const show = (handle?: WebUpdateHandle, force = false) => {
      const active = handle ?? (globalThis as { __etudeWebUpdate?: WebUpdateHandle }).__etudeWebUpdate;
      if (!active?.ready) return;
      if (force) dismissedRef.current = false;
      if (dismissedRef.current) return;
      shownRef.current = true;
      toast(t("shell.update.ready"), {
        id: WEB_UPDATE_TOAST_ID,
        duration: Infinity,
        onDismiss: () => {
          dismissedRef.current = true;
        },
        action: {
          label: t("shell.errorBoundary.reload"),
          onClick: () => active.apply(),
        },
      });
    };
    show();
    const onUpdate = (e: Event) => show((e as CustomEvent<WebUpdateHandle>).detail, true);
    window.addEventListener(WEB_UPDATE_EVENT, onUpdate);
    return () => window.removeEventListener(WEB_UPDATE_EVENT, onUpdate);
  }, []);

  useEffect(() => {
    if (!shownRef.current || dismissedRef.current) return;
    const active = (globalThis as { __etudeWebUpdate?: WebUpdateHandle }).__etudeWebUpdate;
    if (!active?.ready) return;
    toast(t("shell.update.ready"), {
      id: WEB_UPDATE_TOAST_ID,
      duration: Infinity,
      onDismiss: () => {
        dismissedRef.current = true;
      },
      action: {
        label: t("shell.errorBoundary.reload"),
        onClick: () => active.apply(),
      },
    });
  }, [locale]);

  return null;
}
