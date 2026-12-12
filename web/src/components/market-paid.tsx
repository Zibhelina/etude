// The paid side of the Market: paid deck tiles and their detail, the Library of purchased decks,
// Selling (creator onboarding, listings, sales) and Review for admins.
// Store rule: the iOS and Android apps never sell. They show no prices, no buy buttons and no links
// to buy; only the Library of decks the account already owns.
import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, Check, Download, ExternalLink, Layers, Loader2, RefreshCw, ShoppingBag, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CoverGallery, MediaGallery, mediaForDevice, prefetchMediaUrls } from "@/components/market-gallery";
import { AGE_CELL, DetailLayout, niceDate, paragraphs, withSlot, type InfoCell } from "@/components/market-detail";
import { Comments, socialCells, TileCounts, useEntryStats, Votes } from "@/components/market-social";
import type { EntryCounts } from "@/lib/market-social";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { appleDecks, buyDeck, restore, STOREKIT_EVENT, type AppleDeck } from "@/lib/storekit";
import { account, bytes, IMMEDIATE_ACCESS_TEXT, money, openOutside, openOutsideAsync, type Creator, type LibraryItem, type Listing, type PaidEntry, type RevokedItem, type Sales } from "@/lib/account";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { etudeFetch } from "@/lib/transport";
import { api } from "@/lib/api";
import { canShowPurchases, isIOSApp } from "@/lib/platform";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { isOfficial, OfficialSeal } from "@/components/market-official";
import { TitledCover } from "@/components/market-titled";
import { buyerCountriesFor, countryList, countryName } from "@/lib/market-region";
import { useRetainedValue } from "@/lib/motion-presence";

const msg = (e: unknown) => (e instanceof Error ? e.message : t("market.error.requestFailed"));
/** Selling needs two-step sign-in (or a passkey): the server answers `two_factor_required` until the account has one. */
const needsTwoFactor = (e: unknown) => (e as { code?: unknown } | null)?.code === "two_factor_required";
const openAccountSettings = () => navigate("/settings#account");

/** The Selling tab before a Stripe account is set up: what selling means, in three steps, then the setup itself. */
function SellPitch({ again, country, setCountry, busy, disabled, onStart }: { again?: boolean; country?: string; setCountry?(c: string): void; busy: boolean; disabled?: boolean; onStart?(): void }) {
  const { t } = useI18n();
  return (
    <section className="mk-panel mk-sell" data-creator-setup={onStart ? (again ? "again" : "new") : undefined}>
      <div className="min-w-0">
        <div className="mk-eyebrow">{t("market.tab.selling")}</div>
        <h2 className="mk-serif">{again ? t("market.selling.setupAgainTitle") : t("market.selling.pitchTitle")}</h2>
        {again && <p className="mb-4 max-w-prose rounded-[14px] border border-warning/35 bg-warning/10 px-3.5 py-2.5 text-sm text-foreground/90" data-setup-again>{t("market.selling.setupAgainNotice")}</p>}
        <p className="mk-sell-lead">{t("market.selling.pitchLead")}</p>
        <ol className="mk-steps">
          <li><b>{t("market.selling.step1Title")}</b><span>{t("market.selling.step1Body")}</span></li>
          <li><b>{t("market.selling.step2Title")}</b><span>{t("market.selling.step2Body")}</span></li>
          <li><b>{t("market.selling.step3Title")}</b><span>{t("market.selling.step3Body")}</span></li>
        </ol>
        {onStart && setCountry ? (
          <>
            <div className="flex flex-wrap items-end gap-2.5">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                {t("market.selling.countryLabel")}
                <Select value={country} onValueChange={setCountry}>
                  <SelectTrigger className="h-10 w-56"><SelectValue /></SelectTrigger>
                  <SelectContent>{COUNTRIES.map((code) => <SelectItem key={code} value={code}>{t(`market.country.${code}`)}</SelectItem>)}</SelectContent>
                </Select>
              </label>
              <Button className="h-10 gap-1.5" disabled={disabled} data-start-selling onClick={onStart}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />} {t("market.selling.setupWithStripe")}
              </Button>
            </div>
            <p className="mt-3 text-xs text-muted-foreground">{t("market.selling.eligibleCountries")}</p>
          </>
        ) : (
          <div className="flex flex-wrap items-center gap-3">
            <Button className="h-10" onClick={() => navigate("/settings#account")}>{t("market.selling.signInToStart")}</Button>
            <span className="text-xs text-muted-foreground">{t("market.selling.tiedToAccount")}</span>
          </div>
        )}
      </div>
    </section>
  );
}

// ── paid tiles in Browse ────────────────────────────────────────
/** The deck's cover, or its first sample cards when it has none. Fills whatever frame it's put in. */
export function PaidCover({ entry }: { entry: PaidEntry }) {
  const { t } = useI18n();
  if (entry.cover) return <TitledCover src={entry.cover} local={false} eyebrow={t("market.kind.deck")} name={entry.name} official={isOfficial(entry.author, entry.soldBy)} />;
  return (
    <div className="flex size-full min-w-0 flex-col justify-center gap-2 overflow-hidden bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_14%,var(--et-tile-bg))_0%,var(--et-tile-bg)_52%,var(--et-tile-elevated)_100%)] p-4">
      {(entry.preview.length ? entry.preview : [{ fields: { front: entry.name } }]).slice(0, 2).map((p: any, i: number) => (
        <div key={i} className="mk-serif truncate rounded-[12px] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-3.5 py-2.5 text-[14.5px] text-foreground" style={{ marginLeft: i * 10, opacity: 1 - i * 0.28 }}>
          {String(Object.values(p.fields ?? {})[0] ?? entry.name).replace(/<[^>]+>/g, "")}
        </div>
      ))}
    </div>
  );
}

/** Owned, or the price where purchases may be shown; nothing in the store apps. */
export function PriceMark({ entry }: { entry: PaidEntry }) {
  const { t } = useI18n();
  if (entry.owned) return <span className="mk-state"><BadgeCheck className="size-3.5" />{t("market.state.owned")}</span>;
  if (!canShowPurchases()) return null;
  return <span className="mk-price paid" data-price>{money(entry.price, entry.currency)}</span>;
}

export function PaidTile({ entry, counts, onOpen }: { entry: PaidEntry; counts?: EntryCounts; onOpen(): void }) {
  const { t } = useI18n();
  const items = entry.summary?.items ?? 0;
  return (
    <button type="button" onClick={onOpen} data-paid={entry.id} className="mk-tile">
      <div className="mk-cover" data-hs-anchor><PaidCover entry={entry} /></div>
      <div className="mk-tile-body">
        <div className="mk-tile-title">
          <b>{entry.name}{isOfficial(entry.author, entry.soldBy) && <OfficialSeal className="mk-seal-title" />}</b>
          {entry.installed === "installed" ? <span className="mk-state"><Check className="size-3.5" strokeWidth={3} />{t("market.state.installed")}</span> : entry.installed === "update" ? <span className="mk-state update">{t("market.state.update")}</span> : <PriceMark entry={entry} />}
        </div>
        <p>{firstSentence(entry.description) || t("market.kind.deck")}</p>
        <div className="mk-tile-meta"><span>{t("market.count.cards", { count: items, n: fmtNumber(items) })}</span>{!isOfficial(entry.author, entry.soldBy) && <><span aria-hidden="true">·</span><span>{entry.author}</span></>}<TileCounts c={counts} /></div>
      </div>
    </button>
  );
}

