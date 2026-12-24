// Settings → Sync: one card that walks through email → plan (where Sync is bought) → start (a Sync password is
// optional where the server can keep the vault key), then shows what Sync is doing: last sync, plan, storage,
// encryption, and Sync now / Manage / Sign out.
import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, Cloud, ExternalLink, HardDrive, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { fmtDate, fmtNumber, fmtUsd, t as translate, useI18n } from "@/lib/i18n";
import { Skeleton } from "@/components/ui/skeleton";
import { Block, Group, PhoneRow, RowsSkeleton, Section } from "@/components/settings-ui";
import { isLocal } from "@/lib/transport";
import { usePhone } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { decorateCloudUrl } from "@/lib/traffic";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { cn } from "@/lib/utils";
import { navigate } from "@/lib/router";
import { ACCOUNT_EVENT, AccountSection } from "@/components/settings-account";
import { account, bytes, openOutsideAsync, walletQuota, walletWarning80, type AccountStatus, type CreditPackId, type SyncTier } from "@/lib/account";
import { hasWebPortal, storeManageNote } from "@/lib/billing-ui";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { canBuyInApp, inAppCreditPackIds, inAppProductIds, storeSource, STOREKIT_EVENT } from "@/lib/storekit";
import { AppStoreCreditPacks, AppStoreManage, BRAND_BUTTON, SyncPlansPage } from "@/components/app-store-plans";
import { StepBar, StepTitle, SyncRow, withInline } from "./sync/controls.tsx";
import { useSyncState, errorMessage } from "./sync/use-sync-state.ts";
import { AccountFlow } from "./sync/account-flow.tsx";
import { RecoveryFlow } from "./sync/recovery-flow.tsx";
import { ReadyPanel } from "./sync/ready-panel.tsx";
export type { SyncProgress, SyncStatus } from "./sync/flow.ts";
export { ChooseFolder } from "./sync/controls.tsx";

const date = (iso: string | null | undefined) => (iso ? fmtDate(iso, { year: "numeric", month: "short", day: "numeric" }) : "");

function localizedStoreSource(b: { source?: string | null } | null | undefined, t: (key: string) => string): string | null {
  if (b?.source === "apple") return t("sync.plan.storeSource.apple");
  if (b?.source === "google") return t("sync.plan.storeSource.google");
  return storeManageNote(b);
}

function localizedStorageNote(st: { offline: string | null }, active: boolean, t: (key: string) => string): string {
  if (st.offline) return t("sync.storage.noteOffline");
  return active ? t("sync.storage.noteUnknown") : t("sync.storage.noteWhileActive");
}

function subscribeAccount(h: () => void) {
  window.addEventListener(ACCOUNT_EVENT, h);
  window.addEventListener(STOREKIT_EVENT, h);
  return () => {
    window.removeEventListener(ACCOUNT_EVENT, h);
    window.removeEventListener(STOREKIT_EVENT, h);
  };
}

