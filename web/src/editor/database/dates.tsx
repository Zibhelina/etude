import { navigate } from "@/lib/router";
import { currentLocale, fmtDate } from "@/lib/i18n";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
} from "react";
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, PanelLeft, Plus, Unlink, X } from "lucide-react";
import {
  editRow,
  TIMELINE_ZOOMS,
  type DatabaseDate,
  type TimelineZoom,
} from "../../../../src/core/database.ts";
import {
  buildSubitemTree,
  dependencyEdges,
  linkDependency,
  shiftDependentDates,
  unlinkDependency,
  type DependencyEdge,
} from "../../../../src/core/database-structure.ts";
import {
  Choice,
  dayKey,
  dt,
  label,
  RowIcon,
  shift,
  tone,
  useDb,
  type DatabaseProperty,
  type DatabaseRow,
  type CellValue,
} from "./shared";
import { dateValue } from "./cell";
import { Badges } from "./cards";
import { calculation } from "./calculation";
import { followPointer } from "./pointer-drag";
import { timelineLabels } from "./timeline-labels";

const date = (key: string) => new Date(key.slice(0, 10) + "T12:00");
const distance = (a: string, b: string) => (Date.parse(b.slice(0, 10)) - Date.parse(a.slice(0, 10))) / 86400000;
const weekStart = (key: string, startDay: 0 | 1) => {
  const wd = date(key).getDay();
  return shift(key, startDay === 0 ? -wd : -((wd + 6) % 7));
};
const monthStart = (key: string, n = 0) => dayKey(new Date(date(key).getFullYear(), date(key).getMonth() + n, 1));
const sequence = (n: number) => Array.from({ length: n }, (_, i) => i);
const isTimestampProp = (p?: DatabaseProperty) => p?.type === "created_time" || p?.type === "last_edited_time";

function readPropDate(row: DatabaseRow, prop: DatabaseProperty | undefined): DatabaseDate | undefined {
  if (!prop) return undefined;
  if (prop.type === "created_time") {
    const parsed = new Date(row.created);
    return Number.isFinite(parsed.getTime()) ? { start: dayKey(parsed) } : undefined;
  }
  if (prop.type === "last_edited_time") {
    const parsed = new Date(row.updated);
    return Number.isFinite(parsed.getTime()) ? { start: dayKey(parsed) } : undefined;
  }
  return dateValue(row.props[prop.id]);
}

type Span = {
  row: DatabaseRow;
  start: string;
  end: string;
  value: DatabaseDate;
  last?: DatabaseDate;
  immutableDate: boolean;
};

function useDates() {
  const { db, view, result, mutate, property } = useDb();
  const dateProp =
    (view.dateId ? db.properties.find((p) => p.id === view.dateId) : undefined) ??
    db.properties.find((p) => p.type === "date") ??
    db.properties.find((p) => p.type === "created_time" || p.type === "last_edited_time");
  const id = dateProp?.id;
  const endProp = view.layout === "timeline" && view.endDateId
    ? db.properties.find((p) => p.id === view.endDateId)
    : undefined;
  const endId = endProp?.id;
  const immutableDate = isTimestampProp(dateProp) || isTimestampProp(endProp);

  const rows = result.rows;
  const { spans, missing } = useMemo(() => {
    const spans: Span[] = [];
    const missing: DatabaseRow[] = [];
    for (const row of rows) {
      const value = readPropDate(row, dateProp);
      if (!value) {
        missing.push(row);
        continue;
      }
      const last = endProp ? readPropDate(row, endProp) : undefined;
      const start = value.start.slice(0, 10);
      const end = (endId ? last?.start : value.end)?.slice(0, 10) ?? start;
      spans.push({ row, start, end: end < start ? start : end, value, last, immutableDate });
    }
    return { spans, missing };
  }, [rows, dateProp, endProp, endId, immutableDate]);

  function move(span: Span, left: number, right = left) {
    if (!id || span.immutableDate) return;
    const { row, value, last } = span;
    const start = shift(value.start, left);
    const end = shift((endId ? last?.start : value.end) ?? value.start, right);
    if (Date.parse(end) < Date.parse(start)) return;
    const props: Record<string, CellValue> = {};
    if (endId) {
      props[id] = { ...value, start, ...(value.end && { end: shift(value.end, left) }) };
      props[endId] = { ...last, start: end, ...(last?.end && { end: shift(last.end, right) }) };
    } else {
      props[id] = { ...value, start, ...(value.end || left !== right ? { end } : {}) };
    }
    mutate((d, { actor }) => {
      const beforeRow = d.rows.find((r) => r.id === row.id);
      const updated = editRow(d, row.id, { props }, actor);
      const finalDoc = !d.dependencies?.enabled || d.dependencies.shiftMode === "no_shift"
        ? updated
        : shiftDependentDates(
            updated,
            row.id,
            { start: span.start, end: span.end },
            { start: start.slice(0, 10), end: end.slice(0, 10) },
            id,
            endId
          );
      const editedRows: { rowId: string; changedProps: string[]; beforeRow?: DatabaseRow }[] = [
        { rowId: row.id, changedProps: Object.keys(props), beforeRow },
      ];
      if (finalDoc !== updated) {
        const beforeById = new Map(d.rows.map((r) => [r.id, r]));
        const changedDateIds = endId ? [id, endId] : [id];
        for (const after of finalDoc.rows) {
          if (after.id === row.id) continue;
          const prev = beforeById.get(after.id);
          if (prev && (prev.props[id] !== after.props[id] || (endId && prev.props[endId] !== after.props[endId]))) {
            editedRows.push({ rowId: after.id, changedProps: changedDateIds, beforeRow: prev });
          }
        }
      }
      return { doc: finalDoc, editedRows };
    });
  }

  const addDate = (
    <button className="db-add" onClick={() => property()}>
      <Plus size={15} />
      {dt("addDate")}
    </button>
  );
  return { id, endId, immutableDate, spans, missing, move, addDate };
}

