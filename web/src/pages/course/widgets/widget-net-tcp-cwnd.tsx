import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, type WidgetProps } from "./calc-plot";

type LabMode = "reno" | "compare" | "fairness";
type LossKind = "dup3" | "timeout";

interface TcpPoint {
  round: number;
  cwnd: number;
  ssthresh: number;
  lossAfter: LossKind | null;
}

const ROUNDS = 24;
const MSS_BYTES = 1460;
const CAP_MBPS = 20;
const DEFAULT_LOSSES: Record<number, LossKind> = { 8: "dup3", 16: "timeout" };

function simulateTcp(variant: "reno" | "tahoe", initSsthresh: number, losses: Record<number, LossKind>): TcpPoint[] {
  const pts: TcpPoint[] = [];
  let cwnd = 1;
  let ssthresh = initSsthresh;
  for (let round = 1; round <= ROUNDS; round++) {
    const lossAfter = round < ROUNDS ? (losses[round] ?? null) : null;
    pts.push({ round, cwnd, ssthresh, lossAfter });
    if (lossAfter === "timeout") {
      ssthresh = Math.max(2, Math.floor(cwnd / 2));
      cwnd = 1;
    } else if (lossAfter === "dup3") {
      ssthresh = Math.max(2, Math.floor(cwnd / 2));
      cwnd = variant === "reno" ? ssthresh : 1;
    } else {
      cwnd = cwnd < ssthresh ? Math.min(cwnd * 2, ssthresh) : cwnd + 1;
    }
  }
  return pts;
}

function buildStepPath(pts: TcpPoint[], plot: ReturnType<typeof createPlot>): string {
  return pts
    .map((p, i) => {
      const x = plot.sx(p.round).toFixed(1);
      const y = plot.sy(p.ssthresh).toFixed(1);
      return i === 0 ? `M${x},${y}` : `L${x},${plot.sy(pts[i - 1].ssthresh).toFixed(1)} L${x},${y}`;
    })
    .join(" ");
}

function buildLinePath(pts: TcpPoint[], plot: ReturnType<typeof createPlot>): string {
  return pts.map((p, i) => `${i === 0 ? "M" : "L"}${plot.sx(p.round).toFixed(1)},${plot.sy(p.cwnd).toFixed(1)}`).join(" ");
}

function buildAimdTrajectory(x1Start: number, x2Start: number, cycles: number): Array<[number, number]> {
  let x1 = x1Start;
  let x2 = x2Start;
  if (x1 + x2 >= CAP_MBPS) {
    const s = (CAP_MBPS - 2) / (x1 + x2);
    x1 *= s;
    x2 *= s;
  }
  const trail: Array<[number, number]> = [[x1, x2]];
  for (let i = 0; i < cycles; i++) {
    const d = Math.max(0, (CAP_MBPS - (x1 + x2)) / 2);
    x1 += d;
    x2 += d;
    trail.push([x1, x2]);
    x1 *= 0.5;
    x2 *= 0.5;
    trail.push([x1, x2]);
  }
  return trail;
}

function jainFairness(x1: number, x2: number): number {
  const denom = 2 * (x1 * x1 + x2 * x2);
  return denom > 0 ? ((x1 + x2) * (x1 + x2)) / denom : 1;
}

