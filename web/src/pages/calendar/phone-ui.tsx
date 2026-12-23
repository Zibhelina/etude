// Shared phone Agenda pieces: the monochrome check with its spring-pop, the bottom sheet, and the loading sweep.
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check } from "lucide-react";
import { useSheetDetent } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";
import type { TranslateFn } from "@/lib/i18n";
import { EXIT_MS, prefersReducedMotion, usePresence } from "@/lib/motion-presence";
import { playSound, primeSounds } from "@/lib/sounds";
import { cn } from "@/lib/utils";
import { describeRRule, rruleToDraft } from "./calendar-utils";

const SPRING = "cubic-bezier(.3,1.6,.5,1)";
const EASE_OUT = "cubic-bezier(.2,.75,.25,1)";

function spawnFx(cls: string, x: number, y: number, w: number, h: number) {
  const el = document.createElement("span");
  el.className = `todo-fx ${cls}`;
  Object.assign(el.style, { left: `${x - w / 2}px`, top: `${y - h / 2}px`, width: `${w}px`, height: `${h}px` });
  document.body.appendChild(el);
  return el;
}

/** The Notebook to-do pop, in the foreground ink only. */
export function popCheck(button: HTMLElement, checked: boolean) {
  primeSounds();
  playSound("tick", checked ? { step: 0 } : { step: -5, gain: 0.45 });
  const box = button.querySelector<HTMLElement>(".cal-p-box");
  if (!box || prefersReducedMotion() || document.documentElement.dataset.reduceMotion === "on") return;
  const mark = box.querySelector<SVGElement>("svg");
  if (!checked) {
    box.animate([{ transform: "scale(1)" }, { transform: "scale(.9)" }, { transform: "scale(1)" }], { duration: 200 });
    box.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0)", opacity: 1 }], {
      duration: 180,
      easing: "ease-in",
      pseudoElement: "::before",
    });
    mark?.animate([{ transform: "scale(1)", opacity: 1 }, { transform: "scale(0)", opacity: 0 }], { duration: 140, easing: "ease-in" });
    return;
  }
  box.animate(
    [{ transform: "scale(1)" }, { transform: "scale(.75)", offset: 0.3 }, { transform: "scale(1.18)", offset: 0.65 }, { transform: "scale(1)" }],
    { duration: 420, easing: "ease-out" },
  );
  box.animate([{ transform: "scale(0)" }, { transform: "scale(1)" }], { duration: 300, easing: SPRING, pseudoElement: "::before" });
  mark?.animate([{ transform: "scale(0)", opacity: 0 }, { transform: "scale(1)", opacity: 1 }], {
    duration: 220,
    delay: 110,
    easing: SPRING,
    fill: "backwards",
  });
  const r = box.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const ring = spawnFx("cal-fx-ring", x, y, r.width, r.height);
  ring.animate([{ transform: "scale(1)", opacity: 0.7 }, { transform: "scale(2.4)", opacity: 0 }], {
    duration: 520,
    easing: "ease-out",
  }).onfinish = () => ring.remove();
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 + Math.random() * 0.4;
    const at = (d: number) => `translate(${Math.cos(angle) * d}px,${Math.sin(angle) * d}px)`;
    const spark = spawnFx("cal-fx-spark", x, y, 5, 5);
    spark.animate(
      [
        { transform: `${at(r.width / 2 + 1)} scale(1.2)`, opacity: 1 },
        { transform: `${at(20 + Math.random() * 9)} scale(0)`, opacity: 0.9 },
      ],
      { duration: 520 + Math.random() * 120, easing: EASE_OUT },
    ).onfinish = () => spark.remove();
  }
  button
    .closest("[data-check-row]")
    ?.querySelector<HTMLElement>("[data-check-label]")
    ?.animate([{ transform: "translateX(0)" }, { transform: "translateX(3px)" }, { transform: "translateX(0)" }], {
      duration: 320,
      easing: "ease-out",
    });
}

export function CheckBox({ small }: { small?: boolean }) {
  return (
    <span className="cal-p-box" data-small={small || undefined}>
      <Check className={small ? "size-3" : "size-3.5"} strokeWidth={2.8} aria-hidden="true" />
    </span>
  );
}

