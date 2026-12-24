import { saveBlobFile } from "@/lib/local-url";
import { etudeFetch } from "@/lib/transport";
import type { CalendarView, OverlayPrefs } from "./calendar-utils";

export const VIEW_KEY = "etude.calendar.view";
export const OVERLAY_KEY = "etude.calendar.overlays";
export const WEEKENDS_KEY = "etude.calendar.weekends";
export const RAIL_KEY = "etude.calendar.rail";
export const PLANNER_KEY = "etude.calendar.dailyPlanner";
export const PHONE_MODE_KEY = "etude.calendar.phoneMode";

export type PhoneAgendaMode = "dial" | "timeline" | "list";
export type PhoneAgendaView = PhoneAgendaMode | "month";

export function readPhoneMode(urlView: string | null): PhoneAgendaMode {
  if (urlView === "agenda") return "list";
  try {
    const raw = localStorage.getItem(PHONE_MODE_KEY);
    if (raw === "dial" || raw === "timeline" || raw === "list") return raw;
  } catch {}
  return "dial";
}

export function readInitialView(isPhone: boolean): CalendarView {
  if (isPhone || (typeof window !== "undefined" && window.innerWidth <= 680)) {
    return "day";
  }
  try {
    const raw = localStorage.getItem(VIEW_KEY);
    if (raw === "day" || raw === "week" || raw === "month" || raw === "year" || raw === "agenda") return raw;
  } catch {}
  return "week";
}

export function readOverlays(): OverlayPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(OVERLAY_KEY) ?? "{}");
    return {
      exams: raw.exams !== false,
      tasks: raw.tasks !== false,
      due: raw.due !== false,
    };
  } catch {
    return { exams: true, tasks: true, due: true };
  }
}

export function readWeekends(): boolean {
  try {
    return localStorage.getItem(WEEKENDS_KEY) !== "0";
  } catch {
    return true;
  }
}

export function readRailOpen(isPhone: boolean): boolean {
  if (isPhone || (typeof window !== "undefined" && window.innerWidth <= 980)) return false;
  try {
    return localStorage.getItem(RAIL_KEY) !== "0";
  } catch {
    return true;
  }
}

export function readPlannerOpen(isPhone: boolean): boolean {
  if (isPhone || (typeof window !== "undefined" && window.innerWidth <= 1080)) return false;
  try {
    return localStorage.getItem(PLANNER_KEY) === "1";
  } catch {
    return false;
  }
}

export function isTypingTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  return (
    el.isContentEditable ||
    /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
    Boolean(el.closest?.("[contenteditable=true], .cm-editor, iframe, .excalidraw, [data-agent-panel], [data-minimi-chat]"))
  );
}

export async function downloadIcs(url: string, fallbackName: string) {
  const res = await etudeFetch(url);
  if (!res.ok) throw new Error(res.statusText || `HTTP ${res.status}`);
  await saveBlobFile(await res.blob(), fallbackName);
}
