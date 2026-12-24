import { cn } from "@/lib/utils";
import { RowBones } from "@/components/market-paid";
import type { MarketFilter } from "@/lib/market-helpers";

// ------------------------------------------------------------------ loading

export const bone = (w: number | string, h: number, cls = "") => <i className={cn("mk-sk et-shimmer", cls)} style={{ width: w, height: h }} />;

/** Discover (or one kind's list) before the catalog arrives, in the same places the real thing takes. */
export function StoreSkeleton({ filter }: { filter: MarketFilter }) {
  const head = (w: number) => <div className="mk-shelf-head">{bone(w, 20)}{bone(72, 14)}</div>;
  const themes = (n: number) => (
    <div className="mk-theme-grid">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="mk-theme-card et-sk-plate">{bone(112, 104, "is-aa")}<div className="mk-sk-lines">{bone("72%", 14)}{bone("50%", 11)}{bone(66, 30)}</div></div>
      ))}
    </div>
  );
  return (
    <div aria-busy="true" data-market-loading>
      {filter === "all" ? (
        <>
          <div className="mk-feat-stage">
            <div className="mk-feat-track is-static">
              <div className="mk-fcard et-sk-plate"><div className="mk-fcard-body is-sk">{bone(104, 11)}{bone("78%", 34)}{bone("92%", 14)}{bone("70%", 14)}<div className="mt-3 flex items-center gap-[18px]">{bone(112, 40)}{bone(56, 14)}</div></div></div>
              <div className="mk-fcard et-sk-plate" />
            </div>
          </div>
          <div className="mk-dots">{bone(22, 7)}{bone(7, 7)}{bone(7, 7)}</div>
          <section className="mk-shelf">{head(72)}<div className="mk-grid"><RowBones n={9} /></div></section>
          <section className="mk-shelf">{head(84)}{themes(3)}</section>
        </>
      ) : (
        <>
          <div className="mk-results-bar">{bone(120, 20)}{bone(132, 34)}</div>
          {filter === "theme" ? themes(9) : <div className="mk-grid"><RowBones n={15} /></div>}
        </>
      )}
    </div>
  );
}

export function DetailSkeleton() {
  return (
    <div className="mk-detail" aria-busy="true">
      <div className="mk-backdrop et-sk-plate" />
      <div className="mk-wrap is-detail">
        <div className="mk-detail-bar" />
        <div className="mk-hero-id">
          {bone(88, 88, "mk-ico")}
          <div className="mk-sk-lines">{bone("46%", 28)}{bone("24%", 13)}{bone("58%", 13)}</div>
          <div className="flex gap-2">{bone(118, 42)}{bone(118, 42)}</div>
        </div>
        <div className="mk-facts">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="grid justify-items-center gap-2">{bone(56, 10)}{bone(44, 15)}</div>)}</div>
        <div className="mk-section">{bone(88, 20)}<div className="mk-trio mt-3.5">{[0, 1, 2].map((i) => <div key={i} className="et-sk-plate aspect-[16/10] !rounded-[18px] !border-0" />)}</div></div>
      </div>
    </div>
  );
}
