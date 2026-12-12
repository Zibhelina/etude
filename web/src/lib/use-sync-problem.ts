import { useEffect, useState } from "react";
import { ACCOUNT_EVENT } from "@/lib/account";
import { syncProblem } from "@/lib/shell-navigation";
import { STATUS_EVENT, syncStatus } from "@/lib/sync";

/** Only read local status. A compact shell doesn't need a profile or a remote account lookup. */
export function useSyncProblem() {
  const [problem, setProblem] = useState<ReturnType<typeof syncProblem>>(null);
  useEffect(() => {
    let request = 0;
    const load = async () => {
      const id = ++request;
      const status = await syncStatus();
      if (status && id === request) setProblem(syncProblem(status));
    };
    const receive = (ev: Event) => {
      const status = (ev as CustomEvent).detail;
      if (typeof status?.configured !== "boolean") return;
      request++;
      setProblem(syncProblem(status));
    };
    void load();
    const timer = window.setInterval(() => document.visibilityState === "visible" && void load(), 15_000);
    window.addEventListener("focus", load);
    window.addEventListener(ACCOUNT_EVENT, load);
    window.addEventListener(STATUS_EVENT, receive);
    return () => {
      request++;
      window.clearInterval(timer);
      window.removeEventListener("focus", load);
      window.removeEventListener(ACCOUNT_EVENT, load);
      window.removeEventListener(STATUS_EVENT, receive);
    };
  }, []);
  return problem;
}
