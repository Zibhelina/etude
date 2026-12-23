// Coming soon: decks the Etude team is still making, from the catalog's coming-soon.json. A tile and a page like any
// other deck, with "Coming soon" where the price or the button would be. Nothing to install, buy or sign up for, and
// the store apps never show them (canShowPurchases).
import { Hourglass, Layers } from "lucide-react";
import { api, type ComingSoonEntry } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import { About, AGE_CELL, DetailLayout, specRows, withSlot, type InfoCell } from "@/components/market-detail";
import { MediaGallery } from "@/components/market-gallery";
import { OfficialSeal } from "@/components/market-official";
import { t, useI18n } from "@/lib/i18n";

export function SoonCover({ entry }: { entry: ComingSoonEntry }) {
  if (entry.cover) return <EtudeImg src={api.comingSoonUrl(entry.id, "cover")} alt="" loading="lazy" />;
  return (
    <div className="flex size-full items-center justify-center gap-2.5 bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_15%,var(--et-tile-bg))_0%,var(--et-tile-bg)_52%,var(--et-tile-elevated)_100%)] px-5 text-muted-foreground">
      <Layers className="size-4 shrink-0 text-primary" />
      <span className="truncate text-[17px] font-semibold text-foreground">{entry.name}</span>
    </div>
  );
}

export function SoonDetail({ entry, menu, onBack }: { entry: ComingSoonEntry; menu?: React.ReactNode; onBack(): void }) {
  const { t } = useI18n();
  const info: InfoCell[] = [...entry.facts.slice(0, 5).map((f) => ({ label: f.label, value: f.value })), AGE_CELL];
  const cover = entry.cover ? <EtudeImg src={api.comingSoonUrl(entry.id, "cover")} alt="" /> : null;
  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      backdrop={cover}
      icon={<span className="mk-ico">{cover ?? <Hourglass />}</span>}
      head={
        <>
          <h1>{entry.name}<OfficialSeal size={18} /></h1>
          <div className="mk-byline"><span>{withSlot(t("market.detail.by", { author: "\0" }), <b>Etude</b>)}</span><span>{t("market.kind.deck")}</span></div>
          {entry.tagline && <p className="mk-tagline">{entry.tagline}</p>}
        </>
      }
      actions={
        <div className="mk-soon-state" role="status" data-soon-state>
          <b><Hourglass className="size-4" />{t("market.soon.badge")}</b>
          <span>{t("market.soon.detailMessage")}</span>
        </div>
      }
      info={info}
      gallery={<MediaGallery name={entry.name} media={entry.media} url={(i) => api.comingSoonUrl(entry.id, i)} cover={<SoonCover entry={entry} />} />}
      specs={[...specRows({ creator: "Etude", category: t("market.kind.deck") }), ...entry.facts.slice(5).map((f) => ({ label: f.label, value: f.value }))]}
      footer={entry.tags.length > 0 && <span>{entry.tags.slice(0, 6).map((tag) => `#${tag}`).join(" ")}</span>}
    >
      <About title={t("market.detail.aboutDeck")} text={entry.description || entry.tagline || t("market.detail.noDescription")} parts={entry.parts} />
    </DetailLayout>
  );
}
