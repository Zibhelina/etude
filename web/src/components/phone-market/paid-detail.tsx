import { useEffect, useMemo, useState } from "react";
import { BadgeCheck, Loader2, ShoppingBag, ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { mediaForDevice } from "@/components/market-gallery";
import { niceDate } from "@/components/market-detail";
import { approval, Comments, useEntryStats, Votes } from "@/components/market-social";
import { compact } from "@/lib/market-social";
import { isOfficial } from "@/components/market-official";
import { PhonePaidSampleCards } from "@/components/phone-market-samples";
import { api } from "@/lib/api";
import { account, bytes as formatBytes, money, openOutside, openOutsideAsync, type PaidEntry } from "@/lib/account";
import { appleDecks, buyDeck, restore, type AppleDeck } from "@/lib/storekit";
import { haptic } from "@/lib/haptics";
import { navigate } from "@/lib/router";
import { canShowPurchases, isIOSApp } from "@/lib/platform";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { partsOf } from "@/lib/market-helpers";
import type { PhoneMarketItem } from "./model.ts";
import { MarketCover } from "./art.tsx";
import { PhonePreviewGallery, type PhonePreviewSlide } from "./gallery.tsx";
import { type DetailMetric, PhoneDetailShell, WhatsInsideChips } from "./detail-shell.tsx";

// ============================================================================
// PAID ENTRY DETAIL (APP STORE LAYOUT)
// ============================================================================

export function PhonePaidEntryDetail({
  entry,
  signedIn,
  notice,
  authorToHide,
  authorHidden,
  onHideAuthor,
  onShowAuthor,
  onBack,
  onChanged,
}: {
  entry: PaidEntry;
  signedIn: boolean;
  notice?: React.ReactNode;
  authorToHide?: string | null;
  authorHidden?: boolean;
  onHideAuthor?(): void;
  onShowAuthor?(): void;
  onBack(): void;
  onChanged(): void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<null | "buy" | "install" | "restore">(null);
  const [apple, setApple] = useState<AppleDeck | null>(null);
  const [shots, setShots] = useState<string[]>([]);
  const sKey = `paid/${entry.listing}`;
  const [stats, setStats] = useEntryStats(sKey);

  useEffect(() => {
    let live = true;
    api.paidMedia(entry.id).then((r) => live && setShots(r.media)).catch(() => {});
    return () => {
      live = false;
    };
  }, [entry.id]);

  useEffect(() => {
    if (canShowPurchases() || entry.owned) return;
    let live = true;
    appleDecks()
      .then((ds) => live && setApple(ds.find((d) => d.listing === entry.listing && d.product) ?? null))
      .catch(() => {});
    return () => {
      live = false;
    };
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
        haptic("success");
        toast.success(t("sync.plans.restore.decksRestored", { count: r.restoredDecks, n: fmtNumber(r.restoredDecks) }));
        onChanged();
      } else if (r.active) {
        haptic("success");
        toast.success(t("sync.plans.toast.active"));
        onChanged();
      } else if (r.errors.length) {
        haptic("error");
        toast.error(t("sync.plans.error.restore"), { description: r.errors[0] });
      } else {
        toast(t("market.paid.restoreNone"));
      }
    } catch (e) {
      haptic("error");
      toast.error(t("sync.plans.error.restore"), { description: (e as Error).message });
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
        haptic("success");
        toast.success(t("market.paid.purchasedToast", { name: entry.name }), { description: t("market.paid.purchasedToastDesc") });
        onChanged();
      } else if (r.status === "pending") {
        toast(t("market.paid.pendingToast"), { description: t("market.paid.pendingToastDesc") });
      }
    } catch (e) {
      haptic("error");
      toast.error(t("market.paid.purchaseFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const buyWeb = async () => {
    if (!signedIn) return navigate("/settings#account");
    setBusy("buy");
    try {
      const { url, opened } = await openOutsideAsync(async () => (await account.buy(entry.listing)).url);
      toast(opened ? t("market.paid.checkoutOpened") : t("market.paid.checkoutOpenPrompt"), {
        description: t("market.paid.checkoutDesc"),
        action: { label: t("market.paid.openCheckout"), onClick: () => openOutside(url) },
      });
    } catch (e) {
      haptic("error");
      toast.error(t("market.paid.startPurchaseFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const install = async () => {
    setBusy("install");
    try {
      const r = await account.install(entry.listing, true);
      haptic("success");
      toast.success(
        r.result === "unchanged"
          ? t("market.paid.alreadyLatest")
          : r.result === "updated"
            ? t("market.toast.updatedEntry", { name: entry.name })
            : t("market.toast.installedEntry", { name: entry.name }),
      );
      onChanged();
    } catch (e) {
      haptic("error");
      toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const s = entry.summary ?? {};
  const n = s.items ?? 0;
  const parts: string[] = partsOf(s.decks ?? []);
  const isOfficialEntry = isOfficial(entry.author, entry.soldBy);
  const item: PhoneMarketItem = { paid: true, key: sKey, e: entry };

  const pillCls =
    "pmk-pill-primary inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-6 text-[14.5px] font-bold transition-transform active:scale-95 disabled:opacity-55";
  const secCls =
    "pmk-pill-surface inline-flex h-9 items-center justify-center gap-1.5 rounded-full px-5 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-55";

  let primaryCta: React.ReactNode = null;
  let secondaryCta: React.ReactNode = null;
  let compactCta: React.ReactNode = null;

  if (entry.owned) {
    primaryCta =
      entry.installed === "installed" ? (
        <button type="button" onClick={() => navigate("/?library=1")} className={secCls}>
          {t("market.action.open")}
        </button>
      ) : (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void install()}
          className={pillCls}
        >
          {busy === "install" ? <Loader2 className="size-4 animate-spin" /> : entry.installed === "update" ? t("market.action.update") : t("market.action.install")}
        </button>
      );
    compactCta = primaryCta;
  } else if (apple?.product) {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void buyInApp()}
        className={pillCls}
        data-buy-in-app
      >
        {busy === "buy" ? <Loader2 className="size-4 animate-spin" /> : <ShoppingBag className="size-3.5" />}
        {signedIn ? apple.product.displayPrice : t("market.paid.signInToBuy")}
      </button>
    );
    if (isIOSApp()) {
      secondaryCta = (
        <button
          type="button"
          disabled={!!busy}
          onClick={() => void restorePurchases()}
          className={secCls}
          data-restore-purchases
        >
          {busy === "restore" && <Loader2 className="size-3.5 animate-spin" />}
          {t("sync.plans.restorePurchases")}
        </button>
      );
    }
    compactCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void buyInApp()}
        className="pmk-pill-primary inline-flex h-[34px] items-center gap-1.5 rounded-full px-4 text-[13.5px] font-bold active:scale-95 disabled:opacity-55"
      >
        {busy === "buy" ? <Loader2 className="size-3.5 animate-spin" /> : null}
        {signedIn ? apple.product.displayPrice : t("market.action.signIn")}
      </button>
    );
  } else if (canShowPurchases()) {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void buyWeb()}
        className={pillCls}
        data-buy
      >
        {busy === "buy" ? <Loader2 className="size-4 animate-spin" /> : money(entry.price, entry.currency)}
      </button>
    );
    compactCta = primaryCta;
  } else if (isIOSApp()) {
    primaryCta = (
      <button
        type="button"
        disabled={!!busy}
        onClick={() => void restorePurchases()}
        className={secCls}
        data-restore-purchases
      >
        {busy === "restore" && <Loader2 className="size-3.5 animate-spin" />}
        {t("sync.plans.restorePurchases")}
      </button>
    );
  }

  const share = approval(stats);
  const totalVotes = (stats?.likes ?? 0) + (stats?.dislikes ?? 0);
  const metrics: DetailMetric[] = [
    { key: "cards", top: t("market.detail.cardsLabel", { count: n }), value: fmtNumber(n), sub: t("market.kind.deck") },
    { key: "size", top: t("market.detail.size"), value: formatBytes(entry.bytes), sub: `v${entry.version}` },
    {
      key: "rating",
      top: totalVotes ? t("market.social.votes", { count: totalVotes, n: compact(totalVotes) }) : t("market.phone.ratings"),
      value: share ? (
        <>
          <ThumbsUp className="size-4 text-foreground" strokeWidth={2.2} />
          <span>{share}</span>
        </>
      ) : (
        "—"
      ),
      sub: totalVotes ? t("market.phone.approval") : t("market.social.noVotesYet"),
    },
  ];

  const paidSlides: PhonePreviewSlide[] = useMemo(() => {
    const out: PhonePreviewSlide[] = [];
    const deviceShots = mediaForDevice(shots);
    if (deviceShots.length === 0 && entry.cover) {
      out.push({ kind: "image", src: entry.cover, own: false });
    }
    for (const i of deviceShots) {
      const src = api.paidMediaUrl(entry.id, i);
      if (/\.(mp4|webm)$/.test(shots[i])) out.push({ kind: "video", src });
      else out.push({ kind: "image", src, own: true });
    }
    return out;
  }, [entry.cover, entry.id, shots]);

  return (
    <PhoneDetailShell
      item={item}
      title={entry.name}
      subtitle={isOfficialEntry ? "Etude" : t("market.detail.by", { author: entry.author })}
      aboutHeading={t("market.detail.aboutDeck")}
      officialBadge={isOfficialEntry}
      heroMedia={entry.cover ? <MarketCover src={entry.cover} own={false} className="size-full object-cover object-center" /> : undefined}
      primaryCta={primaryCta}
      secondaryCta={secondaryCta}
      compactCta={compactCta}
      metrics={metrics}
      previewSection={paidSlides.length > 0 ? <PhonePreviewGallery name={entry.name} slides={paidSlides} /> : undefined}
      description={entry.description}
      extraSections={
        <>
          {parts.length > 1 && <WhatsInsideChips key={sKey} title={t("market.detail.whatsInside")} items={parts} />}
          <PhonePaidSampleCards preview={entry.preview} />
        </>
      }
      ratingsSection={
        <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.ratingsAndFeedback")}</h2>
              <p className="mt-0.5 text-[13px] text-muted-foreground">
                {share
                  ? t("market.phone.positiveSummary", { share, votes: t("market.social.votes", { count: totalVotes, n: fmtNumber(totalVotes) }) })
                  : t("market.phone.rateFirst")}
              </p>
            </div>
            <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          </div>
          <Comments
            k={sKey}
            signedIn={signedIn}
            stats={stats}
            setStats={setStats}
          />
        </section>
      }
      infoRows={[
        { label: t("market.phone.creator"), value: isOfficialEntry ? "Etude" : entry.author },
        { label: t("market.detail.version"), value: `v${entry.version}` },
        ...(entry.updated ? [{ label: t("market.detail.updated"), value: niceDate(entry.updated) }] : []),
        { label: t("market.phone.category"), value: t("market.kind.deck") },
        { label: t("market.detail.cardsLabel", { count: n }), value: fmtNumber(n) },
        { label: t("market.detail.updates"), value: t("market.detail.included") },
        { label: t("market.detail.size"), value: formatBytes(entry.bytes) },
        { label: t("market.phone.compatibility"), value: t(isIOSApp() ? "market.phone.compatibilityApple" : "market.phone.compatibilityAll") },
        { label: t("market.detail.age"), value: <span data-age-rating>13+</span> },
        ...(entry.owned
          ? [{ label: t("market.phone.status"), value: <span className="inline-flex items-center gap-1 text-foreground"><BadgeCheck className="size-4" />{t("market.state.owned")}</span> }]
          : apple?.product
            ? [{ label: t("market.phone.price"), value: apple.product.displayPrice }]
            : canShowPurchases()
              ? [{ label: t("market.phone.price"), value: money(entry.price, entry.currency) }]
              : []),
      ]}
      entryKey={sKey}
      authorToHide={authorToHide}
      authorHidden={authorHidden}
      onHideAuthor={onHideAuthor}
      onShowAuthor={onShowAuthor}
      notice={notice}
      onBack={onBack}
    />
  );
}
