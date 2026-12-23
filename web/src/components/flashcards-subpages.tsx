import { Braces, ChartNoAxesColumn, ChevronLeft, ChevronRight, Layers, Table2 } from "lucide-react";
import { BrowseIcon, StatsIcon, TypesIcon } from "@/components/nav-icons";
import { Action } from "@/components/ui/workspace";
import { leafOf } from "@/components/move-deck";
import { useI18n } from "@/lib/i18n";
import { preloadRoute } from "@/lib/lazy-pages";
import { navigate } from "@/lib/router";
import { shellDestination } from "@/lib/shell-navigation";
import { cn } from "@/lib/utils";

export type FlashcardsSubpage = "browse" | "stats" | "types";
export type FlashcardsDesktopTab = "decks" | FlashcardsSubpage;

const DESKTOP_TABS = [
  { id: "decks", to: "/", labelKey: "shell.nav.library", Icon: Layers },
  { id: "browse", to: "/browse", labelKey: "shell.nav.browse", Icon: Table2 },
  { id: "stats", to: "/stats", labelKey: "shell.nav.stats", Icon: ChartNoAxesColumn },
  { id: "types", to: "/types", labelKey: "shell.nav.cardTypes", Icon: Braces },
] as const;

/** Unified desktop Flashcards sub-navigation shared verbatim across Decks, Browse, Stats, and Card types. */
export function FlashcardsDesktopNav({ current, className }: { current: FlashcardsDesktopTab; className?: string }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("decks.common.decks")}
      data-flashcards-subnav
      data-flashcards-subpages={current === "decks" ? "" : undefined}
      className={cn("fc-subnav", className)}
    >
      {DESKTOP_TABS.map(({ id, to, labelKey, Icon }) => {
        const active = current === id;
        return (
          <button
            key={id}
            type="button"
            data-flashcards-subpage={to}
            aria-current={active ? "page" : undefined}
            onPointerEnter={() => preloadRoute(to)}
            onFocus={() => preloadRoute(to)}
            onClick={() => { if (!active) navigate(to === "/" ? shellDestination("/") : to); }}
          >
            <Icon size={15} aria-hidden />
            <span>{t(labelKey)}</span>
          </button>
        );
      })}
    </nav>
  );
}

const SUBPAGES = [
  { id: "browse", to: "/browse", labelKey: "shell.nav.browse", Icon: BrowseIcon },
  { id: "stats", to: "/stats", labelKey: "shell.nav.stats", Icon: StatsIcon },
  { id: "types", to: "/types", labelKey: "shell.nav.cardTypes", Icon: TypesIcon },
] as const;

/** Quiet subpage strip placed directly below the Decks heading on desktop, tablet, and phone. */
export function FlashcardsSubpageStrip({ phone = false, className }: { phone?: boolean; className?: string }) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("decks.common.decks")}
      data-flashcards-subpages
      className={cn(
        "border-b border-[var(--et-hairline)]",
        phone ? "mx-5 mb-4 pb-2.5" : "mb-6 pb-3",
        className,
      )}
    >
      <div className="-ms-[11px] flex flex-wrap items-center gap-1">
        {SUBPAGES.map(({ id, to, labelKey, Icon }) => (
          <Action
            key={id}
            variant="ghost"
            data-flashcards-subpage={to}
            onPointerEnter={() => preloadRoute(to)}
            onFocus={() => preloadRoute(to)}
            onClick={() => navigate(to)}
          >
            <Icon className="size-4 shrink-0" />
            <span>{t(labelKey)}</span>
          </Action>
        ))}
      </div>
    </nav>
  );
}

/** Shared back + sibling navigation row at the top of Browse, Stats, and Card types. */
export function FlashcardsSubpageNav({
  current,
  deck,
  className,
}: {
  current: FlashcardsSubpage;
  deck?: string;
  className?: string;
}) {
  const { t } = useI18n();
  return (
    <nav
      aria-label={t("decks.common.decks")}
      data-flashcards-subnav
      className={cn("lib-subnav", className)}
    >
      <div className="lib-subnav-back">
        <Action
          variant="ghost"
          data-flashcards-back
          onPointerEnter={() => preloadRoute("/")}
          onFocus={() => preloadRoute("/")}
          onClick={() => navigate(shellDestination("/"))}
        >
          <ChevronLeft className="size-4 shrink-0" aria-hidden />
          <span>{t("shell.nav.library")}</span>
        </Action>
        {deck && (
          <>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground/60" aria-hidden />
            <Action
              variant="ghost"
              className="max-w-[14rem]"
              onClick={() => navigate(`/deck?name=${encodeURIComponent(deck)}`)}
            >
              <span className="truncate">{leafOf(deck)}</span>
            </Action>
          </>
        )}
      </div>
      <div className="lib-subnav-links">
        {SUBPAGES.map(({ id, to, labelKey }) => {
          const active = current === id;
          return (
            <Action
              key={id}
              variant="ghost"
              data-flashcards-subpage={to}
              aria-current={active ? "page" : undefined}
              onPointerEnter={() => preloadRoute(to)}
              onFocus={() => preloadRoute(to)}
              onClick={() => { if (!active) navigate(to); }}
            >
              {t(labelKey)}
            </Action>
          );
        })}
      </div>
    </nav>
  );
}
