import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, Radio, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, sampleCurvePath, type PlotViewport } from "./game-shared";

interface TunerRound {
  label: string;
  promptMd: string;
  vRms: number;
  tuneReact: "C" | "L";
  tuneR: boolean;
  fixedR: number;
  fixedL: number;
  fixedC: number;
  reactMin: number;
  reactMax: number;
  reactStep: number;
  initReact: number;
  rMin?: number;
  rMax?: number;
  rStep?: number;
  initR?: number;
  targetF0: number;
  fTol: number;
  targetPeakMa: number;
  iTol: number;
  explanation: string;
}

const TUNER_ROUNDS: TunerRound[] = [
  {
    label: "Carrier Frequency Lock",
    promptMd: "With $V = 10\\,\\text{V}$, $R = 25\\,\\Omega$, and $L = 100\\,\\text{mH}$, tune capacitance $C$ to lock resonance at $f_0 = 159\\,\\text{Hz}$ ($\\pm 6\\,\\text{Hz}$).",
    vRms: 10, tuneReact: "C", tuneR: false, fixedR: 25, fixedL: 100, fixedC: 10,
    reactMin: 4, reactMax: 24, reactStep: 0.5, initReact: 20, targetF0: 159, fTol: 6, targetPeakMa: 400, iTol: 20,
    explanation: "$f_0 = \\frac{1}{2\\pi\\sqrt{LC}}$ gives $C = \\frac{1}{(2\\pi\\cdot 159)^2 (0.1)} \\approx 10.0\\,\\mu\\text{F}$ with peak current $I_{\\max} = 10/25 = 400\\,\\text{mA}$.",
  },
  {
    label: "Inductive Coil Sweep",
    promptMd: "With $V = 12\\,\\text{V}$, $R = 30\\,\\Omega$, and $C = 10\\,\\mu\\text{F}$, tune inductance $L$ to lock onto $f_0 = 225\\,\\text{Hz}$ ($\\pm 8\\,\\text{Hz}$).",
    vRms: 12, tuneReact: "L", tuneR: false, fixedR: 30, fixedL: 50, fixedC: 10,
    reactMin: 20, reactMax: 140, reactStep: 2, initReact: 116, targetF0: 225, fTol: 8, targetPeakMa: 400, iTol: 20,
    explanation: "Cutting $L$ in half to $50\\,\\text{mH}$ multiplies $f_0$ by $\\sqrt{2}$: $159.2\\sqrt{2} \\approx 225.1\\,\\text{Hz}$.",
  },
  {
    label: "Octave Down Shift",
    promptMd: "To drop resonance by one full octave from $159\\,\\text{Hz}$ to $f_0 = 80\\,\\text{Hz}$ ($\\pm 4\\,\\text{Hz}$) at $L = 100\\,\\text{mH}$, tune capacitance $C$.",
    vRms: 12, tuneReact: "C", tuneR: false, fixedR: 40, fixedL: 100, fixedC: 40,
    reactMin: 10, reactMax: 50, reactStep: 1, initReact: 12, targetF0: 80, fTol: 4, targetPeakMa: 300, iTol: 20,
    explanation: "Because $f_0 \\propto 1/\\sqrt{C}$, halving frequency requires $4\\times$ capacitance: $C = 40\\,\\mu\\text{F}$ yields $79.6\\,\\text{Hz}$.",
  },
  {
    label: "Dual Lock: Frequency & Gain",
    promptMd: "With $V = 12\\,\\text{V}$ and $L = 80\\,\\text{mH}$, tune both $C$ and $R$ to hit $f_0 = 126\\,\\text{Hz}$ ($\\pm 6\\,\\text{Hz}$) and peak current $I_{\\max} = 240\\,\\text{mA}$ ($\\pm 15\\,\\text{mA}$).",
    vRms: 12, tuneReact: "C", tuneR: true, fixedR: 50, fixedL: 80, fixedC: 20,
    reactMin: 6, reactMax: 36, reactStep: 1, initReact: 8, rMin: 20, rMax: 100, rStep: 2, initR: 84,
    targetF0: 126, fTol: 6, targetPeakMa: 240, iTol: 15,
    explanation: "$R = V/I_{\\max} = 12/0.24 = 50\\,\\Omega$, and $C = 20\\,\\mu\\text{F}$ sets $f_0 = 125.8\\,\\text{Hz}$.",
  },
  {
    label: "High-Band Radio Beacon",
    promptMd: "With $V = 15\\,\\text{V}$ and $C = 8\\,\\mu\\text{F}$, tune $L$ and $R$ to lock onto $f_0 = 281\\,\\text{Hz}$ ($\\pm 10\\,\\text{Hz}$) and $I_{\\max} = 500\\,\\text{mA}$ ($\\pm 25\\,\\text{mA}$).",
    vRms: 15, tuneReact: "L", tuneR: true, fixedR: 30, fixedL: 40, fixedC: 8,
    reactMin: 20, reactMax: 120, reactStep: 2, initReact: 98, rMin: 20, rMax: 100, rStep: 2, initR: 74,
    targetF0: 281, fTol: 10, targetPeakMa: 500, iTol: 25,
    explanation: "$R = 15/0.5 = 30\\,\\Omega$ gives $500\\,\\text{mA}$, and $L = 40\\,\\text{mH}$ sets $f_0 = 281.3\\,\\text{Hz}$.",
  },
  {
    label: "Narrowband Precision Filter",
    promptMd: "With $V = 10\\,\\text{V}$ and $L = 125\\,\\text{mH}$, tune $C$ and $R$ to hit $f_0 = 201\\,\\text{Hz}$ ($\\pm 8\\,\\text{Hz}$) and $I_{\\max} = 250\\,\\text{mA}$ ($\\pm 15\\,\\text{mA}$).",
    vRms: 10, tuneReact: "C", tuneR: true, fixedR: 40, fixedL: 125, fixedC: 5,
    reactMin: 3, reactMax: 20, reactStep: 0.5, initReact: 16, rMin: 20, rMax: 100, rStep: 2, initR: 80,
    targetF0: 201, fTol: 8, targetPeakMa: 250, iTol: 15,
    explanation: "$R = 10/0.25 = 40\\,\\Omega$ yields $250\\,\\text{mA}$, and $C = 5.0\\,\\mu\\text{F}$ tunes $f_0 = 201.3\\,\\text{Hz}$.",
  },
];

