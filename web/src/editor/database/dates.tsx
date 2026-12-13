import { navigate } from "@/lib/router";
import { fmtDate } from "@/lib/i18n";
import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { CalendarDays, ChevronLeft, ChevronRight, PanelLeft, Plus } from "lucide-react";
import { Choice, dayKey, dt, label, RowIcon, shift, useDb, type DatabaseRow, type CellValue } from "./shared";
import { dateValue } from "./cell";
import { Badges } from "./cards";
import type { DatabaseDate } from "../../../../src/core/database.ts";

const date = (key: string) => new Date(key.slice(0, 10) + "T12:00");
const distance = (a: string, b: string) => (Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000;
const monday = (key: string) => shift(key, -((date(key).getDay() + 6) % 7));
const monthStart = (key: string, n = 0) => dayKey(new Date(date(key).getFullYear(), date(key).getMonth() + n, 1));
const sequence = (n: number) => Array.from({ length: n }, (_, i) => i);
type Span = { row: DatabaseRow; start: string; end: string; value: DatabaseDate; last?: DatabaseDate };
function useDates() {
  const { db, view, result, edit, property } = useDb();
  const id = view.dateId ?? db.properties.find((p) => p.type === "date")?.id;
  const endId = view.layout === "timeline" ? view.endDateId : undefined;
  const spans: Span[] = [],
    missing: DatabaseRow[] = [];
  for (const row of result.rows) {
    const value = id && dateValue(row.props[id]);
    if (!value) {
      missing.push(row);
      continue;
    }
    const last = endId ? dateValue(row.props[endId]) : undefined;
    const start = value.start.slice(0, 10);
    const end = (endId ? last?.start : value.end)?.slice(0, 10) ?? start;
    spans.push({ row, start, end: end < start ? start : end, value, last });
  }
  function move(span: Span, left: number, right = left) {
    if (!id) return;
    const { row, value, last } = span;
    const start = shift(value.start, left);
    const end = shift((endId ? last?.start : value.end) ?? value.start, right);
    if (Date.parse(end) < Date.parse(start)) return;
    const props: Record<string, CellValue> = {};
    if (endId) {
      props[id] = { ...value, start, ...(value.end && { end: shift(value.end, left) }) };
      props[endId] = { ...last, start: end, ...(last?.end && { end: shift(last.end, right) }) };
    } else props[id] = { ...value, start, ...(value.end || left !== right ? { end } : {}) };
    edit(row, { props });
  }
  const addDate = (
    <button className="db-add" onClick={() => property()}>
      <Plus size={15} />
      {dt("addDate")}
    </button>
  );
  return { id, spans, missing, move, addDate };
}
function drag(row: DatabaseRow, readonly: boolean) {
  return {
    draggable: !readonly,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.setData("application/x-db-date", row.id);
      e.dataTransfer.effectAllowed = "move";
    },
  };
}

