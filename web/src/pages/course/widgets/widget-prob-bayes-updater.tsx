import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, type WidgetProps } from "./calc-plot";

function pct(v: number, digits = 1): string {
  return `${(v * 100).toFixed(digits)}%`;
}

export function ProbBayesUpdaterWidget({ config }: WidgetProps) {
  const initPrior =
    typeof config?.defaultPrior === "number" ? clamp(config.defaultPrior, 0.005, 0.5) : 0.05;
  const initSens =
    typeof config?.defaultSensitivity === "number"
      ? clamp(config.defaultSensitivity, 0.5, 0.999)
      : 0.95;
  const initFpr =
    typeof config?.defaultFpr === "number"
      ? clamp(config.defaultFpr, 0.005, 0.3)
      : typeof config?.defaultSpecificity === "number"
        ? clamp(1 - config.defaultSpecificity, 0.005, 0.3)
        : 0.1;

  const [prior, setPrior] = useState(initPrior);
  const [sens, setSens] = useState(initSens);
  const [fpr, setFpr] = useState(initFpr);
  const [secondTest, setSecondTest] = useState(false);

  const stats = useMemo(() => {
    const tp1 = prior * sens;
    const fn1 = prior * (1 - sens);
    const fp1 = (1 - prior) * fpr;
    const tn1 = (1 - prior) * (1 - fpr);
    const pPos1 = tp1 + fp1;
    const post1 = pPos1 > 0 ? tp1 / pPos1 : 0;

    // 2nd independent positive test uses post1 as updated prior (exact: p*s^2 / (p*s^2 + (1-p)*f^2))
    const tp2 = post1 * sens;
    const fn2 = post1 * (1 - sens);
    const fp2 = (1 - post1) * fpr;
    const tn2 = (1 - post1) * (1 - fpr);
    const pPos2 = tp2 + fp2;
    const post2 = pPos2 > 0 ? tp2 / pPos2 : 0;

    const activePrior = secondTest ? post1 : prior;
    const tp = secondTest ? tp2 : tp1;
    const fn = secondTest ? fn2 : fn1;
    const fp = secondTest ? fp2 : fp1;
    const tn = secondTest ? tn2 : tn1;
    const pPos = secondTest ? pPos2 : pPos1;
    const post = secondTest ? post2 : post1;
    const lr = sens / fpr;
    const activeLr = secondTest ? lr * lr : lr;
    return { post1, post2, activePrior, tp, fn, fp, tn, pPos, post, lr, activeLr };
  }, [prior, sens, fpr, secondTest]);

  // Unit-square geometry (exact 212x212 1:1 square on left with generous gutter for FPR label)
  const sqX = 48;
  const sqY = 38;
  const sqS = 212;
  const wH = clamp(stats.activePrior * sqS, 1.5, sqS - 1.5);
  const wHc = sqS - wH;
  const hTP = clamp(sens * sqS, 1, sqS);
  const hFP = clamp(fpr * sqS, 1, sqS);

  const barX = 348;
  const barW = 274;

  const formulaTex = secondTest
    ? `P(H \\mid +_1,+_2) = \\frac{${sens.toFixed(3)}^2(${prior.toFixed(3)})}{${sens.toFixed(3)}^2(${prior.toFixed(3)}) + ${fpr.toFixed(3)}^2(${(1 - prior).toFixed(3)})} = ${stats.post2.toFixed(3)} = ${(stats.post2 * 100).toFixed(1)}\\%`
    : `P(H \\mid +) = \\frac{${sens.toFixed(3)}(${prior.toFixed(3)})}{${sens.toFixed(3)}(${prior.toFixed(3)}) + ${fpr.toFixed(3)}(${(1 - prior).toFixed(3)})} = ${stats.post1.toFixed(3)} = ${(stats.post1 * 100).toFixed(1)}\\%`;

  const ledger = [
    { key: "TP", label: "True Positive", val: stats.tp, fill: "var(--cw-accent)", soft: "var(--cw-accent-fill)" },
    { key: "FP", label: "False Positive", val: stats.fp, fill: "var(--cw-contrast)", soft: "var(--cw-contrast-soft)" },
    { key: "FN", label: "False Negative", val: stats.fn, fill: "var(--cw-axis)", soft: "var(--cw-grid)" },
    { key: "TN", label: "True Negative", val: stats.tn, fill: "var(--cw-hairline)", soft: "transparent" },
  ];

  return (
    <div className="cw-body">
      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Prior <CourseMath tex="P(H)" />
            </span>
            <span className="cw-control-val">{pct(prior, 1)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={0.005}
            max={0.5}
            step={0.005}
            value={prior}
            aria-label="Prior probability P(H)"
            onChange={(e) => setPrior(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              Sensitivity <CourseMath tex="P(+\mid H)" />
            </span>
            <span className="cw-control-val">{pct(sens, 1)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={0.5}
            max={0.999}
            step={0.001}
            value={sens}
            aria-label="Sensitivity P(+ given H)"
            onChange={(e) => setSens(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">
              False-Positive Rate <CourseMath tex="P(+\mid H^c)" />
            </span>
            <span className="cw-control-val">{pct(fpr, 1)}</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={0.005}
            max={0.3}
            step={0.005}
            value={fpr}
            aria-label="False positive rate P(+ given not H)"
            onChange={(e) => setFpr(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-row-between">
        <button
          type="button"
          className="cw-btn"
          style={{ minHeight: 44 }}
          aria-pressed={secondTest}
          onClick={() => setSecondTest((v) => !v)}
        >
          {secondTest ? "2nd Independent Positive Test: ON" : "Run 2nd Independent Positive Test"}
        </button>
        <div className="cw-row">
          {[
            { label: "Rare 1%", p: 0.01, s: 0.99, f: 0.05 },
            { label: "Base 5%", p: 0.05, s: 0.95, f: 0.1 },
            { label: "Balanced 30%", p: 0.3, s: 0.9, f: 0.1 },
          ].map((preset) => (
            <button
              key={preset.label}
              type="button"
              className="cw-btn"
              style={{ minHeight: 44 }}
              onClick={() => {
                setPrior(preset.p);
                setSens(preset.s);
                setFpr(preset.f);
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      <div className="cw-stage">
        <svg
          viewBox="0 0 640 288"
          className="cw-svg"
          role="img"
          aria-label="Unit-square Bayes theorem area diagram and posterior proportion bars"
        >
          {/* Unit square top dimension labels (pinned to outer edges to prevent collision) */}
          <text x={sqX} y={sqY - 12} textAnchor="start" className="cw-svg-tag" style={{ fill: "var(--cw-accent)" }}>
            {secondTest ? `P(H|+₁) = ${pct(stats.post1, 1)}` : `H: ${pct(prior, 1)}`}
          </text>
          <text x={sqX + sqS} y={sqY - 12} textAnchor="end" className="cw-svg-tag">
            Hᶜ: {pct(1 - stats.activePrior, 1)}
          </text>

          {/* Four exact unit-square areas (strictly square rx=0) */}
          <rect x={sqX} y={sqY} width={wH} height={hTP} rx={0} fill="var(--cw-accent-fill)" stroke="var(--cw-accent)" strokeWidth={1.2} />
          <rect
            x={sqX}
            y={sqY + hTP}
            width={wH}
            height={sqS - hTP}
            rx={0}
            fill="var(--cw-grid)"
            stroke="var(--cw-hairline)"
            strokeWidth={0.8}
          />
          <rect x={sqX + wH} y={sqY} width={wHc} height={hFP} rx={0} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1.2} />
          <rect x={sqX + wH} y={sqY + hFP} width={wHc} height={sqS - hFP} rx={0} fill="transparent" stroke="var(--cw-hairline)" strokeWidth={0.8} />

          {/* Outer 1x1 boundary & split hairline */}
          <rect x={sqX} y={sqY} width={sqS} height={sqS} rx={0} fill="none" stroke="var(--cw-axis)" strokeWidth={1.3} />
          <line x1={sqX + wH} x2={sqX + wH} y1={sqY} y2={sqY + sqS} stroke="var(--foreground)" strokeWidth={1.2} />

          {/* Safe internal quadrant tags only when box fits comfortably */}
          {wH >= 38 && hTP >= 24 && (
            <text x={sqX + wH / 2} y={sqY + hTP / 2 + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-accent)" }}>
              TP
            </text>
          )}
          {wHc >= 42 && hFP >= 22 && (
            <text x={sqX + wH + wHc / 2} y={sqY + hFP / 2 + 4} textAnchor="middle" className="cw-svg-tag" style={{ fill: "var(--cw-contrast)" }}>
              FP
            </text>
          )}
          {wHc >= 42 && sqS - hFP >= 28 && (
            <text x={sqX + wH + wHc / 2} y={sqY + hFP + (sqS - hFP) / 2 + 4} textAnchor="middle" className="cw-svg-tag">
              TN
            </text>
          )}

          {/* Axis annotations outside square */}
          <text
            x={sqX - 10}
            y={sqY + hTP / 2 + 4}
            textAnchor="end"
            className="cw-svg-tick"
            style={{ fill: "var(--cw-accent)" }}
          >
            {pct(sens, 0)}
          </text>
          <text
            x={sqX + sqS + 10}
            y={clamp(sqY + hFP / 2 + 4, sqY + 12, sqY + sqS - 8)}
            textAnchor="start"
            className="cw-svg-tick"
            style={{ fill: "var(--cw-contrast)" }}
          >
            {pct(fpr, 1)}
          </text>
          <text x={sqX + sqS / 2} y={sqY + sqS + 20} textAnchor="middle" className="cw-svg-tag">
            Unit Square (Total Area = 1.00)
          </text>

          {/* Right side: Aligned conditional zoom bars (TP vs FP among positives) */}
          <text x={barX} y={sqY - 12} className="cw-svg-tag" style={{ fill: "var(--foreground)" }}>
            Condition on Positive Result (+)
          </text>

          {/* Test 1 posterior bar */}
          <text x={barX} y={sqY + 14} className="cw-svg-tag">
            After 1st positive: P(H | +₁)
          </text>
          <text x={barX + barW} y={sqY + 14} textAnchor="end" className="cw-svg-label" style={{ fill: "var(--cw-accent)" }}>
            {pct(stats.post1, 1)}
          </text>
          <rect x={barX} y={sqY + 22} width={barW} height={22} rx={0} fill="var(--cw-contrast-soft)" stroke="var(--cw-contrast)" strokeWidth={1} />
          <rect x={barX} y={sqY + 22} width={Math.max(1, stats.post1 * barW)} height={22} rx={0} fill="var(--cw-accent)" />

          {/* Test 2 posterior bar (aligned directly below on identical 0..100% scale) */}
          <text x={barX} y={sqY + 72} className="cw-svg-tag" opacity={secondTest ? 1 : 0.65}>
            After 2nd positive: P(H | +₁, +₂)
          </text>
          <text
            x={barX + barW}
            y={sqY + 72}
            textAnchor="end"
            className="cw-svg-label"
            style={{ fill: secondTest ? "var(--cw-positive)" : "var(--muted-foreground)" }}
          >
            {pct(stats.post2, 1)}
          </text>
          <rect
            x={barX}
            y={sqY + 80}
            width={barW}
            height={22}
            rx={0}
            fill={secondTest ? "var(--cw-contrast-soft)" : "var(--cw-grid)"}
            stroke={secondTest ? "var(--cw-contrast)" : "var(--cw-hairline)"}
            strokeWidth={1}
          />
          <rect
            x={barX}
            y={sqY + 80}
            width={Math.max(1, stats.post2 * barW)}
            height={22}
            rx={0}
            fill={secondTest ? "var(--cw-accent)" : "var(--cw-axis)"}
            opacity={secondTest ? 1 : 0.45}
          />

          {/* Horizontal hairline separator & exact 4-area breakdown */}
          <line x1={barX} x2={barX + barW} y1={sqY + 114} y2={sqY + 114} stroke="var(--cw-hairline)" strokeWidth={1} />
          <text x={barX} y={sqY + 134} className="cw-svg-tag">
            Active Unit-Square Areas ({secondTest ? "Test 2" : "Test 1"})
          </text>
          {ledger.map((row, idx) => {
            const ry = sqY + 156 + idx * 24;
            return (
              <g key={row.key}>
                <rect x={barX} y={ry - 9} width={10} height={10} rx={0} fill={row.soft} stroke={row.key === "TN" ? "var(--cw-axis)" : row.fill} strokeWidth={1.2} />
                <text x={barX + 18} y={ry} className="cw-svg-tag" style={{ fill: "var(--foreground)" }}>
                  {row.key} · {row.label}
                </text>
                <text x={barX + barW} y={ry} textAnchor="end" className="cw-svg-tick" style={{ fill: "var(--foreground)" }}>
                  {pct(row.val, 2)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <CourseMath display tex={formulaTex} />

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Base prior</span>
          <span className="cw-metric-v">{pct(prior, 1)}</span>
          <span className="cw-metric-k">
            {secondTest ? `Post-test 1: ${pct(stats.post1, 1)}` : "Before evidence"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Positive rate</span>
          <span className="cw-metric-v">{pct(stats.pPos, 2)}</span>
          <span className="cw-metric-k">
            <CourseMath tex="P(+) = \text{TP} + \text{FP}" />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Posterior belief</span>
          <span className={`cw-metric-v ${stats.post >= 0.5 ? "cw-positive" : "cw-contrast"}`}>
            {pct(stats.post, 1)}
          </span>
          <span className="cw-metric-k">
            {stats.post < 0.5 ? "False positives still outnumber true hits" : "Hypothesis H now leads"}
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Bayes factor</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={secondTest ? `(\\text{LR}^+)^2 = ${stats.activeLr.toFixed(1)}\\times` : `\\text{LR}^+ = ${stats.activeLr.toFixed(1)}\\times`} />
          </span>
          <span className="cw-metric-k" style={{ fontSize: 13 }}>
            <CourseMath
              tex={
                secondTest
                  ? `(${stats.lr.toFixed(1)})^2\\;\\text{from two tests}`
                  : "P(+\\mid H)\\,/\\,P(+\\mid H^c)"
              }
            />
          </span>
        </div>
      </div>
    </div>
  );
}
