// The foot of the sidebar: who you are, with Sync's state, and the way into Settings.
import { useEffect, useState } from "react";
import { CloudAlert } from "lucide-react";
import { MyAvatar } from "@/components/avatar";
import { SettingsIcon } from "@/components/nav-icons";
import { ACCOUNT_EVENT, account } from "@/lib/account";
import { useMyName } from "@/lib/avatar";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";
import { preloadRoute } from "@/lib/lazy-pages";
import { navigate } from "@/lib/router";
import { openScreen } from "@/lib/screen-tabs";
import { useSyncStatus } from "@/lib/sync-status-store";
import { useSyncProblem } from "@/lib/use-sync-problem";
import { cn } from "@/lib/utils";
import { Tip } from "./tip";

interface SyncState {
  configured: boolean;
  kind: "folder" | "cloud" | null;
  signedIn: boolean;
  account?: boolean;
  email?: string;
  unlocked: boolean;
  lastSync: string | null;
  error: string | null;
  busy: boolean;
}

const NAME_KEY = "etude.shell.name";

function sameSync(a: SyncState | null, b: SyncState | null): boolean {
  if (!a || !b) return a === b;
  return (
    a.configured === b.configured &&
    a.kind === b.kind &&
    a.signedIn === b.signedIn &&
    a.account === b.account &&
    a.email === b.email &&
    a.unlocked === b.unlocked &&
    a.lastSync === b.lastSync &&
    a.error === b.error &&
    a.busy === b.busy
  );
}

/** The local Sync state (cheap, polled) and the account's display name (fetched once per sign-in, then remembered). */
function useWho() {
  const sync = useSyncStatus((status) => status as SyncState | null, sameSync);
  const [name, setName] = useState<string | null>(() => localStorage.getItem(NAME_KEY));
  useEffect(() => {
    let live = true;
    const named = () =>
      void account
        .status()
        .then((a) => {
          if (!live) return;
          const n = a.me?.displayName?.trim() || null;
          if (n) localStorage.setItem(NAME_KEY, n);
          else if (!a.signedIn) localStorage.removeItem(NAME_KEY);
          setName(n);
        })
        .catch(() => {});
    window.addEventListener(ACCOUNT_EVENT, named);
    return () => {
      live = false;
      window.removeEventListener(ACCOUNT_EVENT, named);
    };
  }, []);
  // Signed in but no name remembered yet: ask the account once.
  useEffect(() => {
    if (!sync?.signedIn || name) return;
    let live = true;
    account.status().then((a) => {
      const n = a.me?.displayName?.trim();
      if (live && n) {
        localStorage.setItem(NAME_KEY, n);
        setName(n);
      }
    }).catch(() => {});
    return () => {
      live = false;
    };
  }, [sync?.signedIn, name]);
  return { sync, name };
}

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (!(s >= 0)) return t("shell.sync.synced");
  if (s < 60) return t("shell.sync.syncedJustNow");
  if (s < 3600) {
    const mins = Math.floor(s / 60);
    return t("shell.sync.syncedMinAgo", { count: mins, n: fmtNumber(mins) });
  }
  if (s < 86400) {
    const hours = Math.floor(s / 3600);
    return t("shell.sync.syncedHoursAgo", { count: hours, n: fmtNumber(hours) });
  }
  return t("shell.sync.syncedOnDate", { date: fmtDate(iso, { month: "short", day: "numeric" }) });
}

function describe(sync: SyncState | null, name: string | null) {
  const email = sync?.email ?? null;
  const who = name || (email ? email.split("@")[0] : null);
  const [line, tone]: [string, "ok" | "warn" | "off"] = !sync
    ? ["", "off"]
    : !sync.configured
      ? [t("shell.sync.off"), "off"]
      : sync.error
        ? [t("shell.sync.needsLook"), "warn"]
        : sync.kind === "cloud" && !sync.signedIn
          ? [t("shell.sync.signedOut"), "warn"]
          : !sync.unlocked
            ? [t("shell.sync.locked"), "warn"]
            : sync.busy
              ? [t("shell.sync.syncing"), "ok"]
              : [t("shell.sync.on"), "ok"];
  const when = sync?.lastSync ? ago(sync.lastSync) : null;
  return { who: who ?? (sync?.kind === "folder" ? t("shell.sync.thisDevice") : t("shell.sync.signIn")), initial: (who ?? "").trim().charAt(0).toUpperCase(), line, tone, email, when };
}

