import { useEffect, useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, Info, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

interface EigenPair {
  angleDeg: number;
  lambda: number;
}

interface EigenHuntRound {
  label: string;
  m: [number, number, number, number];
  matrixMd: string;
  initDeg: number;
  eigenpairs: EigenPair[];
  choices: number[];
  summary: string;
}

const ROUNDS: EigenHuntRound[] = [
  {
    label: "Diagonal Stretch",
    m: [2, 0, 0, 0.5],
    matrixMd: "$A = \\begin{pmatrix} 2 & 0 \\\\ 0 & 0.5 \\end{pmatrix}$",
    initDeg: 32,
    eigenpairs: [{ angleDeg: 0, lambda: 2 }, { angleDeg: 90, lambda: 0.5 }],
    choices: [-2, 0.5, 1, 2],
    summary: "Diagonal entries read off the eigenvalues directly: $\\lambda_1 = 2$ along the $x$-axis and $\\lambda_2 = 0.5$ along the $y$-axis.",
  },
  {
    label: "Axis Flip & Stretch",
    m: [1.5, 0, 0, -1],
    matrixMd: "$A = \\begin{pmatrix} 1.5 & 0 \\\\ 0 & -1 \\end{pmatrix}$",
    initDeg: 38,
    eigenpairs: [{ angleDeg: 0, lambda: 1.5 }, { angleDeg: 90, lambda: -1 }],
    choices: [-1.5, -1, 1, 1.5],
    summary: "Along $0^\\circ$, $A\\mathbf{v} = 1.5\\mathbf{v}$ stretches forward; along $90^\\circ$, $A\\mathbf{v} = -\\mathbf{v}$ flips across the origin.",
  },
  {
    label: "Reflection Across y = x",
    m: [0, 1, 1, 0],
    matrixMd: "$A = \\begin{pmatrix} 0 & 1 \\\\ 1 & 0 \\end{pmatrix}$",
    initDeg: 14,
    eigenpairs: [{ angleDeg: 45, lambda: 1 }, { angleDeg: 135, lambda: -1 }],
    choices: [-2, -1, 0, 1],
    summary: "Vectors on the mirror line $y = x$ ($45^\\circ$) stay fixed ($\\lambda = 1$); perpendicular vectors ($135^\\circ$) invert ($\\lambda = -1$).",
  },
  {
    label: "Symmetric Tilted Stretch",
    m: [1.5, 0.5, 0.5, 1.5],
    matrixMd: "$A = \\begin{pmatrix} 1.5 & 0.5 \\\\ 0.5 & 1.5 \\end{pmatrix}$",
    initDeg: 16,
    eigenpairs: [{ angleDeg: 45, lambda: 2 }, { angleDeg: 135, lambda: 1 }],
    choices: [-1, 0.5, 1, 2],
    summary: "Symmetric $A$ stretches by $\\lambda_1 = 2$ along $(1,1)$ ($45^\\circ$) and preserves length ($\\lambda_2 = 1$) along $(-1,1)$ ($135^\\circ$).",
  },
  {
    label: "Horizontal Shear",
    m: [1, 1.2, 0, 1],
    matrixMd: "$A = \\begin{pmatrix} 1 & 1.2 \\\\ 0 & 1 \\end{pmatrix}$",
    initDeg: 64,
    eigenpairs: [{ angleDeg: 0, lambda: 1 }],
    choices: [-1, 0, 1, 2],
    summary: "A shear preserves only the horizontal $x$-axis ($0^\\circ$) with repeated eigenvalue $\\lambda = 1$.",
  },
  {
    label: "Asymmetric Flip-Stretch",
    m: [1.5, 2, 0, -0.5],
    matrixMd: "$A = \\begin{pmatrix} 1.5 & 2 \\\\ 0 & -0.5 \\end{pmatrix}$",
    initDeg: 54,
    eigenpairs: [{ angleDeg: 0, lambda: 1.5 }, { angleDeg: 135, lambda: -0.5 }],
    choices: [-1.5, -0.5, 0.5, 1.5],
    summary: "Upper-triangular diagonal entries give $\\lambda_1 = 1.5$ ($0^\\circ$) and $\\lambda_2 = -0.5$ along $(-1,1)$ ($135^\\circ$).",
  },
];

const W = 520;
const H = 276;
const CX = W / 2;
const CY = H / 2;
const SCALE = 54;
const toPx = (x: number, y: number): [number, number] => [CX + x * SCALE, CY - y * SCALE];
const lineGapDeg = (a: number, b: number): number => {
  const d = (((a - b) % 180) + 180) % 180;
  return Math.min(d, 180 - d);
};

function Arrow({ x, y, color, width, label }: { x: number; y: number; color: string; width: number; label: string }) {
  const [tx, ty] = toPx(x, y);
  const dx = tx - CX;
  const dy = ty - CY;
  const len = Math.hypot(dx, dy);
  if (len < 3) return <circle cx={CX} cy={CY} r={3.5} fill={color} />;
  const ux = dx / len;
  const uy = dy / len;
  const h = Math.min(10, len * 0.44);
  const hw = h * 0.44;
  const bx = tx - ux * h;
  const by = ty - uy * h;
  const pts = `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx - uy * hw).toFixed(1)},${(by + ux * hw).toFixed(1)} ${(bx + uy * hw).toFixed(1)},${(by - ux * hw).toFixed(1)}`;
  return (
    <g>
      <line x1={CX} y1={CY} x2={bx} y2={by} stroke={color} strokeWidth={width} strokeLinecap="round" />
      <polygon points={pts} fill={color} />
      <text x={Math.max(22, Math.min(W - 22, tx + ux * 16))} y={Math.max(18, Math.min(H - 10, ty + uy * 16 + 4))} textAnchor="middle" fill={color} stroke="var(--card)" strokeWidth={3.5} strokeLinejoin="round" paintOrder="stroke" fontSize="12.5" fontWeight={600}>
        {label}
      </text>
    </g>
  );
}

export function LaEigenHunterGame({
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
  const [thetaDeg, setThetaDeg] = useState(ROUNDS[0].initDeg);
  const [dragging, setDragging] = useState(false);
  const [lockedPair, setLockedPair] = useState<EigenPair | null>(null);
  const [aimHint, setAimHint] = useState<string | null>(null);
  const [pickedLambda, setPickedLambda] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;
  const [a, b, c, d] = round.m;

  useEffect(() => {
    setThetaDeg(ROUNDS[roundIdx].initDeg);
    setLockedPair(null);
    setAimHint(null);
    setPickedLambda(null);
    setSubmitted(null);
  }, [roundIdx]);

  const rad = (thetaDeg * Math.PI) / 180;
  const vx = Math.cos(rad);
  const vy = Math.sin(rad);
  const avx = a * vx + b * vy;
  const avy = c * vx + d * vy;
  const avNorm = Math.hypot(avx, avy);
  const sinGap = avNorm > 1e-6 ? Math.min(1, Math.abs(vx * avy - vy * avx) / avNorm) : 0;
  const gapDeg = (Math.asin(sinGap) * 180) / Math.PI;
  const matchedPair = round.eigenpairs.find((ep) => lineGapDeg(thetaDeg, ep.angleDeg) <= 4);
  const isCollinear = Boolean(matchedPair) || gapDeg <= 3.2;

  const ellipsePath = useMemo(() => {
    const pts: string[] = [];
    for (let i = 0; i <= 88; i++) {
      const t = (i / 88) * Math.PI * 2;
      const [px, py] = toPx(a * Math.cos(t) + b * Math.sin(t), c * Math.cos(t) + d * Math.sin(t));
      pts.push(`${i === 0 ? "M" : "L"}${px.toFixed(1)},${py.toFixed(1)}`);
    }
    return `${pts.join(" ")} Z`;
  }, [a, b, c, d]);

  const updatePointerAngle = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (lockedPair || submitted) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * W;
    const sy = ((e.clientY - rect.top) / rect.height) * H;
    const deg = (((Math.round((Math.atan2(CY - sy, sx - CX) * 180) / Math.PI) % 360) + 360) % 360);
    setThetaDeg(deg);
    setAimHint(null);
  };

  const stepAngle = (delta: number) => {
    if (lockedPair || submitted) return;
    setThetaDeg((prev) => (((prev + delta) % 360) + 360) % 360);
    setAimHint(null);
  };

  const handleLockDirection = () => {
    if (lockedPair || submitted) return;
    if (!matchedPair) {
      setAimHint(`Not collinear yet (${gapDeg.toFixed(1)}° off). Keep rotating v until Av lands right on the dashed line through v.`);
      return;
    }
    const flip180 = Math.abs((((thetaDeg - matchedPair.angleDeg + 540) % 360) - 180)) > 90;
    setThetaDeg(flip180 ? (matchedPair.angleDeg + 180) % 360 : matchedPair.angleDeg);
    setLockedPair(matchedPair);
    setAimHint(null);
  };

  const handlePickLambda = (val: number) => {
    if (!lockedPair || submitted) return;
    const isCorrect = Math.abs(val - lockedPair.lambda) < 1e-6;
    setPickedLambda(val);
    setSubmitted({ correct: isCorrect });
    if (isCorrect) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else setStreak(0);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    setRoundIdx(0);
    setScore(0);
    setStreak(0);
    setThetaDeg(ROUNDS[0].initDeg);
    setLockedPair(null);
    setAimHint(null);
    setPickedLambda(null);
    setSubmitted(null);
    setDone(false);
  };

  const [vPx, vPy] = toPx(vx, vy);
  const [avPx, avPy] = toPx(avx, avy);

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Linear Algebra Mini-Game · Eigen Hunter</span></div>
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
        <GameCompleteView
          score={score}
          maxScore={maxScore}
          bestScore={savedBest}
          summary="You hunted down invariant eigenlines across stretches, reflections, shears, and asymmetric maps and verified their signed eigenvalues."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg
              className="cb-game-svg"
              viewBox={`0 0 ${W} ${H}`}
              style={{ touchAction: "none", cursor: lockedPair ? "default" : dragging ? "grabbing" : "grab" }}
              role="img"
              aria-label={`Eigenline hunter coordinate plane for ${round.label}`}
              onPointerDown={(e) => {
                if (lockedPair || submitted) return;
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragging(true);
                updatePointerAngle(e);
              }}
              onPointerMove={(e) => { if (dragging) updatePointerAngle(e); }}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
            >
              <defs><clipPath id={clipId}><rect x={0} y={0} width={W} height={H} /></clipPath></defs>
              <g clipPath={`url(#${clipId})`}>
                {[-4, -3, -2, -1, 1, 2, 3, 4].map((k) => (
                  <g key={k}>
                    <line x1={CX + k * SCALE} y1={0} x2={CX + k * SCALE} y2={H} stroke="color-mix(in oklab, var(--foreground) 8%, transparent)" strokeWidth={1} />
                    <line x1={0} y1={CY - k * SCALE} x2={W} y2={CY - k * SCALE} stroke="color-mix(in oklab, var(--foreground) 8%, transparent)" strokeWidth={1} />
                  </g>
                ))}
                <line x1={0} y1={CY} x2={W} y2={CY} stroke="color-mix(in oklab, var(--foreground) 30%, transparent)" strokeWidth={1.1} />
                <line x1={CX} y1={0} x2={CX} y2={H} stroke="color-mix(in oklab, var(--foreground) 30%, transparent)" strokeWidth={1.1} />
                <circle cx={CX} cy={CY} r={SCALE} fill="none" stroke="color-mix(in oklab, var(--foreground) 34%, transparent)" strokeWidth={1.1} strokeDasharray="3 3" />
                <circle cx={CX} cy={CY} r={SCALE * 2} fill="none" stroke="color-mix(in oklab, var(--foreground) 14%, transparent)" strokeWidth={1} strokeDasharray="2 4" />
                <path d={ellipsePath} fill="none" stroke="var(--cb-amber)" strokeWidth={1.2} opacity={0.35} />

                {submitted && round.eigenpairs.map((ep) => {
                  const er = (ep.angleDeg * Math.PI) / 180;
                  return (
                    <line key={ep.angleDeg} x1={CX - Math.cos(er) * 320} y1={CY + Math.sin(er) * 320} x2={CX + Math.cos(er) * 320} y2={CY - Math.sin(er) * 320} stroke="var(--cb-sage)" strokeWidth={1.6} strokeDasharray="6 4" opacity={0.75} />
                  );
                })}

                <line x1={CX - vx * 320} y1={CY + vy * 320} x2={CX + vx * 320} y2={CY - vy * 320} stroke={isCollinear || lockedPair ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={lockedPair ? 1.8 : 1.1} strokeDasharray={lockedPair ? undefined : "4 4"} opacity={lockedPair ? 0.8 : 0.5} />
                {(isCollinear || lockedPair) && <circle cx={avPx} cy={avPy} r={11} fill="var(--cb-sage-soft)" stroke="var(--cb-sage)" strokeWidth={1.5} />}
                <Arrow x={avx} y={avy} color={isCollinear || lockedPair ? "var(--cb-sage)" : "var(--cb-amber)"} width={2.6} label="Av" />
                <Arrow x={vx} y={vy} color="var(--cb-teal)" width={2.2} label="v" />
                <circle cx={vPx} cy={vPy} r={4.5} fill="var(--card)" stroke="var(--cb-teal)" strokeWidth={2} />
              </g>
              <text x={10} y={17} fill="var(--muted-foreground)" fontSize="11.5" fontWeight={560}>{round.label} · circles r = 1, 2</text>
              <text x={W - 10} y={17} textAnchor="end" fill={isCollinear || lockedPair ? "var(--cb-sage)" : "var(--muted-foreground)"} fontSize="11.5" fontWeight={600}>
                {lockedPair ? "Direction locked" : isCollinear ? "Collinear · lock now!" : `Off-axis (${gapDeg.toFixed(1)}°)`}
              </text>
            </svg>
          </div>

          <div className="cb-game-prompt">
            <Markdown className="cb-md">
              {lockedPair
                ? `Eigenline locked for ${round.matrixMd}! Read the signed scale factor from $A\\mathbf{v} = \\lambda\\mathbf{v}$ and verify $\\lambda$.`
                : `Rotate unit probe $\\mathbf{v}$ for ${round.matrixMd} until $A\\mathbf{v}$ locks collinearly with $\\mathbf{v}$.`}
            </Markdown>
          </div>

          {!lockedPair ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={{ minWidth: 44, minHeight: 44 }} aria-label="Decrease angle" onClick={() => stepAngle(-5)}>−</button>
                <input type="range" className="cb-game-slider" min={0} max={359} step={1} value={thetaDeg} aria-label="Probe vector angle" onChange={(e) => { setThetaDeg(Number(e.target.value)); setAimHint(null); }} />
                <button type="button" className="cb-step-btn" style={{ minWidth: 44, minHeight: 44 }} aria-label="Increase angle" onClick={() => stepAngle(5)}>+</button>
                <span className="cb-game-readout">θ = {thetaDeg}°</span>
              </div>
              {aimHint && (
                <div className="cb-feedback" data-tone="info" role="status">
                  <Info size={16} className="cb-feedback-icon" aria-hidden />
                  <div className="cb-feedback-body">{aimHint}</div>
                </div>
              )}
              <div>
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleLockDirection}>Lock Eigenline Direction</button>
              </div>
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(110px, 1fr))", gap: 8, marginTop: 10 }} role="group" aria-label="Verify eigenvalue lambda">
              {round.choices.map((val) => {
                const state = !submitted ? "idle" : Math.abs(val - lockedPair.lambda) < 1e-6 ? "correct" : pickedLambda === val ? "wrong" : "idle";
                return (
                  <button key={val} type="button" className="cb-ex-option" style={{ minHeight: 44, justifyContent: "center", alignItems: "center" }} data-state={state} disabled={Boolean(submitted)} onClick={() => handlePickLambda(val)}>
                    <strong className="cb-tabular">λ = {val}</strong>
                  </button>
                );
              })}
            </div>
          )}

          {submitted && lockedPair && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body">
                  <Markdown className="cb-md cb-md-inline">
                    {submitted.correct
                      ? `Exact eigenvalue $\\lambda = ${lockedPair.lambda}$! ${round.summary}`
                      : `Along this eigenline, $A\\mathbf{v} = ${lockedPair.lambda}\\mathbf{v}$ (not ${pickedLambda}). ${round.summary}`}
                  </Markdown>
                </div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Matrix"}</span>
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
