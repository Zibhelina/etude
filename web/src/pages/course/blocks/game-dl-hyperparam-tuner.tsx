import { useMemo, useState } from "react";
import { ArrowRight, CheckCircle2, Flame, Gamepad2, XCircle } from "lucide-react";
import { Markdown } from "@/components/markdown";
import { GameCompleteView, makeProjector, type PlotViewport } from "./game-shared";

interface DiagChoice {
  id: string;
  label: string;
  correct: boolean;
}

interface DiagCase {
  id: string;
  title: string;
  setup: string;
  gradTag: string;
  lossMax: number;
  gradMax: number;
  train: number[];
  val: number[];
  grad: number[];
  choices: DiagChoice[];
  explanation: string;
}

const EPOCHS = 32;
const seq = (fn: (t: number) => number) => Array.from({ length: EPOCHS }, (_, i) => fn(i / (EPOCHS - 1)));
const wave = (i: number, a: number) => Math.sin(i * 4.7) * a + Math.cos(i * 11.3) * (a * 0.55);

const CASES: DiagCase[] = [
  {
    id: "exploding-lr",
    title: "Run #1 · Divergent Training",
    setup: "ResNet-18 · Adam · α = 0.50 · BS = 64",
    gradTag: "‖∇L‖ → 180+",
    lossMax: 6.0,
    gradMax: 100,
    train: seq((u) => Math.min(6.0, 2.25 + 0.18 * Math.sin(u * 25) + 0.25 * Math.exp(u * 4.4) - 0.25)),
    val: seq((u) => Math.min(6.0, 2.32 + 0.22 * Math.cos(u * 23) + 0.30 * Math.exp(u * 4.5) - 0.30)),
    grad: seq((u) => Math.min(100, 2.0 * Math.exp(u * 4.6))),
    choices: [
      { id: "a", label: "Add Dropout (p = 0.5) to every hidden layer", correct: false },
      { id: "b", label: "Lower learning rate α by 10× and add gradient clipping", correct: true },
      { id: "c", label: "Double network width to increase capacity", correct: false },
      { id: "d", label: "Train for 200 more epochs with the same α", correct: false },
    ],
    explanation: "Both losses and $\\|\\nabla\\mathcal{L}\\|$ explode exponentially because steps overshoot the curvature bound $\\alpha > 2/L$. Reducing $\\alpha$ and clipping gradients stabilizes descent immediately.",
  },
  {
    id: "overfit",
    title: "Run #2 · Generalization Split",
    setup: "4-Layer MLP · 2M params · 3k samples · No reg",
    gradTag: "‖∇L‖ ≈ 0.14",
    lossMax: 2.5,
    gradMax: 4.0,
    train: seq((u) => 2.1 * Math.exp(-4.8 * u) + 0.04),
    val: seq((u) => 2.15 * Math.exp(-5.0 * u) + 0.42 + (u > 0.3 ? 1.95 * (u - 0.3) ** 1.45 : 0)),
    grad: seq((u) => 2.8 * Math.exp(-3.1 * u) + 0.12),
    choices: [
      { id: "a", label: "Double the learning rate so training converges faster", correct: false },
      { id: "b", label: "Remove nonlinear activations from hidden layers", correct: false },
      { id: "c", label: "Add weight decay / dropout, data augmentation, or early stopping", correct: true },
      { id: "d", label: "Triple the number of parameters per layer", correct: false },
    ],
    explanation: "Training loss approaches $0$ while validation loss forms a U-curve and climbs — classic **severe overfitting**. Regularization, augmentation, and early stopping close the generalization gap.",
  },
  {
    id: "vanishing",
    title: "Run #3 · Stalled Deep Network",
    setup: "12-Layer Sigmoid MLP · SGD · α = 0.05",
    gradTag: "‖∇L‖ ≈ 1e-4",
    lossMax: 2.6,
    gradMax: 2.0,
    train: seq((u) => 2.31 - 0.04 * u + 0.01 * Math.sin(u * 14)),
    val: seq((u) => 2.32 - 0.03 * u + 0.012 * Math.cos(u * 12)),
    grad: seq((u) => 0.18 * Math.exp(-10 * u) + 0.008),
    choices: [
      { id: "a", label: "Replace Sigmoid with ReLU + He init (and residual skips)", correct: true },
      { id: "b", label: "Increase L2 weight decay by 10×", correct: false },
      { id: "c", label: "Add 6 more Sigmoid layers for deeper features", correct: false },
      { id: "d", label: "Shrink mini-batch size to 2 samples", correct: false },
    ],
    explanation: "Since $\\sigma'(z) \\le 0.25$, multiplying 12 derivatives yields $\\le 0.25^{12} \\approx 6\\times 10^{-8}$ — **vanishing gradients** stall learning. ReLU, He init, and residual skips preserve gradient norm.",
  },
  {
    id: "underfit",
    title: "Run #4 · High Flat Plateau",
    setup: "1-Layer MLP (4 units) · 50k samples · L2 = 0.10",
    gradTag: "‖∇L‖ ≈ 0.35",
    lossMax: 2.5,
    gradMax: 3.0,
    train: seq((u) => 1.38 + 0.88 * Math.exp(-5.5 * u)),
    val: seq((u) => 1.43 + 0.86 * Math.exp(-5.4 * u)),
    grad: seq((u) => 0.32 + 1.9 * Math.exp(-4.8 * u)),
    choices: [
      { id: "a", label: "Add Dropout (p = 0.6) to curb variance", correct: false },
      { id: "b", label: "Stop training earlier at epoch 8", correct: false },
      { id: "c", label: "Inject random label noise into the training set", correct: false },
      { id: "d", label: "Increase model capacity (width/depth) and reduce excess L2", correct: true },
    ],
    explanation: "Train and validation loss plateau high **together** with virtually zero gap — high bias (**underfitting**). More hidden units/layers and less excessive weight decay raise expressivity.",
  },
  {
    id: "batch-noise",
    title: "Run #5 · Violent Step Variance",
    setup: "ConvNet · SGD · Batch Size = 2 · α = 0.15",
    gradTag: "‖∇L‖ erratic",
    lossMax: 2.8,
    gradMax: 10.0,
    train: seq((u) => Math.max(0.25, 1.95 - 0.85 * u + wave(u * 31, 0.42))),
    val: seq((u) => Math.max(0.35, 2.05 - 0.78 * u + wave(u * 31 + 1.2, 0.46))),
    grad: seq((u) => Math.max(0.4, 4.8 + wave(u * 31, 3.6))),
    choices: [
      { id: "a", label: "Shrink batch size further to 1 for more updates", correct: false },
      { id: "b", label: "Increase mini-batch size (or gradient accumulation) & decay α", correct: true },
      { id: "c", label: "Switch every ReLU activation to Sigmoid", correct: false },
      { id: "d", label: "Delete the validation split from evaluation", correct: false },
    ],
    explanation: "Tiny batches ($B=2$) produce high-variance stochastic gradient estimates ($\\mathrm{Var} \\propto 1/B$), causing violent loss thrashing. Larger batches + LR decay smooth convergence.",
  },
  {
    id: "attn-sat",
    title: "Run #6 · Frozen Transformer Attention",
    setup: "6-Layer Transformer · d_k = 512 · No 1/√d_k scale",
    gradTag: "‖∇L_attn‖ → 0",
    lossMax: 2.6,
    gradMax: 3.0,
    train: seq((u) => 2.12 + 0.35 * Math.exp(-8 * u) + 0.03 * Math.sin(u * 20) * Math.exp(-3 * u)),
    val: seq((u) => 2.18 + 0.32 * Math.exp(-8 * u) + 0.03 * Math.cos(u * 18) * Math.exp(-3 * u)),
    grad: seq((u) => 2.2 * Math.exp(-9 * u) + 0.025),
    choices: [
      { id: "a", label: "Multiply QKᵀ logits by d_k to sharpen focus", correct: false },
      { id: "b", label: "Remove residual skip connections around attention", correct: false },
      { id: "c", label: "Scale attention logits by 1/√d_k before softmax and add LR warmup", correct: true },
      { id: "d", label: "Remove causal masking from the decoder layers", correct: false },
    ],
    explanation: "At $d_k = 512$, unscaled dot products have variance $\\propto d_k$, pushing softmax into saturated one-hot corners where its Jacobian $p(1-p)\\approx 0$. Dividing by $\\sqrt{d_k}$ restores healthy gradients.",
  },
];

