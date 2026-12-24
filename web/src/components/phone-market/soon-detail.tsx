import { useMemo } from "react";
import { Hourglass } from "lucide-react";
import { mediaForDevice } from "@/components/market-gallery";
import { api } from "@/lib/api";
import { isIOSApp } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import type { PhoneMarketAnyItem, PhoneSoonItem } from "./model.ts";
import { MarketCover } from "./art.tsx";
import { PhonePreviewGallery, type PhonePreviewSlide } from "./gallery.tsx";
import { type DetailMetric, PhoneDetailShell, WhatsInsideChips } from "./detail-shell.tsx";

// ============================================================================
// COMING SOON DETAIL (APP STORE LAYOUT)
// ============================================================================

export function PhoneSoonEntryDetail({ entry, onBack }: { entry: PhoneSoonItem; onBack(): void }) {
  const { t } = useI18n();
  const item: PhoneMarketAnyItem = { paid: false, soon: true, key: `soon/${entry.id}`, e: entry };
  const metrics: DetailMetric[] = [
    ...entry.facts.slice(0, 2).map((f, i) => ({
      key: `fact-${i}`,
      top: f.label.toUpperCase(),
      value: f.value,
      sub: t("market.phone.planned"),
    })),
    { key: "age", top: t("market.detail.age"), value: <span data-age-rating>13+</span>, sub: t("market.phone.years") },
  ];

  const soonSlides: PhonePreviewSlide[] = useMemo(() => {
    const out: PhonePreviewSlide[] = [];
    const deviceMedia = mediaForDevice(entry.media);
    if (deviceMedia.length === 0 && entry.cover) {
      out.push({ kind: "image", src: api.comingSoonUrl(entry.id, "cover"), own: true });
    }
    for (const i of deviceMedia) {
      const src = api.comingSoonUrl(entry.id, i);
      if (/\.(mp4|webm)$/.test(entry.media[i])) out.push({ kind: "video", src });
      else out.push({ kind: "image", src, own: true });
    }
    return out;
  }, [entry.cover, entry.id, entry.media]);

  return (
    <PhoneDetailShell
      item={item}
      title={entry.name}
      subtitle="Etude"
      aboutHeading={t("market.detail.aboutDeck")}
      officialBadge
      heroMedia={
        entry.cover ? (
          <MarketCover src={api.comingSoonUrl(entry.id, "cover")} className="size-full object-cover object-center" />
        ) : undefined
      }
      primaryCta={
        <span className="inline-flex h-[34px] items-center gap-1.5 rounded-full bg-[var(--phone-wash)] px-4 text-[14px] font-semibold text-muted-foreground">
          <Hourglass className="size-3.5" /> {t("market.soon.badge")}
        </span>
      }
      metrics={metrics}
      previewSection={soonSlides.length > 0 ? <PhonePreviewGallery name={entry.name} slides={soonSlides} /> : undefined}
      description={entry.description || entry.tagline || t("market.soon.detailMessage")}
      extraSections={
        entry.parts.length > 0 ? (
          <WhatsInsideChips key={`soon/${entry.id}`} title={t("market.detail.whatsInside")} items={entry.parts} />
        ) : undefined
      }
      infoRows={[
        { label: t("market.phone.creator"), value: "Etude" },
        { label: t("market.phone.status"), value: t("market.soon.badge") },
        { label: t("market.phone.compatibility"), value: t(isIOSApp() ? "market.phone.compatibilityApple" : "market.phone.compatibilityAll") },
        { label: t("market.detail.age"), value: "13+" },
      ]}
      entryKey={`soon/${entry.id}`}
      onBack={onBack}
    />
  );
}
