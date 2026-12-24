import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { PhoneHomeViewOption } from "./layout";

/** Quiet inline view switcher popover placed right inside a Home section header. */
export function PhoneSectionViewPicker<V extends string>({
  sectionLabel,
  value,
  options,
  onChange,
}: {
  sectionLabel: string;
  value: V;
  options: readonly PhoneHomeViewOption<V>[];
  onChange(next: V): void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);
  const active = options.find((o) => o.id === value) ?? options[0];

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={wrapRef} className="home-p-view-wrap" data-home-view-picker={sectionLabel.toLowerCase()}>
      <button
        type="button"
        className="home-p-view-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("home.phone.viewAria", { section: sectionLabel, view: t(active.label) })}
        onClick={() => {
          haptic("light");
          setOpen((v) => !v);
        }}
      >
        <span>{t(active.label)}</span>
        <ChevronDown className="size-3.5 shrink-0" strokeWidth={2.1} aria-hidden="true" />
      </button>
      {open && (
        <div role="menu" aria-label={t("home.phone.viewsAria", { section: sectionLabel })} className="home-p-view-menu">
          {options.map((opt) => {
            const isSelected = opt.id === value;
            return (
              <button
                key={opt.id}
                type="button"
                role="menuitemradio"
                aria-checked={isSelected}
                className={cn("home-p-view-opt", isSelected && "is-active")}
                onClick={() => {
                  haptic("selection");
                  onChange(opt.id);
                  setOpen(false);
                }}
              >
                <span className="home-p-view-opt-text">
                  <strong>{t(opt.label)}</strong>
                  <small>{t(opt.hint)}</small>
                </span>
                <Check
                  className={cn("size-4 shrink-0 transition-opacity", isSelected ? "opacity-100" : "opacity-0")}
                  strokeWidth={2.2}
                  aria-hidden="true"
                />
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
