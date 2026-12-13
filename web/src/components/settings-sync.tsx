// Settings → Sync: one card that walks through email → plan (where Sync is bought) → start (a Sync password is
// optional where the server can keep the vault key), then shows what Sync is doing: last sync, plan, storage,
// encryption, and Sync now / Manage / Sign out.
import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, ChevronLeft, ChevronRight, CircleAlert, Copy, ExternalLink, Loader2, Lock, LogOut, RefreshCw, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDate, fmtDateTime, fmtFixedPercent, fmtNumber, fmtUsd, localizedStoreSafeMessage, t as translate, translateApiError, useI18n } from "@/lib/i18n";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Block, Field, REVEAL_EVENT, Section } from "@/components/settings-ui";
import { relative } from "@/lib/api";
import { jsonFetch } from "@/lib/http";
import { isLocal } from "@/lib/transport";
import { shareStatus } from "@/lib/sync";
import { cn } from "@/lib/utils";
import { navigate } from "@/lib/router";
import { ACCOUNT_EVENT, AccountSection, SecondStep } from "@/components/settings-account";
import { account, AccountApiError, bytes, openOutsideAsync, walletQuota, walletWarning80, type AccountStatus, type CreditPackId, type SyncTier } from "@/lib/account";
import { hasWebPortal, storeManageNote } from "@/lib/billing-ui";
import { canShowPurchases, desktopApp, isNativeApp } from "@/lib/platform";
import { canBuyInApp, inAppCreditPackIds, inAppProductIds, storeSource, STOREKIT_EVENT } from "@/lib/storekit";
import { AppStoreCreditPacks, AppStoreManage, BRAND_BUTTON, SyncPlansPage } from "@/components/app-store-plans";

const DEFAULT_SERVER = "https://sync.etude.study";

export interface SyncStatus {
  configured: boolean;
  bound: boolean;
  kind: "folder" | "cloud" | null;
  server?: string;
  folder?: string;
  signedIn: boolean;
  /** Signed in through the Etude account rather than Sync's own code. */
  account?: boolean;
  email?: string;
  unlocked: boolean;
  hasKeys: boolean;
  /** "password": end-to-end, opened with the Sync password. "server": the server keeps the vault key, so devices open it after signing in. */
  mode: "password" | "server" | null;
  /** The server can keep vault keys, so Sync can start without a password. */
  passwordOptional: boolean;
  lastSync: string | null;
  error: string | null;
  pending: number;
  /** The collection's sync: decks, items, cards, history and card type assets. */
  busy: boolean;
  /** While the collection syncs. */
  progress: SyncProgress | null;
  /** Events from other devices since the app started. */
  received?: number;
  /** Media files, which follow the collection in the background. `received` counts the files written from other devices. */
  media?: { active: boolean; progress: SyncProgress | null; error: string | null; received: number };
}

/** snapshot, download, types and upload count bytes; check counts media files. The total is null when it isn't known ahead. */
export interface SyncProgress {
  step: "snapshot" | "download" | "types" | "check" | "upload" | "apply";
  done: number;
  total: number | null;
  /** Bytes per second. */
  rate: number;
}

type UnlockResponse = { recoveryKey?: string; status: SyncStatus };
type Stage = "setup" | "signin" | "code" | "unlock" | "recovery" | "ready";

const errorMessage = (e: unknown) => {
  if (!(e instanceof Error)) return translate("sync.error.requestFailed");
  const code = (e as { code?: string }).code;
  return translateApiError(localizedStoreSafeMessage(e.message, code), code);
};
const date = (iso: string | null | undefined) => (iso ? fmtDate(iso, { year: "numeric", month: "short", day: "numeric" }) : "");

function withInline(text: string, marker: string, node: ReactNode): ReactNode {
  const i = text.indexOf(marker);
  if (i === -1) return text;
  return <>{text.slice(0, i)}{node}{text.slice(i + marker.length)}</>;
}

function localizedStoreSource(b: { source?: string | null } | null | undefined, t: (key: string) => string): string | null {
  if (b?.source === "apple") return t("sync.plan.storeSource.apple");
  if (b?.source === "google") return t("sync.plan.storeSource.google");
  return storeManageNote(b);
}

function localizedStorageNote(st: { offline: string | null }, active: boolean, t: (key: string) => string): string {
  if (st.offline) return t("sync.storage.noteOffline");
  return active ? t("sync.storage.noteUnknown") : t("sync.storage.noteWhileActive");
}

async function callSync<T>(method: "GET" | "POST", path: string, body?: Record<string, unknown>): Promise<T> {
  const { res, data } = await jsonFetch<unknown>(method, path, body);
  if (!res.ok) {
    const err = (data as { error?: unknown } | null)?.error;
    const nested = err && typeof err === "object" ? (err as { message?: unknown }).message : undefined;
    const detail = typeof err === "string" ? err : typeof nested === "string" ? nested : res.statusText;
    const code = (data as { code?: string; error?: { code?: string } } | null)?.code ?? (typeof err === "object" && err ? (err as { code?: string }).code : undefined);
    throw new AccountApiError(translateApiError(localizedStoreSafeMessage(detail || translate("sync.error.syncRequestFailed"), code), code), res.status, code);
  }
  return data as T;
}

