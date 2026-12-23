// The phone shell (Liquid Glass): floating circular glass top buttons, clean scrolling header,
// frosted segmented toggle, and spring-animated bottom action sheet with Taptic Engine haptics.
// Only phones get it (lib/device.ts), at any width; a narrow desktop window keeps the desktop shell.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { clearOpenedFromMore, getPhoneReturnTarget, openPhoneAskPopup, openPhoneDrawer, setPhoneNavDir } from "@/lib/phone-nav";
import { Logo } from "./logo";
import { PhoneMenuIcon } from "@/components/phone-icons";
import "./phone-navigation.css";

/** Floating 44 px circular liquid-glass button used across mobile headers. */
export function PhoneGlassButton({
  label,
  onClick,
  children,
  className,
  disabled,
  dot,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  label: string;
  dot?: boolean;
}) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={(e) => {
        haptic("light");
        onClick?.(e);
      }}
      className={cn("m-glass-btn relative [&_svg]:size-[20px]", className)}
      {...rest}
    >
      {children}
      {dot && <span data-update-dot aria-label={t("shell.update.availableAria")} className="absolute top-2 right-2 size-2 rounded-full bg-primary" />}
    </button>
  );
}

export function PhoneAskButton() {
  const { t } = useI18n();
  return (
    <PhoneGlassButton
      label={t("shell.dock.askAria")}
      className="-mr-2"
      onClick={() => openPhoneAskPopup()}
    >
      <Logo className="size-[22px] text-current" />
    </PhoneGlassButton>
  );
}

/** Top-left circular glass hamburger button (or 1-tap Back chevron when pushed from Home, More, or Library). */
export function PhoneMenuButton({ dot, className, foldedCopy }: { dot?: boolean; className?: string; foldedCopy?: boolean }) {
  const { t } = useI18n();
  const pathname = typeof location !== "undefined" ? location.pathname : "/";
  const returnTarget = getPhoneReturnTarget(pathname);
  if (returnTarget) {
    const backLabel =
      returnTarget === "/more"
        ? t("shell.more.title")
        : returnTarget === "/"
          ? t("shell.dock.decks")
          : returnTarget === "/notes"
            ? t("shell.dock.notes")
            : t("shell.dock.home");
    return (
      <PhoneGlassButton
        label={t("shell.phone.backToAria", { label: backLabel })}
        data-phone-back={foldedCopy ? undefined : ""}
        data-phone-back-more={!foldedCopy && returnTarget === "/more" ? "" : undefined}
        onClick={() => {
          haptic("light");
          clearOpenedFromMore();
          setPhoneNavDir("pop");
          navigate(returnTarget);
        }}
        className={className}
      >
        <ChevronLeftIcon />
      </PhoneGlassButton>
    );
  }
  return (
    <PhoneGlassButton
      label={t("shell.phone.openMenuAria")}
      data-phone-menu-button={foldedCopy ? undefined : ""}
      onClick={() => {
        haptic("soft");
        openPhoneDrawer();
      }}
      dot={dot}
      className={className}
    >
      <PhoneMenuIcon />
    </PhoneGlassButton>
  );
}

/**
 * The phone page title: top floating glass bar (menu on top-level screens, back chevron on nested screens,
 * circular glass actions on the right) above a clean display title that folds into a frosted top bar on scroll.
 */