const firstSentence = (d: string) => {
  let s = (d || "").split(/(?<=[.!?])\s/)[0] ?? "";
  if (s.length > 120) s = s.slice(0, 117).replace(/\s\S*$/, "") + "…";
  return s;
};

/** Module-level paid gallery cache + hover prefetcher so PaidDetail renders showcase screenshots with zero waterfall. */
const paidShotsCache = new Map<string, string[]>();
const paidShotsPending = new Map<string, Promise<string[]>>();

export function getCachedPaidMedia(slug: string): string[] | null {
  return paidShotsCache.get(slug) ?? null;
}

export function prefetchPaidGallery(slug: string, warmImages = 3): Promise<string[]> {
  const cached = paidShotsCache.get(slug);
  if (cached) {
    if (warmImages > 0) {
      prefetchMediaUrls(mediaForDevice(cached).filter((i) => !/\.(mp4|webm)$/.test(cached[i])).slice(0, warmImages).map((i) => api.paidMediaUrl(slug, i)), warmImages);
    }
    return Promise.resolve(cached);
  }
  let p = paidShotsPending.get(slug);
  if (!p) {
    p = api.paidMedia(slug)
      .then((r) => {
        paidShotsCache.set(slug, r.media);
        if (warmImages > 0 && r.media.length) {
          prefetchMediaUrls(mediaForDevice(r.media).filter((i) => !/\.(mp4|webm)$/.test(r.media[i])).slice(0, warmImages).map((i) => api.paidMediaUrl(slug, i)), warmImages);
        }
        return r.media;
      })
      .catch(() => [])
      .finally(() => paidShotsPending.delete(slug));
    paidShotsPending.set(slug, p);
  }
  return p;
}