export function SyncSection({ direct = false }: { direct?: boolean }) {
  const { t } = useI18n();
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const [acct, setAcct] = useState<AccountStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  // Set when the server asks for a fresh sign-in, with what it was for.
  const [reauth, setReauth] = useState<false | "unlock" | "protect" | "unprotect" | "password">(false);

  const [server, setServer] = useState(DEFAULT_SERVER);
  const [folder, setFolder] = useState("");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryInput, setRecoveryInput] = useState("");
  const [codeSent, setCodeSent] = useState(false);
  // Two-step sign-in: the email code went through, the authenticator (or a recovery code) is next.
  const [second, setSecond] = useState<string[] | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  // A new vault: start without a password unless one is asked for (or the server can't keep keys).
  const [withPassword, setWithPassword] = useState(false);
  // Ready: the form that adds a Sync password, and the dialog that removes it.
  const [protecting, setProtecting] = useState(false);
  // Signed in to the Etude account but Sync not set up here: one button, unless they asked for another email.
  const [otherEmail, setOtherEmail] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [withRecovery, setWithRecovery] = useState(false);
  const [confirmUnprotect, setConfirmUnprotect] = useState(false);
  const [recoveryFor, setRecoveryFor] = useState<"setup" | "protect">("setup");
  const [advanced, setAdvanced] = useState(false);
  const [switching, setSwitching] = useState(false);
  const choosing = !status?.configured || (switching && !status.bound);
  const chooseDestination = useCallback(() => {
    setSwitching(!!status?.configured);
    if (status?.configured) setFolder("");
    setOtherEmail(true);
    setAdvanced(true);
    setError(null);
  }, [status?.configured]);
  const [showAccount, setShowAccount] = useState(direct);
  useEffect(() => {
    if (direct) setShowAccount(true);
  }, [direct]);
  useEffect(() => {
    const reveal = (event: Event) => {
      const fold = (event as CustomEvent<string>).detail;
      if (fold === "signin") setShowAccount(true);
      if (fold === "other-sync" && !busy && !status?.bound) chooseDestination();
    };
    window.addEventListener(REVEAL_EVENT, reveal);
    return () => window.removeEventListener(REVEAL_EVENT, reveal);
  }, [busy, status?.bound, chooseDestination]);
  const [acctLoaded, setAcctLoaded] = useState(false);
  const seeded = useRef(false);
  const suggested = useRef<string | null>(null);
  const seenPlan = useRef(false);
  const copyTimer = useRef<number | null>(null);
  useEffect(() => () => { if (copyTimer.current !== null) window.clearTimeout(copyTimer.current); }, []);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const s = await callSync<SyncStatus>("GET", "/api/sync/status");
      setStatus(s);
      setLoadError(null);
    } catch (e) {
      if (!quiet) setLoadError(errorMessage(e));
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  const loadAccount = useCallback(async () => {
    setAcct(await account.status().catch(() => null));
    setAcctLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    void loadAccount();
    // Signing in to the Etude account also signs Sync in when both use the same server.
    const h = () => {
      void load(true);
      account.status().then((a) => {
        setAcct(a);
        setAcctLoaded(true);
        // Not set up yet and not edited by hand: follow the account's server.
        setServer((cur) => (cur === DEFAULT_SERVER || cur === suggested.current ? (suggested.current = a.server) : cur));
      }).catch(() => {
        setAcct(null);
        setAcctLoaded(true);
      });
    };
    window.addEventListener(ACCOUNT_EVENT, h);
    window.addEventListener(STOREKIT_EVENT, h);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, h);
      window.removeEventListener(STOREKIT_EVENT, h);
    };
  }, [load, loadAccount]);

  // Fill the forms once from the server, without overwriting anything being typed.
  useEffect(() => {
    if (!status || seeded.current) return;
    seeded.current = true;
    setServer(status.server ?? DEFAULT_SERVER);
    // Not set up yet: offer the server the Etude account uses.
    if (!status.server) account.status().then((a) => setServer((cur) => (cur === DEFAULT_SERVER ? (suggested.current = a.server) : cur))).catch(() => {});
    setFolder(status.folder ?? "");
    setEmail(status.email ?? "");
  }, [status]);

  // The app watches media that comes in after a sync started here.
  useEffect(() => {
    if (status) shareStatus(status);
  }, [status]);

  // A running sync, or media still coming in, is reported by status; look again until it settles. A sync started
  // here counts from the moment it's asked for: the status read before it still says idle, and the request only
  // returns once the collection is in step, so without this its progress would never show.
  const mediaActive = !!status?.media?.active;
  const [started, setStarted] = useState(false);
  useEffect(() => {
    if (!status?.busy && !mediaActive && !started && busy !== "now") return;
    let alive = true;
    let inFlight = false;
    const timer = window.setInterval(() => {
      if (!alive || inFlight) return;
      inFlight = true;
      void load(true).finally(() => {
        inFlight = false;
      });
    }, 1000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [status?.busy, mediaActive, started, busy, load]);

  // Storage used changes with each sync.
  useEffect(() => {
    if (status?.lastSync) void loadAccount();
  }, [status?.lastSync, loadAccount]);

  // Keep "3m ago" current while the page is open.
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((n) => n + 1), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // The recovery key is shown once; warn before a reload throws it away.
  useEffect(() => {
    if (!recoveryKey) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [recoveryKey]);

  const withBusy = async <T,>(name: string, fn: () => Promise<T>): Promise<T | null> => {
    setBusy(name);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      if ((name === "unlock" || name === "protect" || name === "unprotect" || name === "password") && e instanceof AccountApiError && e.code === "reauth_required") {
        setReauth(name);
        setCodeSent(false);
        setEmail(status?.email ?? acct?.email ?? "");
        // The sign-in step already says why.
        if (name !== "unlock") return null;
      }
      setError(errorMessage(e));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const signin = async () => {
    if (busy) return;
    const addr = email.trim();
    if (!addr) {
      setError(t("sync.validation.enterEmail"));
      return;
    }
    const s = await withBusy("signin", () => callSync<SyncStatus>("POST", "/api/sync/signin", { email: addr }));
    if (s) {
      setStatus(s);
      setCodeSent(true);
      setCode("");
    }
  };

  const verify = async () => {
    if (busy) return;
    const c = code.trim();
    if (!c) {
      setError(t("sync.validation.enterEmailCode"));
      return;
    }
    const s = await withBusy("verify", () => callSync<SyncStatus & { secondStep?: { methods: string[] } }>("POST", "/api/sync/verify", { code: c }));
    setCode("");
    if (s?.secondStep) return setSecond(s.secondStep.methods);
    if (s) await signedIn(s);
  };

  const signedIn = async (s: SyncStatus) => {
    setStatus(s);
    if (!s.signedIn) return;
    // Signed in again to change the password: back to where that was.
    if (reauth === "unprotect") setConfirmUnprotect(true);
    setReauth(false);
    setCodeSent(false);
    setSecond(null);
    setAcctLoaded(false);
    await loadAccount();
    window.dispatchEvent(new Event(ACCOUNT_EVENT));
  };

  /** Sync with the account already signed in on this device: same server, same sign-in, no email code. */
  const startWithAccount = async () => {
    if (busy || !acct?.signedIn) return;
    const s = await withBusy("setup", () => callSync<SyncStatus>("POST", "/api/sync/setup", { server: acct.server }));
    if (s) {
      setStatus(s);
      await loadAccount();
    }
  };

  const resetSetup = () => {
    seenPlan.current = false;
    setSwitching(false);
    setReauth(false);
    setCodeSent(false);
    setSecond(null);
    setCode("");
    setPassword("");
    setConfirm("");
    setRecoveryInput("");
    setUseRecovery(false);
    setWithPassword(false);
  };

  /** Connect to a server (or folder), then send the code for cloud sync. */
  const start = async () => {
    if (busy || !status) return;
    if (choosing) {
      const f = folder.trim();
      if (!f) {
        if (!email.trim()) {
          setError(t("sync.validation.enterEmail"));
          return;
        }
      }
      const url = server.trim() || DEFAULT_SERVER;
      if (!f) {
        try {
          const u = new URL(url);
          if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
        } catch {
          setError(t("sync.validation.enterServerUrl"));
          return;
        }
      }
      const s = await withBusy("setup", () => callSync<SyncStatus>("POST", "/api/sync/setup", f ? { folder: f } : { server: url }));
      if (!s) return;
      setStatus(s);
      resetSetup();
      if (f) setEmail("");
      if (s.kind !== "cloud" || s.signedIn) return;
    }
    await signin();
  };

  /** Opens the vault, or makes it. With noPassword, the server keeps (or already keeps) the vault key. */
  const unlock = async (noPassword = false) => {
    if (busy) return;
    const body: Record<string, string> = {};
    if (noPassword) {
      // Nothing to send.
    } else if (status?.hasKeys && useRecovery) {
      const r = recoveryInput.trim();
      if (!r) {
        setError(t("sync.validation.enterRecoveryKey"));
        return;
      }
      body.recovery = r;
    } else {
      if (!password) {
        setError(status?.hasKeys ? t("sync.validation.enterSyncPassword") : t("sync.validation.chooseSyncPassword"));
        return;
      }
      if (!status?.hasKeys && password !== confirm) {
        setError(t("sync.validation.passwordsMismatch"));
        return;
      }
      body.password = password;
    }
    const r = await withBusy("unlock", () => callSync<UnlockResponse>("POST", "/api/sync/unlock", body));
    setPassword("");
    setConfirm("");
    setRecoveryInput("");
    if (r) {
      setStatus(r.status);
      setUseRecovery(false);
      setWithPassword(false);
      if (r.recoveryKey) {
        setRecoveryFor("setup");
        setRecoveryKey(r.recoveryKey);
        setRecoveryConfirmed(false);
        setCopied(false);
      }
      // "Start syncing" means it: run the first sync right away instead of waiting for the background one.
      setStarted(true);
      void callSync<SyncStatus>("POST", "/api/sync/now", {}).then(setStatus, () => void load(true)).finally(() => setStarted(false));
    }
  };

  /** Adds a Sync password to a vault whose key the server keeps: it becomes end-to-end and gets a recovery key. */
  const protect = async () => {
    if (busy) return;
    if (!password) {
      setError(t("sync.validation.chooseSyncPassword"));
      return;
    }
    if (password !== confirm) {
      setError(t("sync.validation.passwordsMismatch"));
      return;
    }
    const r = await withBusy("protect", () => callSync<UnlockResponse>("POST", "/api/sync/protect", { password }));
    // Kept on failure, so signing in again (or fixing a typo) doesn't mean typing it twice more.
    if (!r) return;
    setPassword("");
    setConfirm("");
    setProtecting(false);
    setStatus(r.status);
    if (r.recoveryKey) {
      setRecoveryFor("protect");
      setRecoveryKey(r.recoveryKey);
      setRecoveryConfirmed(false);
      setCopied(false);
    }
  };

  /** Changes the Sync password: the current one (or the recovery key) proves it, and the vault key is wrapped again. */
  const changePassword = async () => {
    if (busy) return;
    if (!currentPassword) {
      setError(withRecovery ? t("sync.validation.enterRecoveryKey") : t("sync.validation.enterCurrentSyncPassword"));
      return;
    }
    if (password.length < 8) {
      setError(t("sync.validation.passwordMinLength"));
      return;
    }
    if (password !== confirm) {
      setError(t("sync.validation.newPasswordsMismatch"));
      return;
    }
    const r = await withBusy("password", () => callSync<UnlockResponse>("POST", "/api/sync/password", withRecovery ? { recovery: currentPassword, password } : { current: currentPassword, password }));
    // Kept on failure, so signing in again (or fixing a typo) doesn't mean typing it all again.
    if (!r) return;
    setCurrentPassword("");
    setPassword("");
    setConfirm("");
    setWithRecovery(false);
    setChangingPassword(false);
    setStatus(r.status);
    toast.success(t("sync.password.toastChanged"), { description: t("sync.password.toastChangedDescription") });
  };

  /** Removes the Sync password: the server keeps the vault key again. */
  const unprotect = async () => {
    if (busy) return;
    setConfirmUnprotect(false);
    const r = await withBusy("unprotect", () => callSync<UnlockResponse>("POST", "/api/sync/unprotect", {}));
    if (r) {
      setStatus(r.status);
      toast.success(t("sync.password.toastRemoved"), { description: t("sync.password.toastRemovedDescription") });
    }
  };

  const syncNow = async () => {
    if (busy) return;
    setBusy("now");
    setError(null);
    try {
      setStatus(await callSync<SyncStatus>("POST", "/api/sync/now", {}));
    } catch (e) {
      // A failed run leaves its error in the status; keep the request's own message only when the status can't be read.
      try {
        setStatus(await callSync<SyncStatus>("GET", "/api/sync/status"));
      } catch {
        setError(errorMessage(e));
      }
    } finally {
      setBusy(null);
    }
  };

  const signOut = async () => {
    if (busy) return;
    setConfirmOff(false);
    const s = await withBusy("off", () => callSync<SyncStatus>("POST", "/api/sync/off", {}));
    if (s) {
      setStatus(s);
      resetSetup();
      setProtecting(false);
      setOtherEmail(false);
      setAdvanced(false);
      setRecoveryKey(null);
      setRecoveryConfirmed(false);
      setCopied(false);
      setEmail("");
      setFolder("");
      setServer(s.server ?? acct?.server ?? DEFAULT_SERVER);
    }
  };

  const copyRecovery = async () => {
    if (!recoveryKey) return;
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopied(true);
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
      copyTimer.current = window.setTimeout(() => {
        copyTimer.current = null;
        setCopied(false);
      }, 1500);
    } catch {
      toast.error(t("sync.error.copyFailed"), { description: t("sync.error.clipboardBlocked") });
    }
  };

  const finishRecovery = () => {
    setRecoveryKey(null);
    setRecoveryConfirmed(false);
    setCopied(false);
    toast.success(
      recoveryFor === "protect" ? t("sync.password.toastAdded") : t("sync.setup.toastReady"),
      recoveryFor === "protect" ? { description: t("sync.password.toastAddedDescription") } : undefined,
    );
  };

  const stage: Stage = !status || choosing
    ? "setup"
    : recoveryKey
      ? "recovery"
      : status.kind === "cloud" && (!status.signedIn || reauth)
        ? codeSent
          ? "code"
          : "signin"
        : !status.unlocked
          ? "unlock"
          : "ready";

  const newVault = !!status && !status.hasKeys;
  // A vault whose key the server keeps opens after signing in, and a new one starts that way unless a password is asked for.
  const serverVault = !!status && status.hasKeys && status.mode === "server";
  const noPasswordStart = newVault && !!status?.passwordOptional && !withPassword;
  const endToEnd = status?.mode === "password";
  // While signing in again to add or remove the password, the setup steps don't apply.
  const changing = reauth === "protect" || reauth === "unprotect" || reauth === "password";
  const syncing = !!status && (status.busy || busy === "now");
  const acctSignedIn = !!acct?.signedIn && !!acct.me;
  const acctServer = (acct?.server ?? DEFAULT_SERVER).replace(/\/+$/, "");
  const syncServer = (status?.server ?? "").replace(/\/+$/, "");
  const sameServer = !status?.configured || (status.kind === "cloud" && syncServer === acctServer);
  const usesAccountSignin = (stage === "setup" || (stage === "signin" && sameServer)) && !reauth && !otherEmail && !folder.trim();
  const waitingForAccountOnEmail = usesAccountSignin && !acctLoaded;
  // Not signed in to the Etude account: one sign-in, the account's (above), instead of a second email form here.
  const viaAccountSignin = usesAccountSignin && acctLoaded && !!acct && !acctSignedIn;
  const viaSignedInAccount = stage === "setup" && !reauth && !otherEmail && !folder.trim() && acctSignedIn && !!(acct?.me?.email ?? acct?.email);
  // One notice: this form's own error first, then the last sync run's. None while a new run is going.
  // A run that failed for want of a plan says so until the next run; once the plan is active that's stale.
  const lastRunError = status?.error && acct?.me?.sync.active && /needs an active subscription/i.test(status.error) ? null : (status?.error ?? null);
  const rawProblem = syncing ? null : (error ?? lastRunError);
  const problem = rawProblem && localizedStoreSafeMessage(rawProblem);
  const stateLabel = syncing
    ? t("sync.state.syncing")
    : problem
      ? t("sync.state.needsAttention")
      : status && status.pending > 0
        ? t("sync.state.pendingChanges", { count: status.pending, n: fmtNumber(status.pending) })
        : !status?.lastSync
          ? t("sync.state.notSyncedYet")
          : t("sync.state.upToDate");

  // Etude Sync on a server that charges: the plan step comes between the code and the password.
  const billingOn = !!acct?.offering?.billing;
  const planActive = !!acct?.me?.sync.active;
  const cloud = status?.kind === "cloud";
  const needsPlan = cloud && billingOn && !planActive;
  const waitingForAccount = !!status && cloud && status.signedIn && !status.unlocked && !acctLoaded;
  const flow: Flow = stage === "setup" || stage === "signin" || stage === "code"
    ? "email"
    : stage === "unlock" && waitingForAccount
      ? "loading"
      : stage === "unlock" && needsPlan
        ? "plan"
        : stage === "unlock"
          ? "password"
          : stage === "recovery"
            ? "recovery"
            : "ready";
  // The plan step shows in the progress only where Sync is bought, and only until it's paid.
  // Before sign-in it shows unless the server is known not to charge (or a folder is the choice).
  const folderSetup = choosing ? !!folder.trim() : status?.kind === "folder";
  // Once the plan step was part of this setup it stays in the bar (as done) until the end.
  // Only latch once account status has loaded and billing actually applies so self-hosted or active accounts don't stick.
  const needsBillingStep = !folderSetup && acctLoaded && billingOn && !planActive;
  const showPlan = !folderSetup && (seenPlan.current || flow === "plan" || !acctLoaded || needsBillingStep);
  useEffect(() => {
    if ((needsBillingStep || flow === "plan") && flow !== "ready") seenPlan.current = true;
  }, [needsBillingStep, flow]);
  const steps: Flow[] = showPlan ? ["email", "plan", "password"] : ["email", "password"];

  const afterPlan = useCallback(() => {
    void loadAccount();
    window.dispatchEvent(new Event(ACCOUNT_EVENT));
  }, [loadAccount]);

  const destinationFields = (
    <div className="flex flex-col gap-4 text-sm">
      {!folder.trim() && <TextInput label={t("sync.field.server")} value={server} onChange={setServer} placeholder={DEFAULT_SERVER} mono autoComplete="url" hint={t("sync.setup.serverHint")} />}
      {!isLocal() && !isNativeApp() && <TextInput label={t("sync.setup.folderLabel")} value={folder} onChange={setFolder} placeholder="/home/you/Etude" mono autoComplete="off" hint={t("sync.setup.folderHint")} action={<ChooseFolder onPick={setFolder} />} />}
    </div>
  );
  const syncPanel = (
    <Section
      key="sync"
      id="sync-status"
      title={t("sync.title")}
      description={
        flow === "ready" || choosing
          ? undefined
          : endToEnd
            ? t("sync.description.endToEnd")
            : status?.mode === "server"
              ? t("sync.description.serverKey")
              : t("sync.description.default")
      }
    >
      {loading && !status && !loadError && (
        <Block>
          <div className="flex flex-col gap-3">
            <Skeleton className="h-4 w-40" />
            <Skeleton className="h-10 w-full sm:max-w-md" />
          </div>
        </Block>
      )}

      {loadError && !status && (
        <Block>
          <p className="text-sm text-destructive">{t("sync.error.readStatus", { error: loadError })}</p>
          <div>
            <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => void load()}>
              {t("sync.action.tryAgain")}
            </Button>
          </div>
        </Block>
      )}

      {status && flow !== "ready" && flow !== "recovery" && (
        <Block>
          {!changing && !viaAccountSignin && !waitingForAccountOnEmail && !folderSetup && (!choosing || acctSignedIn) && <StepBar steps={steps} current={flow === "loading" ? "plan" : flow} passwordLabel={serverVault || (newVault && status.passwordOptional) ? t("sync.step.start") : t("sync.step.password")} />}

          {waitingForAccountOnEmail && (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-4 w-44" />
              <Skeleton className="h-9 w-56" />
            </div>
          )}

          {viaAccountSignin && status.configured && (problem || status.bound) && (
            <div className="flex flex-col items-start gap-4" data-sync-step="account-signin">
              {problem && <Notice>{problem}</Notice>}
              {status.bound && <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void signOut()}>
                {t("sync.action.signOut")}
              </Button>}
            </div>
          )}

          {viaSignedInAccount && (
            <div className="flex flex-col gap-4" data-sync-step="account">
              <StepTitle
                title={t("sync.setup.title")}
                lead={withInline(t("sync.setup.signedInAccountLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{acct!.me?.email ?? acct!.email}</span>)}
              />
              {problem && <Notice>{problem}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy} onClick={() => void startWithAccount()} data-sync-with-account>
                  {busy === "setup" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.setup.turnOnSync")}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => setOtherEmail(true)}>
                  {t("sync.setup.useAnotherEmail")}
                </Button>
              </div>
            </div>
          )}

          {flow === "email" && stage !== "code" && !waitingForAccountOnEmail && !viaAccountSignin && !viaSignedInAccount && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void start();
              }}
            >
              {(!choosing || acctSignedIn) && <StepTitle
                title={!choosing && reauth ? t("sync.reauth.title") : t("sync.setup.title")}
                lead={
                  changing
                    ? t(reauth === "protect" ? "sync.reauth.addPassword" : reauth === "password" ? "sync.reauth.changePassword" : "sync.reauth.removePassword")
                    : !choosing && reauth
                      ? t(serverVault ? "sync.reauth.startSyncing" : "sync.reauth.unlockSync")
                      : !choosing && status.kind === "cloud" && status.server && status.server !== DEFAULT_SERVER
                        ? withInline(t("sync.setup.customServerCodes", { server: "\u0000" }), "\u0000", <span className="font-mono text-[13px] text-foreground/85">{status.server}</span>)
                        : canShowPurchases()
                          ? t("sync.setup.leadWithPricing")
                          : t("sync.setup.leadSimple")
                }
              />}
              {(choosing ? !folder.trim() : status.kind === "cloud") && (
                <TextInput label={t("sync.field.email")} type="email" value={email} onChange={setEmail} autoComplete="email" inputMode="email" placeholder={t("sync.field.emailPlaceholder")} />
              )}
              {choosing && (acctSignedIn ? (
                <details className="group text-sm" open={advanced} onToggle={(e) => setAdvanced(e.currentTarget.open)}>
                  <summary className="cursor-pointer select-none text-muted-foreground hover:text-foreground">
                    {t("settings.page.otherSync")}
                  </summary>
                  {destinationFields}
                </details>
              ) : destinationFields)}
              {problem && <Notice>{problem}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {(busy === "setup" || busy === "signin") && <Loader2 className="size-4 animate-spin" />}
                  {choosing && folder.trim() ? t("sync.setup.useThisFolder") : t("sync.setup.sendCode")}
                </Button>
                {changing ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="phone:h-10 h-8"
                    disabled={!!busy}
                    onClick={() => {
                      setReauth(false);
                      setError(null);
                    }}
                  >
                    {t("sync.action.cancel")}
                  </Button>
                ) : !choosing ? (
                  status.bound && <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void signOut()}>
                    {t("sync.action.signOut")}
                  </Button>
                ) : otherEmail && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="phone:h-10 h-8"
                    disabled={!!busy}
                    onClick={() => {
                      if (switching) {
                        setServer(status.server ?? acct?.server ?? DEFAULT_SERVER);
                        setEmail(status.email ?? "");
                      }
                      setSwitching(false);
                      setOtherEmail(false);
                      setAdvanced(false);
                      setFolder("");
                      setError(null);
                    }}
                  >
                    {t("sync.action.cancel")}
                  </Button>
                )}
              </div>
            </form>
          )}

          {stage === "code" && second && (
            <div className="flex flex-col gap-4">
              <StepTitle title={t("sync.twoStep.promptTitle")} lead={t("sync.twoStep.promptDescription")} />
              <SecondStep
                methods={second}
                onSubmit={async (input) => void (await signedIn(await callSync<SyncStatus>("POST", "/api/sync/second-factor", input)))}
                onRestart={() => {
                  setSecond(null);
                  setCodeSent(false);
                  setCode("");
                  setError(null);
                }}
              />
            </div>
          )}

          {stage === "code" && !second && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void verify();
              }}
            >
              <StepTitle
                title={t("sync.account.signin.enterCodeTitle")}
                lead={withInline(t("sync.account.signin.sentDescription", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{email.trim() || status.email}</span>)}
              />
              <TextInput label={t("sync.setup.signInCodeLabel")} value={code} onChange={setCode} autoComplete="one-time-code" inputMode="numeric" placeholder={t("sync.field.sixDigitCodePlaceholder")} mono />
              {problem && <Notice>{problem}</Notice>}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                  {busy === "verify" && <Loader2 className="size-4 animate-spin" />}
                  {t("sync.setup.verify")}
                </Button>
                <Button type="button" variant="ghost" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy} onClick={() => void signin()}>
                  {t("sync.action.sendAgain")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="phone:h-10 gap-1.5 h-8"
                  disabled={!!busy}
                  onClick={() => {
                    setCodeSent(false);
                    setCode("");
                    setError(null);
                  }}
                >
                  {t("sync.action.useAnotherEmail")}
                </Button>
              </div>
            </form>
          )}

          {flow === "loading" && (
            <div className="flex flex-col gap-3">
              <Skeleton className="h-5 w-48" />
              <Skeleton className="h-16 w-full sm:max-w-md" />
            </div>
          )}

          {flow === "plan" && acct && (
            <div className="flex flex-col gap-4" data-sync-step="plan">
              <StepTitle
                title={canShowPurchases() ? t("sync.plan.pickTitle") : "Etude Sync"}
                lead={
                  status.email
                    ? withInline(t("sync.plan.signedInAsLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{status.email}</span>)
                    : t("sync.plan.signedInLead")
                }
              />
              <PlanChooser st={acct} onActive={afterPlan} onRefresh={loadAccount} />
              <div>
                <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void signOut()}>
                  {t("sync.action.useAnotherEmail")}
                </Button>
              </div>
            </div>
          )}

          {flow === "password" && (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                void unlock(noPasswordStart || serverVault);
              }}
            >
              <StepTitle
                title={noPasswordStart || serverVault ? t("sync.unlock.startSyncing") : newVault ? t("sync.unlock.createPasswordTitle") : t("sync.unlock.title")}
                lead={
                  serverVault
                    ? status.email
                      ? withInline(t("sync.unlock.serverVaultAsLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{status.email}</span>)
                      : t("sync.unlock.serverVaultLead")
                    : noPasswordStart
                      ? t("sync.unlock.noPasswordLead")
                      : newVault && status.passwordOptional
                        ? t("sync.unlock.newVaultOptionalLead")
                        : newVault
                          ? t("sync.unlock.newVaultLead")
                          : status.email
                            ? withInline(t("sync.unlock.existingVaultAsLead", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{status.email}</span>)
                            : t("sync.unlock.existingVaultLead")
                }
              />
              {noPasswordStart || serverVault ? (
                <>
                  {problem && <Notice>{problem}</Notice>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                      {busy === "unlock" && <Loader2 className="size-4 animate-spin" />}
                      {t("sync.unlock.startSyncing")}
                    </Button>
                    {noPasswordStart && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="phone:h-10 gap-1.5 h-8"
                        disabled={!!busy}
                        onClick={() => {
                          setWithPassword(true);
                          setError(null);
                        }}
                      >
                        {t("sync.unlock.usePasswordInstead")}
                      </Button>
                    )}
                  </div>
                </>
              ) : status.hasKeys && useRecovery ? (
                <>
                  <TextInput label={t("sync.field.recoveryKey")} value={recoveryInput} onChange={setRecoveryInput} autoComplete="off" mono placeholder={t("sync.field.recoveryKeyPlaceholder")} />
                  {problem && <Notice>{problem}</Notice>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                      {busy === "unlock" && <Loader2 className="size-4 animate-spin" />}
                      {t("sync.unlock.unlockButton")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="phone:h-10 gap-1.5 h-8"
                      disabled={!!busy}
                      onClick={() => {
                        setUseRecovery(false);
                        setRecoveryInput("");
                        setError(null);
                      }}
                    >
                      {t("sync.unlock.usePassword")}
                    </Button>
                  </div>
                </>
              ) : (
                <>
                  <TextInput label={newVault ? t("sync.field.syncPassword") : t("sync.field.password")} type="password" value={password} onChange={setPassword} autoComplete={newVault ? "new-password" : "current-password"} />
                  {newVault && <TextInput label={t("sync.field.confirmPassword")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />}
                  {problem && <Notice>{problem}</Notice>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                      {busy === "unlock" && <Loader2 className="size-4 animate-spin" />}
                      {newVault ? t("sync.unlock.startSyncing") : t("sync.unlock.unlockButton")}
                    </Button>
                    {newVault && status.passwordOptional && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="phone:h-10 gap-1.5 h-8"
                        disabled={!!busy}
                        onClick={() => {
                          setWithPassword(false);
                          setPassword("");
                          setConfirm("");
                          setError(null);
                        }}
                      >
                        {t("sync.unlock.syncWithoutPassword")}
                      </Button>
                    )}
                    {status.hasKeys && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="phone:h-10 gap-1.5 h-8"
                        disabled={!!busy}
                        onClick={() => {
                          setUseRecovery(true);
                          setPassword("");
                          setConfirm("");
                          setError(null);
                        }}
                      >
                        {t("sync.unlock.forgotUseRecovery")}
                      </Button>
                    )}
                  </div>
                </>
              )}
              {status.kind === "cloud" && (
                <p className="text-xs text-muted-foreground">
                  {withInline(
                    t("sync.unlock.notYouSignOut", { action: "\u0000" }),
                    "\u0000",
                    <button type="button" className="underline underline-offset-2 hover:text-foreground" disabled={!!busy} onClick={() => void signOut()}>
                      {t("sync.action.signOut")}
                    </button>,
                  )}
                </p>
              )}
            </form>
          )}
          {!status.bound && (!choosing || viaSignedInAccount) && (
            <div>
              <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={chooseDestination}>
                {t("settings.page.otherSync")}
              </Button>
            </div>
          )}
        </Block>
      )}

      {status && flow === "recovery" && recoveryKey && (
        <Block title={t("sync.recovery.title")} description={t("sync.recovery.description")}>
          <div className="rounded-lg border border-warning/40 bg-warning/5 p-3.5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
              <code className="min-w-0 flex-1 select-all font-mono text-[13px] leading-relaxed text-foreground/90 [overflow-wrap:anywhere]">{recoveryKey}</code>
              <Button type="button" variant="outline" size="sm" className="phone:h-10 shrink-0 gap-1.5 h-8" onClick={() => void copyRecovery()}>
                {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
                {copied ? t("sync.action.copied") : t("sync.action.copy")}
              </Button>
            </div>
          </div>
          <label className="flex items-start gap-2.5 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-[var(--highlight)]"
              checked={recoveryConfirmed}
              onChange={(e) => setRecoveryConfirmed(e.target.checked)}
            />
            <span>{t("sync.recovery.confirmSaved")}</span>
          </label>
          <div>
            <Button type="button" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!recoveryConfirmed} onClick={finishRecovery}>
              {t("sync.action.continue")}
            </Button>
          </div>
        </Block>
      )}

      {status && flow === "ready" && (
        <>
          <Block>
            <SyncRow
              title={
                <div className="flex items-center gap-2.5" data-sync-state={syncing ? "syncing" : problem ? "problem" : "ok"}>
                  <span
                    className={cn(
                      "size-2 shrink-0 rounded-full",
                      syncing
                        ? "animate-pulse bg-highlight"
                        : problem || (cloud && billingOn && acct && !planActive)
                          ? "bg-destructive"
                          : "bg-success",
                    )}
                  />
                  <h3 className="text-[15.5px] font-semibold tracking-[-0.01em] text-foreground">
                    {cloud && billingOn && acct && !planActive ? t("sync.ready.offForAccount") : stateLabel}
                  </h3>
                </div>
              }
              description={
                <span className="inline-flex flex-wrap items-center gap-x-1.5 tabular-nums">
                  <span>{t("sync.ready.lastSync")}</span>
                  <span aria-hidden="true">·</span>
                  {status.lastSync ? (
                    <>
                      <time className="text-foreground/85" dateTime={status.lastSync}>{relative(status.lastSync)}</time>
                      <span aria-hidden="true">·</span>
                      <span>{fmtDateTime(status.lastSync)}</span>
                    </>
                  ) : (
                    <span>{t("sync.ready.never")}</span>
                  )}
                </span>
              }
              aside={
                <Button
                  type="button"
                  size="sm"
                  className="phone:h-10 gap-1.5 h-8"
                  disabled={!!busy || status.busy || (cloud && billingOn && !!acct && !planActive)}
                  onClick={() => void syncNow()}
                >
                  {syncing ? <Loader2 className="size-4 animate-spin" /> : <RefreshCw className="size-4" />}
                  {t("sync.ready.syncNow")}
                </Button>
              }
            />
            {problem && !protecting && !changingPassword && <Notice>{problem}</Notice>}
            {syncing && status.progress && <ProgressRow p={status.progress} />}
            {!syncing && status.media?.active && (
              <div className="flex flex-col gap-1.5" data-sync-media="active">
                <span className="text-sm">{t("sync.ready.mediaActive")}</span>
                {status.media.progress && <ProgressRow p={status.media.progress} label={t("sync.progress.mediaLabel")} media />}
              </div>
            )}
            {!syncing && !status.media?.active && status.media?.error && (
              <p className="text-sm text-muted-foreground" data-sync-media="error">
                {t("sync.ready.mediaError", { error: localizedStoreSafeMessage(status.media.error) })}
              </p>
            )}
          </Block>

          {cloud && acct?.signedIn && acct.me && (
            <PlanBlock
              st={acct}
              showChooser={billingOn && !planActive}
              onActive={afterPlan}
              onChanged={loadAccount}
            />
          )}

          {cloud && billingOn && acct && !planActive && !(acct.signedIn && acct.me) && (
            <Block>
              <PlanChooser st={acct} onActive={afterPlan} onRefresh={loadAccount} />
            </Block>
          )}

          {status.mode && (
            <Block>
              <SyncRow
                minWidth="15rem"
                title={
                  <span className="inline-flex items-start gap-2" data-sync-mode={status.mode}>
                    {endToEnd ? (
                      <ShieldCheck className="mt-[3px] size-4 shrink-0 text-success" />
                    ) : (
                      <Lock className="mt-[3px] size-4 shrink-0 text-muted-foreground" />
                    )}
                    <span>{endToEnd ? t("sync.ready.encryptionEndToEnd") : t("sync.ready.encryptionServerKey")}</span>
                  </span>
                }
                description={endToEnd ? t("sync.ready.encryptionEndToEndHint") : t("sync.ready.encryptionServerKeyHint")}
                aside={
                  !protecting && !changingPassword ? (
                    <div className="flex flex-wrap items-center gap-2">
                      {endToEnd && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="phone:h-10 h-8"
                          disabled={!!busy || status.busy}
                          onClick={() => {
                            setChangingPassword(true);
                            setError(null);
                          }}
                          data-change-sync-password
                        >
                          {t("sync.ready.changePassword")}
                        </Button>
                      )}
                      {cloud && (status.mode === "server" || status.passwordOptional) && (
                        <Button
                          type="button"
                          variant={endToEnd ? "ghost" : "outline"}
                          size="sm"
                          className="phone:h-10 h-8"
                          disabled={!!busy || status.busy}
                          onClick={() => {
                            if (endToEnd) return setConfirmUnprotect(true);
                            setProtecting(true);
                            setError(null);
                          }}
                        >
                          {endToEnd ? t("sync.ready.removePassword") : t("sync.ready.addPassword")}
                        </Button>
                      )}
                    </div>
                  ) : undefined
                }
              />
              {changingPassword && (
                <form
                  className="flex flex-col gap-4 border-t border-[var(--et-hairline)] pt-4"
                  data-sync-step="password"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void changePassword();
                  }}
                >
                  <StepTitle title={t("sync.ready.changePassword")} lead={t("sync.password.changeLead")} />
                  <div className="flex flex-col gap-1.5">
                    <TextInput
                      label={withRecovery ? t("sync.field.recoveryKey") : t("sync.password.currentLabel")}
                      type={withRecovery ? "text" : "password"}
                      mono={withRecovery}
                      value={currentPassword}
                      onChange={setCurrentPassword}
                      autoComplete={withRecovery ? "off" : "current-password"}
                      placeholder={withRecovery ? t("sync.field.recoveryKeyPlaceholder") : undefined}
                    />
                    <button
                      type="button"
                      className="self-start text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      onClick={() => {
                        setWithRecovery(!withRecovery);
                        setCurrentPassword("");
                        setError(null);
                      }}
                    >
                      {withRecovery ? t("sync.password.useCurrentInstead") : t("sync.unlock.forgotUseRecovery")}
                    </button>
                  </div>
                  <TextInput label={t("sync.password.newLabel")} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t("sync.password.minLengthHint")} />
                  <TextInput label={t("sync.password.confirmNewLabel")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                  {error && <Notice>{localizedStoreSafeMessage(error)}</Notice>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                      {busy === "password" && <Loader2 className="size-4 animate-spin" />}
                      {t("sync.password.changeButton")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="phone:h-10 h-8"
                      disabled={!!busy}
                      onClick={() => {
                        setChangingPassword(false);
                        setCurrentPassword("");
                        setPassword("");
                        setConfirm("");
                        setWithRecovery(false);
                        setError(null);
                      }}
                    >
                      {t("sync.action.cancel")}
                    </Button>
                  </div>
                </form>
              )}
              {protecting && (
                <form
                  className="flex flex-col gap-4 border-t border-[var(--et-hairline)] pt-4"
                  data-sync-step="protect"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void protect();
                  }}
                >
                  <StepTitle title={t("sync.ready.addPassword")} lead={t("sync.password.addLead")} />
                  <TextInput label={t("sync.field.syncPassword")} type="password" value={password} onChange={setPassword} autoComplete="new-password" hint={t("sync.password.minLengthHint")} />
                  <TextInput label={t("sync.field.confirmPassword")} type="password" value={confirm} onChange={setConfirm} autoComplete="new-password" />
                  {error && <Notice>{localizedStoreSafeMessage(error)}</Notice>}
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy}>
                      {busy === "protect" && <Loader2 className="size-4 animate-spin" />}
                      {t("sync.password.addButton")}
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="phone:h-10 h-8"
                      disabled={!!busy}
                      onClick={() => {
                        setProtecting(false);
                        setPassword("");
                        setConfirm("");
                        setError(null);
                      }}
                    >
                      {t("sync.action.cancel")}
                    </Button>
                  </div>
                </form>
              )}
            </Block>
          )}

          <Block>
            <SyncRow
              minWidth="14rem"
              title={
                status.email ? (
                  <span className="[overflow-wrap:anywhere]">{status.email}</span>
                ) : status.kind === "folder" || (status.server && status.server !== DEFAULT_SERVER) ? (
                  <span
                    className="font-mono text-[13px] font-medium [overflow-wrap:anywhere]"
                    title={status.kind === "folder" ? (isNativeApp() ? t("sync.ready.folderNativeTitle") : t("sync.ready.folderTitle")) : undefined}
                  >
                    {status.kind === "folder" ? status.folder ?? t("sync.ready.notSet") : status.server}
                  </span>
                ) : (
                  t("sync.ready.account")
                )
              }
              description={
                status.email ? (
                  <span className="inline-flex flex-wrap items-center gap-x-1.5">
                    <span>{t("sync.ready.account")}</span>
                    {(status.kind === "folder" || (status.server && status.server !== DEFAULT_SERVER)) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span
                          className="font-mono text-[12px] [overflow-wrap:anywhere]"
                          title={status.kind === "folder" ? (isNativeApp() ? t("sync.ready.folderNativeTitle") : t("sync.ready.folderTitle")) : undefined}
                        >
                          {status.kind === "folder" ? status.folder ?? t("sync.ready.notSet") : status.server}
                        </span>
                      </>
                    )}
                  </span>
                ) : status.kind === "folder" ? (
                  t("sync.ready.folder")
                ) : status.server && status.server !== DEFAULT_SERVER ? (
                  t("sync.field.server")
                ) : undefined
              }
              aside={
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="phone:h-10 gap-1.5 h-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                  disabled={!!busy || status.busy}
                  onClick={() => setConfirmOff(true)}
                >
                  <LogOut className="size-4" />
                  {t("sync.action.signOut")}
                </Button>
              }
            />
          </Block>

          <AlertDialog open={confirmUnprotect} onOpenChange={setConfirmUnprotect}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("sync.password.removeDialogTitle")}</AlertDialogTitle>
                <AlertDialogDescription>{t("sync.password.removeDialogDescription")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("sync.password.keepPassword")}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void unprotect()}>
                  {t("sync.password.removeConfirm")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>

          <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{t("sync.signOutDialog.title")}</AlertDialogTitle>
                <AlertDialogDescription>{t("sync.signOutDialog.description")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{t("sync.action.cancel")}</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={() => void signOut()}>
                  {t("sync.action.signOut")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </>
      )}
    </Section>
  );

  // An existing connection (including a folder without an Etude account) always
  // keeps its real status, errors, and unlock/recovery controls in view.
  const local = status && !status.configured && !acctSignedIn;
  const needsSignIn = viaAccountSignin && status?.configured;
  const accountPanel = <AccountSection key="account" />;
  return (
    <div className="flex scroll-mt-24 flex-col gap-4" id="sync">
      {direct && !recoveryKey && (
        <div>
          <button type="button" className="settings-back-home" onClick={() => navigate("/start")}>
            <ChevronLeft className="size-4" /> {t("settings.page.backHome")}
          </button>
        </div>
      )}
      {local ? (
        <div>
          <p className="settings-sync-local">{t(isLocal() && !isNativeApp() ? "settings.page.savedBrowser" : "settings.page.savedDevice")}</p>
          <button type="button" data-settings-title className="settings-sync-toggle" aria-expanded={showAccount} onClick={() => setShowAccount(!showAccount)}>
            <ChevronRight className="size-4 shrink-0" /> {t("settings.page.syncAcross")}
          </button>
          {showAccount && <div className="pb-4">{accountPanel}</div>}
          <button type="button" data-settings-title className="settings-sync-toggle" aria-expanded={otherEmail} disabled={!!busy} onClick={() => {
            setOtherEmail(!otherEmail);
            setAdvanced(true);
            setError(null);
          }}>
            <ChevronRight className="size-4 shrink-0" /> {t("settings.page.otherSync")}
          </button>
          {otherEmail && syncPanel}
        </div>
      ) : (
        <>
          {needsSignIn && accountPanel}
          {syncPanel}
          {!needsSignIn && (status || loadError) && accountPanel}
        </>
      )}
    </div>
  );
}