function polyline(vals: number[], vp: PlotViewport): string {
  const { toX, toY } = makeProjector(vp);
  return vals
    .map((v, i) => `${i === 0 ? "M" : "L"}${toX(i).toFixed(1)},${toY(Math.min(vp.yMax, Math.max(vp.yMin, v))).toFixed(1)}`)
    .join(" ");
}

export function DlHyperparamTunerGame({
  gameId, title, subtitle, savedBest, onComplete,
}: {
  gameId: string; title: string; subtitle: string; savedBest: number;
  config?: Record<string, unknown>;
  onComplete(gameId: string, score: number, maxScore: number): void;
}) {
  const [roundIdx, setRoundIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<null | { correct: boolean }>(null);
  const [done, setDone] = useState(false);

  const cur = CASES[roundIdx];
  const maxScore = CASES.length;

  const lossVp: PlotViewport = useMemo(
    () => ({ width: 520, height: 146, padL: 42, padR: 16, padT: 22, padB: 20, xMin: 0, xMax: EPOCHS - 1, yMin: 0, yMax: cur.lossMax }),
    [cur.lossMax],
  );
  const gradVp: PlotViewport = useMemo(
    () => ({ width: 520, height: 106, padL: 42, padR: 16, padT: 20, padB: 24, xMin: 0, xMax: EPOCHS - 1, yMin: 0, yMax: cur.gradMax }),
    [cur.gradMax],
  );

  const trainPath = useMemo(() => polyline(cur.train, lossVp), [cur.train, lossVp]);
  const valPath = useMemo(() => polyline(cur.val, lossVp), [cur.val, lossVp]);
  const gradPath = useMemo(() => polyline(cur.grad, gradVp), [cur.grad, gradVp]);

  const submitChoice = (ch: DiagChoice) => {
    if (submitted) return;
    setPickedId(ch.id);
    setSubmitted({ correct: ch.correct });
    setScore((s) => (ch.correct ? s + 1 : s));
    setStreak((st) => (ch.correct ? st + 1 : 0));
  };

  const handleNext = () => {
    if (roundIdx + 1 >= maxScore) {
      setDone(true);
      onComplete(gameId, score, maxScore);
    } else {
      setRoundIdx((i) => i + 1);
      setPickedId(null);
      setSubmitted(null);
    }
  };

  const lastTrain = cur.train[cur.train.length - 1];
  const lastVal = cur.val[cur.val.length - 1];
  const lossProj = makeProjector(lossVp);
  const gradProj = makeProjector(gradVp);

  return (
    <section className="cb-block cb-game-block" aria-label={title}>
      <header className="cb-head">
        <div className="cb-head-main">
          <div className="cb-kicker"><Gamepad2 size={13} aria-hidden /><span>Deep Learning Mini-Game · Training Diagnostics</span></div>
          <h3 className="cb-title">{title}</h3>
          {subtitle && <div className="cb-subtitle"><Markdown className="cb-md cb-md-inline">{subtitle}</Markdown></div>}
        </div>
        <div className="cb-game-stats">
          {!done && <span className="cb-pill cb-tabular">Case {roundIdx + 1} / {maxScore}</span>}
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
          summary="You diagnosed exploding learning rates, overfitting, vanishing sigmoid gradients, underfitting, tiny-batch noise, and unscaled attention saturation."
          onRestart={() => { setRoundIdx(0); setScore(0); setStreak(0); setPickedId(null); setSubmitted(null); setDone(false); }}
        />
      ) : (
        <>
          <div className="cb-game-stats" style={{ marginBottom: 10 }}>
            <span className="cb-pill">{cur.setup}</span>
            <span className="cb-pill cb-pill-teal cb-tabular">Train {lastTrain >= cur.lossMax - 0.05 ? "NaN/↑" : lastTrain.toFixed(2)}</span>
            <span className="cb-pill cb-pill-warn cb-tabular">Val {lastVal >= cur.lossMax - 0.05 ? "NaN/↑" : lastVal.toFixed(2)}</span>
            <span className="cb-pill cb-tabular">{cur.gradTag}</span>
          </div>

          <div className="cb-game-stage">
            <svg className="cb-game-svg" viewBox="0 0 520 256" role="img" aria-label={`Training loss and gradient norm telemetry for ${cur.title}`}>
              {/* Top Panel: Train vs Validation Loss */}
              <text x={lossVp.padL} y={14} fill="var(--foreground)" fontSize="11.5" fontWeight={600}>
                {cur.title} · Loss Curves
              </text>
              <text x={lossVp.width - lossVp.padR} y={14} textAnchor="end" fontSize="11" fontWeight={560}>
                <tspan fill="var(--cb-teal)">— Train Loss</tspan>
                <tspan fill="var(--cb-rose)">{"   --- Val Loss"}</tspan>
              </text>

              {[0, 0.5, 1].map((frac) => {
                const v = cur.lossMax * frac;
                const py = lossProj.toY(v);
                return (
                  <g key={`lg-${frac}`}>
                    <line x1={lossVp.padL} x2={lossVp.width - lossVp.padR} y1={py} y2={py} stroke="color-mix(in oklab, var(--foreground) 9%, transparent)" strokeWidth={1} />
                    <text x={lossVp.padL - 6} y={py + 3.5} textAnchor="end" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">{v.toFixed(1)}</text>
                  </g>
                );
              })}
              <rect x={lossVp.padL} y={lossVp.padT} width={lossVp.width - lossVp.padL - lossVp.padR} height={lossVp.height - lossVp.padT - lossVp.padB} fill="none" stroke="var(--border)" strokeWidth={1} />
              <path d={trainPath} fill="none" stroke="var(--cb-teal)" strokeWidth={2.2} strokeLinejoin="round" />
              <path d={valPath} fill="none" stroke="var(--cb-rose)" strokeWidth={2.2} strokeDasharray="6 4" strokeLinejoin="round" />

              {/* Bottom Panel: Gradient Norm Profile */}
              <g transform="translate(0, 148)">
                <text x={gradVp.padL} y={13} fill="var(--foreground)" fontSize="11.5" fontWeight={600}>
                  Gradient Norm ‖∇L‖
                </text>
                <text x={gradVp.width - gradVp.padR} y={13} textAnchor="end" fill="var(--cb-amber)" fontSize="11" fontWeight={560}>
                  {cur.gradTag}
                </text>

                {[0, 0.5, 1].map((frac) => {
                  const v = cur.gradMax * frac;
                  const py = gradProj.toY(v);
                  return (
                    <g key={`gg-${frac}`}>
                      <line x1={gradVp.padL} x2={gradVp.width - gradVp.padR} y1={py} y2={py} stroke="color-mix(in oklab, var(--foreground) 9%, transparent)" strokeWidth={1} />
                      <text x={gradVp.padL - 6} y={py + 3.5} textAnchor="end" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">{v >= 10 ? Math.round(v) : v.toFixed(1)}</text>
                    </g>
                  );
                })}
                {[0, 10, 20, 31].map((ep) => (
                  <text key={`ep-${ep}`} x={gradProj.toX(ep)} y={gradVp.height - 6} textAnchor="middle" fill="var(--muted-foreground)" fontSize="10.5" fontFamily="var(--font-mono)">
                    Ep {ep + 1}
                  </text>
                ))}
                <rect x={gradVp.padL} y={gradVp.padT} width={gradVp.width - gradVp.padL - gradVp.padR} height={gradVp.height - gradVp.padT - gradVp.padB} fill="none" stroke="var(--border)" strokeWidth={1} />
                <path d={gradPath} fill="none" stroke="var(--cb-amber)" strokeWidth={2.2} strokeLinejoin="round" />
              </g>
            </svg>
          </div>

          <div className="cb-game-prompt">
            Inspect the loss trajectory and gradient-norm profile above. Choose the{" "}
            <strong>single best principled engineering intervention</strong>:
          </div>

          <div className="cb-ex-options" role="group" aria-label="Diagnostic intervention options">
            {cur.choices.map((ch, idx) => {
              const state = !submitted ? "idle" : ch.correct ? "correct" : pickedId === ch.id ? "wrong" : "idle";
              return (
                <button key={ch.id} type="button" className="cb-ex-option" style={{ minHeight: 44 }} data-state={state} disabled={Boolean(submitted)} onClick={() => submitChoice(ch)}>
                  <span className="cb-ex-key">{String.fromCharCode(65 + idx)}</span>
                  <span className="cb-ex-option-body">{ch.label}</span>
                  {state === "correct" && <CheckCircle2 size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-sage)" }} aria-hidden />}
                  {state === "wrong" && <XCircle size={16} className="cb-ex-option-icon" style={{ color: "var(--cb-rose)" }} aria-hidden />}
                </button>
              );
            })}
          </div>

          {submitted && (
            <>
              <div className="cb-feedback" data-tone={submitted.correct ? "correct" : "wrong"} role="status">
                {submitted.correct ? <CheckCircle2 size={17} className="cb-feedback-icon" aria-hidden /> : <XCircle size={17} className="cb-feedback-icon" aria-hidden />}
                <div className="cb-feedback-body"><Markdown className="cb-md cb-md-inline">{cur.explanation}</Markdown></div>
              </div>
              <div className="cb-deck-actions">
                <button type="button" className="cb-btn cb-btn-primary" style={{ minHeight: 44 }} onClick={handleNext}>
                  <span>{roundIdx + 1 >= maxScore ? "See Final Score" : "Next Case"}</span>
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
