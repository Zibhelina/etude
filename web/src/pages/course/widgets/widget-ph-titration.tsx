import { useId, useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { clamp, formatSciTex, type WidgetProps } from "./calc-plot";

const PH_ANCHORS: Array<{ label: string; ph: number }> = [
  { label: "Battery Acid", ph: 0.5 },
  { label: "Lemon Juice", ph: 2.2 },
  { label: "Coffee", ph: 5.0 },
  { label: "Pure Water", ph: 7.0 },
  { label: "Baking Soda", ph: 8.3 },
  { label: "Ammonia", ph: 11.5 },
  { label: "Bleach", ph: 13.0 },
];

// Deterministic non-overlapping 24 particle slots inside beaker liquid (x in [46..184], y in [66..162])
const BEAKER_SLOTS: Array<[number, number]> = [
  [60, 78], [86, 74], [114, 79], [142, 74], [168, 80],
  [54, 100], [78, 96], [104, 102], [130, 96], [156, 102], [176, 98],
  [62, 122], [88, 118], [116, 124], [144, 118], [170, 124],
  [56, 144], [82, 140], [108, 146], [134, 140], [160, 146],
  [72, 158], [118, 159], [150, 158],
];

// Exact charge-balance solver for 25.0 mL of 0.10 M acid + Vb mL of 0.10 M NaOH
const ACID_VOL_ML = 25.0;
const ACID_M = 0.1;
const BASE_M = 0.1;
const KA_ACETIC = 1.8e-5;
const KW = 1e-14;

function solveStrongAcidPh(vbMl: number): number {
  const vTot = ACID_VOL_ML + vbMl;
  const delta = (ACID_M * ACID_VOL_ML - BASE_M * vbMl) / vTot;
  let hPlus: number;
  if (delta >= 0) {
    hPlus = 0.5 * (delta + Math.sqrt(delta * delta + 4 * KW));
  } else {
    const ohMinus = 0.5 * (-delta + Math.sqrt(delta * delta + 4 * KW));
    hPlus = KW / ohMinus;
  }
  return clamp(-Math.log10(hPlus), 0, 14);
}

function solveWeakAcidPh(vbMl: number): number {
  const vTot = ACID_VOL_ML + vbMl;
  const ca = (ACID_M * ACID_VOL_ML) / vTot;
  const cb = (BASE_M * vbMl) / vTot;
  // g(pH) = [H+] + [Na+] - [OH-] - [A-] is strictly decreasing in pH
  let lo = 0.0;
  let hi = 14.0;
  for (let i = 0; i < 52; i++) {
    const mid = 0.5 * (lo + hi);
    const h = Math.pow(10, -mid);
    const oh = KW / h;
    const aMinus = (ca * KA_ACETIC) / (h + KA_ACETIC);
    const g = h + cb - oh - aMinus;
    if (g > 0) lo = mid;
    else hi = mid;
  }
  return 0.5 * (lo + hi);
}

function titrationRegionMeta(acidKind: "strong" | "weak", vbMl: number): { label: string; tex?: string } {
  if (vbMl < 0.3) return { label: "Initial acid (no base added)" };
  if (Math.abs(vbMl - 25.0) <= 0.35) return { label: "Equivalence point", tex: "n_{\\text{acid}} = n_{\\text{base}}" };
  if (acidKind === "weak" && Math.abs(vbMl - 12.5) <= 0.45) {
    return { label: "Half-equivalence", tex: "\\mathrm{pH} = \\mathrm{p}K_a = 4.74" };
  }
  if (vbMl < 24.65) {
    return acidKind === "weak"
      ? { label: "Buffer region", tex: "\\mathrm{CH_3COOH} / \\mathrm{CH_3COO^-}" }
      : { label: "Excess strong acid", tex: "\\mathrm{HCl}" };
  }
  return { label: "Excess strong base", tex: "\\mathrm{NaOH}" };
}

export function PhTitrationWidget({ config }: WidgetProps) {
  const clipId = useId();
  const defaultTab = typeof config?.acidFormula === "string" ? "titration" : "scale";
  const [tab, setTab] = useState<"scale" | "titration">(defaultTab);
  const [ph, setPh] = useState<number>(4.5);
  const [acidKind, setAcidKind] = useState<"strong" | "weak">("strong");
  const [vbMl, setVbMl] = useState<number>(18.0);
  const [dragging, setDragging] = useState(false);

  const poh = 14 - ph;
  const hConc = Math.pow(10, -ph);
  const ohConc = Math.pow(10, -poh);
  const phStatus = Math.abs(ph - 7) < 0.05 ? "Neutral" : ph < 7 ? "Acidic" : "Basic";

  // Particle counts in beaker (24 total, smoothly shifting with pH)
  const hParticleCount = clamp(Math.round(((14 - ph) / 14) * 22) + 1, 1, 23);

  // Titration curve sampling (extra dense around 24..26 mL for crisp vertical jump)
  const titrPlot = useMemo(() => {
    const padLeft = 48;
    const padRight = 24;
    const padTop = 22;
    const padBottom = 34;
    const width = 640;
    const height = 264;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;
    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      sx: (v: number) => padLeft + (v / 50) * plotW,
      sy: (p: number) => padTop + ((14 - p) / 14) * plotH,
      invX: (px: number) => ((px - padLeft) / plotW) * 50,
    };
  }, []);

  const solver = acidKind === "strong" ? solveStrongAcidPh : solveWeakAcidPh;
  const livePh = solver(vbMl);
  const eqPh = solver(25.0);
  const halfEqPh = solveWeakAcidPh(12.5);
  const region = titrationRegionMeta(acidKind, vbMl);

  const curvePath = useMemo(() => {
    const samples: number[] = [];
    for (let v = 0; v <= 23.5; v += 0.5) samples.push(v);
    for (let v = 23.6; v <= 26.4; v += 0.08) samples.push(v);
    for (let v = 26.5; v <= 50; v += 0.5) samples.push(v);
    return samples
      .map((v, idx) => `${idx === 0 ? "M" : "L"}${titrPlot.sx(v).toFixed(2)},${titrPlot.sy(solver(v)).toFixed(2)}`)
      .join(" ");
  }, [solver, titrPlot]);

  const updateVbFromPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * titrPlot.width;
    const next = clamp(titrPlot.invX(svgX), 0, 50);
    setVbMl(Math.round(next * 5) / 5);
  };

  return (
    <div className="cw-body">
      <div className="cw-tabs" role="tablist" aria-label="Acid-base explorer tabs">
        <button
          type="button"
          role="tab"
          className="cw-tab"
          aria-selected={tab === "scale"}
          onClick={() => setTab("scale")}
        >
          pH Scale &amp; <CourseMath tex="[\mathrm{H^+}]" />
        </button>
        <button
          type="button"
          role="tab"
          className="cw-tab"
          aria-selected={tab === "titration"}
          onClick={() => setTab("titration")}
        >
          Neutralization Titration Curve
        </button>
      </div>

      {tab === "scale" ? (
        <>
          <div className="cw-row" role="group" aria-label="Real-life pH anchors">
            {PH_ANCHORS.map((a) => (
              <button
                key={a.label}
                type="button"
                className="cw-btn"
                aria-pressed={Math.abs(ph - a.ph) < 0.06}
                onClick={() => setPh(a.ph)}
              >
                {a.label} ({a.ph.toFixed(1)})
              </button>
            ))}
          </div>

          <div className="cw-ph-layout">
            <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
              <div className="cw-control">
                <div className="cw-control-head">
                  <span className="cw-control-label">Solution pH</span>
                  <span className="cw-control-val">
                    {ph.toFixed(1)} ·{" "}
                    <span className={phStatus === "Neutral" ? "cw-positive" : phStatus === "Acidic" ? "cw-contrast" : "cw-accent"}>
                      {phStatus}
                    </span>
                  </span>
                </div>
                <input
                  type="range"
                  className="cw-slider"
                  min={0}
                  max={14}
                  step={0.1}
                  value={ph}
                  aria-label="Solution pH"
                  onChange={(e) => setPh(Number(e.target.value))}
                />
                {/* Square pH scale bar */}
                <div style={{ position: "relative", paddingTop: 4 }}>
                  <div
                    style={{
                      height: 7,
                      width: "100%",
                      borderRadius: 0,
                      border: "1px solid var(--cw-hairline)",
                      background:
                        "linear-gradient(90deg, var(--cw-negative) 0%, var(--cw-contrast) 32%, var(--cw-positive) 50%, var(--cw-accent) 76%, var(--cw-accent-blue) 100%)",
                      opacity: 0.72,
                    }}
                  />
                  <div
                    style={{
                      position: "absolute",
                      left: `${(ph / 14) * 100}%`,
                      top: 1,
                      transform: "translateX(-50%)",
                      width: 3,
                      height: 13,
                      background: "var(--foreground)",
                    }}
                  />
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      fontSize: 11,
                      color: "var(--muted-foreground)",
                      marginTop: 4,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    <span>0 Acidic</span>
                    <span>7 Neutral</span>
                    <span>14 Basic</span>
                  </div>
                </div>
              </div>

              <div className="cw-readout">
                <div className="cw-metric">
                  <span className="cw-metric-k">Hydronium concentration</span>
                  <span className="cw-metric-v cw-contrast">
                    <CourseMath tex={`[\\mathrm{H^+}] = ${formatSciTex(hConc)}\\,\\mathrm{M}`} />
                  </span>
                </div>

                <div className="cw-metric">
                  <span className="cw-metric-k">Hydroxide concentration</span>
                  <span className="cw-metric-v cw-accent">
                    <CourseMath tex={`[\\mathrm{OH^-}] = ${formatSciTex(ohConc)}\\,\\mathrm{M}`} />
                  </span>
                </div>

                <div className="cw-metric">
                  <span className="cw-metric-k">Complement</span>
                  <span className="cw-metric-v">
                    <CourseMath tex={`\\mathrm{pOH} = ${poh.toFixed(1)}`} />
                  </span>
                  <span className="cw-metric-k">
                    <CourseMath tex="\mathrm{pH} + \mathrm{pOH} = 14.0" />
                  </span>
                </div>
              </div>
            </div>

            {/* Particle Beaker */}
            <div className="cw-stage" style={{ borderRadius: 10 }}>
              <svg viewBox="0 0 230 192" className="cw-svg" role="img" aria-label="Ion balance beaker">
                {/* Liquid fill */}
                <rect
                  x={42}
                  y={60}
                  width={146}
                  height={108}
                  fill={ph < 6.8 ? "var(--cw-contrast-soft)" : ph > 7.2 ? "var(--cw-accent-soft)" : "color-mix(in oklab, var(--cw-positive) 12%, transparent)"}
                />
                {/* Meniscus */}
                <line x1={42} y1={60} x2={188} y2={60} stroke="var(--cw-axis)" strokeWidth={1.2} />
                {/* Glass beaker walls */}
                <path
                  d="M 36,28 L 42,36 L 42,164 Q 42,168 46,168 L 184,168 Q 188,168 188,164 L 188,36 L 194,28"
                  fill="none"
                  stroke="var(--foreground)"
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Particles */}
                {BEAKER_SLOTS.map(([px, py], idx) => {
                  const isH = idx < hParticleCount;
                  return (
                    <g key={`ion-${idx}`}>
                      <circle
                        cx={px}
                        cy={py}
                        r={6.2}
                        fill={isH ? "var(--cw-contrast)" : "var(--cw-accent)"}
                        opacity={0.9}
                      />
                      <text
                        x={px}
                        y={py + 3}
                        textAnchor="middle"
                        style={{
                          fontSize: 7.5,
                          fontWeight: 700,
                          fill: "var(--card)",
                          fontFamily: "var(--font-sans, Inter, sans-serif)",
                        }}
                      >
                        {isH ? "H⁺" : "OH⁻"}
                      </text>
                    </g>
                  );
                })}
                <text x={115} y={185} textAnchor="middle" className="cw-svg-tag">
                  Ion dominance ({hParticleCount} H⁺ vs {24 - hParticleCount} OH⁻)
                </text>
              </svg>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="cw-row-between">
            <div className="cw-row" role="group" aria-label="Acid strength selector">
              <button
                type="button"
                className="cw-btn"
                aria-pressed={acidKind === "strong"}
                onClick={() => setAcidKind("strong")}
              >
                Strong Acid (<CourseMath tex="\mathrm{HCl}" />)
              </button>
              <button
                type="button"
                className="cw-btn"
                aria-pressed={acidKind === "weak"}
                onClick={() => setAcidKind("weak")}
              >
                Weak Acid (<CourseMath tex="\mathrm{CH_3COOH}" />)
              </button>
            </div>

            <div className="cw-row" role="group" aria-label="Titration checkpoints">
              {[
                { label: "0 mL", v: 0 },
                { label: "12.5 mL", v: 12.5 },
                { label: "25.0 mL (eq)", v: 25.0 },
                { label: "35.0 mL", v: 35.0 },
              ].map((cp) => (
                <button
                  key={cp.v}
                  type="button"
                  className="cw-btn cw-btn-compact"
                  aria-pressed={Math.abs(vbMl - cp.v) < 0.15}
                  onClick={() => setVbMl(cp.v)}
                >
                  {cp.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cw-control">
            <div className="cw-control-head">
              <span className="cw-control-label">
                Volume of <CourseMath tex="0.10\,\mathrm{M}\;\mathrm{NaOH}" /> added to{" "}
                <CourseMath tex="25.0\,\mathrm{mL}" /> acid (or drag curve)
              </span>
              <span className="cw-control-val">{vbMl.toFixed(1)} mL</span>
            </div>
            <input
              type="range"
              className="cw-slider"
              min={0}
              max={50}
              step={0.2}
              value={vbMl}
              aria-label="Volume of NaOH added in milliliters"
              onChange={(e) => setVbMl(Number(e.target.value))}
            />
          </div>

          <div className="cw-stage">
            <svg
              viewBox={`0 0 ${titrPlot.width} ${titrPlot.height}`}
              className="cw-svg cw-svg-interactive"
              role="img"
              aria-label="Acid-base neutralization titration curve"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragging(true);
                updateVbFromPointer(e);
              }}
              onPointerMove={(e) => {
                if (dragging) updateVbFromPointer(e);
              }}
              onPointerUp={() => setDragging(false)}
              onPointerCancel={() => setDragging(false)}
            >
              <defs>
                <clipPath id={clipId}>
                  <rect x={titrPlot.padLeft} y={titrPlot.padTop} width={titrPlot.plotW} height={titrPlot.plotH} />
                </clipPath>
              </defs>

              {/* Grid & axes */}
              {[0, 10, 20, 25, 30, 40, 50].map((v) => {
                const px = titrPlot.sx(v);
                return (
                  <g key={`tv-${v}`}>
                    <line
                      x1={px}
                      x2={px}
                      y1={titrPlot.padTop}
                      y2={titrPlot.padTop + titrPlot.plotH}
                      stroke={v === 25 ? "var(--cw-accent)" : "var(--cw-grid)"}
                      strokeWidth={1}
                      strokeDasharray={v === 25 ? "4 4" : undefined}
                      opacity={v === 25 ? 0.55 : 1}
                    />
                    <text
                      x={px}
                      y={titrPlot.padTop + titrPlot.plotH + 16}
                      textAnchor="middle"
                      className="cw-svg-tick"
                    >
                      {v}
                    </text>
                  </g>
                );
              })}

              {[0, 2, 4, 7, 10, 12, 14].map((p) => {
                const py = titrPlot.sy(p);
                return (
                  <g key={`tp-${p}`}>
                    <line
                      x1={titrPlot.padLeft}
                      x2={titrPlot.padLeft + titrPlot.plotW}
                      y1={py}
                      y2={py}
                      stroke={p === 7 ? "var(--cw-axis)" : "var(--cw-grid)"}
                      strokeWidth={1}
                      strokeDasharray={p === 7 ? "4 4" : undefined}
                      opacity={p === 7 ? 0.65 : 1}
                    />
                    <text x={titrPlot.padLeft - 8} y={py + 3.5} textAnchor="end" className="cw-svg-tick">
                      {p}
                    </text>
                  </g>
                );
              })}

              <rect
                x={titrPlot.padLeft}
                y={titrPlot.padTop}
                width={titrPlot.plotW}
                height={titrPlot.plotH}
                fill="none"
                stroke="var(--cw-hairline)"
                strokeWidth={1}
              />

              <text x={titrPlot.padLeft + 6} y={titrPlot.padTop - 6} className="cw-svg-tag">
                pH
              </text>
              <text x={titrPlot.padLeft + titrPlot.plotW} y={titrPlot.height - 4} textAnchor="end" className="cw-svg-tag">
                Volume NaOH (mL)
              </text>

              <g clipPath={`url(#${clipId})`}>
                {/* Titration curve */}
                <path d={curvePath} fill="none" stroke="var(--foreground)" strokeWidth={2.2} strokeLinecap="round" />

                {/* Weak-acid half-equivalence marker */}
                {acidKind === "weak" && (
                  <g>
                    <circle
                      cx={titrPlot.sx(12.5)}
                      cy={titrPlot.sy(halfEqPh)}
                      r={4}
                      fill="var(--card)"
                      stroke="var(--cw-accent)"
                      strokeWidth={1.8}
                    />
                    <text
                      x={titrPlot.sx(12.5)}
                      y={titrPlot.sy(halfEqPh) - 10}
                      textAnchor="middle"
                      className="cw-svg-tag"
                      fill="var(--cw-accent)"
                    >
                      pK<tspan dy="2.5" fontSize="8.5">a</tspan><tspan dy="-2.5"> = 4.74</tspan>
                    </text>
                  </g>
                )}

                {/* Equivalence point marker */}
                <circle
                  cx={titrPlot.sx(25)}
                  cy={titrPlot.sy(eqPh)}
                  r={5.5}
                  fill="var(--card)"
                  stroke="var(--cw-accent)"
                  strokeWidth={2}
                />
                <text
                  x={titrPlot.sx(25) + 10}
                  y={titrPlot.sy(eqPh) + 4}
                  textAnchor="start"
                  className="cw-svg-tag"
                  fill="var(--cw-accent)"
                >
                  Eq. ({eqPh.toFixed(2)})
                </text>

                {/* Live point crosshairs & dot */}
                <line
                  x1={titrPlot.sx(vbMl)}
                  x2={titrPlot.sx(vbMl)}
                  y1={titrPlot.sy(livePh)}
                  y2={titrPlot.padTop + titrPlot.plotH}
                  stroke="var(--cw-contrast)"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                />
                <line
                  x1={titrPlot.padLeft}
                  x2={titrPlot.sx(vbMl)}
                  y1={titrPlot.sy(livePh)}
                  y2={titrPlot.sy(livePh)}
                  stroke="var(--cw-contrast)"
                  strokeWidth={1}
                  strokeDasharray="2 3"
                />
                <circle
                  cx={titrPlot.sx(vbMl)}
                  cy={titrPlot.sy(livePh)}
                  r={5.2}
                  fill="var(--cw-contrast)"
                  stroke="var(--card)"
                  strokeWidth={1.6}
                />
              </g>
            </svg>
          </div>

          <div className="cw-readout">
            <div className="cw-metric">
              <span className="cw-metric-k">Live pH at {vbMl.toFixed(1)} mL</span>
              <span className="cw-metric-v cw-contrast">
                <CourseMath tex={`\\mathrm{pH} = ${livePh.toFixed(2)}`} />
              </span>
              <span className="cw-metric-k">
                <CourseMath tex={`[\\mathrm{H^+}] = ${formatSciTex(Math.pow(10, -livePh))}\\,\\mathrm{M}`} />
              </span>
            </div>

            <div className="cw-metric">
              <span className="cw-metric-k">Equivalence point</span>
              <span className="cw-metric-v cw-accent">
                <CourseMath tex={`V_{\\text{eq}} = 25.0\\,\\mathrm{mL},\\;\\mathrm{pH} = ${eqPh.toFixed(2)}`} />
              </span>
              <span className="cw-metric-k">
                {acidKind === "strong" ? (
                  "Strong acid + strong base → neutral salt (pH 7.00)"
                ) : (
                  <>
                    Conjugate base <CourseMath tex="\mathrm{CH_3COO^-}" /> hydrolyzes water → basic (pH 8.72)
                  </>
                )}
              </span>
            </div>

            <div className="cw-metric">
              <span className="cw-metric-k">Current region</span>
              <span className="cw-metric-v" style={{ fontSize: 13 }}>
                {region.label}
              </span>
              {region.tex && (
                <span className="cw-metric-k">
                  <CourseMath tex={region.tex} />
                </span>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
