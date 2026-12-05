// React hook wrapping the contextual Ask welcome message catalog.
// Keeps the greeting selection stable while typing in a given empty chat
// (never flickers when async deck counts arrive), picks fresh when a new
// empty chat mounts or `seedKey` changes, updates automatically at time-of-day
// / midnight boundaries, and resolves `t(...)` during render so lazy-loaded
// locale catalogs and live language switches take effect immediately.
import { useEffect, useMemo, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import {
  msUntilNextWelcomeBoundary,
  selectAskWelcome,
  type AskWelcomeMessage,
  type WelcomeTodayContext,
} from "@/lib/ask-welcome";

function nextRandomSeed(): number {
  return Math.floor(Math.random() * 0xffffffff);
}

export function useAskWelcome(opts: {
  today?: WelcomeTodayContext | null;
  seedKey?: string | null;
} = {}): AskWelcomeMessage {
  const { t } = useI18n();
  const { today = null, seedKey = null } = opts;

  // Fresh random nonce + today snapshot per mount / `seedKey` change so async
  // updates never cause the visible greeting to jump while the user is reading.
  const stateRef = useRef<{ key: string | null; seed: number; today: WelcomeTodayContext | null } | null>(null);
  if (!stateRef.current || stateRef.current.key !== seedKey) {
    stateRef.current = {
      key: seedKey,
      seed: nextRandomSeed(),
      today: today ? { decks: today.decks, due: today.due } : null,
    };
  }

  // Re-evaluate automatically when crossing a time-of-day band or midnight.
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const delay = msUntilNextWelcomeBoundary(new Date());
    const id = window.setTimeout(() => setClockTick((n) => n + 1), delay);
    return () => window.clearTimeout(id);
  }, [clockTick]);

  const { seed, today: snapToday } = stateRef.current;

  const selection = useMemo(
    () =>
      selectAskWelcome({
        now: new Date(),
        today: snapToday,
        seed: seed + clockTick * 997,
      }),
    [snapToday, seed, clockTick],
  );

  // Resolve translations during render (outside useMemo) because `t` keeps a
  // stable function reference when lazy locale catalogs finish loading.
  return {
    ...selection,
    title: t(selection.titleKey),
    subtitle: t(selection.subtitleKey),
  };
}
