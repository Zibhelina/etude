// Phone search across events, exams and board tasks.
import { ChevronRight, Search, X } from "lucide-react";
import type { RefObject } from "react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { CalSheet } from "./phone-ui";

export interface PhoneSearchRow {
  key: string;
  title: string;
  subtitle: string;
}

export function PhoneSearchSheet<T extends PhoneSearchRow>({
  open,
  query,
  hits,
  busy,
  inputRef,
  onQuery,
  onPick,
  onClose,
}: {
  open: boolean;
  query: string;
  hits: T[];
  busy: boolean;
  inputRef: RefObject<HTMLInputElement | null>;
  onQuery: (next: string) => void;
  onPick: (hit: T) => void;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const term = query.trim();
  return (
    <CalSheet
      open={open}
      onClose={onClose}
      title={t("calendar.search.title")}
      tall
      focusFirst="input"
      trailing={
        <button type="button" className="cal-p-text-btn is-strong" onClick={onClose}>
          {t("editor.common.done")}
        </button>
      }
    >
      <div className="cal-p-search" role="search">
        <Search className="size-4" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          placeholder={t("calendar.search.placeholder")}
          aria-label={t("calendar.search.placeholder")}
          onChange={(e) => onQuery(e.target.value)}
        />
        {query && (
          <button
            type="button"
            aria-label={t("editor.common.clearSearch")}
            onClick={() => {
              onQuery("");
              inputRef.current?.focus();
            }}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="cal-p-search-list" aria-live="polite" aria-busy={busy}>
        {!term ? (
          <p className="cal-p-empty">{t("calendar.search.hint")}</p>
        ) : hits.length ? (
          hits.map((hit) => (
            <button
              key={hit.key}
              type="button"
              className="cal-ad-row"
              onClick={() => {
                haptic("light");
                onPick(hit);
              }}
            >
              <i className="cal-ad-bar" aria-hidden="true" />
              <span className="cal-p-event-copy">
                <strong className="truncate">{hit.title}</strong>
                <small className="cal-tabular truncate">{hit.subtitle}</small>
              </span>
              <ChevronRight className="cal-ad-chev size-3.5" aria-hidden="true" />
            </button>
          ))
        ) : busy ? (
          <div role="status" aria-label={t("calendar.search.busy")}>
            {[62, 48, 56].map((w) => (
              <div key={w} className="cal-p-sweep-row" aria-hidden="true">
                <span>
                  <i className="m-shimmer" style={{ width: `${w}%` }} />
                  <i className="m-shimmer" style={{ width: `${w - 20}%` }} />
                </span>
              </div>
            ))}
          </div>
        ) : (
          <p className="cal-p-empty">{t("calendar.search.none", { query: term })}</p>
        )}
      </div>
    </CalSheet>
  );
}
