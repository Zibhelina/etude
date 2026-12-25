import { useMemo, useState } from "react";
import { CourseMath } from "./math-label";
import { clamp, fmtNum, type WidgetProps } from "./calc-plot";

type ImageId = "vertical" | "corner" | "diagonal";
type KernelId = "v-edge" | "h-edge" | "sharpen" | "blur";

interface ImagePreset {
  id: ImageId;
  label: string;
  grid: number[][];
}

interface KernelPreset {
  id: KernelId;
  label: string;
  scale: number;
  scaleTex: string;
  weights: [[number, number, number], [number, number, number], [number, number, number]];
  note: string;
}

const IMAGES: ImagePreset[] = [
  {
    id: "vertical",
    label: "Vertical Edge",
    grid: Array.from({ length: 6 }, () => [1, 1, 1, 8, 8, 8]),
  },
  {
    id: "corner",
    label: "Corner Box",
    grid: [
      [1, 1, 1, 1, 1, 1],
      [1, 1, 1, 1, 1, 1],
      [1, 1, 8, 8, 8, 8],
      [1, 1, 8, 8, 8, 8],
      [1, 1, 8, 8, 8, 8],
      [1, 1, 8, 8, 8, 8],
    ],
  },
  {
    id: "diagonal",
    label: "Diagonal Line",
    grid: Array.from({ length: 6 }, (_, r) =>
      Array.from({ length: 6 }, (_, c) => (r === c ? 8 : Math.abs(r - c) === 1 ? 4 : 1)),
    ),
  },
];

const KERNELS: KernelPreset[] = [
  {
    id: "v-edge",
    label: "Vertical Edge",
    scale: 1,
    scaleTex: "",
    weights: [[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]],
    note: "Responds strongly to left-to-right brightness jumps.",
  },
  {
    id: "h-edge",
    label: "Horizontal Edge",
    scale: 1,
    scaleTex: "",
    weights: [[-1, -2, -1], [0, 0, 0], [1, 2, 1]],
    note: "Responds strongly to top-to-bottom brightness jumps.",
  },
  {
    id: "sharpen",
    label: "Sharpen",
    scale: 1,
    scaleTex: "",
    weights: [[0, -1, 0], [-1, 5, -1], [0, -1, 0]],
    note: "Boosts center pixel relative to its 4-neighbors.",
  },
  {
    id: "blur",
    label: "Box Blur",
    scale: 1 / 9,
    scaleTex: "\\tfrac{1}{9}\\Big(",
    weights: [[1, 1, 1], [1, 1, 1], [1, 1, 1]],
    note: "Averages all 9 pixels in the 3×3 receptive field.",
  },
];