export function PhoneTitle({
  title,
  kicker,
  sub,
  back,
  menu,
  actions,
  hero = false,
  className,
}: {
  title: React.ReactNode;
  kicker?: React.ReactNode;
  sub?: React.ReactNode;
  back?: { label: string; onClick(): void };
  /** Replaces the default menu button, for example to carry an update dot. */
  menu?: React.ReactNode;
  actions?: React.ReactNode;
  hero?: boolean;
  className?: string;
}) {
  const { t } = useI18n();
  const barRef = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (hero) {
      const io = new IntersectionObserver(([e]) => setFolded(!e.isIntersecting), { rootMargin: "-64px 0px 0px 0px" });
      io.observe(el);
      return () => io.disconnect();
    }
    const update = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const c = Math.min(1, Math.max(0, y / 56));
      const v = String(c);
      barRef.current?.style.setProperty("--phone-collapse", v);
      el.style.setProperty("--phone-collapse", v);
      setFolded(c >= 0.85);
    };
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, [hero]);
  return (
    <>
      <div
        ref={barRef}
        data-folded={folded ? "true" : "false"}
        data-collapse-driven={hero ? undefined : "true"}
        data-hero={hero ? "true" : undefined}
        className={cn(
          "score-fold fixed inset-x-0 top-0 z-20 flex h-[calc(3.75rem+env(safe-area-inset-top))] items-end desktop:hidden",
          hero && folded && "hero-scrolled",
        )}
      >
        <div className="relative z-10 flex h-[3.75rem] w-full items-center justify-between gap-2.5 px-4">
          {back ? (
            <button
              type="button"
              data-phone-back=""
              aria-label={t("shell.phone.backToAria", { label: back.label })}
              onClick={() => {
                haptic("light");
                back.onClick();
              }}
              className="-ml-1.5 inline-flex min-h-[44px] min-w-[44px] max-w-[62%] items-center gap-1 rounded-[var(--et-r-control)] px-1.5 text-[15.5px] font-[560] tracking-[-0.015em] text-foreground transition-opacity active:opacity-65 [&_svg]:size-[19px] [&_svg]:shrink-0"
            >
              <ChevronLeftIcon />
              {!folded && <span className="truncate">{back.label}</span>}
            </button>
          ) : (
            menu ?? <PhoneMenuButton className="-ml-2" />
          )}
          <div
            aria-hidden={!folded}
            className={cn(
              "pointer-events-none absolute left-1/2 max-w-[54%] -translate-x-1/2 truncate text-center text-[17px] font-[620] tracking-[-0.018em] text-foreground",
              hero
                ? cn("transition-opacity duration-200", folded ? "opacity-100" : "opacity-0")
                : "phone-collapse-nav-title",
            )}
          >
            {title}
          </div>
          {actions ? <div className="flex shrink-0 items-center gap-1">{actions}</div> : <span className="w-11 shrink-0" aria-hidden="true" />}
        </div>
      </div>
      <header className={cn("px-5 pt-[calc(55px+env(safe-area-inset-top))] pb-4", className)}>
        <div ref={ref} className={hero ? "mt-2" : "phone-collapse-title"}>
          {kicker && <div className="score-kicker mb-1.5">{kicker}</div>}
          <h1 className="text-[34px] leading-[1.06] font-[640] tracking-[-0.035em] break-words text-foreground">{title}</h1>
          {sub && <div className="mt-1.5 text-[15px] text-muted-foreground">{sub}</div>}
        </div>
      </header>
    </>
  );
}

function ChevronLeftIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-[22px]", className)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="m14.5 6-6 6 6 6" />
    </svg>
  );
}

/** A round 44 px liquid-glass icon button for phone headers. */
export function PhoneIconButton({
  label,
  onClick,
  children,
  className,
}: {
  label: string;
  onClick(): void;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <PhoneGlassButton label={label} onClick={onClick} className={className}>
      {children}
    </PhoneGlassButton>
  );
}

export type SheetAction = {
  label: React.ReactNode;
  icon?: React.ComponentType<{ className?: string }>;
  onClick(): void;
  tone?: "danger";
  hint?: React.ReactNode;
  disabled?: boolean;
};

/**
 * Native iOS-style bottom sheet detent physics (UISheetPresentationController feel):
 * - Hold & drag `[data-grab]` UP to grow the sheet smoothly into full height (~92dvh)
 * - Hold & drag `[data-grab]` DOWN to shrink back to its resting detent, or keep dragging / flick down to dismiss
 */
