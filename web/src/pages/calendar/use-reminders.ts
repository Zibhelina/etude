// Lightweight background reminder scheduler mounted in App.tsx.
// Checks upcoming local calendar event reminders every 30 s and emits one sonner toast
// (plus a browser Notification if permission is already granted) per occurrence.
import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { api, type CalendarOccurrence } from "@/lib/api";
import { navigate } from "@/lib/router";
import { fromDayKey } from "./calendar-utils";

const FIRED_KEY = "etude.calendar.reminders.fired";
const MAX_FIRED = 200;
const WINDOW_GRACE_MS = 90_000;
const REFRESH_MS = 60_000;
const CHECK_MS = 30_000;

function loadFired(): Set<string> {
  try {
    const raw = sessionStorage.getItem(FIRED_KEY);
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === "string")) : new Set();
  } catch {
    return new Set();
  }
}

function saveFired(set: Set<string>) {
  try {
    const list = [...set].slice(-MAX_FIRED);
    sessionStorage.setItem(FIRED_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors in private browsing.
  }
}

function reminderSubtitle(mins: number, location: string): string {
  const lead =
    mins <= 0
      ? "Starting now"
      : mins === 60
        ? "Starting in 1 hour"
        : mins === 1440
          ? "Starting in 1 day"
          : mins % 1440 === 0
            ? `Starting in ${mins / 1440} days`
            : mins % 60 === 0
              ? `Starting in ${mins / 60} hours`
              : `Starting in ${mins} min`;
  return location ? `${lead} · ${location}` : lead;
}

export function CalendarReminders({ enabled = true }: { enabled?: boolean }) {
  const cacheRef = useRef<CalendarOccurrence[]>([]);
  const firedRef = useRef<Set<string>>(loadFired());

  useEffect(() => {
    if (!enabled) return;
    let alive = true;

    const evaluate = () => {
      const nowMs = Date.now();
      let changed = false;
      for (const ev of cacheRef.current) {
        if (!ev.reminders.length || ev.status === "cancelled") continue;
        const startMs = ev.allDay ? fromDayKey(ev.startAt).getTime() : Date.parse(ev.startAt);
        if (!Number.isFinite(startMs)) continue;
        for (const mins of ev.reminders) {
          const triggerMs = startMs - mins * 60_000;
          if (nowMs < triggerMs || nowMs - triggerMs > WINDOW_GRACE_MS) continue;
          const key = `${ev.id}:${ev.occurrenceKey}:${mins}`;
          if (firedRef.current.has(key)) continue;
          firedRef.current.add(key);
          changed = true;
          const desc = reminderSubtitle(mins, ev.location);
          toast(ev.title, {
            description: desc,
            duration: 10_000,
            action: {
              label: "Open",
              onClick: () => navigate("/calendar"),
            },
          });
          if (typeof Notification !== "undefined" && Notification.permission === "granted") {
            try {
              new Notification(ev.title, { body: desc, tag: key });
            } catch {
              // Ignore restricted notification environments.
            }
          }
        }
      }
      if (changed) saveFired(firedRef.current);
    };

    let lastFetchedAt = 0;
    let inFlight = false;

    const refresh = async (fromFocus = false) => {
      if (inFlight) return;
      if (fromFocus && Date.now() - lastFetchedAt < 15_000) return;
      inFlight = true;
      const now = new Date();
      const start = new Date(now.getTime() - 2 * 60_000).toISOString();
      // Fetch ahead 8 days so 1-day or 1-week reminders on upcoming events are caught cleanly.
      const end = new Date(now.getTime() + 8 * 86_400_000).toISOString();
      try {
        const res = await api.calendarEvents({ start, end });
        if (!alive) return;
        lastFetchedAt = Date.now();
        cacheRef.current = res.events.filter((e) => e.reminders.length > 0);
        evaluate();
      } catch {
        // Silent retry on next tick if server is restarting.
      } finally {
        inFlight = false;
      }
    };

    void refresh(false);
    const fetchTimer = window.setInterval(() => void refresh(false), REFRESH_MS);
    const checkTimer = window.setInterval(evaluate, CHECK_MS);
    const onFocus = () => void refresh(true);
    window.addEventListener("focus", onFocus);
    return () => {
      alive = false;
      window.clearInterval(fetchTimer);
      window.clearInterval(checkTimer);
      window.removeEventListener("focus", onFocus);
    };
  }, [enabled]);

  return null;
}
