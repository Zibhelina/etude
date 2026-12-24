import { ChoiceContent, ChoiceTrigger, PageTitle } from "@/components/ui/workspace";
import { FlashcardsDesktopNav } from "@/components/flashcards-subpages";
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import { Play } from "lucide-react";
import { Select, SelectItem, SelectSeparator, SelectValue } from "@/components/ui/select";
import { ChartTip, fmtDay, type Part } from "@/components/stats-charts";
import { api, type DeckNode, type Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { DeckIcon } from "@/components/deck-icon";
import { editorialSkinUrl, resolveSingleDeckCover } from "@/lib/deck-skins";
import { hasPicture } from "@/lib/deck-icons";
import { useEtudeSrc } from "@/lib/local-url";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { t, translateApiError, useI18n } from "@/lib/i18n";
import { RANGES, RANGE_KEYS, type RangeKey, num, pct } from "./model";

/** Wording the catalogs don't carry yet: other languages show the nearest string they have. */
export function useCopy() {
  const { t, locale } = useI18n();
  const copy = (english: string, nearest: string) => (locale === "en" ? english : nearest);
  const rangeName = (r: RangeKey) => r === "7d" ? t("stats.activity.range.7d") : r === "30d" ? t("stats.activity.range.30d")
    : r === "1y" ? copy("1 year", t("editor.time.years", { count: 1, value: num(1) })) : copy("All time", t("decks.common.all"));
  const rangeLabel = (r: RangeKey) => r === "7d" ? t("stats.activity.rangeShort.7d") : r === "30d" ? t("stats.activity.rangeShort.30d")
    : r === "1y" ? copy("1y", t("editor.time.years", { count: 1, value: num(1) })) : t("decks.common.all");
  return { t, copy, rangeName, rangeLabel };
}

/** Ratings, hours and pass rates are counted by the engine over its window, so each range is its own read. */
export function useRangeStats(base: Stats, deck: string | undefined, range: RangeKey, onError: (message: string) => void) {
  const [read, setRead] = useState<{ range: RangeKey; stats: Stats }>();
  useEffect(() => {
    if (range === "1y") return;
    let live = true;
    api.stats({ deck }, RANGES[range]).then(
      (stats) => { if (live) setRead({ range, stats }); },
      (e) => { if (live) onError(translateApiError((e as Error).message, (e as { code?: string }).code)); },
    );
    return () => void (live = false);
  }, [deck, range, onError]);
  // The previous range stays on screen, under its own name, until the next one is read.
  return range === "1y" ? { range, stats: base } : read;
}

export function DeskRangeBar({ range, onRange }: { range: RangeKey; onRange(r: RangeKey): void }) {
  const { t, rangeName, rangeLabel, copy } = useCopy();
  return (
    <div className="sd-embedded-bar">
      <Pills label={copy("Time range", t("stats.activity.rangeAria"))} value={range} onChange={onRange}
        options={RANGE_KEYS.map((r) => [r, rangeLabel(r), rangeName(r)])} />
    </div>
  );
}

export function DeskHeader({ deck, decks, hideScope, range, onRange }: { deck?: string; decks: DeckNode[]; hideScope: boolean; range: RangeKey | null; onRange(r: RangeKey): void }) {
  const { t, rangeName, rangeLabel, copy } = useCopy();
  const live = decks.filter((d) => !d.archived);
  return (
    <header className="sd-head">
      <div className="sd-head-row">
        <PageTitle>{t("stats.title")}</PageTitle>
      </div>
      <div className="sd-subrow">
        <FlashcardsDesktopNav current="stats" />
        <div className="sd-controls">
          {!hideScope && (
            <Select value={deck ?? "__all"} onValueChange={(v) => navigate(v === "__all" ? "/stats" : `/stats?deck=${encodeURIComponent(v)}`, { replace: true })}>
              <ChoiceTrigger aria-label={t("stats.scope.aria")} className="sd-scope">
                {deck && <Cover deck={deck} decks={decks} size={18} />}
                <SelectValue>{deck ? deck.split("::").pop() : t("stats.scope.allDecks")}</SelectValue>
              </ChoiceTrigger>
              <ChoiceContent align="end">
                <SelectItem value="__all">{t("stats.scope.allDecks")}</SelectItem>
                {live.length > 0 && <SelectSeparator />}
                {live.map((d) => (
                  <SelectItem key={d.id} value={d.name}>
                    <span style={{ paddingLeft: d.depth * 14 }}>{d.name.split("::").pop()}</span>
                  </SelectItem>
                ))}
                {deck && !live.some((d) => d.name === deck) && <SelectItem value={deck}>{deck}</SelectItem>}
              </ChoiceContent>
            </Select>
          )}
          {range && (
            <Pills label={copy("Time range", t("stats.activity.rangeAria"))} value={range} onChange={onRange}
              options={RANGE_KEYS.map((r) => [r, rangeLabel(r), rangeName(r)])} />
          )}
        </div>
      </div>
    </header>
  );
}

export function Pills<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: (readonly [T, string, string?])[]; onChange(v: T): void }) {
  return (
    <div className="sd-seg" role="group" aria-label={label}>
      {options.map(([v, text, title]) => (
        <button key={v} type="button" aria-pressed={v === value} title={title} onClick={() => onChange(v)}>{text}</button>
      ))}
    </div>
  );
}

