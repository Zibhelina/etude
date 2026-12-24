import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type MarketEntry } from "@/lib/api";
import { applyTheme, currentTheme, setPreviewing, type Theme } from "@/lib/theme";
import { hasThemeSummary, summaryOf } from "@/lib/market-helpers";
import type { TranslateParams } from "@/lib/i18n";

interface ThemeTryonInput {
  t: (key: string, params?: TranslateParams) => string;
  load: (refresh?: boolean) => Promise<unknown>;
}

export function useThemeTryon({ t, load }: ThemeTryonInput) {
  // ---- theme try-on: repaint the whole app with a market theme, then keep it or put the old one back.
  const [trying, setTrying] = useState<MarketEntry | null>(null);
  const before = useRef<Theme | null>(null);
  const takeOff = useCallback(() => {
    if (before.current) applyTheme(before.current, { persist: false });
    before.current = null;
    setPreviewing(false);
    setTrying(null);
  }, []);
  const tryOn = (e: MarketEntry) => {
    if (!hasThemeSummary(e)) return;
    if (!before.current) before.current = currentTheme();
    setPreviewing(true);
    applyTheme(summaryOf(e).theme as Theme, { persist: false, pure: true });
    setTrying(e);
  };
  useEffect(() => () => {
    // Leaving the Market takes it off.
    if (before.current) applyTheme(before.current, { persist: false });
    before.current = null;
    setPreviewing(false);
  }, []);
  const [keeping, setKeeping] = useState(false);
  const keep = async () => {
    if (!trying) return;
    setKeeping(true);
    try {
      const r = await api.marketInstall(trying.id, "theme", { use: true });
      const themesRes = await api.themes();
      const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
      before.current = null;
      setPreviewing(false);
      if (sel) applyTheme(sel);
      toast.success(t("market.toast.themeOn", { name: trying.name }), { description: t("market.toast.themeOnDesc") });
      setTrying(null);
      void load(true);
    } catch (e) {
      toast.error(t("market.toast.keepThemeFailed"), { description: (e as Error).message });
    } finally {
      setKeeping(false);
    }
  };
  return { trying, takeOff, tryOn, keep, keeping };
}
