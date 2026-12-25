import { useMemo, useState, type PointerEvent as ReactPointerEvent } from "react";
import { CourseMath } from "./math-label";
import { clamp, fmtNum, type WidgetProps } from "./calc-plot";

type VolumePresetId = "sqrt" | "parabola" | "washer";
type VolumeMethod = "disks" | "shells";

interface VolumePreset {
  id: VolumePresetId;
  tex: string;
  xMax: number; yMax: number; exact: number; exactTex: string; isWasher: boolean; xTicks: number[];
  outerR: (x: number) => number; innerR: (x: number) => number;
  shellLeft: (y: number) => number; shellRight: (y: number) => number;
  diskIntegralTex: string; shellIntegralTex: string;
}

const VOLUME_PRESETS: VolumePreset[] = [
  {
    id: "sqrt", tex: "y = \\sqrt{x},\\;[0,4]", xMax: 4, yMax: 2,
    exact: 8 * Math.PI, exactTex: "8\\pi", isWasher: false, xTicks: [1, 2, 3, 4],
    outerR: (x) => Math.sqrt(Math.max(0, x)), innerR: () => 0,
    shellLeft: (y) => y * y, shellRight: () => 4,
    diskIntegralTex: "V = \\pi \\int_0^4 (\\sqrt{x})^2\\,dx = 8\\pi",
    shellIntegralTex: "V = 2\\pi \\int_0^2 y(4 - y^2)\\,dy = 8\\pi",
  },
  {
    id: "parabola", tex: "y = \\tfrac{x^2}{2},\\;[0,2]", xMax: 2, yMax: 2,
    exact: (8 * Math.PI) / 5, exactTex: "\\tfrac{8\\pi}{5}", isWasher: false, xTicks: [1, 2],
    outerR: (x) => 0.5 * x * x, innerR: () => 0,
    shellLeft: (y) => Math.sqrt(Math.max(0, 2 * y)), shellRight: () => 2,
    diskIntegralTex: "V = \\pi \\int_0^2 \\left(\\tfrac{x^2}{2}\\right)^{\\!2} dx = \\frac{8\\pi}{5}",
    shellIntegralTex: "V = 2\\pi \\int_0^2 y\\!\\left(2 - \\sqrt{2y}\\right) dy = \\frac{8\\pi}{5}",
  },
  {
    id: "washer", tex: "\\sqrt{x}\\;\\&\\;\\tfrac{x}{2},\\;[0,4]", xMax: 4, yMax: 2,
    exact: (8 * Math.PI) / 3, exactTex: "\\tfrac{8\\pi}{3}", isWasher: true, xTicks: [1, 2, 3, 4],
    outerR: (x) => Math.sqrt(Math.max(0, x)), innerR: (x) => 0.5 * x,
    shellLeft: (y) => y * y, shellRight: (y) => 2 * y,
    diskIntegralTex: "V = \\pi \\int_0^4 \\left((\\sqrt{x})^2 - \\left(\\tfrac{x}{2}\\right)^{\\!2}\\right) dx = \\frac{8\\pi}{3}",
    shellIntegralTex: "V = 2\\pi \\int_0^2 y(2y - y^2)\\,dy = \\frac{8\\pi}{3}",
  },
];

const SVG_W = 580;
const SVG_H = 296;

interface Projector {
  p: (x: number, y: number, z: number) => [number, number];
  annulusPath: (x: number, rOut: number, rIn: number) => string;
  barrelPath: (x0: number, x1: number, r: number) => string;
  frontArcPath: (x: number, r: number) => string;
  thetaTop: number;
}

function rawProj(x: number, y: number, z: number, yaw: number, pitch: number): [number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  return [x * cy - z * sy, -x * sy * sp + y * cp - z * cy * sp];
}

