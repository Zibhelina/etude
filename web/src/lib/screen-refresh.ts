import { createContext, useContext, useEffect, useRef } from "react";

/** Bumped by App when sync or the assistant changes the collection. */
export const ScreenDataKey = createContext(0);

// Screens with their own refresh logic must keep the same editor across updates.
export function screenKey(screen: string, revision: number) {
  if (screen === "/settings" || screen === "/start" || screen === "/deck" || screen === "/browse") return screen;
  return `${screen}:${revision}`;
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
