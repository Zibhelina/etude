import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { useSheetDetent } from "@/components/phone-shell";
import { cn } from "@/lib/utils";
import { PHONE_HOME_VIEW_OPTIONS, type PhoneHomeModule, type PhoneHomeModuleId, type PhoneHomeModuleView, type PhoneHomeViewOption, sizeForModuleView } from "./layout";

/** Simplified Customize Today sheet: 5 draggable module toggles (Full/Compact), zero preset tabs. */
export function CustomizeTodaySheet({
  open,
  onClose,
  modules,
  onChange,
  onReset,
}: {
  open: boolean;
  onClose(): void;
  modules: PhoneHomeModule[];
  onChange(next: PhoneHomeModule[]): void;
  onReset(): void;
}) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const listRef = useRef<HTMLDivElement>(null);
  const [dragIdx, setDragIdx] = useState<number | null>(null);
  const [dragDy, setDragDy] = useState(0);
  const [targetIdx, setTargetIdx] = useState<number | null>(null);
  const dragMeta = useRef<{ from: number; startY: number; rowH: number; rects: DOMRect[]; target: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  const metaFor: Record<PhoneHomeModuleId, { label: string; desc: string }> = {
    flashcards: { label: t("home.phone.flashcards"), desc: t("home.phone.descFlashcards") },
    agenda: { label: t("shell.nav.agenda"), desc: t("home.phone.descAgenda") },
    notebook: { label: t("notes.notebook"), desc: t("home.phone.descNotebook") },
    etudex: { label: t("shell.nav.agents"), desc: t("home.phone.descEtudex") },
    capture: { label: t("home.phone.capture"), desc: t("home.phone.descCapture") },
  };

  const moveItem = (from: number, to: number) => {
    if (from === to || to < 0 || to >= modules.length) return;
    const next = [...modules];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onChange(next);
  };

  const startDrag = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button && e.button !== 0) return;
    const list = listRef.current;
    if (!list) return;
    e.preventDefault();
    e.stopPropagation();
    const rows = [...list.querySelectorAll<HTMLElement>("[data-cust-row]")];
    const rects = rows.map((r) => r.getBoundingClientRect());
    const rowH = rects[idx]?.height || 60;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture failures.
    }
    dragMeta.current = { from: idx, startY: e.clientY, rowH, rects, target: idx };
    setDragIdx(idx);
    setTargetIdx(idx);
    setDragDy(0);
    haptic("light");
  };

  const moveDrag = (e: React.PointerEvent<HTMLButtonElement>) => {
    const d = dragMeta.current;
    if (!d) return;
    const dy = e.clientY - d.startY;
    setDragDy(dy);
    const centerY = d.rects[d.from].top + d.rowH / 2 + dy;
    let nextTarget = d.from;
    for (let i = 0; i < d.rects.length; i++) {
      const mid = d.rects[i].top + d.rects[i].height / 2;
      if (d.from < i && centerY > mid) nextTarget = i;
      if (d.from > i && centerY < mid) {
        nextTarget = i;
        break;
      }
    }
    if (nextTarget !== d.target) {
      d.target = nextTarget;
      setTargetIdx(nextTarget);
      haptic("selection");
    }
  };

  const endDrag = () => {
    const d = dragMeta.current;
    dragMeta.current = null;
    setDragIdx(null);
    setTargetIdx(null);
    setDragDy(0);
    if (d && d.target !== d.from) {
      moveItem(d.from, d.target);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={t("home.phone.customize")}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[84dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-5 pb-[max(34px,env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        <header className="home-cust-bar shrink-0">
          <button
            type="button"
            className="home-cust-btn is-quiet"
            onClick={() => {
              haptic("light");
              onReset();
            }}
          >
            {t("editor.common.reset")}
          </button>
          <h2 data-grab className="cursor-grab touch-none active:cursor-grabbing">{t("home.phone.customize")}</h2>
          <button
            type="button"
            className="home-cust-btn"
            onClick={() => {
              haptic("light");
              onClose();
            }}
          >
            {t("decks.common.done")}
          </button>
        </header>
        <div className="home-cust-caption">{t("home.phone.customizeHint")}</div>
        <div ref={listRef} className="home-cust-list min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {modules.map((mod, idx) => {
            const info = metaFor[mod.id];
            const viewOpts = PHONE_HOME_VIEW_OPTIONS[mod.id] as readonly PhoneHomeViewOption[];
            const dragging = dragIdx === idx;
            let shift = 0;
            if (dragIdx !== null && targetIdx !== null && dragIdx !== idx && dragMeta.current) {
              if (dragIdx < targetIdx && idx > dragIdx && idx <= targetIdx) shift = -dragMeta.current.rowH;
              else if (dragIdx > targetIdx && idx >= targetIdx && idx < dragIdx) shift = dragMeta.current.rowH;
            }
            const rowStyle: React.CSSProperties | undefined = dragging
              ? { transform: `translate3d(0, ${Math.round(dragDy)}px, 0) scale(1.015)` }
              : shift
                ? { transform: `translate3d(0, ${Math.round(shift)}px, 0)` }
                : undefined;

            return (
              <div
                key={mod.id}
                data-cust-row=""
                className={cn("home-cust-row", !mod.enabled && "is-off", dragging && "is-dragging")}
                style={rowStyle}
              >
                <div className="home-cust-top">
                  <button
                    type="button"
                    className="home-cust-grip"
                    aria-label={`${t("decks.list.dropReorder")} ${info.label}`}
                    onPointerDown={(e) => startDrag(idx, e)}
                    onPointerMove={moveDrag}
                    onPointerUp={endDrag}
                    onPointerCancel={endDrag}
                    onKeyDown={(e) => {
                      if (e.key === "ArrowUp") {
                        e.preventDefault();
                        moveItem(idx, idx - 1);
                      } else if (e.key === "ArrowDown") {
                        e.preventDefault();
                        moveItem(idx, idx + 1);
                      }
                    }}
                  >
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" className="size-[19px]" aria-hidden="true">
                      <path d="M3.5 7.5h17M3.5 12h17M3.5 16.5h17" />
                    </svg>
                  </button>
                  <div className="home-cust-meta">
                    <strong>{info.label}</strong>
                    <small>{info.desc}</small>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mod.enabled}
                    aria-label={info.label}
                    className="phone-switch"
                    onClick={() => {
                      haptic("selection");
                      onChange(
                        modules.map((m, i) => (i === idx ? { ...m, enabled: !m.enabled } : m)),
                      );
                    }}
                  >
                    <i aria-hidden="true" />
                  </button>
                </div>
                {mod.enabled && viewOpts.length > 1 && (
                  <div
                    className="home-cust-views"
                    role="radiogroup"
                    aria-label={t("home.phone.viewsAria", { section: info.label })}
                    data-no-swipe=""
                  >
                    {viewOpts.map((opt) => {
                      const active = mod.view === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={cn("home-cust-view-pill", active && "is-active")}
                          onClick={() => {
                            haptic("selection");
                            onChange(
                              modules.map((m, i) =>
                                i === idx
                                  ? {
                                      ...m,
                                      view: opt.id as PhoneHomeModuleView,
                                      size: sizeForModuleView(m.id, opt.id as PhoneHomeModuleView),
                                    }
                                  : m,
                              ),
                            );
                          }}
                        >
                          {t(opt.label)}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>,
    document.body,
  );
}