export function useSheetDetent({ open, onClose, expandable = true }: { open: boolean; onClose(): void; expandable?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [dragging, setDragging] = useState(false);
  const baseHRef = useRef<number>(0);
  const dragRef = useRef<{
    id: number;
    startY: number;
    startTime: number;
    startH: number;
    wasExpanded: boolean;
    maxH: number;
    baseH: number;
    lastDy: number;
    raf: number;
  } | null>(null);

  const clearInlineDrag = (el: HTMLElement | null) => {
    if (!el) return;
    el.style.transform = "";
    el.style.willChange = "";
    el.style.transition = "";
    el.style.height = "";
    el.style.maxHeight = "";
  };

  useEffect(() => {
    if (!open) {
      if (dragRef.current?.raf) cancelAnimationFrame(dragRef.current.raf);
      clearInlineDrag(ref.current);
      setExpanded(false);
      setDragging(false);
      dragRef.current = null;
      baseHRef.current = 0;
    }
    return () => {
      if (dragRef.current?.raf) cancelAnimationFrame(dragRef.current.raf);
    };
  }, [open]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement;
    if (!target.closest("[data-grab]") || target.closest("button, a, input, select, textarea, [role='button']")) return;
    const el = ref.current;
    if (!el) return;
    const vh = window.innerHeight || 800;
    const maxH = Math.round(vh * 0.92);
    const startH = el.getBoundingClientRect().height;
    if (!expanded || !baseHRef.current) baseHRef.current = Math.min(startH, Math.round(vh * 0.76));
    try {
      el.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic events in tests may not have an active pointer id
    }
    el.style.transition = "none";
    el.style.willChange = "transform";
    dragRef.current = {
      id: e.pointerId,
      startY: e.clientY,
      startTime: performance.now(),
      startH,
      wasExpanded: expanded,
      maxH,
      baseH: baseHRef.current,
      lastDy: 0,
      raf: 0,
    };
    setDragging(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d) return;
    d.lastDy = expandable ? e.clientY - d.startY : Math.max(0, e.clientY - d.startY);
    if (d.raf) return;
    d.raf = requestAnimationFrame(() => {
      d.raf = 0;
      const el = ref.current;
      if (!el || dragRef.current !== d) return;
      const dy = d.lastDy;
      if (dy < 0) {
        const raw = d.startH - dy;
        const h = raw > d.maxH ? d.maxH + (raw - d.maxH) * 0.18 : raw;
        el.style.transform = "";
        el.style.maxHeight = "94dvh";
        el.style.height = `${Math.round(h)}px`;
      } else {
        // Pure GPU translate3d for all downward drags (both resting dismiss and expanded collapse).
        el.style.height = d.wasExpanded ? "92dvh" : "";
        el.style.maxHeight = d.wasExpanded ? "92dvh" : "";
        el.style.transform = `translate3d(0, ${Math.round(dy)}px, 0)`;
      }
    });
  };

  const finish = (cancelled: boolean) => {
    const d = dragRef.current;
    if (!d) return;
    if (d.raf) cancelAnimationFrame(d.raf);
    dragRef.current = null;

    let nextExpanded = d.wasExpanded;
    let closing = false;
    if (!cancelled) {
      const dt = Math.max(16, performance.now() - d.startTime);
      const dy = d.lastDy;
      const vy = dy / dt;

      if (dy < -40 || vy < -0.55) {
        if (!d.wasExpanded) haptic("light");
        nextExpanded = true;
      } else if (d.wasExpanded) {
        const pulledPastBase = d.startH - dy < d.baseH - 72;
        if (pulledPastBase || (dy > 140 && vy > 0.85)) {
          haptic("soft");
          nextExpanded = false;
          closing = true;
        } else if (dy > 44 || vy > 0.45) {
          haptic("soft");
          nextExpanded = false;
        } else {
          nextExpanded = true;
        }
      } else if (dy > 72 || vy > 0.5) {
        haptic("soft");
        closing = true;
      }
    }

    const el = ref.current;
    if (el) {
      el.style.transition = "transform 420ms var(--m-liquid-spring), height 460ms var(--m-liquid-spring)";
      el.style.willChange = "";
      el.style.height = nextExpanded ? "92dvh" : "";
      el.style.maxHeight = nextExpanded ? "92dvh" : "";
      el.style.transform = "";
    }
    setDragging(false);
    setExpanded(nextExpanded);
    if (closing) onClose();
  };

  const style: React.CSSProperties = {
    ...(expanded ? { height: "92dvh", maxHeight: "92dvh" } : {}),
    transition: dragging ? "none" : "transform 420ms var(--m-liquid-spring), height 460ms var(--m-liquid-spring)",
  };

  return {
    ref,
    expanded,
    dragging,
    style,
    handlers: {
      onPointerDown,
      onPointerMove,
      onPointerUp: () => finish(false),
      onPointerCancel: () => finish(true),
    },
  };
}

/**
 * The bottom action sheet: frosted liquid-glass surface with detent drag handle, title, and grouped rows.
 */
export function ActionSheet({
  open,
  onClose,
  title,
  description,
  groups,
}: {
  open: boolean;
  onClose(): void;
  title?: React.ReactNode;
  description?: React.ReactNode;
  groups: SheetAction[][];
}) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const dialogRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    (dialogRef.current?.querySelector<HTMLButtonElement>("button:enabled") ?? dialogRef.current)?.focus({ preventScroll: true });
    return () => {
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true });
    };
  }, [open]);
  if (!presence.mounted || typeof document === "undefined") return null;
  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing) return;
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        } else if (e.key === "Tab") {
          const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>("button:enabled");
          const first = buttons[0], last = buttons[buttons.length - 1];
          if (!first || e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
            e.preventDefault();
            (e.shiftKey ? last : first)?.focus();
          }
        }
      }}
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === "string" ? title : t("shell.phone.actionsAria")}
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
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 flex max-h-[85dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-4 pb-[calc(1rem+env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-2.5 pb-3 active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        {(title || description) && (
          <div data-grab className="shrink-0 touch-none px-2 pb-4">
            {title && <div className="truncate text-[1.25rem] font-semibold tracking-[-0.02em] leading-tight">{title}</div>}
            {description && <div className="mt-1 text-[13.5px] text-muted-foreground">{description}</div>}
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="flex flex-col gap-2.5">
          {groups
            .filter((g) => g.length)
            .map((g, gi) => (
              <div key={gi} className="overflow-hidden rounded-[var(--et-r-lg)] border-0 bg-muted dark:bg-card">
                {g.map((a, i) => (
                  <button
                    key={i}
                    disabled={a.disabled}
                    onClick={() => {
                      haptic(a.tone === "danger" ? "warning" : "light");
                      onClose();
                      a.onClick();
                    }}
                    className={cn(
                      "relative flex min-h-[3.35rem] w-full items-center gap-3.5 px-4 text-left text-[15.5px] font-medium transition-colors active:bg-foreground/10 disabled:opacity-40",
                      i > 0 && "before:absolute before:right-4 before:left-[3.15rem] before:top-0 before:h-px before:bg-[var(--phone-rule,var(--border))]",
                      a.tone === "danger" && "text-destructive",
                    )}
                  >
                    {a.icon && <a.icon className={cn("size-[19px] shrink-0", a.tone === "danger" ? "text-destructive" : "text-foreground/75")} />}
                    <span className="min-w-0 flex-1 break-words py-2">{a.label}</span>
                    {a.hint && <span className="shrink-0 text-[13.5px] text-muted-foreground tabular">{a.hint}</span>}
                  </button>
                ))}
              </div>
            ))}
        </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/**
 * Three counts with their meaning in the shape, so they read without colour too:
 * new = an open ring, learning = a half-filled ring, due = a filled dot. Zeros drop out.
 */
export function Tally({ n, l, r, className, size = "sm" }: { n: number; l: number; r: number; className?: string; size?: "sm" | "lg" }) {
  const { t, fmtNumber } = useI18n();
  const items = [
    { v: n, cls: "score-ink-new", mark: "new", key: "shell.tally.new" },
    { v: l, cls: "score-ink-learn", mark: "learn", key: "shell.tally.learning" },
    { v: r, cls: "score-ink-review", mark: "due", key: "shell.tally.due" },
  ];
  return (
    <span className={cn("inline-flex items-center tabular", size === "lg" ? "gap-4 text-[15px]" : "gap-2.5 text-[13px]", className)} aria-label={items.map((i) => t(i.key, { count: i.v, n: fmtNumber(i.v) })).join(", ")}>
      {items
        .filter((i) => i.v)
        .map((i) => (
          <span key={i.mark} className={cn("inline-flex items-center gap-1", i.cls)}>
            <Mark kind={i.mark as "new" | "learn" | "due"} />
            {fmtNumber(i.v)}
          </span>
        ))}
    </span>
  );
}

export function Mark({ kind, className }: { kind: "new" | "learn" | "due"; className?: string }) {
  return (
    <svg viewBox="0 0 10 10" className={cn("size-2 shrink-0", className)} aria-hidden>
      {kind === "new" && <circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" />}
      {kind === "learn" && (
        <>
          <circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M5 1.4 A3.6 3.6 0 0 1 5 8.6 Z" fill="currentColor" />
        </>
      )}
      {kind === "due" && <circle cx="5" cy="5" r="4.4" fill="currentColor" />}
    </svg>
  );
}
