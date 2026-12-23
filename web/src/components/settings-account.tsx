// Settings → Account: the optional Etude account. Sign in by email code (and the second step, with two-step sign-in
// on) or passkey; then passkeys, two-step sign-in, devices, email, data export and deletion. Selling lives in the Market.
import { useCallback, useEffect, useId, useState } from "react";
import type { ReactNode } from "react";
import { Check, CircleAlert, Copy, ExternalLink, Fingerprint, KeyRound, Laptop, Loader2, LogOut, Mail, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDate, fmtNumber, t as translate, translateApiError, useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Block, Field, Section } from "@/components/settings-ui";
import { download } from "@/components/type-editor/starter";
import { decorateCloudUrl } from "@/lib/traffic";
import { saveBlobFile } from "@/lib/local-url";
import { ACCOUNT_EVENT, account, AccountApiError, createPasskey, getPasskey, openOutsideAsync, passkeysHere, walletQuota, type AccountStatus, type Device, type Passkey, type SecondStepInput, type TwoFactor } from "@/lib/account";
import { hasWebPortal, storeManageNote } from "@/lib/billing-ui";
import { relative } from "@/lib/api";
import { canShowPurchases, isIOSApp, isNativeApp } from "@/lib/platform";
import { canBuyInApp, inAppCreditPackIds, inAppProductIds, storeSource, STOREKIT_EVENT } from "@/lib/storekit";
import { AppStoreCreditPacks, AppStoreManage } from "@/components/app-store-plans";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { useRetainedValue } from "@/lib/motion-presence";

const msg = (e: unknown) =>
  e instanceof Error ? translateApiError(e.message, e instanceof AccountApiError ? e.code : undefined) : translate("sync.error.requestFailed");
const needsReauth = (e: unknown) => e instanceof AccountApiError && (e.code === "reauth_required" || (e.status === 403 && /sign in again/i.test(e.message)));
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

type ReauthReason =
  | "changeEmail"
  | "addPasskey"
  | "removePasskey"
  | "revokeDevice"
  | "deleteAccount"
  | "replaceAuthenticator"
  | "enableTwoStep"
  | "newRecoveryCodes"
  | "disableTwoStep";

/** Fired after sign-in changes so Settings → Sync can pick up the shared device. */
export { ACCOUNT_EVENT };

export function AccountSection() {
  const { t } = useI18n();
  const [st, setSt] = useState<AccountStatus | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reauth, setReauth] = useState<null | { why: ReauthReason; retry: () => Promise<void>; onError?: (e: unknown) => void }>(null);

  const load = useCallback(async () => {
    try {
      setSt(await account.status());
      setLoadError(null);
    } catch (e) {
      setLoadError(msg(e));
    }
  }, []);
  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener(ACCOUNT_EVENT, h);
    window.addEventListener(STOREKIT_EVENT, h);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, h);
      window.removeEventListener(STOREKIT_EVENT, h);
    };
  }, [load]);
  const changed = useCallback(async () => {
    await load();
    window.dispatchEvent(new Event(ACCOUNT_EVENT));
  }, [load]);

  /** Runs an action that may need a fresh sign-in; asks for one and retries. */
  const guarded = useCallback(
    async (why: ReauthReason, fn: () => Promise<void>, onError?: (e: unknown) => void) => {
      try {
        await fn();
      } catch (e) {
        if (needsReauth(e)) setReauth({ why, retry: fn, onError });
        else if (onError) onError(e);
        else toast.error(translate("sync.account.error.failed"), { description: msg(e) });
      }
    },
    [],
  );

  const signedIn = !!st?.signedIn && !!st.me;
  return (
    <Section
      id="account"
      title={t("sync.account.title")}
      description={signedIn ? t("sync.account.description") : undefined}
    >
      {!st && !loadError && (
        <Block>
          <Skeleton className="h-4 w-48" />
          <Skeleton className="h-10 w-full sm:max-w-md" />
        </Block>
      )}
      {loadError && !st && (
        <Block>
          <Notice>{t("sync.account.error.readFailed", { error: loadError })}</Notice>
          <div>
            <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => void load()}>{t("sync.action.tryAgain")}</Button>
          </div>
        </Block>
      )}
      {st && !signedIn && <SignIn st={st} onDone={changed} />}
      {st && signedIn && (
        <>
          <Profile st={st} onChanged={changed} guarded={guarded} />
          {(st.offering?.billing || st.ai?.wallet || st.me?.ai || (isNativeApp() && inAppCreditPackIds(st.offering).length > 0)) && <SubscriptionBlock st={st} onChanged={changed} />}
          <Passkeys rpId={st.offering?.passkeys.rpId} guarded={guarded} />
          <TwoStep email={st.me!.email} guarded={guarded} />
          <Devices guarded={guarded} onSelfRevoked={changed} />
          {st.offering?.market && !isNativeApp() && <SellingLink />}
          <DataAndDeletion st={st} confirmFresh={(why, fn) => setReauth({ why, retry: fn })} onDeleted={changed} />
        </>
      )}
      <ReauthDialog
        open={Boolean(reauth && st?.email)}
        email={st?.email ?? null}
        rpId={st?.offering?.passkeys.rpId}
        why={reauth?.why ?? null}
        onClose={() => setReauth(null)}
        onConfirmed={async () => {
          if (!reauth) return;
          const r = reauth;
          setReauth(null);
          await guarded(r.why, r.retry, r.onError);
        }}
      />
    </Section>
  );
}