type Flow = "email" | "loading" | "plan" | "password" | "recovery" | "ready";
const STEP_LABEL_KEYS: Partial<Record<Flow, string>> = { email: "sync.step.email", plan: "sync.step.plan", password: "sync.step.password" };

function StepBar({ steps, current, passwordLabel }: { steps: Flow[]; current: Flow; passwordLabel: string }) {
  const { t } = useI18n();
  const at = Math.max(0, steps.indexOf(current));
  // One pill per step across the card: green where you are, a softer green for the steps behind you, a visible track ahead.
  return (
    <ol className="-mb-1 flex gap-1.5" aria-label={t("sync.step.ariaLabel")} data-sync-steps={steps.join(",")}>
      {steps.map((s, i) => (
        <li key={s} className="flex min-w-0 flex-1 flex-col gap-2" aria-current={i === at ? "step" : undefined}>
          <span className={cn("h-1.5 rounded-full transition-colors duration-300", i === at ? "bg-highlight" : i < at ? "bg-highlight/40" : "bg-foreground/15")} />
          <span className={cn("truncate text-[12px] font-medium", i === at ? "text-foreground" : i < at ? "text-muted-foreground" : "text-muted-foreground/70")}>
            {s === "password" ? passwordLabel : STEP_LABEL_KEYS[s] ? t(STEP_LABEL_KEYS[s]!) : undefined}
          </span>
        </li>
      ))}
    </ol>
  );
}