export function SyncSection({ direct = false }: { direct?: boolean }) {
  const phone = usePhone();
  const { t } = useI18n();
  const state = useSyncState(direct, subscribeAccount);
  const {
    status, acct, loading, loadError, setError, busy, recoveryKey, otherEmail, setOtherEmail,
    setAdvanced, choosing, chooseDestination, showAccount, setShowAccount, load, loadAccount, signOut, newVault,
    serverVault, endToEnd, changing, acctSignedIn, waitingForAccountOnEmail, viaAccountSignin,
    viaSignedInAccount, billingOn, planActive, cloud, flow, folderSetup, afterPlan, steps,
  } = state;
  const pending = loading && !status && !loadError;
  const syncPanel = (
    <Section
      bare={pending}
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
      {pending && <RowsSkeleton />}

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

          <AccountFlow {...state.account} status={status} setupLead={canShowPurchases() ? t("sync.setup.leadWithPricing") : t("sync.setup.leadSimple")} />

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

          {flow === "password" && <RecoveryFlow {...state.recovery} status={status} />}
          {!status.bound && (!choosing || viaSignedInAccount) && (
            <div>
              <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={chooseDestination}>
                {t("settings.page.otherSync")}
              </Button>
            </div>
          )}
        </Block>
      )}

      {status && flow === "recovery" && recoveryKey && <RecoveryFlow {...state.recovery} status={status} />}

      {status && flow === "ready" && (
        <ReadyPanel
          {...state.ready}
          status={status}
          phone={phone}
          phonePlan={cloud && acct?.signedIn && acct.me ? <PhonePlanRows st={acct} onChanged={loadAccount} /> : undefined}
          phonePlanChooser={
            cloud && billingOn && acct && !planActive ? (
              <div className="px-4 py-4">
                <PlanChooser st={acct} onActive={afterPlan} onRefresh={loadAccount} />
              </div>
            ) : undefined
          }
          plan={
            <>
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
            </>
          }
        />
      )}
    </Section>
  );

  // An existing connection (including a folder without an Etude account) always
  // keeps its real status, errors, and unlock/recovery controls in view.
  const local = status && !status.configured && !acctSignedIn;
  const needsSignIn = viaAccountSignin && status?.configured;
  const accountPanel = <AccountSection key="account" />;
  const toggleOther = () => {
    setOtherEmail(!otherEmail);
    setAdvanced(true);
    setError(null);
  };
  return (
    <div className="flex scroll-mt-24 flex-col gap-4" id="sync">
      {direct && !recoveryKey && !phone && (
        <div>
          <button type="button" className="settings-back-home" onClick={() => navigate("/start")}>
            <ChevronLeft className="size-4" /> {t("settings.page.backHome")}
          </button>
        </div>
      )}
      {local && phone ? (
        <>
          <Group note={t(isLocal() && !isNativeApp() ? "settings.page.savedBrowser" : "settings.page.savedDevice")}>
            <PhoneRow icon={<Cloud />} title={t("settings.page.syncAcross")} expanded={showAccount} onClick={() => setShowAccount(!showAccount)} />
            <PhoneRow icon={<HardDrive />} title={t("settings.page.otherSync")} expanded={otherEmail} disabled={!!busy} onClick={toggleOther} />
          </Group>
          {showAccount && accountPanel}
          {otherEmail && syncPanel}
        </>
      ) : local ? (
        <div>
          <p className="settings-sync-local">{t(isLocal() && !isNativeApp() ? "settings.page.savedBrowser" : "settings.page.savedDevice")}</p>
          <button type="button" data-settings-title className="settings-sync-toggle" aria-expanded={showAccount} onClick={() => setShowAccount(!showAccount)}>
            <ChevronRight className="size-4 shrink-0" /> {t("settings.page.syncAcross")}
          </button>
          {showAccount && <div className="pb-4">{accountPanel}</div>}
          <button type="button" data-settings-title className="settings-sync-toggle" aria-expanded={otherEmail} disabled={!!busy} onClick={toggleOther}>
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

/** Phone-native full-width Usage & Limits + Plan rows matching iOS 26 Settings. */
function PhonePlanRows({ st, onChanged }: { st: AccountStatus; onChanged(): Promise<void> }) {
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
  const used = st.vault ? st.vault.usedBytes : null;
  const pct = used == null ? 0 : Math.min(100, (used / quota) * 100);
  const warning80 = !!st.vault?.warning80 || (used != null && quota > 0 && used / quota >= 0.8);
  const wallet = st.ai?.wallet ?? st.me?.ai ?? null;
  const purchases = canShowPurchases();
  const canPortal = !!st.offering?.billing && purchases && hasWebPortal(b);
  const canChoose = !canPortal && purchases && active && !!st.offering?.billing && !storeManageNote(b);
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
      await openOutsideAsync(async () => decorateCloudUrl((await account.portal()).url));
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
      await openOutsideAsync(async () => decorateCloudUrl((await account.creditsCheckout(pack)).url));
    } catch (e) {
      toast.error(t("sync.error.openCreditCheckout"), { description: errorMessage(e) });
    } finally {
      setBuyingPack(null);
    }
  };

  const reasonText = !purchases && NATIVE_REASON_KEYS[reason] ? t(NATIVE_REASON_KEYS[reason]) : REASON_KEYS[reason] ? t(REASON_KEYS[reason]) : reason;
  const planSummary = `${active && reason !== "billing_off" ? `${tierName} · ` : ""}${reasonText}`;

  return (
    <>
      {/* Storage full-width meter */}
      <div className="flex flex-col gap-2.5 px-4 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <span className="text-[16px] font-[450] text-foreground">{t("sync.ready.storage")}</span>
          <span className="text-[14px] text-muted-foreground tabular">
            {used == null ? "—" : t("sync.storage.usedOfQuota", { used: bytes(used), quota: bytes(quota) })}
          </span>
        </div>
        {used != null ? (
          <>
            <div className="h-[6px] w-full overflow-hidden rounded-full bg-foreground/12" role="meter" aria-valuemin={0} aria-valuemax={quota} aria-valuenow={used} aria-label={t("sync.storage.meterAria")}>
              <div className={cn("h-full rounded-full transition-[width] duration-300", warning80 ? "bg-warning" : "bg-primary")} style={{ width: `${Math.max(pct, used ? 2 : 0)}%` }} />
            </div>
            {warning80 && (
              <span className="text-[12.5px] text-warning">
                {pct >= 100 ? t("sync.storage.fullWarning") : t("sync.storage.nearFullWarning")}
              </span>
            )}
          </>
        ) : (
          <span className="text-[13px] text-muted-foreground">{localizedStorageNote(st, active, t)}</span>
        )}
      </div>

      {/* AI credits full-width meter + side-by-side pack buttons */}
      {wallet && (
        <div className="flex flex-col gap-2.5 px-4 py-4">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[16px] font-[450] text-foreground">{t("sync.ready.aiCredits")}</span>
            <span className="text-[14.5px] font-medium text-foreground tabular">
              {t("sync.credits.left", { n: fmtNumber(wallet.totalRemaining ?? 0) })}
            </span>
          </div>
          {walletQuota(wallet) > 0 && (
            <div className="h-[6px] w-full overflow-hidden rounded-full bg-foreground/12" role="meter" aria-label={t("sync.credits.meterAria")} aria-valuemin={0} aria-valuemax={walletQuota(wallet)} aria-valuenow={wallet.monthlyRemaining ?? 0}>
              <div className={cn("h-full rounded-full transition-[width] duration-300", walletWarning80(wallet) ? "bg-warning" : "bg-primary")} style={{ width: `${Math.min(100, ((wallet.monthlyRemaining ?? 0) / walletQuota(wallet)) * 100)}%` }} />
            </div>
          )}
          <div className="text-[13px] text-muted-foreground tabular">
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
          </div>
          {walletWarning80(wallet) && (
            <span className="text-[12.5px] text-warning">{t("sync.credits.nearFullWarning")}</span>
          )}
          {purchases && (
            <div className="mt-1 grid grid-cols-2 gap-2.5">
              {webPacks.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={buyingPack !== null}
                  onClick={() => {
                    haptic("light");
                    void buyWebPack(p.id);
                  }}
                  className="inline-flex h-11 items-center justify-center gap-1.5 rounded-[var(--et-r-control)] bg-[var(--phone-wash)] px-3 text-[13.5px] font-medium text-foreground tabular transition-transform active:scale-[0.97] disabled:opacity-50"
                >
                  {buyingPack === p.id ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {t("sync.credits.packButton", { credits: fmtNumber(p.credits), price: fmtUsd(p.webPrice / 100, 0) })}
                </button>
              ))}
            </div>
          )}
          {!purchases && canBuyInApp() && storePacks.length > 0 && (
            <AppStoreCreditPacks packs={storePacks} onBought={() => void window.dispatchEvent(new Event(ACCOUNT_EVENT))} />
          )}
        </div>
      )}

      {/* Plan row */}
      <div className="px-4 py-4" data-plan-state={reason}>
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="text-[16px] font-[450] text-foreground">{t("sync.ready.plan")}</div>
            {(when || (purchases && active && storeManageNote(b))) && (
              <div className="mt-0.5 text-[13px] text-muted-foreground">
                {when}
                {when && purchases && active && storeManageNote(b) ? " · " : ""}
                {purchases && active && storeManageNote(b) ? localizedStoreSource(b, t) : ""}
              </div>
            )}
          </div>
          {canPortal || canChoose ? (
            <button
              type="button"
              disabled={openingPortal}
              onClick={() => {
                haptic("light");
                if (canPortal) void openPortal();
                else setChoosing(true);
              }}
              data-change-plan={!canPortal ? "" : undefined}
              className="inline-flex shrink-0 items-center gap-1 text-[14.5px] text-muted-foreground active:text-foreground disabled:opacity-50"
            >
              <span>{openingPortal ? t("sync.plan.opening") : planSummary}</span>
              <ChevronRight className="size-4 text-muted-foreground/50" />
            </button>
          ) : (
            <span className="shrink-0 text-[14.5px] text-muted-foreground">{planSummary}</span>
          )}
        </div>
        {appStore && active && b?.source === storeSource() && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <ChangeStorePlan st={st} onChanged={onChanged} />
          </div>
        )}
        {canChoose && (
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
        )}
      </div>
    </>
  );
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
      await openOutsideAsync(async () => decorateCloudUrl((await account.portal()).url));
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
      await openOutsideAsync(async () => decorateCloudUrl((await account.creditsCheckout(pack)).url));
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

