import { useEffect, useId, useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView } from "./game-shared";

type Pt = readonly [number, number, 1 | -1];
type Classifier = (x: number, y: number) => number;
interface ArchOption { id: string; label: string; correct: boolean; fn: Classifier }
interface BoundaryRound {
  mode: "hyperplane" | "wedge" | "architecture";
  label: string;
  promptMd: string;
  points: Pt[];
  initAngle?: number;
  initParam?: number;
  options?: ArchOption[];
  explanation: string;
}

const hyper = (deg: number, b: number): Classifier => {
  const rad = (deg * Math.PI) / 180;
  const [c, s] = [Math.cos(rad), Math.sin(rad)];
  return (x, y) => x * c + y * s + b;
};

const wedgeFn = (deg: number, halfDeg: number): Classifier => {
  const rad = (deg * Math.PI) / 180;
  const [c, s, lim] = [Math.cos(rad), Math.sin(rad), Math.cos((halfDeg * Math.PI) / 180)];
  return (x, y) => {
    const [dx, dy] = [x, y + 0.45];
    const len = Math.hypot(dx, dy);
    return len < 1e-6 ? 1 : (dx * c + dy * s) / len - lim;
  };
};

const triFn: Classifier = (x, y) =>
  Math.min(0.72 - y, 0.72 + 0.5 * y - 0.866 * x, 0.72 + 0.5 * y + 0.866 * x);

const spiralDeepFn: Classifier = (x, y) => {
  const r = Math.hypot(x, y);
  return Math.cos(Math.atan2(y, x) - (0.45 + ((r - 0.28) / 1.35) * 3.1));
};

const RING_PTS: Pt[] = [
  ...[0, 1, 2, 3, 4, 5, 6, 7].map((k): Pt => [0.5 * Math.cos((k * Math.PI) / 4), 0.5 * Math.sin((k * Math.PI) / 4), 1]),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((k): Pt => [1.58 * Math.cos((k * Math.PI) / 5), 1.58 * Math.sin((k * Math.PI) / 5), -1]),
];

const SPIRAL_PTS: Pt[] = Array.from({ length: 9 }, (_, i): Pt[] => {
  const [t, r] = [0.45 + (i / 8) * 3.1, 0.28 + (i / 8) * 1.35];
  return [[r * Math.cos(t), r * Math.sin(t), 1], [r * Math.cos(t + Math.PI), r * Math.sin(t + Math.PI), -1]];
}).flat();