/** Header row inside a Sync block that wraps cleanly based on the card's own width (including split-pane tablet), never crushing text beside a wide button. */
function SyncRow({
  title,
  description,
  aside,
  minWidth = "13rem",
}: {
  title?: ReactNode;
  description?: ReactNode;
  aside?: ReactNode;
  minWidth?: string;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3">
      <div className="flex-1" style={{ minWidth: `min(100%, ${minWidth})` }}>
        {title && <div data-settings-title className="text-[14.5px] font-semibold text-foreground">{title}</div>}
        {description && <div className="mt-[3px] text-[13px] leading-[1.45] text-pretty text-muted-foreground">{description}</div>}
      </div>
      {aside && <div className="shrink-0">{aside}</div>}
    </div>
  );
}

function StepTitle({ title, lead }: { title: ReactNode; lead?: ReactNode }) {
  return (
    <div>
      <h3 className="text-[15px] font-semibold">{title}</h3>
      {lead && <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{lead}</p>}
    </div>
  );
}

const REASON_KEYS: Record<string, string> = {
  billing_off: "sync.reason.billingOff",
  active: "sync.reason.active",
  canceled_until_end: "sync.reason.canceledUntilEnd",
  grace: "sync.reason.grace",
  past_due: "sync.reason.pastDue",
  expired: "sync.reason.ended",
  revoked: "sync.reason.ended",
  none: "sync.reason.none",
};
// The store apps say what the account has, never how to pay for it.
const NATIVE_REASON_KEYS: Record<string, string> = {
  none: "sync.reason.nativeNone",
  past_due: "sync.reason.nativePastDue",
  grace: "sync.reason.nativeGrace",
};