export function PhoneCheck({
  checked,
  label,
  small,
  onToggle,
}: {
  checked: boolean;
  label: string;
  small?: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      className={small ? "cal-t2-check" : "cal-p-check"}
      onClick={(e) => {
        haptic("medium");
        popCheck(e.currentTarget, !checked);
        onToggle();
      }}
    >
      <CheckBox small={small} />
    </button>
  );
}

const FOCUSABLE = "a[href], button:enabled, input:enabled, select:enabled, textarea:enabled";

/** A 24px-radius bottom sheet with a grab handle and a leading / title / trailing bar. */
export function CalSheet({
  open,
  onClose,
  title,
  leading,
  trailing,
  tall,
  focusFirst,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  leading?: ReactNode;
  trailing?: ReactNode;
  tall?: boolean;
  /** Selector focused on open. The panel takes focus otherwise. */
  focusFirst?: string;
  children: ReactNode;
}) {
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });

  useLayoutEffect(() => {
    if (!open) return;
    const panel = sheet.ref.current;
    const before = document.activeElement;
    (focusFirst ? panel?.querySelector<HTMLElement>(focusFirst) : panel)?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus({ preventScroll: true });
    };
  }, [open, focusFirst, sheet.ref]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
      e.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="cal-phone-sheet fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const items = [...e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE)];
        const first = items[0];
        const last = items[items.length - 1];
        if (!first) e.preventDefault();
        else if (e.target === sheet.ref.current || e.target === (e.shiftKey ? first : last)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        tabIndex={-1}
        className="m-glass-sheet-in score-sheet cal-p-sheet absolute inset-x-0 bottom-0"
        data-tall={tall || undefined}
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="cal-p-sheet-grab" aria-hidden="true" />
        <header data-grab className="cal-p-sheet-bar">
          <span>{leading}</span>
          <h2>{title}</h2>
          <span>{trailing}</span>
        </header>
        <div className="cal-p-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Loading placeholder for the day below the week strip. It fades in late so quick loads never flash. */
export function AgendaSweep({ mode, label }: { mode: "dial" | "timeline" | "list"; label: string }) {
  return (
    <div className="cal-p-sweep" role="status" aria-label={label} data-phone-sweep>
      {mode === "dial" && <div className="cal-p-sweep-dial" aria-hidden="true"><i className="m-shimmer" /></div>}
      {(mode === "timeline" ? [76, 48, 104, 48] : [64, 46, 58, 40]).map((size, i) => (
        <div key={i} className="cal-p-sweep-row" aria-hidden="true">
          <i className="m-shimmer cal-p-sweep-time" />
          {mode === "timeline" ? (
            <i className="m-shimmer cal-p-sweep-block" style={{ height: size }} />
          ) : (
            <>
              <span>
                <i className="m-shimmer" style={{ width: `${size}%` }} />
                <i className="m-shimmer" style={{ width: `${size - 22}%` }} />
              </span>
              <i className="m-shimmer cal-p-sweep-check" />
            </>
          )}
        </div>
      ))}
    </div>
  );
}

export function reminderText(mins: number, t: TranslateFn): string {
  if (mins === 0) return t("calendar.reminder.atStart");
  if (mins % 10080 === 0) return t("calendar.reminder.weeks", { n: mins / 10080 });
  if (mins % 1440 === 0) return t("calendar.reminder.days", { n: mins / 1440 });
  if (mins % 60 === 0) return t("calendar.reminder.hours", { n: mins / 60 });
  return t("calendar.reminder.minutes", { n: mins });
}

/** The editor's own preset names, or the spelled-out rule for a custom repeat. */
export function repeatText(rrule: string | null, startDay: string, locale: string, t: TranslateFn): string | null {
  if (!rrule) return null;
  const draft = rruleToDraft(rrule, startDay);
  if (draft.preset === "custom" || draft.preset === "none") return describeRRule(rrule, locale);
  return t(`calendar.repeat.${draft.preset}`);
}
