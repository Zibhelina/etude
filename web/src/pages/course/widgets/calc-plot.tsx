// Shared SVG plotting utilities, safe expression evaluator, and v3 assessment contract for course widgets.
import { InlineMathText } from "./math-label";

export interface WidgetGoalTelemetry {
  progress: number;      // 0..1 calm proximity to goal
  satisfied: boolean;    // true when mathematical target is met
  readout?: string;      // concise live math readout
  misconceptionId?: string;
  snapshot?: Record<string, unknown>;
}

export interface WidgetChallengeSpec {
  mode: string;
  target?: number | number[] | Record<string, unknown>;
  tolerance?: number;
  label: string;
}

export interface WidgetProps {
  config?: Record<string, unknown>;
  challenge?: WidgetChallengeSpec;
  onGoalChange?: (telemetry: WidgetGoalTelemetry) => void;
  frameless?: boolean;
  solved?: boolean;
}

/** Unified Calculus Semantic Palette CSS variable references (Obsidian Dark + Snow Light). */
export const CALC_COLORS = {
  input: "var(--cw-input)",
  inputSoft: "var(--cw-input-soft)",
  inputFill: "var(--cw-input-fill)",
  output: "var(--cw-output)",
  outputSoft: "var(--cw-output-soft)",
  slope: "var(--cw-slope)",
  slopeSoft: "var(--cw-slope-soft)",
  area: "var(--cw-area)",
  areaSoft: "var(--cw-area-soft)",
  areaFill: "var(--cw-area-fill)",
  error: "var(--cw-error)",
  errorSoft: "var(--cw-error-soft)",
  errorFill: "var(--cw-error-fill)",
} as const;

export interface PlotSpec {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  xMin: number;
  xMax: number;
  yMin: number;
  yMax: number;
}

export interface PlotMapper extends PlotSpec {
  plotW: number;
  plotH: number;
  sx: (x: number) => number;
  sy: (y: number) => number;
  invX: (px: number) => number;
  invY: (py: number) => number;
}

export function createPlot(spec: PlotSpec): PlotMapper {
  const plotW = spec.width - spec.padLeft - spec.padRight;
  const plotH = spec.height - spec.padTop - spec.padBottom;
  const xSpan = spec.xMax - spec.xMin || 1;
  const ySpan = spec.yMax - spec.yMin || 1;
  return {
    ...spec,
    plotW,
    plotH,
    sx: (x: number) => spec.padLeft + ((x - spec.xMin) / xSpan) * plotW,
    sy: (y: number) => spec.padTop + ((spec.yMax - y) / ySpan) * plotH,
    invX: (px: number) => spec.xMin + ((px - spec.padLeft) / plotW) * xSpan,
    invY: (py: number) => spec.yMax - ((py - spec.padTop) / plotH) * ySpan,
  };
}

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function cleanZero(v: number): number {
  return Math.abs(v) < 1e-9 ? 0 : v;
}

export function fmtNum(v: number, digits = 3): string {
  const c = cleanZero(v);
  return c.toFixed(digits);
}

export function fmtTick(v: number): string {
  const c = cleanZero(v);
  if (Math.abs(c - Math.PI) < 0.02) return "π";
  if (Math.abs(c + Math.PI) < 0.02) return "−π";
  if (Math.abs(c - 2 * Math.PI) < 0.02) return "2π";
  if (Math.abs(c - Math.PI / 2) < 0.02) return "π/2";
  if (Math.abs(c + Math.PI / 2) < 0.02) return "−π/2";
  if (Math.abs(c - Math.round(c)) < 1e-6) return String(Math.round(c));
  if (Math.abs(c * 10 - Math.round(c * 10)) < 1e-5) return c.toFixed(1);
  return c.toFixed(2);
}

export function autoTicks(min: number, max: number, targetCount = 5): number[] {
  const span = max - min;
  if (!Number.isFinite(span) || span <= 0) return [0];
  const raw = span / Math.max(2, targetCount);
  const mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const norm = raw / mag;
  const step = norm <= 1.5 ? mag : norm <= 3.5 ? 2 * mag : norm <= 7.5 ? 5 * mag : 10 * mag;
  const start = Math.ceil((min - 1e-9) / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= max + 1e-9 && ticks.length < 14; v += step) {
    ticks.push(cleanZero(Number(v.toFixed(6))));
  }
  return ticks;
}

// ------------------------------------------------------------------ Safe Mini Expression Evaluator (Zero eval)

type ExprTok =
  | { k: "num"; v: number }
  | { k: "id"; v: string }
  | { k: "op"; v: "+" | "-" | "*" | "/" | "^" }
  | { k: "lp" }
  | { k: "rp" }
  | { k: "bar" };

