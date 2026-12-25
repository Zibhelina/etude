import { useEffect, useMemo, useState } from "react";
import { Pause, Play } from "lucide-react";
import { CourseMath } from "./math-label";
import { clamp, fmtNum, type WidgetProps } from "./calc-plot";

type PolMode = "linear" | "circular" | "elliptical";

const C_LIGHT = 2.99792458e8; // m/s
const ETA_0 = 376.730313668; // vacuum impedance mu_0 * c (ohms)
const Z_MAX = 3.6;

const POL_MODES: Array<{ id: PolMode; label: string; ratioY: number; note: string }> = [
  { id: "linear", label: "Linear", ratioY: 0, note: "E stays in one plane; S pulses at 2f" },
  { id: "circular", label: "Circular", ratioY: 1, note: "E rotates at constant |E|; S is constant" },
  { id: "elliptical", label: "Elliptical", ratioY: 0.55, note: "Unequal orthogonal amplitudes; S oscillates" },
];

function evalWave(mode: PolMode, e0: number, lambda: number, z: number, cycles: number) {
  const psi = (2 * Math.PI * z) / lambda - 2 * Math.PI * cycles;
  const ex = e0 * Math.cos(psi);
  const ey = mode === "linear" ? 0 : mode === "circular" ? e0 * Math.sin(psi) : 0.55 * e0 * Math.sin(psi);
  // Right-handed wave: c*B = z_hat x E = (-ey, ex, 0)
  return { ex, ey, bx: -ey, by: ex };
}

function proj3d(x: number, y: number, z: number): [number, number] {
  return [54 + z * 80 + y * 5.0, 152 - z * 15 - x * 11.6 + y * 6.0];
}

function arrowHeadPath(x1: number, y1: number, x2: number, y2: number, size = 5.5): string | null {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len = Math.hypot(dx, dy);
  if (len < 6) return null;
  const ux = dx / len;
  const uy = dy / len;
  const hx1 = x2 - ux * size - uy * (size * 0.52);
  const hy1 = y2 - uy * size + ux * (size * 0.52);
  const hx2 = x2 - ux * size + uy * (size * 0.52);
  const hy2 = y2 - uy * size - ux * (size * 0.52);
  return `M${hx1.toFixed(1)},${hy1.toFixed(1)}L${x2.toFixed(1)},${y2.toFixed(1)}L${hx2.toFixed(1)},${hy2.toFixed(1)}`;
}

