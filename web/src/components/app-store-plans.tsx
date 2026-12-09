// Etude Sync plans from the store, in the iOS app (App Store) and the Android app (Google Play), via
// lib/storekit.ts. Prices, names and periods come from the store, localized for the person's country;
// storage and AI credits come from the Sync server's plan catalog. Apple asks for the plan's name, length
// and price, the auto-renewal terms, Terms and Privacy links, and a way to restore purchases next to the
// buy button (App Store Review Guideline 3.1.2); Google Play's subscription policy asks for the same terms
// and for how to cancel.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Loader2, X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import { toast } from "sonner";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { storePlan } from "@/lib/billing-ui";
import { openOutside } from "@/lib/account";
import { buy, buyCreditPack, inAppProductIds, loadProducts, manageSubscriptions, periodLabel, restore, storeSource, unavailableHere, type StoreProduct } from "@/lib/storekit";
import type { CreditPackId, Offering, SyncTier } from "@/lib/account";

export const TERMS_URL = "https://etude.study/terms";
export const PRIVACY_URL = "https://etude.study/privacy";

/** Primary pill button for Sync plans and credit packs. */
export const BRAND_BUTTON = "rounded-full bg-primary text-primary-foreground hover:bg-primary/90 active:scale-[0.98]";

/** One Sync tier as the plans page shows it; prices come from the store. */
export interface PlanTier { id: SyncTier; name: string; quotaLabel: string; monthlyCredits: number }

const TIER_COPY_KEYS: Record<SyncTier, { tag: string; features: [string, string] }> = {
  basic: { tag: "sync.plans.tier.basic.tag", features: ["sync.plans.tier.basic.feature1", "sync.plans.tier.basic.feature2"] },
  plus: { tag: "sync.plans.tier.plus.tag", features: ["sync.plans.tier.plus.feature1", "sync.plans.tier.plus.feature2"] },
  max: { tag: "sync.plans.tier.max.tag", features: ["sync.plans.tier.max.feature1", "sync.plans.tier.max.feature2"] },
};

/** Which tier and billing period a store product sells, from the server's map for this store. */
export const productPlan = (o: Offering | null | undefined, id: string) => storePlan(storeSource() === "google" ? o?.googleBasePlanTiers : o?.appleProductTiers, id);

/**
 * The plans page of the store apps: one card per tier in a row you swipe through, the billing period
 * on top, and one button for the card in view. Opened from "See plans" and "Change plan" in Settings → Sync.
 * `current` is the tier this store already bills for, so its card says so instead of selling it again.
 */