const ROUNDS: BoundaryRound[] = [
  {
    mode: "hyperplane",
    label: "Linear Cloud",
    promptMd: "Rotate the linear neuron $\\hat{y}=\\mathrm{sign}(x_1\\cos\\theta + x_2\\sin\\theta + b)$ to separate both classes at **100% accuracy**.",
    points: [
      [-1.4, -1.2, -1], [-1.1, -0.6, -1], [-0.6, -1.3, -1], [-1.5, 0.1, -1], [-0.4, -0.8, -1], [-0.9, -0.2, -1], [-0.2, -1.1, -1], [-1.2, -1.5, -1],
      [1.4, 1.2, 1], [1.1, 0.6, 1], [0.6, 1.3, 1], [1.5, -0.1, 1], [0.4, 0.8, 1], [0.9, 0.2, 1], [0.2, 1.1, 1], [1.2, 1.5, 1],
    ],
    initAngle: 180,
    initParam: 0,
    explanation: "A single linear hyperplane at $\\theta \\approx 45^\\circ, b = 0$ cleanly partitions linearly separable clusters into two half-spaces.",
  },
  {
    mode: "hyperplane",
    label: "Shifted Half-Space",
    promptMd: "Separate the corner cluster using **both** angle $\\theta$ and bias threshold $b$ ($b=0$ cannot separate it!).",
    points: [
      [-1.3, 1.5, 1], [-0.7, 1.4, 1], [-1.5, 0.9, 1], [-0.4, 1.6, 1], [-1.1, 1.1, 1], [-0.8, 1.0, 1], [-1.4, 1.3, 1],
      [-0.9, 0.0, -1], [-0.2, 0.4, -1], [0.4, 0.9, -1], [1.1, 1.2, -1], [0.6, 0.1, -1], [1.3, -0.4, -1], [0.2, -0.8, -1], [-0.8, -1.1, -1], [1.2, -1.3, -1],
    ],
    initAngle: 0,
    initParam: 0,
    explanation: "Weights set hyperplane orientation ($\\theta \\approx 120^\\circ$), while the bias $b \\approx -0.75$ translates the boundary off the origin.",
  },
  {
    mode: "architecture",
    label: "XOR Parity",
    promptMd: "Pick the **minimum** ReLU architecture that achieves **100% accuracy** on this 2D XOR cloud.",
    points: [
      [0.7, 0.8, 1], [1.3, 1.2, 1], [1.1, 0.6, 1], [0.6, 1.4, 1], [-0.7, -0.8, 1], [-1.3, -1.2, 1], [-1.1, -0.6, 1], [-0.6, -1.4, 1],
      [-0.7, 0.8, -1], [-1.3, 1.2, -1], [-1.1, 0.6, -1], [-0.6, 1.4, -1], [0.7, -0.8, -1], [1.3, -1.2, -1], [1.1, -0.6, -1], [0.6, -1.4, -1],
    ],
    options: [
      { id: "a", label: "Linear neuron (0 hidden units)", correct: false, fn: (x) => x },
      { id: "b", label: "1 hidden layer · 1 ReLU unit", correct: false, fn: (x, y) => x + y - 0.5 },
      { id: "c", label: "1 hidden layer · 2 ReLU units (diagonal band)", correct: true, fn: (x, y) => 0.9 - Math.abs(x - y) },
      { id: "d", label: "Deep MLP · 4 layers × 16 units", correct: false, fn: (x, y) => 0.9 - Math.abs(x - y) },
    ],
    explanation: "Two hidden ReLU hyperplanes carve a parallel diagonal strip separating $(+,+)/(-,-)$ from $(+,-)/(-,+)$. One unit cannot; 4×16 is not minimal.",
  },
  {
    mode: "architecture",
    label: "Concentric Ring",
    promptMd: "What is the **minimum** number of hidden ReLU units in 1 hidden layer needed to enclose the inner disk?",
    points: RING_PTS,
    options: [
      { id: "a", label: "Linear neuron (0 hidden units)", correct: false, fn: (x) => x },
      { id: "b", label: "1 hidden layer · 2 ReLU units (open strip)", correct: false, fn: (_x, y) => 0.85 - Math.abs(y) },
      { id: "c", label: "1 hidden layer · 3 ReLU units (closed triangle)", correct: true, fn: triFn },
      { id: "d", label: "1 hidden layer · 12 ReLU units (12-gon)", correct: false, fn: (x, y) => 1.0 - Math.hypot(x, y) },
    ],
    explanation: "Enclosing a bounded region in $\\mathbb{R}^2$ requires at least $d + 1 = 3$ hyperplanes (a closed triangle); two lines remain unbounded.",
  },
  {
    mode: "wedge",
    label: "Convex 2-ReLU Wedge",
    promptMd: "Aim the 2-ReLU convex wedge (axis $\\theta$ and half-angle $\\alpha$) to capture all positive points at **100% accuracy**.",
    points: [
      [0, 0.2, 1], [-0.35, 0.6, 1], [0.35, 0.6, 1], [0, 1.0, 1], [-0.55, 1.25, 1], [0.55, 1.25, 1], [0, 1.55, 1], [0.2, 0.85, 1],
      [-1.3, 0.4, -1], [1.3, 0.4, -1], [-1.2, -0.5, -1], [1.2, -0.5, -1], [0, -1.1, -1], [-0.6, -1.3, -1], [0.6, -1.3, -1], [-1.4, 0.85, -1], [1.4, 0.85, -1], [0, -0.85, -1],
    ],
    initAngle: 0,
    initParam: 20,
    explanation: "Intersecting two angled ReLU half-spaces creates a convex V-wedge ($\\theta \\approx 90^\\circ, \\alpha \\approx 40^\\circ$) impossible for a single line.",
  },
  {
    mode: "architecture",
    label: "Intertwined Spiral",
    promptMd: "Pick the **minimum** architecture capable of cleanly separating these two non-convex intertwined spiral arms.",
    points: SPIRAL_PTS,
    options: [
      { id: "a", label: "Linear neuron (0 hidden units)", correct: false, fn: (x, y) => x + y },
      { id: "b", label: "1 hidden layer · 2 ReLU units", correct: false, fn: (x, y) => 0.8 - Math.abs(x - y) },
      { id: "c", label: "1 hidden layer · 3 ReLU units (convex triangle)", correct: false, fn: triFn },
      { id: "d", label: "Deep ReLU MLP (2 hidden layers × 8 units)", correct: true, fn: spiralDeepFn },
    ],
    explanation: "Deep compositional layers fold input space repeatedly, creating exponentially more linear regions per parameter to wrap around spiral arms.",
  },
];

const [GRID_N, SIZE, PAD] = [24, 244, 18];
const PLOT_W = SIZE - PAD * 2;
const CELL_PX = PLOT_W / GRID_N;
const toPx = (x: number) => PAD + ((x + 2) / 4) * PLOT_W;
const toPy = (y: number) => PAD + ((2 - y) / 4) * PLOT_W;

