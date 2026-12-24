import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, ChevronLeft, ExternalLink, Eye, EyeOff, Flag, Link2, MoreHorizontal, Share } from "lucide-react";
import { toast } from "sonner";
import { ActionSheet, PhoneGlassButton, type SheetAction } from "@/components/phone-shell";
import { paragraphs } from "@/components/market-detail";
import { editorialSkinUrl } from "@/lib/deck-skins";
import { CONTACT_EMAIL, entryLink, reportMail } from "@/lib/contact";
import { openMail } from "@/lib/account";
import { haptic } from "@/lib/haptics";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PhoneMarketAnyItem } from "./model.ts";
import { MarketSquircle } from "./art.tsx";

/** Capped "What's inside" chip list: first 6 items + clean disclosure toggle so 20+ tags never flood the page. */
export function WhatsInsideChips({ title, items }: { title: string; items: string[] }) {
  const { t } = useI18n();
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, 6);
  const hasMore = items.length > 6;

  return (
    <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
      <h2 className="mb-3 text-[18px] font-bold tracking-[-0.025em] text-foreground">{title}</h2>
      <div className="flex flex-wrap gap-2">
        {shown.map((x, i) => (
          <span
            key={i}
            className="rounded-full bg-[var(--phone-wash)] px-3.5 py-1.5 text-[13.5px] font-medium text-foreground"
          >
            {x}
          </span>
        ))}
      </div>
      {hasMore && (
        <button
          type="button"
          onClick={() => {
            haptic("light");
            setExpanded((v) => !v);
          }}
          className="mt-3 text-[13.5px] font-semibold text-foreground/80 active:opacity-70"
        >
          {expanded ? t("market.phone.showLess") : t("market.phone.showAll", { n: fmtNumber(items.length) })}
        </button>
      )}
    </section>
  );
}

// ============================================================================
// MOBILE DETAIL PAGE SHELL (Full-Bleed Top Fade Banner + Dynamic .hero-scrolled)
// ============================================================================

export interface DetailMetric {
  key: string;
  top: string;
  value: React.ReactNode;
  sub: string;
}

export interface DetailInfoRow {
  label: string;
  value: React.ReactNode;
}

