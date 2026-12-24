import { createContext, useContext, useEffect, useRef } from "react";

/** Bumped by App when sync or the assistant changes the collection. */
export const ScreenDataKey = createContext(0);

// These screens refresh their own data (useScreenRefresh or their own listeners). Remounting them would throw
// away an open form, a half-typed answer, a selection or the scroll position.
const KEPT = new Set(["/settings", "/start", "/deck", "/browse", "/", "/decks", "/calendar", "/agenda", "/study"]);

export function screenKey(screen: string, revision: number) {
  return KEPT.has(screen) ? screen : `${screen}:${revision}`;
}

export function useScreenRefresh(refresh: () => void) {
  const revision = useContext(ScreenDataKey);
  const previous = useRef(revision);
  useEffect(() => {
    if (previous.current === revision) return;
    previous.current = revision;
    refresh();
  }, [revision, refresh]);
}
