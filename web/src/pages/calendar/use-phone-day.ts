import { useVisibleInterval } from "@/lib/use-visible-interval";
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react";
import type { AgendaItem, CalendarOccurrence } from "@/lib/api";
import { dateFormat, dayKey, diffDaysKey, eventDaySpan, fromDayKey, isMultiDaySpan, spanDaysInWindow, type OverlayPrefs, type PhoneTimedEntry } from "./calendar-utils";
import type { PhoneAgendaMode } from "./calendar-prefs";
import type { PhoneAllDayRowItem } from "./phone-schedule";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { TranslateParams } from "@/lib/i18n";

interface PhoneDayInput {
  t: (key: string, params?: TranslateParams) => string;
  isPhone: boolean;
  tag: string;
  anchor: Date;
  setAnchor: Dispatch<SetStateAction<Date>>;
  overlays: OverlayPrefs;
  phoneMode: PhoneAgendaMode;
  phoneMonthOpen: boolean;
  phoneDialKey: string | null;
  setPhoneDialKey: Dispatch<SetStateAction<string | null>>;
  phoneDoneKeys: ReadonlySet<string>;
  phoneScrollRef: RefObject<HTMLDivElement | null>;
  phoneHeaderRef: RefObject<HTMLElement | null>;
  forecast: Record<string, number>;
  loadedDays: { startDay: string; endDay: string; } | null;
  todayKey: string;
  studyTodayKey: string;
  win: { start: string; end: string; startDay: string; endDay: string; };
  visibleEvents: CalendarOccurrence[];
  agendaItems: AgendaItem[];
  openAgendaItem: (item: AgendaItem) => void;
  handleOpenStudy: (dk: string) => void;
  handleClickEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
}

