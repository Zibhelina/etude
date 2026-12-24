import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Markdown } from "@/components/markdown";
import { cssZoom } from "@/lib/pane-zoom";
import { chartSpec, chartTicks, PALETTE } from "@/lib/agent-rich";
import { cn } from "@/lib/utils";
import { currentLocale, fmtFixedPercent, fmtNumber as formatNumber, useI18n } from "@/lib/i18n";

// ------------------------------------------------------------------ charts

const short = (v: number) => {
  const a = Math.abs(v);
  if (currentLocale() !== "en" && currentLocale() !== "en-XA") {
    return a >= 1e4
      ? formatNumber(v, { notation: "compact", maximumFractionDigits: 1 })
      : formatNumber(v, { useGrouping: false, maximumFractionDigits: a < 10 ? 2 : 1 });
  }
  if (a >= 1e9) return `${+(v / 1e9).toFixed(1)}B`;
  if (a >= 1e6) return `${+(v / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}k`;
  return String(+v.toFixed(a < 10 ? 2 : 1));
};

/** Monotone cubic spline (Fritsch-Carlson) so smooth curves never overshoot below zero. */
function monotonePath(pts: [number, number][]): string {
  const n = pts.length;
  if (n === 0) return "";
  if (n === 1) return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  if (n === 2) return `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)} L${pts[1][0].toFixed(1)} ${pts[1][1].toFixed(1)}`;
  const dx: number[] = [];
  const dy: number[] = [];
  const m: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    dy[i] = pts[i + 1][1] - pts[i][1];
    m[i] = dy[i] / (dx[i] || 1);
  }
  const t = new Array<number>(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const a = t[i] / m[i];
    const b = t[i + 1] / m[i];
    const s = a * a + b * b;
    if (s > 9) {
      const k = 3 / Math.sqrt(s);
      t[i] = k * a * m[i];
      t[i + 1] = k * b * m[i];
    }
  }
  let d = `M${pts[0][0].toFixed(1)} ${pts[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const c1x = pts[i][0] + dx[i] / 3;
    const c1y = pts[i][1] + (dx[i] * t[i]) / 3;
    const c2x = pts[i + 1][0] - dx[i] / 3;
    const c2y = pts[i + 1][1] - (dx[i] * t[i + 1]) / 3;
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)},${c2x.toFixed(1)} ${c2y.toFixed(1)},${pts[i + 1][0].toFixed(1)} ${pts[i + 1][1].toFixed(1)}`;
  }
  return d;
}