export function Calendar() {
  const { view, setView, title, create, open, readonly, setCell, db } = useDb();
  const { id, spans, missing, move, addDate } = useDates();
  const [at, setAt] = useState(dayKey());
  if (!id) return addDate;
  const week = view.calendar === "week";
  const today = dayKey();
  const first = monday(week ? at : monthStart(at));
  const weeks = week ? 1 : Math.ceil(distance(first, monthStart(at, 1)) / 7);
  const advance = (by: number) => setAt(week ? shift(at, 7 * by) : monthStart(at, by));
  const reschedule = (rowId: string, key: string) => {
    const span = spans.find((s) => s.row.id === rowId);
    if (span) move(span, distance(span.start, key));
    else {
      const row = missing.find((r) => r.id === rowId);
      if (row) setCell(row, db.properties.find((p) => p.id === id)!, { start: key });
    }
  };
  return (
    <div className="db-dates">
      <div className="db-line db-date-head">
        <strong className="db-grow">
          {fmtDate(date(week ? first : at), { month: "long", year: "numeric", ...(week ? { day: "numeric" } : {}) })}
        </strong>
        <Choice
          name={dt("scale")}
          options={["month", "week"] as const}
          value={view.calendar ?? "month"}
          change={(calendar) => setView({ calendar })}
        />
        <button className="db-agenda" onClick={() => navigate("/agenda?view=agenda")}>
          <CalendarDays size={15} />{dt("openAgenda")}
        </button>
        <button title={dt("previous")} onClick={() => advance(-1)}>
          <ChevronLeft size={17} />
        </button>
        <button onClick={() => setAt(today)}>{dt("today")}</button>
        <button title={dt("next")} onClick={() => advance(1)}>
          <ChevronRight size={17} />
        </button>
      </div>
      <div className="db-calendar">
        <div className="db-weekdays">
          {sequence(7).map((i) => (
            <span key={i}>{fmtDate(date(shift(first, i)), { weekday: "short" })}</span>
          ))}
        </div>
        {sequence(weeks).map((w) => {
          const start = shift(first, w * 7),
            end = shift(start, 6);
          const tracks: number[] = [];
          const events = spans
            .filter((s) => s.start <= end && s.end >= start)
            .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))
            .map((s) => {
              const left = Math.max(0, distance(start, s.start)),
                right = Math.min(6, distance(start, s.end));
              let i = tracks.findIndex((last) => last < left);
              if (i < 0) i = tracks.length;
              tracks[i] = right;
              return (
                <button
                  key={s.row.id}
                  data-event={s.row.id}
                  className="db-event"
                  data-left={s.start < start}
                  data-right={s.end > end}
                  style={{ gridColumn: left + 1 + " / " + (right + 2), gridRow: i + 2 }}
                  title={label(s.row, title)}
                  onClick={() => open(s.row.id)}
                  {...drag(s.row, readonly)}
                >
                  <span className="db-line"><RowIcon row={s.row} /><span className="truncate">{label(s.row, title)}</span></span>
                  <Badges row={s.row} calendarDate={id} />
                </button>
              );
            });
          return (
            <div
              key={start}
              className="db-week"
              style={{
                minHeight: week ? 320 : 112,
                gridTemplateRows: "var(--day-h,36px) repeat(" + Math.max(1, tracks.length) + ",var(--event-h)) 1fr",
              }}
              onDragOver={(e) => {
                if (!readonly && e.dataTransfer.types.includes("application/x-db-date")) e.preventDefault();
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData("application/x-db-date");
                if (!id || readonly) return;
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                reschedule(id, shift(start, Math.min(6, Math.max(0, Math.floor(((e.clientX - rect.left) * 7) / rect.width)))));
              }}
            >
              {sequence(7).map((i) => {
                const key = shift(start, i);
                return (
                  <div
                    key={key}
                    className="db-day"
                    data-day={key}
                    data-today={key === today}
                    data-out={!week && key.slice(0, 7) !== at.slice(0, 7)}
                    style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                  >
                    <span>{date(key).getDate()}</span>
                    {!readonly && (
                      <button title={dt("new") + " " + key} className="db-hover" onClick={() => create({ [id]: { start: key } })}>
                        <Plus size={14} />
                      </button>
                    )}
                  </div>
                );
              })}
              {events}
            </div>
          );
        })}
      </div>
      <details className="db-tray">
        <summary>
          {dt("noDate")} · {missing.length}
        </summary>
        {missing.map((r) => (
          <button {...drag(r, readonly)} key={r.id} onClick={() => open(r.id)}>
            {label(r, title)}
          </button>
        ))}
      </details>
    </div>
  );
}