export function usePhoneDay({ t, isPhone, tag, anchor, setAnchor, overlays, phoneMode, phoneMonthOpen, phoneDialKey, setPhoneDialKey, phoneDoneKeys, phoneScrollRef, phoneHeaderRef, forecast, loadedDays, todayKey, studyTodayKey, win, visibleEvents, agendaItems, openAgendaItem, handleOpenStudy, handleClickEvent }: PhoneDayInput) {
  const anchorDayKey = useMemo(() => dayKey(anchor), [anchor]);
  const phoneMonthHeading = useMemo(
    () => dateFormat(tag, { month: phoneMonthOpen ? "short" : "long", year: "numeric" }).format(anchor),
    [anchor, tag, phoneMonthOpen],
  );
  const phoneDayLoaded = !!loadedDays && anchorDayKey >= loadedDays.startDay && anchorDayKey < loadedDays.endDay;
  const goToPhoneDay = useCallback((d: Date) => {
    setAnchor(d);
    setPhoneDialKey(null);
  }, []);
  const stepPhoneMonth = useCallback((dir: -1 | 1) => {
    setAnchor((prev) => new Date(prev.getFullYear(), prev.getMonth() + dir, 1));
    setPhoneDialKey(null);
  }, []);
  const phoneBusyDays = useMemo(() => {
    const busy = new Set<string>();
    if (!isPhone) return busy;
    for (const ev of visibleEvents) {
      const span = eventDaySpan(ev);
      for (const dk of spanDaysInWindow(span, win)) busy.add(dk);
    }
    for (const item of agendaItems) {
      if (item.kind === "exam" && !overlays.exams) continue;
      if (item.kind === "task" && !overlays.tasks) continue;
      busy.add(item.date);
    }
    if (overlays.due) {
      for (const [dk, count] of Object.entries(forecast)) {
        if (count > 0) busy.add(dk);
      }
    }
    return busy;
  }, [isPhone, visibleEvents, win, agendaItems, overlays.exams, overlays.tasks, overlays.due, forecast]);

  const phoneTimedEntries = useMemo<PhoneTimedEntry[]>(() => {
    if (!isPhone) return [];
    const dayStart = fromDayKey(anchorDayKey, 0).getTime();
    const dayEnd = fromDayKey(anchorDayKey, 1).getTime();
    const out: PhoneTimedEntry[] = [];
    for (const ev of visibleEvents) {
      if (ev.allDay || isMultiDaySpan(ev)) continue;
      const sMs = Date.parse(ev.startAt);
      const eMs = Date.parse(ev.endAt);
      const isMoment = eMs <= sMs;
      if (isMoment) {
        if (sMs < dayStart || sMs >= dayEnd) continue;
      } else if (eMs <= dayStart || sMs >= dayEnd) {
        continue;
      }
      const sDate = new Date(Math.max(sMs, dayStart));
      const startMin = sMs <= dayStart ? 0 : sDate.getHours() * 60 + sDate.getMinutes();
      const endMin = isMoment
        ? startMin
        : eMs >= dayEnd
          ? 24 * 60
          : (() => {
              const eDate = new Date(eMs);
              return Math.max(startMin + 15, eDate.getHours() * 60 + eDate.getMinutes());
            })();
      out.push({
        key: `${ev.id}:${ev.occurrenceKey}`,
        event: ev,
        startMin,
        endMin,
        isMoment,
        durationMin: isMoment ? 0 : Math.max(15, endMin - startMin),
      });
    }
    out.sort((a, b) => a.startMin - b.startMin || a.durationMin - b.durationMin || a.event.title.localeCompare(b.event.title, "en"));
    return out;
  }, [isPhone, visibleEvents, anchorDayKey]);

  useEffect(() => {
    if (phoneDialKey && !phoneTimedEntries.some((entry) => entry.key === phoneDialKey)) {
      setPhoneDialKey(null);
    }
  }, [phoneDialKey, phoneTimedEntries]);

  const phoneDueCount = overlays.due ? (forecast[anchorDayKey] ?? 0) : 0;

  const phoneAllDayItems = useMemo<PhoneAllDayRowItem[]>(() => {
    if (!isPhone) return [];
    const list: PhoneAllDayRowItem[] = [];
    for (const ev of visibleEvents) {
      if (!ev.allDay && !isMultiDaySpan(ev)) continue;
      const span = eventDaySpan(ev);
      if (anchorDayKey < span.startDay || anchorDayKey >= span.endDay) continue;
      const totalDays = Math.max(1, diffDaysKey(span.startDay, span.endDay));
      const dayIdx = Math.min(totalDays, Math.max(1, diffDaysKey(span.startDay, anchorDayKey) + 1));
      list.push({
        key: `ev:${ev.id}:${ev.occurrenceKey}`,
        title: ev.title,
        meta: totalDays > 1 ? t("calendar.dayOf", { day: dayIdx, total: totalDays }) : t("calendar.allDay"),
        done: phoneDoneKeys.has(`${ev.id}:${ev.occurrenceKey}`),
        onClick: (rect) => handleClickEvent(ev, rect),
      });
    }
    if (phoneDueCount > 0) {
      list.push({
        key: `due:${anchorDayKey}`,
        title: t("calendar.cardsDue", { n: phoneDueCount }),
        meta: t(anchorDayKey === studyTodayKey ? "calendar.study" : "calendar.scheduled"),
        onClick: () => handleOpenStudy(anchorDayKey),
      });
    }
    if (overlays.exams) {
      for (const item of agendaItems) {
        if (item.kind !== "exam") continue;
        const delta = diffDaysKey(anchorDayKey, item.date);
        if (delta < 0 || delta > 4) continue;
        list.push({
          key: `exam:${item.deck}:${item.date}`,
          title: item.title,
          meta: delta === 0
            ? t("calendar.exam")
            : anchorDayKey === todayKey && delta === 1
              ? t("home.upcoming.tomorrow")
              : t("calendar.inDays", { n: delta }),
          emphasis: true,
          onClick: () => openAgendaItem(item),
        });
      }
    }
    if (overlays.tasks) {
      for (const item of agendaItems) {
        if (item.kind !== "task" || item.date !== anchorDayKey) continue;
        list.push({
          key: `task:${item.noteId}:${item.cardId}:${item.propertyId ?? ""}`,
          title: item.title,
          meta: item.column || t("home.upcoming.sourceTask"),
          onClick: () => openAgendaItem(item),
        });
      }
    }
    return list;
  }, [isPhone, visibleEvents, anchorDayKey, todayKey, phoneDueCount, studyTodayKey, overlays.exams, overlays.tasks, agendaItems, phoneDoneKeys, handleClickEvent, handleOpenStudy, openAgendaItem, t]);

  // clockKey only changes on the hour. The now line needs the minute.
  const [phoneNowMin, setPhoneNowMin] = useState(() => new Date().getHours() * 60 + new Date().getMinutes());
  const syncPhoneNow = useCallback(() => {
    const now = new Date();
    setPhoneNowMin(now.getHours() * 60 + now.getMinutes());
  }, []);
  useVisibleInterval(syncPhoneNow, 15_000, isPhone);

  const syncPhoneFade = useCallback(() => {
    phoneHeaderRef.current?.toggleAttribute("data-scrolled", (phoneScrollRef.current?.scrollTop ?? 0) > 2);
  }, []);
  // A new day starts at the top. Today's timeline opens near the current time.
  useLayoutEffect(() => {
    const scroller = phoneScrollRef.current;
    if (!isPhone || !scroller) return;
    const line = phoneMode === "timeline" ? scroller.querySelector<HTMLElement>("[data-phone-now]") : null;
    const at = line ? line.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop : 0;
    scroller.scrollTop = at > scroller.clientHeight * 0.6 ? at - scroller.clientHeight * 0.35 : 0;
    syncPhoneFade();
  }, [isPhone, anchorDayKey, phoneMode, phoneDayLoaded, syncPhoneFade]);
  return { phoneMonthHeading, anchorDayKey, goToPhoneDay, stepPhoneMonth, phoneBusyDays, phoneDayLoaded, syncPhoneFade, phoneTimedEntries, phoneAllDayItems, phoneNowMin, phoneDueCount };
}
