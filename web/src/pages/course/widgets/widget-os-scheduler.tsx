import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

type SchedPolicy = "fifo" | "sjf" | "stcf" | "rr" | "mlfq";
type PresetId = "mixed" | "convoy" | "storm";

interface JobSpec { id: string; label: string; arrival: number; burst: number; }
interface GanttSeg { jobId: string; start: number; end: number; level: number; }
interface JobMetrics extends JobSpec { firstRun: number; completion: number; turnaround: number; response: number; }
interface SimResult {
  segments: GanttSeg[];
  metrics: JobMetrics[];
  totalTime: number;
  avgTurn: number;
  avgResp: number;
  switches: number;
  boosts: number[];
}

const POLICIES: Array<{ id: SchedPolicy; label: string }> = [
  { id: "fifo", label: "FIFO" },
  { id: "sjf", label: "SJF" },
  { id: "stcf", label: "STCF" },
  { id: "rr", label: "Round Robin" },
  { id: "mlfq", label: "MLFQ" },
];

const PRESETS: Array<{ id: PresetId; label: string; jobs: JobSpec[] }> = [
  {
    id: "mixed",
    label: "Mixed Interactive+CPU",
    jobs: [
      { id: "J1", label: "Batch", arrival: 0, burst: 40 },
      { id: "J2", label: "UI", arrival: 4, burst: 6 },
      { id: "J3", label: "RPC", arrival: 10, burst: 8 },
      { id: "J4", label: "Build", arrival: 14, burst: 22 },
    ],
  },
  {
    id: "convoy",
    label: "Convoy Effect",
    jobs: [
      { id: "A", label: "Batch", arrival: 0, burst: 100 },
      { id: "B", label: "Short 1", arrival: 10, burst: 10 },
      { id: "C", label: "Short 2", arrival: 10, burst: 10 },
    ],
  },
  {
    id: "storm",
    label: "Short Burst Storm",
    jobs: [
      { id: "J1", label: "DB", arrival: 0, burst: 24 },
      { id: "J2", label: "Auth", arrival: 0, burst: 6 },
      { id: "J3", label: "API", arrival: 0, burst: 12 },
      { id: "J4", label: "Log", arrival: 6, burst: 4 },
      { id: "J5", label: "Cache", arrival: 12, burst: 6 },
    ],
  },
];

const JOB_COLORS = [
  "var(--cw-accent)",
  "var(--cw-contrast)",
  "var(--cw-accent-blue)",
  "var(--cw-positive)",
  "color-mix(in oklab, var(--cw-accent) 52%, var(--cw-contrast))",
];

const MLFQ_SLICE = [20, 10, 5]; // Q0, Q1, Q2
const MLFQ_ALLOT = [Number.POSITIVE_INFINITY, 20, 10];

