// The sheets behind Study's "More actions" on a phone: what the scheduler knows about this card, how the session
// looks, and what the four ratings do. They open over the card, so nothing about its answer is shown here.
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { daysWords, untilWords } from "@/components/item-memory";
import { useSheetDetent } from "@/components/phone-shell";
import { ratingLabel } from "@/components/study-shell";
import { Switch } from "@/components/ui/switch";
import { api, type ItemDetail, type Rating, type StudyCard } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";

export type StudySheet = "info" | "options" | "ratings";

const DAY = 86_400_000;
const RATINGS: Rating[] = [1, 2, 3, 4];
const RATING_COLOR = ["", "var(--again)", "var(--hard)", "var(--good)", "var(--easy)"];

function Sheet({ open, onClose, title, description, children }: { open: boolean; onClose(): void; title: string; description?: string; children: ReactNode }) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const dialog = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open]);
  if (!presence.mounted) return null;
  return createPortal(
    <div
      ref={dialog}
      tabIndex={-1}
      className="fixed inset-0 z-50 outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      inert={presence.closing || undefined}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        } else if (e.key === "Tab") {
          const stops = e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled");
          const first = stops[0], last = stops[stops.length - 1];
          if (!first || e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
            e.preventDefault();
            (e.shiftKey ? last : first)?.focus();
          }
        }
      }}
    >
      <div className="m-scrim-in score-scrim absolute inset-0" data-state={presence.state} data-closing={presence.closing ? "" : undefined} onClick={onClose} />
      <div
        ref={sheet.ref}
        className="st-sheet-phone m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-3 active:cursor-grabbing">
          <span className="h-1 w-10 rounded-full bg-foreground/22" />
        </div>
        <div data-grab className="flex shrink-0 touch-none items-start justify-between gap-3 px-2 pb-4">
          <div className="min-w-0">
            <h2 className="text-[1.25rem] leading-tight font-semibold tracking-[-0.02em]">{title}</h2>
            {description && <p className="mt-1 text-[13.5px] break-words text-muted-foreground">{description}</p>}
          </div>
          <button type="button" className="st-sheet-done" onClick={onClose}>{t("editor.common.done")}</button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

const Row = ({ label, value }: { label: ReactNode; value: ReactNode }) => (
  <div className="st-info-row">
    <dt>{label}</dt>
    <dd>{value}</dd>
  </div>
);