/** What a purchase changes about an active plan; empty without one. */
function planSignature(a: AccountStatus): string {
  const sync = a.me?.sync;
  if (!sync?.active) return "";
  const b = a.billing;
  return JSON.stringify([sync.plan, sync.quotaBytes, b?.plan, b?.source, b?.status, b?.expires]);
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

  // The plan before checkout: an existing subscription isn't mistaken for the new one.
  const planBefore = useRef("");
  const bought = (a: AccountStatus | null) => !!a?.me?.sync.active && planSignature(a) !== planBefore.current;

  // While the checkout is open in the browser, look for the subscription every few seconds and on return.
  const waitingRef = useRef(waiting);
  waitingRef.current = waiting;
  const checking = useRef(false);
  const check = useCallback(async () => {
    if (!waitingRef.current || checking.current) return;
    checking.current = true;
    try {
      const a = await account.status().catch(() => null);
      if (!waitingRef.current || !bought(a)) return;
      waitingRef.current = false;
      setWaiting(false);
      toast.success(translate("sync.plan.toastActive"));
      onActive();
    } finally {
      checking.current = false;
    }
  }, [onActive]);
  useVisibleInterval(() => void check(), 3000, waiting);
  useEffect(() => {
    if (!waiting) return;
    window.addEventListener("focus", check);
    return () => window.removeEventListener("focus", check);
  }, [waiting, check]);
  useEffect(() => () => void (waitingRef.current = false), []);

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
              const a = await account.status({ fresh: true }).catch(() => null);
              setBusy(false);
              if (bought(a)) {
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
      <div className="settings-seg self-start" role="radiogroup" aria-label={t("sync.plan.billingIntervalAria")}>
        {(["yearly", "monthly"] as const).map((interval) => (
          <button
            key={interval}
            type="button"
            role="radio"
            aria-checked={plan === interval}
            data-plan-option={interval}
            onClick={() => setPlan(interval)}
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
                "flex flex-col items-start gap-1 rounded-[14px] phone:rounded-[12px] border bg-transparent phone:bg-[var(--et-tile-bg)] px-4 py-3.5 text-left transition-colors",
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
                const { url, opened } = await openOutsideAsync(async () => {
                  const [checkout, now] = await Promise.all([account.checkout(plan, tier), account.status({ fresh: true }).catch(() => st)]);
                  planBefore.current = planSignature(now);
                  return decorateCloudUrl(checkout.url);
                });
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