type ExprNode =
  | { k: "num"; v: number }
  | { k: "var" }
  | { k: "neg"; a: ExprNode }
  | { k: "bin"; op: "+" | "-" | "*" | "/" | "^"; a: ExprNode; b: ExprNode }
  | { k: "call"; fn: (v: number) => number; a: ExprNode };

const MATH_FNS: Readonly<Record<string, (v: number) => number>> = {
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
  abs: Math.abs,
  sqrt: Math.sqrt,
  cbrt: Math.cbrt,
  ln: Math.log,
  log: Math.log,
  log10: Math.log10,
  exp: Math.exp,
  floor: Math.floor,
  ceil: Math.ceil,
  sign: Math.sign,
  sinc: (v) => (Math.abs(v) < 1e-9 ? 1 : Math.sin(v) / v),
};

function tokenizeExpr(src: string): ExprTok[] | null {
  const out: ExprTok[] = [];
  const s = src.replace(/−/g, "-").replace(/×/g, "*").replace(/·/g, "*");
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\t" || ch === "\n") {
      i++;
      continue;
    }
    if ((ch >= "0" && ch <= "9") || (ch === "." && s[i + 1] >= "0" && s[i + 1] <= "9")) {
      let j = i;
      while (j < s.length && ((s[j] >= "0" && s[j] <= "9") || s[j] === ".")) j++;
      if (j < s.length && (s[j] === "e" || s[j] === "E") && /[0-9+-]/.test(s[j + 1] ?? "")) {
        j++;
        if (s[j] === "+" || s[j] === "-") j++;
        while (j < s.length && s[j] >= "0" && s[j] <= "9") j++;
      }
      const v = Number(s.slice(i, j));
      if (!Number.isFinite(v)) return null;
      out.push({ k: "num", v });
      i = j;
      continue;
    }
    if ((ch >= "a" && ch <= "z") || (ch >= "A" && ch <= "Z") || ch === "π") {
      let j = i + 1;
      if (ch !== "π") {
        while (j < s.length && /[a-zA-Z0-9]/.test(s[j])) j++;
      }
      out.push({ k: "id", v: s.slice(i, j).toLowerCase() });
      i = j;
      continue;
    }
    if (ch === "+" || ch === "-" || ch === "*" || ch === "/" || ch === "^") {
      out.push({ k: "op", v: ch });
      i++;
      continue;
    }
    if (ch === "(") {
      out.push({ k: "lp" });
      i++;
      continue;
    }
    if (ch === ")") {
      out.push({ k: "rp" });
      i++;
      continue;
    }
    if (ch === "|") {
      out.push({ k: "bar" });
      i++;
      continue;
    }
    return null;
  }
  return out;
}

function evalAst(node: ExprNode, x: number): number {
  switch (node.k) {
    case "num":
      return node.v;
    case "var":
      return x;
    case "neg":
      return -evalAst(node.a, x);
    case "call":
      return node.fn(evalAst(node.a, x));
    case "bin": {
      const a = evalAst(node.a, x);
      const b = evalAst(node.b, x);
      switch (node.op) {
        case "+":
          return a + b;
        case "-":
          return a - b;
        case "*":
          return a * b;
        case "/":
          return a / b;
        case "^":
          return Math.pow(a, b);
      }
    }
  }
}