export function PhoneDetailShell({
  item,
  title,
  subtitle,
  aboutHeading,
  officialBadge,
  heroMedia,
  primaryCta,
  compactCta,
  secondaryCta,
  metrics,
  whatsNew,
  previewSection,
  description,
  extraSections,
  ratingsSection,
  infoRows,
  sourceUrl,
  entryKey,
  authorToHide,
  authorHidden,
  onHideAuthor,
  onShowAuthor,
  notice,
  onBack,
}: {
  item: PhoneMarketAnyItem;
  title: string;
  subtitle: string;
  aboutHeading: string;
  officialBadge?: boolean;
  heroMedia?: React.ReactNode;
  primaryCta?: React.ReactNode;
  compactCta?: React.ReactNode;
  secondaryCta?: React.ReactNode;
  metrics: DetailMetric[];
  whatsNew?: { version: string; date?: string; note: string } | null;
  previewSection?: React.ReactNode;
  description: string;
  extraSections?: React.ReactNode;
  ratingsSection?: React.ReactNode;
  infoRows: DetailInfoRow[];
  sourceUrl?: string | null;
  entryKey: string;
  authorToHide?: string | null;
  authorHidden?: boolean;
  onHideAuthor?(): void;
  onShowAuthor?(): void;
  notice?: React.ReactNode;
  onBack(): void;
}) {
  const { t } = useI18n();
  const [folded, setFolded] = useState(false);
  const [heroScrolled, setHeroScrolled] = useState(false);
  const [descExpanded, setDescExpanded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const headerRef = useRef<HTMLDivElement>(null);

  const fallbackHeroUrl = editorialSkinUrl(entryKey);
  const resolvedHero = heroMedia ?? (fallbackHeroUrl ? <img src={fallbackHeroUrl} alt="" /> : undefined);
  const hasHero = Boolean(resolvedHero);

  useEffect(() => {
    window.scrollTo(0, 0);
    setFolded(false);
    setHeroScrolled(false);
    setDescExpanded(false);
  }, [entryKey]);

  useEffect(() => {
    let raf = 0;
    const measure = () => {
      raf = 0;
      const el = headerRef.current;
      const rect = el?.getBoundingClientRect();
      const nextFolded = rect ? rect.bottom < 74 : false;
      setFolded(nextFolded);
      setHeroScrolled(window.scrollY > 110 || nextFolded);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    measure();
    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  const copyLink = () => {
    navigator.clipboard.writeText(entryLink(entryKey)).then(
      () => {
        haptic("success");
        toast.success(t("market.menu.linkCopied"), { description: t("market.menu.linkCopiedDesc") });
      },
      () => toast.error(t("market.menu.copyFailed")),
    );
  };

  const shareEntry = () => {
    const url = entryLink(entryKey);
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      navigator.share({ title, url }).catch((err: unknown) => {
        if ((err as { name?: string })?.name !== "AbortError") copyLink();
      });
      return;
    }
    copyLink();
  };

  const reportProblem = () => {
    openMail(reportMail({ name: title, key: entryKey }));
    toast(t("market.menu.reportToast"), {
      description: t("market.menu.reportToastDesc", { email: CONTACT_EMAIL }),
    });
  };

  const menuGroups: SheetAction[][] = [
    [
      { label: t("market.menu.copyLink"), icon: Link2, onClick: copyLink },
      ...(sourceUrl
        ? [
            {
              label: t("market.detail.seeFilesOnGithub"),
              icon: ExternalLink,
              onClick: () => window.open(sourceUrl, "_blank", "noreferrer"),
            },
          ]
        : []),
      { label: t("market.menu.report"), icon: Flag, onClick: reportProblem },
    ],
    ...(authorToHide
      ? [
          [
            authorHidden
              ? { label: t("market.menu.showAuthor", { author: authorToHide }), icon: Eye, onClick: () => onShowAuthor?.() }
              : {
                  label: t("market.menu.hideAuthor", { author: authorToHide }),
                  icon: EyeOff,
                  tone: "danger" as const,
                  onClick: () => onHideAuthor?.(),
                },
          ],
        ]
      : []),
  ];

  const descParas = useMemo(() => paragraphs(description || t("market.detail.noDescription")), [description, t]);
  const longDesc = description.length > 155 || descParas.length > 1;

  return (
    <div
      className={cn(
        "m-market-detail -mx-4 min-h-[100dvh] pb-14",
        hasHero && "has-detail-hero",
        heroScrolled && "hero-scrolled",
      )}
      data-phone-market-detail={entryKey}
    >
      {/* Floating Top Chrome: < Market + Share + ... over protective scrim; folded left-aligned flex title prevents CTA collision */}
      <div
        className={cn(
          "m-market-bar fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 px-4 pt-[calc(0.6rem+env(safe-area-inset-top))] pb-2.5",
          folded && "is-folded",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <button
            type="button"
            aria-label={t("market.notFound.back")}
            onClick={() => {
              haptic("light");
              onBack();
            }}
            className="pmk-back-btn -ml-2 inline-flex h-10 shrink-0 items-center gap-0.5 rounded-[var(--et-r-control)] px-1.5 text-[16px] font-medium tracking-[-0.015em] text-foreground active:opacity-70"
          >
            <ChevronLeft className="size-[22px] shrink-0" strokeWidth={2.2} />
            {!folded && <span>Market</span>}
          </button>

          {folded && (
            <div className="flex min-w-0 flex-1 items-center gap-2 pr-1">
              <MarketSquircle it={item} size={28} />
              <span className="truncate text-[15px] font-semibold tracking-[-0.02em] text-foreground">
                {title}
              </span>
            </div>
          )}
        </div>

        <div className="-mr-2 flex shrink-0 items-center gap-1">
          {!folded && (
            <PhoneGlassButton
              label={t("market.menu.copyLink")}
              onClick={shareEntry}
              className="!size-10"
            >
              <Share className="size-[19px]" strokeWidth={1.9} />
            </PhoneGlassButton>
          )}
          {folded && compactCta && <div className="m-glass-pop-in">{compactCta}</div>}
          <PhoneGlassButton
            label={t("market.menu.moreOptions")}
            onClick={() => setMenuOpen(true)}
            className="!size-10"
          >
            <MoreHorizontal className="size-[20px]" />
          </PhoneGlassButton>
        </div>
      </div>

      {/* Full-bleed top fade artwork banner overlapping behind the 96x96 rounded square icon */}
      {resolvedHero ? (
        <div className="pmk-hero-banner" data-phone-hero-banner>
          <div className="size-full">{resolvedHero}</div>
        </div>
      ) : (
        <div className="h-[calc(4.4rem+env(safe-area-inset-top))]" />
      )}

      {notice && <div className="relative z-10 px-4 pt-2">{notice}</div>}

      {/* Header Block: 96x96 Rounded Square Icon + Title/Creator Attribution + Prominent CTA */}
      <div ref={headerRef} className="pmk-detail-head flex items-stretch gap-4 px-4 pt-2 pb-5">
        <MarketSquircle it={item} size={96} className="pmk-detail-icon" />
        <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
          <div>
            <h1 className="line-clamp-2 text-[21px] leading-[1.18] font-bold tracking-[-0.028em] text-foreground">
              {title}
            </h1>
            {officialBadge ? (
              <div className="mt-1 inline-flex items-center gap-1 text-[13px] font-medium text-[var(--phone-sub,var(--muted-foreground))]">
                <span>{t("market.phone.officialVerified")}</span>
                <Check className="size-[13px] shrink-0 opacity-75" strokeWidth={2.1} aria-hidden="true" />
              </div>
            ) : (
              <p className="mt-1 truncate text-[13.5px] leading-snug text-[var(--phone-sub,var(--muted-foreground))]">
                {subtitle}
              </p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {primaryCta}
            {secondaryCta}
          </div>
        </div>
      </div>

      {/* Balanced 3-Column Hairline Metadata Strip with proper horizontal padding */}
      {metrics.length > 0 && (
        <div className="px-4">
          <div
            className="grid border-y border-[var(--pmk-rule)] py-3"
            style={{ gridTemplateColumns: `repeat(${Math.min(3, metrics.length)}, minmax(0, 1fr))` }}
          >
            {metrics.slice(0, 3).map((m, idx) => (
              <div
                key={m.key}
                className={cn(
                  "flex min-w-0 flex-col items-center justify-center px-2 text-center",
                  idx > 0 && "border-l border-[var(--pmk-rule)]",
                )}
              >
                <span className="max-w-full truncate text-[10px] font-bold tracking-[0.06em] text-muted-foreground uppercase">
                  {m.top}
                </span>
                <div className="mt-1 flex max-w-full items-center justify-center gap-1 truncate text-[16px] leading-tight font-bold tracking-[-0.02em] text-foreground tabular-nums">
                  {m.value}
                </div>
                <span className="mt-0.5 max-w-full truncate text-[11px] text-muted-foreground">{m.sub}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Clean Swipeable Preview Carousel */}
      {previewSection && (
        <section className="pmk-rail-section py-5">
          <h2 className="mb-3 px-4 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.gallery.previews")}</h2>
          {previewSection}
        </section>
      )}

      {/* About Section + Expandable Description */}
      <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
        <h2 className="mb-2.5 text-[18px] font-bold tracking-[-0.025em] text-foreground">{aboutHeading}</h2>
        <div className="relative">
          <div className={cn("space-y-3 text-[15px] leading-[1.58] text-foreground/88", !descExpanded && longDesc && "line-clamp-3")}>
            {descParas.map((p, i) => (
              <p key={i}>{p}</p>
            ))}
          </div>
          {longDesc && !descExpanded && (
            <div className="mt-1.5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  haptic("light");
                  setDescExpanded(true);
                }}
                className="text-[14px] font-semibold text-foreground active:opacity-70"
              >
                {t("market.phone.showMore")}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Kind-specific sections (What's inside, Card types, Permissions, Live TypePreview, Sample cards) */}
      {extraSections}

      {/* What's New block when present */}
      {whatsNew && (
        <section className="mx-4 border-b border-[var(--pmk-rule)] py-5">
          <div className="flex items-center justify-between">
            <h2 className="text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.whatsNew")}</h2>
            {whatsNew.date && <span className="text-[13px] text-muted-foreground">{whatsNew.date}</span>}
          </div>
          <div className="mt-1 text-[13px] font-medium text-muted-foreground">{t("market.detail.version")} {whatsNew.version}</div>
          <p className="mt-2 text-[14.5px] leading-relaxed text-foreground/90">{whatsNew.note}</p>
        </section>
      )}

      {/* Ratings, Votes & Comments (IMG_6196) */}
      {ratingsSection}

      {/* Information Table (IMG_6197) */}
      <section className="mx-4 pt-5 pb-2">
        <h2 className="mb-2 text-[18px] font-bold tracking-[-0.025em] text-foreground">{t("market.phone.information")}</h2>
        <dl className="divide-y divide-[var(--pmk-rule)]">
          {infoRows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-4 py-3 text-[14.5px]">
              <dt className="shrink-0 text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0 text-right font-medium text-foreground">{row.value}</dd>
            </div>
          ))}
        </dl>

        {/* Bottom Action Links */}
        <div className="mt-1 divide-y divide-[var(--pmk-rule)] border-t border-[var(--pmk-rule)]">
          {sourceUrl && (
            <a
              href={sourceUrl}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-between py-3.5 text-[15px] font-medium text-foreground active:opacity-70"
            >
              <span>{t("market.detail.seeFilesOnGithub")}</span>
              <ExternalLink className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
            </a>
          )}
          <button
            type="button"
            onClick={copyLink}
            className="flex w-full items-center justify-between py-3.5 text-left text-[15px] font-medium text-foreground active:opacity-70"
          >
            <span>{t("market.menu.copyLink")}</span>
            <Link2 className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
          </button>
          <button
            type="button"
            onClick={reportProblem}
            className="flex w-full items-center justify-between py-3.5 text-left text-[15px] font-medium text-foreground active:opacity-70"
          >
            <span>{t("market.menu.report")}</span>
            <AlertTriangle className="size-[18px] text-muted-foreground" strokeWidth={1.9} />
          </button>
        </div>
      </section>

      <ActionSheet open={menuOpen} onClose={() => setMenuOpen(false)} title={title} groups={menuGroups} />
    </div>
  );
}