function simulate(jobs: JobSpec[], policy: SchedPolicy, quantum: number, boostS: number): SimResult {
  const n = jobs.length;
  const rem = jobs.map((j) => j.burst);
  const firstRun = jobs.map(() => -1);
  const completion = jobs.map(() => 0);
  const level = jobs.map(() => 2);
  const sliceUsed = jobs.map(() => 0);
  const allotUsed = jobs.map(() => 0);
  const rrQueue: number[] = [];
  const mlfqQ: [number[], number[], number[]] = [[], [], []];
  const segments: GanttSeg[] = [];
  const boosts: number[] = [];

  let t = 0;
  let done = 0;
  let running = -1;
  let prevJob = -1;
  let switches = 0;

  while (done < n && t < 500) {
    const isBoostTick = policy === "mlfq" && t > 0 && t % boostS === 0;
    if (isBoostTick) {
      boosts.push(t);
      mlfqQ[0].length = 0; mlfqQ[1].length = 0; mlfqQ[2].length = 0;
      running = -1;
      for (let i = 0; i < n; i++) {
        if (jobs[i].arrival <= t && rem[i] > 0) {
          level[i] = 2; sliceUsed[i] = 0; allotUsed[i] = 0; mlfqQ[2].push(i);
        }
      }
    }

    for (let i = 0; i < n; i++) {
      if (jobs[i].arrival !== t) continue;
      if (policy === "rr") rrQueue.push(i);
      if (policy === "mlfq" && !isBoostTick) {
        level[i] = 2; sliceUsed[i] = 0; allotUsed[i] = 0; mlfqQ[2].push(i);
      }
    }

    if (policy === "fifo" || policy === "sjf") {
      if (running !== -1 && rem[running] <= 0) running = -1;
      if (running === -1) {
        for (let i = 0; i < n; i++) {
          if (jobs[i].arrival > t || rem[i] <= 0) continue;
          if (running === -1 || (policy === "sjf" && jobs[i].burst < jobs[running].burst)) running = i;
        }
      }
    } else if (policy === "stcf") {
      if (running !== -1 && rem[running] <= 0) running = -1;
      for (let i = 0; i < n; i++) {
        if (jobs[i].arrival > t || rem[i] <= 0) continue;
        if (running === -1 || rem[i] < rem[running]) running = i;
      }
    } else if (policy === "rr") {
      if (running !== -1 && (rem[running] <= 0 || sliceUsed[running] >= quantum)) {
        if (rem[running] > 0) { sliceUsed[running] = 0; rrQueue.push(running); }
        running = -1;
      }
      if (running === -1 && rrQueue.length > 0) { running = rrQueue.shift()!; sliceUsed[running] = 0; }
    } else {
      if (running !== -1) {
        const lv = level[running];
        if (rem[running] <= 0) running = -1;
        else if (lv > 0 && allotUsed[running] >= MLFQ_ALLOT[lv]) {
          level[running] = lv - 1; allotUsed[running] = 0; sliceUsed[running] = 0;
          mlfqQ[lv - 1].push(running); running = -1;
        } else if (sliceUsed[running] >= MLFQ_SLICE[lv] || (lv < 2 && mlfqQ[2].length > 0) || (lv < 1 && mlfqQ[1].length > 0)) {
          sliceUsed[running] = 0; mlfqQ[lv].push(running); running = -1;
        }
      }
      if (running === -1) {
        const qIdx = mlfqQ[2].length > 0 ? 2 : mlfqQ[1].length > 0 ? 1 : mlfqQ[0].length > 0 ? 0 : -1;
        if (qIdx !== -1) { running = mlfqQ[qIdx].shift()!; sliceUsed[running] = 0; }
      }
    }

    if (running !== -1) {
      if (firstRun[running] === -1) firstRun[running] = t;
      const lvl = policy === "mlfq" ? level[running] : 2;
      const jobId = jobs[running].id;
      const last = segments[segments.length - 1];
      if (last && last.jobId === jobId && last.level === lvl && last.end === t) last.end = t + 1;
      else segments.push({ jobId, start: t, end: t + 1, level: lvl });
      if (prevJob !== -1 && prevJob !== running) switches += 1;
      prevJob = running;
      rem[running] -= 1; sliceUsed[running] += 1; allotUsed[running] += 1;
      if (rem[running] === 0) { completion[running] = t + 1; done += 1; }
    }
    t += 1;
  }

  const metrics: JobMetrics[] = jobs.map((j, i) => ({
    ...j, firstRun: firstRun[i], completion: completion[i],
    turnaround: completion[i] - j.arrival, response: firstRun[i] - j.arrival,
  }));
  return {
    segments, metrics, totalTime: Math.max(1, t), switches, boosts,
    avgTurn: metrics.reduce((s, m) => s + m.turnaround, 0) / n,
    avgResp: metrics.reduce((s, m) => s + m.response, 0) / n,
  };
}

