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
import { fmtNumber } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { storePlan } from "@/lib/billing-ui";
import { openOutside } from "@/lib/account";
import { buy, buyCreditPack, inAppProductIds, loadProducts, manageSubscriptions, periodLabel, restore, storeSource, unavailableHere, type StoreProduct } from "@/lib/storekit";
import type { CreditPackId, Offering, SyncTier } from "@/lib/account";

export const TERMS_URL = "https://etude.study/terms";
export const PRIVACY_URL = "https://etude.study/privacy";

/** Etude's pink (the ε in the icon), for the buttons that sell: the same in every theme. */
export const BRAND_BUTTON = "bg-[#f472b6] text-[#1b1b1a] shadow-[0_2px_0_color-mix(in_oklab,#f472b6_70%,black)] hover:bg-[#f472b6] hover:brightness-105 active:translate-y-px";

/** The words that change between the two stores. */
function storeWords() {
  if (storeSource() === "google")
    return {
      store: "Google Play",
      account: "Google Play account",
      manage: "Manage or cancel it anytime in the Play Store: Payments & subscriptions → Subscriptions.",
      none: "No Etude Sync subscription on this Google account.",
      ended: "The Google Play subscription on this Google account has ended.",
    };
  return {
    store: "The App Store",
    account: "Apple Account",
    manage: "Manage or cancel it anytime in your Apple Account settings.",
    none: "No Etude Sync subscription on this Apple Account.",
    ended: "The App Store subscription on this Apple Account has ended.",
  };
}

/** One Sync tier as the plans page shows it; prices come from the store. */
export interface PlanTier { id: SyncTier; name: string; quotaLabel: string; monthlyCredits: number }

const TIER_COPY: Record<SyncTier, { tag: string; features: string[] }> = {
  basic: { tag: "For everyday decks", features: ["Every device in step, end-to-end encrypted", "AI grading, feedback and Ask Etude"] },
  plus: { tag: "For decks full of audio and images", features: ["Everything in Basic", "Room for language audio, photos and 3D models"] },
  max: { tag: "For big libraries and heavy AI use", features: ["Everything in Plus", "The most storage and AI credits"] },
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
  const w = storeWords();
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
    .map((t) => {
      const product = products?.find((p) => {
        const pl = productPlan(offering, p.id);
        return pl.tier === t.id && pl.interval === period;
      });
      return { ...t, product, ...TIER_COPY[t.id] };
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
          toast.success(current ? `You're on ${sel.name} now` : "Etude Sync is on");
          onOpenChange(false);
          await onActive();
        } else setError(`${w.store} took the purchase, but Sync isn't on yet. Try Restore in a moment.`);
      } else if (r.status === "pending") setError("The purchase is waiting for approval. Sync turns on once it's approved.");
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
        toast.success("Etude Sync is on");
        onOpenChange(false);
        await onActive();
      } else if (r.errors.length) setError(r.errors[0]);
      else setError(r.found ? w.ended : w.none);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const cta = !sel ? "Subscribe" : isCurrent ? `You're on ${sel.name}` : viaStoreSettings ? `Switch to ${sel.name} in Google Play` : `Get ${sel.name} · ${sel.product!.displayPrice}${period === "yearly" ? " a year" : " a month"}`;
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          data-sync-plans
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-background pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)] text-foreground outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom"
        >
          <div className="flex items-center justify-between px-5">
            <DialogPrimitive.Close className="flex size-11 items-center justify-center rounded-full border bg-card text-foreground" aria-label="Close">
              <X className="size-[18px]" />
            </DialogPrimitive.Close>
            <button type="button" className="text-sm text-muted-foreground disabled:opacity-50" disabled={!!busy} onClick={() => void doRestore()} data-restore>
              {busy === "restore" ? "Restoring…" : "Restore Purchases"}
            </button>
          </div>

          <div className="flex flex-col gap-1.5 px-5 pt-3 text-center">
            <DialogPrimitive.Title className="score-serif score-display text-[34px] leading-[1.1]">Get more out of Etude</DialogPrimitive.Title>
            <DialogPrimitive.Description className="text-[15px] text-muted-foreground">
              {current ? "Swipe to compare. You can change any time." : "Encrypted sync on every device, plus monthly AI credits."}
            </DialogPrimitive.Description>
          </div>

          <div role="radiogroup" aria-label="Billing period" className="mt-4 flex self-center rounded-full border bg-card p-1">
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
                {i === "yearly" ? "Yearly" : "Monthly"}
              </button>
            ))}
          </div>

          {products === null && !loadError && (
            <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Loading plans…
            </div>
          )}
          {loadError && <p className={cn("px-5 pt-6 text-center text-sm", unavailable ? "text-muted-foreground" : "text-destructive")} data-plans-unavailable={unavailable || undefined}>{loadError}</p>}
          {products && !cards.length && <p className="px-5 pt-6 text-center text-sm text-muted-foreground" data-plans-empty>{w.store} didn't return any plans. Try again later.</p>}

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
                          Your plan
                        </span>
                      )}
                    </div>
                    <p className="min-h-10 text-sm font-medium text-muted-foreground">{c.tag}</p>
                    <div className="mt-1.5 flex items-baseline gap-1.5">
                      <span className="whitespace-nowrap text-[30px] font-semibold tracking-tight tabular-nums">{c.product!.displayPrice}</span>
                      <span className="text-[15px] text-muted-foreground">{period === "yearly" ? "/ year" : "/ month"}</span>
                    </div>
                    <span className="text-[13px] text-muted-foreground">{period === "yearly" ? "Billed once a year" : "Billed every month"}</span>
                    <div className="mt-4 grid grid-cols-2 gap-2.5 border-t pt-4">
                      <div className="flex flex-col">
                        <span className="score-serif whitespace-nowrap text-[30px] leading-[1.1]">{c.quotaLabel}</span>
                        <span className="text-[13px] text-muted-foreground">encrypted storage</span>
                      </div>
                      <div className="flex flex-col">
                        <span className="score-serif whitespace-nowrap text-[30px] leading-[1.1]">{fmtNumber(c.monthlyCredits)}</span>
                        <span className="text-[13px] text-muted-foreground">AI credits a month</span>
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
                  <button key={c.id} type="button" aria-label={`Show ${c.name}`} onClick={() => go(i)} className="flex h-6 w-7 items-center justify-center" data-tier-dot={c.id}>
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
              {isCurrent ? "Swipe for more storage and AI credits." : `Renews automatically. Cancel anytime in your ${w.account}.`}
            </p>
            <div className="flex justify-center gap-5 pt-1 text-[13px]">
              <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={() => openOutside(TERMS_URL)}>Terms of Use</button>
              <button type="button" className="text-muted-foreground underline-offset-4 hover:underline" onClick={() => openOutside(PRIVACY_URL)}>Privacy Policy</button>
            </div>
            <p className="pt-2 text-[12px] leading-relaxed text-muted-foreground" data-subscription-terms>
              {sel?.product ? `${sel.name}: ${sel.product.displayPrice} every ${periodLabel(sel.product.period)}. ` : ""}
              Payment is charged to your {w.account} when you confirm the purchase. The subscription renews automatically at the same price unless you cancel it at least 24 hours before the end of the current period, and the renewal is charged within the 24 hours before the period ends. {w.manage} Sync is linked to the Etude account you're signed in to and works on all your devices.
            </p>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** For an account whose Sync came from the App Store: the system's subscription sheet, and Restore Purchases. */