function drag(row: DatabaseRow, disabled: boolean) {
  return {
    draggable: !disabled,
    onDragStart: (e: React.DragEvent) => {
      if (disabled) return;
      e.dataTransfer.setData("application/x-db-date", row.id);
      e.dataTransfer.effectAllowed = "move";
    },
  };
}

export function Calendar() {
  const { view, setView, title, create, open, readonly, setCell, db, result } = useDb();
  const titleProp = db.properties.find((p) => p.type === "title") ?? title;
  const { id, immutableDate, spans, missing, move, addDate } = useDates();
  const [at, setAt] = useState(dayKey());
  if (!id) return addDate;

  const week = view.calendar === "week";
  const showWeekends = view.showWeekends !== false;
  const startDay: 0 | 1 = showWeekends ? (view.startDayOfWeek ?? 1) : 1;
  const cols = showWeekends ? 7 : 5;
  const today = dayKey();
  const first = weekStart(week ? at : monthStart(at), startDay);
  const weeks = week ? 1 : Math.ceil(distance(first, monthStart(at, 1)) / 7);
  const advance = (by: number) => setAt(week ? shift(at, 7 * by) : monthStart(at, by));
  const dragDisabled = readonly || immutableDate;

  const reschedule = (rowId: string, key: string) => {
    if (dragDisabled) return;
    const span = spans.find((s) => s.row.id === rowId);
    if (span) move(span, distance(span.start, key));
    else {
      const row = missing.find((r) => r.id === rowId);
      const targetProp = db.properties.find((p) => p.id === id);
      if (row && targetProp) setCell(row, targetProp, { start: key });
    }
  };

  const colGridStyle = !showWeekends ? ({ gridTemplateColumns: "repeat(5, minmax(0, 1fr))" } as CSSProperties) : undefined;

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
          <CalendarDays size={15} />
          {dt("openAgenda")}
        </button>
        <div className="db-line" style={{ flexWrap: "nowrap", gap: 2 }}>
          <button title={dt("previous")} onClick={() => advance(-1)}>
            <ChevronLeft size={17} />
          </button>
          <button onClick={() => setAt(today)}>{dt("today")}</button>
          <button title={dt("next")} onClick={() => advance(1)}>
            <ChevronRight size={17} />
          </button>
        </div>
      </div>
      <div className="db-calendar" data-weekends={showWeekends ? "true" : "false"}>
        <div className="db-weekdays" data-weekends={showWeekends ? "true" : "false"} style={colGridStyle}>
          {sequence(cols).map((i) => (
            <span key={i}>{fmtDate(date(shift(first, i)), { weekday: "short" })}</span>
          ))}
        </div>
        {sequence(weeks).map((w) => {
          const start = shift(first, w * 7);
          const end = shift(start, cols - 1);
          const tracks: number[] = [];
          const events = spans
            .filter((s) => s.start <= end && s.end >= start)
            .sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end))
            .map((s) => {
              const left = Math.max(0, distance(start, s.start));
              const right = Math.min(cols - 1, distance(start, s.end));
              let i = tracks.findIndex((last) => last < left);
              if (i < 0) i = tracks.length;
              tracks[i] = right;
              const rowColor = result.rowColors?.[s.row.id];
              return (
                <button
                  key={s.row.id}
                  data-event={s.row.id}
                  className={"db-event" + (rowColor ? " db-row-tinted" : "")}
                  data-left={s.start < start}
                  data-right={s.end > end}
                  style={
                    {
                      gridColumn: left + 1 + " / " + (right + 2),
                      gridRow: i + 2,
                      ...(rowColor
                        ? {
                            "--row-tint": tone(rowColor),
                            background: "color-mix(in oklab, var(--row-tint) var(--db-card-tint-mix, 10%), var(--card))",
                          }
                        : {}),
                    } as CSSProperties
                  }
                  title={label(s.row, titleProp)}
                  onClick={() => open(s.row.id)}
                  {...drag(s.row, dragDisabled)}
                >
                  <span className="db-line">
                    <RowIcon row={s.row} />
                    <span className="truncate">{label(s.row, titleProp)}</span>
                  </span>
                  <Badges row={s.row} calendarDate={id} />
                </button>
              );
            });
          return (
            <div
              key={start}
              className="db-week"
              data-weekends={showWeekends ? "true" : "false"}
              style={{
                ...colGridStyle,
                minHeight: week ? 320 : 112,
                gridTemplateRows: "var(--day-h,36px) repeat(" + Math.max(1, tracks.length) + ",var(--event-h)) 1fr",
              }}
              onDragOver={(e) => {
                if (!dragDisabled && e.dataTransfer.types.includes("application/x-db-date")) e.preventDefault();
              }}
              onDrop={(e) => {
                const draggedId = e.dataTransfer.getData("application/x-db-date");
                if (!draggedId || dragDisabled) return;
                e.preventDefault();
                const rect = e.currentTarget.getBoundingClientRect();
                const col = Math.min(cols - 1, Math.max(0, Math.floor(((e.clientX - rect.left) * cols) / rect.width)));
                reschedule(draggedId, shift(start, col));
              }}
            >
              {sequence(cols).map((i) => {
                const key = shift(start, i);
                const wd = date(key).getDay();
                const weekend = wd === 0 || wd === 6;
                return (
                  <div
                    key={key}
                    className="db-day"
                    data-day={key}
                    data-today={key === today}
                    data-weekend={weekend ? "true" : undefined}
                    data-out={!week && key.slice(0, 7) !== at.slice(0, 7)}
                    style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                  >
                    <span>{date(key).getDate()}</span>
                    {!readonly && !immutableDate && (
                      <button
                        title={dt("new") + " " + key}
                        className="db-hover"
                        onClick={() => create({ [id]: { start: key } })}
                      >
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
          <button {...drag(r, dragDisabled)} key={r.id} onClick={() => open(r.id)}>
            {label(r, titleProp)}
          </button>
        ))}
      </details>
    </div>
  );
}

const widths: Record<TimelineZoom, number> = {
  hours: 240,
  day: 94,
  week: 46,
  bi_week: 32,
  month: 24,
  quarter: 9,
  year: 3,
  "5_years": 1.2,
};

const TRACK_H = 54;
const LABEL_OVERSCAN = 1200;
const LABEL_CHUNK = 600;

function tickText(day: string, zoom: TimelineZoom): string {
  const d = date(day);
  if (zoom === "5_years") return `Q${Math.floor(d.getMonth() / 3) + 1} '${String(d.getFullYear()).slice(-2)}`;
  if (zoom === "quarter" || zoom === "year") return fmtDate(d, { month: "short", year: "2-digit" });
  if (zoom === "month" || zoom === "bi_week") return fmtDate(d, { month: "short", day: "numeric" });
  return fmtDate(d, { weekday: "short", day: "numeric" });
}

type Point = [number, number];

function roundedOrthogonalPath(pts: Point[], radius = 6): string {
  if (pts.length < 2) return "";
  const parts: string[] = [`M ${pts[0][0]} ${pts[0][1]}`];
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1];
    const curr = pts[i];
    const next = pts[i + 1];
    const dx1 = curr[0] - prev[0];
    const dy1 = curr[1] - prev[1];
    const dx2 = next[0] - curr[0];
    const dy2 = next[1] - curr[1];
    const len1 = Math.hypot(dx1, dy1);
    const len2 = Math.hypot(dx2, dy2);
    if (len1 < 0.5 || len2 < 0.5) continue;
    const r = Math.min(radius, len1 / 2, len2 / 2);
    const ax = curr[0] - (dx1 / len1) * r;
    const ay = curr[1] - (dy1 / len1) * r;
    const bx = curr[0] + (dx2 / len2) * r;
    const by = curr[1] + (dy2 / len2) * r;
    parts.push(`L ${ax} ${ay} Q ${curr[0]} ${curr[1]} ${bx} ${by}`);
  }
  const last = pts[pts.length - 1];
  parts.push(`L ${last[0]} ${last[1]}`);
  return parts.join(" ");
}

function buildDependencyPath(x1: number, y1: number, x2: number, y2: number): { d: string; mid: Point } {
  const tip = x2 - 6;
  if (Math.abs(y1 - y2) < 1 && x2 >= x1 + 14) {
    return { d: `M ${x1} ${y1} L ${tip} ${y2}`, mid: [(x1 + tip) / 2, y1] };
  }
  if (x2 >= x1 + 22) {
    const midX = x1 + Math.min(20, (x2 - x1) / 2);
    const pts: Point[] = [
      [x1, y1],
      [midX, y1],
      [midX, y2],
      [tip, y2],
    ];
    return { d: roundedOrthogonalPath(pts, 6), mid: [midX, (y1 + y2) / 2] };
  }
  // S-detour routed along the inter-row channel so arrows never slice across bar text.
  const stub = 14;
  const detourY = Math.abs(y1 - y2) < 1 ? y1 + TRACK_H * 0.45 : (y1 + y2) / 2;
  const pts: Point[] = [
    [x1, y1],
    [x1 + stub, y1],
    [x1 + stub, detourY],
    [x2 - stub, detourY],
    [x2 - stub, y2],
    [tip, y2],
  ];
  return { d: roundedOrthogonalPath(pts, 6), mid: [(x1 + x2) / 2, detourY] };
}

type LinkDrag = {
  fromRowId: string;
  port: "left" | "right";
  startX: number;
  startY: number;
  curX: number;
  curY: number;
};

type ActiveEdge = {
  edge: DependencyEdge;
  x: number;
  y: number;
};

export function Timeline() {
  const { db, view, setView, title, open, readonly, result, update } = useDb();
  const titleProp = db.properties.find((p) => p.type === "title") ?? title;
  const { id, endId, spans, missing, move, addDate } = useDates();
  const scroller = useRef<HTMLDivElement>(null);
  const stopDrag = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopDrag.current?.(), []);
  const tracksBody = useRef<HTMLDivElement>(null);
  const zoom: TimelineZoom = view.zoom && view.zoom in widths ? view.zoom : "week";
  const unit = widths[zoom];
  const today = dayKey();
  const [dragging, setDrag] = useState<{ id: string; left: number; right: number }>();
  const [expanded, setExpanded] = useState<string[]>([]);
  const [viewport, setViewport] = useState<{ scrollLeft: number; viewWidth: number }>({ scrollLeft: 0, viewWidth: 0 });
  const [linkDrag, setLinkDrag] = useState<LinkDrag | null>(null);
  const [activeEdge, setActiveEdge] = useState<ActiveEdge | null>(null);
  const rail = view.rail !== false;

  const expandedSet = useMemo(() => new Set(expanded), [expanded]);
  const toggleExpand = (rowId: string) =>
    setExpanded((cur) => (cur.includes(rowId) ? cur.filter((x) => x !== rowId) : [...cur, rowId]));

  const subMode: "nested" | "flattened" | "hidden" | "disabled" = db.subitems?.enabled
    ? view.subtasks?.mode ?? "nested"
    : "disabled";

  const orderedTracks = useMemo(() => {
    const byId = new Map(spans.map((s) => [s.row.id, s]));
    if (subMode === "disabled" || subMode === "flattened") {
      return spans.map((span) => ({
        span,
        depth: 0,
        hasChildren: false,
        childCount: 0,
        expanded: false,
      }));
    }
    const nodes = buildSubitemTree(
      db,
      spans.map((s) => s.row),
      subMode,
      expandedSet
    );
    return nodes.flatMap((node) => {
      const span = byId.get(node.row.id);
      return span
        ? [
            {
              span,
              depth: node.depth,
              hasChildren: node.hasChildren,
              childCount: node.childCount,
              expanded: node.expanded,
            },
          ]
        : [];
    });
  }, [db, spans, subMode, expandedSet]);

  const extent = Math.ceil(1800 / unit);
  const [min, max] = useMemo(() => {
    let low = -extent;
    let high = extent;
    for (const s of spans) {
      low = Math.min(low, distance(today, s.start));
      high = Math.max(high, distance(today, s.end));
    }
    return [Math.max(-30000, low - Math.ceil(extent / 3)), Math.min(30000, high + Math.ceil(extent / 3))];
  }, [spans, today, extent]);
  const first = shift(today, min);
  const width = (max - min + 1) * unit;
  const todayX = (0.5 - min) * unit;

  const center = () => {
    const el = scroller.current;
    if (!el) return;
    const railWidth = el.querySelector<HTMLElement>(".db-rail")?.offsetWidth ?? 0;
    el.scrollLeft = todayX - (el.clientWidth - railWidth) * 0.44;
  };

  const measure = () => {
    const el = scroller.current;
    if (!el) return;
    const railWidth = el.querySelector<HTMLElement>(".db-rail")?.offsetWidth ?? 0;
    const scrollLeft = Math.round(el.scrollLeft);
    const viewWidth = Math.max(0, Math.round(el.clientWidth - railWidth));
    setViewport((prev) =>
      Math.abs(prev.scrollLeft - scrollLeft) < 2 && Math.abs(prev.viewWidth - viewWidth) < 2
        ? prev
        : { scrollLeft, viewWidth }
    );
  };

  // Only auto-center on initial mount / zoom / dateId / rail toggle;
  // when dragging a bar expands `min`, preserve the user's exact viewport date.
  const prevLayout = useRef<{ mounted: boolean; zoom: TimelineZoom; id?: string; rail: boolean; min: number }>({
    mounted: false,
    zoom,
    id,
    rail,
    min,
  });

  useLayoutEffect(() => {
    const el = scroller.current;
    const prev = prevLayout.current;
    if (!prev.mounted || prev.zoom !== zoom || prev.id !== id || prev.rail !== rail) {
      center();
    } else if (el && prev.min !== min) {
      el.scrollLeft += (prev.min - min) * unit;
    }
    prevLayout.current = { mounted: true, zoom, id, rail, min };
    // Labels are built around the measured position, so read it before the new layout is painted.
    measure();
  }, [zoom, min, id, rail, unit]);

  // Coalesce passive scroll & resize reads in rAF for off-screen bar jump arrows.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const sync = () => {
      raf = 0;
      measure();
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(sync);
    };
    sync();
    el.addEventListener("scroll", schedule, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(schedule) : null;
    ro?.observe(el);
    return () => {
      el.removeEventListener("scroll", schedule);
      ro?.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [id, rail, zoom]);

  const edges = useMemo(() => {
    if (!db.dependencies?.enabled || !id) return [];
    return dependencyEdges(
      db,
      orderedTracks.map((t) => t.span.row),
      id,
      endId
    );
  }, [db, orderedTracks, id, endId]);

  // Before the first measurement the chart is about to be centered on today.
  const windowStart = viewport.viewWidth > 0 ? viewport.scrollLeft : todayX - LABEL_OVERSCAN;
  const chunk = Math.floor(windowStart / LABEL_CHUNK) * LABEL_CHUNK;
  const span = Math.max(viewport.viewWidth, LABEL_OVERSCAN * 2) + LABEL_CHUNK;
  const labels = useMemo(() => {
    const shown = timelineLabels(first, max - min + 1, zoom, (chunk - LABEL_OVERSCAN) / unit, (chunk + span + LABEL_OVERSCAN) / unit);
    return (
      <>
        {shown.before > 0 && <div aria-hidden style={{ flex: "none", width: shown.before * unit }} />}
        {shown.labels.flatMap(({ offset, day, days }) => {
          const active = today === day;
          if (zoom !== "hours") {
            return (
              <span key={offset} style={{ width: unit * days }} data-active={active}>
                {tickText(day, zoom)}
              </span>
            );
          }
          return ["00:00", "06:00", "12:00", "18:00"].map((hour) => (
            <span key={offset + ":" + hour} style={{ width: unit / 4 }} data-active={active && hour === "00:00"}>
              {hour === "00:00" ? tickText(day, zoom) : hour}
            </span>
          ));
        })}
        {shown.after > 0 && <div aria-hidden style={{ flex: "none", width: shown.after * unit }} />}
      </>
    );
  }, [first, max, min, zoom, unit, chunk, span, today, currentLocale()]);

  if (!id) return addDate;

  function begin(e: PointerEvent<HTMLDivElement>, span: Span) {
    if (readonly || span.immutableDate || e.button !== 0) return;
    if ((e.target as HTMLElement).closest(".db-dep-port")) return;
    e.preventDefault();
    const el = e.currentTarget;
    const x = e.clientX;
    const handle = (e.target as HTMLElement).dataset.edge;
    const length = distance(span.start, span.end);
    const scale = el.offsetWidth / el.getBoundingClientRect().width || 1;
    const shiftBy = (px: number) => {
      const days = Math.round((px * scale) / unit);
      return {
        left: handle === "right" ? 0 : handle === "left" ? Math.min(days, length) : days,
        right: handle === "left" ? 0 : handle === "right" ? Math.max(days, -length) : days,
      };
    };
    el.setPointerCapture(e.pointerId);
    stopDrag.current?.();
    stopDrag.current = followPointer(
      el,
      e,
      (spot) => {
        const { left, right } = shiftBy(spot.x - x);
        setDrag((prev) =>
          prev?.id === span.row.id && prev.left === left && prev.right === right ? prev : { id: span.row.id, left, right }
        );
      },
      (spot) => {
        setDrag(undefined);
        if (!spot) return;
        if (spot.reach * scale <= 3) return open(span.row.id);
        const { left, right } = shiftBy(spot.x - x);
        if (left || right) move(span, left, right);
      }
    );
  }

  function beginLink(e: PointerEvent<HTMLElement>, rowId: string, port: "left" | "right", startX: number, startY: number) {
    if (readonly || !db.dependencies?.enabled || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const btn = e.currentTarget;
    const body = tracksBody.current;
    if (!body) return;
    const railWidth = scroller.current?.querySelector<HTMLElement>(".db-rail")?.offsetWidth ?? 0;
    // A zoomed pane reports pointer positions in screen pixels, while the chart draws in its own.
    const toLocal = (clientX: number, clientY: number): Point => {
      const rect = body.getBoundingClientRect();
      const scale = body.offsetWidth / rect.width || 1;
      return [(clientX - rect.left) * scale - railWidth, (clientY - rect.top) * scale];
    };
    setLinkDrag({ fromRowId: rowId, port, startX, startY, curX: startX, curY: startY });
    btn.setPointerCapture(e.pointerId);
    stopDrag.current?.();
    stopDrag.current = followPointer(
      btn,
      e,
      (spot) => {
        const [curX, curY] = toLocal(spot.x, spot.y);
        setLinkDrag((prev) => (prev ? { ...prev, curX, curY } : null));
      },
      (spot) => {
        setLinkDrag(null);
        if (!spot) return;
        const hits = document.elementsFromPoint(spot.x, spot.y);
        const targetBar = hits.find((el) => el instanceof HTMLElement && el.dataset.bar) as HTMLElement | undefined;
        const targetId = targetBar?.dataset.bar;
        if (targetId && targetId !== rowId) {
          const blockingId = port === "right" ? rowId : targetId;
          const blockedById = port === "right" ? targetId : rowId;
          update((d) => linkDependency(d, blockingId, blockedById));
        }
      }
    );
  }

  const barGeometry = new Map<string, { left: number; right: number; width: number; y: number }>();
  const trackRows = orderedTracks.map((item, idx) => {
    const s = item.span;
    const delta = dragging?.id === s.row.id ? dragging : undefined;
    const start = shift(s.start, delta?.left ?? 0);
    const end = shift(s.end, delta?.right ?? 0);
    const leftPx = distance(first, start) * unit;
    const barW = Math.max(20, (1 + distance(start, end)) * unit);
    const y = (idx + 0.5) * TRACK_H;
    barGeometry.set(s.row.id, { left: leftPx, right: leftPx + barW, width: barW, y });
    return { ...item, start, end, delta, leftPx, barW, y };
  });

  const rowById = new Map(orderedTracks.map((t) => [t.span.row.id, t.span.row]));
  const activeFromRow = activeEdge ? rowById.get(activeEdge.edge.fromRowId) : undefined;
  const activeToRow = activeEdge ? rowById.get(activeEdge.edge.toRowId) : undefined;
  const activeCalcs = Object.entries(view.calculations ?? {}).filter(([, op]) => op && op !== "none");

  const scrollToBar = (barLeft: number, side: "left" | "right") => {
    const el = scroller.current;
    if (!el) return;
    const target = side === "left" ? Math.max(0, barLeft - 48) : Math.max(0, barLeft - viewport.viewWidth * 0.25);
    el.scrollTo({ left: target, behavior: "smooth" });
  };

  const visibleDay =
    viewport.viewWidth > 0
      ? shift(first, Math.max(0, Math.floor((viewport.scrollLeft + viewport.viewWidth * 0.44) / unit)))
      : today;

  return (
    <div className="db-dates">
      <div className="db-line db-date-head">
        <button title={dt("rail")} aria-pressed={rail} onClick={() => setView({ rail: !rail })}>
          <PanelLeft size={17} />
        </button>
        <strong className="db-grow">{fmtDate(date(visibleDay), { month: "long", year: "numeric" })}</strong>
        <Choice
          options={TIMELINE_ZOOMS}
          name={dt("scale")}
          value={zoom}
          change={(nextZoom) => setView({ zoom: nextZoom })}
        />
        <button onClick={center}>{dt("today")}</button>
      </div>
      <div
        className="db-timeline"
        ref={scroller}
        data-rail={rail}
        style={{ "--unit": unit + "px", "--width": width + "px" } as CSSProperties}
        onClick={() => activeEdge && setActiveEdge(null)}
      >
        <div className="db-chart">
          <div className="db-tick-row">
            {rail && <span className="db-rail">{titleProp.name}</span>}
            <div className="db-ticks">{labels}</div>
          </div>
          <div className="db-today" style={{ left: "calc(var(--rail) + " + todayX + "px)" }} />
          <div className="db-tracks-body" ref={tracksBody} style={{ position: "relative" }}>
            {db.dependencies?.enabled && (edges.length > 0 || linkDrag) && (
              <svg
                className="db-deps"
                width={width}
                height={Math.max(TRACK_H, trackRows.length * TRACK_H)}
                style={{
                  position: "absolute",
                  top: 0,
                  left: "var(--rail)",
                  pointerEvents: "none",
                }}
              >
                {edges.map((edge) => {
                  const from = barGeometry.get(edge.fromRowId);
                  const to = barGeometry.get(edge.toRowId);
                  if (!from || !to) return null;
                  const { d, mid } = buildDependencyPath(from.right, from.y, to.left, to.y);
                  const tip = to.left;
                  const ty = to.y;
                  return (
                    <g key={edge.fromRowId + ":" + edge.toRowId}>
                      <path
                        d={d}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={12}
                        style={{ pointerEvents: "stroke", cursor: "pointer" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveEdge({ edge, x: mid[0], y: mid[1] });
                        }}
                      />
                      <path
                        d={d}
                        fill="none"
                        className="db-dep-path"
                        data-conflict={edge.conflict ? "true" : undefined}
                        strokeWidth={1.5}
                      />
                      <polygon
                        className="db-dep-arrow"
                        data-conflict={edge.conflict ? "true" : undefined}
                        fill={edge.conflict ? "var(--db-dep-conflict)" : "var(--db-dep-line)"}
                        points={`${tip},${ty} ${tip - 7},${ty - 4} ${tip - 7},${ty + 4}`}
                      />
                    </g>
                  );
                })}
                {linkDrag && (
                  <path
                    d={`M ${linkDrag.startX} ${linkDrag.startY} L ${linkDrag.curX} ${linkDrag.curY}`}
                    fill="none"
                    className="db-dep-path db-dep-preview"
                    strokeWidth={1.5}
                    strokeDasharray="4 4"
                  />
                )}
              </svg>
            )}
            {activeEdge && activeFromRow && activeToRow && (
              <div
                className="db-ui db-pop db-dep-popover"
                style={{
                  position: "absolute",
                  left: `calc(var(--rail) + ${Math.max(12, activeEdge.x)}px)`,
                  top: Math.max(8, activeEdge.y + 8),
                  zIndex: 10,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="db-line">
                  <small className="db-grow truncate">
                    {label(activeFromRow, titleProp)} → {label(activeToRow, titleProp)}
                  </small>
                  <button type="button" title={dt("close")} onClick={() => setActiveEdge(null)}>
                    <X size={14} />
                  </button>
                </div>
                {!readonly && (
                  <button
                    type="button"
                    className="db-action db-danger"
                    onClick={() => {
                      update((d) => unlinkDependency(d, activeEdge.edge.fromRowId, activeEdge.edge.toRowId));
                      setActiveEdge(null);
                    }}
                  >
                    <Unlink size={14} />
                    {dt("removeDependency")}
                  </button>
                )}
              </div>
            )}
            {trackRows.map((item) => {
              const { span: s, depth, hasChildren, childCount, expanded: isExp, start, end, delta, leftPx, barW, y } = item;
              const rowColor = result.rowColors?.[s.row.id];
              const offLeft = viewport.viewWidth > 0 && leftPx + barW < viewport.scrollLeft + 6;
              const offRight = viewport.viewWidth > 0 && leftPx > viewport.scrollLeft + viewport.viewWidth - 6;

              return (
                <div
                  key={s.row.id}
                  className={"db-track" + (depth > 0 ? " db-sub-row" : "")}
                  style={depth > 0 ? ({ "--depth": depth } as CSSProperties) : undefined}
                >
                  {rail &&
                    (subMode === "nested" && hasChildren ? (
                      <div className="db-rail" style={depth > 0 ? ({ "--depth": depth } as CSSProperties) : undefined}>
                        <button
                          type="button"
                          className="db-sub-toggle"
                          aria-expanded={isExp}
                          aria-label={dt(isExp ? "collapseSubitems" : "expandSubitems")}
                          onClick={() => toggleExpand(s.row.id)}
                        >
                          {isExp ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </button>
                        <button type="button" className="db-rail-label db-grow" onClick={() => open(s.row.id)}>
                          <span className="truncate">{label(s.row, titleProp)}</span>
                        </button>
                        {!isExp && <span className="db-sub-count">{childCount}</span>}
                      </div>
                    ) : (
                      <button
                        className="db-rail"
                        style={depth > 0 ? ({ "--depth": depth } as CSSProperties) : undefined}
                        onClick={() => open(s.row.id)}
                      >
                        <span className="truncate">{label(s.row, titleProp)}</span>
                        {subMode === "hidden" && hasChildren && <span className="db-sub-count">{childCount}</span>}
                      </button>
                    ))}
                  {offLeft && (
                    <button
                      type="button"
                      className="db-jump-bar db-jump-left"
                      title={label(s.row, titleProp)}
                      aria-label={dt("jumpToBar") + " " + label(s.row, titleProp)}
                      style={{
                        position: "absolute",
                        top: "50%",
                        transform: "translateY(-50%)",
                        left: `calc(var(--rail) + ${viewport.scrollLeft + 8}px)`,
                      }}
                      onClick={() => scrollToBar(leftPx, "left")}
                    >
                      <ChevronLeft size={14} />
                    </button>
                  )}
                  {offRight && (
                    <button
                      type="button"
                      className="db-jump-bar db-jump-right"
                      title={label(s.row, titleProp)}
                      aria-label={dt("jumpToBar") + " " + label(s.row, titleProp)}
                      style={{
                        position: "absolute",
                        top: "50%",
                        transform: "translateY(-50%)",
                        left: `calc(var(--rail) + ${Math.max(8, viewport.scrollLeft + viewport.viewWidth - 48)}px)`,
                        right: "auto",
                      }}
                      onClick={() => scrollToBar(leftPx, "right")}
                    >
                      <ChevronRight size={14} />
                    </button>
                  )}
                  <div className="db-bar-slot" style={{ left: "calc(var(--rail) + " + leftPx + "px)" }}>
                    <div
                      tabIndex={0}
                      role="button"
                      className={"db-span" + (rowColor ? " db-row-tinted" : "")}
                      data-bar={s.row.id}
                      aria-label={label(s.row, titleProp)}
                      title={start + " – " + end}
                      style={
                        {
                          width: barW,
                          ...(rowColor
                            ? {
                                "--row-tint": tone(rowColor),
                                background: "color-mix(in oklab, var(--row-tint) 22%, var(--background))",
                                borderColor: "color-mix(in oklab, var(--row-tint) 38%, transparent)",
                              }
                            : {}),
                        } as CSSProperties
                      }
                      onKeyDown={(e) => {
                        if (e.key === "Enter") open(s.row.id);
                      }}
                      onClick={() => (readonly || s.immutableDate) && open(s.row.id)}
                      onPointerDown={(e) => begin(e, s)}
                    >
                      {db.dependencies?.enabled && !readonly && (
                        <span
                          className="db-dep-port"
                          data-side="left"
                          data-active={linkDrag?.fromRowId === s.row.id && linkDrag.port === "left" ? "true" : undefined}
                          title={dt("connectDependency")}
                          aria-label={dt("connectDependency")}
                          onPointerDown={(e) => beginLink(e, s.row.id, "left", leftPx, y)}
                        />
                      )}
                      {!s.immutableDate && <i data-edge="left" />}
                      <span>{label(s.row, titleProp)}</span>
                      {!s.immutableDate && <i data-edge="right" />}
                      {db.dependencies?.enabled && !readonly && (
                        <span
                          className="db-dep-port"
                          data-side="right"
                          data-active={linkDrag?.fromRowId === s.row.id && linkDrag.port === "right" ? "true" : undefined}
                          title={dt("connectDependency")}
                          aria-label={dt("connectDependency")}
                          onPointerDown={(e) => beginLink(e, s.row.id, "right", leftPx + barW, y)}
                        />
                      )}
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
          {rail && activeCalcs.length > 0 && (
            <div className="db-track db-timeline-foot">
              <div className="db-rail db-timeline-calcs">
                {activeCalcs.map(([propId, op]) => {
                  const prop = db.properties.find((x) => x.id === propId);
                  if (!prop) return null;
                  const val = op === "count_all" ? String(spans.length) : calculation(prop, result.calculations, op);
                  return (
                    <span key={propId} className="db-timeline-calc" title={prop.name + " · " + dt(op)}>
                      <small>{prop.name}</small>
                      <b>{val}</b>
                    </span>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
      <details className="db-tray">
        <summary>
          {dt("noDate")} · {missing.length}
        </summary>
        {missing.map((r) => (
          <button key={r.id} onClick={() => open(r.id)}>
            {label(r, titleProp)}
          </button>
        ))}
      </details>
    </div>
  );
}