export function DlConvKernelWidget({ config }: WidgetProps) {
  const initImg: ImageId =
    config?.defaultImage === "corner" || config?.defaultImage === "diagonal" ? config.defaultImage : "vertical";
  const initKer: KernelId =
    config?.defaultKernel === "h-edge" || config?.defaultKernel === "sharpen" || config?.defaultKernel === "blur"
      ? config.defaultKernel
      : "v-edge";

  const [imageId, setImageId] = useState<ImageId>(initImg);
  const [kernelId, setKernelId] = useState<KernelId>(initKer);
  const [stride, setStride] = useState<1 | 2>(1);
  const [outPos, setOutPos] = useState<[number, number]>([1, 1]);

  const img = IMAGES.find((x) => x.id === imageId) ?? IMAGES[0];
  const ker = KERNELS.find((x) => x.id === kernelId) ?? KERNELS[0];
  const outSize = stride === 1 ? 4 : 2;
  const outR = clamp(outPos[0], 0, outSize - 1);
  const outC = clamp(outPos[1], 0, outSize - 1);
  const patchR = outR * stride;
  const patchC = outC * stride;

  const { featureMap, absMax, activeVal, dotTex } = useMemo(() => {
    const map: number[][] = [];
    let peak = 1;
    for (let or = 0; or < outSize; or++) {
      const row: number[] = [];
      for (let oc = 0; oc < outSize; oc++) {
        let acc = 0;
        for (let u = 0; u < 3; u++) {
          for (let v = 0; v < 3; v++) {
            acc += img.grid[or * stride + u][oc * stride + v] * ker.weights[u][v];
          }
        }
        const val = acc * ker.scale;
        if (Math.abs(val) > peak) peak = Math.abs(val);
        row.push(val);
      }
      map.push(row);
    }

    const terms: string[] = [];
    for (let u = 0; u < 3; u++) {
      for (let v = 0; v < 3; v++) {
        const w = ker.weights[u][v];
        const p = img.grid[patchR + u][patchC + v];
        if (w !== 0) {
          const sign = terms.length === 0 ? (w < 0 ? "-" : "") : w < 0 ? " - " : " + ";
          terms.push(`${sign}${Math.abs(w)}\\cdot ${p}`);
        }
      }
    }
    const val = map[outR][outC];
    const fmtVal = ker.scale === 1 ? String(Math.round(val)) : fmtNum(val, 2);
    const body = terms.length > 0 ? terms.join("") : "0";
    const expr = ker.scaleTex
      ? `Y[${outR},${outC}] = ${ker.scaleTex}${body}\\Big) = ${fmtVal}`
      : `Y[${outR},${outC}] = ${body} = ${fmtVal}`;
    return { featureMap: map, absMax: peak, activeVal: val, dotTex: expr };
  }, [img, ker, stride, outSize, outR, outC, patchR, patchC]);

  const setStrideSafe = (next: 1 | 2) => {
    setStride(next);
    const maxIdx = next === 1 ? 3 : 1;
    setOutPos(([r, c]) => [clamp(r, 0, maxIdx), clamp(c, 0, maxIdx)]);
  };

  const inCell = 30;
  const inX = 24;
  const inY = 34;
  const kCell = 34;
  const kX = 250;
  const kY = 73;
  const outCell = stride === 1 ? 40 : 68;
  const outGridW = outCell * outSize;
  const outX = 414 + (168 - outGridW) / 2;
  const outY = 34 + (180 - outGridW) / 2;

  return (
    <div className="cw-body">
      <div className="cw-row-between">
        <div className="cw-tabs" role="tablist" aria-label="Input image presets">
          {IMAGES.map((item) => (
            <button key={item.id} type="button" role="tab" className="cw-tab" style={{ minHeight: 44 }} aria-selected={item.id === img.id} onClick={() => setImageId(item.id)}>
              {item.label}
            </button>
          ))}
        </div>

        <div className="cw-row" role="group" aria-label="Convolution stride">
          {([1, 2] as const).map((s) => (
            <button key={s} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={stride === s} onClick={() => setStrideSafe(s)}>
              Stride {s} ({s === 1 ? "4×4" : "2×2"})
            </button>
          ))}
        </div>
      </div>

      <div className="cw-controls">
        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">3×3 Kernel preset</span>
          </div>
          <div className="cw-row" role="group" aria-label="Kernel filter presets">
            {KERNELS.map((k) => (
              <button key={k.id} type="button" className="cw-btn" style={{ minHeight: 44 }} aria-pressed={k.id === ker.id} onClick={() => setKernelId(k.id)}>
                {k.label}
              </button>
            ))}
          </div>
        </div>

        <div className="cw-control">
          <div className="cw-control-head">
            <span className="cw-control-label">Sliding window top-left <CourseMath tex={`(r,c)=(${patchR},${patchC})`} /></span>
          </div>
          <div className="cw-row">
            <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} disabled={outR <= 0} aria-label="Move window up" onClick={() => setOutPos([outR - 1, outC])}>
              ↑
            </button>
            <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} disabled={outR >= outSize - 1} aria-label="Move window down" onClick={() => setOutPos([outR + 1, outC])}>
              ↓
            </button>
            <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} disabled={outC <= 0} aria-label="Move window left" onClick={() => setOutPos([outR, outC - 1])}>
              ←
            </button>
            <button type="button" className="cw-btn cw-btn-compact" style={{ minHeight: 44, minWidth: 44 }} disabled={outC >= outSize - 1} aria-label="Move window right" onClick={() => setOutPos([outR, outC + 1])}>
              →
            </button>
          </div>
        </div>
      </div>

      <div className="cw-stage">
        <svg viewBox="0 0 616 232" className="cw-svg" role="img" aria-label="2D convolution input grid, 3 by 3 kernel, and output feature map">
          <text x={inX + inCell * 3} y={20} textAnchor="middle" className="cw-svg-tag">Input Image (6×6)</text>
          <text x={kX + kCell * 1.5} y={58} textAnchor="middle" className="cw-svg-tag">
            Kernel (3×3){ker.scale < 1 ? " · ×1/9" : ""}
          </text>
          <text x={outX + outGridW / 2} y={20} textAnchor="middle" className="cw-svg-tag">Feature Map ({outSize}×{outSize})</text>

          {/* 6x6 grayscale input image */}
          {img.grid.map((row, r) =>
            row.map((val, c) => {
              const x = inX + c * inCell;
              const y = inY + r * inCell;
              const inPatch = r >= patchR && r < patchR + 3 && c >= patchC && c < patchC + 3;
              const darkInk = val >= 6;
              return (
                <g
                  key={`in-${r}-${c}`}
                  style={{ cursor: "pointer" }}
                  onClick={() => setOutPos([clamp(Math.floor((r - 1) / stride), 0, outSize - 1), clamp(Math.floor((c - 1) / stride), 0, outSize - 1)])}
                >
                  <rect x={x} y={y} width={inCell} height={inCell} fill="var(--foreground)" fillOpacity={0.04 + (val / 9) * 0.72} stroke="var(--cw-hairline)" strokeWidth={1} />
                  <text x={x + inCell / 2} y={y + inCell / 2 + 4} textAnchor="middle" className="cw-svg-tick" fill={darkInk ? "var(--card)" : "var(--foreground)"} fontWeight={inPatch ? 700 : 400}>
                    {val}
                  </text>
                </g>
              );
            }),
          )}

          {/* Active 3x3 receptive field frame */}
          <rect x={inX + patchC * inCell} y={inY + patchR * inCell} width={inCell * 3} height={inCell * 3} fill="var(--cw-accent-soft)" stroke="var(--cw-accent)" strokeWidth={2.4} pointerEvents="none" />

          <text x={227} y={130} textAnchor="middle" className="cw-svg-label" fontSize="18">∗</text>

          {/* 3x3 kernel matrix */}
          {ker.weights.map((row, u) =>
            row.map((w, v) => {
              const x = kX + v * kCell;
              const y = kY + u * kCell;
              const fill = w > 0 ? "var(--cw-accent-soft)" : w < 0 ? "var(--cw-contrast-soft)" : "var(--card)";
              return (
                <g key={`k-${u}-${v}`}>
                  <rect x={x} y={y} width={kCell} height={kCell} fill={fill} stroke="var(--border)" strokeWidth={1} />
                  <text x={x + kCell / 2} y={y + kCell / 2 + 4} textAnchor="middle" className="cw-svg-tick" fill={w > 0 ? "var(--cw-accent)" : w < 0 ? "var(--cw-contrast)" : "var(--muted-foreground)"} fontWeight={600}>
                    {w > 0 ? `+${w}` : String(w)}
                  </text>
                </g>
              );
            }),
          )}

          <text x={383} y={130} textAnchor="middle" className="cw-svg-label" fontSize="18">=</text>

          {/* Output feature map (clickable cells) */}
          {featureMap.map((row, r) =>
            row.map((val, c) => {
              const x = outX + c * outCell;
              const y = outY + r * outCell;
              const active = r === outR && c === outC;
              const mag = Math.min(1, Math.abs(val) / absMax);
              const fill = val >= 0 ? "var(--cw-accent)" : "var(--cw-contrast)";
              const strong = mag > 0.56;
              return (
                <g key={`out-${r}-${c}`} style={{ cursor: "pointer" }} onClick={() => setOutPos([r, c])}>
                  <rect x={x} y={y} width={outCell} height={outCell} fill={fill} fillOpacity={0.06 + mag * 0.78} stroke={active ? "var(--foreground)" : "var(--cw-hairline)"} strokeWidth={active ? 2.4 : 1} />
                  <text x={x + outCell / 2} y={y + outCell / 2 + 4} textAnchor="middle" className="cw-svg-tick" fill={strong ? "var(--card)" : "var(--foreground)"} fontWeight={active ? 700 : 500}>
                    {ker.scale === 1 ? Math.round(val) : val.toFixed(1)}
                  </text>
                </g>
              );
            }),
          )}
        </svg>
      </div>

      <CourseMath display tex={dotTex} />

      <div className="cw-readout">
        <div className="cw-metric">
          <span className="cw-metric-k">Receptive field patch</span>
          <span className="cw-metric-v cw-accent">
            <CourseMath tex={`I[${patchR}{:}${patchR + 2},\\; ${patchC}{:}${patchC + 2}]`} />
          </span>
          <span className="cw-metric-k">Click any output cell or use arrows</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Active response</span>
          <span className={`cw-metric-v ${activeVal > 0 ? "cw-positive" : activeVal < 0 ? "cw-contrast" : ""}`}>
            <CourseMath tex={`Y[${outR},${outC}] = ${ker.scale === 1 ? Math.round(activeVal) : fmtNum(activeVal, 2)}`} />
          </span>
          <span className="cw-metric-k">{ker.note}</span>
        </div>

        <div className="cw-metric">
          <span className="cw-metric-k">Output spatial size</span>
          <span className="cw-metric-v">
            <CourseMath tex={`O = \\lfloor(6-3)/${stride}\\rfloor + 1 = ${outSize}`} />
          </span>
          <span className="cw-metric-k">Valid (no padding), {outSize * outSize} output activations</span>
        </div>
      </div>
    </div>
  );
}
