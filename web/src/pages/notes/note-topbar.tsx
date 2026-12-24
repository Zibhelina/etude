import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react";
import { usePhone } from "@/lib/phone";
import type { NoteSummary } from "@/lib/api";
import { NoteIcon } from "@/editor/note-icon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { PhoneBackCtx } from "./phone-note-menu";
import { display, fallbackIcon } from "./helpers";

/** The open-page tabs, when two or more are open. They sit in the page's top bar, where the path would be. */
export const NoteTabsCtx = createContext<React.ReactNode>(null);

/** The + that shows when you hover the top bar: a new page in a new tab. */
export const NotePlusCtx = createContext<React.ReactNode>(null);

/** Desktop / iPad sidebar-tree drawer toggle on the left of the top bar when no drawer is docked. */
export const NoteDrawerCtx = createContext<React.ReactNode>(null);

/** Desktop pane back/forward navigation handlers shared across all Notebook views. */
export const NoteNavCtx = createContext<{ onBack?: () => void; onForward?: () => void } | null>(null);

export function NotebookBack({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n();
  const from = useContext(PhoneBackCtx);
  const nav = useContext(NoteNavCtx);
  const phone = usePhone();
  if (!phone) {
    if (!nav && !onBack) return null;
    const goBack = nav ? nav.onBack : onBack;
    const goForward = nav?.onForward;
    return (
      <span className="note-nav">
        <button
          type="button"
          className="note-nav-btn"
          disabled={!goBack}
          onClick={goBack}
          title={t("desktop.menu.back")}
          aria-label={t("notes.view.backToNotebookAria")}
        >
          <ChevronLeft className="size-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          className="note-nav-btn"
          disabled={!goForward}
          onClick={goForward}
          title={t("notes.folder.forwardAria")}
          aria-label={t("notes.folder.forwardAria")}
        >
          <ChevronRight className="size-4" strokeWidth={2} />
        </button>
      </span>
    );
  }
  if (!onBack) return null;
  return (
    <button type="button" className="note-back" onClick={onBack} aria-label={from ? t("shell.phone.backToAria", { label: from }) : t("notes.view.backToNotebookAria")}>
      <ChevronRight className="size-4 rotate-180" /> <span className="truncate">{from ?? t("notes.notebook")}</span>
    </button>
  );
}

/** Ancestor path bar shared by the note views (in the top bar when there are no tabs, or in the corner under them). */
export function NoteBreadcrumbs({
  crumbs,
  current,
  onPick,
  className = "flex min-w-0 items-center gap-0.5 text-[13px] text-muted-foreground",
  currentClassName,
  onPointerDown,
}: {
  crumbs: NoteSummary[];
  current?: string | null;
  onPick(id: string): void;
  className?: string;
  currentClassName?: string;
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
}) {
  const { t } = useI18n();
  const navRef = useRef<HTMLElement>(null);
  // 0: wide (>=520px), 1: narrow (380..519px), 2: compact (<380px)
  const [sizeTier, setSizeTier] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const host = el.parentElement ?? el;
    const applyWidth = (w: number) => {
      const next: 0 | 1 | 2 = w > 0 && w < 380 ? 2 : w > 0 && w < 520 ? 1 : 0;
      setSizeTier((prev) => (prev === next ? prev : next));
    };
    applyWidth(host.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      const w = entry?.contentBoxSize?.[0]?.inlineSize ?? host.clientWidth;
      applyWidth(w);
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  const narrow = sizeTier >= 1;
  const compact = sizeTier === 2;

  const { head, middle, tail } = useMemo(() => {
    // Tight pane widths (e.g. split pane or iPad with docked drawer): collapse ancestors into the menu so titles never crush to 1 letter.
    if (compact && current != null && crumbs.length >= 1) {
      return { head: null as NoteSummary | null, middle: crumbs, tail: [] as NoteSummary[] };
    }
    if ((compact || narrow) && crumbs.length >= 2) {
      return {
        head: null as NoteSummary | null,
        middle: crumbs.slice(0, -1),
        tail: crumbs.slice(-1),
      };
    }
    const totalChars = crumbs.reduce((n, c) => n + display(c).length, 0) + (current?.length ?? 0);
    const shouldCollapse =
      crumbs.length >= 4 ||
      (crumbs.length === 3 && (narrow || totalChars > 52));
    if (!shouldCollapse) {
      return { head: null as NoteSummary | null, middle: [] as NoteSummary[], tail: crumbs };
    }
    const keepTail = narrow || crumbs.length <= 4 ? 1 : 2;
    return {
      head: crumbs[0] ?? null,
      middle: crumbs.slice(1, Math.max(1, crumbs.length - keepTail)),
      tail: crumbs.slice(Math.max(1, crumbs.length - keepTail)),
    };
  }, [crumbs, current, narrow, compact]);

  const crumbItem = (c: NoteSummary, showSep: boolean) => (
    <span key={c.id} className="flex min-w-0 shrink items-center gap-0.5">
      <button
        type="button"
        title={display(c)}
        className="max-w-[160px] min-w-[3.5ch] truncate rounded-md px-1.5 py-0.5 transition-colors hover:bg-foreground/[0.06] hover:text-foreground outline-ring focus-visible:outline-2"
        onClick={() => onPick(c.id)}
      >
        {display(c)}
      </button>
      {showSep && <ChevronRight className="size-3 shrink-0 opacity-45" aria-hidden="true" />}
    </span>
  );

  return (
    <nav ref={navRef} aria-label={t("notes.view.pathAria")} className={cn("min-w-0", className)} onPointerDown={onPointerDown}>
      {head && crumbItem(head, middle.length > 0 || tail.length > 0 || current != null)}
      {middle.length > 0 && (
        <span className="flex shrink-0 items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={middle.map(display).join(" / ")}
                title={middle.map(display).join(" / ")}
                className="inline-flex h-5 items-center justify-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground outline-ring focus-visible:outline-2"
              >
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[180px] max-w-[280px]">
              {middle.map((c) => (
                <DropdownMenuItem key={c.id} onSelect={() => onPick(c.id)}>
                  <NoteIcon icon={c.icon ?? fallbackIcon(c)} className="size-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{display(c)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {(tail.length > 0 || current != null) && <ChevronRight className="size-3 shrink-0 opacity-45" aria-hidden="true" />}
        </span>
      )}
      {tail.map((c, i) => crumbItem(c, i < tail.length - 1 || current != null))}
      {current != null && <span className={cn("min-w-[6ch] max-w-full truncate px-1.5 text-foreground/80", currentClassName)}>{current}</span>}
    </nav>
  );
}
