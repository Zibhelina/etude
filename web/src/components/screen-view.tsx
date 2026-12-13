// A screen (Library, Browse, Stats, Agents, a study session…) drawn inside a Notebook tab. It reads its own route
// (LocationContext), so screens in different panes don't see each other's address, and remounts the way App's
// screens do: a deck's page per deck, a study session per deck or search.
import { createContext, Suspense, useContext } from "react";
import { LocationContext } from "@/lib/router";
import { safeDecodeURIComponent } from "@/lib/http";
import { screenOf } from "@/lib/screen-tabs";
import { StartPage } from "@/pages/start";
import { DecksPage } from "@/pages/decks";
import { parsePluginScreenRoute } from "@/lib/plugin-screen-route";
import {
  LazyAgendaPage,
  LazyBrowsePage,
  LazyCoursePage,
  LazyDeckHomePage,
  LazyDeckPage,
  LazyMarketPage,
  LazyMorePage,
  LazyPluginScreenPage,
  LazySettingsPage,
  LazyStatsPage,
  LazyStudyPage,
  LazyTypesPage,
  LazyWatchPage,
} from "@/lib/lazy-pages";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

/** Bumped by App when a sync or an agent changed the collection: the screens in tabs load their data again. */
export const ScreenDataKey = createContext(0);

function page(route: string, t: ReturnType<typeof useI18n>["t"]): React.ReactNode {
  const u = new URL(route, "http://x");
  const path = u.pathname;
  const params = u.searchParams;
  const deck = params.get("deck") ?? undefined;
  const q = params.get("q") ?? undefined;
  const title = deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards");
  if (path === "/watch") return <LazyWatchPage key={`w|${deck}|${q}`} scope={{ deck, q }} title={title} />;
  if (path === "/study") {
    const card = params.get("card") ? Number(params.get("card")) : undefined;
    const ahead = params.get("ahead") === "1";
    const placement = (deck && params.get("placement")) || undefined;
    const warmup = params.get("mode") === "warmup" || undefined;
    const rawLimit = params.get("limit");
    const limit = rawLimit != null && rawLimit !== "" && Number.isFinite(Number(rawLimit)) ? Math.max(0, Math.floor(Number(rawLimit))) : undefined;
    const noNew = params.get("noNew") === "1" || warmup || undefined;
    const order = params.get("order") === "retrievability" ? ("retrievability" as const) : undefined;
    return <LazyStudyPage key={`s|${deck}|${q}|${card}|${ahead}|${placement}|${warmup}|${limit}|${noNew}|${order}`} scope={{ deck, q, ahead, placement, warmup, limit, noNew, order }} startCard={card} title={title} />;
  }
  if (path === "/start") return <StartPage key="start" />;
  if (path === "/deck") return <LazyDeckPage key={`d|${params.get("name")}`} name={params.get("name") ?? ""} />;
  if (path === "/home") return <LazyDeckHomePage key={`h|${deck}`} name={deck ?? ""} />;
  if (path === "/browse") return <LazyBrowsePage key="browse" initialQuery={q ?? ""} openItem={params.get("item")} />;
  if (path.startsWith("/types")) return <LazyTypesPage key="types" id={path.split("/")[2] ? safeDecodeURIComponent(path.split("/")[2]) : null} />;
  if (path === "/stats") return <LazyStatsPage key={`st|${deck}`} deck={deck} />;
  if (path === "/agenda" || path === "/calendar") return <LazyAgendaPage key="calendar" />;
  if (path === "/settings") return <LazySettingsPage key="settings" />;
  if (path === "/market") return <LazyMarketPage key="market" />;
  if (path === "/more") return <LazyMorePage key="more" />;
  if (path === "/course") return <LazyCoursePage key={`c|${params.get("id")}`} id={params.get("id") ?? ""} />;
  const pluginScreen = parsePluginScreenRoute(path);
  if (pluginScreen) {
    return <LazyPluginScreenPage key={`p|${pluginScreen.pluginId}|${pluginScreen.screenId}`} pluginId={pluginScreen.pluginId} screenId={pluginScreen.screenId} />;
  }
  // /agents and /etudex live in the dedicated Etudex desktop room.
  if (path === "/agents" || path === "/etudex") return null;
  return <DecksPage key={`lib|${path}`} archived={params.get("archive") === "1"} />;
}

export function ScreenView({ route, top }: { route: string; top: React.ReactNode }) {
  const { t } = useI18n();
  const data = useContext(ScreenDataKey);
  const screen = screenOf(route);
  const study = screen === "/study" || screen === "/watch" || screen === "/course";
  const fill = screen === "/browse" || screen === "/agenda" || screen === "/calendar" || screen.startsWith("/plugin/");
  return (
    <LocationContext.Provider value={route}>
      {top}
      {/* A study session scrolls inside a paint-contained shell, so its fixed bottom bar stays pinned to the bottom of this pane while the inner box scrolls under it. */}
      {/* Keep Settings mounted across background ScreenDataKey bumps so syncs or Ask turns don't flash skeletons or discard scroll/drafts. */}
      <div key={screen === "/settings" || screen === "/start" ? screen : `${screen}:${data}`} className={cn("screen-body page-in", study && "screen-study", fill && "screen-fill")} data-screen={screen}>
        <Suspense fallback={null}>
          {study ? <div className="screen-study-scroll" data-study-scroll>{page(route, t)}</div> : page(route, t)}
        </Suspense>
      </div>
    </LocationContext.Provider>
  );
}
