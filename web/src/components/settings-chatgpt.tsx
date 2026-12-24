// ChatGPT plan sign-in: start the OAuth flow, poll until the callback lands, show the account.
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, Loader2, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { chatGptSignInHere, inNativeShell } from "@/lib/native";
import { canShowPurchases } from "@/lib/platform";
import { t as translate, useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { cn } from "@/lib/utils";
import { Block, CopyValue, Field, NumberField, translateSettingsError } from "@/components/settings-ui";
import { CHATGPT_DEFAULT_MODEL, type ChatGptProvider } from "@/components/settings-model";
import { useAiConsent } from "@/components/ai-consent";

/** True when an error string from Ask or AI grading means the user's ChatGPT sign-in expired or needs renewing. */
export function isChatGptReauthError(message: string | null | undefined): boolean {
  if (!message) return false;
  return /your chatgpt sign-in (?:expired|has expired|is no longer valid)|not signed in to chatgpt|chatgpt (?:couldn't validate|rejected) this sign-in|sign in again with `etude settings chatgpt login`/i.test(
    message,
  );
}

export interface ChatGptStatus {
  signedIn: boolean;
  email: string | null;
  plan: "enabled" | "disabled" | "none";
  planType: string | null;
  expiresAt: string | null;
  needsReauth: boolean;
  usageUrl: string;
  hostId: string | null;
  models: { slug: string; displayName: string }[];
  login: { state: "pending"; url: string } | { state: "error"; error: string } | null;
}

interface LoginReply {
  pending?: boolean;
  url?: string;
  remote?: boolean;
  message?: string;
  cli?: string;
  /** The phone apps open their own sign-in sheet. */
  opened?: boolean;
}

const sec = (ms: number | undefined) => (ms == null ? undefined : ms / 1000);
const ms = (s: number) => (Number.isNaN(s) ? NaN : Math.round(s * 1000));

/** The sign-in flow on its own, shared by Settings and first-run setup. */
export function useChatGptSignIn() {
  const [status, setStatus] = useState<ChatGptStatus | null>(null);
  const [busy, setBusy] = useState<"login" | "logout" | "cancel" | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [remote, setRemote] = useState<{ message: string; cli: string } | null>(null);
  const [waitingUrl, setWaitingUrl] = useState<string | null>(null);
  const wasSignedIn = useRef(false);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const lastRead = useRef(0);
  const refresh = useCallback(async () => {
    const read = ++lastRead.current;
    try {
      const s = (await api.chatgptStatus()) as ChatGptStatus;
      if (!mounted.current || read !== lastRead.current) return null;
      setStatus(s);
      if (s.login?.state === "pending") setWaitingUrl(s.login.url);
      else if (s.signedIn || s.login === null) setWaitingUrl(null);
      if (s.signedIn && !wasSignedIn.current) {
        wasSignedIn.current = true;
        try {
          if (!localStorage.getItem("etude.chatgpt.welcomed")) {
            localStorage.setItem("etude.chatgpt.welcomed", "1");
            toast.success(translate("settings.ai.chatgpt.welcomedTitle"), { description: translate("settings.ai.chatgpt.welcomedDescription") });
          }
        } catch {
          // Private mode or a blocked storage API: skip the one-time confirmation.
        }
      }
      if (!s.signedIn) wasSignedIn.current = false;
      return s;
    } catch (e) {
      if (mounted.current && read === lastRead.current) setFailure((e as Error).message);
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // While a sign-in is open, follow its status until the credentials land or it errors.
  const pending = !!waitingUrl || status?.login?.state === "pending";
  const following = useRef(pending);
  following.current = pending;
  const inFlight = useRef(false);
  useVisibleInterval(() => {
    if (inFlight.current) return;
    inFlight.current = true;
    void refresh().then((s) => {
      if (!s || !following.current) return;
      if (s.signedIn) setWaitingUrl(null);
      else if (s.login?.state === "error") {
        setWaitingUrl(null);
        setFailure(s.login.error);
      }
    }).finally(() => {
      inFlight.current = false;
    });
  }, 2000, pending);

  const start = async () => {
    const restart = !!waitingUrl || status?.login?.state === "pending";
    // Opened synchronously inside the click, or the browser blocks it. The phone apps open their own sheet.
    const win = inNativeShell() ? null : window.open("", "etude-chatgpt-signin");
    if (win) win.opener = null;
    setBusy("login");
    setFailure(null);
    setRemote(null);
    try {
      const r = (await api.chatgptLogin(restart ? { restart: true } : undefined)) as LoginReply;
      if (r.remote) {
        win?.close();
        // In the phone apps this means the app's own sign-in didn't load; no CLI there.
        if (inNativeShell()) setRemote({ message: translate("settings.ai.chatgpt.unavailableNative"), cli: "" });
        else setRemote({ message: r.message ?? translate("settings.ai.chatgpt.remoteFallback"), cli: r.cli ?? "etude settings chatgpt login" });
        return;
      }
      if (r.url) {
        setWaitingUrl(r.url);
        if (r.opened) win?.close();
        else if (win) win.location.replace(r.url);
        else window.open(r.url, "_blank", "noreferrer");
      } else win?.close();
      await refresh();
    } catch (e) {
      win?.close();
      setFailure((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    setBusy("cancel");
    setFailure(null);
    try {
      await api.chatgptCancel();
      setWaitingUrl(null);
      await refresh();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const signOut = async () => {
    setBusy("logout");
    setFailure(null);
    try {
      await api.chatgptLogout();
      setWaitingUrl(null);
      await refresh();
    } catch (e) {
      setFailure((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return { status, busy, failure, remote, waitingUrl, start, cancel, signOut, refresh };
}

/** Inline prompt shown in Ask or Study when a ChatGPT session expires, so the user can sign in right there. */
export function ChatGptReauthNotice({ message, bubble }: { message?: string; bubble?: boolean }) {
  const { t } = useI18n();
  const { status, busy, failure, remote, waitingUrl, start: signIn, cancel } = useChatGptSignIn();
  const consent = useAiConsent();
  const canSignIn = chatGptSignInHere();
  const signedIn = !!status?.signedIn;
  const start = () => consent.confirm(["chatgpt"], () => void signIn());
  const cleanText =
    !message || /`etude settings chatgpt login`/i.test(message)
      ? t("settings.ai.chatgpt.reauthExpired")
      : message;

  return (
    <div
      data-chatgpt-reauth
      className={cn(
        "flex flex-col gap-2.5 rounded-[10px] border px-3.5 py-2.5 text-[13px]",
        signedIn ? "border-success/40 bg-success/[0.05] text-foreground" : "border-warning/40 bg-warning/[0.05] text-foreground",
        bubble && "max-w-[88%] self-start bg-card",
      )}
    >
      {signedIn ? (
        <div className="flex items-center gap-2">
          <CircleCheck className="size-4 shrink-0 text-success" />
          <span>{status?.email ? t("settings.ai.chatgpt.reauthSignedInEmail", { email: status.email }) : t("settings.ai.chatgpt.reauthSignedIn")}</span>
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
            <p className="leading-relaxed">{cleanText}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canSignIn ? (
              <>
                <Button
                  size="sm"
                  className="h-8 gap-1.5 bg-foreground px-3 text-background shadow-none hover:bg-foreground/85 active:shadow-none"
                  onClick={start}
                  disabled={busy !== null}
                >
                  {busy === "login" || waitingUrl ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {waitingUrl ? t("settings.ai.chatgpt.reopenSignIn") : t("settings.ai.chatgpt.signInButton")}
                </Button>
                {waitingUrl && (
                  <>
                    <Button size="sm" variant="ghost" className="h-8 px-2.5" onClick={cancel} disabled={busy !== null}>
                      {t("settings.common.cancel")}
                    </Button>
                    {!inNativeShell() && (
                      <a href={waitingUrl} target="_blank" rel="noreferrer" className="text-xs underline underline-offset-4 hover:opacity-80">
                        {t("settings.ai.chatgpt.openSignInPage")}
                      </a>
                    )}
                  </>
                )}
              </>
            ) : (
              <Button size="sm" variant="outline" className="h-8" onClick={() => navigate("/settings#ai")}>
                {t("settings.ai.chatgpt.openAiSettings")}
              </Button>
            )}
          </div>
          {remote && <p className="text-xs leading-relaxed text-warning">{remote.message}</p>}
          {failure && <p className="text-xs leading-relaxed text-destructive">{failure}</p>}
        </>
      )}
      {consent.dialog}
    </div>
  );
}

export function ChatGptBlock({ provider, error, onChange }: { provider: ChatGptProvider; error?: string; onChange(patch: Partial<ChatGptProvider>): void }) {
  const { t } = useI18n();
  const { status, busy, failure, remote, waitingUrl, start: signIn, cancel, signOut } = useChatGptSignIn();
  // Grading with the plan sends cards and answers to OpenAI: in the iPhone app the person agrees first.
  const consent = useAiConsent();
  const start = () => consent.confirm(["chatgpt"], () => void signIn());

  const signedIn = !!status?.signedIn;
  const currentModel = provider.model || CHATGPT_DEFAULT_MODEL;
  const modelOptions = (() => {
    const rows = status?.models?.length ? status.models : [{ slug: CHATGPT_DEFAULT_MODEL, displayName: CHATGPT_DEFAULT_MODEL }];
    return rows.some((m) => m.slug === currentModel) ? rows : [{ slug: currentModel, displayName: currentModel }, ...rows];
  })();

  return (
    <Block
      title={t("settings.ai.chatgpt.title")}
      description={
        signedIn
          ? t("settings.ai.chatgpt.descriptionSignedIn")
          : t("settings.ai.chatgpt.descriptionSignedOut")
      }
      stackAside
      aside={
        signedIn && status && canShowPurchases() ? (
          <a href={status.usageUrl} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
            {t("settings.ai.chatgpt.manageUsage")}
          </a>
        ) : undefined
      }
    >
      {signedIn && status ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <CircleCheck className={cn("size-4 shrink-0", status.plan === "enabled" ? "text-success" : "text-warning")} />
            <span className="min-w-0 flex-1 truncate text-sm">{status.email ?? t("settings.ai.chatgpt.signedInFallback")}</span>
            <span
              className={cn(
                "rounded-full px-2 py-0.5 text-[11px] font-medium",
                status.plan === "enabled" ? "bg-success/10 text-success" : "bg-warning/10 text-warning",
              )}
            >
              {status.plan === "enabled" ? t("settings.ai.chatgpt.usingPlan") : t("settings.ai.chatgpt.planNotGranted")}
            </span>
            <Button size="sm" variant="ghost" className="h-8 gap-1.5" onClick={signOut} disabled={busy !== null}>
              {busy === "logout" ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
              {t("settings.ai.chatgpt.signOut")}
            </Button>
          </div>
          {status.plan !== "enabled" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="max-w-xl text-xs leading-relaxed text-warning">
                {t("settings.ai.chatgpt.planPermissionMissing")}
              </p>
              <Button size="sm" variant="outline" className="h-8" onClick={start} disabled={busy !== null || !!waitingUrl}>
                {busy === "login" || waitingUrl ? <Loader2 className="size-4 animate-spin" /> : null}
                {t("settings.ai.chatgpt.continueButton")}
              </Button>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              label={t("settings.ai.field.model")}
              error={translateSettingsError(error, t)}
              hint={status.models.length || inNativeShell() ? t("settings.ai.chatgpt.modelHintList") : t("settings.ai.chatgpt.modelHintSave")}
            >
              <Select value={currentModel} onValueChange={(v) => onChange({ model: v })}>
                <SelectTrigger className="phone:h-10 w-full h-9">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {modelOptions.map((m) => (
                    <SelectItem key={m.slug} value={m.slug}>
                      {m.displayName === m.slug ? m.slug : `${m.displayName} · ${m.slug}`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <NumberField label={t("settings.ai.field.timeout")} suffix="s" value={sec(provider.timeoutMs ?? 60000)} onChange={(v) => onChange({ timeoutMs: ms(v) })} />
          </div>
          {remote && (
            <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/[0.04] px-3.5 py-3">
              <div className="flex gap-2.5 text-sm">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                <p className="leading-relaxed">{remote.message}</p>
              </div>
              {remote.cli && <CopyValue label={t("settings.ai.chatgpt.runOnMachine")} value={remote.cli} />}
            </div>
          )}
          {failure && (
            <div className="flex gap-2.5 rounded-lg border border-destructive/40 px-3.5 py-3 text-sm">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="break-words text-destructive">{failure}</p>
            </div>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button
              className="h-10 gap-2 bg-foreground px-4 text-background shadow-none hover:bg-foreground/85 active:shadow-none"
              onClick={start}
              disabled={busy !== null}
            >
              {busy === "login" || waitingUrl ? <Loader2 className="size-4 animate-spin" /> : null}
              {waitingUrl ? t("settings.ai.chatgpt.reopenSignIn") : status?.needsReauth ? t("settings.ai.chatgpt.signInAgainButton") : t("settings.ai.chatgpt.continueButton")}
            </Button>
            {waitingUrl && (
              <Button size="sm" variant="ghost" className="h-9" onClick={cancel} disabled={busy !== null}>
                {t("settings.common.cancel")}
              </Button>
            )}
            {waitingUrl && inNativeShell() && <span className="text-xs text-muted-foreground">{t("settings.ai.chatgpt.finishSignInNative")}</span>}
            {waitingUrl && !inNativeShell() && (
              <a href={waitingUrl} target="_blank" rel="noreferrer" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
                {t("settings.ai.chatgpt.waitingBrowser")}
              </a>
            )}
          </div>
          {status?.needsReauth && !waitingUrl && (
            <div className="flex items-start gap-2 rounded-lg border border-warning/40 bg-warning/[0.04] px-3 py-2 text-xs leading-relaxed text-foreground">
              <CircleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" />
              <span>{t("settings.ai.chatgpt.expiredRenew")}</span>
            </div>
          )}
          {remote && (
            <div className="flex flex-col gap-3 rounded-lg border border-warning/40 bg-warning/[0.04] px-3.5 py-3">
              <div className="flex gap-2.5 text-sm">
                <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
                <p className="leading-relaxed">{remote.message}</p>
              </div>
              {remote.cli && <CopyValue label={t("settings.ai.chatgpt.runOnMachine")} value={remote.cli} />}
            </div>
          )}
          {failure && (
            <div className="flex gap-2.5 rounded-lg border border-destructive/40 px-3.5 py-3 text-sm">
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
              <p className="break-words text-destructive">{failure}</p>
            </div>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">
            {inNativeShell() ? t("settings.ai.chatgpt.signInNoteNative") : t("settings.ai.chatgpt.signInNoteBrowser")}
          </p>
        </div>
      )}
      {consent.dialog}
    </Block>
  );
}