const TIER_LABEL_KEYS: Record<string, string> = {
  free: "sync.tier.free",
  basic: "sync.tier.basic",
  plus: "sync.tier.plus",
  max: "sync.tier.max",
};

const FALLBACK_TIERS: { id: SyncTier; quotaGb: number; quotaBytes: number; monthlyCredits: number; monthlyCents: number; yearlyCents: number }[] = [
  { id: "basic", quotaGb: 2, quotaBytes: 2 * 1024 ** 3, monthlyCredits: 5_000, monthlyCents: 500, yearlyCents: 4000 },
  { id: "plus", quotaGb: 20, quotaBytes: 20 * 1024 ** 3, monthlyCredits: 20_000, monthlyCents: 1000, yearlyCents: 8000 },
  { id: "max", quotaGb: 100, quotaBytes: 100 * 1024 ** 3, monthlyCredits: 60_000, monthlyCents: 2000, yearlyCents: 16000 },
];

function tiersFrom(st: AccountStatus, t: (key: string, params?: Record<string, string | number>) => string) {
  const fromServer = st.offering?.catalog?.plans?.filter((p): p is typeof p & { id: SyncTier } => p.id === "basic" || p.id === "plus" || p.id === "max");
  if (!fromServer?.length) {
    return FALLBACK_TIERS.map((p) => ({
      id: p.id,
      name: t(TIER_LABEL_KEYS[p.id]),
      quotaLabel: t("sync.size.gb", { value: fmtNumber(p.quotaGb) }),
      quotaBytes: p.quotaBytes,
      monthlyCredits: p.monthlyCredits,
      monthlyCents: p.monthlyCents,
      yearlyCents: p.yearlyCents,
    }));
  }
  return fromServer.map((p) => ({
    id: p.id,
    name: TIER_LABEL_KEYS[p.id] ? t(TIER_LABEL_KEYS[p.id]) : p.name,
    quotaLabel: t("sync.size.gb", { value: fmtNumber(Math.round(p.quotaBytes / 1024 ** 3)) }),
    quotaBytes: p.quotaBytes,
    monthlyCredits: p.monthlyCredits,
    monthlyCents: p.webPrice.monthly,
    yearlyCents: p.webPrice.yearly,
  }));
}

