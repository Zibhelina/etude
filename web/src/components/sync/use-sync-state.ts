import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { fmtNumber, localizedStoreSafeMessage, t as translate, translateApiError, useI18n } from "@/lib/i18n";
import { REVEAL_EVENT } from "@/components/settings-ui";
import { jsonFetch } from "@/lib/http";
import { shareStatus } from "@/lib/sync";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { account, AccountApiError, type AccountStatus } from "@/lib/account";
import { DEFAULT_SERVER, syncStage, syncFlow, type Flow, type SyncStatus } from "./flow.ts";

type UnlockResponse = { recoveryKey?: string; status: SyncStatus };

export const errorMessage = (e: unknown) => {
  if (!(e instanceof Error)) return translate("sync.error.requestFailed");
  const code = (e as { code?: string }).code;
  return translateApiError(localizedStoreSafeMessage(e.message, code), code);
};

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

export function useSyncState(direct: boolean, subscribe: (refresh: () => void) => () => void) {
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

  const accountRead = useRef(0);
  const loadAccount = useCallback(async () => {
    const read = ++accountRead.current;
    const a = await account.status().catch(() => null);
    if (read !== accountRead.current) return;
    setAcct(a);
    setAcctLoaded(true);
  }, []);

  useEffect(() => {
    void load();
    void loadAccount();
    // Signing in to the Etude account also signs Sync in when both use the same server.
    const h = () => {
      void load(true);
      const read = ++accountRead.current;
      account.status().then((a) => {
        if (read !== accountRead.current) return;
        setAcct(a);
        setAcctLoaded(true);
        // Not set up yet and not edited by hand: follow the account's server.
        setServer((cur) => (cur === DEFAULT_SERVER || cur === suggested.current ? (suggested.current = a.server) : cur));
      }).catch(() => {
        if (read !== accountRead.current) return;
        setAcct(null);
        setAcctLoaded(true);
      });
    };
    return subscribe(h);
  }, [load, loadAccount, subscribe]);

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
  const statusInFlight = useRef(false);
  useVisibleInterval(() => {
    if (statusInFlight.current) return;
    statusInFlight.current = true;
    void load(true).finally(() => {
      statusInFlight.current = false;
    });
  }, 1000, !!status?.busy || mediaActive || started || busy === "now");

  // Storage used changes with each sync.
  useEffect(() => {
    if (status?.lastSync) void loadAccount();
  }, [status?.lastSync, loadAccount]);

  // Keep "3m ago" current while the page is open.
  const [, setTick] = useState(0);
  useVisibleInterval(() => setTick((n) => n + 1), 30_000);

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

  const secondFactor = async (input: Record<string, string>) =>
    signedIn(await callSync<SyncStatus>("POST", "/api/sync/second-factor", input));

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

  const stage = syncStage(status, { choosing, hasRecoveryKey: !!recoveryKey, reauth: !!reauth, codeSent });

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
  const flow = syncFlow(stage, { waitingForAccount, needsPlan });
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

  return {
    status, acct, loading, loadError, setError, busy, recoveryKey, otherEmail, setOtherEmail,
    setAdvanced, choosing, chooseDestination, showAccount, setShowAccount, load, loadAccount, signOut, newVault,
    serverVault, endToEnd, changing, acctSignedIn, waitingForAccountOnEmail, viaAccountSignin,
    viaSignedInAccount, billingOn, planActive, cloud, flow, folderSetup, afterPlan, steps,
    account: {
      acct, setError, busy, reauth, setReauth, server, setServer, folder, setFolder, email, setEmail, code,
      setCode, setCodeSent, second, setSecond, otherEmail, setOtherEmail, advanced, setAdvanced, switching,
      setSwitching, choosing, signin, verify, secondFactor, startWithAccount, start, signOut, stage,
      serverVault, changing, acctSignedIn, waitingForAccountOnEmail, viaAccountSignin, viaSignedInAccount,
      problem, flow,
    },
    recovery: {
      setError, busy, password, setPassword, confirm, setConfirm, useRecovery, setUseRecovery,
      recoveryInput, setRecoveryInput, recoveryKey, recoveryConfirmed, setRecoveryConfirmed, copied,
      setWithPassword, unlock, signOut, copyRecovery, finishRecovery, newVault, serverVault, noPasswordStart,
      problem, flow,
    },
    ready: {
      acct, error, setError, busy, password, setPassword, confirm, setConfirm, confirmOff, setConfirmOff,
      protecting, setProtecting, changingPassword, setChangingPassword, currentPassword, setCurrentPassword,
      withRecovery, setWithRecovery, confirmUnprotect, setConfirmUnprotect, protect, changePassword, unprotect,
      syncNow, signOut, endToEnd, syncing, problem, stateLabel, billingOn, planActive, cloud,
    },
  };
}

export type SyncState = ReturnType<typeof useSyncState>;
