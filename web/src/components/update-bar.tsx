// Routine updates live in Settings → About. Only an install in progress or an urgent
// update needs a persistent affordance in the shell.
// The CLI is `etude update [--check]`. In the desktop app the app's own updater speaks instead (kind "desktop").
import { lazy, Suspense, useEffect, useState, useSyncExternalStore } from "react";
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
import { resolveUpdateNotice, setWebUpdateHandle, updateNoticeKey, useUpdateNoticeStore, type WebUpdateHandle } from "@/lib/update-notice";

const LazyUpdateDetails = lazy(() => import("./update-details").then((m) => ({ default: m.UpdateDetails })));

type Phase = "idle" | "checking" | "updating" | "restarting";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export const versionOf = (st: UpdateStatus) => (st.kind === "git" ? `${st.version} (${st.commit})` : st.version);
const behindOf = (st: UpdateStatus) =>
  !st || !("kind" in st) || !st.kind
    ? 0
    : st.kind === "git"
      ? st.behind
      : st.kind === "desktop" && st.mode === "self"
        ? st.ready
          ? 1
          : 0
        : st.latest
          ? 1
          : 0;
const DOWNLOAD = "https://etude.study/download";

/** The news in a few words: "3 updates available", "Etude 2.5.1 is out", "Etude 2.5.1 is ready". */
export const updateHeadline = (st: UpdateStatus) =>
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

export function openDownloadOutside(e: React.MouseEvent, url: string) {
  const outside = desktopApp()?.web?.outside;
  if (!outside) return;
  e.preventDefault();
  void outside(url);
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
  const label = busy ? (phase === "updating" ? t("shell.update.updating") : t("shell.update.restarting")) : st.kind === "git" ? t("shell.update.updateEtude") : updateHeadline(st);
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
        {open && (
          <Suspense fallback={null}>
            <LazyUpdateDetails st={st} onUpdate={() => update(() => setOpen(false))} />
          </Suspense>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Match the sidebar on phones. */
export function useUpdateDot() {
  const { st, behind, busy } = useUpdater();
  return busy || (behind > 0 && urgent(st));
}

export function useResolvedUpdateNotice() {
  const { st, busy, phase, update } = useUpdater();
  const { prefs, webUpdate } = useUpdateNoticeStore();
  const key = updateNoticeKey(st, !!webUpdate?.ready);
  const notice = resolveUpdateNotice(key, prefs);
  return { notice, st, webUpdate, busy, phase, update };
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
            {updateHeadline(st)}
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
            {open && (
              <Suspense fallback={null}>
                <LazyUpdateDetails st={st} onUpdate={() => update(() => setOpen(false))} />
              </Suspense>
            )}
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

/** In the web edition (etude.study/app/), feed a ready service worker into the shared update popup + Inbox flow. */
export function WebUpdatePrompt() {
  useEffect(() => {
    const sync = (handle?: WebUpdateHandle, force = false) => {
      const active = handle ?? (globalThis as { __etudeWebUpdate?: WebUpdateHandle }).__etudeWebUpdate ?? null;
      if (active?.ready) setWebUpdateHandle(active, force);
    };
    sync();
    const onUpdate = (e: Event) => sync((e as CustomEvent<WebUpdateHandle>).detail, true);
    window.addEventListener(WEB_UPDATE_EVENT, onUpdate);
    return () => window.removeEventListener(WEB_UPDATE_EVENT, onUpdate);
  }, []);

  return null;
}