// ── signed out ──────────────────────────────────────────────────
function SignIn({ st, onDone }: { st: AccountStatus; onDone(): Promise<void> }) {
  const { t } = useI18n();
  const [email, setEmail] = useState(st.email ?? "");
  const [code, setCode] = useState("");
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editServer, setEditServer] = useState(false);
  const [server, setServer] = useState(st.server);
  // Two-step sign-in: the email code went through, the authenticator (or a recovery code) is next.
  const [second, setSecond] = useState<string[] | null>(null);
  const run = async (name: string, fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(name);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(null);
    }
  };
  const passkeyOk = passkeysHere(st.offering?.passkeys.rpId);
  if (second)
    return (
      <Block title={t("sync.twoStep.promptTitle")} description={t("sync.twoStep.promptDescription")}>
        <SecondStep
          methods={second}
          onSubmit={async (input) => {
            const r = await account.secondStep(input);
            toast.success(t("sync.account.toast.signedIn"), { description: r.email });
            await onDone();
          }}
          onRestart={() => (setSecond(null), setSent(false), setCode(""), setError(null))}
        />
      </Block>
    );
  return (
    <Block
      title={sent ? t("sync.account.signin.enterCodeTitle") : t("sync.account.signin.title")}
      description={
        sent
          ? withInline(t("sync.account.signin.sentDescription", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{email.trim()}</span>)
          : t("sync.account.signin.description")
      }
    >
      {st.offline && <Notice>{t("sync.account.signin.offline", { server: st.server, error: st.offline })}</Notice>}
      {!sent ? (
        <form data-account-signin className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), void run("send", async () => (await account.signin(email), setSent(true))))}>
          <TextInput label={t("sync.field.email")} type="email" value={email} onChange={setEmail} autoComplete="email" placeholder={t("sync.field.emailPlaceholder")} />
          {error && <Notice>{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy || !email.trim()}>
              {busy === "send" ? <Loader2 className="size-4 animate-spin" /> : <Mail className="size-4" />} {t("sync.account.signin.emailCode")}
            </Button>
            {passkeyOk && (
              <Button type="button" variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy} onClick={() => void run("passkey", async () => {
                const o = await account.passkeyLoginOptions();
                await account.passkeyLoginVerify({ challengeId: o.challengeId, response: await getPasskey(o.options) });
                toast.success(t("sync.account.toast.signedIn"));
                await onDone();
              })}>
                {busy === "passkey" ? <Loader2 className="size-4 animate-spin" /> : <Fingerprint className="size-4" />} {t("sync.account.signin.usePasskey")}
              </Button>
            )}
          </div>
        </form>
      ) : (
        <form className="flex flex-col gap-4" onSubmit={(e) => (e.preventDefault(), void run("verify", async () => {
          const r = await account.verify(code, email.trim());
          setCode("");
          if (r.secondStep) return setSecond(r.secondStep.methods);
          toast.success(t("sync.account.toast.signedIn"), { description: r.email });
          await onDone();
        }))}>
          <TextInput label={t("sync.account.signin.codeLabel")} value={code} onChange={setCode} autoComplete="one-time-code" inputMode="numeric" mono placeholder={t("sync.field.sixDigitCodePlaceholder")} />
          {error && <Notice>{error}</Notice>}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={!!busy || !code.trim()}>
              {busy === "verify" && <Loader2 className="size-4 animate-spin" />} {t("sync.account.signin.submit")}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void run("send", async () => void (await account.signin(email)))}>{t("sync.action.sendAgain")}</Button>
            <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => (setSent(false), setCode(""), setError(null))}>{t("sync.action.useAnotherEmail")}</Button>
          </div>
        </form>
      )}
      {!sent && <details className="border-t pt-2 text-sm text-muted-foreground" open={st.server !== "https://sync.etude.study" || undefined}>
        <summary className="cursor-pointer py-2 hover:text-foreground">{t("sync.account.server.label")}</summary>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {!editServer ? (
          <>
            <span>{t("sync.field.server")}</span>
            <span className="font-mono text-[12px] text-foreground/80 [overflow-wrap:anywhere]" data-account-server>{st.server}</span>
            <button className="underline underline-offset-2 hover:text-foreground" onClick={() => setEditServer(true)}>{t("sync.action.change")}</button>
          </>
        ) : (
          <form className="flex w-full flex-col gap-2 sm:flex-row sm:items-end" onSubmit={(e) => (e.preventDefault(), void run("server", async () => {
            await account.setServer(server.trim());
            setEditServer(false);
            await onDone();
          }))}>
            <TextInput label={t("sync.account.server.label")} value={server} onChange={setServer} mono placeholder="https://sync.etude.study" hint={t("sync.account.server.hint")} />
            <Button type="submit" size="sm" variant="outline" className="phone:h-10 h-9" disabled={!!busy}>{t("sync.action.save")}</Button>
          </form>
        )}
        </div>
      </details>}
    </Block>
  );
}