export function ProfileRow({ collapsed, settingsOn }: { collapsed: boolean; settingsOn: boolean }) {
  const { t } = useI18n();
  const { sync, name } = useWho();
  const mine = useMyName();
  const d = describe(sync, mine || name);
  const settingsTitle = t("shell.nav.settings");
  const label = d.tone === "warn" && d.line ? `${settingsTitle} · ${d.line}` : settingsTitle;
  const openSettings = (e: React.MouseEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.shiftKey) {
      if (!openScreen("/settings", "side")) navigate("/settings", { top: true });
      return;
    }
    navigate("/settings", { top: true });
  };
  return (
    <div data-shell-profile className="flex shrink-0 flex-col items-center">
      <Tip show={collapsed} label={label}>
        <button
          type="button"
          onPointerEnter={() => preloadRoute("/settings")}
          onFocus={() => preloadRoute("/settings")}
          onClick={openSettings}
          onMouseDown={(e) => e.button === 1 && e.preventDefault()}
          onAuxClick={(e) => e.button === 1 && navigate("/settings", { top: true })}
          aria-label={label}
          aria-current={settingsOn ? "page" : undefined}
          data-shell-settings-button
          data-shell-profile-button
          className={cn(
            "group/prof relative flex size-10 shrink-0 items-center justify-center rounded-full transition-colors duration-150 outline-ring hover:bg-sidebar-accent/65 focus-visible:outline-2 focus-visible:outline-offset-1 motion-reduce:transition-none",
            settingsOn && "bg-sidebar-accent",
          )}
        >
          <span className="relative flex">
            <MyAvatar
              size={33}
              initial={d.initial}
              className="ring-1 ring-inset ring-foreground/12 opacity-90 transition-opacity duration-150 group-hover/prof:opacity-100"
            />
            {d.tone === "warn" && <span aria-hidden className="absolute -right-0.5 -bottom-0.5 size-1.5 rounded-full bg-warning ring-[1.5px] ring-sidebar" />}
          </span>
        </button>
      </Tip>
    </div>
  );
}

export function CompactFooter({ collapsed, settingsOn }: { collapsed: boolean; settingsOn: boolean }) {
  const { t } = useI18n();
  const problem = useSyncProblem();
  const label = t("shell.nav.settings");
  const row = "sb-item flex size-9 shrink-0 items-center justify-center rounded-[8px] outline-ring hover:bg-sidebar-accent/65 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1";
  return (
    <>
      {problem && (
        <Tip show={collapsed} label={t(problem)}>
          <button type="button" className={cn(row, "text-warning")} aria-label={t(problem)} onClick={() => navigate("/settings#sync", { top: true })}>
            <CloudAlert className="size-5 shrink-0" />
            <span role="status" className="sb-fade sb-slide">{t(problem)}</span>
          </button>
        </Tip>
      )}
      <Tip show={collapsed} label={label}>
        <button type="button" aria-label={label} aria-current={settingsOn ? "page" : undefined}
          className={cn(row, "whitespace-nowrap", settingsOn ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground")}
          onPointerEnter={() => preloadRoute("/settings")} onFocus={() => preloadRoute("/settings")}
          onClick={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.shiftKey && openScreen("/settings", "side")) return;
            navigate("/settings", { top: true });
          }}>
          <SettingsIcon className="size-5 shrink-0" />
          <span className="sb-fade sb-slide">{label}</span>
        </button>
      </Tip>
    </>
  );
}
