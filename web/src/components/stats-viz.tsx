// The Stats line charts: the forgetting curve, a measured card's runs, and the small labelled histogram.
import { useId, useState } from "react";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { ChartTip, useWidth } from "@/components/stats-charts";
import { fmtDate, fmtFixed, fmtFixedPercent, fmtNumber, t, useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";

const spanWord = (days: number) => {
  if (days < 1) return t("stats.span.today");
  if (days < 1.5) return t("stats.span.tomorrow");
  if (days < 14) {
    const n = Math.round(days);
    return t("stats.span.days", { count: n, n: fmtNumber(n) });
  }
  if (days < 60) {
    const n = Math.round(days / 7);
    return t("stats.span.weeks", { count: n, n: fmtNumber(n) });
  }
  const n = Math.round(days / 30);
  return t("stats.span.months", { count: n, n: fmtNumber(n) });
};

/** When the mean predicted recall falls under the target, interpolated between samples; 0 if it already is, null if never. */
export function crossing(curve: { days: number; recall: number }[], target: number) {
  if (!curve.length) return null;
  if (curve[0].recall < target) return 0;
  for (let i = 1; i < curve.length; i++) {
    const a = curve[i - 1], b = curve[i];
    if (a.recall >= target && b.recall < target) return a.days + ((a.recall - target) / (a.recall - b.recall)) * (b.days - a.days);
  }
  return null;
}
export { spanWord };

/** Mean predicted recall of the studied cards if nothing were reviewed from now on, for the next two months. */
export function ForgettingCurve({ curve, target, height = 210, maxT = 60 }: { curve: { days: number; recall: number }[]; target: number; height?: number; maxT?: number }) {
  const { t } = useI18n();
  const phone = usePhone();
  const [ref, w] = useWidth<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const fillId = useId();
  const W = w || 600, h = height, pl = 42, pr = 8, pt = 23, pb = 30;
  const pts = curve.filter((p) => p.days <= maxT);
  if (!pts.length) return null;
  const mn = Math.max(0, Math.floor(Math.min(target, ...pts.map((p) => p.recall)) * 20 - 1) / 20);
  const X = (t: number) => pl + ((W - pl - pr) * t) / maxT;
  const Y = (r: number) => pt + (h - pt - pb) * (1 - (r - mn) / (1 - mn));
  // Quadratics through successive midpoints keep a monotone prediction smooth without overshoot.
  const line = pts.map(({ days, recall }, i) => {
    const next = pts[i + 1];
    const point = `${X(days)},${Y(recall)}`;
    if (!i || !next) return `${i ? "L" : "M"}${point}`;
    return `Q${point} ${X((days + next.days) / 2)},${Y((recall + next.recall) / 2)}`;
  }).join("");
  const area = `${line}L${X(pts[pts.length - 1].days)},${Y(mn)}L${X(0)},${Y(mn)}Z`;
  const yt: number[] = [];
  const step = mn < 0.4 ? 0.2 : mn > 0.8 ? 0.05 : 0.1;
  for (let v = 1; v >= mn - 0.001; v -= step) yt.push(Math.round(v * 100) / 100);
  const xt: [number, string][] = [];
  let lastX = -99;
  for (const tick of [
    [0, t("stats.span.today")],
    [7, t("stats.span.weeks", { count: 1, n: fmtNumber(1) })],
    [14, t("stats.span.weeks", { count: 2, n: fmtNumber(2) })],
    [30, t("stats.span.months", { count: 1, n: fmtNumber(1) })],
    [60, t("stats.span.months", { count: 2, n: fmtNumber(2) })],
  ] as [number, string][]) {
    if (tick[0] > maxT) continue;
    if (tick[0] !== maxT && X(maxT) - X(tick[0]) < 100) continue;
    if (X(tick[0]) - lastX >= 80 || tick[0] === maxT) {
      xt.push(tick);
      lastX = X(tick[0]);
    }
  }
  const cross = crossing(curve, target);
  const p30 = pts.find((p) => p.days === 30);
  const hp = hover != null ? pts[hover] : null;
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const px = (e.clientX - e.currentTarget.getBoundingClientRect().left) / (cssZoom(e.currentTarget) || 1);
    let best = 0;
    for (let i = 1; i < pts.length; i++) if (Math.abs(X(pts[i].days) - px) < Math.abs(X(pts[best].days) - px)) best = i;
    setHover(best);
  };
  return (
    <div ref={ref} className="stats-chart relative mt-3 w-full">
      {w > 0 ? (
        <svg width={W} height={h} className="block touch-pan-y overflow-visible" role="img" aria-label={t("stats.curve.aria", { from: Math.round(curve[0].recall * 100), to: Math.round(pts[pts.length - 1].recall * 100), count: maxT, days: fmtNumber(maxT) })} onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <linearGradient id={fillId} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="var(--primary)" stopOpacity={0.28} />
              <stop offset="1" stopColor="var(--primary)" stopOpacity={0.015} />
            </linearGradient>
          </defs>
          {yt.map((v) => (
            <g key={v}>
              <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--foreground)" strokeOpacity={0.2} strokeDasharray="2 4" />
              <text x={pl - 8} y={Y(v) + 4} textAnchor="end">{fmtFixedPercent(v, 0)}</text>
            </g>
          ))}
          <line x1={pl} x2={W - pr} y1={Y(target)} y2={Y(target)} stroke="var(--muted-foreground)" strokeDasharray="5 5" />
          <text x={W - pr} y={Y(target) - 7} textAnchor="end">{t("stats.chart.target")} · {fmtFixedPercent(target, 0)}</text>
          <path d={area} fill={`url(#${fillId})`} />
          <path d={line} fill="none" stroke="var(--primary)" strokeWidth={2.5} strokeLinejoin="round" />
          <circle cx={X(0)} cy={Y(pts[0].recall)} r={4.5} fill="var(--primary)" stroke="var(--stats-stage)" strokeWidth={2} />
          {xt.map(([t, l]) => (
            <text key={t} x={X(t)} y={h - 6} textAnchor={t === 0 ? "start" : t === maxT ? "end" : "middle"}>{l}</text>
          ))}
          {cross != null && cross > 0 && cross <= maxT && (
            <g>
              <line x1={X(cross)} x2={X(cross)} y1={Y(target)} y2={h - pb} stroke="var(--foreground)" strokeDasharray="3 3" opacity={0.5} />
              <circle cx={X(cross)} cy={Y(target)} r={4} fill="var(--stats-stage)" stroke="var(--primary)" strokeWidth={2} />
              {!phone && <text x={X(cross) + (cross > maxT / 2 ? -8 : 8)} textAnchor={cross > maxT / 2 ? "end" : "start"} y={Y(target) + 19} className="lab">{spanWord(cross)}</text>}
            </g>
          )}
          {p30 && <circle cx={X(30)} cy={Y(p30.recall)} r={4.5} fill="var(--stats-stage)" stroke="var(--primary)" strokeWidth={2} />}
          {hp && (
            <g pointerEvents="none">
              <line x1={X(hp.days)} x2={X(hp.days)} y1={pt} y2={h - pb} stroke="var(--foreground)" strokeOpacity={0.2} />
              <circle cx={X(hp.days)} cy={Y(hp.recall)} r={4} fill="var(--foreground)" />
            </g>
          )}
        </svg>
      ) : (
        <div style={{ height: h }} />
      )}
      {hp && <ChartTip tip={{ x: X(hp.days), y: Y(hp.recall), lines: [hp.days === 0 ? t("stats.curve.now") : t("stats.curve.inDays", { count: hp.days, n: fmtNumber(hp.days) }), t("stats.curve.avgRecall", { pct: fmtFixedPercent(hp.recall, 1) })] }} width={W} />}
      {p30 && (
        <div className="mt-4 flex justify-between gap-3">
          {[pts[0], p30].map((p) => (
            <div key={p.days} className={cn("flex flex-col gap-1", p.days ? "items-end" : "text-[var(--stats-accent)]")}>
              <strong className="stats-heading text-[clamp(30px,8cqw,40px)] leading-tight whitespace-nowrap">{fmtFixedPercent(p.recall, 0)}</strong>
              <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <i className={cn("w-5 border-t-2", p.days ? "border-dashed border-muted-foreground" : "border-primary")} />
                {p.days ? t("stats.curve.inDays", { count: p.days, n: fmtNumber(p.days) }) : t("stats.curve.now")}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Small vertical histogram: a number above each bar and a label under it. */
export function Histogram({ bars, height = 130, label, onPick }: { bars: { key: string; value: number; color: string; label?: string; tip: string }[]; height?: number; label: string; onPick?(i: number): void }) {
  const [hover, setHover] = useState<number | null>(null);
  const phone = usePhone();
  const activeHover = hover != null && hover < bars.length ? hover : null;
  const max = Math.max(1, ...bars.map((b) => b.value));
  return (
    <div className="w-full">
      <div className="flex items-end gap-2.5 pt-5" style={{ height: height + 20 }} role={phone || onPick ? "group" : "img"} aria-label={`${label}: ${bars.map((b) => b.tip).join(", ")}`} onMouseLeave={() => { if (!phone) setHover(null); }}>
        {bars.map((b, i) => (
          <button key={b.key} type="button" tabIndex={onPick || phone ? 0 : -1} onMouseEnter={() => setHover(i)} onFocus={() => setHover(i)} onClick={() => { if (onPick) onPick(i); else if (phone) setHover((cur) => (cur === i ? null : i)); }} className={cn("relative flex h-full min-w-0 flex-1 items-end rounded-md outline-none", onPick || phone ? "cursor-pointer" : "cursor-default")} aria-label={b.tip}>
            {b.value > 0 && <span className="tabular absolute inset-x-0 text-center text-[11px] text-muted-foreground" style={{ bottom: `calc(${Math.max(3, (b.value / max) * 100)}% + 4px)` }}>{b.value}</span>}
            <span className="stats-grow block w-full rounded-[5px]" style={{ transformOrigin: "bottom", height: `${Math.max(b.value ? 3 : 1.5, (b.value / max) * 100)}%`, background: b.value ? b.color : "var(--stats-track)", opacity: activeHover == null || activeHover === i ? 1 : 0.55, animationDelay: `${i * 35}ms` }} />
          </button>
        ))}
      </div>
      <div className="mt-1.5 flex gap-2.5 text-[11px] text-muted-foreground">
        {bars.map((b) => (
          <span key={b.key} className="min-w-0 flex-1 break-words text-center leading-tight">{b.label ?? ""}</span>
        ))}
      </div>
      <div className="mt-1 min-h-4 text-xs text-muted-foreground">{activeHover != null ? (bars[activeHover]?.tip ?? "\u00a0") : "\u00a0"}</div>
    </div>
  );
}

/**
 * One measured number over a card's runs, oldest left: each run a faint dot, the line the average of the
 * last five, the best run green. Runs are evenly spaced, so a burst on one day reads like a run a week.
 */
export function ProgressChart({ points, better, unit, digits, height = 220 }: { points: { at: string; value: number }[]; better: "higher" | "lower"; unit: string; digits: number; height?: number }) {
  const { t } = useI18n();
  const [ref, w] = useWidth<HTMLDivElement>();
  const W = w || 480, pl = 38, pr = 10, pt = 16, pb = 24;
  const n = points.length;
  if (!n) return null;
  const values = points.map((x) => x.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  // Keep the range and rolling sums finite even at the limits of a numeric metric.
  const scale = Math.max(Math.abs(lo), Math.abs(hi)) > Number.MAX_VALUE / 10 ? 10 : 1;
  const p = values.map((v) => v / scale);
  const mn = lo / scale, mx = hi / scale;
  // A fixed step can require millions of grid lines, or be too small to advance at all.
  const minimum = Math.max(0.1, (mx - mn) / 4, Math.max(Math.abs(mn), Math.abs(mx)) * Number.EPSILON * 2);
  const power = 10 ** Math.floor(Math.log10(minimum));
  const step = [1, 2, 5, 10].map((k) => k * power).find((v) => v >= minimum) ?? minimum;
  const first = Math.floor(mn / step);
  const last = Math.max(first + 1, Math.ceil(mx / step + 0.3));
  const t0 = first * step, t1 = last * step;
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step).filter((v) => Number.isFinite(v * scale));
  const X = (i: number) => pl + (n === 1 ? (W - pl - pr) / 2 : ((W - pl - pr) * i) / (n - 1));
  const Y = (v: number) => pt + (height - pt - pb) * (1 - (v - t0) / (t1 - t0));
  const best = better === "lower" ? lo : hi, bi = values.lastIndexOf(best);
  const avg = p.map((_, i) => {
    const s = p.slice(Math.max(0, i - 4), i + 1);
    return s.reduce((a, b) => a + b, 0) / s.length;
  });
  const fmt = (v: number) => unit === "%" ? fmtFixedPercent(v / 100, digits) : `${fmtFixed(v, digits)}${unit ? ` ${unit}` : ""}`;
  const day = (iso: string) => fmtDate(iso, { month: "short", day: "numeric" });
  const tickDigits = step < 1 ? 1 : 0;
  return (
    <div ref={ref} className="stats-chart w-full">
      {w > 0 ? (
        <svg width={W} height={height} className="block overflow-visible" role="img" aria-label={t("stats.progress.aria", { count: n, n: fmtNumber(n), best: fmt(best) })}>
          {ticks.map((v) => (
            <g key={v}>
              <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="var(--foreground)" strokeOpacity={0.2} strokeDasharray="2 4" />
              <text x={pl - 8} y={Y(v) + 4} textAnchor="end">{fmtFixed(v * scale, tickDigits)}</text>
            </g>
          ))}
          {p.map((v, i) => (
            <circle key={i} cx={X(i)} cy={Y(v)} r={n > 80 ? 2.2 : 3.2} fill="var(--foreground)" opacity={0.28}>
              <title>{t("stats.progress.runTip", { n: fmtNumber(i + 1), date: day(points[i].at), value: fmt(values[i]) })}</title>
            </circle>
          ))}
          {n > 1 && <path d={avg.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join("")} fill="none" stroke="var(--primary)" strokeWidth={2.2} strokeLinejoin="round" />}
          <circle cx={X(bi)} cy={Y(p[bi])} r={6} fill="var(--highlight)" />
          <text x={X(bi)} y={Math.max(12, Y(p[bi]) - 10)} textAnchor={bi === n - 1 && n > 1 ? "end" : bi === 0 && n > 1 ? "start" : "middle"} className="lab">{t("stats.progress.best")}</text>
          <text x={pl} y={height - 5}>{n > 1 ? t("stats.progress.firstRun") : day(points[0].at)}</text>
          {n > 1 && <text x={W - pr} y={height - 5} textAnchor="end">{t("stats.progress.lastRun")}</text>}
        </svg>
      ) : (
        <div style={{ height }} />
      )}
    </div>
  );
}