/** Compiles a mathematical expression string (e.g. "0.5*x^2", "(x^2-1)/(x-1)", "sin(x)") safely without eval. */
export function compileMathExpr(expr: string): ((x: number) => number) | null {
  if (typeof expr !== "string" || !expr.trim() || expr.length > 200) return null;
  const toks = tokenizeExpr(expr);
  if (!toks || toks.length === 0) return null;

  let pos = 0;
  let depth = 0;
  const peek = (): ExprTok | undefined => toks[pos];
  const canStartPrimary = (t: ExprTok | undefined): boolean =>
    t !== undefined && (t.k === "num" || t.k === "id" || t.k === "lp");

  const parseAdd = (): ExprNode | null => {
    let left = parseMul();
    if (!left) return null;
    while (peek()?.k === "op" && (peek() as { k: "op"; v: string }).v !== "*" && (peek() as { k: "op"; v: string }).v !== "/" && (peek() as { k: "op"; v: string }).v !== "^") {
      const op = (toks[pos++] as { k: "op"; v: "+" | "-" }).v;
      const right = parseMul();
      if (!right) return null;
      left = { k: "bin", op, a: left, b: right };
    }
    return left;
  };

  const parseMul = (): ExprNode | null => {
    let left = parseUnary();
    if (!left) return null;
    while (true) {
      const t = peek();
      if (t?.k === "op" && (t.v === "*" || t.v === "/")) {
        pos++;
        const right = parseUnary();
        if (!right) return null;
        left = { k: "bin", op: t.v, a: left, b: right };
      } else if (canStartPrimary(t)) {
        const right = parseUnary();
        if (!right) return null;
        left = { k: "bin", op: "*", a: left, b: right };
      } else {
        break;
      }
    }
    return left;
  };

  const parseUnary = (): ExprNode | null => {
    const t = peek();
    if (t?.k === "op" && t.v === "+") {
      pos++;
      return parseUnary();
    }
    if (t?.k === "op" && t.v === "-") {
      pos++;
      const inner = parseUnary();
      return inner ? { k: "neg", a: inner } : null;
    }
    return parsePow();
  };

  const parsePow = (): ExprNode | null => {
    const base = parsePrimary();
    if (!base) return null;
    const t = peek();
    if (t?.k === "op" && t.v === "^") {
      pos++;
      const exp = parseUnary();
      if (!exp) return null;
      return { k: "bin", op: "^", a: base, b: exp };
    }
    return base;
  };

  const parsePrimary = (): ExprNode | null => {
    if (++depth > 64) return null;
    const t = peek();
    if (!t) return null;
    if (t.k === "num") {
      pos++;
      depth--;
      return { k: "num", v: t.v };
    }
    if (t.k === "id") {
      pos++;
      if (t.v === "x" || t.v === "t" || t.v === "u" || t.v === "r") {
        depth--;
        return { k: "var" };
      }
      if (t.v === "pi" || t.v === "π") {
        depth--;
        return { k: "num", v: Math.PI };
      }
      if (t.v === "e") {
        depth--;
        return { k: "num", v: Math.E };
      }
      const fn = Object.hasOwn(MATH_FNS, t.v) ? MATH_FNS[t.v] : null;
      if (!fn) return null;
      let arg: ExprNode | null;
      if (peek()?.k === "lp") {
        pos++;
        arg = parseAdd();
        if (!arg || peek()?.k !== "rp") return null;
        pos++;
      } else {
        arg = parseUnary();
      }
      depth--;
      return arg ? { k: "call", fn, a: arg } : null;
    }
    if (t.k === "lp") {
      pos++;
      const inner = parseAdd();
      if (!inner || peek()?.k !== "rp") return null;
      pos++;
      depth--;
      return inner;
    }
    if (t.k === "bar") {
      pos++;
      const inner = parseAdd();
      if (!inner || peek()?.k !== "bar") return null;
      pos++;
      depth--;
      return { k: "call", fn: Math.abs, a: inner };
    }
    return null;
  };

  const ast = parseAdd();
  if (!ast || pos !== toks.length) return null;
  return (x: number) => evalAst(ast, x);
}

export function numericDerivative(fn: (x: number) => number, x: number, h = 1e-5): number {
  const y1 = fn(x + h);
  const y0 = fn(x - h);
  return (y1 - y0) / (2 * h);
}

export function numericIntegral(fn: (x: number) => number, a: number, b: number, n = 128): number {
  if (a === b) return 0;
  const steps = Math.max(4, n % 2 === 0 ? n : n + 1);
  const h = (b - a) / steps;
  let sum = fn(a) + fn(b);
  for (let i = 1; i < steps; i++) {
    const y = fn(a + i * h);
    sum += (i % 2 === 0 ? 2 : 4) * (Number.isFinite(y) ? y : 0);
  }
  return (sum * h) / 3;
}

export function samplePath(
  fn: (x: number) => number,
  xStart: number,
  xEnd: number,
  steps: number,
  plot: PlotMapper,
): string {
  const pts: string[] = [];
  let penDown = false;
  for (let i = 0; i <= steps; i++) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    const y = fn(x);
    if (!Number.isFinite(y) || Math.abs(y) > 1e6) {
      penDown = false;
      continue;
    }
    const px = plot.sx(x);
    const py = plot.sy(y);
    pts.push(`${penDown ? "L" : "M"}${px.toFixed(2)},${py.toFixed(2)}`);
    penDown = true;
  }
  return pts.join(" ");
}

export function sampleAreaPath(
  fn: (x: number) => number,
  xStart: number,
  xEnd: number,
  steps: number,
  plot: PlotMapper,
): string {
  if (xEnd <= xStart) return "";
  const yBase = plot.sy(0);
  const pts: string[] = [`M${plot.sx(xStart).toFixed(2)},${yBase.toFixed(2)}`];
  for (let i = 0; i <= steps; i++) {
    const x = xStart + ((xEnd - xStart) * i) / steps;
    const y = fn(x);
    pts.push(`L${plot.sx(x).toFixed(2)},${plot.sy(Number.isFinite(y) ? y : 0).toFixed(2)}`);
  }
  pts.push(`L${plot.sx(xEnd).toFixed(2)},${yBase.toFixed(2)} Z`);
  return pts.join(" ");
}