export function CardInfoSheet({ open, onClose, card, typeName }: { open: boolean; onClose(): void; card: StudyCard; typeName: string }) {
  const { t, fmtNumber, fmtDateTime } = useI18n();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    setFailed(false);
    setItem(null);
    api.item(card.itemId).then(
      (got) => { if (seq.current === mine) setItem(got); },
      () => { if (seq.current === mine) setFailed(true); },
    );
  }, [card.itemId]);
  useEffect(() => {
    if (open) load();
    return () => { seq.current++; };
  }, [open, load]);

  const c = item?.cards.find((x) => x.id === card.cardId);
  const S = Number(c?.stability) || 0;
  const gap = c?.last_review ? (Date.parse(c.due) - Date.parse(c.last_review)) / DAY : 0;
  const dueIn = c ? Date.parse(c.due) - Date.now() : 0;
  const state = !c ? "" : c.suspended ? t("editor.state.suspended") : c.state === 0 ? t("editor.state.new") : c.state === 2 ? t("editor.state.review") : t("editor.state.learning");
  // A learning card is seen again in minutes: a chance of recalling it says little then.
  const recall = c && c.state === 2 && c.retrievability != null ? c.retrievability : null;
  const reviews = item?.reviews.filter((r) => r.card_id === card.cardId).sort((a, b) => b.ts.localeCompare(a.ts)).slice(0, 6) ?? [];
  return (
    <Sheet open={open} onClose={onClose} title={t("study.info.title")} description={`${card.deck.split("::").join(" › ")} · ${typeName}`}>
      {failed || (item && !c) ? (
        <div className="st-info-failed" role="alert">
          <p>{t("study.info.failed")}</p>
          <button type="button" onClick={load}>{t("compose.retry")}</button>
        </div>
      ) : !c ? (
        <div className="flex flex-col gap-3 px-2 pb-2" role="status" aria-label={t("decks.common.loading")}>
          <div className="m-shimmer h-10 w-28 rounded-[8px]" />
          {[0, 1, 2, 3, 4].map((i) => <div key={i} className="m-shimmer h-[18px] rounded-[6px]" style={{ width: `${96 - i * 7}%` }} />)}
        </div>
      ) : (
        <>
          <div className="st-info-hero">
            <div>
              <b>{recall != null ? fmtNumber(recall, { style: "percent", maximumFractionDigits: 0 }) : state}</b>
              <span>{recall != null ? t("editor.memory.recallChanceLabel") : c.state === 0 ? t("editor.memory.notStudiedYet") : dueIn <= 0 ? t("editor.memory.dueNow") : t("editor.memory.comesBackIn", { duration: untilWords(c.due) })}</span>
            </div>
          </div>
          <dl className="st-info-group">
            <Row label={t("study.info.state")} value={state} />
            {c.state !== 0 && <Row label={t("study.info.due")} value={dueIn <= 0 ? t("editor.memory.dueNow") : fmtDateTime(c.due, { dateStyle: "medium", timeStyle: "short" })} />}
            {gap > 0 && c.state === 2 && <Row label={t("study.info.interval")} value={daysWords(gap)} />}
            {S > 0 && <Row label={t("study.info.stability")} value={daysWords(S)} />}
            {c.state !== 0 && Number(c.difficulty) > 0 && <Row label={t("study.info.difficulty")} value={`${fmtNumber(Number(c.difficulty), { minimumFractionDigits: 1, maximumFractionDigits: 1 })} / 10`} />}
            <Row label={t("editor.memory.factReviews")} value={fmtNumber(c.reps)} />
            {c.state !== 0 && <Row label={t("editor.memory.factTimesMissed")} value={fmtNumber(c.lapses)} />}
            <Row label={t("study.info.added")} value={fmtDateTime(item!.created, { dateStyle: "medium" })} />
            {item!.tags.length > 0 && <Row label={t("editor.common.tags")} value={item!.tags.map((tag) => (tag === "flagged" ? t("study.info.flagged") : tag)).join(", ")} />}
          </dl>
          {reviews.length > 0 && (
            <>
              <h3 className="st-info-label">{t("study.info.recent")}</h3>
              <ol className="st-info-group">
                {reviews.map((r) => (
                  <li key={r.id} className="st-info-row">
                    <span className="flex items-center gap-2.5">
                      <i className="size-2 rounded-full" style={{ background: RATING_COLOR[r.rating] ?? "var(--muted-foreground)" }} aria-hidden="true" />
                      {r.rating >= 1 && r.rating <= 4 ? ratingLabel(r.rating as Rating) : t("study.rating.practice")}
                    </span>
                    <time dateTime={r.ts}>{fmtDateTime(r.ts, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</time>
                  </li>
                ))}
              </ol>
            </>
          )}
        </>
      )}
    </Sheet>
  );
}

const OPTIONS = ["showButtonIntervals", "showRemainingCount", "showCardTimer", "minimalReviewChrome"] as const;
type Options = Record<(typeof OPTIONS)[number], boolean>;

export function StudyOptionsSheet({ open, onClose, prefs, onAll }: { open: boolean; onClose(): void; prefs: Options; onAll(): void }) {
  const { t } = useI18n();
  // What was just switched, until the saved settings come back with it.
  const [draft, setDraft] = useState<Partial<Options>>({});
  useEffect(() => setDraft({}), [open, prefs]);
  const set = async (key: keyof Options, on: boolean) => {
    haptic("selection");
    setDraft((d) => ({ ...d, [key]: on }));
    try {
      await api.saveSettings({ [key]: on });
    } catch (e) {
      setDraft((d) => ({ ...d, [key]: undefined }));
      toast.error((e as Error).message);
    }
  };
  return (
    <Sheet open={open} onClose={onClose} title={t("study.options.title")} description={t("study.options.description")}>
      <div className="st-info-group">
        {OPTIONS.map((key) => (
          <label key={key} className="st-option">
            <span>
              <b>{t(`settings.page.${key}Title`)}</b>
              <small>{t(`settings.page.${key}Description`)}</small>
            </span>
            <Switch checked={draft[key] ?? prefs[key]} onCheckedChange={(on) => void set(key, on)} />
          </label>
        ))}
      </div>
      <button type="button" className="st-sheet-link" onClick={() => { onClose(); onAll(); }}>{t("study.options.all")}</button>
    </Sheet>
  );
}

export function RatingGuideSheet({ open, onClose }: { open: boolean; onClose(): void }) {
  const { t } = useI18n();
  return (
    <Sheet open={open} onClose={onClose} title={t("study.ratings.title")} description={t("study.ratings.description")}>
      <dl className="st-info-group">
        {RATINGS.map((r) => (
          <div key={r} className="st-rating-row">
            <i style={{ background: RATING_COLOR[r] }} aria-hidden="true" />
            <div>
              <dt>{ratingLabel(r)}</dt>
              <dd>{t(`study.ratings.${r}`)}</dd>
            </div>
          </div>
        ))}
      </dl>
    </Sheet>
  );
}
