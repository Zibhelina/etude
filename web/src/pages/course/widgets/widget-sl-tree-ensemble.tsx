import { useId, useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { PlotGridAndAxes, clamp, createPlot, fmtNum, samplePath, type PlotMapper, type WidgetProps } from "./calc-plot";

type EnsembleMode = "tree" | "rf" | "boost";
type TreeNode = { leaf: true; val: number } | { leaf: false; thresh: number; left: TreeNode; right: TreeNode };

const TAP = { minHeight: 44 };
const SIGMA = 0.28;
const NOISE_FLOOR = SIGMA * SIGMA;
const [N_TRAIN, N_TEST, GRID_N, RF_MAX, BOOST_MAX] = [48, 160, 180, 60, 50] as const;

const trueFn = (x: number) => Math.sin(1.8 * Math.PI * x) + 0.42 * Math.cos(3.2 * Math.PI * x);

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const randn = (rng: () => number) => Math.sqrt(-2 * Math.log(Math.max(1e-12, rng()))) * Math.cos(2 * Math.PI * rng());

function fitTree1D(xs: Float64Array, ys: Float64Array, idxs: number[], maxDepth: number, minLeaf: number, rng?: () => number): TreeNode {
  const n = idxs.length;
  let total = 0;
  for (let i = 0; i < n; i++) total += ys[idxs[i]];
  const mean = n > 0 ? total / n : 0;
  if (maxDepth <= 0 || n < 2 * minLeaf) return { leaf: true, val: mean };

  const sorted = [...idxs].sort((a, b) => xs[a] - xs[b]);
  let bestScore = (total * total) / n;
  let bestSplit = -1;
  let leftSum = 0;
  for (let k = 1; k <= n - minLeaf; k++) {
    leftSum += ys[sorted[k - 1]];
    if (k < minLeaf || xs[sorted[k]] - xs[sorted[k - 1]] < 1e-9 || (rng && rng() > 0.58)) continue;
    const rightSum = total - leftSum;
    const score = (leftSum * leftSum) / k + (rightSum * rightSum) / (n - k);
    if (score > bestScore + 1e-10) {
      bestScore = score;
      bestSplit = k;
    }
  }
  if (bestSplit < 0) return { leaf: true, val: mean };
  return {
    leaf: false,
    thresh: 0.5 * (xs[sorted[bestSplit - 1]] + xs[sorted[bestSplit]]),
    left: fitTree1D(xs, ys, sorted.slice(0, bestSplit), maxDepth - 1, minLeaf, rng),
    right: fitTree1D(xs, ys, sorted.slice(bestSplit), maxDepth - 1, minLeaf, rng),
  };
}

function predictTree(node: TreeNode, x: number): number {
  let cur = node;
  while (!cur.leaf) cur = x <= cur.thresh ? cur.left : cur.right;
  return cur.val;
}

function mseOf(pred: Float64Array, target: Float64Array): number {
  let acc = 0;
  for (let i = 0; i < pred.length; i++) acc += (pred[i] - target[i]) ** 2;
  return acc / pred.length;
}

function gridPath(gridX: Float64Array, arr: Float64Array, plot: PlotMapper): string {
  return Array.from(arr, (y, i) => `${i === 0 ? "M" : "L"}${plot.sx(gridX[i]).toFixed(1)},${plot.sy(clamp(y, -2, 2)).toFixed(1)}`).join(" ");
}

export function SlTreeEnsembleLabWidget({ config }: WidgetProps) {
  const clipTop = useId();
  const clipBot = useId();
  const initMode: EnsembleMode = config?.defaultMode === "rf" || config?.defaultMode === "boost" ? config.defaultMode : "tree";

  const [mode, setMode] = useState<EnsembleMode>(initMode);
  const [depth, setDepth] = useState(3);
  const [numTrees, setNumTrees] = useState(25);
  const [stages, setStages] = useState(14);
  const [eta, setEta] = useState(0.15);
  const [seed, setSeed] = useState(1);

  const data = useMemo(() => {
    const rngTrain = mulberry32(seed * 6151 + 103);
    const rngTest = mulberry32(99173);
    const trainX = new Float64Array(N_TRAIN);
    const trainY = new Float64Array(N_TRAIN);
    for (let i = 0; i < N_TRAIN; i++) {
      const x = clamp((i + 0.15 + 0.7 * rngTrain()) / N_TRAIN, 0.015, 0.985);
      trainX[i] = x;
      trainY[i] = trueFn(x) + SIGMA * randn(rngTrain);
    }
    const testX = Float64Array.from({ length: N_TEST }, (_, i) => (i + 0.5) / N_TEST);
    const testY = Float64Array.from(testX, (x) => trueFn(x) + SIGMA * randn(rngTest));
    const gridX = Float64Array.from({ length: GRID_N }, (_, i) => i / (GRID_N - 1));
    const allIdx = Array.from({ length: N_TRAIN }, (_, i) => i);
    return { trainX, trainY, testX, testY, gridX, allIdx };
  }, [seed]);

  const model = useMemo(() => {
    const { trainX, trainY, testX, testY, gridX, allIdx } = data;
    const gridPred = new Float64Array(GRID_N);
    const sampleCurves: Float64Array[] = [];
    const curve: Array<{ x: number; trainMse: number; testMse: number }> = [];

    if (mode === "tree") {
      for (let d = 1; d <= 6; d++) {
        const t = fitTree1D(trainX, trainY, allIdx, d, d >= 5 ? 1 : 2);
        curve.push({
          x: d,
          trainMse: mseOf(Float64Array.from(trainX, (x) => predictTree(t, x)), trainY),
          testMse: mseOf(Float64Array.from(testX, (x) => predictTree(t, x)), testY),
        });
        if (d === depth) for (let i = 0; i < GRID_N; i++) gridPred[i] = predictTree(t, gridX[i]);
      }
      const c = curve[depth - 1];
      return { gridPred, sampleCurves, curve, curX: depth, xMin: 1, xMax: 6, xTicks: [1, 2, 3, 4, 5, 6], curTrain: c.trainMse, curTest: c.testMse };
    }

    if (mode === "rf") {
      const rng = mulberry32(seed * 3571 + 42);
      const sumTr = new Float64Array(N_TRAIN);
      const sumTe = new Float64Array(N_TEST);
      const sumGrid = new Float64Array(GRID_N);
      const marks = new Set([1, 2, 4, 8, 12, 18, 25, 35, 48, 60, numTrees]);
      let [curTrain, curTest] = [0, 0];
      for (let b = 1; b <= RF_MAX; b++) {
        const boot = Array.from({ length: N_TRAIN }, () => Math.floor(rng() * N_TRAIN));
        const tree = fitTree1D(trainX, trainY, boot, 5, 2, rng);
        for (let i = 0; i < N_TRAIN; i++) sumTr[i] += predictTree(tree, trainX[i]);
        for (let i = 0; i < N_TEST; i++) sumTe[i] += predictTree(tree, testX[i]);
        if (b <= numTrees) {
          for (let i = 0; i < GRID_N; i++) sumGrid[i] += predictTree(tree, gridX[i]);
          if (b <= 5) sampleCurves.push(Float64Array.from(gridX, (x) => predictTree(tree, x)));
        }
        if (marks.has(b)) {
          const trMse = mseOf(Float64Array.from(sumTr, (v) => v / b), trainY);
          const teMse = mseOf(Float64Array.from(sumTe, (v) => v / b), testY);
          curve.push({ x: b, trainMse: trMse, testMse: teMse });
          if (b === numTrees) [curTrain, curTest] = [trMse, teMse];
        }
      }
      for (let i = 0; i < GRID_N; i++) gridPred[i] = sumGrid[i] / numTrees;
      return { gridPred, sampleCurves, curve, curX: numTrees, xMin: 1, xMax: RF_MAX, xTicks: [1, 15, 30, 45, 60], curTrain, curTest };
    }

    const meanY = trainY.reduce((a, b) => a + b, 0) / N_TRAIN;
    const fTr = new Float64Array(N_TRAIN).fill(meanY);
    const fTe = new Float64Array(N_TEST).fill(meanY);
    const fGrid = new Float64Array(GRID_N).fill(meanY);
    const resid = new Float64Array(N_TRAIN);
    let [curTrain, curTest] = [0, 0];
    for (let m = 1; m <= BOOST_MAX; m++) {
      for (let i = 0; i < N_TRAIN; i++) resid[i] = trainY[i] - fTr[i];
      const weak = fitTree1D(trainX, resid, allIdx, 2, 3);
      for (let i = 0; i < N_TRAIN; i++) fTr[i] += eta * predictTree(weak, trainX[i]);
      for (let i = 0; i < N_TEST; i++) fTe[i] += eta * predictTree(weak, testX[i]);
      const [trMse, teMse] = [mseOf(fTr, trainY), mseOf(fTe, testY)];
      curve.push({ x: m, trainMse: trMse, testMse: teMse });
      if (m <= stages) for (let i = 0; i < GRID_N; i++) fGrid[i] += eta * predictTree(weak, gridX[i]);
      if (m === stages) [curTrain, curTest] = [trMse, teMse];
    }
    gridPred.set(fGrid);
    return { gridPred, sampleCurves, curve, curX: stages, xMin: 1, xMax: BOOST_MAX, xTicks: [1, 10, 20, 30, 40, 50], curTrain, curTest };
  }, [data, mode, depth, numTrees, stages, eta, seed]);

  const topPlot = useMemo(
    () => createPlot({ width: 620, height: 204, padLeft: 46, padRight: 18, padTop: 26, padBottom: 34, xMin: 0, xMax: 1, yMin: -2.0, yMax: 2.0 }),
    [],
  );
  const botPlot = useMemo(() => {
    const peak = model.curve.reduce((mx, p) => Math.max(mx, p.trainMse, p.testMse), 0.35);
    return createPlot({
      width: 620, height: 132, padLeft: 46, padRight: 18, padTop: 22, padBottom: 38,
      xMin: model.xMin, xMax: model.xMax, yMin: 0, yMax: clamp(peak * 1.15, 0.36, 1.35),
    });
  }, [model.curve, model.xMin, model.xMax]);

  const truePath = useMemo(() => samplePath(trueFn, 0, 1, 160, topPlot), [topPlot]);
  const fitPath = useMemo(() => gridPath(data.gridX, model.gridPred, topPlot), [data.gridX, model.gridPred, topPlot]);
  const trainCurvePath = model.curve.map((p, i) => `${i === 0 ? "M" : "L"}${botPlot.sx(p.x).toFixed(1)},${botPlot.sy(p.trainMse).toFixed(1)}`).join(" ");
  const testCurvePath = model.curve.map((p, i) => `${i === 0 ? "M" : "L"}${botPlot.sx(p.x).toFixed(1)},${botPlot.sy(p.testMse).toFixed(1)}`).join(" ");
  const bestPt = model.curve.reduce((best, p) => (p.testMse < best.testMse ? p : best), model.curve[0]);
  const gap = model.curTest - model.curTrain;
  const regime =
    model.curTrain > 0.16 && gap < 0.08
      ? "High Bias (Underfit)"
      : gap > 0.11 || model.curTest > bestPt.testMse * 1.16
        ? "High Variance (Overfit)"
        : "Bias–Variance Sweet Spot";

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Tree and ensemble methods">
          {([["tree", "Single Tree"], ["rf", "Random Forest"], ["boost", "Gradient Boosting"]] as const).map(([id, lbl]) => (
            <button key={id} type="button" role="tab" className="cw-tab" style={TAP} aria-selected={mode === id} onClick={() => setMode(id)}>{lbl}</button>
          ))}
        </div>
        <button type="button" className="cw-btn" style={TAP} onClick={() => setSeed((s) => s + 1)}>Resample data (#{seed})</button>
      </div>

      <div className="cw-controls">
        {mode === "tree" && (
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Maximum tree depth <CourseMath tex="d" /></span>
              <span className="cw-control-val cw-accent">d = {depth} (≤ {2 ** depth} leaves)</span>
            </div>
            <input type="range" className="cw-slider" style={TAP} min={1} max={6} step={1} value={depth} aria-label="Decision tree max depth d" onChange={(e) => setDepth(Number(e.target.value))} />
          </div>
        )}
        {mode === "rf" && (
          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">Bagged bootstrap trees <CourseMath tex="B" /></span>
              <span className="cw-control-val cw-accent">B = {numTrees} trees (depth 5)</span>
            </div>
            <input type="range" className="cw-slider" style={TAP} min={1} max={RF_MAX} step={1} value={numTrees} aria-label="Number of bagged trees B" onChange={(e) => setNumTrees(Number(e.target.value))} />
          </div>
        )}
        {mode === "boost" && (
          <>
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Boosting stages <CourseMath tex="M" /></span>
                <span className="cw-control-val cw-accent">M = {stages} depth-2 trees</span>
              </div>
              <input type="range" className="cw-slider" style={TAP} min={1} max={BOOST_MAX} step={1} value={stages} aria-label="Boosting stages M" onChange={(e) => setStages(Number(e.target.value))} />
            </div>
            <div className="cw-control">
              <div className="cw-control-head">
                <span className="cw-control-label">Shrinkage learning rate <CourseMath tex="\eta" /></span>
                <span className="cw-control-val cw-contrast">η = {eta.toFixed(2)}</span>
              </div>
              <input type="range" className="cw-slider" style={TAP} min={0.05} max={0.5} step={0.05} value={eta} aria-label="Boosting learning rate eta" onChange={(e) => setEta(Number(e.target.value))} />
            </div>
          </>
        )}
      </div>

      <div className="cw-stage cw-stage-stack">
        <svg viewBox={`0 0 ${topPlot.width} ${topPlot.height}`} className="cw-svg" role="img" aria-label="1D noisy regression curve fit comparison">
          <defs><clipPath id={clipTop}><rect x={topPlot.padLeft} y={topPlot.padTop} width={topPlot.plotW} height={topPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes plot={topPlot} xTicks={[0, 0.25, 0.5, 0.75, 1]} yTicks={[-2, -1, 0, 1, 2]} xAxisLabel="Feature x" xAxisLabelAlign="center" yAxisLabel="Response y" tickFontSize={11.5} labelFontSize={12} />
          <g clipPath={`url(#${clipTop})`}>
            {Array.from(data.trainX, (x, i) => (
              <circle key={i} cx={topPlot.sx(x)} cy={topPlot.sy(clamp(data.trainY[i], -2, 2))} r={3} fill="var(--cw-axis)" opacity={0.62} />
            ))}
            {model.sampleCurves.map((arr, idx) => (
              <path key={`rf-${idx}`} d={gridPath(data.gridX, arr, topPlot)} fill="none" stroke="var(--cw-accent)" strokeWidth={1} opacity={0.22} />
            ))}
            <path d={truePath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} strokeDasharray="6 4" />
            <path d={fitPath} fill="none" stroke="var(--cw-accent)" strokeWidth={2.4} strokeLinejoin="round" />
          </g>
          <text x={topPlot.padLeft + topPlot.plotW} y={16} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11.5 }}>
            <tspan style={{ fill: "var(--cw-contrast)" }}>--- True f(x)</tspan>
            <tspan style={{ fill: "var(--cw-accent)" }}>{"   — Fitted f̂(x)"}</tspan>
            <tspan style={{ fill: "var(--muted-foreground)" }}>{`   ● n=${N_TRAIN} noisy pts`}</tspan>
          </text>
        </svg>

        <div className="cw-stage-divider" />

        <svg viewBox={`0 0 ${botPlot.width} ${botPlot.height}`} className="cw-svg" role="img" aria-label="Train versus Test MSE across model complexity">
          <defs><clipPath id={clipBot}><rect x={botPlot.padLeft} y={botPlot.padTop} width={botPlot.plotW} height={botPlot.plotH} /></clipPath></defs>
          <PlotGridAndAxes
            plot={botPlot}
            xTicks={model.xTicks}
            yTicks={[0, Number((botPlot.yMax * 0.5).toFixed(2)), Number(botPlot.yMax.toFixed(2))]}
            xAxisLabel={mode === "tree" ? "Tree Depth d" : mode === "rf" ? "Bootstrap Trees B" : "Boosting Stages M"}
            xAxisLabelAlign="center"
            yAxisLabel="MSE"
            tickFontSize={11}
            labelFontSize={11.5}
          />
          <g clipPath={`url(#${clipBot})`}>
            <line x1={botPlot.padLeft} x2={botPlot.padLeft + botPlot.plotW} y1={botPlot.sy(NOISE_FLOOR)} y2={botPlot.sy(NOISE_FLOOR)} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="2 3" />
            <line x1={botPlot.sx(model.curX)} x2={botPlot.sx(model.curX)} y1={botPlot.padTop} y2={botPlot.padTop + botPlot.plotH} stroke="var(--foreground)" strokeWidth={1.2} strokeDasharray="3 3" opacity={0.55} />
            <path d={trainCurvePath} fill="none" stroke="var(--cw-accent)" strokeWidth={2} />
            <path d={testCurvePath} fill="none" stroke="var(--cw-contrast)" strokeWidth={2.2} strokeDasharray="5 3" />
            <circle cx={botPlot.sx(bestPt.x)} cy={botPlot.sy(bestPt.testMse)} r={5.5} fill="var(--card)" stroke="var(--cw-positive)" strokeWidth={2.2} />
            <circle cx={botPlot.sx(model.curX)} cy={botPlot.sy(model.curTrain)} r={4.2} fill="var(--cw-accent)" stroke="var(--card)" strokeWidth={1.5} />
            <circle cx={botPlot.sx(model.curX)} cy={botPlot.sy(model.curTest)} r={4.5} fill="var(--cw-contrast)" stroke="var(--card)" strokeWidth={1.5} />
          </g>
          <text x={botPlot.padLeft + botPlot.plotW} y={14} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 11 }}>
            <tspan style={{ fill: "var(--cw-accent)" }}>— Train MSE</tspan>
            <tspan style={{ fill: "var(--cw-contrast)" }}>{"   --- Test MSE"}</tspan>
            <tspan style={{ fill: "var(--cw-positive)" }}>{`   ○ Sweet spot (${bestPt.x})`}</tspan>
          </text>
        </svg>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Train MSE</span>
          <span className="cw-metric-v cw-accent">{fmtNum(model.curTrain, 3)}</span>
          <span className="cw-metric-k">Noise floor <CourseMath tex={`\\sigma^2 = ${NOISE_FLOOR.toFixed(3)}`} /></span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Test MSE (out-of-sample)</span>
          <span className="cw-metric-v cw-contrast">{fmtNum(model.curTest, 3)}</span>
          <span className="cw-metric-k">Best Test = {fmtNum(bestPt.testMse, 3)} at {bestPt.x}</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Generalization gap</span>
          <span className={`cw-metric-v ${gap > 0.11 ? "cw-negative" : "cw-positive"}`}>{gap >= 0 ? "+" : ""}{fmtNum(gap, 3)}</span>
          <span className="cw-metric-k">Test MSE − Train MSE</span>
        </div>
        <div className="cw-metric">
          <span className="cw-metric-k">Bias–variance regime</span>
          <span className={`cw-metric-v ${regime.includes("Sweet") ? "cw-positive" : "cw-contrast"}`}>{regime}</span>
          <span className="cw-metric-k">{mode === "rf" ? "Averaging cuts variance" : mode === "boost" ? "Sequential residual fit" : "Single partition tree"}</span>
        </div>
      </div>

      <p className="cw-note">
        Hit <strong>Resample data</strong> at depth <CourseMath tex="d=6" /> to watch a single deep tree chase noise, switch to <strong>Random Forest</strong> to average variance away monotonically, then try <strong>Gradient Boosting</strong> with high <CourseMath tex="\eta" /> to spot early-stopping overfitting.
      </p>
    </div>
  );
}