/** A paid deck's page in the Market: the same layout as a free entry, with Buy where purchases may be shown. */
export function PaidDetail({ entry, signedIn, menu, notice, onBack, onChanged }: { entry: PaidEntry; signedIn: boolean; menu?: React.ReactNode; notice?: React.ReactNode; onBack(): void; onChanged(): void }) {
  const { t, locale } = useI18n();
  const [busy, setBusy] = useState<null | "buy" | "install" | "restore">(null);
  const [confirming, setConfirming] = useState(false);
  const [askingRegion, setAskingRegion] = useState(false);
  // Creators' decks are sold only to some countries (the server's marketRules); null when sold everywhere.
  const [serverCountries, setServerCountries] = useState<string[] | null>(null);
  const regions = buyerCountriesFor(entry, serverCountries);
  useEffect(() => {
    if (entry.soldBy === "etude" || entry.owned || !canShowPurchases()) return;
    let live = true;
    account.status().then((st) => { const c = st.offering?.marketRules?.buyerCountries; if (live && c?.length) setServerCountries(c); }).catch(() => {});
    return () => { live = false; };
  }, [entry.soldBy, entry.owned]);
  // In the iPhone app, a deck Etude also sells on the App Store is bought there, at the App Store's price.
  const [apple, setApple] = useState<AppleDeck | null>(null);
  const [shots, setShots] = useState<string[] | null>(() => getCachedPaidMedia(entry.id));
  useEffect(() => {
    const cached = getCachedPaidMedia(entry.id);
    if (cached) {
      setShots(cached);
      return;
    }
    let live = true;
    prefetchPaidGallery(entry.id, 3).then((media) => { if (live) setShots(media); }).catch(() => { if (live) setShots([]); });
    return () => { live = false; };
  }, [entry.id]);
  useEffect(() => {
    if (canShowPurchases() || entry.owned) return;
    let live = true;
    appleDecks().then((ds) => { if (live) setApple(ds.find((d) => d.listing === entry.listing && d.product) ?? null); }).catch(() => {});
    return () => { live = false; };
  }, [entry.listing, entry.owned, signedIn]);
  const restorePurchases = async () => {
    if (!signedIn) {
      toast(t("market.paid.restoreSignIn"));
      navigate("/settings#account");
      return;
    }
    setBusy("restore");
    try {
      const r = await restore();
      if (r.cancelled) return;
      if (r.restoredDecks > 0) {
        toast.success(t("sync.plans.restore.decksRestored", { count: r.restoredDecks, n: fmtNumber(r.restoredDecks) }));
        onChanged();
      } else if (r.active) {
        toast.success(t("sync.plans.toast.active"));
        onChanged();
      } else if (r.errors.length) {
        toast.error(t("sync.plans.error.restore"), { description: r.errors[0] });
      } else {
        toast(t("market.paid.restoreNone"));
      }
    } catch (e) {
      toast.error(t("sync.plans.error.restore"), { description: msg(e) });
    } finally {
      setBusy(null);
    }
  };
  const buyInApp = async () => {
    if (!apple) return;
    if (!signedIn) return navigate("/settings#account");
    setBusy("buy");
    try {
      const r = await buyDeck(apple.productId);
      if (r.status === "purchased") {
        toast.success(t("market.paid.purchasedToast", { name: entry.name }), { description: t("market.paid.purchasedToastDesc") });
        onChanged();
      } else if (r.status === "pending") toast(t("market.paid.pendingToast"), { description: t("market.paid.pendingToastDesc") });
    } catch (e) {
      toast.error(t("market.paid.purchaseFailed"), { description: msg(e) });
    } finally {
      setBusy(null);
    }
  };
  const buy = async (regionConfirmed = false) => {
    if (!signedIn) return navigate("/settings#account");
    // Checkout can't limit the billing country and a payment from elsewhere is refunded, so ask first.
    if (regions && !regionConfirmed) return setAskingRegion(true);
    setAskingRegion(false);
    setBusy("buy");
    try {
      const { url, opened } = await openOutsideAsync(async () => (await account.buy(entry.listing)).url);
      toast(opened ? t("market.paid.checkoutOpened") : t("market.paid.checkoutOpenPrompt"), {
        description: t("market.paid.checkoutDesc"),
        action: { label: t("market.paid.openCheckout"), onClick: () => openOutside(url) },
      });
    } catch (e) {
      toast.error(t("market.paid.startPurchaseFailed"), { description: msg(e) });
    } finally {
      setBusy(null);
    }
  };
  const install = async (immediateAccess = false) => {
    if (entry.needsDeliveryConfirmation && !immediateAccess) return setConfirming(true);
    setConfirming(false);
    setBusy("install");
    try {
      const r = await account.install(entry.listing, immediateAccess);
      toast.success(r.result === "unchanged" ? t("market.paid.alreadyLatest") : r.result === "updated" ? t("market.toast.updatedEntry", { name: entry.name }) : t("market.toast.installedEntry", { name: entry.name }), { description: t("market.paid.installReport", { created: fmtNumber(r.report.items.created), updated: fmtNumber(r.report.items.updated) }) });
      onChanged();
    } catch (e) {
      toast.error(t("market.toast.installFailed"), { description: msg(e) });
    } finally {
      setBusy(null);
    }
  };
  const s = entry.summary ?? {};
  const parts: string[] = (s.decks ?? []).filter((d: string) => d.includes("::")).map((d: string) => d.split("::").pop()!);
  const sKey = `paid/${entry.listing}`;
  const [stats, setStats] = useEntryStats(sKey);
  const n = s.items ?? 0;
  const info: InfoCell[] = [
    ...socialCells(stats),
    AGE_CELL,
    { label: t("market.detail.cardsLabel", { count: n }), value: fmtNumber(n) },
    { label: t("market.detail.updates"), value: t("market.detail.included") },
    { label: t("market.detail.size"), value: bytes(entry.bytes) },
    ...(entry.updated ? [{ label: t("market.detail.updated"), value: niceDate(entry.updated) }] : []),
    { label: t("market.detail.version"), value: `v${entry.version}` },
  ];
  const action = entry.owned ? (
    <>
      <Button className="mk-big gap-1.5" disabled={!!busy || entry.installed === "installed"} onClick={() => void install()}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : entry.installed === "installed" ? <Check className="size-4" /> : <Download className="size-4" />}
        {entry.installed === "installed" ? t("market.state.installed") : entry.installed === "update" ? t("market.action.update") : t("market.action.install")}
      </Button>
      {entry.installed && <Button variant="outline" className="mk-big" onClick={() => navigate("/?library=1")}>{t("market.action.open")}</Button>}
      <DeliveryConfirmDialog open={confirming} name={entry.name} onClose={() => setConfirming(false)} onConfirm={() => void install(true)} />
    </>
  ) : apple?.product ? (
    <>
      <Button className="mk-big gap-1.5" disabled={!!busy} onClick={() => void buyInApp()} data-buy-in-app>
        {busy === "buy" ? <Loader2 className="size-4 animate-spin" /> : <ShoppingBag className="size-4" />}
        {signedIn ? t("market.paid.buyWithPrice", { price: apple.product.displayPrice }) : t("market.paid.signInToBuy")}
      </Button>
      {isIOSApp() && (
        <Button variant="outline" className="mk-big gap-1.5" disabled={!!busy} onClick={() => void restorePurchases()} data-restore-purchases>
          {busy === "restore" && <Loader2 className="size-4 animate-spin" />}
          {t("sync.plans.restorePurchases")}
        </Button>
      )}
    </>
  ) : canShowPurchases() ? (
    <>
      <Button className="mk-big gap-1.5" disabled={!!busy} onClick={() => void buy()} data-buy>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ExternalLink className="size-4" />}
        {signedIn ? t("market.paid.buyWithPrice", { price: money(entry.price, entry.currency) }) : t("market.paid.signInToBuy")}
      </Button>
      <BuyerRegionDialog open={Boolean(askingRegion && regions)} name={entry.name} countries={regions} onClose={() => setAskingRegion(false)} onContinue={() => void buy(true)} />
    </>
  ) : isIOSApp() ? (
    <Button variant="outline" className="mk-big gap-1.5" disabled={!!busy} onClick={() => void restorePurchases()} data-restore-purchases>
      {busy === "restore" && <Loader2 className="size-4 animate-spin" />}
      {t("sync.plans.restorePurchases")}
    </Button>
  ) : null;
  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      notice={notice}
      icon={
        <div className="mk-squircle rounded-[22px]" style={{ width: 104, height: 104 }}>
          {entry.cover ? (
            <img src={entry.cover} alt="" className="size-full object-cover object-[76%_50%]" />
          ) : (
            <div className="grid size-full place-items-center bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_20%,var(--card))_0%,var(--card)_58%,var(--card)_100%)] text-primary">
              <ShoppingBag className="size-10" />
            </div>
          )}
        </div>
      }
      head={
        <>
          <div className="mk-eyebrow">{canShowPurchases() ? t("market.paid.eyebrow") : t("market.kind.deck")}</div>
          <h1 className="mk-serif">{entry.name}{isOfficial(entry.author, entry.soldBy) && <OfficialSeal size={28} className="mk-seal-title" />}</h1>
          <div className="mk-by">{withSlot(t("market.detail.by", { author: "\0" }), isOfficial(entry.author, entry.soldBy) ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><OfficialSeal size={18} />Etude</span> : entry.author)}{entry.owned && <span className="mk-pill"><BadgeCheck className="size-3" />{t("market.state.owned")}</span>}{entry.installed === "update" && <span className="mk-pill update">{t("market.state.update")}</span>}</div>
        </>
      }
      gallery={shots === null ? <CoverGallery cover={<PaidCover entry={entry} />} loadingSlots={1} /> : shots.length ? <MediaGallery name={entry.name} media={shots} url={(i) => api.paidMediaUrl(entry.id, i)} cover={<PaidCover entry={entry} />} /> : <CoverGallery cover={<PaidCover entry={entry} />} />}
      actions={
        <>
          {canShowPurchases() && !entry.owned && (
            <div className="mk-pricebig"><b className="mk-serif">{money(entry.price, entry.currency)}</b><span>{t("market.paid.priceNote")}</span></div>
          )}
          {action && <div className="mk-actions">{action}</div>}
          <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          {canShowPurchases() && !entry.owned && <p className="mk-fine">{entry.soldBy === "etude" ? t("market.paid.fineEtude") : t("market.paid.fineCreator", { countries: countryList(regions ?? [], "or", locale) })}</p>}
        </>
      }
      info={info}
    >
      <section id="paid-about" className="mk-sec">
        <h3 className="mk-serif">{t("market.detail.aboutDeck")}</h3>
        {paragraphs(entry.description || t("market.detail.noDescription")).map((p, i) => <p key={i}>{p}</p>)}
      </section>
      {parts.length > 1 && <section className="mk-sec"><h3 className="mk-serif">{t("market.detail.whatsInside")}</h3><div className="mk-parts">{parts.map((p, i) => <span key={i}>{p}</span>)}</div></section>}
      {entry.preview.length > 0 && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.paid.sampleCards")}</h3>
          <ul className="mk-samples">
            {entry.preview.map((p: any, i: number) => (
              <li key={i}>
                {Object.entries(p.fields ?? {}).slice(0, 2).map(([k, v], fi) => (
                  <div key={k} className={cn(fi > 0 && "mt-2 border-t border-[var(--et-hairline)] pt-2")}>
                    <div className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{k}</div>
                    <div className="mt-0.5 truncate text-[14px] text-foreground">{String(v).replace(/<[^>]+>/g, "")}</div>
                  </div>
                ))}
              </li>
            ))}
          </ul>
        </section>
      )}
      <Comments k={sKey} signedIn={signedIn} onCount={(d) => stats && setStats({ ...stats, comments: Math.max(0, stats.comments + d) })} />
      {entry.tags.length > 0 && <div className="mk-source"><span>{entry.tags.slice(0, 6).map((tag) => `#${tag}`).join(" ")}</span></div>}
    </DetailLayout>
  );
}