export function SyncPlansPage({ open, onOpenChange, offering, tiers, current, suggested, onActive }: {
  open: boolean;
  onOpenChange(open: boolean): void;
  offering: Offering | null | undefined;
  tiers: PlanTier[];
  current: SyncTier | null;
  suggested: SyncTier;
  onActive(): void | Promise<void>;
}) {
  const { t } = useI18n();
  const isGoogle = storeSource() === "google";
  const ids = inAppProductIds(offering);
  const [products, setProducts] = useState<StoreProduct[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [period, setPeriod] = useState<"monthly" | "yearly">("yearly");
  const [busy, setBusy] = useState<"buy" | "restore" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const order: SyncTier[] = ["basic", "plus", "max"];
  const start = current ? order[Math.min(order.indexOf(current) + 1, order.length - 1)] : suggested;
  const [idx, setIdx] = useState(0);
  const rail = useRef<HTMLDivElement>(null);
  const placed = useRef(false);

  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    setLoadError(null);
    setUnavailable(false);
    placed.current = false;
    loadProducts(ids)
      .then((ps) => live && setProducts(ps))
      .catch((e) => {
        if (!live) return;
        setUnavailable(unavailableHere(e));
        setLoadError((e as Error).message);
      });
    return () => {
      live = false;
    };
  }, [open, ids.join(",")]);

  const cards = tiers
    .map((tier) => {
      const product = products?.find((p) => {
        const pl = productPlan(offering, p.id);
        return pl.tier === tier.id && pl.interval === period;
      });
      const copy = TIER_COPY_KEYS[tier.id];
      return { ...tier, product, tag: t(copy.tag), features: copy.features.map((k) => t(k)) };
    })
    .filter((c) => !!c.product);
  const sel = cards[Math.min(idx, cards.length - 1)];

  const step = () => {
    const first = rail.current?.firstElementChild as HTMLElement | null;
    return first ? first.offsetWidth + 12 : 312;
  };
  const go = (i: number, smooth = true) => {
    setIdx(i);
    rail.current?.scrollTo({ left: i * step(), behavior: smooth ? "smooth" : "auto" });
  };
  // Open on the tier one up from the current plan (or the one that fits the collection).
  useLayoutEffect(() => {
    if (!open || placed.current || !cards.length || !rail.current) return;
    placed.current = true;
    go(Math.max(0, cards.findIndex((c) => c.id === start)), false);
  });

  const isCurrent = !!sel && sel.id === current;
  // Play Billing switches base plans only with the old purchase token, which the plugin doesn't pass yet.
  const viaStoreSettings = !!current && storeSource() === "google";

  const doBuy = async () => {
    if (!sel?.product) return;
    if (viaStoreSettings) return void manageSubscriptions()?.catch((e: Error) => setError(e.message));
    setBusy("buy");
    setError(null);
    try {
      const r = await buy(sel.product.id);
      if (r.status === "purchased") {
        if (r.sync?.active) {
          toast.success(current ? t("sync.plans.toast.switched", { name: sel.name }) : t("sync.plans.toast.active"));
          onOpenChange(false);
          await onActive();
        } else setError(t(isGoogle ? "sync.plans.error.notActiveYetGoogle" : "sync.plans.error.notActiveYetApple"));
      } else if (r.status === "pending") setError(t("sync.plans.error.pending"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const doRestore = async () => {
    setBusy("restore");
    setError(null);
    try {
      const r = await restore();
      if (r.cancelled) return;
      if (r.active) {
        toast.success(t("sync.plans.toast.active"));
        onOpenChange(false);
        await onActive();
      } else if (r.restoredDecks > 0) {
        toast.success(t("sync.plans.restore.decksRestored", { count: r.restoredDecks, n: fmtNumber(r.restoredDecks) }));
        onOpenChange(false);
        await onActive();
      } else if (r.errors.length) setError(r.errors[0]);
      else setError(t(r.found ? (isGoogle ? "sync.plans.restore.endedGoogle" : "sync.plans.restore.endedApple") : (isGoogle ? "sync.plans.restore.noneGoogle" : "sync.plans.restore.noneApple")));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const cta = !sel
    ? t("sync.plans.cta.subscribe")
    : isCurrent
      ? t("sync.plans.cta.current", { name: sel.name })
      : viaStoreSettings
        ? t("sync.plans.cta.switchGooglePlay", { name: sel.name })
        : t(period === "yearly" ? "sync.plans.cta.getYearly" : "sync.plans.cta.getMonthly", { name: sel.name, price: sel.product!.displayPrice });
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-sync-plans
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-background pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)] text-foreground outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom"
        >
          <div className="flex items-center justify-between px-5">
            <DialogPrimitive.Close className="flex size-11 items-center justify-center rounded-full border bg-card text-foreground" aria-label={t("sync.plans.closeAria")}>
              <X className="size-[18px]" />
            </DialogPrimitive.Close>
            <button type="button" className="text-sm text-muted-foreground disabled:opacity-50" disabled={!!busy} onClick={() => void doRestore()} data-restore>
              {busy === "restore" ? t("sync.plans.restoring") : t("sync.plans.restorePurchases")}
            </button>
          </div>

          <div className="flex flex-col gap-1.5 px-5 pt-3 text-center">
            <DialogPrimitive.Title className="score-serif score-display text-[34px] leading-[1.1]">{t("sync.plans.title")}</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-[15px] text-muted-foreground">
              {current ? t("sync.plans.descriptionChange") : t("sync.plans.descriptionNew")}
            </DialogPrimitive.Description>
          </div>

          <div role="radiogroup" aria-label={t("sync.plans.billingPeriodAria")} className="mt-4 flex self-center rounded-full border bg-card p-1">
            {(["monthly", "yearly"] as const).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={period === i}
                data-plan-option={i}
                onClick={() => setPeriod(i)}
                className={cn("h-10 rounded-full px-4 text-sm font-medium", period === i ? "bg-foreground text-background" : "text-muted-foreground")}
              >
                {i === "yearly" ? t("sync.plans.period.yearly") : t("sync.plans.period.monthly")}
              </button>
            ))}
          </div>

          {products === null && !loadError && (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> {t("sync.plans.loading")}
            </div>
          )}
          {loadError && <p className={cn("px-5 pt-6 text-center text-sm", unavailable ? "text-muted-foreground" : "text-destructive")} data-plans-unavailable={unavailable || undefined}>{loadError}</p>}
          {products && !cards.length && <p className="px-5 pt-6 text-center text-sm text-muted-foreground" data-plans-empty>{t(isGoogle ? "sync.plans.emptyGoogle" : "sync.plans.emptyApple")}</p>}

          {!!cards.length && (
            <>
              <div
                ref={rail}
                onScroll={(e) => {
                  const i = Math.round(e.currentTarget.scrollLeft / step());
                  if (i !== idx && i >= 0 && i < cards.length) setIdx(i);
                }}
                className="mt-5 flex shrink-0 snap-x snap-mandatory gap-3 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                style={{ paddingInline: "calc(50% - min(150px, 40vw))" }}
              >
                {cards.map((c, i) => (
                  <article
                    key={c.id}
                    data-tier-card={c.id}
                    aria-current={i === idx || undefined}
                    className={cn("flex w-[min(300px,80vw)] shrink-0 snap-center flex-col rounded-3xl border bg-card p-[22px] transition-colors", i === idx ? "border-foreground/30" : "border-border")}
                  >
                    <div className="flex items-center justify-between gap-2.5">
                      <h2 className="score-serif text-[2rem] leading-[1.1]">{c.name}</h2>
                      {c.id === current && (
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[13px]">
                          <span className="size-[7px] rounded-full bg-[#f472b6]" />
                          {t("sync.plans.yourPlan")}
                        </span>
                      )}
                    </div>
                    <p className="min-h-10 text-sm font-medium text-muted-foreground">{c.tag}</p>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="whitespace-nowrap text-[30px] font-semibold tracking-tight tabular-nums">{c.product!.displayPrice}</span>
                      <span className="text-[15px] text-muted-foreground">{period === "yearly" ? t("sync.plans.perYear") : t("sync.plans.perMonth")}</span>
                    </div>
                    <span className="text-[13px] text-muted-foreground">{period === "yearly" ? t("sync.plans.billedYearly") : t("sync.plans.billedMonthly")}</span>
                    <div className="mt-4 grid grid-cols-2 gap-2.5 border-t pt-4">
                      <div className="flex flex-col">
                        <span className="score-serif whitespace-nowrap text-[30px] leading-[1.1]">{c.quotaLabel}</span>
                        <span className="text-[13px] text-muted-foreground">{t("sync.plans.encryptedStorage")}</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="score-serif whitespace-nowrap text-[30px] leading-[1.1]">{fmtNumber(c.monthlyCredits)}</span>
                        <span className="text-[13px] text-muted-foreground">{t("sync.plans.aiCreditsPerMonth")}</span>
                      </div>
                    </div>
                    <ul className="mt-4 flex flex-col gap-2 text-sm">
                      {c.features.map((f) => (
                        <li key={f} className="flex items-start gap-2.5">
                          <Check className="mt-0.5 size-[18px] shrink-0 text-muted-foreground" strokeWidth={1.8} />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>

              <div className="mt-3 flex justify-center gap-1">
                {cards.map((c, i) => (
                  <button key={c.id} type="button" aria-label={t("sync.plans.showTierAria", { name: c.name })} onClick={() => go(i)} className="flex h-6 w-7 items-center justify-center" data-tier-dot={c.id}>
                    <span className={cn("block h-2 rounded-full transition-[width]", i === idx ? "w-[22px] bg-[#f472b6]" : "w-2 bg-foreground/25")} />
                  </button>
                ))}
              </div>
            </>
          )}

          <div className="mt-auto flex flex-col gap-2 px-5 pt-6">
            {error && <p className="text-center text-sm text-destructive" role="alert">{error}</p>}
            <Button
              className={cn("h-[52px] rounded-full text-[17px] font-semibold", isCurrent ? "border bg-transparent text-muted-foreground shadow-none hover:bg-transparent" : BRAND_BUTTON)}
              disabled={!sel || isCurrent || !!busy}
              onClick={() => void doBuy()}
              data-subscribe
            >
              {busy === "buy" && <Loader2 className="size-4 animate-spin" />}
              {cta}
            </Button>
            <p className="text-center text-[13px] text-muted-foreground">
              {isCurrent ? t("sync.plans.swipeMore") : t(isGoogle ? "sync.plans.renewsNoteGoogle" : "sync.plans.renewsNoteApple")}
            </p>
            <div className="flex justify-center gap-5 pt-1 text-[13px]">
              <button type="button" className="text-muted-foreground underline underline-offset-4" onClick={() => openOutside(TERMS_URL)}>{t("sync.plans.termsOfUse")}</button>
              <button type="button" className="text-muted-foreground underline underline-offset-4" onClick={() => openOutside(PRIVACY_URL)}>{t("sync.plans.privacyPolicy")}</button>
            </div>
            <p className="pt-2 text-[12px] leading-relaxed text-muted-foreground" data-subscription-terms>
              {sel?.product ? `${t("sync.plans.termsPricePrefix", { name: sel.name, price: sel.product.displayPrice, period: periodLabel(sel.product.period) })} ` : ""}
              {t(isGoogle ? "sync.plans.termsBodyGoogle" : "sync.plans.termsBodyApple")}
            </p>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** For an account whose Sync came from the App Store: the system's subscription sheet, and Restore Purchases. */
export function AppStoreManage({ onChanged }: { onChanged(): void | Promise<void> }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" className="h-10" onClick={() => void manageSubscriptions()?.catch((e: Error) => toast.error(t("sync.plans.error.openSubscriptions"), { description: e.message }))}>
        {t("sync.plans.manageSubscription")}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className="h-10"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await restore();
            if (!r.cancelled) {
              if (r.active) toast.success(t("sync.plans.toast.active"));
              else if (r.restoredDecks > 0) toast.success(t("sync.plans.restore.decksRestored", { count: r.restoredDecks, n: fmtNumber(r.restoredDecks) }));
              else if (r.errors.length) toast.error(t("sync.plans.error.restore"), { description: r.errors[0] });
              await onChanged();
            }
          } catch (e) {
            toast.error(t("sync.plans.error.restore"), { description: (e as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="size-4 animate-spin" />} {t("sync.plans.restorePurchases")}
      </Button>
    </div>
  );
}

/**
 * Prepaid AI credit packs from the App Store or Google Play (prices come from the store, localized):
 * a "Buy AI credits" button that opens a sheet with one row per pack.
 */
export function AppStoreCreditPacks({ packs, onBought }: { packs: { productId: string; pack: CreditPackId }[]; onBought(): void | Promise<void> }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState<StoreProduct[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const isGoogle = storeSource() === "google";

  useEffect(() => {
    if (!open) return;
    let live = true;
    setError(null);
    setLoadError(null);
    loadProducts(packs.map((x) => x.productId))
      .then((ps) => {
        if (live) setProducts(ps);
      })
      .catch((e) => {
        if (live) setLoadError((e as Error).message);
      });
    return () => {
      live = false;
    };
  }, [open, packs.map((x) => x.productId).join(",")]);

  const handleBuy = async (productId: string) => {
    setBusy(productId);
    setError(null);
    try {
      const r = await buyCreditPack(productId);
      if (r.status === "purchased") {
        toast.success(r.credits ? t("sync.plans.credits.toastAddedCount", { count: r.credits, n: fmtNumber(r.credits) }) : t("sync.plans.credits.toastAdded"));
        setOpen(false);
        await onBought();
      } else if (r.status === "pending") {
        setError(t("sync.plans.credits.errorPending"));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  // Smallest pack first; the pack id carries its size (pack_10k, pack_50k).
  const size = (id: string) => Number(packs.find((p) => p.productId === id)?.pack.replace(/\D/g, "") ?? 0) * 1000;
  const rows = [...(products ?? [])].sort((a, b) => size(a.id) - size(b.id));
  return (
    <>
      <div>
        <Button size="sm" className={cn("phone:h-10 h-8", BRAND_BUTTON)} onClick={() => setOpen(true)} data-buy-credits>
          {t("sync.plans.credits.buyButton")}
        </Button>
      </div>
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Content
            data-credit-packs
            className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-background px-5 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)] text-foreground outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom"
          >
            <DialogPrimitive.Close className="flex size-11 items-center justify-center self-start rounded-full border bg-card" aria-label={t("sync.plans.closeAria")}>
              <X className="size-[18px]" />
            </DialogPrimitive.Close>
            <div className="flex flex-col gap-1.5 pt-3 text-center">
              <DialogPrimitive.Title className="score-serif score-display text-[34px] leading-[1.1]">{t("sync.plans.credits.title")}</DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-[15px] text-muted-foreground">
                {t("sync.plans.credits.description")}
              </DialogPrimitive.Description>
            </div>

            <div className="mx-auto mt-6 flex w-full max-w-md flex-col gap-3">
              {products === null && !loadError && (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> {t("sync.plans.credits.loading")}
                </div>
              )}
              {loadError && <p className="py-6 text-center text-sm text-muted-foreground">{loadError}</p>}
              {products && !rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{t(isGoogle ? "sync.plans.credits.emptyGoogle" : "sync.plans.credits.emptyApple")}</p>}
              {rows.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  disabled={!!busy}
                  onClick={() => void handleBuy(p.id)}
                  data-credit-pack={p.id}
                  className="flex items-center gap-4 rounded-3xl border bg-card px-5 py-4 text-left transition-colors hover:border-foreground/30 disabled:opacity-60"
                >
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="score-serif text-[30px] leading-[1.1] tabular-nums">{size(p.id) ? fmtNumber(size(p.id)) : p.displayName}</span>
                    <span className="text-[13px] text-muted-foreground">{t("sync.plans.credits.oneTimeLabel")}</span>
                  </span>
                  <span className={cn("inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full px-4 text-[15px] font-semibold tabular-nums", BRAND_BUTTON)}>
                    {busy === p.id && <Loader2 className="size-4 animate-spin" />}
                    {p.displayPrice}
                  </span>
                </button>
              ))}
              {error && <p className="text-center text-sm text-destructive" role="alert">{error}</p>}
            </div>

            <div className="mx-auto mt-auto flex w-full max-w-md flex-col gap-2 pt-8 text-center text-[13px] text-muted-foreground">
              <p>{t("sync.plans.credits.usageNote")}</p>
              <p>{t(isGoogle ? "sync.plans.credits.chargeNoteGoogle" : "sync.plans.credits.chargeNoteApple")}</p>
              <div className="flex justify-center gap-5 pt-1">
                <button type="button" className="underline underline-offset-4" onClick={() => openOutside(TERMS_URL)}>{t("sync.plans.termsOfUse")}</button>
                <button type="button" className="underline underline-offset-4" onClick={() => openOutside(PRIVACY_URL)}>{t("sync.plans.privacyPolicy")}</button>
              </div>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
