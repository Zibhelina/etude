// Coming soon: decks the Etude team is still making, from the catalog's coming-soon.json. A tile and a page like any
// other deck, with "Coming soon" where the price or the button would be. Nothing to install, buy or sign up for, and
// the store apps never show them (canShowPurchases).
import { Hourglass, Layers } from "lucide-react";
import { api, type ComingSoonEntry } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import { AGE_CELL, DetailLayout, paragraphs, withSlot, type InfoCell } from "@/components/market-detail";
import { MediaGallery } from "@/components/market-gallery";
import { Logo } from "@/components/logo";
import { t, useI18n } from "@/lib/i18n";

/** "1,026 kanji · 6 grades": the first two facts, for a tile. */
export const soonMeta = (e: ComingSoonEntry) => e.facts.slice(0, 2).map((f) => `${f.value} ${f.label.charAt(0).toLowerCase()}${f.label.slice(1)}`).join(" · ") || t("market.kind.deck");

export function SoonCover({ entry }: { entry: ComingSoonEntry }) {
  if (entry.cover) return <EtudeImg src={api.comingSoonUrl(entry.id, "cover")} alt="" loading="lazy" />;
  return (
    <div className="flex size-full items-center justify-center gap-2.5 bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_15%,var(--et-tile-bg))_0%,var(--et-tile-bg)_52%,var(--et-tile-elevated)_100%)] px-5 text-muted-foreground">
      <Layers className="size-4 shrink-0 text-primary" />
      <span className="mk-serif truncate text-[17px] text-foreground">{entry.name}</span>
    </div>
  );
}

export function SoonTile({ entry, onOpen }: { entry: ComingSoonEntry; onOpen(): void }) {
  const { t } = useI18n();
  return (
    <div role="link" tabIndex={0} className="mk-tile" onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()} data-soon={entry.id}>
      <div className="mk-cover"><SoonCover entry={entry} /></div>
      <div className="mk-tile-body">
        <div className="mk-tile-title"><b>{entry.name}</b><span className="mk-soon-mark">{t("market.soon.badge")}</span></div>
        <p>{entry.tagline || t("market.kind.deck")}</p>
        <div className="mk-tile-meta"><span>{soonMeta(entry)}</span></div>
      </div>
    </div>
  );
}

export function SoonDetail({ entry, menu, onBack }: { entry: ComingSoonEntry; menu?: React.ReactNode; onBack(): void }) {
  const { t } = useI18n();
  const info: InfoCell[] = [AGE_CELL, ...entry.facts.map((f) => ({ label: f.label, value: f.value }))];
  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      icon={
        <div className="mk-squircle rounded-[22px]" style={{ width: 104, height: 104 }}>
          {entry.cover ? (
            <EtudeImg src={api.comingSoonUrl(entry.id, "cover")} alt="" className="size-full object-cover object-[76%_50%]" />
          ) : (
            <div className="grid size-full place-items-center bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_20%,var(--card))_0%,var(--card)_58%,var(--card)_100%)] text-primary">
              <Hourglass className="size-10" />
            </div>
          )}
        </div>
      }
      head={
        <>
          <div className="mk-eyebrow">{t("market.soon.eyebrow")}</div>
          <h1 className="mk-serif">{entry.name}</h1>
          <div className="mk-by">{withSlot(t("market.detail.by", { author: "\0" }), <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><Logo className="size-4 shrink-0" />Etude</span>)}</div>
        </>
      }
      gallery={<MediaGallery name={entry.name} media={entry.media} url={(i) => api.comingSoonUrl(entry.id, i)} cover={<SoonCover entry={entry} />} />}
      actions={
        <div className="mk-soon-state" role="status" data-soon-state>
          <Hourglass className="size-[18px]" />
          <div>
            <b>{t("market.soon.badge")}</b>
            <span>{t("market.soon.detailMessage")}</span>
          </div>
        </div>
      }
      info={info}
    >
      <section className="mk-sec">
        <h3 className="mk-serif">{t("market.detail.aboutDeck")}</h3>
        {paragraphs(entry.description || entry.tagline || t("market.detail.noDescription")).map((x, i) => <p key={i}>{x}</p>)}
      </section>
      {entry.parts.length > 0 && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.detail.whatsInside")}</h3>
          <div className="mk-parts">{entry.parts.map((x, i) => <span key={i}>{x}</span>)}</div>
        </section>
      )}
      {entry.tags.length > 0 && (
        <div className="mk-source">
          <span>{entry.tags.slice(0, 6).map((tag) => `#${tag}`).join(" ")}</span>
        </div>
      )}
    </DetailLayout>
  );
}
