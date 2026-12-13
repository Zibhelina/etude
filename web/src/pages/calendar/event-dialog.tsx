// Full Event Editor dialog with lightweight natural-language quick-add parsing,
// curated color swatches, Repeat preset + custom RRULE builder, reminders, linked note/deck,
// and inline 3-option recurring scope chooser on save or delete.
import { useEffect, useMemo, useState } from "react";
import { Bell, Check, Copy, Sparkles, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type {
  CalendarEditScope,
  CalendarEventInput,
  CalendarEventStatus,
  CalendarInfo,
  CalendarOccurrence,
} from "@/lib/api";
import {
  CALENDAR_SWATCHES,
  REMINDER_PRESETS,
  WEEKDAY_TOKENS,
  addDaysKey,
  combineLocalDateTime,
  dayKey,
  draftToRRule,
  formatReminderLabel,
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
      setError("Give this event a title.");
      return null;
    }
    if (!startDate) {
      setError("Pick a start date.");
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
        setError("End time must be on or after start time.");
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
    if (!seed?.event || !onDelete) return;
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

  return (
    <Dialog open={open} onOpenChange={(v) => !v && !busy && onClose()}>
      <DialogContent showCloseButton={!busy} className="cal-dialog max-h-[90dvh] overflow-y-auto sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle className="text-base font-semibold">
            {seed?.mode === "edit" ? "Edit event" : "New event"}
          </DialogTitle>
        </DialogHeader>

        <form onSubmit={handleSubmit} inert={busy} aria-busy={busy} className="flex flex-col gap-3.5 pt-1">
          {/* Title + smart natural-language quick-add suggestion */}
          <div className="flex flex-col gap-1.5">
            <Input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={seed?.mode === "create" ? 'Event title (e.g. "Study group Thu 2pm-3:30pm")' : "Event title"}
              className="h-10 text-sm font-medium"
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
                      {quickSuggestion.allDay ? " · All day" : ` · ${quickSuggestion.startTime}–${quickSuggestion.endTime}`}
                    </span>
                  </span>
                </button>
                <button
                  type="button"
                  className="text-[11px] font-medium text-primary hover:underline"
                  onClick={applyQuickAdd}
                >
                  Apply
                </button>
                <button
                  type="button"
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() => setQuickDismissed(true)}
                  aria-label="Dismiss suggestion"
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
                All day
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
              <span className="text-xs text-muted-foreground">Starts</span>
              <input
                type="date"
                className="cal-native-input w-full"
                aria-label="Start date"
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
                  aria-label="Start time"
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
              <span className="text-xs text-muted-foreground">Ends</span>
              <input
                type="date"
                className="cal-native-input w-full"
                aria-label="End date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                required
              />
              {!allDay && (
                <input
                  type="time"
                  className="cal-native-input w-[112px]"
                  aria-label="End time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                />
              )}
            </div>
          </div>

          {/* Calendar & Status */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Calendar</Label>
              <Select value={calendarId} onValueChange={setCalendarId}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue placeholder="Choose calendar" />
                </SelectTrigger>
                <SelectContent>
                  {calendars.map((c) => (
                    <SelectItem key={c.id} value={c.id} className="text-xs">
                      <span className="flex items-center gap-2">
                        <span className="size-2.5 rounded-full" style={{ background: c.color }} />
                        <span>{c.name}</span>
                      </span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label className="text-xs text-muted-foreground">Status</Label>
              <Select value={status} onValueChange={(v) => setStatus(v as CalendarEventStatus)}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="confirmed" className="text-xs">Confirmed</SelectItem>
                  <SelectItem value="tentative" className="text-xs">Tentative</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Optional color override swatches */}
          <div className="flex items-center justify-between gap-2">
            <Label className="text-xs text-muted-foreground">Color</Label>
            <div className="cal-swatches">
              <button
                type="button"
                className="cal-chip-btn"
                data-active={color === null}
                aria-pressed={color === null}
                onClick={() => setColor(null)}
                title={`Use calendar color (${selectedCal?.name ?? "default"})`}
              >
                Default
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
          </div>

          {/* Repeat preset + custom builder */}
          {!seed?.event?.isOverride && (
            <div className="flex flex-col gap-2">
              <div className="flex flex-col gap-1.5">
                <Label className="text-xs text-muted-foreground">Repeat</Label>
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
                  <SelectTrigger className="h-9 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none" className="text-xs">Does not repeat</SelectItem>
                    <SelectItem value="daily" className="text-xs">Daily</SelectItem>
                    <SelectItem value="weekdays" className="text-xs">Every weekday (Mon–Fri)</SelectItem>
                    <SelectItem value="weekly" className="text-xs">Weekly</SelectItem>
                    <SelectItem value="monthly" className="text-xs">Monthly</SelectItem>
                    <SelectItem value="yearly" className="text-xs">Yearly</SelectItem>
                    <SelectItem value="custom" className="text-xs">Custom…</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              {repeat.preset === "custom" && (
                <div className="flex flex-col gap-2.5 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-muted-foreground">Every</span>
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
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="DAILY" className="text-xs">{repeat.interval === 1 ? "day" : "days"}</SelectItem>
                        <SelectItem value="WEEKLY" className="text-xs">{repeat.interval === 1 ? "week" : "weeks"}</SelectItem>
                        <SelectItem value="MONTHLY" className="text-xs">{repeat.interval === 1 ? "month" : "months"}</SelectItem>
                        <SelectItem value="YEARLY" className="text-xs">{repeat.interval === 1 ? "year" : "years"}</SelectItem>
                      </SelectContent>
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
                            title={w.label}
                            aria-label={w.label}
                            aria-pressed={on}
                          >
                            {w.short}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">Ends</span>
                    <Select
                      value={repeat.endKind}
                      onValueChange={(v) => setRepeat((p) => ({ ...p, rawFallback: null, endKind: v as RepeatEndKind }))}
                    >
                      <SelectTrigger className="h-8 w-28 text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="never" className="text-xs">Never</SelectItem>
                        <SelectItem value="until" className="text-xs">On date</SelectItem>
                        <SelectItem value="count" className="text-xs">After</SelectItem>
                      </SelectContent>
                    </Select>
                    {repeat.endKind === "until" && (
                      <input
                        type="date"
                        className="cal-native-input !h-8"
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
                          className="cal-native-input !h-8 w-16 text-center"
                          value={repeat.count}
                          onChange={(e) => setRepeat((p) => ({ ...p, rawFallback: null, count: Math.max(1, Number(e.target.value) || 1) }))}
                        />
                        <span className="text-muted-foreground">times</span>
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Location & URL */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
            <Input
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder="Location"
              className="h-9 text-xs"
            />
            <Input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="URL (https://…)"
              className="h-9 text-xs"
            />
          </div>

          {/* Reminders */}
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <Label className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Bell className="size-3" />
                Reminders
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
                  <SelectTrigger className="h-7 w-36 text-[11px]">
                    <SelectValue placeholder="+ Add reminder" />
                  </SelectTrigger>
                  <SelectContent>
                    {availableReminders.map((p) => (
                      <SelectItem key={p.mins} value={String(p.mins)} className="text-xs">
                        {p.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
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
                    {formatReminderLabel(m)}
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => setReminders((prev) => prev.filter((x) => x !== m))}
                      aria-label={`Remove ${formatReminderLabel(m)} reminder`}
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
              <Label className="text-xs text-muted-foreground">Linked deck</Label>
              <Select
                value={linkedDeck ?? NONE_SENTINEL}
                onValueChange={(v) => setLinkedDeck(v === NONE_SENTINEL ? null : v)}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL} className="text-xs text-muted-foreground">None</SelectItem>
                  {decks.map((d) => (
                    <SelectItem key={d} value={d} className="text-xs">{d}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="flex flex-col gap-1">
              <Label className="text-xs text-muted-foreground">Linked note</Label>
              <Select
                value={linkedNoteId ?? NONE_SENTINEL}
                onValueChange={(v) => setLinkedNoteId(v === NONE_SENTINEL ? null : v)}
              >
                <SelectTrigger className="h-8 text-xs">
                  <SelectValue placeholder="None" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={NONE_SENTINEL} className="text-xs text-muted-foreground">None</SelectItem>
                  {notes.map((n) => (
                    <SelectItem key={n.id} value={n.id} className="text-xs">{n.title || "Untitled"}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {/* Description */}
          <Textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Notes or agenda…"
            rows={3}
            className="resize-y text-xs leading-relaxed"
          />

          {error && <p role="alert" className="text-xs text-destructive">{error}</p>}

          {/* Inline 3-option scope prompt for recurring saves/deletes */}
          {pendingAction && (
            <div className="pt-1">
              <p className="mb-2 text-xs font-semibold text-foreground">
                {pendingAction === "save" ? "Apply changes to…" : "Delete…"}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ["this", "This event"],
                    ["following", "This and following"],
                    ["all", "All events"],
                  ] as const
                ).map(([scope, label]) => (
                  <Button
                    key={scope}
                    type="button"
                    size="sm"
                    variant={pendingAction === "delete" ? "destructive" : "secondary"}
                    className="h-8 text-xs"
                    disabled={busy}
                    onClick={() => void (pendingAction === "save" ? commitSave(scope) : commitDelete(scope))}
                  >
                    {label}
                  </Button>
                ))}
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-8 text-xs"
                  disabled={busy}
                  onClick={() => setPendingAction(null)}
                >
                  Back
                </Button>
              </div>
            </div>
          )}

          <DialogFooter className="flex flex-row flex-wrap items-center justify-between gap-2 pt-1 sm:justify-between">
            <div className="flex items-center gap-1">
              {seed?.mode === "edit" && seed.event && onDelete && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={busy}
                  onClick={() => {
                    if (isRecurringEdit) setPendingAction("delete");
                    else void commitDelete("all");
                  }}
                >
                  <Trash2 className="size-3.5" />
                  Delete
                </Button>
              )}
              {seed?.mode === "edit" && onDuplicate && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 gap-1.5 px-2.5 text-xs text-muted-foreground"
                  disabled={busy}
                  onClick={() => void handleDuplicate()}
                >
                  <Copy className="size-3.5" />
                  Duplicate
                </Button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="ghost" size="sm" className="h-8 text-xs" onClick={onClose} disabled={busy}>
                Cancel
              </Button>
              <Button type="submit" size="sm" className="h-8 text-xs" disabled={busy}>
                {busy ? "Saving…" : "Save"}
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
