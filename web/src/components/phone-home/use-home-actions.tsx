import { useCallback } from "react";
import { History } from "lucide-react";
import { toast } from "sonner";
import { api, type DeckNode } from "@/lib/api";
import { homeApi, writeEarlyDiscoveryHidden, writeSeasonedDiscoveryShown, type HomeSummary } from "@/lib/home";
import { navigate } from "@/lib/router";
import { haptic } from "@/lib/haptics";
import { markOpenedFromHub, setPhoneNavDir } from "@/lib/phone-nav";
import { announceDataChange } from "@/lib/agent-events";
import type { Dispatch, SetStateAction } from "react";
import type { TranslateParams } from "@/lib/i18n";
import { enc } from "./shared";

interface HomeActionsInput {
  t: (key: string, params?: TranslateParams) => string;
  fmtNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  summary: HomeSummary | null;
  setHideEarlyDiscovery: Dispatch<SetStateAction<boolean>>;
  setShowSeasonedDiscovery: Dispatch<SetStateAction<boolean>>;
  tourBusy: boolean;
  setTourBusy: Dispatch<SetStateAction<boolean>>;
  setInstallingSlug: Dispatch<SetStateAction<string | null>>;
  setSpreadOpen: Dispatch<SetStateAction<boolean>>;
  spreadBusy: boolean;
  setSpreadBusy: Dispatch<SetStateAction<boolean>>;
  setSpreadUndo: Dispatch<SetStateAction<(() => void) | null>>;
  setTriageOpen: Dispatch<SetStateAction<boolean>>;
  setTriageDecks: Dispatch<SetStateAction<DeckNode[] | null>>;
  setTriageFailed: Dispatch<SetStateAction<boolean>>;
  setPausedDecks: Dispatch<SetStateAction<ReadonlySet<string>>>;
  setPausingDeck: Dispatch<SetStateAction<string | null>>;
  load: () => Promise<void>;
}

export function useHomeActions({ t, fmtNumber, summary, setHideEarlyDiscovery, setShowSeasonedDiscovery, tourBusy, setTourBusy, setInstallingSlug, setSpreadOpen, spreadBusy, setSpreadBusy, setSpreadUndo, setTriageOpen, setTriageDecks, setTriageFailed, setPausedDecks, setPausingDeck, load }: HomeActionsInput) {
  const launchShowcaseTour = useCallback(async () => {
    if (tourBusy) return;
    haptic("medium");
    setTourBusy(true);
    try {
      const decks = await api.decks();
      const existing = decks.find((d) => d.name === "Etude Showcase" && !d.archived);
      if (!existing) {
        const pack = JSON.parse((await import("../../../../examples/showcase.pack.json?raw")).default);
        await api.importPack(pack);
        announceDataChange();
      }
      markOpenedFromHub("/start");
      setPhoneNavDir("push");
      navigate(`/watch?deck=${enc("Etude Showcase")}`);
    } catch (e) {
      toast.error(t("settings.onboarding.showcaseFailed"), {
        description: e instanceof Error ? e.message.slice(0, 240) : undefined,
      });
    } finally {
      setTourBusy(false);
    }
  }, [tourBusy, t]);

  const handleInstallMarketDeck = useCallback(
    async (deck: HomeSummary["discovery"]["freeMarketDecks"][number]) => {
      if (deck.installed && deck.deckName) {
        haptic("light");
        setPhoneNavDir("push");
        navigate(`/deck?name=${enc(deck.deckName)}`);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        toast.info(t("home.market.offlineNotice"));
        return;
      }
      haptic("medium");
      setInstallingSlug(deck.slug);
      try {
        const res = await api.marketInstall(deck.slug, "deck");
        announceDataChange();
        await load();
        const installedName = res.ids?.[0] ?? deck.title;
        haptic("success");
        toast.success(t("home.market.installedToast", { title: deck.title }), {
          action: {
            label: t("home.market.open"),
            onClick: () => {
              setPhoneNavDir("push");
              navigate(`/deck?name=${enc(installedName)}`);
            },
          },
        });
      } catch (e) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          toast.info(t("home.market.offlineNotice"));
        } else {
          haptic("error");
          toast.error(t("home.market.installFailed"), {
            description: e instanceof Error ? e.message : undefined,
          });
        }
      } finally {
        setInstallingSlug((cur) => (cur === deck.slug ? null : cur));
      }
    },
    [load, t],
  );

  const handleSpreadBacklog = useCallback(async () => {
    if (spreadBusy) return;
    setSpreadBusy(true);
    try {
      const res = await homeApi.spreadBacklog(7);
      const undo = () => {
        setSpreadUndo(null);
        void homeApi
          .undoSpreadBacklog(res.token, res.previous)
          .then(() => {
            announceDataChange();
            void load();
            toast.success(t("home.returning.spreadUndoneToast"));
          })
          .catch((e) => {
            // Still spread: the undo stays on offer, unless a newer one took its place.
            setSpreadUndo((cur) => cur ?? undo);
            toast.error(e instanceof Error ? e.message : t("sync.action.tryAgain"));
          });
      };
      setSpreadUndo(() => undo);
      setSpreadOpen(false);
      announceDataChange();
      await load();
      haptic("success");
      toast.success(
        t("home.returning.spreadDoneToast", {
          count: res.count,
          n: fmtNumber(res.count),
          days: fmtNumber(res.days),
        }),
        {
          icon: <History className="size-[15px] text-[var(--phone-sub)]" strokeWidth={1.75} />,
          action: {
            label: t("home.returning.undo"),
            onClick: undo,
          },
        },
      );
    } catch (e) {
      haptic("error");
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    } finally {
      setSpreadBusy(false);
    }
  }, [spreadBusy, load, t, fmtNumber]);

  const openTriage = useCallback(async () => {
    haptic("light");
    setTriageFailed(false);
    setTriageDecks(null);
    setTriageOpen(true);
    try {
      const all = await api.decks();
      const roots = all.filter(
        (d) => !d.archived && d.depth === 0 && d.mode !== "watch" && d.review + d.learning + d.new > 0,
      );
      roots.sort((a, b) => b.review + b.learning - (a.review + a.learning));
      setTriageDecks(roots);
    } catch {
      setTriageFailed(true);
    }
  }, []);

  const pauseDeckNewToday = useCallback(
    async (deckName: string) => {
      if (!summary) return;
      setPausingDeck(deckName);
      try {
        const { config } = await api.deck(deckName);
        await api.updateDeck(deckName, {
          config: { ...config, todayLimits: {
            ...(config.todayLimits?.day === summary.today.day ? config.todayLimits : {}),
            day: summary.today.day, newPerDay: 0,
          } },
        });
        announceDataChange();
        setPausedDecks((prev) => new Set(prev).add(deckName));
        await load();
        toast.success(
          t("home.returning.pausedNewToast", { deck: deckName.split("::").pop() ?? deckName }),
        );
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t("home.error.title"));
      } finally {
        setPausingDeck(null);
      }
    },
    [summary, load, t],
  );

  const toggleDiscovery = useCallback(() => {
    if (!summary) return;
    haptic("selection");
    if (summary.state === "early") {
      setHideEarlyDiscovery((prev) => {
        const next = !prev;
        writeEarlyDiscoveryHidden(next);
        return next;
      });
    } else {
      setShowSeasonedDiscovery((prev) => {
        const next = !prev;
        writeSeasonedDiscoveryShown(next);
        return next;
      });
    }
  }, [summary]);
  return { toggleDiscovery, handleInstallMarketDeck, openTriage, launchShowcaseTour, handleSpreadBacklog, pauseDeckNewToday };
}
