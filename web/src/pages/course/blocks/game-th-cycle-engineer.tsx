import { useEffect, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, ShieldAlert, Wrench, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, type PlotViewport } from "./game-shared";

type RoundKind = "carnot" | "heatpump" | "otto" | "fridge";

interface CycleRound {
  id: string;
  title: string;
  kind: RoundKind;
  isScam: boolean;
  promptMd: string;
  fixedTh: number;
  fixedTc: number;
  fixedR: number;
  tune1: "th" | "tc" | "r";
  p1Label: string;
  p1Unit: string;
  p1Range: [number, number, number, number]; // [min, max, step, init]
  p2Range?: [number, number, number, number]; // optional second slider for r
  targetPrimary: number;
  primaryTol: number;
  primaryUnit: string;
  primaryMinOnly?: boolean;
  targetWork?: number;
  workTol?: number;
  workMinOnly?: boolean;
  maxSafeR?: number;
  explanation: string;
}

const TAP = { minHeight: 44 };
const R_GAS = 8.3145;

const ROUNDS: CycleRound[] = [
  {
    id: "geo-carnot", title: "Round 1 · Geothermal Carnot Turbine", kind: "carnot", isScam: false,
    promptMd: "With river sink fixed at $T_c = 300\\,\\text{K}$ and expansion ratio $r_{\\text{iso}} = 2.5$, tune boiler temperature $T_h$ to hit Carnot efficiency $\\eta = 50\\%$ ($\\pm 2.5\\%$) and net work $W \\ge 2.20\\,\\text{kJ/mol}$.",
    fixedTh: 600, fixedTc: 300, fixedR: 2.5, tune1: "th", p1Label: "Boiler Th", p1Unit: "K", p1Range: [360, 800, 10, 420],
    targetPrimary: 50, primaryTol: 2.5, primaryUnit: "%", targetWork: 2.2, workMinOnly: true,
    explanation: "$\\eta = 1 - T_c/T_h = 0.50$ solves to $T_h = 600\\,\\text{K}$, delivering $W = R(T_h - T_c)\\ln(2.5) = 2.29\\,\\text{kJ/mol}$.",
  },
  {
    id: "scam-ocean", title: "Round 2 · Startup Pitch: Super-Carnot Boiler", kind: "carnot", isScam: true,
    promptMd: "A startup pitches a steady-state power plant rejecting heat at $T_c = 300\\,\\text{K}$ with boiler metallurgy capped at $T_h \\le 520\\,\\text{K}$, promising **$\\eta \\ge 60\\%$** thermal efficiency. Tune $T_h$ to test feasibility or reject the pitch!",
    fixedTh: 520, fixedTc: 300, fixedR: 2.2, tune1: "th", p1Label: "Boiler Th", p1Unit: "K", p1Range: [360, 520, 10, 440],
    targetPrimary: 60, primaryTol: 0, primaryUnit: "%", primaryMinOnly: true,
    explanation: "Even at the maximum allowed $T_h = 520\\,\\text{K}$, the Carnot ceiling is $1 - 300/520 = 42.3\\% < 60\\%$. Promising $60\\%$ violates the **Second Law** ($\\Delta S_{\\text{univ}} < 0$).",
  },
  {
    id: "arctic-hp", title: "Round 3 · Geothermal Cabin Heat Pump", kind: "heatpump", isScam: false,
    promptMd: "A reversible heat pump warms a cabin at $T_h = 300\\,\\text{K}$. Tune the ground-loop source temperature $T_c$ to lock onto $\\text{COP}_{HP} = 7.5$ ($\\pm 0.6$).",
    fixedTh: 300, fixedTc: 260, fixedR: 2.0, tune1: "tc", p1Label: "Ground Tc", p1Unit: "K", p1Range: [220, 280, 2, 230],
    targetPrimary: 7.5, primaryTol: 0.6, primaryUnit: "",
    explanation: "$\\text{COP}_{HP} = T_h/(T_h - T_c) = 7.5$ gives $T_h - T_c = 40\\,\\text{K}$, so $T_c = 260\\,\\text{K}$ delivers $7.5\\,\\text{J}$ of heat per $1\\,\\text{J}$ of electricity.",
  },
  {
    id: "otto-piston", title: "Round 4 · High-Compression Otto Engine", kind: "otto", isScam: false,
    promptMd: "For an air-standard ideal Otto cycle ($\\gamma = 1.40$), tune compression ratio $r = V_1/V_2$ to hit $\\eta_{\\text{Otto}} = 1 - r^{1-\\gamma} = 60\\%$ ($\\pm 2\\%$) while staying below the fuel-knock ceiling $r \\le 11.5$.",
    fixedTh: 700, fixedTc: 300, fixedR: 10.0, tune1: "r", p1Label: "Ratio r", p1Unit: "×", p1Range: [4.0, 14.0, 0.5, 5.0],
    targetPrimary: 60, primaryTol: 2.0, primaryUnit: "%", maxSafeR: 11.5,
    explanation: "Solving $1 - r^{-0.4} = 0.60$ yields $r = 0.40^{-2.5} \\approx 9.9$ (so $r = 10.0$ gives $\\eta = 60.2\\%$, safely below knock).",
  },
  {
    id: "scam-cryo", title: "Round 5 · Cryo-Freezer Efficiency Audit", kind: "fridge", isScam: true,
    promptMd: "A vendor claims a steady-state cryocooler holds liquid nitrogen at $T_c = 80\\,\\text{K}$ while exhausting to a lab ($T_h \\in [280, 340]\\,\\text{K}$) with **$\\text{COP}_R \\ge 0.65$**. Audit the Carnot limit!",
    fixedTh: 320, fixedTc: 80, fixedR: 2.0, tune1: "th", p1Label: "Lab Sink Th", p1Unit: "K", p1Range: [280, 340, 5, 320],
    targetPrimary: 0.65, primaryTol: 0, primaryUnit: "", primaryMinOnly: true,
    explanation: "Even at the coolest allowed lab $T_h = 280\\,\\text{K}$, a reversible fridge maxes out at $\\text{COP}_R = 80/(280-80) = 0.40 < 0.65$. Reject this Second-Law violation!",
  },
  {
    id: "dual-plant", title: "Round 6 · Dual-Spec Coastal Power Plant", kind: "carnot", isScam: false,
    promptMd: "With ocean sink $T_c = 300\\,\\text{K}$, tune **both** boiler $T_h$ and isothermal ratio $r_{\\text{iso}}$ to simultaneously hit $\\eta = 60\\%$ ($\\pm 2.5\\%$) and net work $W = 4.0\\,\\text{kJ/mol}$ ($\\pm 0.35\\,\\text{kJ/mol}$).",
    fixedTh: 750, fixedTc: 300, fixedR: 2.9, tune1: "th", p1Label: "Boiler Th", p1Unit: "K", p1Range: [450, 880, 10, 500], p2Range: [1.5, 4.0, 0.1, 1.7],
    targetPrimary: 60, primaryTol: 2.5, primaryUnit: "%", targetWork: 4.0, workTol: 0.35,
    explanation: "$\\eta = 1 - 300/T_h = 60\\%$ sets $T_h = 750\\,\\text{K}$, and $W = R(450)\\ln(r_{\\text{iso}}) = 4.0\\,\\text{kJ/mol}$ solves to $r_{\\text{iso}} \\approx 2.91$.",
  },
];

