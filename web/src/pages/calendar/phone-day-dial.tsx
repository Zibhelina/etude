import { useMemo, useRef } from "react";
import type { CalendarOccurrence } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { computeDialSegments, dialPolar, dialSectorPath, formatClock24, formatDurationCompact, type PhoneTimedEntry } from "./calendar-utils";

const DIAL_C = 138;
const DIAL_RIN = 94;
const DIAL_ROUT = 114;

const DIAL_TICKS = Array.from({ length: 60 }, (_, i) => {
  const deg = i * 6;
  const major = i % 5 === 0;
  const [x0, y0] = dialPolar(DIAL_C, DIAL_C, deg, 126);
  const [x1, y1] = dialPolar(DIAL_C, DIAL_C, deg, major ? 120 : 123);
  return { i, major, x0, y0, x1, y1 };
});

export function PhoneDayDial({
  timed,
  doneKeys,
  selectedKey,
  onSelectKey,
  onOpenEvent,
}: {
  timed: PhoneTimedEntry[];
  doneKeys: ReadonlySet<string>;
  selectedKey: string | null;
  onSelectKey: (key: string | null) => void;
  onOpenEvent: (ev: CalendarOccurrence, rect: DOMRect) => void;
}) {
  const { t } = useI18n();
  const svgRef = useRef<SVGSVGElement>(null);
  const scrubRef = useRef<{ id: number; x: number; y: number; moved: boolean } | null>(null);
  const segs = useMemo(() => computeDialSegments(timed, doneKeys), [timed, doneKeys]);
  const chosen = useMemo(() => segs.find((s) => s.key === selectedKey) ?? null, [segs, selectedKey]);
  const focus = chosen ?? segs.find((s) => s.isNext) ?? null;

  const totalM = useMemo(() => segs.reduce((sum, s) => sum + s.mins, 0), [segs]);
  const doneM = useMemo(() => segs.filter((s) => s.done).reduce((sum, s) => sum + s.mins, 0), [segs]);
  const pct = totalM ? Math.round((doneM / totalM) * 100) : 0;
  const nextSeg = segs.find((s) => !s.done);
  const shortNext = nextSeg
    ? nextSeg.entry.event.title.includes(":")
      ? nextSeg.entry.event.title.split(":")[1].trim()
      : nextSeg.entry.event.title.split(" ")[0]
    : t("calendar.dial.allDone");

  const segmentAt = (clientX: number, clientY: number) => {
    const box = svgRef.current?.getBoundingClientRect();
    if (!box) return null;
    const dx = clientX - (box.left + box.width / 2);
    const dy = clientY - (box.top + box.height / 2);
    const deg = ((Math.atan2(dy, dx) * 180) / Math.PI + 450) % 360;
    return segs.find((seg) => deg >= seg.a0 - 1.3 && deg <= seg.a1 + 1.3) ?? null;
  };
  const onScrubStart = (e: React.PointerEvent<SVGPathElement>) => {
    scrubRef.current = { id: e.pointerId, x: e.clientX, y: e.clientY, moved: false };
  };
  const onScrubMove = (e: React.PointerEvent<SVGPathElement>) => {
    const scrub = scrubRef.current;
    if (!scrub || scrub.id !== e.pointerId) return;
    if (!scrub.moved) {
      if (Math.hypot(e.clientX - scrub.x, e.clientY - scrub.y) < 7) return;
      scrub.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    const hit = segmentAt(e.clientX, e.clientY);
    if (hit && hit.key !== selectedKey) {
      haptic("selection");
      onSelectKey(hit.key);
    }
  };

  const pip = focus ? dialPolar(DIAL_C, DIAL_C, focus.mid, DIAL_RIN - 9) : null;

  return (
    <section
      className={cn("cal-p-dial", chosen && "has-selection")}
      aria-label={t("calendar.mode.dial.name")}
      data-phone-day-dial="q1"
    >
      <svg
        ref={svgRef}
        className="cal-p-dial-face"
        width={276}
        height={276}
        viewBox="0 0 276 276"
        role="group"
        aria-label={t("calendar.dial.ring")}
      >
        {DIAL_TICKS.map((tk) => (
          <line
            key={tk.i}
            x1={tk.x0.toFixed(1)}
            y1={tk.y0.toFixed(1)}
            x2={tk.x1.toFixed(1)}
            y2={tk.y1.toFixed(1)}
            stroke="currentColor"
            opacity={tk.major ? 0.22 : 0.08}
            strokeWidth={1}
          />
        ))}
        {!segs.length && (
          <circle
            cx={DIAL_C}
            cy={DIAL_C}
            r={(DIAL_RIN + DIAL_ROUT) / 2}
            fill="none"
            stroke="var(--cal-q1-slot-stroke)"
            strokeWidth={DIAL_ROUT - DIAL_RIN}
          />
        )}
        {segs.map((seg) => {
          const isSel = selectedKey === seg.key;
          const d = dialSectorPath(DIAL_C, DIAL_C, DIAL_RIN, DIAL_ROUT, seg.a0, seg.a1);
          const fill = seg.done
            ? "var(--cal-mono-ink)"
            : isSel || seg.isNext
              ? "var(--cal-q1-slot-next)"
              : "var(--cal-q1-slot)";
          const stroke = seg.done
            ? "none"
            : isSel || seg.isNext
              ? "var(--cal-q1-slot-next-stroke)"
              : "var(--cal-q1-slot-stroke)";
          const rangeText = seg.entry.isMoment
            ? formatClock24(seg.entry.startMin)
            : `${formatClock24(seg.entry.startMin)} – ${formatClock24(seg.entry.endMin)}`;
          return (
            <path
              key={seg.key}
              className="cal-p-dial-slice"
              d={d}
              fill={fill}
              fillRule="evenodd"
              stroke={stroke}
              strokeWidth={1}
              role="button"
              tabIndex={0}
              aria-pressed={isSel}
              aria-label={`${seg.entry.event.title}, ${rangeText}${seg.done ? `, ${t("calendar.event.completed")}` : ""}`}
              data-no-swipe=""
              onPointerDown={onScrubStart}
              onPointerMove={onScrubMove}
              onPointerCancel={() => { scrubRef.current = null; }}
              onClick={() => {
                const scrubbed = scrubRef.current?.moved;
                scrubRef.current = null;
                if (scrubbed) return;
                haptic("selection");
                onSelectKey(isSel ? null : seg.key);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  onSelectKey(isSel ? null : seg.key);
                }
              }}
            />
          );
        })}
        {pip && <circle cx={pip[0].toFixed(1)} cy={pip[1].toFixed(1)} r={2.7} fill="var(--cal-mono-ink)" />}
      </svg>

      <div className="cal-p-dial-center" aria-live="polite">
        {chosen ? (
          <>
            <button
              type="button"
              className="cal-p-dial-reset"
              title={t("calendar.dial.back")}
              onClick={() => {
                haptic("light");
                onSelectKey(null);
              }}
            >
              <time className="cal-tabular">
                {chosen.entry.isMoment
                  ? formatClock24(chosen.entry.startMin)
                  : `${formatClock24(chosen.entry.startMin)} – ${formatClock24(chosen.entry.endMin)}`}
              </time>
              <b>{chosen.entry.event.title}</b>
              <span className="truncate">
                {chosen.done
                  ? `${t("calendar.event.completed")} · ${formatDurationCompact(chosen.mins)}`
                  : `${formatDurationCompact(chosen.mins)} · ${t("calendar.dial.share", { pct: chosen.pct })}`}
              </span>
            </button>
            <button
              type="button"
              className="cal-p-dial-details"
              onClick={(e) => {
                haptic("light");
                onOpenEvent(chosen.entry.event, e.currentTarget.getBoundingClientRect());
              }}
            >
              {t("calendar.dial.details")} ›
            </button>
          </>
        ) : !segs.length ? (
          <>
            <div className="cal-p-dial-kicker is-muted">{t("calendar.dial.open")}</div>
            <strong className="cal-tabular">0m</strong>
            <span className="cal-p-dial-sub">{t("calendar.dial.openHint")}</span>
          </>
        ) : (
          <>
            <div className={cn("cal-p-dial-kicker cal-tabular", pct === 0 && "is-muted")}>{t("calendar.dial.done", { pct })}</div>
            <strong className="cal-tabular">{doneM ? formatDurationCompact(doneM) : formatDurationCompact(totalM)}</strong>
            <span className="cal-p-dial-sub">
              {doneM
                ? t("calendar.dial.progress", { total: formatDurationCompact(totalM), next: shortNext })
                : `${t("calendar.dial.blocks", { n: segs.length })} · ${t("calendar.dial.next", { title: shortNext })}`}
            </span>
          </>
        )}
      </div>
    </section>
  );
}