export function AppStoreManage({ onChanged }: { onChanged(): void | Promise<void> }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" className="h-10" onClick={() => void manageSubscriptions()?.catch((e: Error) => toast.error("Couldn't open subscriptions", { description: e.message }))}>
        Manage subscription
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
            if (!r.cancelled) await onChanged();
          } catch (e) {
            toast.error("Couldn't restore", { description: (e as Error).message });
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy && <Loader2 className="size-4 animate-spin" />} Restore Purchases
      </Button>
    </div>
  );
}

/**
 * Prepaid AI credit packs from the App Store or Google Play (prices come from the store, localized):
 * a "Buy AI credits" button that opens a sheet with one row per pack.
 */
export function AppStoreCreditPacks({ packs, onBought }: { packs: { productId: string; pack: CreditPackId }[]; onBought(): void | Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [products, setProducts] = useState<StoreProduct[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const w = storeWords();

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
        toast.success(r.credits ? `Added ${fmtNumber(r.credits)} AI credits` : "Credits added");
        setOpen(false);
        await onBought();
      } else if (r.status === "pending") {
        setError("The purchase is waiting for approval. Credits are added once it's approved.");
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
          Buy AI credits
        </Button>
      </div>
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Portal>
          <DialogPrimitive.Content
            data-credit-packs
            className="fixed inset-0 z-50 flex flex-col overflow-y-auto overscroll-contain bg-background px-5 pt-[calc(env(safe-area-inset-top)+12px)] pb-[calc(env(safe-area-inset-bottom)+20px)] text-foreground outline-none data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom"
          >
            <DialogPrimitive.Close className="flex size-11 items-center justify-center self-start rounded-full border bg-card" aria-label="Close">
              <X className="size-[18px]" />
            </DialogPrimitive.Close>
            <div className="flex flex-col gap-1.5 pt-3 text-center">
              <DialogPrimitive.Title className="score-serif score-display text-[34px] leading-[1.1]">More AI credits</DialogPrimitive.Title>
              <DialogPrimitive.Description className="text-[15px] text-muted-foreground">
                For when the month's credits run out. Prepaid credits never expire.
              </DialogPrimitive.Description>
            </div>

            <div className="mx-auto mt-6 flex w-full max-w-md flex-col gap-3">
              {products === null && !loadError && (
                <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" /> Loading credit packs…
                </div>
              )}
              {loadError && <p className="py-6 text-center text-sm text-muted-foreground">{loadError}</p>}
              {products && !rows.length && <p className="py-6 text-center text-sm text-muted-foreground">{w.store} didn't return any credit packs. Try again later.</p>}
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
                    <span className="text-[13px] text-muted-foreground">AI credits, one-time</span>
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
              <p>Credits pay for AI grading of open answers and drawings, feedback and Ask Etude. Etude spends your monthly credits first, then these.</p>
              <p>A one-time purchase charged to your {w.account}. It doesn't renew.</p>
              <div className="flex justify-center gap-5 pt-1">
                <button type="button" className="underline-offset-4 hover:underline" onClick={() => openOutside(TERMS_URL)}>Terms of Use</button>
                <button type="button" className="underline-offset-4 hover:underline" onClick={() => openOutside(PRIVACY_URL)}>Privacy Policy</button>
              </div>
            </div>
          </DialogPrimitive.Content>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </>
  );
}