const widths = { day: 94, week: 46, month: 24, quarter: 9, year: 3 };
export function Timeline() {
  const { view, setView, title, open, readonly } = useDb();
  const { id, spans, missing, move, addDate } = useDates();
  const scroller = useRef<HTMLDivElement>(null);
  const zoom = view.zoom ?? "week";
  const unit = widths[zoom],
    today = dayKey();
  const [dragging, setDrag] = useState<{ id: string; left: number; right: number }>();
  const rail = view.rail !== false;
  const extent = Math.ceil(1800 / unit);
  const offsets = spans.flatMap((s) => [distance(today, s.start), distance(today, s.end)]);
  const min = Math.max(-30000, Math.min(-extent, ...offsets) - Math.ceil(extent / 3));
  const max = Math.min(30000, Math.max(extent, ...offsets) + Math.ceil(extent / 3));
  const first = shift(today, min),
    width = (max - min + 1) * unit;
  const todayX = (0.5 - min) * unit;
  function center() {
    const el = scroller.current;
    if (el) {
      const railWidth = el.querySelector<HTMLElement>(".db-rail")?.offsetWidth ?? 0;
      el.scrollLeft = todayX - (el.clientWidth - railWidth) * 0.44;
    }
  }
  useLayoutEffect(center, [zoom, min, id, rail]);
  if (!id) return addDate;
  const labels = [];
  for (let i = 0; i <= max - min; ) {
    const key = shift(first, i);
    const month = zoom === "quarter" || zoom === "year";
    const week = zoom === "month";
    const next = month ? distance(key, monthStart(key, 1)) : week ? 7 : 1;
    const text = fmtDate(
      date(key),
      month ? { month: "short", year: "2-digit" } : week ? { month: "short", day: "numeric" } : { weekday: "short", day: "numeric" }
    );
    labels.push(
      <span key={i} style={{ width: unit * next }} data-active={today === key}>
        {text}
      </span>
    );
    i += next;
  }
  function begin(e: PointerEvent<HTMLDivElement>, span: Span) {
    if (readonly || e.button !== 0) return;
    e.preventDefault();
    const el = e.currentTarget,
      x = e.clientX;
    const handle = (e.target as HTMLElement).dataset.edge;
    const length = distance(span.start, span.end);
    let left = 0,
      right = 0,
      didMove = false;
    const scale = el.offsetWidth / el.getBoundingClientRect().width;
    el.setPointerCapture(e.pointerId);
    el.onpointermove = (event) => {
      const dx = (event.clientX - x) * scale;
      if (Math.abs(dx) > 3) didMove = true;
      const days = Math.round(dx / unit);
      left = handle === "right" ? 0 : handle === "left" ? Math.min(days, length) : days;
      right = handle === "left" ? 0 : handle === "right" ? Math.max(days, -length) : days;
      setDrag({ id: span.row.id, left, right });
    };
    el.onlostpointercapture = () => {
      el.onpointermove = null;
      el.onlostpointercapture = null;
      setDrag(undefined);
      if (!didMove) open(span.row.id);
      else if (left || right) move(span, left, right);
    };
    el.onpointercancel = () => {
      didMove = true;
      left = right = 0;
    };
  }
  return (
    <div className="db-dates">
      <div className="db-line db-date-head">
        <button title={dt("rail")} aria-pressed={rail} onClick={() => setView({ rail: !rail })}>
          <PanelLeft size={17} />
        </button>
        <strong className="db-grow">{fmtDate(date(today), { month: "long", year: "numeric" })}</strong>
        <Choice
          options={["day", "week", "month", "quarter", "year"] as const}
          name={dt("scale")}
          value={zoom}
          change={(zoom) => setView({ zoom })}
        />
        <button onClick={center}>{dt("today")}</button>
      </div>
      <div
        className="db-timeline"
        ref={scroller}
        data-rail={rail}
        style={{ "--unit": unit + "px", "--width": width + "px" } as React.CSSProperties}
      >
        <div className="db-chart">
          <div className="db-tick-row">
            {rail && <span className="db-rail">{title.name}</span>}
            <div className="db-ticks">{labels}</div>
          </div>
          <div className="db-today" style={{ left: "calc(var(--rail) + " + todayX + "px)" }} />
          {spans.map((s) => {
            const delta = dragging?.id === s.row.id ? dragging : undefined;
            const start = shift(s.start, delta?.left ?? 0),
              end = shift(s.end, delta?.right ?? 0);
            return (
              <div key={s.row.id} className="db-track">
                {rail && (
                  <button className="db-rail" onClick={() => open(s.row.id)}>
                    <span className="truncate">{label(s.row, title)}</span>
                  </button>
                )}
                <div className="db-bar-slot" style={{ left: "calc(var(--rail) + " + distance(first, start) * unit + "px)" }}>
                  <div
                    tabIndex={0}
                    role="button"
                    className="db-span"
                    data-bar={s.row.id}
                    aria-label={label(s.row, title)}
                    title={start + " – " + end}
                    style={{ width: Math.max(20, (1 + distance(start, end)) * unit) }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") open(s.row.id);
                    }}
                    onClick={() => readonly && open(s.row.id)}
                    onPointerDown={(e) => begin(e, s)}
                  >
                    <i data-edge="left" />
                    <span>{label(s.row, title)}</span>
                    <i data-edge="right" />
                  </div>
                  {delta ? (
                    <small>
                      {start} – {end}
                    </small>
                  ) : (
                    <Badges row={s.row} />
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <details className="db-tray">
        <summary>
          {dt("noDate")} · {missing.length}
        </summary>
        {missing.map((r) => (
          <button key={r.id} onClick={() => open(r.id)}>
            {label(r, title)}
          </button>
        ))}
      </details>
    </div>
  );
}