function createProjector(xMax: number, yMax: number, tiltDeg: number): Projector {
  const xMid = xMax * 0.5;
  let maxRx = 0.1;
  let maxRy = 0.1;
  for (const deg of [6, 48]) {
    const a = (deg * Math.PI) / 180;
    const b = a * 0.34;
    const xTipBound = xMax + yMax * Math.tan(a) + 0.72;
    for (const x of [-0.25, 0, xMax]) {
      for (let k = 0; k < 12; k++) {
        const th = (k / 12) * Math.PI * 2;
        const [rx, ry] = rawProj(x - xMid, yMax * Math.sin(th), yMax * Math.cos(th), a, b);
        maxRx = Math.max(maxRx, Math.abs(rx));
        maxRy = Math.max(maxRy, Math.abs(ry));
      }
    }
    const [axx, axy] = rawProj(xTipBound - xMid, 0, 0, a, b);
    const [ayx, ayy] = rawProj(-xMid, yMax + 0.48, 0, a, b);
    maxRx = Math.max(maxRx, Math.abs(axx), Math.abs(ayx));
    maxRy = Math.max(maxRy, Math.abs(axy), Math.abs(ayy));
  }

  const scale = Math.min((SVG_W - 76) / (2 * maxRx), (SVG_H - 44) / (2 * maxRy));
  const yaw = (tiltDeg * Math.PI) / 180;
  const pitch = yaw * 0.34;
  const p = (x: number, y: number, z: number): [number, number] => {
    const [rx, ry] = rawProj(x - xMid, y, z, yaw, pitch);
    return [SVG_W * 0.5 + rx * scale, SVG_H * 0.52 - ry * scale];
  };
  // Exact tangent angle where cylinder lateral silhouette leaves the projected end-cap ellipse.
  const theta0 = Math.atan2(Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
  const thetaBot = theta0 - Math.PI / 2;
  const thetaTop = theta0 + Math.PI / 2;

  const arcPoints = (x: number, r: number, t0: number, t1: number, steps: number): string[] => {
    const pts: string[] = [];
    for (let i = 0; i <= steps; i++) {
      const th = t0 + ((t1 - t0) * i) / steps;
      const [sx, sy] = p(x, r * Math.sin(th), r * Math.cos(th));
      pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
    }
    return pts;
  };
  const circleSubpath = (x: number, r: number) => (r <= 1e-4 ? "" : `M${arcPoints(x, r, 0, Math.PI * 2, 36).slice(0, 36).join(" L")} Z`);
  const annulusPath = (x: number, rOut: number, rIn: number) => {
    const outer = circleSubpath(x, rOut);
    return rIn <= 1e-4 || rIn >= rOut - 1e-4 ? outer : `${outer} ${circleSubpath(x, rIn)}`;
  };
  const barrelPath = (x0: number, x1: number, r: number) =>
    r <= 1e-4 || x1 <= x0 + 1e-5
      ? ""
      : `M${arcPoints(x0, r, thetaBot, thetaTop, 18).join(" L")} L${arcPoints(x1, r, thetaTop, thetaBot, 18).join(" L")} Z`;
  const frontArcPath = (x: number, r: number) => (r <= 1e-4 ? "" : `M${arcPoints(x, r, thetaBot, thetaTop, 18).join(" L")}`);
  return { p, annulusPath, barrelPath, frontArcPath, thetaTop };
}

function sample3dCurve(proj: Projector, fn: (x: number) => number, xMax: number, sign: 1 | -1): string {
  const pts: string[] = [];
  for (let i = 0; i <= 72; i++) {
    const x = (xMax * i) / 72;
    const [sx, sy] = proj.p(x, sign * fn(x), 0);
    pts.push(`${sx.toFixed(1)},${sy.toFixed(1)}`);
  }
  return `M${pts.join(" L")}`;
}

export function VolumeRevolverWidget({ config }: WidgetProps) {
  const initPreset: VolumePresetId =
    typeof config?.defaultPreset === "string" && VOLUME_PRESETS.some((p) => p.id === config.defaultPreset)
      ? (config.defaultPreset as VolumePresetId)
      : "sqrt";
  const initMethod: VolumeMethod = config?.defaultMethod === "shells" ? "shells" : "disks";
  const rawN = typeof config?.defaultN === "number" ? config.defaultN : config?.defaultSlices;
  const initN = typeof rawN === "number" ? clamp(Math.round(rawN), 3, 24) : 8;
  const initTilt = typeof config?.defaultTilt === "number" ? clamp(Math.round(config.defaultTilt), 6, 48) : 26;

  const [presetId, setPresetId] = useState<VolumePresetId>(initPreset);
  const [method, setMethod] = useState<VolumeMethod>(initMethod);
  const [slicesN, setSlicesN] = useState<number>(initN);
  const [tilt, setTilt] = useState<number>(initTilt);
  const [dragState, setDragState] = useState<{ startX: number; startTilt: number } | null>(null);

  const preset = VOLUME_PRESETS.find((p) => p.id === presetId) ?? VOLUME_PRESETS[0];
  const proj = useMemo(() => createProjector(preset.xMax, preset.yMax, tilt), [preset.xMax, preset.yMax, tilt]);

  const diskData = useMemo(() => {
    const dx = preset.xMax / slicesN;
    let approx = 0;
    const items: Array<{ i: number; x0: number; x1: number; rOut: number; rIn: number }> = [];
    for (let i = 0; i < slicesN; i++) {
      const x0 = i * dx;
      const xm = x0 + 0.5 * dx;
      const rOut = preset.outerR(xm);
      const rIn = preset.innerR(xm);
      approx += Math.PI * (rOut * rOut - rIn * rIn) * dx;
      items.push({ i, x0, x1: x0 + dx, rOut, rIn });
    }
    return { items, approx, step: dx };
  }, [preset, slicesN]);

  const shellData = useMemo(() => {
    const dy = preset.yMax / slicesN;
    let approx = 0;
    const items: Array<{ i: number; yLo: number; yHi: number; ym: number; xL: number; xR: number }> = [];
    for (let i = 0; i < slicesN; i++) {
      const yLo = i * dy;
      const ym = yLo + 0.5 * dy;
      const xL = preset.shellLeft(ym);
      const xR = preset.shellRight(ym);
      approx += 2 * Math.PI * ym * Math.max(0, xR - xL) * dy;
      items.push({ i, yLo, yHi: yLo + dy, ym, xL, xR });
    }
    return { items, approx, step: dy };
  }, [preset, slicesN]);

  const approx = method === "disks" ? diskData.approx : shellData.approx;
  const stepSize = method === "disks" ? diskData.step : shellData.step;
  const absErr = Math.abs(approx - preset.exact);
  const pctErr = (absErr / preset.exact) * 100;
  const focusIdx = Math.min(slicesN - 1, Math.floor(slicesN * 0.58));

  const upperOuter = useMemo(() => sample3dCurve(proj, preset.outerR, preset.xMax, 1), [proj, preset]);
  const lowerOuter = useMemo(() => sample3dCurve(proj, preset.outerR, preset.xMax, -1), [proj, preset]);
  const upperInner = useMemo(() => (preset.isWasher ? sample3dCurve(proj, preset.innerR, preset.xMax, 1) : ""), [proj, preset]);
  const lowerInner = useMemo(() => (preset.isWasher ? sample3dCurve(proj, preset.innerR, preset.xMax, -1) : ""), [proj, preset]);

  const xAxisTip = preset.xMax + preset.yMax * Math.tan((tilt * Math.PI) / 180) + 0.52;
  const [oX, oY] = proj.p(0, 0, 0);
  const [xStartX, xStartY] = proj.p(-0.35, 0, 0);
  const [xEndX, xEndY] = proj.p(xAxisTip, 0, 0);
  const [yBotX, yBotY] = proj.p(0, -preset.yMax - 0.15, 0);
  const [yTopX, yTopY] = proj.p(0, preset.yMax + 0.42, 0);
  const [zEndX, zEndY] = proj.p(0, 0, preset.yMax * 0.62);

  const strokeW = slicesN > 16 ? 0.75 : 1.05;
  const onOrbitMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (!dragState) return;
    setTilt(clamp(dragState.startTilt + Math.round((e.clientX - dragState.startX) * 0.16), 6, 48));
  };

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Solid of revolution region presets">
          {VOLUME_PRESETS.map((p) => (
            <button key={p.id} type="button" role="tab" className="cw-tab" aria-selected={p.id === preset.id} onClick={() => setPresetId(p.id)}>
              <CourseMath tex={p.tex} />
            </button>
          ))}
        </div>

        <div className="cw-tabs" role="tablist" aria-label="Integration slicing method">
          <button type="button" role="tab" className="cw-tab" aria-selected={method === "disks"} onClick={() => setMethod("disks")}>
            Disks / Washers
          </button>
          <button type="button" role="tab" className="cw-tab" aria-selected={method === "shells"} onClick={() => setMethod("shells")}>
            Cylindrical Shells
          </button>
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Slice count <CourseMath tex="N" /></span>
            <span className="cw-control-val">{slicesN} (<CourseMath tex={`${method === "disks" ? "\\Delta x" : "\\Delta y"} = ${stepSize.toFixed(3)}`} />)</span>
          </div>
          <input type="range" className="cw-slider" min={3} max={24} step={1} value={slicesN} aria-label="Slice count N" onChange={(e) => setSlicesN(Number(e.target.value))} />
        </div>
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Perspective tilt (or drag figure)</span>
            <span className="cw-control-val">{tilt}°</span>
          </div>
          <input type="range" className="cw-slider" min={6} max={48} step={1} value={tilt} aria-label="Perspective tilt angle" onChange={(e) => setTilt(Number(e.target.value))} />
        </div>
      </div>

      <div className="cw-stage">
        <svg
          viewBox={`0 0 ${SVG_W} ${SVG_H}`}
          className="cw-svg cw-svg-interactive"
          role="img"
          aria-label="2.5D solid of revolution visualization"
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setDragState({ startX: e.clientX, startTilt: tilt }); }}
          onPointerMove={onOrbitMove}
          onPointerUp={() => setDragState(null)}
          onPointerCancel={() => setDragState(null)}
        >
          <line x1={yBotX} y1={yBotY} x2={yTopX} y2={yTopY} stroke="var(--cw-axis)" strokeWidth={1.15} />
          <line x1={oX} y1={oY} x2={zEndX} y2={zEndY} stroke="var(--cw-grid)" strokeWidth={1.1} strokeDasharray="3 3" />
          <line x1={xStartX} y1={xStartY} x2={xEndX} y2={xEndY} stroke="var(--cw-axis)" strokeWidth={1.2} strokeDasharray="4 4" />

          {method === "disks"
            ? diskData.items.map((s) => {
                const isFocus = s.i === focusIdx;
                const fillB = isFocus ? "var(--cw-contrast-soft)" : "var(--cw-accent-soft)";
                const fillF = isFocus ? "var(--cw-contrast-soft)" : "var(--cw-accent-fill)";
                const stroke = isFocus ? "var(--cw-contrast)" : "var(--cw-accent)";
                const [axX, axY] = proj.p(s.x1, 0, 0);
                const [rimX, rimY] = proj.p(s.x1, s.rOut, 0);
                return (
                  <g key={`d-${s.i}`}>
                    <path d={proj.barrelPath(s.x0, s.x1, s.rOut)} fill={fillB} stroke={stroke} strokeWidth={strokeW} />
                    {s.rIn > 1e-3 && (
                      <path d={proj.frontArcPath(s.x0, s.rIn)} fill="none" stroke={stroke} strokeWidth={0.75} strokeDasharray="2 2" opacity={0.65} />
                    )}
                    <path d={proj.annulusPath(s.x1, s.rOut, s.rIn)} fill={fillF} fillRule="evenodd" stroke={stroke} strokeWidth={isFocus ? 1.5 : strokeW} />
                    {isFocus && <line x1={axX} y1={axY} x2={rimX} y2={rimY} stroke="var(--cw-contrast)" strokeWidth={1.8} />}
                  </g>
                );
              })
            : shellData.items.map((s) => {
                const isFocus = s.i === focusIdx;
                const stroke = isFocus ? "var(--cw-contrast)" : "var(--cw-accent)";
                const wallOp = isFocus ? 0.92 : clamp(0.62 - slicesN * 0.015, 0.28, 0.56);
                const [tLX, tLY] = proj.p(s.xL, s.yHi * Math.sin(proj.thetaTop), s.yHi * Math.cos(proj.thetaTop));
                const [tRX, tRY] = proj.p(s.xR, s.yHi * Math.sin(proj.thetaTop), s.yHi * Math.cos(proj.thetaTop));
                const [axX, axY] = proj.p(s.xR, 0, 0);
                const [radX, radY] = proj.p(s.xR, s.ym, 0);
                return (
                  <g key={`s-${s.i}`}>
                    <path
                      d={proj.barrelPath(s.xL, s.xR, s.yHi)}
                      fill={isFocus ? "var(--cw-contrast-soft)" : "var(--cw-accent-soft)"}
                      fillOpacity={wallOp} stroke={stroke} strokeWidth={isFocus ? 1.45 : strokeW} strokeOpacity={isFocus ? 0.95 : 0.65}
                    />
                    <path
                      d={proj.annulusPath(s.xR, s.yHi, s.yLo)}
                      fill={isFocus ? "var(--cw-contrast-soft)" : "var(--cw-accent-fill)"}
                      fillRule="evenodd" stroke={stroke} strokeWidth={isFocus ? 1.5 : strokeW}
                    />
                    {isFocus && (
                      <>
                        <line x1={tLX} y1={tLY} x2={tRX} y2={tRY} stroke="var(--cw-contrast)" strokeWidth={2} />
                        <line x1={axX} y1={axY} x2={radX} y2={radY} stroke="var(--cw-contrast)" strokeWidth={1.7} strokeDasharray="3 2" />
                      </>
                    )}
                  </g>
                );
              })}

          <path d={lowerOuter} fill="none" stroke="var(--cw-axis)" strokeWidth={1.3} strokeDasharray="4 4" />
          <path d={upperOuter} fill="none" stroke="var(--foreground)" strokeWidth={2.1} strokeLinecap="round" />
          {preset.isWasher && (
            <>
              <path d={lowerInner} fill="none" stroke="var(--cw-axis)" strokeWidth={1.1} strokeDasharray="3 4" />
              <path d={upperInner} fill="none" stroke="var(--foreground)" strokeWidth={1.8} strokeLinecap="round" />
            </>
          )}

          {preset.xTicks.map((t) => {
            const [tx, ty] = proj.p(t, 0, 0);
            return (
              <g key={`xt-${t}`}>
                <line x1={tx} y1={ty - 3} x2={tx} y2={ty + 3} stroke="var(--foreground)" strokeWidth={1.1} />
                <text x={tx} y={ty + 17} textAnchor="middle" className="cw-svg-tick" style={{ fontSize: 13.5 }} stroke="var(--cw-stage-bg)" strokeWidth={3.5} paintOrder="stroke">{t}</text>
              </g>
            );
          })}
          <text x={Math.min(xEndX + 8, SVG_W - 14)} y={xEndY + 5} className="cw-svg-label" style={{ fontSize: 15, fontWeight: 600 }}>x</text>
          <text x={yTopX} y={yTopY - 6} textAnchor="middle" className="cw-svg-label" style={{ fontSize: 15, fontWeight: 600 }}>y</text>
          <text x={zEndX - 10} y={zEndY + 5} textAnchor="end" className="cw-svg-tick" style={{ fontSize: 14 }}>z</text>

          <text x={SVG_W - 16} y={22} textAnchor="end" className="cw-svg-tag" style={{ fontSize: 13 }}>
            Revolve around x-axis ·{" "}
            <tspan style={{ fill: "var(--cw-contrast)" }}>
              sample {method === "disks" ? (preset.isWasher ? "washer" : "disk") : "shell"}
            </tspan>
          </text>
        </svg>
      </div>

      <CourseMath display tex={method === "disks" ? preset.diskIntegralTex : preset.shellIntegralTex} />

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Riemann slice estimate</span>
          <span className="cw-metric-v cw-accent"><CourseMath tex={`V_{${slicesN}} = ${fmtNum(approx, 4)}`} /></span>
          <span className="cw-metric-k">Midpoint {method === "disks" ? (preset.isWasher ? "washers" : "disks") : "cylindrical shells"}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Exact analytical volume</span>
          <span className="cw-metric-v"><CourseMath tex={`V = ${preset.exactTex} \\approx ${fmtNum(preset.exact, 4)}`} /></span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Percent error</span>
          <span className={`cw-metric-v ${pctErr < 1.0 ? "cw-positive" : "cw-contrast"}`}>
            {pctErr < 1e-4 ? "0.00%" : `${pctErr.toFixed(2)}%`}
          </span>
          <div className="cw-bar-track" aria-hidden="true">
            <div className="cw-bar-fill" style={{ width: `${clamp(pctErr * 5, 0, 100)}%` }} />
          </div>
          {absErr < 1e-9 && <span className="cw-metric-k">Exact midpoint on linear integrand</span>}
        </div>
      </div>
    </div>
  );
}
