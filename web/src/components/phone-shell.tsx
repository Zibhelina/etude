// Only phones get the dock (lib/device.ts), at any width; a narrow desktop window keeps the sidebar.
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { HomeIcon, LibraryIcon, MarketIcon, MoreIcon, NotesIcon, StatsIcon } from "@/components/nav-icons";
import { DOCK_ROUTES, dockIndex, shellDestination } from "@/lib/shell-navigation";
import { useCompactNavigation } from "@/lib/sidebar-prefs";
import { useSyncProblem } from "@/lib/use-sync-problem";
import { preloadRoute } from "@/lib/lazy-pages";
import "./phone-navigation.css";
import { MyAvatar } from "@/components/avatar";
import { Logo } from "@/components/logo";
import { useMinimiFaces } from "@/components/minimi-faces";
import { useMinimiFace } from "@/lib/minimi-face";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import { useI18n } from "@/lib/i18n";

// In the original dock, Browse and Card types light the Decks tab. "You" is your picture alone.
const TABS = [
  { to: "/", label: "Decks", labelKey: "shell.nav.library", icon: LibraryIcon, match: (p: string) => p === "/" || p === "/deck" || p === "/archive" || p === "/browse" || p.startsWith("/types") },
  { to: "/stats", label: "Stats", labelKey: "shell.nav.stats", icon: StatsIcon, match: (p: string) => p === "/stats" },
  { to: "/market", label: "Market", icon: MarketIcon, match: (p: string) => p === "/market" },
  { to: "/settings", label: "You", labelKey: "shell.nav.you", icon: null, match: (p: string) => p === "/settings" || p === "/more" },
];

interface TabBarProps { path: string; updateDot: boolean; fun?: boolean; onAsk?(): void }

export function PhoneTabBar(props: TabBarProps) {
  const compact = useCompactNavigation();
  return compact ? <CompactDock {...props} /> : <LegacyDock {...props} />;
}

const dockLabels = ["shell.nav.home", "shell.nav.library", "shell.nav.notebook", "shell.more.title"];
const dockIcons = [HomeIcon, LibraryIcon, NotesIcon, MoreIcon];

function CompactDock({ path, updateDot }: TabBarProps) {
  const { t } = useI18n();
  const problem = useSyncProblem();
  const active = dockIndex(path);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (path !== "/more") return;
    const restore = () => trigger.current?.focus({ preventScroll: true });
    window.addEventListener("popstate", restore, true);
    return () => window.removeEventListener("popstate", restore, true);
  }, [path]);
  return (
    <nav aria-label={t("shell.nav.mainAria")} data-shell-tabs data-phone-dock className="phone-nav desktop:hidden">
      <div className="phone-nav-pill">
        <span aria-hidden className="phone-nav-slider" style={{ transform: `translate3d(${active * 100}%, 0, 0)` }} />
        {DOCK_ROUTES.map((route, i) => {
          const more = route === "/more";
          const Icon = dockIcons[i];
          const label = t(dockLabels[i]);
          const alert = more && (problem ? t(problem) : updateDot ? t("shell.update.availableAria") : null);
          return (
            <button
              type="button" key={route} ref={more ? trigger : undefined} data-dock-tab={route === "/" ? "decks" : route.slice(1)}
              aria-current={active === i ? "page" : undefined} aria-label={alert ? `${label} · ${alert}` : label}
              onFocus={() => preloadRoute(route)} onPointerEnter={() => preloadRoute(route)}
              onClick={() => {
                if (more && path === "/more") return;
                navigate(shellDestination(route));
                if (more) history.replaceState({ ...history.state, fromDock: true }, "");
              }}
            >
              <Icon className="size-[22px]" />
              <span>{label}</span>
              {alert && <i aria-hidden data-update-dot={updateDot || undefined} className={problem ? "bg-warning" : "bg-highlight"} />}
            </button>
          );
        })}
      </div>
    </nav>
  );
}