/** A deck's own cover or icon; top-level decks fall back to their editorial cover while subdecks stay clean unless the user sets one. */
const deckNames = new WeakMap<DeckNode[], Map<string, DeckNode>>();
function namedDecks(decks: DeckNode[]): Map<string, DeckNode> {
  let named = deckNames.get(decks);
  if (!named) deckNames.set(decks, named = new Map(decks.map((d) => [d.name, d])));
  return named;
}

export function Cover({ deck, decks, size, ownOnly = false }: { deck: string; decks: DeckNode[]; size: number; ownOnly?: boolean }) {
  const own = namedDecks(decks).get(deck);
  const top = ownOnly ? undefined : namedDecks(decks).get(deck.split("::")[0]);
  const hasOwnSkin = Boolean(own?.config?.skin || (own?.config?.skinBundle && Object.keys(own.config.skinBundle).length > 0));
  const srcDeck = hasOwnSkin ? own : top;
  const ownSkin = srcDeck?.config?.skin;
  const ownBundle = srcDeck?.config?.skinBundle;
  const icon = [own?.icon, top?.icon].find(hasPicture);
  const fallback = ownOnly ? null : editorialSkinUrl(deck.split("::")[0], "square");
  const src = useEtudeSrc(
    resolveSingleDeckCover({ name: deck, skin: ownSkin, skinBundle: ownBundle }, "square", false)
      ?? (icon ? null : fallback),
  );
  if (ownOnly && !src && !icon) return null;
  return (
    <span className="sd-cover" style={{ width: size, height: size }} aria-hidden>
      {src ? <img src={src} alt="" draggable={false} /> : icon ? <DeckIcon icon={icon} size={size} /> : null}
    </span>
  );
}

