import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { useHScroll } from "@/lib/hscroll";
import { canShowPurchases } from "@/lib/platform";
import { OfficialSeal } from "@/components/market-official";
import { HERO_FEATURED_KEY, type MarketAnyItem, type MarketItem } from "@/lib/market-helpers";
import { actionLabel, firstSentence, hasSeal, itemMeta, prefetchItem } from "./model.ts";
import { CoverImage } from "./cards.tsx";

/** Where each slide rests: the first at the start, the last at the end, the rest centered. */
function slideStops(track: HTMLElement): number[] {
  const max = track.scrollWidth - track.clientWidth;
  const slides = [...track.children] as HTMLElement[];
  const first = slides[0]?.offsetLeft ?? 0;
  return slides.map((el, i) => (i === 0 ? 0 : i === slides.length - 1 ? max : el.offsetLeft - first - (track.clientWidth - el.offsetWidth) / 2));
}

/** The featured carousel: one wide slide with the next peeking in. The art follows the scroll, so the next cover already fills the peek. */
export function Featured({ items, busyKeys, onOpen, onAct }: { items: MarketItem[]; busyKeys: ReadonlySet<string>; onOpen(it: MarketItem): void; onAct(it: MarketItem): void }) {
  const { t } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const userScrolled = useRef(false);
  const [at, setAt] = useState(0);
  const hs = useHScroll(track, { dep: items.length });
  const firstKey = items[0]?.key ?? "";
  const sync = useCallback(() => {
    const el = track.current;
    if (!el?.children.length) return;
    const stops = slideStops(el);
    let p = stops.length - 1;
    for (let i = 1; i < stops.length; i++) {
      if (el.scrollLeft < stops[i]) {
        p = i - 1 + Math.max(0, (el.scrollLeft - stops[i - 1]) / (stops[i] - stops[i - 1]));
        break;
      }
    }
    [...el.children].forEach((slide, i) => {
      const d = i - p;
      (slide as HTMLElement).style.setProperty("--shift", Math.max(0, Math.min(1, d)).toFixed(3));
      (slide as HTMLElement).style.setProperty("--show", Math.max(0, 1 - Math.abs(d) * 1.7).toFixed(3));
    });
    setAt(Math.round(p));
  }, []);
  // Paid entries load after the rest and go first; stay at the start so they lead, unless the reader has moved.
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    if (!userScrolled.current) el.scrollLeft = 0;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [firstKey, items.length, sync]);
  const frame = useRef(0);
  const onScroll = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      sync();
    });
  }, [sync]);
  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);
  if (!items.length) return null;
  const moved = () => { userScrolled.current = true; };
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    moved();
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: slideStops(el)[Math.max(0, Math.min(items.length - 1, i))], behavior: smooth ? "smooth" : "instant" });
  };
  return (
    <section className="mk-feat" aria-label={t("market.featured.title")} data-featured>
      <div className="mk-feat-stage">
        <div
          className="mk-feat-track"
          ref={track}
          {...hs.rowProps}
          onPointerDown={moved}
          onWheel={moved}
          onScroll={onScroll}
          // Before the shared row handler, which pages by left edges; these slides rest centered.
          onKeyDownCapture={(e) => {
            if (e.target !== e.currentTarget || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
            e.preventDefault();
            e.stopPropagation();
            go(at + (e.key === "ArrowRight" ? 1 : -1));
          }}
          aria-label={t("market.featured.rowAria")}
          data-featured-row
        >
          {items.map((it, i) => {
            const e = it.e;
            const buying = it.paid && canShowPurchases() && !it.e.owned && !it.e.installed;
            const kicker = it.paid ? (canShowPurchases() && !it.e.owned ? t("market.hero.newPaidDeck") : t("market.tab.yours")) : t(HERO_FEATURED_KEY[it.e.kind]);
            const label = actionLabel(it);
            const cta = buying ? t("market.paid.buyWithPrice", { price: label }) : !it.paid && !it.e.installed && it.e.kind !== "theme" ? `${label} · ${t("market.state.free")}` : label;
            const by = hasSeal(it) ? "Etude" : e.author;
            const meta = itemMeta(it);
            return (
              <article
                key={it.key}
                className="mk-fcard"
                onClick={() => (i === at ? onOpen(it) : go(i))}
                onMouseEnter={() => prefetchItem(it)}
                onFocus={() => prefetchItem(it)}
                data-market-hero={it.key}
              >
                <div className="mk-fcard-art" aria-hidden="true"><CoverImage it={it} /></div>
                <div className="mk-fcard-body" inert={i !== at}>
                  <span className="mk-fcard-eyebrow">{kicker}</span>
                  <h2>{e.name}{hasSeal(it) && <OfficialSeal size={17} />}</h2>
                  <p>{firstSentence(e.description, 190) || e.name}</p>
                  <span className="mk-fcard-meta">{it.paid ? meta : `${meta} · ${by}`}</span>
                  <div className="mk-fcard-actions">
                    <button type="button" className="mk-fcta" disabled={busyKeys.has(it.key)} onClick={(ev) => (ev.stopPropagation(), onAct(it))}>
                      {busyKeys.has(it.key) && <Loader2 className="size-4 animate-spin" />}{cta}
                    </button>
                    <button type="button" className="mk-ftext" onClick={(ev) => (ev.stopPropagation(), onOpen(it))}>{t("market.action.details")}</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {items.length > 1 && (
          <>
            <button type="button" className="mk-orb is-glass is-prev" disabled={at === 0} aria-label={t("shell.hscroll.previousAria", { label: t("market.featured.arrowLabel") })} onClick={() => go(at - 1)}><ChevronLeft className="size-[18px]" /></button>
            <button type="button" className="mk-orb is-glass is-next" disabled={at === items.length - 1} aria-label={t("shell.hscroll.nextAria", { label: t("market.featured.arrowLabel") })} onClick={() => go(at + 1)}><ChevronRight className="size-[18px]" /></button>
          </>
        )}
      </div>
      {items.length > 1 && (
        <div className="mk-dots" role="group" aria-label={t("market.featured.title")}>
          {items.map((it, i) => <button key={it.key} type="button" className="mk-dot" aria-label={it.e.name} aria-pressed={i === at} onClick={() => go(i)} />)}
        </div>
      )}
    </section>
  );
}

/** A shelf: up to `rows` lines of three, filled column by column and paged sideways. */
export function Shelf({ title, items, rows, card, onAll, ...rest }: {
  title: string;
  items: MarketAnyItem[];
  rows: number;
  card(it: MarketAnyItem): React.ReactNode;
  onAll?(): void;
  "data-decks-grid"?: boolean;
  "data-paid-section"?: boolean;
  "data-soon-section"?: boolean;
}) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const hs = useHScroll(row, { page: "view", dep: items.length });
  if (!items.length) return null;
  const canScroll = !hs.edge.start || !hs.edge.end;
  return (
    <section className="mk-shelf" {...rest}>
      <div className="mk-shelf-head">
        <h2>{title}</h2>
        <div className="mk-shelf-nav">
          {canScroll && (
            <>
              <button type="button" className="mk-orb" disabled={hs.edge.start} aria-label={t("shell.hscroll.previousAria", { label: title })} onClick={() => hs.page(-1)}><ChevronLeft className="size-4" /></button>
              <button type="button" className="mk-orb" disabled={hs.edge.end} aria-label={t("shell.hscroll.nextAria", { label: title })} onClick={() => hs.page(1)}><ChevronRight className="size-4" /></button>
            </>
          )}
          {onAll && <button type="button" className="mk-pill is-quiet is-sm mk-see-all" aria-label={`${t("market.action.seeAll")}, ${title}`} onClick={onAll}>{t("market.action.seeAll")}<ChevronRight className="size-3.5" /></button>}
        </div>
      </div>
      {/* Three or fewer spread across one line instead of stacking in the first column. */}
      <div className="mk-scroller" style={{ "--rows": Math.min(rows, Math.ceil(items.length / 3)) } as React.CSSProperties} ref={row} {...hs.rowProps} aria-label={t("market.shelf.rowAria", { title })}>
        {items.map(card)}
      </div>
    </section>
  );
}