/** Upgrades retain the original tab island and optional, readiness-gated Ask launcher. */
function LegacyDock({ path, updateDot, fun, onAsk }: TabBarProps) {
  const { t } = useI18n();
  const face = useMinimiFace();
  const faces = useMinimiFaces();
  return (
    <nav aria-label={t("shell.nav.mainAria")} data-shell-tabs className="score-island pointer-events-none fixed inset-x-0 bottom-0 z-20 desktop:hidden">
      <div className="pointer-events-auto mx-auto flex max-w-md items-center gap-2.5 px-4 pt-2.5 pb-[calc(0.75rem+env(safe-area-inset-bottom))] max-[359px]:gap-2 max-[359px]:px-3">
        <div className="score-capsule flex min-w-0 flex-1 items-center rounded-full border p-[5px]">
          {TABS.map((tab) => {
            const on = tab.match(path);
            if (!tab.icon)
              return (
                <button
                  key={tab.to}
                  onClick={() => navigate(shellDestination(tab.to))}
                  aria-current={on ? "page" : undefined}
                  aria-label={t("shell.phone.youAndSettingsAria")}
                  data-tab-you
                  className="score-tab relative flex h-[52px] min-w-0 flex-1 items-center justify-center rounded-full active:scale-95 motion-reduce:transition-none"
                >
                  <span className={cn("relative block size-10 shrink-0 rounded-full transition-shadow duration-200", on ? "shadow-[0_0_0_2px_var(--background),0_0_0_4px_var(--foreground)]" : "shadow-[0_0_0_1.5px_color-mix(in_oklab,var(--foreground)_14%,transparent)]")}>
                    <MyAvatar size={40} />
                    {updateDot && <span data-update-dot aria-label={t("shell.update.availableAria")} className="absolute top-0 right-0 size-2.5 rounded-full bg-highlight ring-2 ring-card" />}
                  </span>
                </button>
              );
            const tabLabel = tab.labelKey ? t(tab.labelKey) : tab.label;
            return (
              <button
                key={tab.to}
                onClick={() => navigate(shellDestination(tab.to))}
                aria-current={on ? "page" : undefined}
                aria-label={tabLabel}
                className={cn(
                  "score-tab relative flex h-[52px] min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full text-[10.5px] font-[650] text-muted-foreground transition-[background-color,color,box-shadow] duration-200 active:scale-95 motion-reduce:transition-none",
                  on && "is-on text-foreground",
                )}
              >
                <span className="relative">
                  <tab.icon className="size-[22px]" />
                </span>
                <span className="max-w-full truncate leading-tight">{tabLabel}</span>
              </button>
            );
          })}
        </div>
        {onAsk && <button onClick={onAsk} {...(fun ? { onPointerDown: faces.onPointerDown, onContextMenu: faces.onContextMenu } : {})} aria-label={fun ? t("shell.phone.askMinimiAria") : t("shell.phone.askEtudeAria")} data-agent-launcher className="score-capsule touch-none select-none [-webkit-touch-callout:none] flex size-[58px] shrink-0 items-center justify-center overflow-hidden rounded-full border transition-transform active:scale-95">
          {fun ? <img src={face} alt="" className="size-full object-cover" draggable={false} /> : <Logo className="size-[28px]" />}
        </button>}
        {onAsk && faces.node}
      </div>
    </nav>
  );
}

/**
 * The phone page title: large serif, left-aligned, with an optional line under it. Once it scrolls under
 * the top edge a slim bar fades in with the same title, so you always know where you are.
 * `back` puts a chevron in that bar and above the title.
 */