/** Paid entries for Browse. Native apps only see decks the account already owns. */
export function usePaidIndex() {
  const [entries, setEntries] = useState<PaidEntry[]>([]);
  const [signedIn, setSignedIn] = useState(false);
  const [available, setAvailable] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const load = useCallback(async () => {
    try {
      const st = await account.status();
      setSignedIn(!!st.me);
      if (!st.offering?.market) return setAvailable(false), setEntries([]);
      setAvailable(true);
      const r = await account.market();
      // The iPhone app sells the decks Etude also sells on the App Store; elsewhere in the store apps only owned decks show.
      const ios = canShowPurchases() ? [] : await appleDecks().catch(() => []);
      setEntries(canShowPurchases() ? r.entries : r.entries.filter((e) => e.owned || ios.some((d) => d.listing === e.listing && d.product)));
    } catch {
      setEntries([]);
    } finally {
      setLoaded(true);
    }
  }, []);
  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener(ACCOUNT_EVENT, onChange);
    window.addEventListener(STOREKIT_EVENT, onChange);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, onChange);
      window.removeEventListener(STOREKIT_EVENT, onChange);
    };
  }, [load]);
  return { entries, signedIn, available, loaded, reload: load };
}

// ── Library ─────────────────────────────────────────────────────
/** Decks the account owns, as the "Bought" section of the Market's Yours tab. */
export function LibraryView() {
  const { t } = useI18n();
  const [lib, setLib] = useState<LibraryItem[] | null>(null);
  const [revoked, setRevoked] = useState<RevokedItem[]>([]);
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      const st = await account.status();
      setSignedIn(!!st.me);
      if (!st.me) return;
      const r = await account.library();
      setLib(r.library);
      setRevoked(r.revoked ?? []);
      for (const name of r.changes?.removed ?? []) toast(t("market.library.refundedToast", { name }), { description: t("market.library.refundedToastDesc") });
      setError(null);
    } catch (e) {
      setError(msg(e));
    }
  }, [t]);
  useEffect(() => {
    void load();
    const onChange = () => void load();
    window.addEventListener(ACCOUNT_EVENT, onChange);
    window.addEventListener(STOREKIT_EVENT, onChange);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, onChange);
      window.removeEventListener(STOREKIT_EVENT, onChange);
    };
  }, [load]);
  const [confirming, setConfirming] = useState<LibraryItem | null>(null);
  const restorePurchases = async () => {
    if (!signedIn) {
      toast(t("market.paid.restoreSignIn"));
      navigate("/settings#account");
      return;
    }
    setBusy("restore");
    try {
      const r = await restore();
      if (r.cancelled) return;
      if (r.restoredDecks > 0) {
        toast.success(t("sync.plans.restore.decksRestored", { count: r.restoredDecks, n: fmtNumber(r.restoredDecks) }));
        await load();
      } else if (r.active) {
        toast.success(t("sync.plans.toast.active"));
        await load();
      } else if (r.errors.length) {
        toast.error(t("sync.plans.error.restore"), { description: r.errors[0] });
      } else {
        toast(t("market.paid.restoreNone"));
      }
    } catch (e) {
      toast.error(t("sync.plans.error.restore"), { description: msg(e) });
    } finally {
      setBusy(null);
    }
  };
  const install = async (l: LibraryItem, immediateAccess = false) => {
    if (l.needsDeliveryConfirmation && !immediateAccess) return setConfirming(l);
    setConfirming(null);
    setBusy(l.listing);
    try {
      const r = await account.install(l.listing, immediateAccess);
      toast.success(r.result === "updated" ? t("market.toast.updatedEntry", { name: l.name }) : r.result === "unchanged" ? t("market.library.alreadyUpToDate", { name: l.name }) : t("market.toast.installedEntry", { name: l.name }), { description: t("market.paid.installReport", { created: fmtNumber(r.report.items.created), updated: fmtNumber(r.report.items.updated) }) });
      await load();
    } catch (e) {
      toast.error(t("market.toast.installFailed"), { description: msg(e) });
    } finally {
      setBusy(null);
    }
  };
  const head = (
    <div className="mk-lhead">
      <span>{t("market.library.boughtHeading")}{lib && lib.length > 0 && <i>{lib.length}</i>}</span>
      {isIOSApp() ? (
        <Button variant="ghost" size="sm" className="gap-1.5 text-foreground" disabled={busy === "restore"} onClick={() => void restorePurchases()} data-restore-purchases>
          {busy === "restore" && <Loader2 className="size-3.5 animate-spin" />}
          {t("sync.plans.restorePurchases")}
        </Button>
      ) : (
        <small>{t("market.library.boughtSub")}</small>
      )}
    </div>
  );
  let body: React.ReactNode;
  if (signedIn === false)
    body = (
      <div className="mk-li">
        <div className="mk-li-thumb"><ShoppingBag className="size-5" /></div>
        <div className="mk-li-text"><b>{t("market.library.signInTitle")}</b><small>{t("market.library.signInDesc")}</small></div>
        <button type="button" className="mk-get" onClick={() => navigate("/settings#account")}>{t("market.action.signIn")}</button>
      </div>
    );
  else if (error) body = <div className="px-3 py-3 text-sm text-destructive">{error}</div>;
  else if (!lib) body = <div className="et-shimmer m-1 h-16 rounded-[14px]" />;
  else if (!lib.length && !revoked.length)
    body = (
      <div className="px-3 py-3 text-sm text-muted-foreground" data-library-empty>
        {canShowPurchases() ? t("market.library.emptyWeb") : t("market.library.emptyNative")}
      </div>
    );
  else
    body = [...lib.map((l) => (
      <div key={l.listing} className="mk-li" data-library-item={l.slug}>
        <div className="mk-li-thumb">{l.cover ? <img src={l.cover} alt="" /> : <Layers className="size-5" />}</div>
        <div className="mk-li-text">
          <b>{l.name}</b>
          <small>
            v{l.version}
            {l.installed === "update" && <em> · {t("market.library.updateFromVersion", { version: l.installedVersion })}</em>}
            {l.installed === "update" && l.changelog && <span> · {l.changelog}</span>}
            {l.bytes ? ` · ${bytes(l.bytes)}` : ""}
          </small>
        </div>
        <div className="mk-li-acts">
          {l.installed && <button type="button" className="mk-get ghost" onClick={() => navigate("/?library=1")}>{t("market.action.open")}</button>}
          {l.installed !== "installed" && (
            <button type="button" className="mk-get" disabled={busy === l.listing} onClick={() => void install(l)} data-install={l.slug}>
              {busy === l.listing ? <Loader2 className="size-4 animate-spin" /> : l.installed === "update" ? <RefreshCw className="size-3.5" /> : <Download className="size-3.5" />}
              {l.installed === "update" ? t("market.action.update") : t("market.action.install")}
            </button>
          )}
        </div>
      </div>
    )), ...revoked.map((r) => (
      // Refunded or disputed: no longer on the account, and its cards are out of the collection.
      <div key={`revoked-${r.listing}`} className="mk-li opacity-70" data-library-revoked={r.slug}>
        <div className="mk-li-thumb">{r.cover ? <img src={r.cover} alt="" /> : <Layers className="size-5" />}</div>
        <div className="mk-li-text">
          <b>{r.name}</b>
          <small>{r.reason === "disputed" ? t("market.library.disputed") : t("market.library.refunded")}</small>
        </div>
      </div>
    ))];
  return (
    <section className="mk-lsec" data-library>
      {head}
      <div className="mk-panel mk-list">{body}</div>
      <DeliveryConfirmDialog open={Boolean(confirming)} name={confirming?.name ?? null} onClose={() => setConfirming(null)} onConfirm={() => confirming && void install(confirming, true)} />
    </section>
  );
}

