// Cards on the phone: the list row and the full-height inspector shared by Browse and a deck's Cards tab.
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight, CirclePause, Flag, Play } from "lucide-react";
import { toast } from "sonner";
import { daysWords, PhoneMemoryFacts } from "@/components/item-memory";
import { ItemPreview } from "@/components/item-preview";
import type { ItemRowData } from "@/components/item-editor";
import { Markdown } from "@/components/markdown";
import { PhoneListSkeleton, PhoneLoadError } from "@/components/phone-decks-sheets";
import { builtinTypeName } from "@/components/type-editor/starter";
import { api, type CardType, type DeckNode, type ItemDetail, type SearchRow } from "@/lib/api";
import { editorialSkinUrl, resolveDeckCover } from "@/lib/deck-skins";
import { haptic } from "@/lib/haptics";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { useEtudeSrc } from "@/lib/local-url";
import { useLongPress } from "@/lib/phone";
import { cn } from "@/lib/utils";
import "@/pages/phone-decks-rework.css";

type Translate = ReturnType<typeof useI18n>["t"];
const DAY = 86_400_000;

/** When a card comes back, as short as it can be said. */
export function phoneStatusLabel(r: SearchRow, t: Translate) {
  if (r.suspended) return t("editor.state.suspended");
  if (r.state === 0) return t("editor.state.new");
  if (r.state !== 2) return t("editor.state.learning");
  const left = (new Date(r.due).getTime() - Date.now()) / DAY;
  if (r.interval && left > 0) return daysWords(r.interval);
  return left > 0 ? daysWords(left) : t("editor.filter.due");
}

/** One card in a deck's Cards tab. Press and hold starts selecting. */
export const PhoneCardRow = memo(function PhoneCardRow({ row: r, meta, selecting, checked, onOpen, onToggle }: {
  row: ItemRowData;
  meta: string;
  selecting: boolean;
  checked: boolean;
  onOpen(id: string): void;
  onToggle(id: string): void;
}) {
  const { t } = useI18n();
  const { handlers, held } = useLongPress(() => onToggle(r.itemId));
  return (
    <button
      type="button"
      data-item-row
      className={cn("pdr-card-row pdr-row-hl", (r.suspended || r.archived) && "is-quiet")}
      aria-pressed={selecting ? checked : undefined}
      onClick={() => {
        if (!held()) (selecting ? onToggle : onOpen)(r.itemId);
      }}
      {...handlers}
    >
      {selecting && <span className="pdr-check" data-on={checked || undefined} aria-hidden>{checked && <Check className="size-3.5" strokeWidth={2.6} />}</span>}
      <span className="pdr-browse-main">
        <span className="browse-title">{r.title || r.itemId}</span>
        <span className="truncate text-[12.5px] text-muted-foreground">{meta}</span>
      </span>
      <span className="pdr-browse-status">
        {r.tags.includes("flagged") && <Flag className="size-3 shrink-0" aria-hidden />}
        <span>{phoneStatusLabel(r, t)}</span>
      </span>
    </button>
  );
});

function extractTextSides(fields: Record<string, unknown>): { front: string; back: string } | null {
  const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : "");
  const front = str(fields.front) || str(fields.prompt) || str(fields.text);
  const back = str(fields.back) || str(fields.answer) || str(fields.explanation) || str(fields.extra);
  if (front || back) return { front, back };
  return null;
}