export function PhoneTitle({ title, kicker, sub, back, actions, className }: {
  title: React.ReactNode;
  kicker?: React.ReactNode;
  sub?: React.ReactNode;
  back?: { label: string; onClick(): void };
  actions?: React.ReactNode;
  className?: string;
}) {
  const { t } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const [folded, setFolded] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setFolded(!e.isIntersecting), { rootMargin: "-56px 0px 0px 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <div aria-hidden={!folded} inert={!folded} className={cn("score-fold fixed inset-x-0 top-0 z-20 flex h-[calc(3rem+env(safe-area-inset-top))] items-end transition-opacity duration-200 desktop:hidden", folded ? "opacity-100" : "pointer-events-none opacity-0")}>
        <div className="flex h-12 w-full items-center gap-1 px-2">
          {back ? (
            <button onClick={back.onClick} className="flex h-10 min-w-10 items-center justify-center rounded-full text-muted-foreground" aria-label={t("shell.phone.backToAria", { label: back.label })}><ChevronLeftIcon /></button>
          ) : <span className="w-3" />}
          <div className="score-serif min-w-0 flex-1 truncate text-[1.15rem]">{title}</div>
          {actions && <div className="flex shrink-0 items-center">{actions}</div>}
        </div>
      </div>
      <header className={cn("px-5 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-5", className)}>
        <div className="flex h-10 items-center justify-between gap-2">
          {back ? (
            <button onClick={back.onClick} className="-ml-2 flex h-10 min-w-0 items-center gap-0.5 rounded-full pr-2 text-sm text-muted-foreground active:text-foreground">
              <ChevronLeftIcon />
              <span className="truncate">{back.label}</span>
            </button>
          ) : kicker ? (
            <span className="score-kicker">{kicker}</span>
          ) : <span />}
          {actions && <div className="-mr-2 flex shrink-0 items-center">{actions}</div>}
        </div>
        <div ref={ref}>
          {back && kicker && <div className="score-kicker mt-2">{kicker}</div>}
          <h1 className="score-serif score-display mt-1 text-[2.25rem] leading-[1.05] break-words">{title}</h1>
          {sub && <div className="mt-2 text-[15px] text-muted-foreground">{sub}</div>}
        </div>
      </header>
    </>
  );
}

function ChevronLeftIcon() {
  return (
    <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="m14.5 6-6 6 6 6" /></svg>
  );
}

/** A round 40 px icon button for phone headers. */
export function PhoneIconButton({ label, onClick, children, className }: { label: string; onClick(): void; children: React.ReactNode; className?: string }) {
  return (
    <button onClick={onClick} aria-label={label} className={cn("flex size-10 items-center justify-center rounded-full text-muted-foreground transition-colors active:bg-accent active:text-foreground [&_svg]:size-5", className)}>
      {children}
    </button>
  );
}

export type SheetAction = { label: React.ReactNode; icon?: React.ComponentType<{ className?: string }>; onClick(): void; tone?: "danger"; hint?: React.ReactNode; disabled?: boolean };

/**
 * The bottom action sheet: a title, a short line, and full-width rows. Tapping the backdrop or swiping it down closes it.
 * Rows are grouped; each group is its own rounded block.
 */