export function NetTcpCwndLabWidget({ config }: WidgetProps) {
  const initMode: LabMode =
    config?.defaultMode === "reno" || config?.defaultMode === "fairness" ? config.defaultMode : "compare";
  const [mode, setMode] = useState<LabMode>(initMode);
  const [initSsthresh, setInitSsthresh] = useState<number>(
    typeof config?.defaultSsthresh === "number" ? clamp(config.defaultSsthresh, 4, 24) : 8,
  );
  const [rttMs, setRttMs] = useState<number>(
    typeof config?.defaultRttMs === "number" ? clamp(config.defaultRttMs, 10, 200) : 40,
  );
  const [losses, setLosses] = useState<Record<number, LossKind>>(DEFAULT_LOSSES);
  const [focusRound, setFocusRound] = useState<number>(8);
  const [flow1Start, setFlow1Start] = useState<number>(2);
  const [flow2Start, setFlow2Start] = useState<number>(14);

  const renoPts = useMemo(() => simulateTcp("reno", initSsthresh, losses), [initSsthresh, losses]);
  const tahoePts = useMemo(() => simulateTcp("tahoe", initSsthresh, losses), [initSsthresh, losses]);

  const maxCwnd = useMemo(() => {
    let peak = initSsthresh;
    for (const p of renoPts) peak = Math.max(peak, p.cwnd, p.ssthresh);
    for (const p of tahoePts) peak = Math.max(peak, p.cwnd, p.ssthresh);
    return Math.max(16, Math.ceil((peak + 2) / 4) * 4);
  }, [renoPts, tahoePts, initSsthresh]);

  const cwndPlot = useMemo(
    () => createPlot({ width: 640, height: 268, padLeft: 48, padRight: 20, padTop: 26, padBottom: 38, xMin: 1, xMax: ROUNDS, yMin: 0, yMax: maxCwnd }),
    [maxCwnd],
  );
  const fairPlot = useMemo(
    () => createPlot({ width: 640, height: 268, padLeft: 186, padRight: 186, padTop: 26, padBottom: 38, xMin: 0, xMax: CAP_MBPS, yMin: 0, yMax: CAP_MBPS }),
    [],
  );

  const yTicks = useMemo(() => {
    const step = maxCwnd <= 20 ? 4 : maxCwnd <= 36 ? 8 : 12;
    const arr: number[] = [];
    for (let v = 0; v <= maxCwnd; v += step) arr.push(v);
    if (arr[arr.length - 1] !== maxCwnd) arr.push(maxCwnd);
    return arr;
  }, [maxCwnd]);

  const totalRenoSegs = useMemo(() => renoPts.reduce((acc, p) => acc + p.cwnd, 0), [renoPts]);
  const totalTahoeSegs = useMemo(() => tahoePts.reduce((acc, p) => acc + p.cwnd, 0), [tahoePts]);
  const avgRenoCwnd = totalRenoSegs / ROUNDS;
  const avgTahoeCwnd = totalTahoeSegs / ROUNDS;
  const rttSec = rttMs / 1000;
  const renoMbps = (avgRenoCwnd * MSS_BYTES * 8) / (rttSec * 1e6);
  const tahoeMbps = (avgTahoeCwnd * MSS_BYTES * 8) / (rttSec * 1e6);
  const lossCount = Object.keys(losses).length;
  const lossRate = lossCount > 0 && totalRenoSegs > 0 ? lossCount / totalRenoSegs : 0;
  const mathisMbps = lossRate > 0 ? (1.22 * MSS_BYTES * 8) / (rttSec * Math.sqrt(lossRate) * 1e6) : null;

  const aimdTrail = useMemo(() => buildAimdTrajectory(flow1Start, flow2Start, 6), [flow1Start, flow2Start]);
  const aimdPath = useMemo(
    () => aimdTrail.map(([x, y], i) => `${i === 0 ? "M" : "L"}${fairPlot.sx(x).toFixed(1)},${fairPlot.sy(y).toFixed(1)}`).join(" "),
    [aimdTrail, fairPlot],
  );
  const startJain = jainFairness(aimdTrail[0][0], aimdTrail[0][1]);
  const finalPt = aimdTrail[aimdTrail.length - 2] ?? aimdTrail[0];
  const endJain = jainFairness(finalPt[0], finalPt[1]);

  const cycleRoundLoss = (round: number) => {
    if (round >= ROUNDS) return;
    setFocusRound(round);
    setLosses((prev) => {
      const next = { ...prev };
      if (!prev[round]) next[round] = "dup3";
      else if (prev[round] === "dup3") next[round] = "timeout";
      else delete next[round];
      return next;
    });
  };

  const setRoundLoss = (round: number, kind: LossKind | null) => {
    setLosses((prev) => {
      const next = { ...prev };
      if (kind === null) delete next[round];
      else next[round] = kind;
      return next;
    });
  };

  const activeLoss = losses[focusRound] ?? null;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="TCP Congestion Control mode">
        {([
          { id: "compare", label: "Tahoe vs Reno" },
          { id: "reno", label: "TCP Reno Focus" },
          { id: "fairness", label: "AIMD Fairness Phase" },
        ] as const).map((tab) => (
          <button key={tab.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={mode === tab.id} onClick={() => setMode(tab.id)}>
            {tab.label}
          </button>
        ))}
      </div>

      {mode !== "fairness" ? (
        <>
          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Initial <CourseMath tex={"\\text{ssthresh}"} /></span>
                <span className="cw-control-val">{initSsthresh} MSS</span>
              </div>
              <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={4} max={24} step={1} value={initSsthresh} aria-label="Initial slow-start threshold in MSS" onChange={(e) => setInitSsthresh(Number(e.target.value))} />
            </div>

            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Round-trip time (RTT)</span>
                <span className="cw-control-val">{rttMs} ms</span>
              </div>
              <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={10} max={200} step={5} value={rttMs} aria-label="Round-trip time in milliseconds" onChange={(e) => setRttMs(Number(e.target.value))} />
            </div>
          </div>

          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label={`Loss event at round ${focusRound}`}>
              <span className="cw-metric-k">Round {focusRound}:</span>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={activeLoss === "dup3"} onClick={() => setRoundLoss(focusRound, activeLoss === "dup3" ? null : "dup3")}>3-Dup-ACK</button>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={activeLoss === "timeout"} onClick={() => setRoundLoss(focusRound, activeLoss === "timeout" ? null : "timeout")}>Timeout</button>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={activeLoss === null} onClick={() => setRoundLoss(focusRound, null)}>Clear R{focusRound}</button>
            </div>
            <div className="cw-row" role="group" aria-label="Loss schedule presets">
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} onClick={() => { setLosses(DEFAULT_LOSSES); setInitSsthresh(8); setFocusRound(8); }}>
                <RotateCcw size={13} aria-hidden /><span>Lesson Preset</span>
              </button>
              <button type="button" className="cw-btn" style={{ minHeight: 44 }} onClick={() => setLosses({})}>No Loss</button>
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 268" className="cw-svg" role="img" aria-label="TCP congestion window cwnd over 24 RTT rounds">
              <PlotGridAndAxes plot={cwndPlot} xTicks={[1, 4, 8, 12, 16, 20, 24]} yTicks={yTicks} xAxisLabel="Transmission Round (RTT) — click any round to toggle loss" yAxisLabel="cwnd (MSS)" xAxisLabelAlign="center" />

              <rect x={cwndPlot.sx(focusRound) - 9} y={cwndPlot.padTop} width={18} height={cwndPlot.plotH} fill="color-mix(in oklab, var(--cw-accent) 9%, transparent)" />

              {Object.entries(losses).map(([rStr, kind]) => {
                const r = Number(rStr);
                const x = cwndPlot.sx(r);
                const color = kind === "timeout" ? "var(--cw-negative)" : "var(--cw-contrast)";
                return (
                  <g key={`loss-${r}`}>
                    <line x1={x} x2={x} y1={cwndPlot.padTop} y2={cwndPlot.padTop + cwndPlot.plotH} stroke={color} strokeWidth={1.3} strokeDasharray="3 3" />
                    <rect x={x - 19} y={cwndPlot.padTop + 4} width={38} height={15} rx={3} fill="var(--cw-stage-bg)" stroke={color} strokeWidth={1} />
                    <text x={x} y={cwndPlot.padTop + 14.5} textAnchor="middle" className="cw-svg-tag" style={{ fill: color, fontSize: 10, fontWeight: 600 }}>{kind === "timeout" ? "TO" : "3-Dup"}</text>
                  </g>
                );
              })}

              <path d={buildStepPath(renoPts, cwndPlot)} fill="none" stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="5 4" />
              {mode === "compare" && <path d={buildLinePath(tahoePts, cwndPlot)} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.2} strokeDasharray="6 3" />}
              <path d={buildLinePath(renoPts, cwndPlot)} fill="none" stroke="var(--cw-accent)" strokeWidth={2.6} />

              {renoPts.map((pt, idx) => {
                const cx = cwndPlot.sx(pt.round);
                const cy = cwndPlot.sy(pt.cwnd);
                const tCy = cwndPlot.sy(tahoePts[idx].cwnd);
                const isFocus = pt.round === focusRound;
                const hitW = cwndPlot.plotW / ROUNDS;
                return (
                  <g
                    key={pt.round}
                    role={pt.round < ROUNDS ? "button" : undefined}
                    tabIndex={pt.round < ROUNDS ? 0 : undefined}
                    aria-label={`Round ${pt.round}: Reno cwnd ${pt.cwnd} MSS${pt.lossAfter ? `, ${pt.lossAfter} loss` : ""}`}
                    style={{ cursor: pt.round < ROUNDS ? "pointer" : "default" }}
                    onClick={() => cycleRoundLoss(pt.round)}
                    onKeyDown={(ev) => { if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); cycleRoundLoss(pt.round); } }}
                  >
                    <rect x={cx - hitW / 2} y={cwndPlot.padTop} width={hitW} height={cwndPlot.plotH} fill="transparent" />
                    {mode === "compare" && <circle cx={cx} cy={tCy} r={isFocus ? 4.4 : 3} fill="var(--card)" stroke="var(--cw-contrast)" strokeWidth={1.6} />}
                    <circle cx={cx} cy={cy} r={isFocus ? 5 : 3.4} fill={pt.lossAfter ? "var(--cw-negative)" : isFocus ? "var(--cw-accent)" : "var(--card)"} stroke={pt.lossAfter ? "var(--cw-negative)" : "var(--cw-accent)"} strokeWidth={1.8} />
                  </g>
                );
              })}

              <rect x={432} y={5} width={196} height={18} rx={4} fill="var(--cw-stage-bg)" />
              <line x1={438} x2={456} y1={14} y2={14} stroke="var(--cw-accent)" strokeWidth={2.4} />
              <text x={460} y={17.5} className="cw-svg-tag" style={{ fill: "var(--cw-accent)", fontSize: 10.5 }}>Reno</text>
              {mode === "compare" && (
                <>
                  <line x1={496} x2={514} y1={14} y2={14} stroke="var(--cw-contrast)" strokeWidth={2} strokeDasharray="5 2" />
                  <text x={518} y={17.5} className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 10.5 }}>Tahoe</text>
                </>
              )}
              <line x1={558} x2={574} y1={14} y2={14} stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="4 3" />
              <text x={578} y={17.5} className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>ssthresh</text>
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">Reno avg throughput</span>
              <span className="cw-metric-v cw-accent">{fmtNum(renoMbps, 2)} Mbps ({fmtNum(avgRenoCwnd, 1)} MSS)</span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">{mode === "compare" ? "Tahoe avg throughput" : "Loss rate L"}</span>
              <span className="cw-metric-v cw-contrast">
                {mode === "compare" ? `${fmtNum(tahoeMbps, 2)} Mbps (${fmtNum(avgTahoeCwnd, 1)} MSS)` : lossCount > 0 ? `${fmtNum(lossRate * 100, 2)}% (${lossCount}/${totalRenoSegs})` : "0% (no loss)"}
              </span>
            </div>
            <div className="cw-metric">
              <span className="cw-metric-k">Mathis <CourseMath tex={"\\frac{1.22\\,\\text{MSS}}{\\text{RTT}\\sqrt{L}}"} /></span>
              <span className="cw-metric-v">{mathisMbps !== null ? `${fmtNum(mathisMbps, 2)} Mbps` : "Unbounded (L = 0)"}</span>
            </div>
          </div>
          <p className="cw-note">
            Click any RTT round on the chart to cycle None → 3-Dup-ACK → Timeout. Reno halves cwnd on 3-Dup-ACK (Fast Recovery) and only resets to 1 MSS on Timeout; Tahoe drops to 1 MSS on both.
          </p>
        </>
      ) : (
        <>
          <div className="cw-controls">
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Flow 1 initial rate <CourseMath tex={"x_1(0)"} /></span>
                <span className="cw-control-val">{flow1Start} Mbps</span>
              </div>
              <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={1} max={15} step={1} value={flow1Start} aria-label="Flow 1 initial throughput" onChange={(e) => setFlow1Start(Number(e.target.value))} />
            </div>
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Flow 2 initial rate <CourseMath tex={"x_2(0)"} /></span>
                <span className="cw-control-val">{flow2Start} Mbps</span>
              </div>
              <input type="range" className="cw-slider" style={{ minHeight: 44 }} min={1} max={15} step={1} value={flow2Start} aria-label="Flow 2 initial throughput" onChange={(e) => setFlow2Start(Number(e.target.value))} />
            </div>
          </div>

          <div className="cw-stage">
            <svg viewBox="0 0 640 268" className="cw-svg" role="img" aria-label="AIMD two-flow fairness phase plot">
              <PlotGridAndAxes plot={fairPlot} xTicks={[0, 5, 10, 15, 20]} yTicks={[0, 5, 10, 15, 20]} xAxisLabel="Flow 1 throughput x₁ (Mbps)" yAxisLabel="Flow 2 x₂ (Mbps)" xAxisLabelAlign="center" />
              <line x1={fairPlot.sx(0)} y1={fairPlot.sy(CAP_MBPS)} x2={fairPlot.sx(CAP_MBPS)} y2={fairPlot.sy(0)} stroke="var(--cw-contrast)" strokeWidth={1.8} strokeDasharray="6 4" />
              <rect x={fairPlot.sx(13.2) - 42} y={fairPlot.sy(8.5) - 10} width={84} height={15} rx={3} fill="var(--cw-stage-bg)" />
              <text x={fairPlot.sx(13.2)} y={fairPlot.sy(8.5) + 1} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 10.5 }}>x₁ + x₂ = C</text>

              <line x1={fairPlot.sx(0)} y1={fairPlot.sy(0)} x2={fairPlot.sx(CAP_MBPS)} y2={fairPlot.sy(CAP_MBPS)} stroke="var(--cw-positive)" strokeWidth={1.5} strokeDasharray="4 4" />
              <rect x={fairPlot.sx(15.6) - 24} y={fairPlot.sy(17.5) - 10} width={48} height={15} rx={3} fill="var(--cw-stage-bg)" />
              <text x={fairPlot.sx(15.6)} y={fairPlot.sy(17.5) + 1} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontSize: 10.5 }}>x₁ = x₂</text>

              <path d={aimdPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} />
              {aimdTrail.map(([x, y], idx) => (
                <circle key={idx} cx={fairPlot.sx(x)} cy={fairPlot.sy(y)} r={idx === 0 ? 5 : 3.2} fill={idx === 0 ? "var(--cw-contrast)" : "var(--card)"} stroke={idx === 0 ? "var(--cw-contrast)" : "var(--cw-accent)"} strokeWidth={1.7} />
              ))}

              <circle cx={fairPlot.sx(10)} cy={fairPlot.sy(10)} r={5.5} fill="var(--cw-positive)" stroke="var(--card)" strokeWidth={1.5} />
              <rect x={fairPlot.sx(10) - 34} y={fairPlot.sy(10) - 24} width={68} height={15} rx={3} fill="var(--cw-stage-bg)" />
              <text x={fairPlot.sx(10)} y={fairPlot.sy(10) - 13} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-positive)", fontSize: 10.5, fontWeight: 600 }}>Fair (10, 10)</text>
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric"><span className="cw-metric-k">Initial Jain fairness</span><span className="cw-metric-v cw-contrast">{fmtNum(startJain, 3)}</span></div>
            <div className="cw-metric"><span className="cw-metric-k">After 6 AIMD cycles</span><span className="cw-metric-v cw-positive">{fmtNum(endJain, 4)}</span></div>
            <div className="cw-metric"><span className="cw-metric-k">Final peak split</span><span className="cw-metric-v cw-accent">({fmtNum(finalPt[0], 2)}, {fmtNum(finalPt[1], 2)}) Mbps</span></div>
          </div>
          <p className="cw-note">
            Additive Increase moves parallel to the 45° fairness line (+1, +1) while Multiplicative Decrease halves toward the origin, shrinking asymmetry by 50% every congestion cycle.
          </p>
        </>
      )}
    </div>
  );
}