const VP: PlotViewport = { width: 520, height: 220, padL: 46, padR: 18, padT: 22, padB: 30, xMin: 20, xMax: 360, yMin: 0, yMax: 600 };

function TunerSlider({
  label,
  valueText,
  min,
  max,
  step,
  value,
  disabled,
  onChange,
}: {
  label: string;
  valueText: string;
  min: number;
  max: number;
  step: number;
  value: number;
  disabled: boolean;
  onChange: (next: number) => void;
}) {
  const stepBy = (dir: -1 | 1) => onChange(Math.max(min, Math.min(max, Number((value + dir * step).toFixed(2)))));
  return (
    <div className="cb-game-slider-row">
      <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={disabled || value <= min} aria-label={`Decrease ${label}`} onClick={() => stepBy(-1)}>−</button>
      <input type="range" className="cb-game-slider" style={{ minHeight: 44 }} min={min} max={max} step={step} value={value} disabled={disabled} aria-label={label} onChange={(e) => onChange(Number(e.target.value))} />
      <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={disabled || value >= max} aria-label={`Increase ${label}`} onClick={() => stepBy(1)}>+</button>
      <span className="cb-game-readout">{valueText}</span>
    </div>
  );
}

export function EmCircuitTunerGame({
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
  const clipId = useId();
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [reactVal, setReactVal] = useState(TUNER_ROUNDS[0].initReact);
  const [resVal, setResVal] = useState(TUNER_ROUNDS[0].initR ?? TUNER_ROUNDS[0].fixedR);
  const [submitted, setSubmitted] = useState<null | { correct: boolean; note: string }>(null);
  const [done, setDone] = useState(false);

  const round = TUNER_ROUNDS[roundIdx];
  const maxScore = TUNER_ROUNDS.length;

  useEffect(() => {
    const r = TUNER_ROUNDS[roundIdx];
    setReactVal(r.initReact);
    setResVal(r.initR ?? r.fixedR);
    setSubmitted(null);
  }, [roundIdx]);

  const activeL = (round.tuneReact === "L" ? reactVal : round.fixedL) * 1e-3;
  const activeC = (round.tuneReact === "C" ? reactVal : round.fixedC) * 1e-6;
  const activeR = round.tuneR ? resVal : round.fixedR;

  const f0 = 1 / (2 * Math.PI * Math.sqrt(activeL * activeC));
  const peakMa = (round.vRms / activeR) * 1000;
  const fLocked = Math.abs(f0 - round.targetF0) <= round.fTol;
  const iLocked = Math.abs(peakMa - round.targetPeakMa) <= round.iTol;
  const allLocked = fLocked && iLocked;

  const { toX, toY } = makeProjector(VP);
  const plotW = VP.width - VP.padL - VP.padR;
  const plotH = VP.height - VP.padT - VP.padB;

  const curveD = useMemo(() => {
    const fn = (f: number) => {
      const w = 2 * Math.PI * f;
      return (round.vRms / Math.hypot(activeR, w * activeL - 1 / (w * activeC))) * 1000;
    };
    return sampleCurvePath(fn, VP, 160);
  }, [activeR, activeL, activeC, round.vRms]);

  const handleLock = () => {
    if (submitted) return;
    const note = allLocked
      ? `Signal locked! ${round.explanation}`
      : `Your circuit peaked at **${f0.toFixed(1)} Hz** and **${peakMa.toFixed(0)} mA** (target ${round.targetF0} Hz, ${round.targetPeakMa} mA). ${round.explanation}`;
    setSubmitted({ correct: allLocked, note });
    if (allLocked) {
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
    setReactVal(TUNER_ROUNDS[0].initReact);
    setResVal(TUNER_ROUNDS[0].initR ?? TUNER_ROUNDS[0].fixedR);
    setSubmitted(null);
    setDone(false);
  };

  const boxX = toX(round.targetF0 - round.fTol);
  const boxW = Math.max(4, toX(round.targetF0 + round.fTol) - boxX);
  const boxY = toY(round.targetPeakMa + round.iTol);
  const boxH = Math.max(6, toY(round.targetPeakMa - round.iTol) - boxY);

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>E&amp;M Mini-Game · RLC Circuit Tuner</span></div>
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
        <GameCompleteView score={score} maxScore={maxScore} bestScore={savedBest} summary="You tuned reactive RLC circuits to lock onto target radio frequencies and exact peak currents." onRestart={handleRestart} />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox={`0 0 ${VP.width} ${VP.height}`} role="img" aria-label={`Resonance tuning plot for ${round.label}`}>
              <defs><clipPath id={clipId}><rect x={VP.padL} y={VP.padT} width={plotW} height={plotH} /></clipPath></defs>

              {[60, 120, 180, 240, 300, 360].map((t) => (
                <g key={`x-${t}`}>
                  <line x1={toX(t)} x2={toX(t)} y1={VP.padT} y2={VP.padT + plotH} stroke="color-mix(in oklab, var(--foreground) 9%, transparent)" strokeWidth={1} />
                  <text x={toX(t)} y={VP.padT + plotH + 17} textAnchor="middle" fill="var(--muted-foreground)" fontSize={11} fontFamily="var(--font-mono)">{t}</text>
                </g>
              ))}
              {[0, 200, 400, 600].map((t) => (
                <g key={`y-${t}`}>
                  <line x1={VP.padL} x2={VP.padL + plotW} y1={toY(t)} y2={toY(t)} stroke="color-mix(in oklab, var(--foreground) 9%, transparent)" strokeWidth={1} />
                  <text x={VP.padL - 8} y={toY(t) + 3.5} textAnchor="end" fill="var(--muted-foreground)" fontSize={11} fontFamily="var(--font-mono)">{t}</text>
                </g>
              ))}
              <rect x={VP.padL} y={VP.padT} width={plotW} height={plotH} fill="none" stroke="var(--border)" strokeWidth={1} />

              <g clipPath={`url(#${clipId})`}>
                <rect x={boxX} y={VP.padT} width={boxW} height={plotH} fill={allLocked ? "var(--cb-sage-soft)" : "var(--cb-teal-soft)"} />
                <line x1={toX(round.targetF0)} x2={toX(round.targetF0)} y1={VP.padT} y2={VP.padT + plotH} stroke={allLocked ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={1.2} strokeDasharray="4 3" />
                <rect x={boxX} y={boxY} width={boxW} height={boxH} fill="none" stroke={allLocked ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={1.6} />
                <path d={curveD} fill="none" stroke="var(--foreground)" strokeWidth={2.4} strokeLinecap="round" />
                <circle cx={toX(Math.max(VP.xMin, Math.min(VP.xMax, f0)))} cy={toY(Math.min(VP.yMax, peakMa))} r={5.5} fill={allLocked ? "var(--cb-sage)" : "var(--cb-amber)"} stroke="var(--card)" strokeWidth={1.8} />
              </g>

              <text x={VP.padL + 4} y={VP.padT - 7} fill="var(--muted-foreground)" fontSize={11.5} fontWeight={560}>I(f) mA vs Frequency (Hz)</text>
              <text x={VP.padL + plotW} y={VP.padT - 7} textAnchor="end" fill={allLocked ? "var(--cb-sage)" : "var(--cb-teal)"} fontSize={11.5} fontWeight={600}>
                Target: {round.targetF0} Hz · {round.targetPeakMa} mA
              </text>
            </svg>
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          <div className="cb-game-controls">
            <TunerSlider
              label={round.tuneReact === "C" ? "Capacitance C in microfarads" : "Inductance L in millihenries"}
              valueText={round.tuneReact === "C" ? `C = ${reactVal.toFixed(1)} μF` : `L = ${reactVal} mH`}
              min={round.reactMin}
              max={round.reactMax}
              step={round.reactStep}
              value={reactVal}
              disabled={Boolean(submitted)}
              onChange={setReactVal}
            />
            {round.tuneR && (
              <TunerSlider
                label="Resistance R in Ohms"
                valueText={`R = ${resVal} Ω`}
                min={round.rMin ?? 20}
                max={round.rMax ?? 100}
                step={round.rStep ?? 2}
                value={resVal}
                disabled={Boolean(submitted)}
                onChange={setResVal}
              />
            )}
            <div className="cb-area-meter">
              <div className="cb-tabular" style={{ fontFamily: "var(--font-mono)" }}>
                f₀ = <strong style={{ color: fLocked ? "var(--cb-sage)" : "var(--foreground)" }}>{f0.toFixed(1)} Hz</strong> · I_max ={" "}
                <strong style={{ color: iLocked ? "var(--cb-sage)" : "var(--foreground)" }}>{peakMa.toFixed(0)} mA</strong>
              </div>
              {!submitted && (
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleLock}>
                  <Radio size={14} aria-hidden />
                  <span>Lock Signal</span>
                </button>
              )}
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
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Frequency"}</span>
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