export function EmWavePolarizationWidget({ config }: WidgetProps) {
  const initMode: PolMode =
    typeof config?.defaultMode === "string" && POL_MODES.some((m) => m.id === config.defaultMode)
      ? (config.defaultMode as PolMode)
      : "linear";

  const [mode, setMode] = useState<PolMode>(initMode);
  const [cycles, setCycles] = useState<number>(0.18);
  const [e0, setE0] = useState<number>(3.2);
  const [lambda, setLambda] = useState<number>(1.4);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    if (!playing) return;
    if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
      setPlaying(false);
      return;
    }
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.08);
      last = now;
      setCycles((prev) => {
        const next = prev + dt * 0.35;
        return next >= 2 ? next - 2 : next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const modeSpec = POL_MODES.find((m) => m.id === mode) ?? POL_MODES[0];

  const { eEnvelope, bEnvelope, samples } = useMemo(() => {
    const ePts: string[] = [];
    const bPts: string[] = [];
    const nCurve = 120;
    for (let i = 0; i <= nCurve; i++) {
      const z = (Z_MAX * i) / nCurve;
      const w = evalWave(mode, e0, lambda, z, cycles);
      const [exPx, exPy] = proj3d(w.ex, w.ey, z);
      const [bxPx, bxPy] = proj3d(w.bx, w.by, z);
      ePts.push(`${i === 0 ? "M" : "L"}${exPx.toFixed(1)},${exPy.toFixed(1)}`);
      bPts.push(`${i === 0 ? "M" : "L"}${bxPx.toFixed(1)},${bxPy.toFixed(1)}`);
    }
    const vecs: Array<{
      z: number;
      ax: number;
      ay: number;
      ex: number;
      ey: number;
      bx: number;
      by: number;
    }> = [];
    const nVec = 26;
    for (let i = 0; i <= nVec; i++) {
      const z = (Z_MAX * i) / nVec;
      const w = evalWave(mode, e0, lambda, z, cycles);
      const [ax, ay] = proj3d(0, 0, z);
      const [ex, ey] = proj3d(w.ex, w.ey, z);
      const [bx, by] = proj3d(w.bx, w.by, z);
      vecs.push({ z, ax, ay, ex, ey, bx, by });
    }
    return { eEnvelope: ePts.join(" "), bEnvelope: bPts.join(" "), samples: vecs };
  }, [mode, e0, lambda, cycles]);

  // Instantaneous values at observation plane z = 0
  const atZero = evalWave(mode, e0, lambda, 0, cycles);
  const eInst = Math.hypot(atZero.ex, atZero.ey);
  const bInstNt = (eInst / C_LIGHT) * 1e9; // nanoTesla
  const sInstMw = ((eInst * eInst) / ETA_0) * 1e3; // mW/m^2
  const sAvgMw = (((1 + modeSpec.ratioY * modeSpec.ratioY) * e0 * e0) / (2 * ETA_0)) * 1e3;
  const freqMhz = C_LIGHT / lambda / 1e6;

  // End-on trace (looking down +z: vertical is +x, rightward is +y)
  const endC = 105;
  const endScale = 15.2;
  const endEx = endC + atZero.ey * endScale;
  const endEy = endC - atZero.ex * endScale;
  const endBx = endC + atZero.by * endScale;
  const endBy = endC - atZero.bx * endScale;

  // Right-angle corner mark between E and B on end-on diagram
  const perpCorner = useMemo(() => {
    if (eInst < 0.6) return null;
    const len = 8.5;
    const eux = (endEx - endC) / (eInst * endScale);
    const euy = (endEy - endC) / (eInst * endScale);
    const bux = (endBx - endC) / (eInst * endScale);
    const buy = (endBy - endC) / (eInst * endScale);
    const p1x = endC + eux * len;
    const p1y = endC + euy * len;
    const p2x = p1x + bux * len;
    const p2y = p1y + buy * len;
    const p3x = endC + bux * len;
    const p3y = endC + buy * len;
    return `M${p1x.toFixed(1)},${p1y.toFixed(1)}L${p2x.toFixed(1)},${p2y.toFixed(1)}L${p3x.toFixed(1)},${p3y.toFixed(1)}`;
  }, [eInst, endEx, endEy, endBx, endBy]);

  const [origX, origY] = proj3d(0, 0, 0);
  const [zEndX, zEndY] = proj3d(0, 0, Z_MAX + 0.35);
  const [xTipX, xTipY] = proj3d(5.2, 0, 0);
  const [yTipX, yTipY] = proj3d(0, 5.2, 0);
  const zArrow = arrowHeadPath(origX, origY, zEndX, zEndY, 7);
  const endBHead = arrowHeadPath(endC, endC, endBx, endBy, 6);
  const endEHead = arrowHeadPath(endC, endC, endEx, endEy, 6.5);

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Electromagnetic wave polarization mode">
          {POL_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              role="tab"
              className="cw-tab"
              style={{ minHeight: 44 }}
              aria-selected={m.id === mode}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          className="cw-btn"
          style={{ minHeight: 44 }}
          aria-pressed={playing}
          onClick={() => setPlaying((p) => !p)}
        >
          {playing ? <Pause size={14} aria-hidden /> : <Play size={14} aria-hidden />}
          <span>{playing ? "Pause" : "Animate"}</span>
        </button>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Phase / time <CourseMath tex="t / T" /></span>
            <span className="cw-control-val">{cycles.toFixed(2)} cycles</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={0}
            max={2}
            step={0.02}
            value={cycles}
            aria-label="Wave phase in cycles"
            onChange={(e) => {
              setPlaying(false);
              setCycles(Number(e.target.value));
            }}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Amplitude <CourseMath tex="E_0" /></span>
            <span className="cw-control-val">{e0.toFixed(1)} V/m</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={1}
            max={5}
            step={0.2}
            value={e0}
            aria-label="Electric field amplitude E0"
            onChange={(e) => setE0(Number(e.target.value))}
          />
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Wavelength <CourseMath tex="\lambda" /></span>
            <span className="cw-control-val">{lambda.toFixed(1)} m</span>
          </div>
          <input
            type="range"
            className="cw-slider"
            style={{ minHeight: 44 }}
            min={0.8}
            max={2.4}
            step={0.1}
            value={lambda}
            aria-label="Wavelength lambda in meters"
            onChange={(e) => setLambda(Number(e.target.value))}
          />
        </div>
      </div>

      <div className="cw-ph-layout">
        {/* 3D Axonometric Wave View */}
        <div className="cw-stage">
          <svg viewBox="0 0 444 250" className="cw-svg" role="img" aria-label="3D projected electromagnetic wave showing perpendicular E and B fields">
            {/* Reference axes at z = 0 */}
            <line x1={origX} y1={origY} x2={xTipX} y2={xTipY} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="3 3" />
            <line x1={origX} y1={origY} x2={yTipX} y2={yTipY} stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="3 3" />
            <line x1={origX} y1={origY} x2={zEndX} y2={zEndY} stroke="var(--foreground)" strokeWidth={1.4} opacity={0.75} />
            {zArrow && <path d={zArrow} fill="none" stroke="var(--foreground)" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" />}

            {/* B field vectors (contrast) */}
            {samples.map((s) => (
              <line key={`b-${s.z.toFixed(2)}`} x1={s.ax} y1={s.ay} x2={s.bx} y2={s.by} stroke="var(--cw-contrast)" strokeWidth={1.25} opacity={0.75} />
            ))}
            <path d={bEnvelope} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} strokeLinecap="round" />

            {/* E field vectors (accent) */}
            {samples.map((s) => (
              <line key={`e-${s.z.toFixed(2)}`} x1={s.ax} y1={s.ay} x2={s.ex} y2={s.ey} stroke="var(--cw-accent)" strokeWidth={1.4} opacity={0.9} />
            ))}
            <path d={eEnvelope} fill="none" stroke="var(--cw-accent)" strokeWidth={2.3} strokeLinecap="round" />

            {/* Highlighted active vectors at z = 0 */}
            <circle cx={origX} cy={origY} r={3.5} fill="var(--foreground)" />

            {/* Axis labels */}
            <text x={xTipX} y={xTipY - 6} textAnchor="middle" className="cw-svg-tick" style={{ fill: "var(--cw-accent)" }}>
              E (x)
            </text>
            <text x={yTipX + 8} y={yTipY + 4} className="cw-svg-tick" style={{ fill: "var(--cw-contrast)" }}>
              B (y)
            </text>
            <text x={zEndX + 8} y={zEndY + 4} className="cw-svg-tag" style={{ fill: "var(--foreground)" }}>
              z (Ŝ)
            </text>
            <text x={14} y={20} className="cw-svg-tag">
              3D Wave Propagation · E ⊥ B ⊥ k̂
            </text>
          </svg>
        </div>

        {/* End-on Polarization Trace at z = 0 */}
        <div className="cw-stage">
          <svg viewBox="0 0 210 210" className="cw-svg" role="img" aria-label="End-on polarization trace at z equals zero">
            <line x1={18} x2={192} y1={endC} y2={endC} stroke="var(--cw-grid)" strokeWidth={1.1} />
            <line x1={endC} x2={endC} y1={18} y2={192} stroke="var(--cw-grid)" strokeWidth={1.1} />
            <text x={12} y={17} className="cw-svg-tag">End-on (z = 0)</text>

            {/* Full polarization trace locus */}
            {mode === "linear" ? (
              <line x1={endC} y1={endC - e0 * endScale} x2={endC} y2={endC + e0 * endScale} stroke="var(--cw-accent)" strokeWidth={1.4} strokeDasharray="4 3" opacity={0.45} />
            ) : (
              <ellipse
                cx={endC}
                cy={endC}
                rx={e0 * modeSpec.ratioY * endScale}
                ry={e0 * endScale}
                fill="none"
                stroke="var(--cw-accent)"
                strokeWidth={1.4}
                strokeDasharray="4 3"
                opacity={0.48}
              />
            )}

            {perpCorner && <path d={perpCorner} fill="none" stroke="var(--cw-axis)" strokeWidth={1.1} />}

            {/* Instantaneous B vector */}
            <line x1={endC} y1={endC} x2={endBx} y2={endBy} stroke="var(--cw-contrast)" strokeWidth={2.2} strokeLinecap="round" />
            {endBHead && (
              <path d={endBHead} fill="none" stroke="var(--cw-contrast)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
            )}

            {/* Instantaneous E vector */}
            <line x1={endC} y1={endC} x2={endEx} y2={endEy} stroke="var(--cw-accent)" strokeWidth={2.5} strokeLinecap="round" />
            {endEHead && (
              <path d={endEHead} fill="none" stroke="var(--cw-accent)" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" />
            )}
            <circle cx={endEx} cy={endEy} r={3.4} fill="var(--cw-accent)" />

            <text x={endC + 6} y={24} className="cw-svg-tick">x</text>
            <text x={196} y={endC - 5} textAnchor="end" className="cw-svg-tick">y</text>
            <text x={198} y={198} textAnchor="end" className="cw-svg-tick">
              {clamp(eInst, 0, 99).toFixed(2)} V/m
            </text>
          </svg>
        </div>
      </div>

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Instantaneous fields (<CourseMath tex="z = 0" />)</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`|\\mathbf{E}| = ${fmtNum(eInst, 2)}\\;\\text{V/m}`} />
          </span>
          <span className="cw-metric-k cw-contrast">
            <CourseMath tex={`|\\mathbf{B}| = ${fmtNum(bInstNt, 2)}\\;\\text{nT}`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Poynting flux (<CourseMath tex="S = EB / \mu_0" />)</span>
          <span className="cw-metric-v">
            <CourseMath tex={`S = ${fmtNum(sInstMw, 2)}\\;\\text{mW/m}^2`} />
          </span>
          <span className="cw-metric-k">
            Average <CourseMath tex={`\\langle S \\rangle = ${fmtNum(sAvgMw, 2)}\\;\\text{mW/m}^2`} />
          </span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Wave dispersion (<CourseMath tex="c = \lambda f" />)</span>
          <span className="cw-metric-v">
            <CourseMath tex={`f = ${freqMhz.toFixed(0)}\\;\\text{MHz}`} />
          </span>
          <span className="cw-metric-k">{modeSpec.note}</span>
        </div>
      </div>
    </div>
  );
}
