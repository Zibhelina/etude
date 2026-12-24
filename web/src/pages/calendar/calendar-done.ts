// Events ticked off on a phone. Home and Calendar both show and change these marks, and either screen can stay
// mounted behind the other, so every change starts from what's stored.
import { useCallback, useEffect, useState } from "react";

const KEY = "etude.calendar.phoneDone";
const MAX = 400;
/** The marks, while storage can't take them. */
let unsaved: string[] | null = null;

export function readPhoneCalendarDone(): Set<string> {
  if (unsaved) return new Set(unsaved);
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (Array.isArray(raw)) return new Set(raw.filter((v): v is string => typeof v === "string"));
  } catch {}
  return new Set();
}

export function togglePhoneCalendarDone(key: string): { keys: Set<string>; done: boolean } {
  const keys = readPhoneCalendarDone();
  const done = !keys.delete(key);
  if (done) keys.add(key);
  const list = [...keys].slice(-MAX);
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
    unsaved = null;
  } catch {
    unsaved = list;
  }
  return { keys, done };
}

const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((key) => b.has(key));

/** The marks, read again whenever the screen comes back. `toggle` says whether the event is now done. */
export function usePhoneCalendarDone() {
  const [keys, setKeys] = useState<ReadonlySet<string>>(readPhoneCalendarDone);
  useEffect(() => {
    const sync = () => {
      if (document.hidden) return;
      const next = readPhoneCalendarDone();
      setKeys((now) => (same(now, next) ? now : next));
    };
    // A screen kept behind another runs its effects again when it's shown.
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => document.removeEventListener("visibilitychange", sync);
  }, []);
  const toggle = useCallback((key: string) => {
    const next = togglePhoneCalendarDone(key);
    setKeys(next.keys);
    return next.done;
  }, []);
  return { keys, toggle };
}