/** The Veil skeleton stands where the figures, the year and the four charts will be. */
export function DeskLoading() {
  const bone = (width: number | string, height: number, style?: CSSProperties) => <span className="et-shimmer sd-bone" style={{ width, height, ...style }} />;
  return (
    <div aria-busy>
      <div className="sd-figures">
        {[104, 128, 72, 88].map((w) => <div key={w}>{bone(w, 34, { borderRadius: 10 })}{bone(w + 34, 12)}</div>)}
      </div>
      <div className="sd-band is-loading">
        {bone(92, 16)}
        {bone(280, 12, { marginTop: 12 })}
        <div className="et-shimmer sd-sk-heat" />
      </div>
      <div className="sd-pair">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="et-sk-plate sd-sk-card">
            <div className="flex justify-between">{bone(116, 15)}{bone(72, 12)}</div>
            {bone("62%", 12)}
            <div className="sd-sk-plot">
              {i % 3 === 0 ? [62, 88, 34, 71, 96, 48, 77, 58, 90, 52].map((h, k) => <span key={k} className="et-shimmer" style={{ height: `${h}%` }} />) : bone("100%", 96, { borderRadius: 12, alignSelf: "end" })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
export const copyless = (key: string) => t(key);

export function Panel({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sd-card" aria-label={title}>
      <div className="sd-title"><h2>{title}</h2>{typeof aside === "string" ? <small>{aside}</small> : aside}</div>
      {children}
    </section>
  );
}

/** A tooltip above the hovered mark, in the box's own coordinates (panes can be zoomed). */
export function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<{ x: number; y: number; lines: ReactNode[]; key: number } | null>(null);
  const show = (el: Element, key: number, lines: ReactNode[]) => {
    if (!box.current) return;
    const zoom = cssZoom(box.current) || 1, a = box.current.getBoundingClientRect(), b = el.getBoundingClientRect();
    setTip({ x: (b.left - a.left + b.width / 2) / zoom, y: (b.top - a.top) / zoom, lines, key });
  };
  return { box, show, hide: () => setTip(null), at: tip?.key ?? -1, node: <ChartTip tip={tip} width={box.current?.clientWidth ?? 300} /> };
}

// ------------------------------------------------------------------ desktop charts

export interface Bar { key: string; value: number; tick: string; tip: ReactNode[] }

export function Plot({ bars, label, hot, average, mark, low, tall, cap }: { bars: Bar[]; label: string; hot?: number; average?: number; mark?: { at: number; label: string } | null; low?: boolean; tall?: boolean; cap?: number }) {
  const tip = useTip();
  const max = Math.max(1, cap ?? 0, ...(cap ? [] : bars.map((b) => b.value)));
  const onMove = (e: PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const i = Math.min(bars.length - 1, Math.max(0, Math.floor(((e.clientX - box.left) / box.width) * bars.length)));
    const el = e.currentTarget.children[i]?.firstElementChild;
    if (el && i !== tip.at) tip.show(el, i, bars[i].tip);
  };
  return (
    <div className={cn("sd-plot", low && "is-low", tall && "is-tall")} ref={tip.box}>
      <div className={cn("sd-bars", bars.length > 40 && "is-dense", tip.at >= 0 && "has-hot")} role="img" aria-label={label} onPointerMove={onMove} onPointerLeave={tip.hide}>
        {bars.map((b, i) => (
          <span key={b.key} className={cn(i === hot && "is-key", i === tip.at && "is-hot")}>
            <i className={cn("stats-grow", b.value > max && "is-cut")} style={{ height: b.value ? `${Math.min(100, Math.max(2, (b.value / max) * 100))}%` : 0, transformOrigin: "bottom" }} />
          </span>
        ))}
      </div>
      {average != null && average > 0 && <div className="sd-average" style={{ bottom: `${Math.min(100, (average / max) * 100)}%` }} />}
      {mark && <div className={cn("sd-mark", mark.at > bars.length * 0.7 && "is-flipped")} style={{ left: `${(mark.at / bars.length) * 100}%` }}><span>{mark.label}</span></div>}
      {tip.node}
    </div>
  );
}

export function Axis({ marks }: { marks: [number, string][] }) {
  return <div className="sd-axis" aria-hidden>{marks.map(([x, label]) => <span key={x} className={x <= 2 ? "is-start" : x >= 98 ? "is-end" : undefined} style={{ left: `${x}%` }}>{label}</span>)}</div>;
}

export const shortDay = (day: string) => fmtDay(day, { month: "short", day: "numeric" });

export function Split({ parts, label, row }: { parts: Part[]; label: string; row?: boolean }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  const share = (v: number) => (total ? pct(v / total) : "—");
  return (
    <>
      <div className={cn("sd-split", !total && "is-empty")} role="img" aria-label={`${label}: ${parts.map((p) => `${p.label} ${share(p.value)}`).join(", ")}`}>
        {parts.filter((p) => p.value > 0).map((p) => <i key={p.key} style={{ flexGrow: p.value, background: p.color }} />)}
      </div>
      <div className={cn("sd-keys", row && "is-row")}>
        {parts.map((p) => {
          const Tag = p.onPick ? "button" : "span";
          return (
            <Tag key={p.key} {...(p.onPick ? { type: "button" as const, onClick: p.onPick } : {})} title={[num(p.value), p.hint].filter(Boolean).join(" · ")}>
              <i style={{ background: p.color }} />{p.label}<b>{share(p.value)}</b>
            </Tag>
          );
        })}
      </div>
    </>
  );
}

export const Track = ({ value, label }: { value: number; label: string }) => <div className="sd-track" role="img" aria-label={label}><i style={{ width: `${value * 100}%` }} /></div>;
export const Orb = ({ label, onClick }: { label: string; onClick(): void }) => <button type="button" className="sd-orb" aria-label={label} title={label} onClick={onClick}><Play size={12} aria-hidden /></button>;
