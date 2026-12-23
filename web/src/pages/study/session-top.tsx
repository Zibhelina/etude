import type { ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import "../study-desktop.css";

/** The desktop bar shared by Study, Watch and Course: back on the left, where you are and how much is left in
 *  the centre, tools on the right, and progress as the bar's own bottom hairline. Phones keep `StudyTop`. */
export function SessionTop({ title, crumb = [], back, backLabel, onBack, meta, progress, progressLabel, children }: {
  title: string;
  crumb?: string[];
  /** The visible word beside the chevron; the library by default. */
  back?: string;
  backLabel?: string;
  onBack(): void;
  meta?: ReactNode;
  /** 0 to 1, or null when there's nothing to measure. */
  progress?: number | null;
  progressLabel?: string;
  children?: ReactNode;
}) {
  const { t } = useI18n();
  const path = [title, ...crumb];
  const percent = progress == null ? null : Math.round(Math.max(0, Math.min(1, progress)) * 100);
  return (
    <header className="st-top sx-top">
      <button type="button" className="st-back" onClick={onBack} title={backLabel} aria-label={backLabel}>
        <ChevronLeft className="size-4" strokeWidth={2} />
        <span>{back ?? t("decks.common.library")}</span>
      </button>
      <div className="sx-where">
        <div className="sx-path" title={path.join(" › ")}>
          {path.length > 1 && <span className="sx-scope">{title}</span>}
          {path.length > 1 && <ChevronRight className="sx-sep" strokeWidth={1.8} aria-hidden />}
          {path.length > 2 && <><span aria-hidden>…</span><ChevronRight className="sx-sep" strokeWidth={1.8} aria-hidden /></>}
          <strong>{path.at(-1)}</strong>
        </div>
        {meta && <div className="sx-meta">{meta}</div>}
      </div>
      <div className="sx-tools">{children}</div>
      {percent !== null && (
        <div className="sx-progress" role="progressbar" aria-label={progressLabel ?? title} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}>
          <i style={{ width: `${percent}%` }} />
        </div>
      )}
    </header>
  );
}