export function OsSchedulerLabWidget({ config }: WidgetProps) {
  const initPolicy: SchedPolicy =
    config?.defaultPolicy === "fifo" || config?.defaultPolicy === "sjf" || config?.defaultPolicy === "stcf" || config?.defaultPolicy === "rr" || config?.defaultPolicy === "mlfq"
      ? config.defaultPolicy : "stcf";

  const [policy, setPolicy] = useState<SchedPolicy>(initPolicy);
  const [presetId, setPresetId] = useState<PresetId>("convoy");
  const [quantum, setQuantum] = useState(6);
  const [boostS, setBoostS] = useState(50);
  const [selectedJob, setSelectedJob] = useState<string | null>(null);

  const preset = PRESETS.find((p) => p.id === presetId) ?? PRESETS[0];
  const sim = useMemo(() => simulate(preset.jobs, policy, quantum, boostS), [preset.jobs, policy, quantum, boostS]);
  const stcfRef = useMemo(() => simulate(preset.jobs, "stcf", quantum, boostS), [preset.jobs, quantum, boostS]);
  const colorById = useMemo(
    () => new Map(preset.jobs.map((j, idx) => [j.id, JOB_COLORS[idx % JOB_COLORS.length]])),
    [preset.jobs],
  );

  const padL = 78;
  const padR = 98;
  const chartW = 540 - padL - padR;
  const laneH = 30;
  const cpuY = 28;
  const lanesTop = 82;
  const svgH = lanesTop + preset.jobs.length * laneH + 34;
  const toX = (t: number) => padL + (clamp(t, 0, sim.totalTime) / sim.totalTime) * chartW;
  const tickStep = sim.totalTime <= 60 ? 10 : 20;
  const ticks: number[] = [];
  for (let v = 0; v <= sim.totalTime; v += tickStep) ticks.push(v);
  if (ticks[ticks.length - 1] !== sim.totalTime) ticks.push(sim.totalTime);

  const activeMetric = sim.metrics.find((m) => m.id === selectedJob) ?? sim.metrics[0];
  const policyInsight =
    policy === "fifo"
      ? `FIFO suffers the convoy effect behind long jobs: avg turnaround ${sim.avgTurn.toFixed(1)} ms vs STCF optimal ${stcfRef.avgTurn.toFixed(1)} ms.`
      : policy === "sjf"
        ? "Non-preemptive SJF orders ready jobs by burst length, but cannot preempt a long job that started before short arrivals."
        : policy === "stcf"
          ? `Preemptive STCF achieves optimal average turnaround (${sim.avgTurn.toFixed(1)} ms) by interrupting long jobs whenever a shorter job arrives.`
          : policy === "rr"
            ? `Round Robin (q = ${quantum} ms) cuts avg response to ${sim.avgResp.toFixed(1)} ms across ${sim.switches} switches, trading off turnaround (${sim.avgTurn.toFixed(1)} ms).`
            : `3-level MLFQ (Q2=5/10, Q1=10/20, Q0=20 ms; boost S = ${boostS} ms) approximates STCF without knowing runtimes upfront.`;

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="CPU scheduling policy">
        {POLICIES.map((p) => (
          <button key={p.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={policy === p.id} onClick={() => setPolicy(p.id)}>
            {p.label}
          </button>
        ))}
      </div>

      <div className="cw-row" role="group" aria-label="Workload presets">
        {PRESETS.map((pr) => (
          <button key={pr.id} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={presetId === pr.id} onClick={() => { setPresetId(pr.id); setSelectedJob(null); }}>
            {pr.label}
          </button>
        ))}
      </div>

      {(policy === "rr" || policy === "mlfq") && (
        <div className="cw-controls">
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                {policy === "rr" ? <>Time quantum <CourseMath tex="q" /></> : <>Priority boost period <CourseMath tex="S" /></>}
              </span>
              <span className="cw-control-val">{policy === "rr" ? quantum : boostS} ms</span>
            </div>
            <input
              type="range"
              className="cw-slider"
              min={policy === "rr" ? 2 : 20}
              max={policy === "rr" ? 20 : 120}
              step={policy === "rr" ? 2 : 10}
              value={policy === "rr" ? quantum : boostS}
              aria-label={policy === "rr" ? "Round Robin time quantum" : "MLFQ priority boost period"}
              onChange={(e) => (policy === "rr" ? setQuantum(Number(e.target.value)) : setBoostS(Number(e.target.value)))}
            />
          </div>
        </div>
      )}

      <div className="cw-stage">
        <svg viewBox={`0 0 540 ${svgH}`} className="cw-svg" role="img" aria-label={`${policy.toUpperCase()} Gantt chart for ${preset.label}`}>
          {ticks.map((v) => {
            const x = toX(v);
            return (
              <g key={`tk-${v}`}>
                <line x1={x} x2={x} y1={cpuY} y2={svgH - 22} stroke="var(--cw-grid)" strokeWidth={1} />
                <text x={x} y={svgH - 7} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--muted-foreground)" }}>{v}</text>
              </g>
            );
          })}

          {policy === "mlfq" && sim.boosts.map((bt) => {
            const bx = toX(bt);
            return (
              <g key={`boost-${bt}`}>
                <line x1={bx} x2={bx} y1={cpuY - 8} y2={svgH - 22} stroke="var(--cw-contrast)" strokeWidth={1.3} strokeDasharray="4 3" />
                <text x={bx} y={16} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)", fontSize: 10 }}>Boost</text>
              </g>
            );
          })}

          <text x={padL - 10} y={cpuY + 18} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--foreground)", fontWeight: 600 }}>CPU</text>
          <rect x={padL} y={cpuY} width={chartW} height={28} fill="var(--card)" stroke="var(--cw-hairline)" strokeWidth={1} />
          {sim.segments.map((seg, i) => {
            const x = toX(seg.start);
            const w = Math.max(1.5, toX(seg.end) - x);
            const fill = colorById.get(seg.jobId) ?? "var(--cw-accent)";
            return (
              <g key={`cpu-${i}`} opacity={selectedJob !== null && selectedJob !== seg.jobId ? 0.35 : 1}>
                <rect x={x} y={cpuY + 1} width={w} height={26} fill={fill} stroke="var(--cw-stage-bg)" strokeWidth={0.8} />
                {w >= 22 && (
                  <text x={x + w / 2} y={cpuY + 18} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--card)", fontSize: 11, fontWeight: 600 }}>
                    {policy === "mlfq" && w >= 40 ? `${seg.jobId}·Q${seg.level}` : seg.jobId}
                  </text>
                )}
              </g>
            );
          })}
          <text x={532} y={cpuY + 18} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11.5 }}>Turn · Resp</text>

          {sim.metrics.map((m, rowIdx) => {
            const y = lanesTop + rowIdx * laneH;
            const col = colorById.get(m.id) ?? "var(--cw-accent)";
            const isSel = activeMetric.id === m.id;
            const toggle = () => setSelectedJob(m.id === selectedJob ? null : m.id);
            return (
              <g key={m.id} role="button" tabIndex={0} aria-label={`Inspect ${m.id} ${m.label}, turnaround ${m.turnaround} ms, response ${m.response} ms`} style={{ cursor: "pointer" }} onClick={toggle} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toggle(); } }}>
                <rect x={4} y={y - 2} width={532} height={laneH - 2} fill={isSel ? "color-mix(in oklab, var(--cw-accent) 8%, transparent)" : "transparent"} />
                <text x={padL - 8} y={y + 16} textAnchor="end" className="cw-svg-tag" style={{ fill: isSel ? "var(--foreground)" : "var(--muted-foreground)", fontWeight: isSel ? 650 : 500, fontSize: 12 }}>
                  {m.id} ({m.label})
                </text>
                <line x1={toX(m.arrival)} x2={toX(m.completion)} y1={y + 12} y2={y + 12} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="3 3" />
                <circle cx={toX(m.arrival)} cy={y + 12} r={3.2} fill="var(--card)" stroke={col} strokeWidth={1.8} />
                {sim.segments.filter((s) => s.jobId === m.id).map((seg, si) => (
                  <rect key={si} x={toX(seg.start)} y={y + 5} width={Math.max(2, toX(seg.end) - toX(seg.start))} height={14} fill={col} stroke="var(--cw-stage-bg)" strokeWidth={0.6} />
                ))}
                <text x={532} y={y + 16} textAnchor="end" className="cw-svg-tick" style={{ fill: isSel ? "var(--foreground)" : "var(--muted-foreground)", fontSize: 12 }}>
                  {m.turnaround} · {m.response} ms
                </text>
              </g>
            );
          })}
          <text x={532} y={svgH - 7} textAnchor="end" className="cw-svg-tag" style={{ fill: "var(--muted-foreground)", fontSize: 11 }}>time (ms)</text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Avg Turnaround <CourseMath tex={"\\overline{T}_{\\text{turn}}"} /></span>
          <span className="cw-metric-v cw-accent">{sim.avgTurn.toFixed(2)} ms</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Avg Response <CourseMath tex={"\\overline{T}_{\\text{resp}}"} /></span>
          <span className="cw-metric-v cw-contrast">{sim.avgResp.toFixed(2)} ms</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Context Switches</span>
          <span className="cw-metric-v">{sim.switches}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">{activeMetric.id} ({activeMetric.label})</span>
          <span className="cw-metric-v">T={activeMetric.turnaround} · R={activeMetric.response} ms</span>
        </div>
      </div>
      <p className="cw-note">{policyInsight}</p>
    </div>
  );
}
