import { useEffect, useState, type ReactNode } from "react";
import { CloudDownload, Hourglass, Loader2 } from "lucide-react";
import { t, useI18n } from "@/lib/i18n";
import { themeStyle, ThemeSwatches } from "@/components/settings-theme-preview";
import { api, type MarketEntry } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import type { Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { OfficialSeal } from "@/components/market-official";
import { TitledCover } from "@/components/market-titled";
import { isSoon, KIND_ICON, kindLabel, summaryOf, type MarketAnyItem } from "@/lib/market-helpers";
import { actionLabel, firstSentence, hasSeal, itemMeta, official, prefetchItem } from "./model.ts";

// ------------------------------------------------------------------ discover

/** An entry's icon: its cover, a theme's "Aa" in its own colors, or its kind. */
export function ItemIcon({ it }: { it: MarketAnyItem }) {
  if (!isSoon(it) && !it.paid && it.e.kind === "theme") {
    return <span className="mk-ico is-aa" style={{ ...themeStyle(summaryOf(it.e).theme), background: "var(--background)", color: "var(--foreground)" }} aria-hidden="true">Aa</span>;
  }
  const Icon = isSoon(it) ? Hourglass : KIND_ICON[it.paid ? "deck" : it.e.kind];
  return <span className="mk-ico" aria-hidden="true">{it.e.cover ? <CoverImage it={it} lazy fallback={<Icon />} /> : <Icon />}</span>;
}

/** The entry's cover from wherever its kind of entry keeps it, falling back cleanly on 404/network error. */
export function CoverImage({ it, lazy, fallback = null }: { it: MarketAnyItem; lazy?: boolean; fallback?: ReactNode }) {
  const src = it.paid
    ? it.e.cover
    : isSoon(it)
      ? api.comingSoonUrl(it.e.id, "cover")
      : api.marketCoverUrl(it.e.kind, it.e.id);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
  }, [src]);
  if (!src || failed) return <>{fallback}</>;
  const loading = lazy ? "lazy" as const : undefined;
  const onError = () => setFailed(true);
  if (it.paid) return <img src={src} alt="" loading={loading} draggable={false} onError={onError} />;
  return <EtudeImg src={src} alt="" loading={loading} draggable={false} onError={onError} />;
}

function ActionPill({ it, busy, trying, onAct }: { it: MarketAnyItem; busy: boolean; trying?: boolean; onAct(): void }) {
  useI18n();
  if (isSoon(it)) return <span className="mk-row-soon">{t("market.shelf.comingSoonTitle")}</span>;
  const download = it.paid && it.e.owned && !it.e.installed;
  const label = actionLabel(it, trying);
  return (
    <button type="button" disabled={busy} className="mk-pill is-sm is-tonal" aria-pressed={trying || undefined} aria-label={`${label}, ${it.e.name}`} onClick={(e) => (e.stopPropagation(), onAct())}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : download ? <CloudDownload className="size-4" /> : label}
    </button>
  );
}

/** Opens the entry from anywhere on its card; the name is the button a keyboard reaches. */
export const cardProps = (it: MarketAnyItem, onOpen: () => void) => ({ onClick: onOpen, onMouseEnter: () => prefetchItem(it), onFocus: () => prefetchItem(it), "data-entry": it.key });

/** One shelf row: icon, name, a line about it and its action. */
export function Row({ it, busy, onOpen, onAct }: { it: MarketAnyItem; busy: boolean; onOpen(): void; /** Without one, the button opens the entry's page. */ onAct?(): void }) {
  const { t } = useI18n();
  const subtitle = isSoon(it) ? it.e.tagline || itemMeta(it) : firstSentence(it.e.description, 72) || itemMeta(it);
  return (
    <article className="mk-row" {...cardProps(it, onOpen)}>
      <ItemIcon it={it} />
      <div className="mk-row-body">
        <h3><button type="button" className="mk-name">{it.e.name}</button>{hasSeal(it) && <OfficialSeal size={13} />}</h3>
        <p>{subtitle}</p>
      </div>
      {onAct ? <ActionPill it={it} busy={busy} onAct={onAct} /> : <span className="mk-pill is-sm is-tonal">{t("market.action.details")}</span>}
    </article>
  );
}

/** A theme: "Aa" on its own page color with its review colors, and Try on. */
export function ThemeCard({ it, busy, trying, onOpen, onAct }: { it: MarketAnyItem; busy: boolean; trying: boolean; onOpen(): void; onAct(): void }) {
  useI18n();
  if (isSoon(it) || it.paid) return null;
  const theme: Theme = summaryOf(it.e).theme;
  return (
    <article className={cn("mk-theme-card", trying && "is-trying")} {...cardProps(it, onOpen)}>
      <div className="mk-aa" style={{ ...themeStyle(theme), background: "var(--background)", color: "var(--foreground)" }} aria-hidden="true">
        <span>Aa</span>
        <ThemeSwatches theme={theme} />
      </div>
      <div className="mk-theme-info">
        <h3><button type="button" className="mk-name">{it.e.name}</button></h3>
        <p>{itemMeta(it)}</p>
        <ActionPill it={it} busy={busy} trying={trying} onAct={onAct} />
      </div>
    </article>
  );
}

/** What stands in for previews when an entry has none: its cover with its name, or its first sample cards. */
export function EntryCover({ entry }: { entry: MarketEntry }) {
  useI18n();
  const [coverFailed, setCoverFailed] = useState(false);
  useEffect(() => {
    setCoverFailed(false);
  }, [entry.kind, entry.id, entry.cover]);
  if (entry.cover && !coverFailed) {
    return (
      <TitledCover
        src={api.marketCoverUrl(entry.kind, entry.id)}
        eyebrow={kindLabel(entry.kind)}
        name={entry.name}
        official={official(entry.author)}
        onError={() => setCoverFailed(true)}
      />
    );
  }
  const samples: string[] = summaryOf(entry).samples ?? [];
  return (
    <div className="flex size-full flex-col justify-center gap-2 p-5">
      {(samples.length ? samples : [entry.name]).slice(0, 3).map((line, i) => (
        <div key={i} className="truncate rounded-[12px] bg-[var(--et-matte)] px-4 py-2.5 text-[14.5px] font-semibold">{line}</div>
      ))}
    </div>
  );
}