export function ActionSheet({ open, onClose, title, description, groups }: { open: boolean; onClose(): void; title?: React.ReactNode; description?: React.ReactNode; groups: SheetAction[][] }) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const [drag, setDrag] = useState(0);
  const [exitDragY, setExitDragY] = useState(0);
  const start = useRef<number | null>(null);
  const sheet = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const prev = document.activeElement;
    start.current = null;
    setDrag(0);
    setExitDragY(0);
    (sheet.current?.querySelector<HTMLButtonElement>("button:enabled") ?? sheet.current)?.focus({ preventScroll: true });
    return () => {
      if (prev instanceof HTMLElement && prev.isConnected) prev.focus({ preventScroll: true });
    };
  }, [open]);
  if (!presence.mounted) return null;
  return (
    <div
      ref={sheet}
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
        className="score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={onClose}
      />
      <div
        className="score-sheet absolute inset-x-0 bottom-0 max-h-dvh overflow-y-auto overscroll-contain rounded-t-[1.75rem] border-t bg-card px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={
          presence.closing
            ? ({ "--sheet-y": `${exitDragY}px` } as CSSProperties)
            : { transform: drag ? `translateY(${drag}px)` : undefined, transition: drag ? "none" : undefined }
        }
        onPointerDown={(e) => { if ((e.target as HTMLElement).closest("[data-grab]")) start.current = e.clientY; }}
        onPointerMove={(e) => { if (start.current != null) setDrag(Math.max(0, e.clientY - start.current)); }}
        onPointerUp={() => {
          if (drag > 80) {
            setExitDragY(drag);
            onClose();
          }
          start.current = null;
          setDrag(0);
        }}
        onPointerCancel={() => { start.current = null; setDrag(0); }}
      >
        <div data-grab className="flex touch-none justify-center pt-2.5 pb-3"><span className="h-1 w-9 rounded-full bg-foreground/20" /></div>
        {(title || description) && (
          <div data-grab className="touch-none px-4 pb-4">
            {title && <div className="score-serif truncate text-[1.5rem] leading-tight">{title}</div>}
            {description && <div className="mt-1 text-[13px] text-muted-foreground">{description}</div>}
          </div>
        )}
        <div className="flex flex-col gap-2.5">
          {groups.filter((g) => g.length).map((g, gi) => (
            <div key={gi} className="overflow-hidden rounded-2xl border bg-background/70">
              {g.map((a, i) => (
                <button
                  key={i}
                  disabled={a.disabled}
                  onClick={() => { onClose(); a.onClick(); }}
                  className={cn("relative flex min-h-[3.25rem] w-full items-center gap-3.5 px-4 text-left text-[15px] transition-colors active:bg-accent disabled:opacity-40", i > 0 && "before:absolute before:right-0 before:left-[3.15rem] before:top-0 before:h-px before:bg-border", a.tone === "danger" && "text-destructive")}
                >
                  {a.icon && <a.icon className={cn("size-[18px] shrink-0", a.tone === "danger" ? "text-destructive" : "text-muted-foreground")} />}
                  <span className="min-w-0 flex-1 break-words py-2">{a.label}</span>
                  {a.hint && <span className="shrink-0 text-[13px] text-muted-foreground tabular">{a.hint}</span>}
                </button>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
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
      {items.filter((i) => i.v).map((i) => (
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
      {kind === "learn" && (<><circle cx="5" cy="5" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" /><path d="M5 1.4 A3.6 3.6 0 0 1 5 8.6 Z" fill="currentColor" /></>)}
      {kind === "due" && <circle cx="5" cy="5" r="4.4" fill="currentColor" />}
    </svg>
  );
}

/**
 * Phone only: the top of Browse and Card types, which open from the Library's magnifier. A way back to the Library,
 * then Cards | Card types to switch between the two.
 */
export function PhoneBrowseNav({ current }: { current: "cards" | "types" }) {
  const { t } = useI18n();
  const tabs = [["cards", t("shell.phone.browseTabCards"), "/browse"], ["types", t("shell.nav.cardTypes"), "/types"]] as const;
  return (
    <div className="desktop:hidden" data-browse-nav>
      <button onClick={() => navigate(shellDestination("/"))} className="-ml-2 flex h-10 items-center gap-0.5 rounded-full pr-2 text-[15px] font-semibold text-muted-foreground active:text-foreground">
        <ChevronLeftIcon />
        {t("shell.nav.library")}
      </button>
      <div role="tablist" aria-label={t("shell.nav.browse")} className="mt-2 mb-4 flex rounded-xl bg-secondary p-[3px]">
        {tabs.map(([k, label, to]) => (
          <button
            key={k}
            role="tab"
            aria-selected={current === k}
            onClick={() => current !== k && navigate(to, { replace: true })}
            className={cn("h-9 flex-1 rounded-[9px] text-[14px] font-semibold transition-colors", current === k ? "bg-card text-foreground shadow-[0_1px_3px_rgb(0_0_0/0.12)]" : "text-muted-foreground")}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}