/** Plan, storage and AI credits, as a grouped block of the Sync card. */
function PlanBlock({
  st,
  showChooser,
  onActive,
  onChanged,
}: {
  st: AccountStatus;
  showChooser: boolean;
  onActive(): void;
  onChanged(): Promise<void>;
}) {
  const { t } = useI18n();
  const [buyingPack, setBuyingPack] = useState<CreditPackId | null>(null);
  const [openingPortal, setOpeningPortal] = useState(false);
  const [choosing, setChoosing] = useState(false);
  const b = st.billing;
  const active = !!st.me?.sync.active;
  const reason = st.me?.sync.reason ?? "none";
  const planId = st.vault?.plan ?? st.billing?.plan ?? st.me?.sync.plan ?? (active ? "basic" : "free");
  const tierName = TIER_LABEL_KEYS[planId] ? t(TIER_LABEL_KEYS[planId]) : planId;
  const quota = st.vault?.quotaBytes ?? st.billing?.quotaBytes ?? st.me?.sync.quotaBytes ?? st.offering?.quotaBytes ?? 2 * 1024 ** 3;
  // The server only reports storage while Sync is active; without it there's no number to show.
  const used = st.vault ? st.vault.usedBytes : null;
  const pct = used == null ? 0 : Math.min(100, (used / quota) * 100);
  const warning80 = !!st.vault?.warning80 || (used != null && quota > 0 && used / quota >= 0.8);
  const wallet = st.ai?.wallet ?? st.me?.ai ?? null;
  const purchases = canShowPurchases();
  const canPortal = !!st.offering?.billing && purchases && hasWebPortal(b);
  const appStore = !!st.offering?.billing && !purchases && canBuyInApp() && !!inAppProductIds(st.offering).length;
  const storePacks = inAppCreditPackIds(st.offering);
  const when = b?.expires
    ? reason === "active"
      ? t("sync.plan.renewsOn", { date: date(b.expires) })
      : reason === "canceled_until_end"
        ? t("sync.plan.endsOn", { date: date(b.expires) })
        : reason === "grace"
          ? t("sync.plan.syncingUntil", { date: date(b.graceUntil) })
          : reason === "expired" || reason === "revoked"
            ? date(b.expires)
            : ""
    : "";
  const webPacks = st.offering?.catalog?.creditPacks ?? [
    { id: "pack_10k" as const, name: "10,000 credits", credits: 10_000, webPrice: 500, storePrice: 699 },
    { id: "pack_50k" as const, name: "50,000 credits", credits: 50_000, webPrice: 2000, storePrice: 2499 },
  ];
  const openPortal = async () => {
    setOpeningPortal(true);
    try {
      await openOutsideAsync(async () => (await account.portal()).url);
      const onReturn = () => {
        window.removeEventListener("focus", onReturn);
        void onChanged();
      };
      window.addEventListener("focus", onReturn);
    } catch (e) {
      toast.error(t("sync.error.openBillingPortal"), { description: errorMessage(e) });
    } finally {
      setOpeningPortal(false);
    }
  };
  const buyWebPack = async (pack: CreditPackId) => {
    setBuyingPack(pack);
    try {
      await openOutsideAsync(async () => (await account.creditsCheckout(pack)).url);
    } catch (e) {
      toast.error(t("sync.error.openCreditCheckout"), { description: errorMessage(e) });
    } finally {
      setBuyingPack(null);
    }
  };
  const reasonText = !purchases && NATIVE_REASON_KEYS[reason] ? t(NATIVE_REASON_KEYS[reason]) : REASON_KEYS[reason] ? t(REASON_KEYS[reason]) : reason;
  const storeNote = purchases && active && storeManageNote(b) ? localizedStoreSource(b, t) : null;

  const planAction =
    appStore && active && b?.source === storeSource() ? (
      <div className="flex flex-wrap items-center gap-2">
        <ChangeStorePlan st={st} onChanged={onChanged} />
      </div>
    ) : canPortal ? (
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="phone:h-10 gap-1.5 h-8"
        disabled={openingPortal}
        onClick={() => void openPortal()}
      >
        {openingPortal ? <Loader2 className="size-3.5 animate-spin" /> : <ExternalLink className="size-3.5" />}
        {openingPortal ? t("sync.plan.opening") : t("sync.plan.changeOrManage")}
      </Button>
    ) : !canPortal && purchases && active && !!st.offering?.billing && !storeManageNote(b) ? (
      <>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="phone:h-10 h-8"
          onClick={() => setChoosing(true)}
          data-change-plan
        >
          {t("sync.plan.changePlan")}
        </Button>
        <Dialog open={choosing} onOpenChange={setChoosing}>
          <DialogContent className="sm:max-w-2xl">
            <DialogHeader>
              <DialogTitle>{t("sync.plan.changePlan")}</DialogTitle>
              <DialogDescription>{t("sync.plan.changeUnbilledDescription")}</DialogDescription>
            </DialogHeader>
            <PlanChooser
              st={st}
              onActive={() => {
                setChoosing(false);
                void onChanged();
              }}
              onRefresh={onChanged}
            />
          </DialogContent>
        </Dialog>
      </>
    ) : undefined;

  return (
    <Block>
      <SyncRow
        title={
          <div className="flex flex-wrap items-center gap-2" data-plan-state={reason}>
            <span>{active && reason !== "billing_off" ? tierName : t("sync.ready.plan")}</span>
            <span
              className={cn(
                "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold tracking-[0.01em]",
                active ? "bg-success/12 text-success" : "bg-foreground/8 text-muted-foreground",
              )}
            >
              {reasonText}
            </span>
          </div>
        }
        description={
          when || storeNote ? (
            <>
              {when && <span>{when}</span>}
              {storeNote && (
                <span className={cn("block", when && "mt-0.5")} data-store-source={b!.source}>
                  {storeNote}
                </span>
              )}
            </>
          ) : undefined
        }
        aside={planAction}
      />
      <div className="flex flex-col gap-4">
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
            <span className="text-[13px] font-medium text-muted-foreground">{t("sync.ready.storage")}</span>
            {used == null ? (
              <span className="text-[13px] text-muted-foreground" data-storage="unknown">
                — <span className="text-xs">· {localizedStorageNote(st, active, t)}</span>
              </span>
            ) : (
              <span className="text-[13px] font-medium tabular-nums text-foreground">
                {t("sync.storage.usedOfQuota", { used: bytes(used), quota: bytes(quota) })}
              </span>
            )}
          </div>
          {used != null && (
            <>
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10"
                role="meter"
                aria-valuemin={0}
                aria-valuemax={quota}
                aria-valuenow={used}
                aria-label={t("sync.storage.meterAria")}
              >
                <div
                  className={cn("h-full rounded-full transition-[width] duration-500 ease-out", warning80 ? "bg-warning" : "bg-highlight")}
                  style={{ width: `${Math.max(pct, used ? 1.5 : 0)}%` }}
                />
              </div>
              {warning80 && (
                <span className="text-xs text-warning">
                  {pct >= 100 ? t("sync.storage.fullWarning") : t("sync.storage.nearFullWarning")}
                </span>
              )}
            </>
          )}
        </div>

        {wallet && (
          <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
              <span className="text-[13px] font-medium text-muted-foreground">{t("sync.ready.aiCredits")}</span>
              <span className="text-[13px] font-semibold tabular-nums text-foreground">
                {t("sync.credits.left", { n: fmtNumber(wallet.totalRemaining ?? 0) })}
              </span>
            </div>
            {walletQuota(wallet) > 0 && (
              <div
                className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/10"
                role="meter"
                aria-label={t("sync.credits.meterAria")}
                aria-valuemin={0}
                aria-valuemax={walletQuota(wallet)}
                aria-valuenow={wallet.monthlyRemaining ?? 0}
              >
                <div
                  className={cn("h-full rounded-full transition-[width] duration-500 ease-out", walletWarning80(wallet) ? "bg-warning" : "bg-highlight")}
                  style={{ width: `${Math.min(100, ((wallet.monthlyRemaining ?? 0) / walletQuota(wallet)) * 100)}%` }}
                />
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs tabular-nums text-muted-foreground">
                  {(wallet.purchasedBalance ?? 0) > 0
                    ? t("sync.credits.breakdownWithPrepaid", {
                        remaining: fmtNumber(wallet.monthlyRemaining ?? 0),
                        total: fmtNumber(walletQuota(wallet)),
                        prepaid: fmtNumber(wallet.purchasedBalance ?? 0),
                      })
                    : t("sync.credits.breakdown", {
                        remaining: fmtNumber(wallet.monthlyRemaining ?? 0),
                        total: fmtNumber(walletQuota(wallet)),
                      })}
                </span>
                {walletWarning80(wallet) && (
                  <span className="text-xs text-warning">{t("sync.credits.nearFullWarning")}</span>
                )}
              </div>
              {purchases && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {webPacks.map((p) => (
                    <Button
                      key={p.id}
                      variant="outline"
                      size="xs"
                      className="tabular-nums"
                      disabled={buyingPack !== null}
                      onClick={() => void buyWebPack(p.id)}
                    >
                      {buyingPack === p.id ? <Loader2 className="size-3 animate-spin" /> : null}
                      {t("sync.credits.packButton", { credits: fmtNumber(p.credits), price: fmtUsd(p.webPrice / 100, 0) })}
                    </Button>
                  ))}
                </div>
              )}
            </div>
            {!purchases && canBuyInApp() && storePacks.length > 0 && (
              <AppStoreCreditPacks packs={storePacks} onBought={() => void window.dispatchEvent(new Event(ACCOUNT_EVENT))} />
            )}
          </div>
        )}
      </div>

      {showChooser && <PlanChooser st={st} onActive={onActive} onRefresh={onChanged} />}
    </Block>
  );
}

/** In the store apps, for a subscription from this store: Change plan opens the plans page; the rest is the store's own sheet. */
function ChangeStorePlan({ st, onChanged }: { st: AccountStatus; onChanged(): Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const plan = st.vault?.plan ?? st.billing?.plan ?? st.me?.sync.plan;
  const current: SyncTier = plan === "plus" || plan === "max" ? plan : "basic";
  return (
    <>
      <Button size="sm" className={cn("phone:h-10 h-8", BRAND_BUTTON)} onClick={() => setOpen(true)} data-change-plan>
        {t("sync.plan.changePlan")}
      </Button>
      <AppStoreManage onChanged={onChanged} />
      <SyncPlansPage open={open} onOpenChange={setOpen} offering={st.offering} tiers={tiersFrom(st, t)} current={current} suggested={current} onActive={onChanged} />
    </>
  );
}

/** In the store apps, before Sync: what it is and one button; the plans are on their own page. */
function StorePlansEntry({ st, tiers, suggested, onActive }: { st: AccountStatus; tiers: ReturnType<typeof tiersFrom>; suggested: SyncTier; onActive(): void }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const tierList = tiers.map((item) => t("sync.plan.storeEntryTier", { name: item.name, quota: item.quotaLabel })).join(", ");
  return (
    <div className="flex flex-col gap-3" data-store-plans>
      <p className="text-sm text-muted-foreground">
        {t("sync.plan.storeEntryDescription", { tiers: tierList })}
      </p>
      <div>
        <Button className={cn("h-[52px] rounded-full px-7 text-base font-semibold", BRAND_BUTTON)} onClick={() => setOpen(true)} data-see-plans>
          {t("sync.plan.seePlans")}
        </Button>
      </div>
      <SyncPlansPage open={open} onOpenChange={setOpen} offering={st.offering} tiers={tiers} current={null} suggested={suggested} onActive={onActive} />
    </div>
  );
}

/**
 * Buying Sync: on the desktop and the web, the two plans and a checkout on etude.study that this card
 * waits for; in the store apps, the App Store or Google Play plans; anywhere else, just that it isn't on.
 */
function PlanChooser({ st, onActive, onRefresh }: { st: AccountStatus; onActive(): void; onRefresh(): Promise<void> }) {
  const { t } = useI18n();
  const tiers = tiersFrom(st, t);
  const usedBytes = st.vault ? st.vault.usedBytes : null;
  const suggestedTier: SyncTier = usedBytes != null && usedBytes > 20 * 1024 ** 3 ? "max" : usedBytes != null && usedBytes > 2 * 1024 ** 3 ? "plus" : "basic";
  const [tier, setTier] = useState<SyncTier>(suggestedTier);
  const [plan, setPlan] = useState<"monthly" | "yearly">("yearly");
  const [waiting, setWaiting] = useState(false);
  const [checkoutUrl, setCheckoutUrl] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const purchases = canShowPurchases();
  const storeIds = inAppProductIds(st.offering);
  const appStore = !purchases && canBuyInApp() && !!storeIds.length;

  useEffect(() => {
    if (!appStore) return;
    const h = () => void onRefresh();
    window.addEventListener(STOREKIT_EVENT, h);
    return () => window.removeEventListener(STOREKIT_EVENT, h);
  }, [appStore, onRefresh]);

  // While the checkout is open in the browser, look for the subscription every few seconds and on return.
  useEffect(() => {
    if (!waiting) return;
    let alive = true;
    let inFlight = false;
    const check = async () => {
      if (!alive || inFlight) return;
      inFlight = true;
      try {
        const a = await account.status().catch(() => null);
        if (!alive) return;
        if (a?.me?.sync.active) {
          alive = false;
          setWaiting(false);
          toast.success(translate("sync.plan.toastActive"));
          onActive();
        }
      } finally {
        inFlight = false;
      }
    };
    const timer = window.setInterval(() => void check(), 3000);
    window.addEventListener("focus", check);
    return () => {
      alive = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [waiting, onActive]);

  if (appStore) return <StorePlansEntry st={st} tiers={tiers} suggested={suggestedTier} onActive={onActive} />;
  if (!purchases)
    return (
      <div className="flex flex-col gap-3">
        <p className="text-sm text-muted-foreground">{t("error.noSubscription")}</p>
        <div>
          <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => void onRefresh()}>{t("sync.plan.checkAgain")}</Button>
        </div>
      </div>
    );

  if (waiting)
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-highlight/30 bg-highlight/5 p-4" data-sync-step="waiting">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="size-4 animate-spin text-highlight" />
          <span>{blocked ? t("sync.plan.checkoutBlocked") : t("sync.plan.checkoutWaiting")}</span>
        </div>
        {note && <p className="text-xs text-muted-foreground">{note}</p>}
        <div className="flex flex-wrap items-center gap-2">
          {checkoutUrl && (
            <Button
              variant={blocked ? "default" : "outline"}
              size="sm"
              className="phone:h-10 gap-1.5 h-8"
              asChild
            >
              <a href={checkoutUrl} target="_blank" rel="noopener noreferrer" data-checkout-link>
                <ExternalLink className="size-4" /> {t("sync.plan.openCheckout")}
              </a>
            </Button>
          )}
          <Button
            variant={blocked ? "outline" : "default"}
            size="sm"
            className="phone:h-10 h-8"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              const a = await account.status().catch(() => null);
              setBusy(false);
              if (a?.me?.sync.active) {
                setWaiting(false);
                onActive();
              } else setNote(t("sync.plan.notActiveYet"));
            }}
          >
            {busy && <Loader2 className="size-4 animate-spin" />} {t("sync.plan.ivePaid")}
          </Button>
          <Button variant="ghost" size="sm" className="phone:h-10 h-8" onClick={() => (setWaiting(false), setBlocked(false))}>{t("sync.plan.backToPlans")}</Button>
        </div>
      </div>
    );

  const priceLabel = (cents: number) => fmtUsd(cents / 100, cents % 100 === 0 ? 0 : 2);
  return (
    <div className="flex flex-col gap-4">
      <div className="inline-flex self-start rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] p-0.5 text-xs" role="radiogroup" aria-label={t("sync.plan.billingIntervalAria")}>
        {(["yearly", "monthly"] as const).map((interval) => (
          <button
            key={interval}
            type="button"
            role="radio"
            aria-checked={plan === interval}
            data-plan-option={interval}
            onClick={() => setPlan(interval)}
            className={cn(
              "rounded-full px-3.5 py-1.5 font-medium transition-colors",
              plan === interval ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {interval === "yearly" ? t("sync.plan.yearlySave") : t("sync.plans.period.monthly")}
          </button>
        ))}
      </div>
      <div role="radiogroup" aria-label={t("sync.plan.syncTierAria")} className="grid gap-2.5 sm:grid-cols-3">
        {tiers.map((item) => {
          const priceCents = plan === "yearly" ? item.yearlyCents : item.monthlyCents;
          const perMonth = plan === "yearly" ? t("sync.plan.perMonthApprox", { price: fmtUsd(item.yearlyCents / 1200, 2) }) : t("sync.plan.cancelAnytime");
          return (
            <button
              key={item.id}
              type="button"
              role="radio"
              aria-checked={tier === item.id}
              data-tier-option={item.id}
              onClick={() => setTier(item.id)}
              className={cn(
                "flex flex-col items-start gap-1 rounded-[20px] border bg-[var(--et-tile-bg)] px-4 py-3.5 text-left transition-colors",
                tier === item.id ? "border-primary bg-primary/8 ring-1 ring-primary" : "border-[var(--et-tile-border)] hover:border-foreground/22",
              )}
            >
              <span className="flex w-full items-center gap-1.5">
                <span className="text-sm font-semibold">{item.name}</span>
                {usedBytes != null && usedBytes > 0 && suggestedTier === item.id && <span className="rounded bg-highlight/15 px-1.5 py-0.5 text-[10px] font-medium text-highlight">{t("sync.plan.fitsCollection")}</span>}
                {tier === item.id && <Check className="ml-auto size-4 text-highlight" />}
              </span>
              <span className="flex items-baseline gap-1">
                <span className="text-lg font-semibold tabular-nums">{priceLabel(priceCents)}</span>
                <span className="text-xs text-muted-foreground">{plan === "yearly" ? t("sync.plans.perYear") : t("sync.plans.perMonth")}</span>
              </span>
              <span className="text-xs text-foreground/85">{t("sync.plan.tierSummary", { quota: item.quotaLabel, credits: fmtNumber(item.monthlyCredits) })}</span>
              <span className="text-[11px] text-muted-foreground">{perMonth}</span>
            </button>
          );
        })}
      </div>
      <div className="flex flex-col gap-2">
        <div>
          <Button
            size="sm"
            className="phone:h-10 gap-1.5 h-8"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const { url, opened } = await openOutsideAsync(async () => (await account.checkout(plan, tier)).url);
                setCheckoutUrl(url);
                setBlocked(!opened);
                setNote(null);
                setWaiting(true);
              } catch (e) {
                toast.error(t("sync.error.openCheckout"), { description: errorMessage(e) });
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />} {t("sync.plan.continueToCheckout")}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">{t("sync.plan.checkoutProviderNote")}</p>
      </div>
    </div>
  );
}

/** What each step is doing, naming what it moves. The media task's steps say "media files". */
const PHRASE_KEYS: Record<"collection" | "media", Partial<Record<SyncProgress["step"], string>>> = {
  collection: {
    snapshot: "sync.progress.collection.snapshot",
    download: "sync.progress.collection.download",
    types: "sync.progress.collection.types",
    upload: "sync.progress.collection.upload",
    apply: "sync.progress.collection.apply",
  },
  media: {
    check: "sync.progress.media.check",
    download: "sync.progress.media.download",
    upload: "sync.progress.media.upload",
  },
};

function ProgressRow({ p, label, media = false }: { p: SyncProgress; label?: string; media?: boolean }) {
  const { t } = useI18n();
  const phraseKey = PHRASE_KEYS[media ? "media" : "collection"][p.step] ?? PHRASE_KEYS.collection[p.step];
  const phrase = phraseKey ? t(phraseKey) : p.step;
  const transfer = p.step === "snapshot" || p.step === "download" || p.step === "types" || p.step === "upload";
  // The download total is the server's estimate, so it never claims 100% before the step ends.
  const pct = p.total ? Math.min(p.step === "download" ? 99 : 100, Math.floor((p.done / p.total) * 100)) : null;
  const detail = p.step === "check"
    ? t("sync.progress.filesCount", { count: p.total ?? 0, done: fmtNumber(p.done), total: fmtNumber(p.total ?? 0) })
    : transfer
      ? p.total
        ? t(p.step === "download" ? "sync.progress.bytesOfAbout" : "sync.progress.bytesOf", { done: bytes(p.done), total: bytes(p.total) })
        : bytes(p.done)
      : "";
  const rate = transfer && p.rate > 0 ? t(p.step === "upload" ? "sync.progress.rateUpload" : "sync.progress.rateDownload", { speed: bytes(p.rate) }) : "";
  return (
    <div className="flex flex-col gap-1.5" data-sync-progress={p.step}>
      <div className="h-1.5 w-full max-w-72 overflow-hidden rounded-full bg-muted" role="progressbar" aria-label={label ?? t("sync.progress.defaultLabel")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct ?? undefined}>
        <div className={cn("h-full rounded-full bg-highlight transition-[width] duration-700", pct === null && "w-1/3 animate-pulse")} style={pct === null ? undefined : { width: `${Math.max(pct, 1.5)}%` }} />
      </div>
      {/* Two lines that never wrap, the second kept even when empty, so the box keeps its height as the numbers change. */}
      <span className="flex min-w-0 gap-1 text-muted-foreground">
        <span className="truncate" title={phrase}>{phrase}</span>
        {pct !== null && <span className="shrink-0 tabular-nums">{fmtFixedPercent(pct / 100, 0)}</span>}
      </span>
      <span className="truncate tabular-nums text-muted-foreground">{[detail, rate].filter(Boolean).join(" · ") || "\u00a0"}</span>
    </div>
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 px-3.5 py-3 text-sm">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1 break-words text-destructive">{children}</div>
    </div>
  );
}

function TextInput({ label, hint, error, value, onChange, type = "text", placeholder, autoComplete, inputMode, mono, action }: {
  label: string;
  hint?: ReactNode;
  error?: string;
  value: string;
  onChange(v: string): void;
  type?: "text" | "email" | "password";
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "email" | "numeric";
  mono?: boolean;
  /** Beside the field, like a Choose… button. */
  action?: ReactNode;
}) {
  const id = useId();
  const input = (
    <Input
      id={id}
      type={type}
      value={value}
      placeholder={placeholder}
      autoComplete={autoComplete}
      inputMode={inputMode}
      autoCapitalize="none"
      spellCheck={false}
      aria-invalid={!!error}
      className={cn("phone:h-10 h-9", mono && "font-mono text-[13px] md:text-[13px]", action && "min-w-0 flex-1")}
      onChange={(e) => onChange(e.target.value)}
    />
  );
  return (
    <Field label={label} hint={hint} error={error} htmlFor={id}>
      {action ? (
        <div className="flex gap-2">
          {input}
          {action}
        </div>
      ) : (
        input
      )}
    </Field>
  );
}

/** The system's folder picker, in the desktop app only. */
export function ChooseFolder({ onPick, className }: { onPick(folder: string): void; className?: string }) {
  const { t } = useI18n();
  const app = desktopApp();
  if (!app) return null;
  return (
    <Button
      type="button"
      variant="outline"
      className={cn("phone:h-10 shrink-0 h-9", className)}
      onClick={async () => {
        const folder = await app.pickFolder();
        if (folder) onPick(folder);
      }}
    >
      {t("sync.action.chooseFolder")}
    </Button>
  );
}
