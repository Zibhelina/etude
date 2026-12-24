import { useCallback, useEffect } from "react";
import { api, type ComingSoonEntry, type MarketEntry } from "@/lib/api";
import type { Dispatch, RefObject, SetStateAction } from "react";

export interface MarketCatalog { repo: string; url: string; selectedTheme: string; entries: MarketEntry[]; comingSoon?: ComingSoonEntry[]; hiddenAuthors?: string[] }

interface MarketCatalogInput {
  setData: Dispatch<SetStateAction<MarketCatalog | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setRefreshing: Dispatch<SetStateAction<boolean>>;
  loadVersion: RefObject<number>;
  authorEdits: RefObject<{ asked: number; shown: number; }>;
}

export function useMarketCatalog({ setData, setError, setRefreshing, loadVersion, authorEdits }: MarketCatalogInput) {
  const load = useCallback(async (refresh = false) => {
    const version = ++loadVersion.current;
    const authorsFrom = authorEdits.current.shown;
    setRefreshing(refresh);
    try {
      const d = await api.market(refresh);
      if (version !== loadVersion.current) return null;
      // An author hidden meanwhile isn't in this answer yet.
      setData((now) => (now && authorEdits.current.shown !== authorsFrom ? { ...d, hiddenAuthors: now.hiddenAuthors } : d));
      setError(null);
      return d;
    } catch (e) {
      if (version === loadVersion.current) setError((e as Error).message);
      return null;
    } finally {
      if (version === loadVersion.current) setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return { load };
}