export function Chart({ body }: { body: string }) {
  const { t, fmtNumber } = useI18n();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const spec = useMemo(() => chartSpec(body), [body]);
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(0);
  const [hover, setHover] = useState<number | null>(null);
  const [hoverScatter, setHoverScatter] = useState<{ si: number; i: number } | null>(null);
  const [hidden, setHidden] = useState<Set<number>>(() => new Set());
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setW(Math.floor(el.clientWidth)));
    ro.observe(el);
    setW(Math.floor(el.clientWidth));
    return () => ro.disconnect();
  }, []);
  useEffect(() => setHidden(new Set()), [body]);
  if (!spec) return <Markdown className="agent-prose">{"```json\n" + body + "\n```"}</Markdown>;
  const { type, x, series, unit } = spec;
  const round = type === "pie" || type === "donut";
  const hbar = type === "hbar";
  const scatter = type === "scatter";
  const seriesColor = (si: number, custom?: string) => custom ?? PALETTE[si % PALETTE.length];
  const names = scatter ? spec.points!.map((p) => p.name) : round ? x : series.map((s) => s.name);
  const colors = scatter ? spec.points!.map((p, i) => seriesColor(i, p.color)) : round ? x.map((_, i) => PALETTE[i % PALETTE.length]) : series.map((s, i) => seriesColor(i, s.color));
  const toggleSeries = (i: number) => {
    if (round || names.length <= 1) return;
    setHidden((prev) => {
      const next = new Set(prev);
      if (next.has(i)) next.delete(i);
      else if (next.size < names.length - 1) next.add(i);
      return next;
    });
  };
  const legend = round || names.filter(Boolean).length > 1;
  // "%" and "°" sit against the number; a word ("cards") takes a space.
  const word = /^\p{L}{2}/u.test(unit);
  const fmt = (v: number) => `${short(v)}${word ? " " : ""}${unit}`;
  // On the axis a word would repeat on every line; it stays in the readout.
  const tick = (v: number) => (word ? short(v) : fmt(v));

  let plot: React.ReactNode = null;
  let tooltip: React.ReactNode = null;
  const roundTotal = round ? series[0].data.reduce((a, b) => a + (b > 0 ? b : 0), 0) || 1 : 1;

  if (hbar) {
    const active = series.map((s, si) => ({ s, si })).filter(({ si }) => !hidden.has(si));
    const totals = x.map((_, i) => active.reduce((a, { s }) => a + Math.max(0, Number.isNaN(s.data[i] ?? NaN) ? 0 : s.data[i]), 0));
    const maxV = Math.max(...totals, 1);
    plot = (
      <div className="achat-hbar-list" onPointerLeave={() => setHover(null)}>
        {x.map((label, i) => {
          const tot = totals[i];
          const primaryColor = active.length === 1 ? colors[active[0].si] : colors[i % colors.length];
          return (
            <div key={i} className={cn("achat-hbar-item", hover != null && hover !== i && "is-dim")} onPointerEnter={() => setHover(i)}>
              <div className="achat-hbar-meta">
                <span className="truncate">{label}</span>
                <span style={{ color: active.length === 1 ? primaryColor : "var(--foreground)" }}>{fmt(tot)}</span>
              </div>
              <div className="achat-hbar-track">
                {active.map(({ s, si }) => {
                  const v = Math.max(0, Number.isNaN(s.data[i] ?? NaN) ? 0 : s.data[i]);
                  if (!v) return null;
                  const c = active.length === 1 ? colors[i % colors.length] : colors[si];
                  return <div key={si} className="achat-hbar-seg" style={{ width: `${(v / maxV) * 100}%`, background: c }} />;
                })}
              </div>
            </div>
          );
        })}
      </div>
    );
  } else if (w > 0 && round) {
    const data = series[0].data.map((v) => (v > 0 ? v : 0));
    const R = Math.min(84, Math.max(58, w * 0.24));
    const pad = 6;
    const size = (R + pad) * 2;
    const cx = R + pad;
    const cy = R + pad;
    const r = type === "donut" ? R * 0.62 : 0;
    const nonZero = data.filter((v) => v > 0).length;
    const gapRad = nonZero > 1 ? 0.025 : 0;
    let a0 = -Math.PI / 2;
    const arcs = data.map((v, i) => {
      const span = (v / roundTotal) * Math.PI * 2;
      const aStart = a0 + (span > gapRad * 2 ? gapRad / 2 : 0);
      const aEnd = a0 + span - (span > gapRad * 2 ? gapRad / 2 : 0);
      a0 += span;
      if (v <= 0) return null;
      const big = aEnd - aStart > Math.PI ? 1 : 0;
      const p = (a: number, rad: number) => `${(cx + rad * Math.cos(a)).toFixed(2)} ${(cy + rad * Math.sin(a)).toFixed(2)}`;
      const full = v / roundTotal > 0.9999;
      const d = full
        ? `M ${cx} ${cy - R} A ${R} ${R} 0 1 1 ${cx - 0.01} ${cy - R} Z${r ? ` M ${cx} ${cy - r} A ${r} ${r} 0 1 0 ${cx + 0.01} ${cy - r} Z` : ""}`
        : r
          ? `M ${p(aStart, R)} A ${R} ${R} 0 ${big} 1 ${p(aEnd, R)} L ${p(aEnd, r)} A ${r} ${r} 0 ${big} 0 ${p(aStart, r)} Z`
          : `M ${cx} ${cy} L ${p(aStart, R)} A ${R} ${R} 0 ${big} 1 ${p(aEnd, R)} Z`;
      return (
        <path
          key={i}
          d={d}
          fillRule="evenodd"
          fill={colors[i]}
          className={cn("achat-chart-slice", hover === i && "is-on")}
          opacity={hover == null || hover === i ? 1 : 0.3}
          onPointerEnter={() => setHover(i)}
          onPointerLeave={() => setHover(null)}
        />
      );
    });
    const centerSub = hover != null ? (x[hover] ?? "").slice(0, 14) : word ? unit : t("agent.rich.chartTotal");
    plot = (
      <svg width={size} height={size} className="shrink-0" role="img" aria-label={spec.title ?? t("agent.rich.chartAria")}>
        {type === "donut" && <circle cx={cx} cy={cy} r={(R + r) / 2} fill="none" stroke="color-mix(in oklab, var(--foreground) 7%, transparent)" strokeWidth={R - r} />}
        {arcs}
        {type === "donut" && (
          <>
            <text x={cx} y={cy - 5} textAnchor="middle" dominantBaseline="central" className="achat-chart-big">
              {hover != null ? fmtFixedPercent(data[hover] / roundTotal, 0) : short(roundTotal)}
            </text>
            <text x={cx} y={cy + 14} textAnchor="middle" dominantBaseline="central" className="achat-chart-big-sub">
              {centerSub}
            </text>
          </>
        )}
      </svg>
    );
  } else if (w > 0) {
    const H = Math.round(Math.min(250, Math.max(178, w * 0.46)));
    const pts = (spec.points ?? []).map((p, si) => ({ p, si })).filter(({ si }) => !hidden.has(si));
    const activeSeries = series.map((s, si) => ({ s, si, kind: s.type ?? (type === "bar" ? "bar" : type === "area" ? "area" : "line") })).filter(({ si }) => !hidden.has(si));
    const barSeries = activeSeries.filter((a) => a.kind === "bar");
    const lineSeries = activeSeries.filter((a) => a.kind !== "bar");
    const hasBars = barSeries.length > 0;
    const n = x.length;
    const stackedBars = spec.stacked && barSeries.length > 1;
    const stackedArea = spec.stacked && type === "area" && !hasBars && lineSeries.length > 1;
    const vals: number[] = [];
    if (scatter) {
      pts.forEach(({ p }) => p.data.forEach((d) => vals.push(d[1])));
    } else {
      if (stackedBars) {
        x.forEach((_, i) => vals.push(barSeries.reduce((a, { s }) => a + (Number.isNaN(s.data[i] ?? NaN) ? 0 : Math.max(0, s.data[i])), 0)));
      } else {
        barSeries.forEach(({ s }) => s.data.forEach((v) => !Number.isNaN(v) && vals.push(v)));
      }
      if (stackedArea) {
        x.forEach((_, i) => vals.push(lineSeries.reduce((a, { s }) => a + (Number.isNaN(s.data[i] ?? NaN) ? 0 : Math.max(0, s.data[i])), 0)));
      } else {
        lineSeries.forEach(({ s }) => s.data.forEach((v) => !Number.isNaN(v) && vals.push(v)));
      }
    }
    if (spec.target) vals.push(spec.target.value);
    const lo0 = vals.length ? Math.min(...vals) : 0;
    const hi0 = vals.length ? Math.max(...vals) : 1;
    const baseline = hasBars || type === "area";
    const yt = chartTicks(Math.min(0, lo0), baseline ? Math.max(0, hi0) : hi0);
    const lo = yt[0];
    const hi = yt[yt.length - 1];
    const left = 10 + Math.max(...yt.map((t) => tick(t).length)) * 6.5;
    const top = spec.annotations?.length || spec.values ? 22 : 12;
    const bottom = 24;
    const right = 16;
    const pw = Math.max(40, w - left - right);
    const ph = H - top - bottom;
    const Y = (v: number) => top + ph - ((v - lo) / (hi - lo || 1)) * ph;
    const xs = scatter ? pts.flatMap(({ p }) => p.data.map((d) => d[0])) : [];
    const xt = scatter ? chartTicks(Math.min(...xs), Math.max(...xs), Math.max(2, Math.floor(pw / 72))) : [];
    const band = pw / Math.max(1, n);
    const X = scatter
      ? (v: number) => left + ((v - xt[0]) / (xt[xt.length - 1] - xt[0] || 1)) * pw
      : hasBars
        ? (i: number) => left + band * (i + 0.5)
        : (i: number) => left + (n > 1 ? (pw * i) / (n - 1) : pw / 2);

    // Non-overlapping X labels: pick evenly spaced indices, always showing first & last cleanly.
    const maxLabelPx = Math.max(...x.map((l) => l.length), 1) * 6.4 + 14;
    const stepPx = hasBars ? band : pw / Math.max(1, n - 1);
    const every = Math.max(1, Math.ceil(maxLabelPx / Math.max(1, stepPx)));
    const xIndices = new Set<number>();
    if (!scatter && n > 0) {
      xIndices.add(0);
      for (let i = every; i < n; i += every) {
        if (i === n - 1 || (n - 1 - i) * stepPx >= maxLabelPx * 0.85) xIndices.add(i);
      }
      if (n > 1) xIndices.add(n - 1);
    }

    const defs: React.ReactNode[] = [
      <filter key="glow" id={`${uid}-glow`} x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="2.2" result="b" />
        <feMerge>
          <feMergeNode in="b" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>,
    ];
    colors.forEach((c, si) => {
      defs.push(
        <linearGradient key={`a${si}`} id={`${uid}-a-${si}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={c} stopOpacity={0.36} />
          <stop offset="82%" stopColor={c} stopOpacity={0.04} />
          <stop offset="100%" stopColor={c} stopOpacity={0} />
        </linearGradient>,
      );
    });

    const marks: React.ReactNode[] = [];
    if (scatter) {
      pts.forEach(({ p, si }) => {
        const c = colors[si];
        p.data.forEach((d, i) => {
          const on = hoverScatter?.si === si && hoverScatter?.i === i;
          marks.push(
            <g key={`${si}-${i}`}>
              <circle cx={X(d[0])} cy={Y(d[1])} r={on ? 10 : 6} fill={c} opacity={on ? 0.28 : 0.14} />
              <circle cx={X(d[0])} cy={Y(d[1])} r={on ? 4.8 : 3.4} fill={c} stroke="var(--background)" strokeWidth={1.3} opacity={hoverScatter == null || on ? 1 : 0.45} />
            </g>,
          );
        });
      });
    } else {
      // Bars first so combo lines sit cleanly on top
      if (hasBars) {
        const k = stackedBars ? 1 : barSeries.length;
        const bw = Math.min(44, (band * 0.72) / k);
        x.forEach((_, i) => {
          let base = 0;
          barSeries.forEach(({ s, si }, bi) => {
            const v = s.data[i];
            if (v === undefined || Number.isNaN(v)) return;
            const y0 = stackedBars ? Y(base) : Y(Math.max(lo, Math.min(0, hi)));
            const y1 = stackedBars ? Y(base + Math.max(0, v)) : Y(v);
            if (stackedBars) base += Math.max(0, v);
            const isTop = !stackedBars || bi === barSeries.length - 1 || barSeries.slice(bi + 1).every(({ s: ns }) => !(ns.data[i] > 0));
            const cx = (X as (i: number) => number)(i) + (stackedBars ? 0 : (bi - (k - 1) / 2) * bw);
            const rawH = Math.abs(y1 - y0);
            const segH = Math.max(1.5, stackedBars && rawH > 2 ? rawH - 1 : rawH);
            const topY = Math.min(y0, y1);
            marks.push(
              <rect
                key={`bar-${si}-${i}`}
                x={cx - bw / 2 + 0.75}
                y={topY}
                width={Math.max(2, bw - 1.5)}
                height={segH}
                rx={isTop ? Math.min(4, bw / 3) : 1.2}
                fill={colors[si]}
                className="achat-chart-bar"
                opacity={hover == null || hover === i ? 1 : 0.34}
              />,
            );
            if (spec.values && !stackedBars && rawH > 0) {
              marks.push(<text key={`bv-${si}-${i}`} x={cx} y={topY - 5} textAnchor="middle" className="achat-chart-val">{short(v)}</text>);
            }
          });
          if (spec.values && stackedBars && base > 0) {
            marks.push(<text key={`bsv-${i}`} x={(X as (i: number) => number)(i)} y={Y(base) - 5} textAnchor="middle" className="achat-chart-val">{short(base)}</text>);
          }
        });
      }

      // Line & Area series
      const base = x.map(() => 0);
      lineSeries.forEach(({ s, si, kind }) => {
        const c = colors[si];
        const run: [number, number, number, number][] = [];
        s.data.forEach((v, i) => {
          if (Number.isNaN(v)) return;
          const b = stackedArea ? base[i] : 0;
          run.push([(X as (i: number) => number)(i), Y(b + v), Y(stackedArea ? b : Math.max(lo, 0)), i]);
          if (stackedArea) base[i] += v;
        });
        if (!run.length) return;
        const xy = run.map((p): [number, number] => [p[0], p[1]]);
        const lineD = spec.smooth ? monotonePath(xy) : xy.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
        if (kind === "area") {
          const floorPts = [...run].reverse().map((p): [number, number] => [p[0], p[2]]);
          const floorD = stackedArea && spec.smooth ? monotonePath(floorPts).replace(/^M/, "L") : floorPts.map((p) => `L${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(" ");
          marks.push(<path key={`a${si}`} d={`${lineD} ${floorD} Z`} fill={`url(#${uid}-a-${si})`} />);
        }
        marks.push(<path key={`l${si}`} d={lineD} fill="none" stroke={c} strokeWidth={2.3} strokeLinejoin="round" strokeLinecap="round" filter={`url(#${uid}-glow)`} />);
        run.forEach((p) => {
          const idx = p[3];
          const isH = hover === idx;
          if (isH) marks.push(<circle key={`halo-${si}-${idx}`} cx={p[0]} cy={p[1]} r={8} fill={c} opacity={0.25} />);
          if (run.length <= 40 || isH) {
            marks.push(<circle key={`p${si}-${idx}`} cx={p[0]} cy={p[1]} r={isH ? 4.4 : 2.9} fill={c} stroke="var(--background)" strokeWidth={isH ? 1.6 : 1.1} />);
          }
          if (spec.values && !isH) {
            marks.push(<text key={`lv-${si}-${idx}`} x={p[0]} y={p[1] - 8} textAnchor="middle" className="achat-chart-val">{short(s.data[idx])}</text>);
          }
        });
      });

      // Annotations
      spec.annotations?.forEach((ann, ai) => {
        const idx = typeof ann.x === "number" ? ann.x : x.indexOf(ann.x);
        if (idx < 0 || idx >= n) return;
        const targetS = activeSeries[ann.series ?? 0] ?? activeSeries[0];
        if (!targetS) return;
        const v = stackedBars ? barSeries.reduce((a, { s }) => a + Math.max(0, s.data[idx] || 0), 0) : targetS.s.data[idx];
        if (Number.isNaN(v)) return;
        const px = (X as (i: number) => number)(idx);
        const py = Math.max(11, Y(v) - 10);
        const anchor = idx === 0 ? "start" : idx === n - 1 ? "end" : "middle";
        marks.push(
          <text key={`ann-${ai}`} x={px} y={py} textAnchor={anchor} fill={colors[targetS.si]} className="achat-chart-ann">
            {ann.label}
          </text>,
        );
      });
    }

    const pick = (e: React.PointerEvent<SVGSVGElement>) => {
      const z = cssZoom(e.currentTarget) || 1;
      const rect = e.currentTarget.getBoundingClientRect();
      const px = (e.clientX - rect.left) / z;
      const py = (e.clientY - rect.top) / z;
      if (scatter) {
        let best: { si: number; i: number; d: number } | null = null;
        pts.forEach(({ p, si }) =>
          p.data.forEach((pt, i) => {
            const dist = Math.hypot(X(pt[0]) - px, Y(pt[1]) - py);
            if (dist < 28 && (!best || dist < best.d)) best = { si, i, d: dist };
          }),
        );
        setHoverScatter(best ? { si: (best as { si: number; i: number }).si, i: (best as { si: number; i: number }).i } : null);
        return;
      }
      if (!n) return;
      const i = hasBars ? Math.floor((px - left) / band) : Math.round(((px - left) / pw) * (n - 1));
      setHover(i >= 0 && i < n ? i : null);
    };

    const hoverX = hover != null && !scatter ? (X as (i: number) => number)(hover) : hoverScatter ? X(spec.points![hoverScatter.si].data[hoverScatter.i][0]) : null;
    plot = (
      <svg width={w} height={H} role="img" aria-label={spec.title ?? t("agent.rich.chartAria")} onPointerMove={pick} onPointerLeave={() => { setHover(null); setHoverScatter(null); }} className="block touch-pan-y cursor-crosshair">
        <defs>{defs}</defs>
        {yt.map((t, idx) => (
          <g key={t}>
            <line x1={left} x2={left + pw} y1={Y(t)} y2={Y(t)} className={idx === 0 || t === 0 ? "achat-chart-zero" : "achat-chart-grid"} />
            <text x={left - 7} y={Y(t)} textAnchor="end" dominantBaseline="central" className="achat-chart-tick">{tick(t)}</text>
          </g>
        ))}
        {spec.target && (
          <g>
            <line x1={left} x2={left + pw} y1={Y(spec.target.value)} y2={Y(spec.target.value)} className="achat-chart-target" />
            {spec.target.label && <text x={left + pw} y={Y(spec.target.value) - 5} textAnchor="end" fill="var(--highlight)" className="achat-chart-ann">{spec.target.label}</text>}
          </g>
        )}
        {scatter
          ? xt.map((t) => <text key={t} x={X(t)} y={H - 6} textAnchor="middle" className="achat-chart-tick">{short(t)}</text>)
          : x.map((l, i) => (xIndices.has(i) ? <text key={i} x={(X as (i: number) => number)(i)} y={H - 6} textAnchor={!hasBars && i === 0 && n > 1 ? "start" : !hasBars && i === n - 1 && n > 1 ? "end" : "middle"} className={cn("achat-chart-tick", hover === i && "is-on")}>{l}</text> : null))}
        {hoverX != null && <line x1={hoverX} x2={hoverX} y1={top} y2={top + ph} className="achat-chart-cross" />}
        {marks}
      </svg>
    );

    if (hoverX != null) {
      const flip = hoverX > w * 0.56;
      const tipStyle = flip ? { right: Math.max(4, w - hoverX + 12), top: 8 } : { left: Math.max(4, hoverX + 12), top: 8 };
      if (scatter && hoverScatter) {
        const p = spec.points![hoverScatter.si];
        const pt = p.data[hoverScatter.i];
        tooltip = (
          <div className="achat-chart-tip" style={tipStyle}>
            {p.name && <div className="achat-chart-tip-head"><span>{p.name}</span></div>}
            <div className="achat-chart-tip-row">
              <span className="achat-chart-tip-k"><i style={{ background: colors[hoverScatter.si] }} />({short(pt[0])}, {fmt(pt[1])})</span>
            </div>
          </div>
        );
      } else if (hover != null) {
        const rows = activeSeries
          .map(({ s, si }) => ({ name: s.name || spec.title || t("agent.rich.chartValue"), v: s.data[hover], color: colors[si] }))
          .filter((r) => r.v !== undefined && !Number.isNaN(r.v));
        const stackSum = stackedBars || stackedArea ? rows.reduce((a, r) => a + Math.max(0, r.v), 0) : null;
        tooltip = (
          <div className="achat-chart-tip" style={tipStyle}>
            <div className="achat-chart-tip-head">
              <span>{x[hover]}</span>
              {stackSum != null && <span>{fmt(stackSum)}</span>}
            </div>
            {rows.map((r, ri) => (
              <div key={ri} className="achat-chart-tip-row">
                <span className="achat-chart-tip-k"><i style={{ background: r.color }} />{r.name}</span>
                <b>{fmt(r.v)}</b>
              </div>
            ))}
          </div>
        );
      }
    }
  }

  return (
    <div className={cn("achat-chart", spec.frame === "card" ? "achat-card" : "is-bare")} data-agent-chart>
      {(spec.title || spec.subtitle) && (
        <div className="achat-chart-head">
          <div className="achat-chart-titles">
            {spec.title && <span className="achat-chart-title">{spec.title}</span>}
            {spec.subtitle && <span className="achat-chart-sub">{spec.subtitle}</span>}
          </div>
        </div>
      )}
      {legend && !round && (
        <ul className="achat-chart-legend">
          {names.map((name, i) => (
            <li key={i} className={cn(hidden.has(i) && "is-off")} onClick={() => toggleSeries(i)} title={t("agent.rich.chartToggleSeriesTitle")}>
              <i style={{ background: colors[i] }} />
              <span className="truncate">{name || t("agent.rich.chartSeriesFallback", { n: fmtNumber(i + 1) })}</span>
            </li>
          ))}
        </ul>
      )}
      <div ref={box} className={cn("achat-chart-stage", round && "flex flex-wrap items-center gap-x-5 gap-y-3")}>
        {plot}
        {tooltip}
        {legend && round && (
          <ul className="achat-chart-legend is-list">
            {names.map((name, i) => {
              const val = Math.max(0, series[0].data[i] ?? 0);
              const pct = Math.round((val / roundTotal) * 100);
              return (
                <li key={i} className={cn(hover != null && hover !== i && "is-off")} onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)}>
                  <i style={{ background: colors[i] }} />
                  <span className="truncate">{name || t("agent.rich.chartSeriesFallback", { n: fmtNumber(i + 1) })}</span>
                  <b>{fmt(val)} · {fmtFixedPercent(pct / 100, 0)}</b>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
