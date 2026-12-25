import { useEffect, useId, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type Vec2 = [number, number];
type DiagAnswer = "basis" | "dependent" | "redundant";

interface CombineRound {
  mode: "combine";
  label: string;
  promptMd: string;
  v1: Vec2;
  v2: Vec2;
  target: Vec2;
  initC: [number, number];
  explanation: string;
}

interface DiagnoseRound {
  mode: "diagnose";
  label: string;
  promptMd: string;
  vectors: Array<{ v: Vec2; label: string }>;
  correct: DiagAnswer;
  spanKind: "line" | "plane";
  explanation: string;
}

type BasisRound = CombineRound | DiagnoseRound;

const DIAG_OPTIONS: Array<{ id: DiagAnswer; key: string; text: string }> = [
  { id: "basis", key: "A", text: "Basis of $\\mathbb{R}^2$ (linearly independent and spans $\\mathbb{R}^2$)" },
  { id: "dependent", key: "B", text: "Linearly dependent (collinear — only spans a 1D line)" },
  { id: "redundant", key: "C", text: "Spans $\\mathbb{R}^2$, but linearly dependent (redundant — not a basis)" },
];

const ROUNDS: BasisRound[] = [
  {
    mode: "combine",
    label: "Standard Coordinates",
    promptMd: "Dial $(c_1, c_2)$ so $c_1\\mathbf{v}_1 + c_2\\mathbf{v}_2$ lands on target $\\mathbf{b} = (2.5,\\,-1.5)$.",
    v1: [1, 0],
    v2: [0, 1],
    target: [2.5, -1.5],
    initC: [1, 1],
    explanation: "With the standard basis, $2.5(1,0) - 1.5(0,1) = (2.5,-1.5)$ hits the target directly.",
  },
  {
    mode: "diagnose",
    label: "Collinear Pair",
    promptMd: "Classify $\\{\\mathbf{v}_1 = (1, 2),\\; \\mathbf{v}_2 = (-1.5, -3)\\}$ in $\\mathbb{R}^2$.",
    vectors: [{ v: [1, 2], label: "v₁" }, { v: [-1.5, -3], label: "v₂" }],
    correct: "dependent",
    spanKind: "line",
    explanation: "$\\mathbf{v}_2 = -1.5\\mathbf{v}_1$, so $\\det[\\mathbf{v}_1\\;\\mathbf{v}_2] = 0$. All combinations stay trapped on the single line $y = 2x$.",
  },
  {
    mode: "combine",
    label: "Diagonal Basis",
    promptMd: "Combine $\\mathbf{v}_1 = (1, 1)$ and $\\mathbf{v}_2 = (1, -1)$ to hit target $\\mathbf{b} = (3,\\,1)$.",
    v1: [1, 1],
    v2: [1, -1],
    target: [3, 1],
    initC: [0.5, 0],
    explanation: "$2(1, 1) + 1(1, -1) = (3, 1)$. Because $\\mathbf{v}_1 \\perp \\mathbf{v}_2$, these two vectors form an orthogonal basis.",
  },
  {
    mode: "diagnose",
    label: "Rotated Frame",
    promptMd: "Classify $\\{\\mathbf{v}_1 = (2, 1),\\; \\mathbf{v}_2 = (-1, 2)\\}$ in $\\mathbb{R}^2$.",
    vectors: [{ v: [2, 1], label: "v₁" }, { v: [-1, 2], label: "v₂" }],
    correct: "basis",
    spanKind: "plane",
    explanation: "$\\det\\begin{pmatrix}2 & -1\\\\1 & 2\\end{pmatrix} = 5 \\neq 0$: two linearly independent vectors in $\\mathbb{R}^2$ always form a basis.",
  },
  {
    mode: "combine",
    label: "Reverse the Second Vector",
    promptMd: "With $\\mathbf{v}_1 = (2, 1)$ and $\\mathbf{v}_2 = (1, 2)$, build $\\mathbf{b} = (1,\\,-1)$.",
    v1: [2, 1],
    v2: [1, 2],
    target: [1, -1],
    initC: [0, 0.5],
    explanation: "$1(2, 1) - 1(1, 2) = (1, -1)$. Negative weights flip a basis vector along its line.",
  },
  {
    mode: "diagnose",
    label: "Three Vectors in R²",
    promptMd: "Classify $\\{\\mathbf{v}_1 = (1, 0),\\; \\mathbf{v}_2 = (0, 1),\\; \\mathbf{v}_3 = (2, 1)\\}$ in $\\mathbb{R}^2$.",
    vectors: [{ v: [1, 0], label: "v₁" }, { v: [0, 1], label: "v₂" }, { v: [2, 1], label: "v₃" }],
    correct: "redundant",
    spanKind: "plane",
    explanation: "The set spans all of $\\mathbb{R}^2$, but $\\mathbf{v}_3 = 2\\mathbf{v}_1 + \\mathbf{v}_2$ is redundant — any basis of $\\mathbb{R}^2$ has exactly $2$ vectors.",
  },
];

const W = 520;
const H = 264;
const CX = W / 2;
const CY = H / 2;
const SCALE = 36;
const toPx = (x: number, y: number): Vec2 => [CX + x * SCALE, CY - y * SCALE];
const VEC_COLORS = ["var(--cb-teal)", "var(--cb-amber)", "var(--cb-blue)"];

function SvgArrow({ x1 = 0, y1 = 0, x2, y2, color, width = 2.2, dashed = false, opacity = 1, label }: {
  x1?: number; y1?: number; x2: number; y2: number; color: string; width?: number; dashed?: boolean; opacity?: number; label?: string;
}) {
  const [sx, sy] = toPx(x1, y1);
  const [tx, ty] = toPx(x2, y2);
  const dx = tx - sx;
  const dy = ty - sy;
  const len = Math.hypot(dx, dy);
  if (len < 3) return null;
  const ux = dx / len;
  const uy = dy / len;
  const head = Math.min(9.5, len * 0.44);
  const hw = head * 0.44;
  const bx = tx - ux * head;
  const by = ty - uy * head;
  const pts = `${tx.toFixed(1)},${ty.toFixed(1)} ${(bx - uy * hw).toFixed(1)},${(by + ux * hw).toFixed(1)} ${(bx + uy * hw).toFixed(1)},${(by - ux * hw).toFixed(1)}`;
  return (
    <g opacity={opacity}>
      <line x1={sx} y1={sy} x2={bx} y2={by} stroke={color} strokeWidth={width} strokeDasharray={dashed ? "4 3" : undefined} strokeLinecap="round" />
      <polygon points={pts} fill={color} />
      {label && (
        <text x={Math.max(20, Math.min(W - 20, tx + ux * 14))} y={Math.max(16, Math.min(H - 10, ty + uy * 14 + 4))} textAnchor="middle" fill={color} stroke="var(--card)" strokeWidth={3.5} strokeLinejoin="round" paintOrder="stroke" fontSize="12" fontWeight={600}>
          {label}
        </text>
      )}
    </g>
  );
}

export function LaBasisBuilderGame({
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
  const [c1, setC1] = useState(1);
  const [c2, setC2] = useState(1);
  const [picked, setPicked] = useState<DiagAnswer | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  useEffect(() => {
    const r = ROUNDS[roundIdx];
    if (r.mode === "combine") {
      setC1(r.initC[0]);
      setC2(r.initC[1]);
    }
    setPicked(null);
    setSubmitted(null);
  }, [roundIdx]);

  const wx = round.mode === "combine" ? c1 * round.v1[0] + c2 * round.v2[0] : 0;
  const wy = round.mode === "combine" ? c1 * round.v1[1] + c2 * round.v2[1] : 0;
  const onTarget = round.mode === "combine" && Math.hypot(wx - round.target[0], wy - round.target[1]) < 0.05;

  const stepCoeff = (which: 1 | 2, delta: number) => {
    if (submitted) return;
    if (which === 1) setC1((v) => Math.max(-3, Math.min(3, Number((v + delta).toFixed(1)))));
    else setC2((v) => Math.max(-3, Math.min(3, Number((v + delta).toFixed(1)))));
  };

  const recordOutcome = (isCorrect: boolean) => {
    setSubmitted({ correct: isCorrect });
    if (isCorrect) {
      setScore((s) => s + 1);
      setStreak((st) => st + 1);
    } else setStreak(0);
  };

  const lockCombine = () => {
    if (round.mode === "combine" && !submitted) recordOutcome(onTarget);
  };

  const pickDiagnosis = (ans: DiagAnswer) => {
    if (round.mode !== "diagnose" || submitted) return;
    setPicked(ans);
    recordOutcome(ans === round.correct);
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else setRoundIdx((i) => i + 1);
  };

  const handleRestart = () => {
    const first = ROUNDS[0];
    setRoundIdx(0);
    setScore(0);
    setStreak(0);
    if (first.mode === "combine") {
      setC1(first.initC[0]);
      setC2(first.initC[1]);
    }
    setPicked(null);
    setSubmitted(null);
    setDone(false);
  };

  const targetPx = round.mode === "combine" ? toPx(round.target[0], round.target[1]) : null;

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Linear Algebra Mini-Game · Basis Builder</span></div>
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
          summary="You built linear combinations across orthogonal and skewed bases and diagnosed span vs linear independence in R²."
          onRestart={handleRestart}
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Coordinate plane for ${round.label}`}>
              <defs><clipPath id={clipId}><rect x={0} y={0} width={W} height={H} /></clipPath></defs>
              <g clipPath={`url(#${clipId})`}>
                {[-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6].map((k) => (
                  <line key={`gx-${k}`} x1={CX + k * SCALE} y1={0} x2={CX + k * SCALE} y2={H} stroke="color-mix(in oklab, var(--foreground) 8%, transparent)" strokeWidth={1} />
                ))}
                {[-3, -2, -1, 1, 2, 3].map((k) => (
                  <line key={`gy-${k}`} x1={0} y1={CY - k * SCALE} x2={W} y2={CY - k * SCALE} stroke="color-mix(in oklab, var(--foreground) 8%, transparent)" strokeWidth={1} />
                ))}
                <line x1={0} y1={CY} x2={W} y2={CY} stroke="color-mix(in oklab, var(--foreground) 32%, transparent)" strokeWidth={1.2} />
                <line x1={CX} y1={0} x2={CX} y2={H} stroke="color-mix(in oklab, var(--foreground) 32%, transparent)" strokeWidth={1.2} />

                {round.mode === "combine" ? (
                  <>
                    <SvgArrow x2={round.v1[0]} y2={round.v1[1]} color="var(--cb-teal)" width={1.5} opacity={0.45} dashed label="v₁" />
                    <SvgArrow x2={round.v2[0]} y2={round.v2[1]} color="var(--cb-amber)" width={1.5} opacity={0.45} dashed label="v₂" />
                    <SvgArrow x2={c1 * round.v1[0]} y2={c1 * round.v1[1]} color="var(--cb-teal)" width={2.2} />
                    <SvgArrow x1={c1 * round.v1[0]} y1={c1 * round.v1[1]} x2={wx} y2={wy} color="var(--cb-amber)" width={2.2} />
                    <SvgArrow x2={wx} y2={wy} color={onTarget ? "var(--cb-sage)" : "var(--foreground)"} width={2.6} label="w" />
                    {targetPx && (
                      <g>
                        <circle cx={targetPx[0]} cy={targetPx[1]} r={10} fill="none" stroke={onTarget ? "var(--cb-sage)" : "var(--cb-teal)"} strokeWidth={1.6} strokeDasharray="3 2" />
                        <circle cx={targetPx[0]} cy={targetPx[1]} r={4} fill={onTarget ? "var(--cb-sage)" : "var(--cb-teal)"} />
                        <text x={targetPx[0] + 13} y={targetPx[1] - 6} fill={onTarget ? "var(--cb-sage)" : "var(--cb-teal)"} fontSize="12" fontWeight={600} stroke="var(--card)" strokeWidth={3.5} paintOrder="stroke">b</text>
                      </g>
                    )}
                  </>
                ) : (
                  <>
                    {submitted && round.spanKind === "line" && (
                      <line x1={CX - round.vectors[0].v[0] * 180} y1={CY + round.vectors[0].v[1] * 180} x2={CX + round.vectors[0].v[0] * 180} y2={CY - round.vectors[0].v[1] * 180} stroke="var(--cb-rose)" strokeWidth={2} strokeDasharray="6 4" opacity={0.7} />
                    )}
                    {submitted && round.spanKind === "plane" && <rect x={0} y={0} width={W} height={H} fill="var(--cb-teal-soft)" opacity={0.45} />}
                    {round.vectors.map((item, idx) => (
                      <SvgArrow key={item.label} x2={item.v[0]} y2={item.v[1]} color={VEC_COLORS[idx % VEC_COLORS.length]} width={2.5} label={item.label} />
                    ))}
                  </>
                )}
              </g>
              <text x={10} y={17} fill="var(--muted-foreground)" fontSize="11.5" fontWeight={560}>
                {round.mode === "combine" ? "Build Combination" : "Diagnose Set"} · {round.label}
              </text>
            </svg>
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          {round.mode === "combine" ? (
            <>
              <div className="cb-bounds-grid">
                {[
                  { which: 1 as const, name: "Weight c₁ (along v₁)", val: c1, set: setC1 },
                  { which: 2 as const, name: "Weight c₂ (along v₂)", val: c2, set: setC2 },
                ].map((ctrl) => (
                  <div key={ctrl.which} className="cb-bound-ctrl">
                    <div className="cb-bound-head">
                      <span>{ctrl.name}</span>
                      <span className="cb-bound-val">{ctrl.val.toFixed(1)}</span>
                    </div>
                    <div className="cb-stepper-row">
                      <button type="button" className="cb-step-btn" style={{ minWidth: 44, minHeight: 44 }} disabled={Boolean(submitted) || ctrl.val <= -3} aria-label={`Decrease ${ctrl.name}`} onClick={() => stepCoeff(ctrl.which, -0.5)}>−</button>
                      <input type="range" className="cb-game-slider" min={-3} max={3} step={0.5} value={ctrl.val} disabled={Boolean(submitted)} aria-label={ctrl.name} onChange={(e) => ctrl.set(Number(e.target.value))} />
                      <button type="button" className="cb-step-btn" style={{ minWidth: 44, minHeight: 44 }} disabled={Boolean(submitted) || ctrl.val >= 3} aria-label={`Increase ${ctrl.name}`} onClick={() => stepCoeff(ctrl.which, 0.5)}>+</button>
                    </div>
                  </div>
                ))}
              </div>
              <div className="cb-area-meter">
                <div>
                  <span style={{ color: "var(--muted-foreground)" }}>Current w = </span>
                  <strong className="cb-tabular" style={{ color: onTarget ? "var(--cb-sage)" : "var(--foreground)" }}>({wx.toFixed(1)}, {wy.toFixed(1)})</strong>
                </div>
                <div>
                  <span style={{ color: "var(--muted-foreground)" }}>Target b = </span>
                  <strong className="cb-tabular" style={{ color: "var(--cb-teal)" }}>({round.target[0].toFixed(1)}, {round.target[1].toFixed(1)})</strong>
                </div>
                {!submitted && <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={lockCombine}>Lock Combination</button>}
              </div>
            </>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Basis diagnosis options">
              {DIAG_OPTIONS.map((opt) => {
                const state = !submitted ? "idle" : opt.id === round.correct ? "correct" : picked === opt.id ? "wrong" : "idle";
                return (
                  <button key={opt.id} type="button" className="cb-ex-option" style={{ minHeight: 44 }} data-state={state} disabled={Boolean(submitted)} onClick={() => pickDiagnosis(opt.id)}>
                    <span className="cb-ex-key">{opt.key}</span>
                    <span className="cb-ex-option-body"><Markdown className="cb-md cb-md-inline">{opt.text}</Markdown></span>
                  </button>
                );
              })}
            </div>
          )}

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{round.explanation}</Markdown></div>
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