// ── signed in ───────────────────────────────────────────────────
type Guarded = (why: ReauthReason, fn: () => Promise<void>, onError?: (e: unknown) => void) => Promise<void>;

function Profile({ st, onChanged, guarded }: { st: AccountStatus; onChanged(): Promise<void>; guarded: Guarded }) {
  const { t } = useI18n();
  const [changing, setChanging] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [code, setCode] = useState("");
  const [pending, setPending] = useState<{ email: string; expires: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    account.emailPending().then((r) => setPending(r.pending)).catch(() => {});
  }, []);
  const me = st.me!;
  return (
    <Block
      title={<span className="flex items-center gap-2"><span className="[overflow-wrap:anywhere]" data-account-email>{me.email}</span>{me.admin && <span className="rounded-full bg-highlight/15 px-2 py-0.5 text-[11px] font-medium text-highlight">{t("sync.account.profile.reviewerBadge")}</span>}</span>}
      description={withInline(t("sync.account.profile.since", { date: date(me.created), server: "\u0000" }), "\u0000", <span className="font-mono text-[12px]">{st.server.replace(/^https?:\/\//, "")}</span>)}
      aside={
        <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={busy} onClick={async () => {
          setBusy(true);
          await account.signout().catch(() => {});
          toast.success(t("sync.account.toast.signedOutDevice"));
          await onChanged();
          setBusy(false);
        }}>
          <LogOut className="size-4" /> {t("sync.action.signOut")}
        </Button>
      }
      stackAside
    >
      <DisplayName me={me} onChanged={onChanged} />
      {pending && !changing && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <span>{withInline(t("sync.account.email.waitingConfirmation", { email: "\u0000" }), "\u0000", <span className="text-foreground/90">{pending.email}</span>)}</span>
          <button className="underline underline-offset-2 hover:text-foreground" onClick={() => setChanging(true)}>{t("sync.account.signin.enterCodeTitle")}</button>
          <button className="underline underline-offset-2 hover:text-foreground" onClick={async () => (await account.emailCancel().catch(() => {}), setPending(null))}>{t("sync.action.cancel")}</button>
        </div>
      )}
      {!changing && !pending && (
        <div>
          <Button variant="ghost" size="sm" className="-ml-2 phone:h-10 gap-1.5 text-muted-foreground h-8" onClick={() => setChanging(true)}>
            <Mail className="size-4" /> {t("sync.account.email.changeButton")}
          </Button>
        </div>
      )}
      {changing && (
        <div className="flex flex-col gap-3 rounded-lg border p-3.5">
          {!pending ? (
            <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => (e.preventDefault(), void guarded("changeEmail", async () => {
              await account.emailStart(newEmail.trim());
              setPending({ email: newEmail.trim(), expires: "" });
              toast.success(t("sync.account.email.toastSent"), { description: t("sync.account.email.toastSentDescription") });
            }))}>
              <TextInput label={t("sync.account.email.newLabel")} type="email" value={newEmail} onChange={setNewEmail} autoComplete="email" />
              <Button type="submit" size="sm" className="phone:h-10 h-9" disabled={!newEmail.trim()}>{t("sync.account.email.sendLink")}</Button>
              <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-9" onClick={() => setChanging(false)}>{t("sync.action.cancel")}</Button>
            </form>
          ) : (
            <form className="flex flex-col gap-3 sm:flex-row sm:items-end" onSubmit={(e) => (e.preventDefault(), void guarded("changeEmail", async () => {
              const r = await account.emailVerify(code);
              toast.success(t("sync.account.email.toastChanged"), { description: r.email });
              setPending(null);
              setChanging(false);
              setCode("");
              await onChanged();
            }))}>
              <TextInput label={t("sync.account.email.codeSentTo", { email: pending.email })} value={code} onChange={setCode} mono />
              <Button type="submit" size="sm" className="phone:h-10 h-9" disabled={!code.trim()}>{t("sync.action.confirm")}</Button>
              <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-9" onClick={() => setChanging(false)}>{t("sync.action.later")}</Button>
            </form>
          )}
        </div>
      )}
    </Block>
  );
}

const PLAN_NAME_KEYS: Record<string, string> = { free: "sync.tier.free", basic: "sync.tier.basic", plus: "sync.tier.plus", max: "sync.tier.max" };

function SubscriptionBlock({ st, onChanged }: { st: AccountStatus; onChanged(): Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const b = st.billing;
  const active = !!st.me?.sync.active;
  const reason = st.me?.sync.reason ?? "none";
  const planId = st.vault?.plan ?? b?.plan ?? st.me?.sync.plan ?? (active ? "basic" : "free");
  const planName = PLAN_NAME_KEYS[planId] ? t(PLAN_NAME_KEYS[planId]) : planId;
  const quotaGb = Math.round((st.vault?.quotaBytes ?? b?.quotaBytes ?? st.me?.sync.quotaBytes ?? 0) / 1024 ** 3);
  const wallet = st.ai?.wallet ?? st.me?.ai ?? null;
  const purchases = canShowPurchases();
  const appStore = !!st.offering?.billing && !purchases && canBuyInApp() && !!inAppProductIds(st.offering).length;
  const storePacks = inAppCreditPackIds(st.offering);
  const webPortal = !!st.offering?.billing && purchases && hasWebPortal(b);
  const when = b?.expires
    ? reason === "active"
      ? t("sync.plan.renewsOn", { date: date(b.expires) })
      : reason === "canceled_until_end"
        ? t("sync.plan.endsOn", { date: date(b.expires) })
        : ""
    : "";
  const quotaText = quotaGb ? t("sync.size.gb", { value: fmtNumber(quotaGb) }) : "";
  const activeDescription =
    quotaText && when
      ? t("sync.account.plan.summaryQuotaWhen", { plan: planName, quota: quotaText, when })
      : quotaText
        ? t("sync.account.plan.summaryQuota", { plan: planName, quota: quotaText })
        : when
          ? t("sync.account.plan.summaryWhen", { plan: planName, when })
          : planName;

  const openPortal = async () => {
    setBusy(true);
    try {
      await openOutsideAsync(async () => decorateCloudUrl((await account.portal()).url));
      const onReturn = () => {
        window.removeEventListener("focus", onReturn);
        void onChanged();
      };
      window.addEventListener("focus", onReturn);
    } catch (e) {
      toast.error(t("sync.error.openBillingPortal"), { description: msg(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Block
      title={t("sync.account.plan.title")}
      description={active ? activeDescription : t("sync.account.plan.freeDescription")}
      aside={
        webPortal ? (
          <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={busy} onClick={() => void openPortal()}>
            {busy ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />} {t("sync.plan.changeOrManage")}
          </Button>
        ) : appStore && active && b?.source === storeSource() ? (
          <AppStoreManage onChanged={onChanged} />
        ) : !active && purchases ? (
          <Button variant="outline" size="sm" className="phone:h-10 h-8" asChild>
            <a href="#sync">{t("sync.account.plan.choosePlan")}</a>
          </Button>
        ) : undefined
      }
      stackAside
    >
      {wallet && wallet.plan !== "free" && (
        <p className="text-sm tabular-nums">
          <span className="font-medium">{t("sync.account.plan.creditsLeft", { count: wallet.totalRemaining ?? 0, n: fmtNumber(wallet.totalRemaining ?? 0) })}</span>{" "}
          <span className="text-xs text-muted-foreground">
            {(wallet.purchasedBalance ?? 0) > 0
              ? t("sync.account.plan.creditsBreakdownWithPrepaid", {
                  remaining: fmtNumber(wallet.monthlyRemaining ?? 0),
                  total: fmtNumber(walletQuota(wallet)),
                  prepaid: fmtNumber(wallet.purchasedBalance ?? 0),
                })
              : t("sync.account.plan.creditsBreakdown", {
                  remaining: fmtNumber(wallet.monthlyRemaining ?? 0),
                  total: fmtNumber(walletQuota(wallet)),
                })}
          </span>
        </p>
      )}
      {!active && isNativeApp() && storePacks.length > 0 && (
        <AppStoreCreditPacks packs={storePacks} onBought={onChanged} />
      )}
      {purchases && active && storeManageNote(b) && <p className="text-xs text-muted-foreground">{localizedStoreSource(b, t)}</p>}
    </Block>
  );
}

/** The name beside Market comments. Saved on blur or Enter; empty shows "Etude learner". */
function DisplayName({ me, onChanged }: { me: NonNullable<AccountStatus["me"]>; onChanged(): Promise<void> }) {
  const { t } = useI18n();
  const [name, setName] = useState(me.displayName ?? "");
  const save = async () => {
    const n = name.trim();
    if (n === (me.displayName ?? "").trim()) return;
    try {
      await account.setName(n);
      toast.success(n ? t("sync.account.name.toastSaved") : t("sync.account.name.toastCleared"));
      await onChanged();
    } catch (e) {
      toast.error(t("sync.account.name.toastError"), { description: e instanceof Error ? e.message : "" });
    }
  };
  return (
    <div onBlur={() => void save()} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLElement).blur()} data-display-name>
      <TextInput label={t("sync.account.name.label")} hint={t("sync.account.name.hint")} value={name} onChange={setName} autoComplete="nickname" placeholder={t("sync.account.name.placeholder")} />
    </div>
  );
}

function Passkeys({ rpId, guarded }: { rpId?: string; guarded: Guarded }) {
  const { t } = useI18n();
  const [list, setList] = useState<Passkey[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => account.passkeys().then((r) => setList(r.passkeys)).catch((e) => setError(msg(e))), []);
  useEffect(() => void load(), [load]);
  const here = passkeysHere(rpId);
  return (
    <Block
      stackAside
      title={t("sync.account.passkeys.title")}
      description={
        here
          ? t("sync.account.passkeys.description")
          : isNativeApp()
            ? t("sync.account.passkeys.nativeDescription")
            : rpId
              ? t("sync.account.passkeys.otherHost", { host: rpId })
              : t("sync.account.passkeys.otherServer")
      }
      aside={here ? (
        <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => void guarded("addPasskey", async () => {
          const o = await account.passkeyRegisterOptions();
          await account.passkeyRegisterVerify({ challengeId: o.challengeId, response: await createPasskey(o.options), name: navigator.platform || t("sync.account.passkeys.defaultName") });
          toast.success(t("sync.account.passkeys.toastAdded"));
          await load();
        })}>
          <KeyRound className="size-4" /> {t("sync.account.passkeys.addButton")}
        </Button>
      ) : undefined}
    >
      {error && <Notice>{error}</Notice>}
      {list === null ? <Skeleton className="h-8 w-full" /> : list.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("sync.account.passkeys.empty")}</p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {list.map((p) => (
            <li key={p.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
              <KeyRound className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <div className="truncate">{p.name}</div>
                <div className="text-xs text-muted-foreground">
                  {[
                    t("sync.account.passkeys.added", { date: date(p.created) }),
                    p.lastUsed ? t("sync.account.passkeys.used", { when: relative(p.lastUsed) }) : null,
                    p.backedUp ? t("sync.account.passkeys.synced") : null,
                  ].filter(Boolean).join(" · ")}
                </div>
              </div>
              <Button variant="ghost" size="sm" className="phone:h-10 text-muted-foreground h-8" onClick={() => void guarded("removePasskey", async () => (await account.removePasskey(p.id), await load()))}>{t("sync.account.passkeys.remove")}</Button>
            </li>
          ))}
        </ul>
      )}
    </Block>
  );
}

function Devices({ guarded, onSelfRevoked }: { guarded: Guarded; onSelfRevoked(): Promise<void> }) {
  const { t } = useI18n();
  const [list, setList] = useState<Device[] | null>(null);
  const load = useCallback(() => account.devices().then((r) => setList(r.devices)).catch(() => setList([])), []);
  useEffect(() => void load(), [load]);
  return (
    <Block title={t("sync.account.devices.title")} description={t("sync.account.devices.description")}>
      {list === null ? <Skeleton className="h-8 w-full" /> : (
        <ul className="divide-y rounded-lg border" data-devices>
          {list.map((d) => {
            const Icon = /iphone|android|phone/i.test(d.name) ? Smartphone : Laptop;
            return (
              <li key={d.id} className="flex items-center gap-3 px-3.5 py-2.5 text-sm">
                <Icon className="size-4 shrink-0 text-muted-foreground" />
                <div className="min-w-0 flex-1">
                  <div className="truncate">{d.name}{d.current && <span className="ml-2 text-xs text-highlight">{t("sync.account.devices.thisDevice")}</span>}</div>
                  <div className="text-xs text-muted-foreground">
                    {t(d.via === "passkey" ? "sync.account.devices.metaPasskey" : "sync.account.devices.metaEmailCode", {
                      date: date(d.created),
                      when: relative(d.lastSeen),
                    })}
                  </div>
                </div>
                <Button variant="ghost" size="sm" className="phone:h-10 text-muted-foreground h-8" onClick={() => void guarded("revokeDevice", async () => {
                  await account.revokeDevice(d.id);
                  toast.success(d.current ? t("sync.account.toast.signedOutDevice") : t("sync.account.devices.toastSignedOut", { name: d.name }));
                  if (d.current) await onSelfRevoked();
                  else await load();
                })}>
                  {d.current ? t("sync.action.signOut") : t("sync.account.devices.revoke")}
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </Block>
  );
}

function SellingLink() {
  const { t } = useI18n();
  return (
    <Block
      title={t("sync.account.selling.title")}
      description={isNativeApp() ? t("sync.account.selling.nativeDescription") : t("sync.account.selling.description")}
      stackAside="phone"
      aside={isNativeApp() ? undefined : <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => navigate("/market?tab=selling")}>{t("sync.account.selling.openButton")}</Button>}
    />
  );
}

/** Deleting always asks for a fresh sign-in first (the server requires one within 10 minutes). */
function DataAndDeletion({ st, confirmFresh, onDeleted }: { st: AccountStatus; confirmFresh(why: ReauthReason, fn: () => Promise<void>): void; onDeleted(): Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [typed, setTyped] = useState("");
  const [busy, setBusy] = useState(false);
  const email = st.me!.email;
  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  const deleteBodyKey =
    st.billing?.source === "apple" || (isIOSApp() && !st.billing?.source)
      ? "sync.account.delete.dialogBodyApple"
      : st.billing?.source === "google"
        ? "sync.account.delete.dialogBodyGoogle"
        : "sync.account.delete.dialogBody";
  return (
    <Block title={t("sync.account.data.title")} description={t("sync.account.data.description")}>
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="outline" size="sm" className="phone:h-10 h-8" disabled={busy} onClick={async () => {
          setBusy(true);
          try {
            await download(`etude-account-${new Date().toISOString().slice(0, 10)}.json`, await account.exportData());
          } catch (e) {
            toast.error(t("sync.account.data.exportFailed"), { description: msg(e) });
          } finally {
            setBusy(false);
          }
        }}>{t("sync.account.data.exportButton")}</Button>
        <Button variant="ghost" size="sm" className="phone:h-10 gap-1.5 text-destructive hover:text-destructive h-8" onClick={() => (setTyped(""), setOpen(true))}>
          <Trash2 className="size-4" /> {t("sync.account.delete.button")}
        </Button>
      </div>
      <AlertDialog open={open} onOpenChange={setOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("sync.account.delete.dialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="flex flex-col gap-2 text-sm text-muted-foreground">
                <p>{t(deleteBodyKey)}</p>
                <p>{t("sync.account.delete.localStays")}</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <TextInput label={t("sync.account.delete.confirmLabel", { email })} value={typed} onChange={setTyped} autoComplete="off" />
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sync.action.cancel")}</AlertDialogCancel>
            <Button variant="destructive" disabled={!matches || busy} data-delete-confirm onClick={() => {
              const confirmText = typed;
              setOpen(false);
              confirmFresh("deleteAccount", async () => {
                setBusy(true);
                try {
                  await account.deleteAccount(confirmText);
                  toast.success(t("sync.account.delete.toastDeleted"));
                  await onDeleted();
                } finally {
                  setBusy(false);
                }
              });
            }}>
              {busy && <Loader2 className="size-4 animate-spin" />} {t("sync.account.delete.button")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Block>
  );
}

/** "Confirm it's you": a fresh email code or passkey on this device, then the action runs again. */
function ReauthDialog({ open, email, rpId, why, onClose, onConfirmed }: { open: boolean; email: string | null; rpId?: string; why: ReauthReason | null; onClose(): void; onConfirmed(): Promise<void> }) {
  const { t } = useI18n();
  const shownEmail = useRetainedValue(email) ?? "";
  const shownWhy = useRetainedValue(why);
  const [sent, setSent] = useState(false);
  const [second, setSecond] = useState<string[] | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setSent(false);
    setSecond(null);
    setCode("");
    setBusy(false);
    setError(null);
  }, [open]);
  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("sync.reauth.title")}</DialogTitle>
          <DialogDescription>{shownWhy ? t(`sync.account.reauth.reason.${shownWhy}`) : ""}</DialogDescription>
        </DialogHeader>
        {second ? (
          <SecondStep methods={second} onSubmit={async (input) => (await account.secondStep(input), await onConfirmed())} onRestart={() => (setSecond(null), setSent(false), setCode(""))} />
        ) : (
          <>
        {sent && <TextInput label={t("sync.account.email.codeSentTo", { email: shownEmail })} hint={t("sync.account.reauth.codeHint")} value={code} onChange={setCode} mono autoComplete="one-time-code" inputMode="numeric" placeholder={t("sync.field.sixDigitCodePlaceholder")} />}
        {error && <Notice>{error}</Notice>}
        <DialogFooter className="gap-2">
          {passkeysHere(rpId) && (
            <Button variant="outline" disabled={busy} onClick={() => void run(async () => {
              const o = await account.passkeyLoginOptions();
              await account.passkeyLoginVerify({ challengeId: o.challengeId, response: await getPasskey(o.options) });
              await onConfirmed();
            })}>
              <Fingerprint className="size-4" /> {t("sync.account.reauth.passkeyButton")}
            </Button>
          )}
          {!sent ? (
            <Button disabled={busy || !email} onClick={() => email && void run(async () => (await account.signin(email), setSent(true)))}>{t("sync.account.signin.emailCode")}</Button>
          ) : (
            <Button disabled={busy || !code.trim() || !email} onClick={() => email && void run(async () => {
              const r = await account.verify(code, email);
              if (r.secondStep) return setSecond(r.secondStep.methods);
              await onConfirmed();
            })}>
              {busy && <Loader2 className="size-4 animate-spin" />} {t("sync.action.confirm")}
            </Button>
          )}
        </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/**
 * The second step of an email sign-in with two-step sign-in on: the code from the authenticator app, or one of the
 * recovery codes. Used by Settings → Account, the "Confirm it's you" dialog and Settings → Sync.
 */
export function SecondStep({ methods, onSubmit, onRestart }: { methods: string[]; onSubmit(input: SecondStepInput): Promise<void>; onRestart(): void }) {
  const { t } = useI18n();
  const hasApp = methods.includes("authenticator");
  const [recovery, setRecovery] = useState(!hasApp);
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const submit = async () => {
    if (busy || !value.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await onSubmit(recovery ? { recoveryCode: value.trim() } : { code: value.replace(/\s+/g, "") });
    } catch (e) {
      const code = e instanceof AccountApiError ? e.code : undefined;
      if (code === "ticket_expired" || code === "too_many_attempts") setExpired(true);
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <form className="flex flex-col gap-4" data-second-step onSubmit={(e) => (e.preventDefault(), void submit())}>
      <p className="text-sm text-muted-foreground">
        {recovery ? t("sync.twoStep.recoveryInstructions") : t("sync.twoStep.authenticatorInstructions")}
      </p>
      <TextInput
        key={recovery ? "recovery" : "code"}
        label={recovery ? t("sync.twoStep.recoveryLabel") : t("sync.twoStep.appCodeLabel")}
        value={value}
        onChange={setValue}
        autoComplete="one-time-code"
        inputMode={recovery ? "text" : "numeric"}
        mono
        placeholder={recovery ? "xxxx-xxxx-xxxx" : t("sync.field.sixDigitCodePlaceholder")}
      />
      {error && <Notice>{error}</Notice>}
      <div className="flex flex-wrap items-center gap-2">
        {expired ? (
          <Button type="button" size="sm" className="phone:h-10 h-8" onClick={onRestart}>{t("sync.twoStep.signInAgain")}</Button>
        ) : (
          <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={busy || !value.trim()}>
            {busy && <Loader2 className="size-4 animate-spin" />} {t("sync.action.continue")}
          </Button>
        )}
        {hasApp && !expired && (
          <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={busy} onClick={() => (setRecovery(!recovery), setValue(""), setError(null))}>
            {recovery ? t("sync.twoStep.useAuthenticator") : t("sync.twoStep.useRecoveryCode")}
          </Button>
        )}
      </div>
    </form>
  );
}

/** Two-step sign-in: off, setting up an authenticator (QR code and key), the recovery codes once, or on. */
function TwoStep({ email, guarded }: { email: string; guarded: Guarded }) {
  const { t } = useI18n();
  const [tf, setTf] = useState<TwoFactor | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string; qrSvg: string } | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const [confirmOff, setConfirmOff] = useState(false);
  // A Sync server without two-step sign-in yet answers 404: then there's nothing to show.
  const [unavailable, setUnavailable] = useState(false);
  const load = useCallback(() => account.twoFactor().then(setTf).catch((e) => (e instanceof AccountApiError && e.status === 404 ? setUnavailable(true) : setError(msg(e)))), []);
  useEffect(() => void load(), [load]);

  const start = () => guarded(tf?.enabled ? "replaceAuthenticator" : "enableTwoStep", async () => (setCode(""), setSetup(await account.authenticatorStart())));
  const confirm = async () => {
    if (busy || !code.trim()) return;
    const submittedCode = code;
    const replacing = !!tf?.enabled;
    const why: ReauthReason = replacing ? "replaceAuthenticator" : "enableTwoStep";
    // Pass the raw confirmation action (not a needsReauth-catching wrapper) to guarded()
    // so a 403 re-auth error opens ReauthDialog and unwinds busy cleanly instead of recursing.
    let confirmed = false;
    const runConfirm = async () => {
      setBusy(true);
      setError(null);
      try {
        if (!confirmed) {
          await account.authenticatorConfirm(submittedCode);
          confirmed = true;
        }
        if (replacing) {
          toast.success(t("sync.account.twoStep.toastReplaced"));
          setSetup(null);
          await load();
          return;
        }
        const r = await account.setTwoFactor(true);
        setSetup(null);
        setTf(r);
        setCodes(r.recoveryCodes);
      } finally {
        setBusy(false);
      }
    };
    await guarded(why, runConfirm, (e) => setError(msg(e)));
  };

  if (unavailable) return null;
  const description = tf?.enabled
    ? tf.since
      ? t("sync.account.twoStep.enabledWithDate", { date: date(tf.since), count: tf.recoveryCodesLeft, n: fmtNumber(tf.recoveryCodesLeft) })
      : t("sync.account.twoStep.enabled", { count: tf.recoveryCodesLeft, n: fmtNumber(tf.recoveryCodesLeft) })
    : t("sync.account.twoStep.disabled");
  return (
    <Block
      title={<span className="flex items-center gap-2">{t("sync.account.twoStep.title")}{tf?.enabled && <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-[11px] font-medium text-success"><ShieldCheck className="size-3" /> {t("sync.account.twoStep.onBadge")}</span>}</span>}
      description={description}
      stackAside="phone"
      aside={tf && !setup && !codes ? (
        tf.enabled ? undefined : <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" data-two-factor-on onClick={() => void start()}><ShieldCheck className="size-4" /> {t("sync.account.twoStep.turnOn")}</Button>
      ) : undefined}
    >
      {error && <Notice>{error}</Notice>}
      {!tf && !error && <Skeleton className="h-8 w-full" />}
      {setup && (
        <form className="flex flex-col gap-4" data-authenticator-setup onSubmit={(e) => (e.preventDefault(), void confirm())}>
          <p className="text-sm">{t("sync.account.twoStep.step1")}</p>
          <img className="size-44 rounded-lg border bg-white p-1" src={`data:image/svg+xml;base64,${btoa(setup.qrSvg)}`} alt={t("sync.account.twoStep.qrAlt")} />
          <p className="text-sm text-muted-foreground">
            {withInline(
              t("sync.account.twoStep.manualKey", { key: "\u0000" }),
              "\u0000",
              <span className="select-all font-mono text-[13px] text-foreground/90 [overflow-wrap:anywhere]" data-authenticator-key>{setup.secret.replace(/(.{4})/g, "$1 ").trim()}</span>,
            )}
            {isNativeApp() && <> · <a className="underline underline-offset-2" href={setup.uri}>{t("sync.account.twoStep.openOnPhone")}</a></>}
          </p>
          <p className="text-sm">{t("sync.account.twoStep.step2")}</p>
          <TextInput label={t("sync.twoStep.appCodeLabel")} value={code} onChange={setCode} autoComplete="one-time-code" inputMode="numeric" mono placeholder={t("sync.field.sixDigitCodePlaceholder")} />
          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={busy || !code.trim()}>
              {busy && <Loader2 className="size-4 animate-spin" />} {tf?.enabled ? t("sync.account.twoStep.replace") : t("sync.account.twoStep.turnOn")}
            </Button>
            <Button type="button" variant="ghost" size="sm" className="phone:h-10 h-8" disabled={busy} onClick={() => (setSetup(null), setError(null))}>{t("sync.action.cancel")}</Button>
          </div>
        </form>
      )}
      {codes && <RecoveryCodes email={email} codes={codes} onDone={() => (setCodes(null), toast.success(t("sync.account.twoStep.toastEnabled")))} />}
      {tf?.enabled && !setup && !codes && (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => void guarded("newRecoveryCodes", async () => {
            const r = await account.newRecoveryCodes();
            setTf(r);
            setCodes(r.recoveryCodes);
          })}>{t("sync.account.twoStep.newRecoveryCodes")}</Button>
          <Button variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => void start()}>{t("sync.account.twoStep.replaceAuthenticator")}</Button>
          <Button variant="ghost" size="sm" className="phone:h-10 text-muted-foreground h-8" data-two-factor-off onClick={() => setConfirmOff(true)}>{t("sync.account.twoStep.turnOff")}</Button>
        </div>
      )}
      <AlertDialog open={confirmOff} onOpenChange={setConfirmOff}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("sync.account.twoStep.turnOffDialogTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t("sync.account.twoStep.turnOffDialogDescription")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("sync.account.twoStep.keepItOn")}</AlertDialogCancel>
            <Button variant="destructive" onClick={() => {
              setConfirmOff(false);
              void guarded("disableTwoStep", async () => {
                setTf(await account.setTwoFactor(false));
                toast.success(t("sync.account.twoStep.toastDisabled"));
              });
            }}>{t("sync.account.twoStep.turnOff")}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Block>
  );
}

function saveText(name: string, text: string) {
  void saveBlobFile(new Blob([text], { type: "text/plain" }), name).catch((e) => {
    toast.error(translate("sync.account.data.exportFailed"), { description: msg(e) });
  });
}

/** The recovery codes, shown once: copy or download them, and say they're saved. */
function RecoveryCodes({ email, codes, onDone }: { email: string; codes: string[]; onDone(): void }) {
  const { t } = useI18n();
  const [saved, setSaved] = useState(false);
  const [copied, setCopied] = useState(false);
  const text = t("sync.account.recovery.downloadText", { email, codes: codes.join("\n") });
  return (
    <div className="flex flex-col gap-4" data-recovery-codes>
      <p className="text-sm">{t("sync.account.recovery.description")}</p>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-lg border border-warning/40 bg-warning/5 p-3.5 font-mono text-[13px] sm:grid-cols-3">
        {codes.map((c) => <li key={c} className="select-all">{c}</li>)}
      </ul>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => navigator.clipboard.writeText(text).then(() => (setCopied(true), window.setTimeout(() => setCopied(false), 1500)), () => toast.error(t("sync.error.copyFailed"), { description: t("sync.error.clipboardBlocked") }))}>
          {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />} {copied ? t("sync.action.copied") : t("sync.action.copy")}
        </Button>
        <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" onClick={() => saveText("etude-recovery-codes.txt", text)}>{t("sync.action.download")}</Button>
      </div>
      <label className="flex items-start gap-2.5 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-[var(--highlight)]" checked={saved} onChange={(e) => setSaved(e.target.checked)} />
        <span>{t("sync.account.recovery.confirmSaved")}</span>
      </label>
      <div>
        <Button type="button" size="sm" className="phone:h-10 h-8" disabled={!saved} onClick={onDone}>{t("sync.action.done")}</Button>
      </div>
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return (
    <div role="alert" className="flex gap-3 rounded-lg border border-destructive/40 px-3.5 py-3 text-sm">
      <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
      <div className="min-w-0 flex-1 break-words text-destructive">{children}</div>
    </div>
  );
}

export function TextInput({ label, hint, value, onChange, type = "text", placeholder, autoComplete, inputMode, mono }: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange(v: string): void;
  type?: "text" | "email" | "password";
  placeholder?: string;
  autoComplete?: string;
  inputMode?: "text" | "email" | "numeric";
  mono?: boolean;
}) {
  const id = useId();
  return (
    <Field label={label} hint={hint} htmlFor={id} className="min-w-0 flex-1">
      <Input id={id} type={type} value={value} placeholder={placeholder} autoComplete={autoComplete} inputMode={inputMode} autoCapitalize="none" spellCheck={false} className={cn("phone:h-10 h-9", mono && "font-mono text-[13px] md:text-[13px]")} onChange={(e) => onChange(e.target.value)} />
    </Field>
  );
}