function SliderRow({
  label, valText, min, max, step, value, disabled, onChange,
}: {
  label: string; valText: string; min: number; max: number; step: number;
  value: number; disabled: boolean; onChange: (n: number) => void;
}) {
  const bump = (dir: -1 | 1) => onChange(Math.max(min, Math.min(max, Number((value + dir * step).toFixed(2)))));
  return (
    <div className="cb-game-slider-row">
      <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={disabled || value <= min} aria-label={`Decrease ${label}`} onClick={() => bump(-1)}>−</button>
      <input type="range" className="cb-game-slider" style={TAP} min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
      <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={disabled || value >= max} aria-label={`Increase ${label}`} onClick={() => bump(1)}>+</button>
      <span className="cb-game-readout">{valText}</span>
    </div>
  );
}

function CycleStageSvg({
  round, th, tc, ratio, primaryVal, workKj, primaryOk, secondaryOk,
}: {
  round: CycleRound; th: number; tc: number; ratio: number;
  primaryVal: number; workKj: number; primaryOk: boolean; secondaryOk: boolean;
}) {
  const vp: PlotViewport = { width: 280, height: 184, padL: 36, padR: 12, padT: 24, padB: 26, xMin: 0, xMax: 12, yMin: 0, yMax: 8 };
  const { toX, toY } = makeProjector(vp);

  const loopPath = useMemo(() => {
    if (round.kind === "carnot") {
      const g = 5 / 3;
      const af = Math.pow(th / tc, 1 / (g - 1));
      const v2 = ratio;
      const v4 = Math.min(11.4, af);
      const v3 = Math.min(11.6, v2 * af);
      const scale = Math.max(1, v3 / 11.2);
      const pts: string[] = [];
      const addSeg = (va: number, vb: number, fn: (v: number) => number, first: boolean) => {
        for (let i = first ? 0 : 1; i <= 20; i++) {
          const v = va + ((vb - va) * i) / 20;
          pts.push(`${pts.length === 0 ? "M" : "L"}${toX(v / scale).toFixed(1)},${toY(Math.min(7.8, fn(v))).toFixed(1)}`);
        }
      };
      const p2 = (R_GAS * th) / (1000 * v2);
      const p4 = (R_GAS * tc) / (1000 * v4);
      addSeg(1, v2, (v) => (R_GAS * th) / (1000 * v), true);
      addSeg(v2, v3, (v) => p2 * Math.pow(v2 / v, g), false);
      addSeg(v3, v4, (v) => (R_GAS * tc) / (1000 * v), false);
      addSeg(v4, 1, (v) => p4 * Math.pow(v4 / v, g), false);
      return `${pts.join(" ")} Z`;
    }
    if (round.kind === "otto") {
      const g = 1.4;
      const v2 = 10.5 / ratio;
      const pts: string[] = [];
      for (let i = 0; i <= 24; i++) {
        const v = v2 + ((10.5 - v2) * i) / 24;
        pts.push(`${i === 0 ? "M" : "L"}${toX(v).toFixed(1)},${toY(Math.min(7.7, 1.155 * Math.pow(10.5 / v, g))).toFixed(1)}`);
      }
      for (let i = 24; i >= 0; i--) {
        const v = v2 + ((10.5 - v2) * i) / 24;
        pts.push(`L${toX(v).toFixed(1)},${toY(Math.min(7.7, 0.55 * Math.pow(10.5 / v, g))).toFixed(1)}`);
      }
      return `${pts.join(" ")} Z`;
    }
    return "";
  }, [round.kind, th, tc, ratio, toX, toY]);

  const meterMax = round.kind === "heatpump" ? 12 : round.kind === "fridge" ? 1.0 : 100;
  const barW = 196;
  const valFrac = Math.min(1, Math.max(0, primaryVal / meterMax));
  const loFrac = Math.min(1, Math.max(0, (round.targetPrimary - round.primaryTol) / meterMax));
  const hiFrac = Math.min(1, Math.max(0, (round.primaryMinOnly ? meterMax : round.targetPrimary + round.primaryTol) / meterMax));
  const badgeColor = primaryOk && secondaryOk ? "var(--cb-sage)" : round.isScam ? "var(--cb-rose)" : "var(--cb-amber)";
  const metricName = round.kind === "heatpump" ? "COP (HP)" : round.kind === "fridge" ? "COP (Fridge)" : "Efficiency η";
  const targetStr = round.primaryMinOnly ? `≥ ${round.targetPrimary}${round.primaryUnit}` : `${round.targetPrimary}${round.primaryUnit}`;
  const liveStr = round.primaryUnit === "%" ? `${primaryVal.toFixed(1)}%` : primaryVal.toFixed(2);
  const workSpec = round.workMinOnly ? `≥ ${round.targetWork}` : `${round.targetWork} ± ${round.workTol}`;
  const knockMsg = secondaryOk ? `safe ≤ ${round.maxSafeR}` : "ENGINE KNOCK!";

  return (
    <svg className="cb-game-svg" viewBox="0 0 540 190" role="img" aria-label={`Live cycle schematic and telemetry for ${round.title}`}>
      {round.kind === "carnot" || round.kind === "otto" ? (
        <g>
          <text x={36} y={16} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>
            {round.kind === "carnot" ? "Live Carnot P–V Loop" : "Live Otto P–V Loop (γ = 1.4)"}
          </text>
          <rect x={vp.padL} y={vp.padT} width={vp.width - vp.padL - vp.padR} height={vp.height - vp.padT - vp.padB} fill="var(--card)" stroke="var(--border)" />
          <path d={loopPath} fill={primaryOk && secondaryOk ? "var(--cb-sage-soft)" : "var(--cb-teal-soft)"} stroke={primaryOk && secondaryOk ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={2.2} />
          <text x={vp.padL + 8} y={vp.padT + 15} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>P</text>
          <text x={vp.width - vp.padR - 4} y={vp.height - 8} textAnchor="end" style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>Volume V</text>
        </g>
      ) : (
        <g>
          <text x={16} y={16} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>
            {round.kind === "heatpump" ? "Reversible Heat Pump Flow" : "Cryo-Refrigerator Audit"}
          </text>
          <rect x={16} y={28} width={250} height={36} rx={6} fill="var(--cb-amber-soft)" stroke="var(--cb-amber)" />
          <text x={141} y={50} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Hot Sink Th = {th} K</text>
          <rect x={78} y={80} width={126} height={34} rx={6} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={1.6} />
          <text x={141} y={101} textAnchor="middle" style={{ fill: "var(--cb-teal)", fontSize: 11, fontWeight: 700 }}>
            {round.kind === "heatpump" ? "Heat Pump (W in)" : "Cryocooler (W in)"}
          </text>
          <line x1={141} y1={130} x2={141} y2={114} stroke="var(--cb-teal)" strokeWidth={2} />
          <line x1={141} y1={80} x2={141} y2={64} stroke="var(--cb-amber)" strokeWidth={2} />
          <rect x={16} y={132} width={250} height={36} rx={6} fill="var(--cb-teal-soft)" stroke="var(--cb-teal)" />
          <text x={141} y={154} textAnchor="middle" style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Cold Source Tc = {tc} K</text>
        </g>
      )}

      <rect x={296} y={24} width={230} height={154} rx={8} fill="var(--card)" stroke="var(--border)" />
      <text x={312} y={44} style={{ fill: "var(--foreground)", fontSize: 11.5, fontWeight: 600 }}>Live Spec Telemetry</text>
      <text x={312} y={66} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>{metricName} · Target {targetStr}</text>
      <rect x={312} y={76} width={barW} height={18} rx={3} fill="color-mix(in oklab, var(--foreground) 8%, transparent)" />
      <rect x={312 + loFrac * barW} y={73} width={Math.max(5, (hiFrac - loFrac) * barW)} height={24} rx={2} fill="var(--cb-sage-soft)" stroke="var(--cb-sage)" strokeWidth={1.2} />
      <rect x={312} y={79} width={Math.max(4, valFrac * barW)} height={12} rx={2} fill={badgeColor} />
      <text x={312} y={114} style={{ fill: badgeColor, fontSize: 12, fontWeight: 700, fontFamily: "var(--font-mono)" }}>Live: {liveStr}</text>

      {round.targetWork !== undefined && (
        <text x={312} y={136} style={{ fill: secondaryOk ? "var(--cb-sage)" : "var(--muted-foreground)", fontSize: 11, fontFamily: "var(--font-mono)" }}>
          Work W = {workKj.toFixed(2)} kJ/mol ({workSpec})
        </text>
      )}
      {round.maxSafeR !== undefined && (
        <text x={312} y={136} style={{ fill: secondaryOk ? "var(--cb-sage)" : "var(--cb-rose)", fontSize: 11, fontFamily: "var(--font-mono)" }}>
          Ratio r = {ratio.toFixed(1)}× ({knockMsg})
        </text>
      )}
      <text x={312} y={162} style={{ fill: "var(--muted-foreground)", fontSize: 10.5 }}>
        {round.isScam ? "Check Carnot ceiling at slider max!" : primaryOk && secondaryOk ? "Specs locked — ready to deploy!" : "Tune parameters into green band"}
      </text>
    </svg>
  );
}

export function ThCycleEngineerGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [p1, setP1] = useState(ROUNDS[0].p1Range[3]);
  const [p2, setP2] = useState(ROUNDS[0].p2Range?.[3] ?? ROUNDS[0].fixedR);
  const [submitted, setSubmitted] = useState<null | { correct: boolean; note: string }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[idx];
  const maxScore = ROUNDS.length;

  useEffect(() => {
    const r = ROUNDS[idx];
    setP1(r.p1Range[3]);
    setP2(r.p2Range?.[3] ?? r.fixedR);
    setSubmitted(null);
  }, [idx]);

  const th = round.tune1 === "th" ? p1 : round.fixedTh;
  const tc = round.tune1 === "tc" ? p1 : round.fixedTc;
  const ratio = round.tune1 === "r" ? p1 : round.p2Range ? p2 : round.fixedR;

  const primaryVal =
    round.kind === "carnot"
      ? (1 - tc / th) * 100
      : round.kind === "otto"
        ? (1 - Math.pow(ratio, -0.4)) * 100
        : round.kind === "heatpump"
          ? th / Math.max(1, th - tc)
          : tc / Math.max(1, th - tc);

  const workKj = (R_GAS * (th - tc) * Math.log(Math.max(1.01, ratio))) / 1000;
  const primaryOk = round.primaryMinOnly
    ? primaryVal >= round.targetPrimary
    : Math.abs(primaryVal - round.targetPrimary) <= round.primaryTol;
  const secondaryOk =
    round.targetWork !== undefined
      ? round.workMinOnly
        ? workKj >= round.targetWork
        : Math.abs(workKj - round.targetWork) <= (round.workTol ?? 0.35)
      : round.maxSafeR !== undefined
        ? ratio <= round.maxSafeR
        : true;
  const allLocked = primaryOk && secondaryOk;

  const evaluate = (rejectedAsScam: boolean) => {
    if (submitted) return;
    const correct = round.isScam ? rejectedAsScam : !rejectedAsScam && allLocked;
    const note = round.isScam
      ? correct
        ? `Scam rejected! ${round.explanation}`
        : `You approved an impossible machine! ${round.explanation}`
      : rejectedAsScam
        ? `False alarm — this design IS feasible! ${round.explanation}`
        : correct
          ? `Spec locked! ${round.explanation}`
          : `Off spec (${round.primaryUnit === "%" ? `${primaryVal.toFixed(1)}%` : primaryVal.toFixed(2)}). ${round.explanation}`;
    setSubmitted({ correct, note });
    setScore((s) => (correct ? s + 1 : s));
    setStreak((st) => (correct ? st + 1 : 0));
  };

  const handleNext = () => {
    if (idx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setIdx((i) => i + 1);
    }
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Thermal Physics Mini-Game · Cycle Engineering</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Round {idx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView
          score={score} maxScore={maxScore} bestScore={savedBest}
          summary="You tuned Carnot turbines, geothermal heat pumps, and Otto pistons while catching impossible Second-Law perpetual-motion claims."
          onRestart={() => { setIdx(0); setScore(0); setStreak(0); setP1(ROUNDS[0].p1Range[3]); setP2(ROUNDS[0].p2Range?.[3] ?? ROUNDS[0].fixedR); setSubmitted(null); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{round.title}</span>
            <span className="cb-pill cb-pill-teal cb-tabular">Th = {th} K · Tc = {tc} K</span>
          </div>
          <div className="cb-game-stage">
            <CycleStageSvg round={round} th={th} tc={tc} ratio={ratio} primaryVal={primaryVal} workKj={workKj} primaryOk={primaryOk} secondaryOk={secondaryOk} />
          </div>
          <div className="cb-game-prompt"><Markdown className="cb-md cb-md-inline">{round.promptMd}</Markdown></div>

          <div className="cb-game-controls">
            <SliderRow
              label={round.p1Label}
              valText={`${round.p1Label} = ${round.p1Range[2] < 1 ? p1.toFixed(1) : p1} ${round.p1Unit}`}
              min={round.p1Range[0]} max={round.p1Range[1]} step={round.p1Range[2]} value={p1}
              disabled={Boolean(submitted)} onChange={setP1}
            />
            {round.p2Range && (
              <SliderRow
                label="Ratio r" valText={`Ratio r = ${p2.toFixed(1)}×`}
                min={round.p2Range[0]} max={round.p2Range[1]} step={round.p2Range[2]} value={p2}
                disabled={Boolean(submitted)} onChange={setP2}
              />
            )}
            {!submitted && (
              <div className="cb-area-meter">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={() => evaluate(false)}>
                  <Wrench size={14} aria-hidden /><span>Lock Design</span>
                </button>
                <button type="button" className="cb-btn" style={{ ...TAP, borderColor: "var(--cb-rose)", color: "var(--cb-rose)" }} onClick={() => evaluate(true)}>
                  <ShieldAlert size={14} aria-hidden /><span>Reject: 2nd-Law Scam</span>
                </button>
              </div>
            )}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{submitted.note}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={TAP} onClick={handleNext}>
                  <span>{idx + 1 >= maxScore ? "See Final Score" : "Next Spec"}</span>
                  <ArrowRight size={14} aria-hidden />
                </button>
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}