export function WidgetGoalStrip({
  challenge,
  telemetry,
}: {
  challenge?: WidgetChallengeSpec;
  telemetry: WidgetGoalTelemetry | null;
}) {
  if (!challenge) return null;
  const pct = clamp(Math.round((telemetry?.progress ?? 0) * 100), 0, 100);
  const ok = Boolean(telemetry?.satisfied);
  return (
    <div className={`cw-goal-strip${ok ? " is-satisfied" : ""}`} role="status" aria-live="polite">
      <div className="cw-goal-row">
        <span className="cw-goal-label">
          <InlineMathText text={challenge.label} />
        </span>
        {telemetry?.readout && (
          <span className={`cw-goal-status${ok ? " is-satisfied" : ""}`}>
            {ok ? "✓ " : ""}
            {telemetry.readout}
          </span>
        )}
      </div>
      <div className="cw-goal-track" aria-hidden="true">
        <div className="cw-goal-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function PlotGridAndAxes({
  plot,
  xTicks,
  yTicks,
  xAxisLabel,
  yAxisLabel,
  xAxisLabelAlign = "end",
  tickFontSize,
  labelFontSize,
}: {
  plot: PlotMapper;
  xTicks: number[];
  yTicks: number[];
  xAxisLabel?: string;
  yAxisLabel?: string;
  xAxisLabelAlign?: "end" | "center";
  tickFontSize?: number;
  labelFontSize?: number;
}) {
  const yZeroIn = plot.yMin <= 0 && plot.yMax >= 0;
  const xZeroIn = plot.xMin <= 0 && plot.xMax >= 0;
  const yAxisPx = xZeroIn ? plot.sx(0) : plot.padLeft;
  const xAxisPx = yZeroIn ? plot.sy(0) : plot.padTop + plot.plotH;
  const tickStyle = tickFontSize ? { fontSize: tickFontSize } : undefined;
  const labelStyle = labelFontSize ? { fontSize: labelFontSize } : undefined;

  return (
    <g>
      {xTicks.map((t) => {
        const px = plot.sx(t);
        return (
          <g key={`xt-${t}`}>
            <line x1={px} x2={px} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke="var(--cw-grid)" strokeWidth={1} />
            <line x1={px} x2={px} y1={plot.padTop + plot.plotH} y2={plot.padTop + plot.plotH + 4} stroke="var(--cw-axis)" strokeWidth={1} />
            <text x={px} y={plot.padTop + plot.plotH + 17} textAnchor="middle" className="cw-svg-tick" style={tickStyle}>
              {fmtTick(t)}
            </text>
          </g>
        );
      })}

      {yTicks.map((t) => {
        const py = plot.sy(t);
        return (
          <g key={`yt-${t}`}>
            <line x1={plot.padLeft} x2={plot.padLeft + plot.plotW} y1={py} y2={py} stroke="var(--cw-grid)" strokeWidth={1} />
            <line x1={plot.padLeft - 4} x2={plot.padLeft} y1={py} y2={py} stroke="var(--cw-axis)" strokeWidth={1} />
            <text x={plot.padLeft - 8} y={py + 3.5} textAnchor="end" className="cw-svg-tick" style={tickStyle}>
              {fmtTick(t)}
            </text>
          </g>
        );
      })}

      <rect x={plot.padLeft} y={plot.padTop} width={plot.plotW} height={plot.plotH} fill="none" stroke="var(--cw-hairline)" strokeWidth={1} />

      {yZeroIn && (
        <line x1={plot.padLeft} x2={plot.padLeft + plot.plotW} y1={xAxisPx} y2={xAxisPx} stroke="var(--cw-axis)" strokeWidth={1.25} />
      )}
      {xZeroIn && (
        <line x1={yAxisPx} x2={yAxisPx} y1={plot.padTop} y2={plot.padTop + plot.plotH} stroke="var(--cw-axis)" strokeWidth={1.25} />
      )}

      {xAxisLabel && (
        <text
          x={xAxisLabelAlign === "center" ? plot.padLeft + plot.plotW / 2 : plot.padLeft + plot.plotW}
          y={plot.height - 6}
          textAnchor={xAxisLabelAlign === "center" ? "middle" : "end"}
          className="cw-svg-tag"
          style={labelStyle}
        >
          {xAxisLabel}
        </text>
      )}
      {yAxisLabel && (
        <text x={plot.padLeft + 6} y={plot.padTop - 6} textAnchor="start" className="cw-svg-tag" style={labelStyle}>
          {yAxisLabel}
        </text>
      )}
    </g>
  );
}

export function formatSciTex(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "0";
  const exp = Math.floor(Math.log10(value));
  let mantissa = value / Math.pow(10, exp);
  let adjExp = exp;
  if (mantissa >= 9.995) {
    mantissa = 1.0;
    adjExp += 1;
  }
  return `${mantissa.toFixed(2)} \\times 10^{${adjExp}}`;
}
