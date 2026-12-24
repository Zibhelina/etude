import { useCallback, useRef, useState } from "react";

/** Which items have work under way. Several can overlap, so one finishing leaves the others busy. */
export function useBusyKeys() {
  const now = useRef(new Set<string>());
  const [keys, setKeys] = useState<ReadonlySet<string>>(now.current);
  /** Runs `work` with `key` busy; does nothing while that key already is. */
  const run = useCallback(async (key: string, work: () => Promise<void>) => {
    if (now.current.has(key)) return;
    now.current.add(key);
    setKeys(new Set(now.current));
    try {
      await work();
    } finally {
      now.current.delete(key);
      setKeys(new Set(now.current));
    }
  }, []);
  return [keys, run] as const;
}