export function DlDecisionBoundaryGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const clipId = useId();
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [angle, setAngle] = useState(180);
  const [param, setParam] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const round = ROUNDS[roundIdx];
  const maxScore = ROUNDS.length;

  useEffect(() => {
    setAngle(round.initAngle ?? 0);
    setParam(round.initParam ?? 0);
    setPickedId(null);
    setSubmitted(null);
  }, [roundIdx, round.initAngle, round.initParam]);

  const activeClassifier = useMemo<Classifier | null>(() => {
    if (round.mode === "hyperplane") return hyper(angle, param);
    if (round.mode === "wedge") return wedgeFn(angle, param);
    return pickedId ? round.options?.find((o) => o.id === pickedId)?.fn ?? null : null;
  }, [round, angle, param, pickedId]);

  const { correctCount, totalCount, accuracyPct } = useMemo(() => {
    const total = round.points.length;
    if (!activeClassifier) return { correctCount: 0, totalCount: total, accuracyPct: null };
    const ok = round.points.filter(([x, y, c]) => (activeClassifier(x, y) >= 0 ? 1 : -1) === c).length;
    return { correctCount: ok, totalCount: total, accuracyPct: Math.round((ok / total) * 100) };
  }, [round.points, activeClassifier]);

  const regionCells = useMemo(() => {
    if (!activeClassifier) return [];
    const cells: Array<{ x: number; y: number; pos: boolean }> = [];
    for (let gy = 0; gy < GRID_N; gy++) {
      const wy = 2 - ((gy + 0.5) / GRID_N) * 4;
      for (let gx = 0; gx < GRID_N; gx++) {
        cells.push({ x: PAD + gx * CELL_PX, y: PAD + gy * CELL_PX, pos: activeClassifier(-2 + ((gx + 0.5) / GRID_N) * 4, wy) >= 0 });
      }
    }
    return cells;
  }, [activeClassifier]);

  const recordResult = (isCorrect: boolean) => {
    setSubmitted({ correct: isCorrect });
    setScore((s) => (isCorrect ? s + 1 : s));
    setStreak((st) => (isCorrect ? st + 1 : 0));
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
    }
  };

  // Crisp vector boundary line for hyperplane or two rays for wedge
  const rad = (angle * Math.PI) / 180;
  const [nx, ny] = [Math.cos(rad), Math.sin(rad)];
  const [bx, by] = [-param * nx, -param * ny];

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Deep Learning Mini-Game · Decision Boundary</span></div>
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
          summary="You separated linear half-spaces, carved 2-ReLU wedges, and chose minimal ReLU architectures from XOR to intertwined spirals."
          onRestart={() => { setRoundIdx(0); setScore(0); setStreak(0); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 500 250" role="img" aria-label={`2D point cloud for ${round.label}`}>
              <defs><clipPath id={clipId}><rect x={PAD} y={PAD} width={PLOT_W} height={PLOT_W} /></clipPath></defs>

              <g clipPath={`url(#${clipId})`}>
                {regionCells.map((c, idx) => (
                  <rect key={idx} x={c.x} y={c.y} width={CELL_PX + 0.5} height={CELL_PX + 0.5} fill={c.pos ? "var(--cb-teal-soft)" : "var(--cb-rose-soft)"} />
                ))}
                {round.mode === "hyperplane" && (
                  <line x1={toPx(bx - ny * 4)} y1={toPy(by + nx * 4)} x2={toPx(bx + ny * 4)} y2={toPy(by - nx * 4)} stroke="var(--foreground)" strokeWidth={2} />
                )}
                {round.mode === "wedge" &&
                  ([-1, 1] as const).map((sgn) => {
                    const a = ((angle + sgn * param) * Math.PI) / 180;
                    return <line key={sgn} x1={toPx(0)} y1={toPy(-0.45)} x2={toPx(Math.cos(a) * 4)} y2={toPy(-0.45 + Math.sin(a) * 4)} stroke="var(--foreground)" strokeWidth={2} />;
                  })}
              </g>

              <line x1={PAD} y1={toPy(0)} x2={PAD + PLOT_W} y2={toPy(0)} stroke="var(--border)" strokeWidth={1.2} />
              <line x1={toPx(0)} y1={PAD} x2={toPx(0)} y2={PAD + PLOT_W} stroke="var(--border)" strokeWidth={1.2} />
              <rect x={PAD} y={PAD} width={PLOT_W} height={PLOT_W} fill="none" stroke="var(--border)" strokeWidth={1} />

              {round.points.map(([x, y, c], i) => {
                const [px, py] = [toPx(x), toPy(y)];
                const wrong = activeClassifier !== null && (activeClassifier(x, y) >= 0 ? 1 : -1) !== c;
                return (
                  <g key={`p-${i}`}>
                    {wrong && <circle cx={px} cy={py} r={8.5} fill="none" stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="2 2" />}
                    {c === 1 ? (
                      <circle cx={px} cy={py} r={5} fill="var(--cb-teal)" stroke="var(--card)" strokeWidth={1.4} />
                    ) : (
                      <polygon points={`${px},${py - 5.5} ${px + 5.5},${py} ${px},${py + 5.5} ${px - 5.5},${py}`} fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={2} />
                    )}
                  </g>
                );
              })}

              <g transform="translate(268, 28)">
                <text x={0} y={0} fill="var(--muted-foreground)" fontSize="11.5" fontWeight={600}>DATASET · {round.label.toUpperCase()}</text>
                <text x={0} y={32} fill="var(--foreground)" fontSize="24" fontWeight={650} fontFamily="var(--font-mono)">
                  {accuracyPct !== null ? `${accuracyPct}%` : "Pick model"}
                </text>
                <text x={0} y={50} fill="var(--muted-foreground)" fontSize="12">
                  {accuracyPct !== null ? `${correctCount} / ${totalCount} points classified` : `${totalCount} labeled 2D points`}
                </text>
                <line x1={0} y1={68} x2={212} y2={68} stroke="var(--border)" strokeWidth={1} />
                <circle cx={7} cy={92} r={5} fill="var(--cb-teal)" />
                <text x={20} y={96} fill="var(--foreground)" fontSize="12">Class +1 (positive region)</text>
                <polygon points="7,114 12.5,119.5 7,125 1.5,119.5" fill="var(--card)" stroke="var(--cb-rose)" strokeWidth={2} />
                <text x={20} y={123} fill="var(--foreground)" fontSize="12">Class −1 (negative region)</text>
                <circle cx={7} cy={146} r={6} fill="none" stroke="var(--cb-amber)" strokeWidth={1.6} strokeDasharray="2 2" />
                <text x={20} y={150} fill="var(--muted-foreground)" fontSize="12">Misclassified point</text>
              </g>
            </svg>
          </div>

          <div className="cb-game-prompt"><Markdown className="cb-md">{round.promptMd}</Markdown></div>

          {round.mode !== "architecture" ? (
            <div className="cb-game-controls">
              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={Boolean(submitted)} aria-label="Decrease angle" onClick={() => setAngle((v) => (v - 15 + 360) % 360)}>−</button>
                <input type="range" className="cb-game-slider" style={{ minHeight: 44 }} min={0} max={345} step={15} value={angle} disabled={Boolean(submitted)} aria-label="Direction angle theta" onChange={(e) => setAngle(Number(e.target.value))} />
                <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={Boolean(submitted)} aria-label="Increase angle" onClick={() => setAngle((v) => (v + 15) % 360)}>+</button>
                <span className="cb-game-readout">θ = {angle}°</span>
              </div>

              <div className="cb-game-slider-row">
                <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={Boolean(submitted)} aria-label={round.mode === "wedge" ? "Decrease half-angle" : "Decrease bias"} onClick={() => setParam((v) => (round.mode === "wedge" ? Math.max(15, v - 5) : Math.max(-1.5, Number((v - 0.25).toFixed(2)))))}>−</button>
                <input type="range" className="cb-game-slider" style={{ minHeight: 44 }} min={round.mode === "wedge" ? 15 : -1.5} max={round.mode === "wedge" ? 75 : 1.5} step={round.mode === "wedge" ? 5 : 0.25} value={param} disabled={Boolean(submitted)} aria-label={round.mode === "wedge" ? "Wedge half-angle alpha" : "Bias threshold b"} onChange={(e) => setParam(Number(e.target.value))} />
                <button type="button" className="cb-step-btn" style={{ minHeight: 44, minWidth: 44 }} disabled={Boolean(submitted)} aria-label={round.mode === "wedge" ? "Increase half-angle" : "Increase bias"} onClick={() => setParam((v) => (round.mode === "wedge" ? Math.min(75, v + 5) : Math.min(1.5, Number((v + 0.25).toFixed(2)))))}>+</button>
                <span className="cb-game-readout">{round.mode === "wedge" ? `α = ${param}°` : `b = ${param >= 0 ? `+${param.toFixed(2)}` : param.toFixed(2)}`}</span>
              </div>

              {!submitted && (
                <div><button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={() => recordResult(correctCount === totalCount)}>Lock Boundary</button></div>
              )}
            </div>
          ) : (
            <div className="cb-ex-options" role="group" aria-label="Neural architecture choices">
              {(round.options ?? []).map((opt, idx) => {
                const state = !submitted ? "idle" : opt.correct ? "correct" : pickedId === opt.id ? "wrong" : "idle";
                return (
                  <button key={opt.id} type="button" className="cb-ex-option" style={{ minHeight: 44 }} data-state={state} disabled={Boolean(submitted)} onClick={() => { setPickedId(opt.id); recordResult(opt.correct); }}>
                    <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                    <span className="cb-ex-option-body">{opt.label}</span>
                    {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                    {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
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
