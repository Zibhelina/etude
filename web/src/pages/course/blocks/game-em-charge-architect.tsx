import { useEffect, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface BaseRound {
  label: string;
  promptMd: string;
  min: number;
  max: number;
  step: number;
  init: number;
  target: number;
  tol: number;
  unit: string;
  varName: string;
  explanation: string;
}

type ChargeRound =
  | (BaseRound & { kind: "axis"; tune: "position" | "charge"; q1: number; x1: number; q2Fixed?: number; x2Fixed?: number; xp: number })
  | (BaseRound & { kind: "gauss"; q1: number; qOut: number; targetQEnc: number })
  | (BaseRound & { kind: "torque" });

const ROUNDS: ChargeRound[] = [
  {
    kind: "axis", tune: "position", label: "Symmetric Null Point",
    promptMd: "Fixed $q_1 = +2\\,\\mu\\text{C}$ sits at $x = -2\\,\\text{m}$. Slide $q_2 = +2\\,\\mu\\text{C}$ to make $\\mathbf{E}_{\\text{net}} = 0$ at probe $x_p = 0$.",
    q1: 2, x1: -2, q2Fixed: 2, xp: 0, min: 0.5, max: 4.0, step: 0.25, init: 3.5, target: 2.0, tol: 0.15, unit: "m", varName: "x₂",
    explanation: "Equal positive charges cancel midway: $|x_2 - 0| = |x_1 - 0| = 2.0\\,\\text{m}$, giving $E_1 = +E_2$.",
  },
  {
    kind: "axis", tune: "charge", label: "Inverse-Square Scaling",
    promptMd: "$q_1 = +1\\,\\mu\\text{C}$ sits at $x = -1\\,\\text{m}$, and $q_2$ is fixed twice as far at $x = +2\\,\\text{m}$. Tune $q_2$ so $\\mathbf{E}_{\\text{net}}(0) = 0$.",
    q1: 1, x1: -1, x2Fixed: 2, xp: 0, min: -6, max: 6, step: 0.5, init: 1.0, target: 4.0, tol: 0.2, unit: "μC", varName: "q₂",
    explanation: "Doubling distance cuts field by $2^2 = 4$, so $q_2 / 2^2 = (+1) / 1^2 \\implies q_2 = +4.0\\,\\mu\\text{C}$.",
  },
  {
    kind: "axis", tune: "position", label: "Exterior Null Point",
    promptMd: "$q_1 = +4\\,\\mu\\text{C}$ is fixed at $x = -2\\,\\text{m}$ with probe $x_p = +2\\,\\text{m}$. Position $q_2 = -1\\,\\mu\\text{C}$ so $\\mathbf{E}_{\\text{net}} = 0$.",
    q1: 4, x1: -2, q2Fixed: -1, xp: 2, min: -1.0, max: 1.5, step: 0.25, init: 1.0, target: 0.0, tol: 0.15, unit: "m", varName: "x₂",
    explanation: "$q_1$ is $4\\,\\text{m}$ away ($4/4^2 = 1/4$). Negative $q_2 = -1\\,\\mu\\text{C}$ must be $2\\,\\text{m}$ left of $x_p = 2$, so $x_2 = 0.0\\,\\text{m}$.",
  },
  {
    kind: "axis", tune: "charge", label: "Opposite-Sign Cancellation",
    promptMd: "$q_1 = +9\\,\\mu\\text{C}$ sits at $x = -2\\,\\text{m}$ and $q_2$ sits at $x = -1\\,\\text{m}$. Tune $q_2$ to cancel the field at $x_p = +1\\,\\text{m}$.",
    q1: 9, x1: -2, x2Fixed: -1, xp: 1, min: -6, max: 6, step: 0.5, init: 1.5, target: -4.0, tol: 0.2, unit: "μC", varName: "q₂",
    explanation: "$E_1 = +9/3^2 = +1$ rightward. At distance $2\\,\\text{m}$, $q_2 / 2^2 = -1 \\implies q_2 = -4.0\\,\\mu\\text{C}$.",
  },
  {
    kind: "gauss", label: "Gaussian Flux Match",
    promptMd: "Inside the Gaussian sphere sit $q_1 = +2\\,\\mu\\text{C}$ and $q_2$, while $q_{\\text{out}} = +5\\,\\mu\\text{C}$ sits outside. Tune $q_2$ for net flux $\\Phi_E = +5\\,\\mu\\text{C}/\\varepsilon_0$.",
    q1: 2, qOut: 5, targetQEnc: 5, min: -6, max: 6, step: 0.5, init: -1.0, target: 3.0, tol: 0.2, unit: "μC", varName: "q₂",
    explanation: "By Gauss's law $\\Phi_E = Q_{\\text{enc}}/\\varepsilon_0$, exterior $q_{\\text{out}}$ contributes zero net flux. We need $2 + q_2 = 5 \\implies q_2 = +3.0\\,\\mu\\text{C}$.",
  },
  {
    kind: "torque", label: "Dipole Torque Equilibrium",
    promptMd: "Rotate the electric dipole angle $\\theta$ in uniform rightward field $\\mathbf{E}$ to reach **stable** minimum-energy equilibrium ($\\tau = 0$, minimum $U$).",
    min: -180, max: 180, step: 5, init: 125, target: 0, tol: 5, unit: "°", varName: "θ",
    explanation: "$\\tau = -pE\\sin\\theta$ vanishes at $0^\\circ$ and $\\pm 180^\\circ$, but $U = -pE\\cos\\theta$ is minimized only when $\\mathbf{p}$ aligns with $\\mathbf{E}$ at $\\theta = 0^\\circ$.",
  },
];

const KE = 8.988;
const chargeFill = (q: number) => (q > 0 ? "var(--cb-amber)" : q < 0 ? "var(--cb-teal)" : "var(--muted-foreground)");
const mapX = (x: number) => 34 + ((x + 3) / 7.4) * 452;

export function EmChargeArchitectGame({
  gameId,
  title,
  subtitle,
  savedBest,
  onComplete,
}: {
  gameId: string;
  title: string;
  subtitle: string;
  savedBest: number;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [val, setVal] = useState(ROUNDS[0].init);
  const [submitted, setSubmitted] = useState<null | { correct: boolean; note: string }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  useEffect(() => {
    setVal(ROUNDS[roundIdx].init);
    setSubmitted(null);
  }, [roundIdx]);

  const stepVal = (dir: -1 | 1) => {
    if (submitted) return;
    setVal(Math.max(round.min, Math.min(round.max, Number((val + dir * round.step).toFixed(2)))));
  };

  let liveMetric = "";
  let axisState: { q2: number; x2: number; eNet: number } | null = null;
  if (round.kind === "axis") {
    const q2 = round.tune === "charge" ? val : (round.q2Fixed ?? 0);
    const x2 = round.tune === "position" ? val : (round.x2Fixed ?? 0);
    const d1 = round.xp - round.x1;
    const d2 = round.xp - x2;
    const eNet = (KE * round.q1 * Math.sign(d1)) / Math.max(0.09, d1 * d1) + (KE * q2 * Math.sign(d2)) / Math.max(0.09, d2 * d2);
    axisState = { q2, x2, eNet };
    liveMetric = Math.abs(eNet) < 0.05 ? "E_net = 0.00 kN/C" : `E_net = ${eNet > 0 ? "+" : ""}${eNet.toFixed(2)} kN/C`;
  } else if (round.kind === "gauss") {
    const qEnc = round.q1 + val;
    liveMetric = `Φ_E = ${qEnc >= 0 ? "+" : ""}${qEnc.toFixed(1)} μC/ε₀`;
  } else {
    const rad = (val * Math.PI) / 180;
    liveMetric = `τ = ${(-10 * Math.sin(rad)).toFixed(1)} mN·m · U = ${(-10 * Math.cos(rad)).toFixed(1)} mJ`;
  }

  const handleLock = () => {
    if (submitted) return;
    const ok = Math.abs(val - round.target) <= round.tol + 1e-9;
    const note =
      round.kind === "torque" && !ok && Math.abs(Math.abs(val) - 180) <= 5
        ? `At $\\theta = \\pm 180^\\circ$, torque $\\tau = 0$ is **unstable** ($U = +10\\,\\text{mJ}$ maximum). ${round.explanation}`
        : round.explanation;
    setSubmitted({ correct: ok, note });
    if (ok) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else {
      setStreak(0);
    }
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
    }
  };

  const handleRestart = () => {
    setRoundIdx(0);
    setScore(0);
    setStreak(0);
    setVal(ROUNDS[0].init);
    setSubmitted(null);
    setDone(false);
  };

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>E&amp;M Mini-Game · Charge Architect</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Round {roundIdx + 1} / {maxScore}</span>}
          {streak > 0 && !done && <span className="cb-pill cb-pill-teal cb-tabular"><Flame size={12} aria-hidden /><span>{streak} streak</span></span>}
          <span className="cb-pill cb-tabular">Score {score} / {maxScore}</span>
          {savedBest > 0 && <span className="cb-pill cb-tabular">Best {Math.max(savedBest, done ? score : 0)}/{maxScore}</span>}
        </div>
      </header>

      {done ? (
        <GameCompleteView score={score} maxScore={maxScore} bestScore={savedBest} summary="You balanced Coulomb fields, matched Gaussian enclosed flux, and oriented dipoles to minimum energy." onRestart={handleRestart} />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 520 205" role="img" aria-label={`Electrostatics puzzle stage: ${round.label}`}>
              {round.kind === "axis" && axisState && (() => {
                const cy = 112;
                const px1 = mapX(round.x1);
                const px2 = mapX(axisState.x2);
                const pxp = mapX(round.xp);
                const dir = Math.sign(axisState.eNet);
                const len = Math.min(72, Math.log10(1 + Math.abs(axisState.eNet) * 0.6) * 58);
                const balanced = Math.abs(axisState.eNet) < 0.15;
                return (
                  <>
                    <line x1={28} x2={492} y1={cy} y2={cy} stroke="var(--border)" strokeWidth={1.6} />
                    {[-2, -1, 0, 1, 2, 3, 4].map((t) => (
                      <g key={t}>
                        <line x1={mapX(t)} x2={mapX(t)} y1={cy - 5} y2={cy + 5} stroke="var(--muted-foreground)" strokeWidth={1.1} />
                        <text x={mapX(t)} y={cy + 22} textAnchor="middle" fill="var(--muted-foreground)" fontSize={11} fontFamily="var(--font-mono)">{t}m</text>
                      </g>
                    ))}
                    <circle cx={px1} cy={cy} r={16} fill={chargeFill(round.q1)} stroke="var(--card)" strokeWidth={2} />
                    <text x={px1} y={cy + 4} textAnchor="middle" fill="var(--card)" fontSize={12} fontWeight={700}>{round.q1 > 0 ? `+${round.q1}` : round.q1}</text>
                    <text x={px1} y={cy - 24} textAnchor="middle" fill="var(--muted-foreground)" fontSize={11}>q₁ (fixed)</text>
                    <circle cx={px2} cy={cy} r={16} fill={chargeFill(axisState.q2)} stroke="var(--foreground)" strokeWidth={2} strokeDasharray="3 2" />
                    <text x={px2} y={cy + 4} textAnchor="middle" fill="var(--card)" fontSize={12} fontWeight={700}>{axisState.q2 > 0 ? `+${axisState.q2}` : axisState.q2}</text>
                    <text x={px2} y={cy - 24} textAnchor="middle" fill="var(--foreground)" fontSize={11} fontWeight={600}>q₂ (tune)</text>
                    <circle cx={pxp} cy={cy} r={7} fill="var(--card)" stroke={balanced ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={2.5} />
                    <text x={pxp} y={cy + 42} textAnchor="middle" fill={balanced ? "var(--cb-sage)" : "var(--cb-teal)"} fontSize={11.5} fontWeight={600}>Probe P</text>
                    {!balanced && len > 5 && (
                      <g stroke="var(--cb-rose)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round">
                        <line x1={pxp} y1={cy - 44} x2={pxp + dir * len} y2={cy - 44} />
                        <path d={`M${(pxp + dir * (len - 7)).toFixed(1)},${cy - 49}L${(pxp + dir * len).toFixed(1)},${cy - 44}L${(pxp + dir * (len - 7)).toFixed(1)},${cy - 39}`} fill="none" />
                      </g>
                    )}
                    <text x={pxp} y={cy - 58} textAnchor="middle" fill={balanced ? "var(--cb-sage)" : "var(--foreground)"} fontSize={12} fontWeight={600} fontFamily="var(--font-mono)">
                      {balanced ? "E_net ≈ 0" : `E_net ${dir > 0 ? "→" : "←"}`}
                    </text>
                  </>
                );
              })()}

              {round.kind === "gauss" && (() => {
                const cx = 215;
                const cy = 104;
                const r = 64;
                const qEnc = round.q1 + val;
                const fluxLen = Math.min(28, Math.abs(qEnc) * 4.2);
                const out = qEnc >= 0;
                const matched = Math.abs(qEnc - round.targetQEnc) < 0.2;
                return (
                  <>
                    <circle cx={cx} cy={cy} r={r} fill="var(--cb-teal-soft)" stroke={matched ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={2.2} strokeDasharray="6 4" />
                    {fluxLen > 3 &&
                      [0, 45, 90, 135, 180, 225, 270, 315].map((deg) => {
                        const rad = (deg * Math.PI) / 180;
                        const ux = Math.cos(rad);
                        const uy = Math.sin(rad);
                        const x1 = cx + ux * (out ? r : r + fluxLen);
                        const y1 = cy + uy * (out ? r : r + fluxLen);
                        const x2 = cx + ux * (out ? r + fluxLen : r);
                        const y2 = cy + uy * (out ? r + fluxLen : r);
                        const dx = out ? ux : -ux;
                        const dy = out ? uy : -uy;
                        return (
                          <g key={deg} stroke={matched ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
                            <line x1={x1} y1={y1} x2={x2} y2={y2} />
                            <path d={`M${(x2 - dx * 5 - dy * 3).toFixed(1)},${(y2 - dy * 5 + dx * 3).toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}L${(x2 - dx * 5 + dy * 3).toFixed(1)},${(y2 - dy * 5 - dx * 3).toFixed(1)}`} fill="none" />
                          </g>
                        );
                      })}
                    <circle cx={cx - 24} cy={cy} r={15} fill={chargeFill(round.q1)} stroke="var(--card)" strokeWidth={2} />
                    <text x={cx - 24} y={cy + 4} textAnchor="middle" fill="var(--card)" fontSize={11.5} fontWeight={700}>+{round.q1}</text>
                    <circle cx={cx + 24} cy={cy} r={15} fill={chargeFill(val)} stroke="var(--foreground)" strokeWidth={2} strokeDasharray="3 2" />
                    <text x={cx + 24} y={cy + 4} textAnchor="middle" fill="var(--card)" fontSize={11.5} fontWeight={700}>{val > 0 ? `+${val}` : val}</text>
                    <circle cx={402} cy={cy} r={15} fill={chargeFill(round.qOut)} stroke="var(--card)" strokeWidth={2} />
                    <text x={402} y={cy + 4} textAnchor="middle" fill="var(--card)" fontSize={11.5} fontWeight={700}>+{round.qOut}</text>
                    <text x={402} y={cy + 32} textAnchor="middle" fill="var(--muted-foreground)" fontSize={11}>q_out (outside)</text>
                    <text x={18} y={20} fill="var(--muted-foreground)" fontSize={11.5} fontWeight={560}>Gaussian Surface · Target Φ_E = +{round.targetQEnc} μC/ε₀</text>
                  </>
                );
              })()}

              {round.kind === "torque" && (() => {
                const cx = 260;
                const cy = 108;
                const rad = (val * Math.PI) / 180;
                const px = cx + Math.cos(rad) * 54;
                const py = cy - Math.sin(rad) * 54;
                const nx = cx - Math.cos(rad) * 54;
                const ny = cy + Math.sin(rad) * 54;
                const stable = Math.abs(val) <= 5;
                return (
                  <>
                    {[44, 86, 128, 170].map((y) => (
                      <g key={y} stroke="var(--border)" strokeWidth={1.3} strokeLinecap="round">
                        <line x1={38} x2={482} y1={y} y2={y} />
                        <path d={`M474,${y - 4}L482,${y}L474,${y + 4}`} fill="none" />
                      </g>
                    ))}
                    <text x={480} y={32} textAnchor="end" fill="var(--muted-foreground)" fontSize={11.5} fontWeight={600}>Uniform E →</text>
                    <line x1={nx} y1={ny} x2={px} y2={py} stroke={stable ? "var(--cb-sage)" : "var(--foreground)"} strokeWidth={3.2} strokeLinecap="round" />
                    <circle cx={nx} cy={ny} r={14} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={2} />
                    <text x={nx} y={ny + 4.5} textAnchor="middle" fill="var(--card)" fontSize={13} fontWeight={700}>−</text>
                    <circle cx={px} cy={py} r={14} fill="var(--cb-amber)" stroke="var(--card)" strokeWidth={2} />
                    <text x={px} y={py + 4.5} textAnchor="middle" fill="var(--card)" fontSize={13} fontWeight={700}>+</text>
                    <circle cx={cx} cy={cy} r={3.5} fill="var(--foreground)" />
                    <text x={18} y={24} fill={stable ? "var(--cb-sage)" : "var(--muted-foreground)"} fontSize={12} fontWeight={600} fontFamily="var(--font-mono)">
                      θ = {val}° {stable ? "· Stable Equilibrium!" : Math.abs(val) === 180 ? "· Unstable!" : ""}
                    </text>
                  </>
                );
              })()}
            </svg>
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          <div className="cb-game-controls">
            <div className="cb-game-slider-row">
              <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={Boolean(submitted) || val <= round.min} aria-label={`Decrease ${round.varName}`} onClick={() => stepVal(-1)}>−</button>
              <input type="range" className="cb-game-slider" style={{ minHeight: 44 }} min={round.min} max={round.max} step={round.step} value={val} disabled={Boolean(submitted)} aria-label={`Adjust ${round.varName}`} onChange={(e) => setVal(Number(e.target.value))} />
              <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={Boolean(submitted) || val >= round.max} aria-label={`Increase ${round.varName}`} onClick={() => stepVal(1)}>+</button>
              <span className="cb-game-readout">{round.varName} = {val > 0 && round.unit === "μC" ? `+${val}` : val} {round.unit}</span>
            </div>
            <div className="cb-area-meter">
              <span className="cb-tabular" style={{ fontFamily: "var(--font-mono)" }}>{liveMetric}</span>
              {!submitted && <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleLock}>Lock Solution</button>}
            </div>
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{submitted.note}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Round"}</span>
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