// ── Selling ─────────────────────────────────────────────────────
const STATUS: Record<Listing["status"], { key: string; cls: string }> = {
  draft: { key: "market.selling.status.draft", cls: "bg-muted text-muted-foreground" },
  review: { key: "market.selling.status.review", cls: "bg-warning/15 text-warning" },
  live: { key: "market.selling.status.live", cls: "bg-success/12 text-success" },
  rejected: { key: "market.selling.status.rejected", cls: "bg-destructive/12 text-destructive" },
  hidden: { key: "market.selling.status.hidden", cls: "bg-muted text-muted-foreground" },
};
const COUNTRIES = ["US", "CA", "GB", "IE", "DE", "FR", "NL", "ES", "IT", "PT", "SE", "CH", "NO"] as const;

export function SellingView() {
  const { t } = useI18n();
  const [state, setState] = useState<{ signedIn: boolean; admin: boolean; creator: Creator | null; listings: Listing[]; sales: Sales | null } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [country, setCountry] = useState("US");
  const [busy, setBusy] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [versioning, setVersioning] = useState<Listing | null>(null);
  const [editing, setEditing] = useState<Listing | null>(null);
  const [server, setServer] = useState("");
  const load = useCallback(async () => {
    try {
      const st = await account.status();
      setServer(st.server);
      if (!st.me) return setState({ signedIn: false, admin: false, creator: null, listings: [], sales: null });
      const { creator } = await account.creator();
      const [listings, sales] = creator ? await Promise.all([account.listings().then((r) => r.listings), account.sales()]) : [[], null];
      setState({ signedIn: true, admin: st.me.admin, creator, listings, sales });
      if (creator?.setupRequired && COUNTRIES.some((k) => k === creator.country)) setCountry(creator.country);
      setError(null);
    } catch (e) {
      setError(msg(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  const act = async (name: string, fn: () => Promise<unknown>, done?: string) => {
    setBusy(name);
    try {
      await fn();
      if (done) toast.success(done);
      await load();
    } catch (e) {
      toast.error(needsTwoFactor(e) ? t("market.selling.twoFactorRequired") : t("market.toast.failed"), { description: msg(e), ...(needsTwoFactor(e) ? { action: { label: t("market.action.openSettings"), onClick: openAccountSettings } } : {}) });
    } finally {
      setBusy(null);
    }
  };
  if (error) return <div className="rounded-[22px] border border-destructive/30 bg-destructive/5 p-6 text-sm text-destructive">{error}</div>;
  if (!state) return <div className="et-shimmer h-56 rounded-[24px]" />;
  const start = () => void act("start", async () => {
    await account.becomeCreator(country);
    await openOutsideAsync(async () => (await account.onboarding()).url);
  }, t("market.selling.finishStripeToast"));
  if (!state.signedIn) return <SellPitch busy={false} />;
  const c = state.creator;
  return (
    <div className="flex flex-col gap-6" data-selling>
      {!c || c.setupRequired ? <SellPitch again={!!c} country={country} setCountry={setCountry} busy={busy === "start"} disabled={!!busy} onStart={start} /> : null}
      {c && (
        <>
          <div className="grid gap-3 sm:grid-cols-3" data-sales>
            <Stat label={t("market.selling.statStripeAccount")} value={c.setupRequired ? t("market.selling.stripeStatus.setupAgain") : c.chargesEnabled ? t("market.selling.stripeStatus.ready") : c.detailsSubmitted ? t("market.selling.stripeStatus.underReview") : t("market.selling.stripeStatus.incomplete")} tone={c.chargesEnabled && !c.setupRequired ? "ok" : "warn"} />
            <Stat label={t("market.selling.statSales")} value={fmtNumber(state.sales?.totals.count ?? 0)} />
            <Stat label={t("market.selling.statEarnings")} value={money(state.sales?.totals.earnings ?? 0)} sub={state.sales?.totals.gross ? t("market.selling.earningsGrossSub", { gross: money(state.sales.totals.gross) }) : t("market.selling.earningsEmptySub")} />
          </div>
          <div className="flex flex-wrap gap-2">
            {!c.setupRequired && !c.chargesEnabled && <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => void act("onb", async () => void (await openOutsideAsync(async () => (await account.onboarding()).url)))}><ExternalLink className="size-4" />{t("market.selling.finishStripeSetup")}</Button>}
            {!c.setupRequired && c.detailsSubmitted && <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => void act("dash", async () => void (await openOutsideAsync(async () => (await account.dashboard()).url)))} data-stripe-dashboard><ExternalLink className="size-4" />{t("market.selling.openStripeDashboard")}</Button>}
            {!c.setupRequired && <Button size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => setCreating(true)} data-new-listing><Upload className="size-4" />{t("market.selling.listDeck")}</Button>}
          </div>
          {!c.setupRequired && c.detailsSubmitted && <p className="-mt-3 text-xs text-muted-foreground">{t("market.selling.stripeDashboardNote")}</p>}
          {state.listings.length === 0 ? (
            <div className="rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-5 py-8 text-center text-sm text-muted-foreground">{t("market.selling.noListings")}</div>
          ) : (
            <ul className="flex flex-col gap-3" data-listings>
              {state.listings.map((l) => (
                <li key={l.id} className="flex flex-col gap-3 rounded-[20px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-3.5 sm:flex-row sm:items-center" data-listing={l.slug}>
                  <div className="h-16 w-24 shrink-0 overflow-hidden rounded-lg bg-muted">{l.cover && <img src={l.cover} alt="" className="size-full object-cover" />}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate text-sm font-medium">{l.name}</span>
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-medium", STATUS[l.status].cls)} data-status={l.status}>{t(STATUS[l.status].key)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {money(l.price, l.currency)} · {l.version ? t("market.selling.versionOnSale", { version: l.version }) : t("market.selling.notOnSaleYet")}{l.pending?.length ? ` · ${t("market.selling.versionsWaitingReview", { versions: l.pending.map((v) => `v${v}`).join(", ") })}` : ""}
                    </div>
                    {/* Notes on the listing itself matter while it isn't on sale; after that, versions and page changes carry their own. */}
                    {l.reviewNotes && l.status === "rejected" && <div className="mt-1 text-xs text-foreground/80">{t("market.selling.reviewerNote", { notes: l.reviewNotes })}</div>}
                    <VersionNote l={l} />
                    {l.revision && <ChangesNote l={l} busy={!!busy} onEdit={() => setEditing(l)} onWithdraw={() => void act("withdraw" + l.id, () => account.withdrawChanges(l.id), t("market.selling.changesWithdrawn"))} />}
                  </div>
                  <div className="flex shrink-0 flex-wrap gap-2">
                    {(l.status === "draft" || l.status === "rejected" || l.status === "hidden") && <Button size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => void act("submit" + l.id, () => account.submit(l.id), t("market.selling.sentForReview"))} data-submit={l.slug}>{t("market.selling.submitForReview")}</Button>}
                    {(l.status === "live" || l.status === "review") && <Button variant="outline" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => setVersioning(l)} data-new-version={l.slug}>{t("market.selling.uploadNewVersion")}</Button>}
                    <Button variant="outline" size="sm" className="phone:h-10 h-8" disabled={!!busy} onClick={() => setEditing(l)} data-edit-listing={l.slug}>{t("market.selling.editPage")}</Button>
                    {l.status !== "hidden" && <Button variant="ghost" size="sm" className="phone:h-10 text-muted-foreground h-8" disabled={!!busy} onClick={() => void act("hide" + l.id, () => account.hide(l.id), t("market.selling.takenOffSale"))}>{t("market.selling.hide")}</Button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {state.sales && state.sales.sales.length > 0 && (
            <div className="overflow-hidden rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]">
              <table className="w-full text-sm">
                <thead className="bg-[var(--et-tile-elevated)] text-xs text-muted-foreground"><tr><th className="px-4 py-2.5 text-left font-medium">{t("market.selling.colDate")}</th><th className="px-4 py-2.5 text-left font-medium">{t("market.kind.deck")}</th><th className="px-4 py-2.5 text-right font-medium">{t("market.selling.colPrice")}</th><th className="px-4 py-2.5 text-right font-medium" title={t("market.selling.yoursColTitle")}>{t("market.selling.colYours")}</th></tr></thead>
                <tbody>
                  {state.sales.sales.map((s) => (
                    <tr key={s.order} className="border-t border-[var(--et-hairline)]">
                      <td className="px-4 py-2.5 text-muted-foreground">{fmtDate(s.at)}</td>
                      <td className="max-w-40 truncate px-4 py-2.5">{state.listings.find((l) => l.id === s.listing)?.name ?? s.listing}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{money(s.amount, s.currency)}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums">{money(s.earnings, s.currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div className="border-t border-[var(--et-hairline)] px-4 py-2.5 text-xs text-muted-foreground">{t("market.selling.yoursFootnote")}</div>
            </div>
          )}
        </>
      )}
      {state.admin && <ReviewQueue server={server} />}
      <NewListingDialog open={creating} onClose={() => setCreating(false)} onCreated={() => (setCreating(false), void load())} />
      <NewVersionDialog listing={versioning} onClose={() => setVersioning(null)} onDone={() => (setVersioning(null), void load())} />
      <EditListingDialog listing={editing} onClose={() => setEditing(null)} onDone={() => (setEditing(null), void load())} />
    </div>
  );
}

const FIELD_KEY: Record<string, string> = {
  name: "market.selling.field.name",
  description: "market.selling.field.description",
  tags: "market.selling.field.tags",
  preview: "market.selling.field.preview",
  price: "market.selling.field.price",
  cover: "market.selling.field.cover",
};
const fieldLabel = (k: string) => (FIELD_KEY[k] ? t(FIELD_KEY[k]) : k);
const coverHash = (url: string | null | undefined) => url?.match(/[0-9a-f]{64}$/)?.[0] ?? null;

/** A cover that isn't public yet (waiting for review): fetched with the account's token through the app's server. */
function PrivateCover({ url, className }: { url: string | null; className?: string }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    const hash = coverHash(url);
    if (!hash) return;
    let objectUrl: string | null = null;
    let live = true;
    etudeFetch(`/api/account/covers/${hash}`)
      .then((r) => (r.ok ? r.blob() : null))
      .then((b) => {
        if (b && live) setSrc((objectUrl = URL.createObjectURL(b)));
      })
      .catch(() => {});
    return () => {
      live = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url]);
  return <div className={cn("overflow-hidden rounded-md bg-muted", className)}>{src && <img src={src} alt="" className="size-full object-cover" />}</div>;
}

/** The newest pack version, when it was turned down: the reviewer's notes. */
function VersionNote({ l }: { l: Listing }) {
  const { t } = useI18n();
  const last = l.versions?.at(-1);
  if (!last || last.status !== "rejected" || !last.reviewNotes) return null;
  return <div className="mt-1 text-xs text-destructive" data-version-rejected={last.version}>{withSlot(t("market.selling.versionNotApproved", { version: last.version, notes: "\0" }), <span className="text-foreground/80">{last.reviewNotes}</span>)}</div>;
}

/** Page changes waiting for review, or the last ones turned down, under a listing. */
function ChangesNote({ l, busy, onEdit, onWithdraw }: { l: Listing; busy: boolean; onEdit(): void; onWithdraw(): void }) {
  const { t } = useI18n();
  const r = l.revision!;
  const what = r.changed.map(fieldLabel).join(", ");
  const detail = r.changed.includes("price") ? ` (${money(l.price, l.currency)} → ${money(r.price, l.currency)})` : "";
  if (r.status === "pending")
    return (
      <div className="mt-2 flex flex-col gap-2 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs sm:flex-row sm:items-center" data-changes-pending>
        {r.changed.includes("cover") && <PrivateCover url={r.cover} className="h-10 w-16 shrink-0" />}
        <div className="min-w-0 flex-1">
          <div className="font-medium text-warning">{t("market.selling.changesPendingTitle")}</div>
          <div className="text-foreground/80">{t("market.selling.changesPendingBody", { fields: `${what}${detail}` })}</div>
        </div>
        <div className="flex shrink-0 gap-1.5">
          <Button variant="outline" size="sm" className="h-7 phone:h-9" disabled={busy} onClick={onEdit}>{t("market.action.edit")}</Button>
          <Button variant="ghost" size="sm" className="h-7 phone:h-9 text-muted-foreground" disabled={busy} onClick={onWithdraw}>{t("market.selling.withdraw")}</Button>
        </div>
      </div>
    );
  return (
    <div className="mt-2 flex flex-col gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs sm:flex-row sm:items-center" data-changes-rejected>
      <div className="min-w-0 flex-1">
        <div className="font-medium text-destructive">{t("market.selling.changesRejectedTitle", { fields: what })}</div>
        <div className="text-foreground/80">{t("market.selling.reviewerNote", { notes: r.reviewNotes })}</div>
        <div className="text-muted-foreground">{t("market.selling.buyersSeeApproved")}</div>
      </div>
      <Button variant="outline" size="sm" className="h-7 phone:h-9 shrink-0" disabled={busy} onClick={onEdit}>{t("market.selling.editAgain")}</Button>
    </div>
  );
}

/** Edit the Market page. After a listing has been on sale, the edit goes to review and buyers keep the approved page. */
function EditListingDialog({ listing, onClose, onDone }: { listing: Listing | null; onClose(): void; onDone(): void }) {
  const { t } = useI18n();
  const shown = useRetainedValue(listing);
  // The form starts from the changes waiting or turned down; what's sent is compared with what the server builds on:
  // the pending revision when there is one, otherwise the approved page (so a re-edit after a rejection resends them).
  const base = shown ? (shown.revision ?? shown) : null;
  const server = shown ? (shown.revision?.status === "pending" ? shown.revision : shown) : null;
  const [name, setName] = useState(base?.name ?? "");
  const [description, setDescription] = useState(base?.description ?? "");
  const [tags, setTags] = useState(base?.tags.join(", ") ?? "");
  const [price, setPrice] = useState(base ? String(base.price / 100) : "10");
  const [cover, setCover] = useState<{ type: string; data: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!listing) return;
    const b = listing.revision ?? listing;
    setName(b.name);
    setDescription(b.description);
    setTags(b.tags.join(", "));
    setPrice(String(b.price / 100));
    setCover(null);
    setBusy(false);
    setError(null);
  }, [listing]);
  const reviewed = !!shown?.liveAt;
  const cents = Math.round(Number(price) * 100);
  const tagList = tags.split(",").map((tag) => tag.trim()).filter(Boolean);
  const patch: { name?: string; description?: string; tags?: string[]; price?: number } = {};
  if (server) {
    if (name.trim() !== server.name) patch.name = name.trim();
    if (description !== server.description) patch.description = description;
    if (tagList.join(",").toLowerCase() !== server.tags.join(",")) patch.tags = tagList;
    if (cents !== server.price) patch.price = cents;
  }
  const changed = Boolean(base && server) && (name.trim() !== base!.name || description !== base!.description || tagList.join(",").toLowerCase() !== base!.tags.join(",") || cents !== base!.price || !!cover || (base !== server && Object.keys(patch).length > 0));
  const ok = name.trim().length >= 2 && Number.isFinite(cents) && cents >= 500 && changed;
  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/webp,image/png,image/jpeg";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.size > 600 * 1024) return setError(t("market.selling.coverTooLarge"));
      const buf = new Uint8Array(await f.arrayBuffer());
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      setCover({ type: f.type, data: btoa(s), name: f.name });
    };
    input.click();
  };
  const save = async () => {
    if (!listing) return;
    setBusy(true);
    setError(null);
    try {
      if (Object.keys(patch).length) await account.updateListing(listing.id, patch);
      if (cover) await account.setCover(listing.id, { type: cover.type, data: cover.data });
      toast.success(reviewed ? t("market.selling.changesSentForReview") : t("market.selling.listingUpdated"), reviewed ? { description: t("market.selling.changesSentDesc") } : undefined);
      onDone();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={Boolean(listing)} onOpenChange={(o) => !o && onClose()}>
      {shown && (
        <DialogContent className="sm:max-w-lg" data-edit-dialog>
          <DialogHeader>
            <DialogTitle>{t("market.selling.editTitle", { name: shown.name })}</DialogTitle>
            <DialogDescription>
              {reviewed
                ? t("market.selling.editDescReviewed")
                : t("market.selling.editDescDraft")}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            {shown.revision?.status === "pending" && <div className="rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-xs text-foreground/80">{t("market.selling.editingPendingBanner", { price: money(shown.price, shown.currency) })}</div>}
            {shown.revision?.status === "rejected" && <div className="rounded-lg border border-destructive/40 px-3 py-2 text-xs text-foreground/80">{t("market.selling.reviewerNote", { notes: shown.revision.reviewNotes })}</div>}
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{t("market.form.name")}<Input className="h-10" value={name} onChange={(e) => setName(e.target.value)} data-edit-name /></label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{t("market.form.description")}<Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} data-edit-description /></label>
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{t("market.form.tags")}<Input className="h-10" value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("market.selling.tagsPlaceholder")} /></label>
            <div className="flex flex-wrap items-end gap-3">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
                {t("market.selling.priceLabel")}
                <Input className="h-10 w-32 tabular-nums" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-edit-price />
              </label>
              <div className="pb-2.5 text-xs text-muted-foreground">{Number.isFinite(cents) && cents >= 500 ? t("market.selling.youKeep", { amount: money(cents - Math.round(cents * 0.2)) }) : t("market.selling.minPrice")}</div>
            </div>
            <div className="flex items-center gap-3">
              <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" onClick={pick}>{t("market.selling.newCover")}</Button>
              <span className="truncate text-xs text-muted-foreground">{cover ? cover.name : t("market.selling.coverHint")}</span>
            </div>
            {error && <div className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</div>}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Button>
            <Button disabled={!ok || busy} onClick={() => void save()} data-save-listing>{busy && <Loader2 className="size-4 animate-spin" />}{reviewed ? t("market.selling.sendForReview") : t("market.action.save")}</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: "ok" | "warn" }) {
  return (
    <div className="rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-5">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("mt-1 text-lg font-semibold tabular-nums", tone === "ok" && "text-success", tone === "warn" && "text-warning")}>{value}</div>
      {sub && <div className="text-xs text-muted-foreground">{sub}</div>}
    </div>
  );
}

function NewListingDialog({ open, onClose, onCreated }: { open: boolean; onClose(): void; onCreated(): void }) {
  const { t } = useI18n();
  const decks = useDeckNames(open);
  const [deck, setDeck] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState("10");
  const [cover, setCover] = useState<{ type: string; data: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    setDeck("");
    setName("");
    setDescription("");
    setPrice("10");
    setCover(null);
    setBusy(false);
    setError(null);
  }, [open]);
  const cents = Math.round(Number(price) * 100);
  const ok = !!deck && Number.isFinite(cents) && cents >= 500;
  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/webp,image/png,image/jpeg";
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.size > 600 * 1024) return setError(t("market.selling.coverTooLarge"));
      const buf = new Uint8Array(await f.arrayBuffer());
      let s = "";
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      setCover({ type: f.type, data: btoa(s), name: f.name });
    };
    input.click();
  };
  const submit = async () => {
    if (!open) return;
    setBusy(true);
    setError(null);
    try {
      await account.createListing({ deck, name: name.trim() || undefined, description, price: cents, cover: cover ? { type: cover.type, data: cover.data } : undefined });
      toast.success(t("market.selling.listingCreated"), { description: t("market.selling.listingCreatedDesc") });
      onCreated();
    } catch (e) {
      setError(msg(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("market.selling.listDeck")}</DialogTitle>
          <DialogDescription>{t("market.selling.newListingDesc")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            {t("market.kind.deck")}
            <Select value={deck} onValueChange={(v) => (setDeck(v), name || setName(v))}>
              <SelectTrigger className="h-10" data-deck-select><SelectValue placeholder={t("market.selling.chooseDeck")} /></SelectTrigger>
              <SelectContent>{decks.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{t("market.form.name")}<Input className="h-10" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{t("market.form.description")}<Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t("market.selling.descriptionPlaceholder")} /></label>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
              {t("market.selling.priceLabel")}
              <Input className="h-10 w-32 tabular-nums" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} data-price-input />
            </label>
            <div className="pb-2.5 text-xs text-muted-foreground">{ok ? t("market.selling.youKeep", { amount: money(cents - Math.round(cents * 0.2)) }) : t("market.selling.minPrice")}</div>
          </div>
          <div className="flex items-center gap-3">
            <Button type="button" variant="outline" size="sm" className="phone:h-10 h-8" onClick={pick}>{cover ? t("market.selling.changeCover") : t("market.selling.addCover")}</Button>
            <span className="truncate text-xs text-muted-foreground">{cover ? cover.name : t("market.selling.coverHint")}</span>
          </div>
          {error && <div className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Button>
          <Button disabled={!ok || busy} onClick={() => void submit()} data-create-listing>{busy && <Loader2 className="size-4 animate-spin" />}{t("market.selling.createListing")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function useDeckNames(active: boolean) {
  const [decks, setDecks] = useState<string[]>([]);
  useEffect(() => {
    if (!active) return;
    api.decks().then((tree) => setDecks(tree.map((d: any) => d.name).filter((n: string) => n && n !== "Default"))).catch(() => {});
  }, [active]);
  return decks;
}

function NewVersionDialog({ listing, onClose, onDone }: { listing: Listing | null; onClose(): void; onDone(): void }) {
  const { t } = useI18n();
  const open = Boolean(listing);
  const shown = useRetainedValue(listing);
  const decks = useDeckNames(open);
  const [deck, setDeck] = useState("");
  const [changelog, setChangelog] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!listing) return;
    setDeck("");
    setChangelog("");
    setBusy(false);
    setError(null);
  }, [listing]);
  useEffect(() => {
    if (listing && !deck && decks.includes(listing.name)) setDeck(listing.name);
  }, [decks, deck, listing]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("market.selling.newVersionTitle", { name: shown?.name ?? "" })}</DialogTitle>
          <DialogDescription>{t("market.selling.newVersionDesc")}</DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">
            {t("market.kind.deck")}
            <Select value={deck} onValueChange={setDeck}>
              <SelectTrigger className="h-10"><SelectValue placeholder={t("market.selling.chooseDeck")} /></SelectTrigger>
              <SelectContent>{decks.map((d) => <SelectItem key={d} value={d}>{d}</SelectItem>)}</SelectContent>
            </Select>
          </label>
          <label className="flex flex-col gap-1.5 text-xs font-medium text-muted-foreground">{t("market.selling.whatChangedLabel")}<Textarea rows={3} value={changelog} onChange={(e) => setChangelog(e.target.value)} placeholder={t("market.selling.whatChangedPlaceholder")} data-changelog /></label>
          {error && <div className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</div>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Button>
          <Button disabled={!deck || busy} data-upload-version onClick={async () => {
            if (!listing) return;
            setBusy(true);
            setError(null);
            try {
              await account.newVersion(listing.id, { deck, changelog });
              toast.success(t("market.selling.newVersionSent"));
              onDone();
            } catch (e) {
              setError(msg(e));
            } finally {
              setBusy(false);
            }
          }}>{busy && <Loader2 className="size-4 animate-spin" />}{t("market.selling.upload")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Admin review. The review itself happens on the server's review screen (/account/admin/review), which shows both
 * copies of each page, the automatic flags and the pack diff, and approves the exact hashes it showed. This lists what
 * is waiting and opens it there; `etude account review` gives the same queue.
 */
function ReviewQueue({ server }: { server: string }) {
  const { t } = useI18n();
  const [queue, setQueue] = useState<any[] | null>(null);
  const load = useCallback(() => account.review().then((r) => setQueue(r.queue)).catch(() => setQueue([])), []);
  useEffect(() => void load(), [load]);
  const open = (path: string) => openOutside(`${server.replace(/\/$/, "")}/account/admin/review${path}`);
  const what = (l: any) => [l.review?.submission ? (l.review.submission.firstReview ? t("market.review.newDeck") : t("market.review.resubmitted")) : null, ...(l.review?.versions ?? []).map((v: any) => t("market.review.packVersion", { version: v.version })), l.review?.revision ? t("market.review.pageFields", { fields: l.review.revision.changed.map(fieldLabel).join(", ") }) : null].filter(Boolean).join(" · ");
  return (
    <section className="rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] p-5" data-review>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{t("market.review.title")} <span className="text-sm font-normal text-muted-foreground">{queue?.length ?? 0}</span></h3>
        <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={() => open("")}><ExternalLink className="size-4" />{t("market.review.openScreen")}</Button>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">{t("market.review.description")}</p>
      {!queue ? <div className="et-shimmer mt-3 h-16 rounded-[14px]" /> : queue.length === 0 ? <p className="mt-3 text-sm text-muted-foreground">{t("market.review.empty")}</p> : (
        <ul className="mt-3 flex flex-col gap-2">
          {queue.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] p-3 text-sm" data-review-item={l.slug}>
              <span className="font-medium">{l.name}</span>
              <span className="min-w-0 flex-1 text-xs text-muted-foreground">{what(l)}</span>
              <Button size="sm" className="h-7 phone:h-9" onClick={() => open(`/${encodeURIComponent(l.id)}`)}>{t("market.review.action")}</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/**
 * Before checkout for a creator's deck: it's sold only to buyers whose billing address is in the server's countries.
 * Stripe Checkout can't limit that, and the server refunds a payment from anywhere else, so the buyer says where they
 * are first. "Somewhere else" explains why and doesn't open checkout.
 */
function BuyerRegionDialog({ open, name, countries, onClose, onContinue }: { open: boolean; name: string; countries: string[] | null; onClose(): void; onContinue(): void }) {
  const { t, locale } = useI18n();
  const shownCountries = useRetainedValue(countries) ?? [];
  const [where, setWhere] = useState("");
  useEffect(() => {
    if (open) setWhere("");
  }, [open]);
  const outside = where === "other";
  const label = (c: string) => countryName(c, locale).replace(/^the /, "");
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md" data-region-dialog>
        <DialogHeader>
          <DialogTitle>{t("market.paid.regionTitle", { name })}</DialogTitle>
          <DialogDescription>{t("market.paid.regionDesc", { countries: countryList(shownCountries, "or", locale) })}</DialogDescription>
        </DialogHeader>
        <label className="grid gap-1.5 text-sm">
          <span>{t("market.paid.regionPrompt")}</span>
          <Select value={where} onValueChange={setWhere}>
            <SelectTrigger data-region-select><SelectValue placeholder={t("market.paid.regionPlaceholder")} /></SelectTrigger>
            <SelectContent>
              {shownCountries.map((c) => <SelectItem key={c} value={c}>{label(c)}</SelectItem>)}
              <SelectItem value="other">{t("market.paid.regionOther")}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        {outside && (
          <p className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-region-outside>
            {t("market.paid.regionOutside", { countries: countryList(shownCountries, "and", locale) })}
          </p>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{outside ? t("market.paid.regionClose") : t("market.paid.regionCancel")}</Button>
          <Button disabled={!where || outside} onClick={onContinue} data-region-continue><ExternalLink className="size-4" />{t("market.paid.regionContinue")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Before the first download of a deck sold by Etude: the buyer asks for it to be delivered now and acknowledges that,
 * once it is, they can no longer cancel where the law allows that (EU/UK right of withdrawal). The text comes from the
 * server (marketRules.immediateAccess), with a built-in copy as the fallback. The server won't hand out the deck before.
 */
function DeliveryConfirmDialog({ open, name, onClose, onConfirm }: { open: boolean; name: string | null; onClose(): void; onConfirm(): void }) {
  const { t } = useI18n();
  const shownName = useRetainedValue(name) ?? "";
  const [ok, setOk] = useState(false);
  const [text, setText] = useState(IMMEDIATE_ACCESS_TEXT);
  useEffect(() => {
    if (!open) return;
    setOk(false);
    let live = true;
    account.status().then((st) => { const copy = st.offering?.marketRules?.immediateAccess?.text; if (live && copy) setText(copy); }).catch(() => {});
    return () => { live = false; };
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-md" data-delivery-dialog>
        <DialogHeader>
          <DialogTitle>{t("market.delivery.title", { name: shownName })}</DialogTitle>
          <DialogDescription>{t("market.delivery.description")}</DialogDescription>
        </DialogHeader>
        <label className="flex cursor-pointer items-start gap-2.5 text-sm" data-immediate-access>
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-current" checked={ok} onChange={(e) => setOk(e.target.checked)} />
          <span>{text}</span>
        </label>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Button>
          <Button disabled={!ok} onClick={onConfirm} data-confirm-delivery><Download className="size-4" />{t("market.delivery.download")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
