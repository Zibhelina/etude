import { useCallback, useEffect, useRef } from "react";
import { homeApi, publishHomeSummary, type HomeSummary } from "@/lib/home";
import { clearOpenedFromMore } from "@/lib/phone-nav";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import type { Dispatch, SetStateAction } from "react";

interface HomeSummaryInput {
  setSummary: Dispatch<SetStateAction<HomeSummary | null>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setLoading: Dispatch<SetStateAction<boolean>>;
}

export function useHomeSummary({ setSummary, setError, setLoading }: HomeSummaryInput) {
  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      const data = await homeApi.summary();
      if (current !== request.current) return;
      setSummary(data);
      setError(null);
      publishHomeSummary(data);
    } catch (e) {
      if (current === request.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    clearOpenedFromMore();
    void load();
    const onFocus = () => void load();
    const onSync = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener(SYNC_RECEIVED_EVENT, onSync);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SYNC_RECEIVED_EVENT, onSync);
    };
  }, [load]);
  return { load };
}
