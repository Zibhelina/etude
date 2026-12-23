// Full Event Editor dialog with lightweight natural-language quick-add parsing,
// curated color swatches, Repeat preset + custom RRULE builder, reminders, linked note/deck,
// and inline 3-option recurring scope chooser on save or delete.
import { Action, ChoiceContent, ChoiceTrigger, Field } from "@/components/ui/workspace";
import { useEffect, useMemo, useState } from "react";
import { Bell, Check, ChevronDown, Copy, Sparkles, Trash2, X } from "lucide-react";
import { DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type {
  CalendarEditScope,
  CalendarEventInput,
  CalendarEventStatus,
  CalendarInfo,
  CalendarOccurrence,
} from "@/lib/api";
import { isPhone } from "@/lib/device";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { CalDialog, DeleteEventDialog, ScopeDialog } from "./calendar-dialogs";
import { reminderText } from "./phone-ui";
import {
  CALENDAR_SWATCHES,
  REMINDER_PRESETS,
  WEEKDAY_TOKENS,
  addDaysKey,
  combineLocalDateTime,
  dayKey,
  draftToRRule,
  fromDayKey,
  localTimeInput,
  localTimezoneName,
  parseQuickAdd,
  rruleToDraft,
  safeTag,
  type RepeatDraft,
  type RepeatEndKind,
  type RepeatFreq,
  type RepeatPreset,
} from "./calendar-utils";

export interface EventEditorSeed {
  mode: "create" | "edit";
  event?: CalendarOccurrence;
  calendarId?: string;
  allDay?: boolean;
  startAt?: string;
  endAt?: string;
  title?: string;
}

interface EventDialogProps {
  seed: EventEditorSeed | null;
  calendars: CalendarInfo[];
  decks: string[];
  notes: { id: string; title: string }[];
  locale: string;
  onClose: () => void;
  onSave: (input: CalendarEventInput, scope: CalendarEditScope) => Promise<void>;
  onDelete?: (ev: CalendarOccurrence, scope: CalendarEditScope) => Promise<void>;
  onDuplicate?: (input: CalendarEventInput) => Promise<void>;
}

const NONE_SENTINEL = "__none__";

export function EventDialog({
  seed,
  calendars,
  decks,
  notes,
  locale,
  onClose,
  onSave,
  onDelete,
  onDuplicate,
}: EventDialogProps) {
  const { t } = useI18n();
  const phone = isPhone();
  const open = seed !== null;
  const tag = safeTag(locale);
  const localCalendars = useMemo(() => calendars.filter((c) => c.source === "local"), [calendars]);
  const defaultCalId = useMemo(
    () => localCalendars.find((c) => c.isDefault)?.id ?? localCalendars[0]?.id ?? calendars[0]?.id ?? "",
    [localCalendars, calendars],
  );

  const [title, setTitle] = useState("");
  const [calendarId, setCalendarId] = useState(defaultCalId);
  const [color, setColor] = useState<string | null>(null);
  const [allDay, setAllDay] = useState(false);
  const [startDate, setStartDate] = useState("");
  const [startTime, setStartTime] = useState("09:00");
  const [endDate, setEndDate] = useState("");
  const [endTime, setEndTime] = useState("10:00");
  const [repeat, setRepeat] = useState<RepeatDraft>(() => rruleToDraft(null, dayKey(new Date())));
  const [location, setLocation] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [reminders, setReminders] = useState<number[]>([]);
  const [status, setStatus] = useState<CalendarEventStatus>("confirmed");
  const [linkedNoteId, setLinkedNoteId] = useState<string | null>(null);
  const [linkedDeck, setLinkedDeck] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<"save" | "delete" | null>(null);
  const [quickDismissed, setQuickDismissed] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => {
    if (!seed) return;
    setError(null);
    setBusy(false);
    setPendingAction(null);
    setQuickDismissed(false);

    if (seed.mode === "edit" && seed.event) {
      const ev = seed.event;
      setTitle(ev.title);
      setCalendarId(ev.calendarId);
      setColor(ev.color);
      setAllDay(ev.allDay);
      if (ev.allDay) {
        setStartDate(ev.startAt);
        const incEnd = addDaysKey(ev.endAt, -1);
        setEndDate(incEnd >= ev.startAt ? incEnd : ev.startAt);
        setStartTime("09:00");
        setEndTime("10:00");
      } else {
        setStartDate(dayKey(new Date(ev.startAt)));
        setStartTime(localTimeInput(ev.startAt));
        setEndDate(dayKey(new Date(ev.endAt)));
        setEndTime(localTimeInput(ev.endAt));
      }
      setRepeat(rruleToDraft(ev.rrule, ev.allDay ? ev.startAt : dayKey(new Date(ev.startAt))));
      setLocation(ev.location);
      setUrl(ev.url);
      setDescription(ev.description);
      setReminders(ev.reminders);
      setStatus(ev.status === "tentative" ? "tentative" : "confirmed");
      setLinkedNoteId(ev.linkedNoteId);
      setLinkedDeck(ev.linkedDeck);
      setMoreOpen(Boolean(ev.location || ev.url || ev.description || ev.linkedNoteId || ev.linkedDeck || ev.status === "tentative"));
    } else {
      const isAll = Boolean(seed.allDay);
      const today = dayKey(new Date());
      setTitle(seed.title ?? "");
      setCalendarId(seed.calendarId ?? "");
      setColor(null);
      setAllDay(isAll);
      if (isAll) {
        const s = seed.startAt && /^\d{4}-\d{2}-\d{2}/.test(seed.startAt) ? seed.startAt.slice(0, 10) : today;
        setStartDate(s);
        setEndDate(s);
        setStartTime("09:00");
        setEndTime("10:00");
        setRepeat(rruleToDraft(null, s));
      } else {
        const baseStart = seed.startAt ? new Date(seed.startAt) : (() => {
          const n = new Date();
          n.setMinutes(n.getMinutes() < 30 ? 30 : 60, 0, 0);
          return n;
        })();
        const baseEnd = seed.endAt ? new Date(seed.endAt) : new Date(baseStart.getTime() + 3_600_000);
        const sd = dayKey(baseStart);
        setStartDate(sd);
        setStartTime(localTimeInput(baseStart.toISOString()));
        setEndDate(dayKey(baseEnd));
        setEndTime(localTimeInput(baseEnd.toISOString()));
        setRepeat(rruleToDraft(null, sd));
      }
      setLocation("");
      setUrl("");
      setDescription("");
      setReminders([15]);
      setStatus("confirmed");
      setLinkedNoteId(null);
      setLinkedDeck(null);
      setMoreOpen(false);
    }
  }, [seed]);

  // Calendars can arrive after the dialog opens. Filling in the default must not reset an in-progress draft.
  useEffect(() => {
    if (seed && defaultCalId) setCalendarId((id) => id || defaultCalId);
  }, [seed, defaultCalId]);

  // Lightweight natural-language quick-add suggestion (only when creating a new event).
  const quickSuggestion = useMemo(() => {
    if (seed?.mode !== "create" || quickDismissed) return null;
    return parseQuickAdd(title, new Date());
  }, [seed?.mode, quickDismissed, title]);

  const applyQuickAdd = () => {
    if (!quickSuggestion) return;
    setTitle(quickSuggestion.title);
    setStartDate(quickSuggestion.dateKey);
    const overnight = quickSuggestion.startTime && quickSuggestion.endTime && quickSuggestion.endTime < quickSuggestion.startTime;
    setEndDate(overnight ? addDaysKey(quickSuggestion.dateKey, 1) : quickSuggestion.dateKey);
    if (quickSuggestion.allDay) {
      setAllDay(true);
    } else {
      setAllDay(false);
      if (quickSuggestion.startTime) setStartTime(quickSuggestion.startTime);
      if (quickSuggestion.endTime) setEndTime(quickSuggestion.endTime);
    }
    setQuickDismissed(true);
  };

  const buildPayload = (): CalendarEventInput | null => {
    const trimmed = title.trim();
    if (!trimmed) {
      setError(t("calendar.error.title"));
      return null;
    }
    if (!startDate) {
      setError(t("calendar.error.start"));
      return null;
    }
    let startAt: string;
    let endAt: string;
    if (allDay) {
      const incEnd = endDate && endDate >= startDate ? endDate : startDate;
      startAt = startDate;
      // Canonical storage convention: all-day endAt is EXCLUSIVE.
      endAt = addDaysKey(incEnd, 1);
    } else {
      const original = seed?.event?.allDay ? undefined : seed?.event;
      startAt = combineLocalDateTime(startDate, startTime || "09:00", original?.startAt);
      endAt = combineLocalDateTime(endDate || startDate, endTime || startTime || "10:00", original?.endAt);
      if (Date.parse(endAt) < Date.parse(startAt)) {
        setError(t("calendar.error.end"));
        return null;
      }
    }
    const rrule = draftToRRule(repeat, allDay);
    setError(null);
    return {
      calendarId: calendarId || defaultCalId,
      title: trimmed,
      description,
      location: location.trim(),
      url: url.trim(),
      startAt,
      endAt,
      allDay,
      timezone: allDay ? "" : seed?.event && !seed.event.allDay ? seed.event.timezone : localTimezoneName(),
      rrule,
      status,
      color,
      reminders,
      linkedNoteId,
      linkedDeck,
    };
  };

  const isRecurringEdit = seed?.mode === "edit" && Boolean(seed.event?.isRecurring);

  const commitSave = async (scope: CalendarEditScope) => {
    if (busy) return;
    const payload = buildPayload();
    if (!payload) return;
    setBusy(true);
    try {
      await onSave(payload, scope);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  };

  const commitDelete = async (scope: CalendarEditScope) => {
    if (busy || !seed?.event || !onDelete) return;
    setError(null);
    setBusy(true);
    try {
      await onDelete(seed.event, scope);
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
      setPendingAction(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || !buildPayload()) return;
    if (isRecurringEdit) {
      setPendingAction("save");
      return;
    }
    void commitSave("all");
  };

  const handleDuplicate = async () => {
    if (!onDuplicate) return;
    const payload = buildPayload();
    if (!payload) return;
    setBusy(true);
    try {
      await onDuplicate({ ...payload, rrule: null });
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const availableReminders = REMINDER_PRESETS.filter((p) => !reminders.includes(p.mins));
  const selectedCal = calendars.find((c) => c.id === calendarId);
  // 2026-01-04 is a Sunday, the first weekday token.
  const weekdayName = (code: string, width: "long" | "narrow") =>
    new Intl.DateTimeFormat(tag, { weekday: width }).format(new Date(2026, 0, 4 + WEEKDAY_TOKENS.findIndex((w) => w.code === code)));
  const statusField = (
    <div className="flex flex-col gap-1.5">
      <Label className="text-xs text-muted-foreground">{t("calendar.event.status")}</Label>
      <Select value={status} onValueChange={(v) => setStatus(v as CalendarEventStatus)}>
        <ChoiceTrigger>
          <SelectValue />
        </ChoiceTrigger>
        <ChoiceContent>
          <SelectItem value="confirmed" className="text-xs">{t("calendar.event.confirmed")}</SelectItem>
          <SelectItem value="tentative" className="text-xs">{t("calendar.event.tentative")}</SelectItem>
        </ChoiceContent>
      </Select>
    </div>
  );

  return (
    <CalDialog
      open={open}
      busy={busy}
      title={seed?.mode === "edit" ? t("calendar.event.edit") : t("calendar.newEvent")}
      className="max-h-[90dvh] overflow-y-auto max-w-[520px]"
      formId="cal-event-form"
      tall
      submitLabel={busy ? t("notes.editor.common.saving") : t("editor.common.save")}
      onClose={onClose}
    >
        <form id="cal-event-form" onSubmit={handleSubmit} inert={busy} aria-busy={busy} className="flex flex-col gap-3.5 pt-1">
          {/* Title + smart natural-language quick-add suggestion */}
          <div className="flex flex-col gap-1.5">
            <Field
              autoFocus={!phone || seed?.mode === "create"}
              aria-label={t("calendar.event.title")}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={seed?.mode === "create" && !phone ? t("calendar.event.titleHint") : t("calendar.event.title")}
            />
            {quickSuggestion && (
              <div className="flex items-center justify-between gap-2 px-1 py-1 text-xs">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-foreground hover:text-primary"
                  onClick={applyQuickAdd}
                >
                  <Sparkles className="size-3.5 shrink-0 text-primary" />
                  <span className="truncate">
                    <span className="font-medium">{quickSuggestion.title}</span>
                    {" · "}
                    <span className="cal-tabular text-muted-foreground">
                      {new Intl.DateTimeFormat(tag, { weekday: "short", month: "short", day: "numeric" }).format(fromDayKey(quickSuggestion.dateKey))}
                      {quickSuggestion.allDay ? ` · ${t("calendar.allDay")}` : ` · ${quickSuggestion.startTime}–${quickSuggestion.endTime}`}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="text-[11px] font-medium text-primary hover:underline"
                  onClick={applyQuickAdd}
                >
                  {t("editor.common.apply")}
                </button>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setQuickDismissed(true)}
                  aria-label={t("editor.common.dismiss")}
                >
                  <X className="size-3" />
                </button>
              </div>
            )}
          </div>

          {/* All-day toggle & Date/Time */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <Label htmlFor="cal-ev-allday" className="text-xs font-medium text-muted-foreground">
                {t("calendar.allDay")}
              </Label>
              <Switch
                id="cal-ev-allday"
                checked={allDay}
                onCheckedChange={(v) => {
                  setAllDay(v);
                  if (v && endDate < startDate) setEndDate(startDate);
                }}
              />
            </div>

            <div className="cal-date-fields">
              <span className="text-xs text-muted-foreground">{t("calendar.event.starts")}</span>
              <input
                type="date"
                className="cal-native-input w-full"
                aria-label={t("calendar.event.startDate")}
                value={startDate}
                onChange={(e) => {
                  const next = e.target.value;
                  setStartDate(next);
                  if (next && endDate < next) setEndDate(next);
                }}
                required
              />
              {!allDay && (
                <input
                  type="time"
                  className="cal-native-input w-[112px]"
                  aria-label={t("calendar.event.startTime")}
                  value={startTime}
                  onChange={(e) => {
                    const next = e.target.value;
                    setStartTime(next);
                    if (startDate === endDate && next > endTime) {
                      const [h, m] = next.split(":").map(Number);
                      const endMin = (h * 60 + m + 60) % 1440;
                      if (endMin < 60) setEndDate(addDaysKey(startDate, 1));
                      setEndTime(`${String(Math.floor(endMin / 60)).padStart(2, "0")}:${String(endMin % 60).padStart(2, "0")}`);
                    }
                  }}
                />
              )}
            </div>

            <div className="cal-date-fields">
              <span className="text-xs text-muted-foreground">{t("calendar.event.ends")}</span>
              <input
                type="date"
                className="cal-native-input w-full"
                aria-label={t("calendar.event.endDate")}
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
              {!allDay && (
                <input
                  type="time"
                  className="cal-native-input w-[112px]"
                  aria-label={t("calendar.event.endTime")}
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              )}
            </div>
          </div>

          {/* Calendar & Status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">{t("calendar.event.calendar")}</Label>
              <Select value={calendarId} onValueChange={setCalendarId}>
                <ChoiceTrigger>
                  <SelectValue placeholder={t("calendar.event.calendar")} />
                </ChoiceTrigger>
                <ChoiceContent>
                  {calendars.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      <span className="flex items-center gap-2">
                        {!phone && <span className="size-2.5 rounded-full" style={{ background: c.color }} />}
                        <span>{c.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </ChoiceContent>
              </Select>
            </div>

            {!phone && statusField}
          </div>

          {/* Optional color override swatches */}
          {!phone && <div className="flex items-center justify-between gap-2">
            <Label className="text-xs text-muted-foreground">{t("calendar.form.color")}</Label>
            <div className="cal-swatches">
              <button
                type="button"
                className="cal-chip-btn"
                data-active={color === null}
                aria-pressed={color === null}
                onClick={() => setColor(null)}
                title={selectedCal?.name}
              >
                {t("calendar.form.colorDefault")}
              </button>
              {CALENDAR_SWATCHES.map((s) => (
                <button
                  key={s.hex}
                  type="button"
                  className="cal-swatch-btn"
                  aria-pressed={color === s.hex}
                  style={{ "--swatch": s.hex } as React.CSSProperties}
                  onClick={() => setColor(s.hex)}
                  aria-label={s.name}
                  title={s.name}
                >
                  {color === s.hex && <Check className="size-3 stroke-[3] text-white" />}
                </button>
              ))}
            </div>
          </div>}

          {/* Repeat preset + custom builder */}
          {!seed?.event?.isOverride && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">{t("calendar.event.repeat")}</Label>
                <Select
                  value={repeat.preset}
                  onValueChange={(v) =>
                    setRepeat((prev) => ({
                      ...prev,
                      preset: v as RepeatPreset,
                      rawFallback: v === "custom" ? prev.rawFallback : null,
                    }))
                  }
                >
                  <ChoiceTrigger>
                    <SelectValue />
                  </ChoiceTrigger>
                  <ChoiceContent>
                    <SelectItem value="none" className="text-xs">{t("calendar.repeat.none")}</SelectItem>
                    <SelectItem value="daily" className="text-xs">{t("calendar.repeat.daily")}</SelectItem>
                    <SelectItem value="weekdays" className="text-xs">{t("calendar.repeat.weekdays")}</SelectItem>
                    <SelectItem value="weekly" className="text-xs">{t("calendar.repeat.weekly")}</SelectItem>
                    <SelectItem value="monthly" className="text-xs">{t("calendar.repeat.monthly")}</SelectItem>
                    <SelectItem value="yearly" className="text-xs">{t("calendar.repeat.yearly")}</SelectItem>
                    <SelectItem value="custom" className="text-xs">{t("calendar.repeat.custom")}</SelectItem>
                  </ChoiceContent>
                </Select>
              </div>

              {repeat.preset === "custom" && (
                <div className="flex flex-col gap-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">{t("calendar.repeat.every")}</span>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      className="cal-native-input w-16 text-center"
                      value={repeat.interval}
                      onChange={(e) => setRepeat((p) => ({ ...p, rawFallback: null, interval: Math.max(1, Number(e.target.value) || 1) }))}
                    />
                    <Select
                      value={repeat.freq}
                      onValueChange={(v) => setRepeat((p) => ({ ...p, rawFallback: null, freq: v as RepeatFreq }))}
                    >
                      <ChoiceTrigger className="w-28">
                        <SelectValue />
                      </ChoiceTrigger>
                      <ChoiceContent>
                        <SelectItem value="DAILY" className="text-xs">{t("calendar.repeat.unit.day", { n: repeat.interval })}</SelectItem>
                        <SelectItem value="WEEKLY" className="text-xs">{t("calendar.repeat.unit.week", { n: repeat.interval })}</SelectItem>
                        <SelectItem value="MONTHLY" className="text-xs">{t("calendar.repeat.unit.month", { n: repeat.interval })}</SelectItem>
                        <SelectItem value="YEARLY" className="text-xs">{t("calendar.repeat.unit.year", { n: repeat.interval })}</SelectItem>
                      </ChoiceContent>
                    </Select>
                  </div>

                  {repeat.freq === "WEEKLY" && (
                    <div className="flex flex-wrap items-center gap-1.5 phone:gap-0">
                      {WEEKDAY_TOKENS.map((w) => {
                        const on = repeat.byDay.includes(w.code);
                        return (
                          <button
                            key={w.code}
                            type="button"
                            className="cal-chip-btn !h-7 !w-7 !p-0 text-center"
                            data-active={on}
                            onClick={() =>
                              setRepeat((p) => {
                                const next = on ? p.byDay.filter((x) => x !== w.code) : [...p.byDay, w.code];
                                return { ...p, rawFallback: null, byDay: next.length ? next : [w.code] };
                              })
                            }
                            title={weekdayName(w.code, "long")}
                            aria-label={weekdayName(w.code, "long")}
                            aria-pressed={on}
                          >
                            {weekdayName(w.code, "narrow")}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">{t("calendar.event.ends")}</span>
                    <Select
                      value={repeat.endKind}
                      onValueChange={(v) => setRepeat((p) => ({ ...p, rawFallback: null, endKind: v as RepeatEndKind }))}
                    >
                      <ChoiceTrigger className="w-28">
                        <SelectValue />
                      </ChoiceTrigger>
                      <ChoiceContent>
                        <SelectItem value="never" className="text-xs">{t("calendar.repeat.never")}</SelectItem>
                        <SelectItem value="until" className="text-xs">{t("calendar.repeat.until")}</SelectItem>
                        <SelectItem value="count" className="text-xs">{t("calendar.repeat.count")}</SelectItem>
                      </ChoiceContent>
                    </Select>
                    {repeat.endKind === "until" && (
                      <input
                        type="date"
                        className="cal-native-input"
                        value={repeat.untilDate}
                        min={startDate}
                        onChange={(e) => setRepeat((p) => ({ ...p, rawFallback: null, untilDate: e.target.value }))}
                      />
                    )}
                    {repeat.endKind === "count" && (
                      <span className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          max={999}
                          className="cal-native-input w-16 text-center"
                          value={repeat.count}
                          onChange={(e) => setRepeat((p) => ({ ...p, rawFallback: null, count: Math.max(1, Number(e.target.value) || 1) }))}
                        />
                        <span className="text-muted-foreground">{t("calendar.repeat.times", { n: repeat.count })}</span>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {phone && (
            <button
              type="button"
              className="cal-p-row is-more"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <span>{t("calendar.event.more")}</span>
              <ChevronDown className={cn("size-4 transition-transform", moreOpen && "rotate-180")} aria-hidden="true" />
            </button>
          )}
          {(!phone || moreOpen) && <>
          {phone && statusField}

          {/* Location & URL */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Field
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              aria-label={t("calendar.event.location")}
              placeholder={t("calendar.event.location")}
            />
            <Field
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              aria-label={t("calendar.event.link")}
              placeholder={`${t("calendar.event.link")} (https://…)`}
            />
          </div>

          {/* Reminders */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Bell className="size-3" />
                {t("calendar.event.reminders")}
              </Label>
              {availableReminders.length > 0 && (
                <Select
                  value=""
                  onValueChange={(v) => {
                    const n = Number(v);
                    if (Number.isInteger(n) && !reminders.includes(n)) {
                      setReminders((prev) => [...prev, n].sort((a, b) => a - b));
                    }
                  }}
                >
                  <ChoiceTrigger className="w-36">
                    <SelectValue placeholder={`+ ${t("calendar.reminder.add")}`} />
                  </ChoiceTrigger>
                  <ChoiceContent>
                    {availableReminders.map((p) => (
                      <SelectItem key={p.mins} value={String(p.mins)} className="text-xs">
                        {reminderText(p.mins, t)}
                      </SelectItem>
                    ))}
                  </ChoiceContent>
                </Select>
              )}
            </div>
            {reminders.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {reminders.map((m) => (
                  <span
                    key={m}
                    className="inline-flex items-center gap-1 rounded-full bg-foreground/5 px-2.5 py-1 text-[11px] text-foreground"
                  >
                    {reminderText(m, t)}
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => setReminders((prev) => prev.filter((x) => x !== m))}
                      aria-label={t("calendar.reminder.remove", { time: reminderText(m, t) })}
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Optional links to Etude Note & Deck */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <div className="flex flex-col gap-1">
              <Label className="text-xs text-muted-foreground">{t("calendar.event.linkedDeck")}</Label>
              <Select
                value={linkedDeck ?? NONE_SENTINEL}
                onValueChange={(v) => setLinkedDeck(v === NONE_SENTINEL ? null : v)}
              >
                <ChoiceTrigger>
                  <SelectValue placeholder={t("decks.common.none")} />
                </ChoiceTrigger>
                <ChoiceContent>
                  <SelectItem value={NONE_SENTINEL} className="text-xs text-muted-foreground">{t("decks.common.none")}</SelectItem>
                  {decks.map((d) => (
                    <SelectItem key={d} value={d} className="text-xs">{d}</SelectItem>
                  ))}
                </ChoiceContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs text-muted-foreground">{t("calendar.event.linkedNote")}</Label>
              <Select
                value={linkedNoteId ?? NONE_SENTINEL}
                onValueChange={(v) => setLinkedNoteId(v === NONE_SENTINEL ? null : v)}
              >
                <ChoiceTrigger>
                  <SelectValue placeholder={t("decks.common.none")} />
                </ChoiceTrigger>
                <ChoiceContent>
                  <SelectItem value={NONE_SENTINEL} className="text-xs text-muted-foreground">{t("decks.common.none")}</SelectItem>
                  {notes.map((n) => (
                    <SelectItem key={n.id} value={n.id} className="text-xs">{n.title || t("notes.editor.common.untitled")}</SelectItem>
                  ))}
                </ChoiceContent>
              </Select>
            </div>
          </div>

          {/* Description */}
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            aria-label={t("calendar.event.notes")}
            placeholder={t("calendar.event.notes")}
            rows={3}
            className="resize-y text-xs leading-relaxed"
          />
          </>}

          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          {/* Inline 3-option scope prompt for recurring saves/deletes */}
          {pendingAction && !phone && (
            <div className="pt-1">
              <p className="mb-2 text-xs font-semibold text-foreground">
                {pendingAction === "save" ? t("calendar.scope.save") : t("editor.common.deleteEllipsis")}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["this", t("calendar.scope.this")],
                    ["following", t("calendar.scope.following")],
                    ["all", t("calendar.scope.all")],
                  ] as const
                ).map(([scope, label]) => (
                  <Action
                    key={scope}
                    type="button"
                    variant={pendingAction === "delete" ? "destructive" : "secondary"}
                    disabled={busy}
                    onClick={() => void (pendingAction === "save" ? commitSave(scope) : commitDelete(scope))}
                  >
                    {label}
                  </Action>
                ))}
                <Action
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => setPendingAction(null)}
                >
                  {t("settings.common.back")}
                </Action>
              </div>
            </div>
          )}

          <DialogFooter className="flex flex-row flex-wrap items-center justify-between gap-2 pt-1 sm:justify-between">
            <div className="flex items-center gap-1">
              {seed?.mode === "edit" && seed.event && onDelete && (
                <Action
                  type="button"
                  variant="ghost"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={busy}
                  onClick={() => {
                    if (isRecurringEdit || phone) setPendingAction("delete");
                    else void commitDelete("all");
                  }}
                >
                  <Trash2 className="size-3.5" />
                  {t("editor.common.delete")}
                </Action>
              )}
              {seed?.mode === "edit" && onDuplicate && (
                <Action
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void handleDuplicate()}
                >
                  <Copy className="size-3.5" />
                  {t("editor.common.duplicate")}
                </Action>
              )}
            </div>
            {!phone && <div className="flex items-center gap-2">
              <Action type="button" variant="ghost" onClick={onClose} disabled={busy}>
                {t("editor.common.cancel")}
              </Action>
              <Action type="submit" disabled={busy}>
                {busy ? t("notes.editor.common.saving") : t("editor.common.save")}
              </Action>
            </div>}
          </DialogFooter>
        </form>

        {phone && (
          <>
            <ScopeDialog
              open={pendingAction !== null && isRecurringEdit}
              title={pendingAction === "delete" ? t("calendar.event.delete") : t("calendar.scope.save")}
              description={title.trim()}
              danger={pendingAction === "delete"}
              onCancel={() => setPendingAction(null)}
              onChoose={(scope) => void (pendingAction === "save" ? commitSave(scope) : commitDelete(scope))}
            />
            <DeleteEventDialog
              open={pendingAction === "delete" && !isRecurringEdit}
              title={title.trim()}
              onCancel={() => setPendingAction(null)}
              onConfirm={() => void commitDelete("all")}
            />
          </>
        )}
    </CalDialog>
  );
}
