import type { CSSProperties } from "react";
import { useI18n } from "@/lib/i18n";
import "../study-desktop.css";

const bone = (width: number | string, height: number, style?: CSSProperties) => (
  <span className="et-shimmer" style={{ width, height, ...style }} />
);

/** A card and its dock while the first card loads, on the same measures as the real ones so nothing moves
 *  when they arrive. `buttons`: how many keys the dock opens with (Study one, Watch two). */
export function CardSkeleton({ buttons = 1 }: { buttons?: 1 | 2 }) {
  const { t } = useI18n();
  return (
    <div className="sx-skeleton" role="status" aria-label={t("decks.common.loading")}>
      <div className="st-stage" aria-hidden>
        <div className="st-col">
          <div className="et-sk-plate sx-sk-card">
            <div className="sx-sk-line">{bone(52, 12)}{bone(94, 12)}</div>
            <div className="sx-sk-text">{bone("86%", 26, { borderRadius: 8 })}{bone("58%", 26, { borderRadius: 8 })}</div>
            <div className="sx-sk-foot">{bone("42%", 13)}{bone(76, 13)}</div>
          </div>
        </div>
      </div>
      <div className="sx-sk-dock" aria-hidden>
        <div className="st-row">{buttons === 2 && bone(120, 48)}{bone("100%", 48, { flex: 1 })}</div>
        {buttons === 2 && <div className="st-sugg st-kbd">{bone(320, 12)}</div>}
      </div>
    </div>
  );
}

/** The course reader before its lesson document is up: one page with a heading, text and a figure. */
export function CourseSkeleton({ label }: { label: string }) {
  return (
    <div className="sx-skeleton sx-sk-course" role="status" aria-label={label}>
      <div className="et-sk-plate sx-sk-card" aria-hidden>
        <div className="sx-sk-line">{bone(94, 12)}</div>
        <div className="sx-sk-text">{bone("64%", 30, { borderRadius: 8 })}</div>
        <div className="sx-sk-text">{bone("100%", 14)}{bone("94%", 14)}{bone("71%", 14)}</div>
        {bone("100%", 212, { borderRadius: 12 })}
        <div className="sx-sk-foot">{bone("42%", 13)}{bone(76, 13)}</div>
      </div>
    </div>
  );
}
