// The screen for a path, and Home, which stays mounted between visits.
import { Activity, memo, Suspense, useLayoutEffect, useMemo, useState } from "react";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { safeDecodeURIComponent } from "@/lib/http";
import { useI18n } from "@/lib/i18n";
import {
  LazyAgendaPage,
  LazyAgentGraphPage,
  LazyBrowsePage,
  LazyCoursesPage,
  LazyCoursePage,
  LazyGamesPage,
  LazyDeckHomePage,
  LazyDeckPage,
  LazyDecksPage as DecksPage,
  LazyMarketPage,
  LazyMorePage,
  LazyNotesPage,
  LazyPhoneAskPage,
  LazyPluginScreenPage,
  LazySettingsPage,
  LazyStatsPage as StatsPage,
  LazyStudyPage,
  LazyTypesPage,
  LazyWatchPage,
} from "@/lib/lazy-pages";
import { parsePluginScreenRoute } from "@/lib/plugin-screen-route";
import { StartPage } from "@/pages/start";
import { ScreenSwap, type RoomMode } from "./screen-swap";

const PAGE_FALLBACK = <EtudeLoadingScreen size={72} className="min-h-dvh bg-background" />;

/** Retain a pane-local, in-memory draft across detours without leaving its effects or shortcuts active. */
export const HomeHost = memo(function HomeHost({ active, onEntry }: { active: boolean; onEntry(entry: boolean): void }) {
  const [visited, setVisited] = useState(active);
  if (active && !visited) setVisited(true);
  useLayoutEffect(() => {
    if (active) window.scrollTo(0, 0);
  }, [active]);
  if (!visited) return null;
  return (
    <Activity mode={active ? "visible" : "hidden"}>
      <div data-app-room="/start"><StartPage onEntry={onEntry} /></div>
    </Activity>
  );
});

/** Memoized route host so sidebar mode/width or Ask panel toggles don't re-render the active screen. */
export const RouteHost = memo(function RouteHost({
  path,
  search,
  dataKey,
  phone,
  roomMode,
  onProfile,
  onChanged,
}: {
  path: string;
  search: string;
  dataKey: number;
  phone: boolean;
  roomMode: RoomMode;
  onProfile(id: string | null): void;
  onChanged(final: boolean): void;
}) {
  const { t } = useI18n();
  const page = useMemo(() => {
    const params = new URLSearchParams(search);
    const studying = path === "/study" || path === "/watch";
    if (path === "/watch") {
      const deck = params.get("deck") ?? undefined;
      const q = params.get("q") ?? undefined;
      return <LazyWatchPage key={`${deck}|${q}`} scope={{ deck, q }} title={deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards")} />;
    }
    if (studying) {
      const deck = params.get("deck") ?? undefined;
      const q = params.get("q") ?? undefined;
      const card = params.get("card") ? Number(params.get("card")) : undefined;
      const ahead = params.get("ahead") === "1";
      const placement = (deck && params.get("placement")) || undefined;
      const warmup = params.get("mode") === "warmup" || undefined;
      const rawLimit = params.get("limit");
      const limit = rawLimit != null && rawLimit !== "" && Number.isFinite(Number(rawLimit)) ? Math.max(0, Math.floor(Number(rawLimit))) : undefined;
      const noNew = params.get("noNew") === "1" || warmup || undefined;
      const order = params.get("order") === "retrievability" ? ("retrievability" as const) : undefined;
      return <LazyStudyPage key={`${deck}|${q}|${card}|${ahead}|${placement}|${warmup}|${limit}|${noNew}|${order}`} scope={{ deck, q, ahead, placement, warmup, limit, noNew, order }} startCard={card} title={deck ? deck.split("::").pop()! : q ? t("shell.study.searchTitle", { query: q }) : t("shell.study.allCards")} />;
    }
    if (path === "/deck") return <LazyDeckPage key={params.get("name")} name={params.get("name") ?? ""} />;
    if (path === "/home") return <LazyDeckHomePage key={params.get("deck")} name={params.get("deck") ?? ""} />;
    if (path === "/browse") return <LazyBrowsePage initialQuery={params.get("q") ?? ""} openItem={params.get("item")} />;
    if (path.startsWith("/types")) return <LazyTypesPage id={path.split("/")[2] ? safeDecodeURIComponent(path.split("/")[2]) : null} />;
    if (path === "/stats") return <StatsPage key={params.get("deck") ?? "__all"} deck={params.get("deck") ?? undefined} />;
    if (path === "/agenda" || path === "/calendar") return <LazyAgendaPage />;
    if (path === "/agents/graph") return <LazyAgentGraphPage />;
    if (path === "/settings") return <LazySettingsPage />;
    if (path === "/market") return <LazyMarketPage />;
    if (path === "/courses") return <LazyCoursesPage />;
    if (path === "/course") return <LazyCoursePage key={params.get("id")} id={params.get("id") ?? ""} lesson={params.get("lesson")} />;
    if (path === "/games" || path.startsWith("/games/")) {
      const seg = path.startsWith("/games/") ? safeDecodeURIComponent(path.slice("/games/".length).split("/")[0] ?? "") : null;
      return <LazyGamesPage game={seg || null} mode={params.get("mode")} rules={params.get("rules")} />;
    }
    if (path.startsWith("/plugin/")) {
      const ps = parsePluginScreenRoute(path);
      return ps ? <LazyPluginScreenPage key={`${ps.pluginId}:${ps.screenId}`} pluginId={ps.pluginId} screenId={ps.screenId} /> : <DecksPage key={path} archived={false} />;
    }
    if (path === "/notes") return phone ? <LazyNotesPage id={params.get("id")} /> : null;
    if (phone && path === "/ask") return <LazyPhoneAskPage onProfile={onProfile} onChanged={onChanged} />;
    if (path === "/more") return <LazyMorePage />;
    return <DecksPage key={path} archived={params.get("archive") === "1"} />;
  }, [path, search, phone, onProfile, onChanged, t]);

  return (
    <Suspense fallback={phone ? PAGE_FALLBACK : null}>
      <ScreenSwap path={path} page={page} phone={phone} dataKey={dataKey} roomMode={roomMode} />
    </Suspense>
  );
});
