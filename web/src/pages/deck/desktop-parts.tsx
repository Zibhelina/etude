import { useMemo } from "react";
import { FastForward, Play } from "lucide-react";
import type { DeckNode } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { DeckTally } from "@/pages/deck-helpers";
import { DeckIcon } from "@/components/deck-icon";
import { hasPicture } from "@/lib/deck-icons";
import { leafOf, parentOf } from "@/components/move-deck";
import { studyRemainingCounts } from "@/lib/study-counts";
import { enc } from "./status";

export function Subdecks({ parent, decks }: { parent: string; decks: DeckNode[] }) {
  const { t, fmtNumber: fn } = useI18n();
  const depth0 = parent.split("::").length;
  const childCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of decks) counts.set(parentOf(d.name), (counts.get(parentOf(d.name)) ?? 0) + 1);
    return counts;
  }, [decks]);
  return (
    <section>
      <h2 className="dk-section-title">{t("decks.detail.subdecks")}</h2>
      {decks.map((d) => {
        const w = studyRemainingCounts(d).total;
        const kids = childCounts.get(d.name) ?? 0;
        const note = kids ? t("decks.common.subdecksCount", { count: kids, n: fn(kids) }) : t("decks.common.cardsCount", { count: d.cards, n: fn(d.cards) });
        const open = () => navigate(`/deck?name=${enc(d.name)}`);
        return (
          <div key={d.id} className="lib-row dk-row is-child" style={{ "--depth": d.name.split("::").length - depth0 - 1 } as React.CSSProperties}
            onClick={(e) => { if (!(e.target as HTMLElement).closest("button")) open(); }}>
            {hasPicture(d.icon) ? <span className="dk-thumb"><DeckIcon icon={d.icon} size={28} /></span> : null}
            <div className="dk-name"><button onClick={open}>{leafOf(d.name)}</button><small className="max-sm:hidden">{note}</small></div>
            <DeckTally d={d} tracks="repeat(3, minmax(46px, auto))" />
            {!d.archived && d.cards > 0 ? (
              <button
                className={cn("lib-play dk-orb", !w && "dim")}
                onClick={() => navigate(d.mode === "watch" ? `/watch?deck=${enc(d.name)}` : d.home && d.home !== "queue" ? `/home?deck=${enc(d.name)}` : `/study?deck=${enc(d.name)}${w ? "" : "&ahead=1"}`)}
                aria-label={w ? t("decks.list.practiceDeckAria", { name: leafOf(d.name) }) : t("decks.list.practiceAheadDeckAria", { name: leafOf(d.name) })}
              >
                {w ? <Play size={13} className="translate-x-px fill-current" /> : <FastForward size={14} />}
              </button>
            ) : <span className="w-[34px] shrink-0" aria-hidden />}
          </div>
        );
      })}
    </section>
  );
}

/** The hero, tabs and first rows, in the places they load into. */
export function DetailSkeleton({ compact, label }: { compact: boolean; label: string }) {
  const bone = (width: number | string, height: number, pill = false) => <span className={cn("et-shimmer dk-bone", pill && "is-pill")} style={{ width, height }} />;
  return (
    <div role="status" aria-busy="true" aria-label={label}>
      <div className="dk-topbar">{bone(96, 14)}{bone(142, 30, true)}</div>
      {compact ? (
        <div className="flex items-center gap-3.5">{bone(48, 48)}<div className="grid flex-1 gap-2">{bone(200, 22)}{bone(120, 12)}</div>{bone(116, 36, true)}</div>
      ) : (
        <div className="dk-hero">
          <div className="et-sk-plate" style={{ aspectRatio: "16 / 10" }} />
          <div className="dk-hero-info">{bone(130, 12)}{bone("58%", 34)}{bone("76%", 14)}{bone(210, 14, true)}<div className="dk-hero-actions">{bone(128, 42, true)}{bone(116, 42, true)}</div></div>
        </div>
      )}
      <div className="mt-7 flex h-[39px] items-center gap-7 border-b border-[var(--et-hairline)] px-3.5">{[62, 40, 52, 56].map((w, i) => <span key={i}>{bone(w, 13)}</span>)}</div>
      <div className="et-sk-plate mt-6 grid gap-3 p-5">{bone("34%", 14)}{bone("82%", 12)}{bone("66%", 12)}</div>
    </div>
  );
}
