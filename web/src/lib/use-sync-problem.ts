import { useEffect, useState } from "react";
import { ACCOUNT_EVENT } from "@/lib/account";
import { onWindowWake } from "@/lib/focus-wake";
import { syncProblem } from "@/lib/shell-navigation";
import { STATUS_EVENT, syncStatus } from "@/lib/sync";

/** Only read local status. A compact shell doesn't need a profile or a remote account lookup. */
export function useSyncProblem() {
  const [problem, setProblem] = useState<ReturnType<typeof syncProblem>>(null);
  useEffect(() => {
    let request = 0;
    const load = async (fresh = false) => {
      const id = ++request;
      const status = await syncStatus(fresh);
      if (status && id === request) setProblem(syncProblem(status));
    };
    const onAccountChange = () => void load(true);
    const receive = (ev: Event) => {
      const status = (ev as CustomEvent).detail;
      if (typeof status?.configured !== "boolean") return;
      request++;
      setProblem(syncProblem(status));
    };
    void load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && void load(), 15_000);
    const offWake = onWindowWake(() => void load(), { cooldownMs: 1500 });
    window.addEventListener(ACCOUNT_EVENT, onAccountChange);
    window.addEventListener(STATUS_EVENT, receive);
    return () => {
      request++;
      window.clearInterval(timer);
      offWake();
      window.removeEventListener(ACCOUNT_EVENT, onAccountChange);
      window.removeEventListener(STATUS_EVENT, receive);
    };
  }, []);
  return problem;
}