export function PhoneCardInspector({
  id,
  backLabel,
  items,
  decks,
  revision,
  onClose,
  onEdit,
  onStep,
  onChanged,
}: {
  id: string;
  /** Where Back goes: Browse, or the deck that opened the card. */
  backLabel: string;
  items: ItemRowData[];
  decks: DeckNode[];
  revision: number;
  onClose(): void;
  onEdit(): void;
  onStep(id: string): void;
  onChanged(): void;
}) {
  const { t } = useI18n();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [type, setType] = useState<CardType | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewFlipped, setPreviewFlipped] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reqSeqRef = useRef(0);

  const loadItem = useCallback(async () => {
    const seq = ++reqSeqRef.current;
    try {
      const it = await api.item(id);
      if (reqSeqRef.current !== seq) return;
      const def = await api.type(it.type);
      if (reqSeqRef.current !== seq) return;
      setItem(it);
      setType(def);
      setError(null);
    } catch (e) {
      if (reqSeqRef.current === seq) setError((e as Error).message);
    }
  }, [id]);

  useEffect(() => {
    setPreviewFlipped(false);
    setItem(null);
    setType(null);
    setError(null);
  }, [id]);
  // A change elsewhere refreshes the card in place, without going back to the loading state.
  useEffect(() => void loadItem(), [loadItem, revision]);

  const idx = Math.max(0, items.findIndex((x) => x.itemId === id));
  const total = Math.max(1, items.length);
  const prevId = idx > 0 ? items[idx - 1]?.itemId : null;
  const nextId = idx < items.length - 1 ? items[idx + 1]?.itemId : null;
  const row = items[idx];

  const deckName = item?.deck ?? row?.deck ?? "";
  const coverSrc = useEtudeSrc(resolveDeckCover(deckName, decks)) || editorialSkinUrl(deckName || "deck");

  const allSuspended = item ? item.cards.every((c) => c.suspended) : Boolean(row?.suspended);
  const flagged = item ? item.tags.includes("flagged") : Boolean(row?.tags.includes("flagged"));
  const sides = item ? extractTextSides(item.fields) : null;
  const useRichText = Boolean(sides && type && ["basic", "free", "cloze", "typed"].includes(type.id));

  const toggleFlag = async () => {
    if (!item || item.id !== id || busy) return;
    haptic("light");
    setBusy(true);
    try {
      await api.bulkItems("tag", [item.id], flagged ? { add: [], remove: ["flagged"] } : { add: ["flagged"], remove: [] });
      await loadItem();
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const toggleSuspend = async () => {
    if (!item || item.id !== id || busy) return;
    haptic("light");
    setBusy(true);
    try {
      const cardIds = item.cards.map((c) => c.id);
      await api.bulkCards(allSuspended ? "unsuspend" : "suspend", cardIds);
      await loadItem();
      onChanged();
      toast(allSuspended ? t("editor.item.unsuspendedToast") : t("editor.item.suspendedToast"));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="pdr-fc-shell m-nav-push" id="browse-inspector" aria-label={t("editor.browse.cardPanelAria")}>
      <header className="pdr-fc-bar">
        <button
          type="button"
          className="pdr-fc-back"
          data-phone-back=""
          onClick={() => {
            haptic("light");
            onClose();
          }}
        >
          <ChevronLeft className="size-[21px]" strokeWidth={2} />
          <span>{backLabel}</span>
        </button>
        <h2>{`${t("editor.browse.col.card")} ${t("editor.browse.countOfTotal", { count: fmtNumber(idx + 1), total: fmtNumber(total) })}`}</h2>
        <button
          type="button"
          className="pdr-fc-edit-btn"
          disabled={!item}
          onClick={() => {
            haptic("light");
            onEdit();
          }}
        >
          {t("editor.common.edit")}
        </button>
      </header>

      <div className="pdr-fc-scroll">
        {error && !item ? (
          <PhoneLoadError title={t("editor.preview.failed")} message={error} onRetry={() => { setError(null); void loadItem(); }} />
        ) : !item || !type ? (
          <div role="status" aria-label={t("decks.common.loading")}>
            <div className="pdr-fc-card gap-4">
              <div className="m-shimmer h-[22px] w-36 rounded-[var(--et-r-micro)]" />
              <div className="m-shimmer h-6 w-4/5 rounded-[var(--et-r-micro)]" />
              <div className="m-shimmer h-20 w-full rounded-[var(--et-r-sm)]" />
            </div>
            <div className="mt-9"><PhoneListSkeleton rows={3} label={t("decks.common.loading")} /></div>
          </div>
        ) : (
          <>
            <article className="pdr-fc-card">
              <div className="pdr-fc-card-head">
                <span className="pdr-fc-deck-chip">
                  {coverSrc && <img src={coverSrc} alt="" draggable={false} />}
                  <span>{deckName.split("::").join(" › ")}</span>
                </span>
                <span className="pdr-fc-type-chip">
                  {builtinTypeName(type, t)}
                  {flagged ? ` · ${t("editor.filter.flagged")}` : ""}
                </span>
              </div>

              {useRichText && sides ? (
                <>
                  <div className="pdr-fc-q">
                    <Markdown className="prose-etude">{sides.front || item.id}</Markdown>
                  </div>
                  {sides.back && (
                    <>
                      <div className="pdr-fc-div">
                        <span>{t("cardFields.answer")}</span>
                      </div>
                      <div className="pdr-fc-a">
                        <Markdown className="prose-etude">{sides.back}</Markdown>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <ItemPreview
                  item={item}
                  type={type}
                  fields={item.fields}
                  dirty={false}
                  flipped={previewFlipped}
                  onFlip={() => setPreviewFlipped((v) => !v)}
                />
              )}

              {item.tags.length > 0 && (
                <div className="pdr-fc-tags">
                  {item.tags.map((tag) => (
                    <span key={tag}>#{tag}</span>
                  ))}
                </div>
              )}
            </article>

            <PhoneMemoryFacts key={item.id} item={item} />

            <div className="pdr-fc-actions">
              <button
                type="button"
                disabled={busy}
                aria-pressed={flagged}
                className={cn("pdr-fc-act", flagged && "is-on")}
                onClick={() => void toggleFlag()}
              >
                <Flag className="size-[15px]" />
                <span>{t(flagged ? "editor.item.removeFlag" : "editor.item.flag")}</span>
              </button>
              <button
                type="button"
                disabled={busy}
                className={cn("pdr-fc-act", allSuspended && "is-on")}
                onClick={() => void toggleSuspend()}
              >
                {allSuspended ? <Play className="size-[15px]" /> : <CirclePause className="size-[15px]" />}
                <span>{allSuspended ? t("editor.common.unsuspend") : t("editor.common.suspend")}</span>
              </button>
            </div>
          </>
        )}
      </div>

      <footer className="pdr-fc-stepper">
        <button
          type="button"
          className="pdr-fc-step"
          disabled={!prevId}
          onClick={() => {
            if (!prevId) return;
            haptic("selection");
            onStep(prevId);
          }}
        >
          <ChevronLeft className="size-4" />
          <span>{t("editor.item.previousCard")}</span>
        </button>
        <span className="pdr-fc-step-pos">{`${fmtNumber(idx + 1)} / ${fmtNumber(total)}`}</span>
        <button
          type="button"
          className="pdr-fc-step"
          disabled={!nextId}
          onClick={() => {
            if (!nextId) return;
            haptic("selection");
            onStep(nextId);
          }}
        >
          <span>{t("editor.item.nextCard")}</span>
          <ChevronRight className="size-4" />
        </button>
      </footer>
    </section>
  );
}
