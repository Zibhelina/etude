// Generated from @zibhelina/etude-widgets — do not hand-edit.

// Strict TypeScript schema and zero-dependency runtime validator for declarative widget specs.
// Supports 8 model-agnostic kinds: "tree", "graph", "plane", "trace", "plot", "surface3d", "equation", and "manim".

import { validateExprSyntax } from "./widget-spec-eval.ts";

export type SpecTone = "neutral" | "blue" | "gold" | "peach" | "green" | "rose" | "muted";
export type ExprNum = number | string;

export const VALID_SPEC_KINDS = [
  "tree",
  "graph",
  "plane",
  "trace",
  "plot",
  "surface3d",
  "equation",
  "manim",
] as const;

export type WidgetSpecKind = (typeof VALID_SPEC_KINDS)[number];

export const VALID_TONES: ReadonlySet<SpecTone> = new Set([
  "neutral",
  "blue",
  "gold",
  "peach",
  "green",
  "rose",
  "muted",
]);

export interface SpecProperty {
  key: string;
  value: string | number;
  tone?: SpecTone;
}

export interface TreeNodeSpec {
  label: string;
  sub?: string;
  tone?: SpecTone;
  dashed?: boolean;
  edgeLabel?: string;
  children?: TreeNodeSpec[];
}

export interface TreeTabSpec {
  id: string;
  label: string;
  root: TreeNodeSpec;
  caption?: string;
  properties?: SpecProperty[];
}

export interface TreeWidgetSpec {
  kind: "tree";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  orientation?: "vertical" | "horizontal";
  root?: TreeNodeSpec;
  tabs?: TreeTabSpec[];
  properties?: SpecProperty[];
}

export interface GraphNodeSpec {
  id: string;
  label: string;
  sub?: string;
  tone?: SpecTone;
  dashed?: boolean;
  group?: string;
}

export interface GraphEdgeSpec {
  from: string;
  to: string;
  label?: string;
  tone?: SpecTone;
  dashed?: boolean;
}

export interface GraphTabSpec {
  id: string;
  label: string;
  nodes: GraphNodeSpec[];
  edges: GraphEdgeSpec[];
  caption?: string;
  properties?: SpecProperty[];
}

export interface GraphWidgetSpec {
  kind: "graph";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  direction?: "LR" | "TB" | "RIGHT" | "DOWN";
  nodes?: GraphNodeSpec[];
  edges?: GraphEdgeSpec[];
  tabs?: GraphTabSpec[];
  properties?: SpecProperty[];
}

export interface PlaneSliderSpec {
  id: string;
  label: string;
  symbol?: string;
  min: number;
  max: number;
  step?: number;
  value: number;
  unit?: string;
}

export interface PlanePolygonSpec {
  id?: string;
  points: [ExprNum, ExprNum][];
  tone?: SpecTone;
  fillOpacity?: number;
  strokeOpacity?: number;
  dashed?: boolean;
  weight?: number;
  label?: string;
}

export interface PlaneVectorSpec {
  from: [ExprNum, ExprNum];
  to: [ExprNum, ExprNum];
  tone?: SpecTone;
  label?: string;
  dashed?: boolean;
  weight?: number;
}

export interface PlaneSegmentSpec {
  from: [ExprNum, ExprNum];
  to: [ExprNum, ExprNum];
  tone?: SpecTone;
  dashed?: boolean;
  weight?: number;
  opacity?: number;
  label?: string;
}

export interface PlanePointSpec {
  x: ExprNum;
  y: ExprNum;
  tone?: SpecTone;
  label?: string;
  radius?: number;
  glow?: boolean;
}

export interface PlaneCurveSpec {
  expr: string;
  range?: [number, number];
  tone?: SpecTone;
  strokeWidth?: number;
  animate?: "create";
  label?: string;
}

export interface PlaneVectorFieldSpec {
  fx: string;
  fy: string;
  tone?: SpecTone;
  step?: number;
  maxLength?: number;
}

export interface PlaneLabelSpec {
  x: ExprNum;
  y: ExprNum;
  text: string;
  tone?: SpecTone;
  italic?: boolean;
  anchor?: "start" | "middle" | "end";
  size?: number;
}

export interface PlaneSplitLineSpec {
  sliderId: string;
  axis?: "x" | "y";
  min?: number;
  max?: number;
  draggable?: boolean;
  tone?: SpecTone;
  labelPrefix?: string;
}

export interface PlanePartitionItemSpec {
  id?: string;
  points: [number, number][];
}

export interface PlanePartitionSpec {
  sliderId: string;
  axis?: "x" | "y";
  items: PlanePartitionItemSpec[];
  leftTone?: SpecTone;
  rightTone?: SpecTone;
  leftLabel?: string;
  rightLabel?: string;
  showBoxes?: boolean;
  showCentroids?: boolean;
  showTree?: boolean;
  showMetrics?: boolean;
  treeLabel?: string;
  emptySpaceThreshold?: number;
}

export interface PlaneModeSpec {
  id: string;
  label: string;
  caption?: string;
  custom?: boolean;
  sliderValues?: Record<string, number>;
  curves?: PlaneCurveSpec[];
  polygons?: PlanePolygonSpec[];
  vectors?: PlaneVectorSpec[];
  segments?: PlaneSegmentSpec[];
  points?: PlanePointSpec[];
  labels?: PlaneLabelSpec[];
  vectorField?: PlaneVectorFieldSpec;
  properties?: SpecProperty[];
  sideTree?: TreeNodeSpec;
}

export interface PlaneWidgetSpec {
  kind: "plane";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  hint?: string;
  viewBox: { x: [number, number]; y: [number, number] };
  axes?: boolean;
  axisLabels?: { x?: string; y?: string };
  grid?: boolean;
  height?: number;
  sliders?: PlaneSliderSpec[];
  modes?: PlaneModeSpec[];
  tabs?: PlaneModeSpec[];
  curves?: PlaneCurveSpec[];
  polygons?: PlanePolygonSpec[];
  vectors?: PlaneVectorSpec[];
  segments?: PlaneSegmentSpec[];
  points?: PlanePointSpec[];
  labels?: PlaneLabelSpec[];
  vectorField?: PlaneVectorFieldSpec;
  splitLine?: PlaneSplitLineSpec;
  partition?: PlanePartitionSpec;
  sideTree?: TreeNodeSpec;
  properties?: SpecProperty[];
}

export interface TraceStepSpec {
  line: number;
  note?: string;
  label?: string;
  state: SpecProperty[];
  caption?: string;
}

export interface TraceWidgetSpec {
  kind: "trace";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  initialStep?: number;
  code: string[];
  steps: TraceStepSpec[];
}

export interface PlotPointSpec {
  x: number | string;
  y: number;
}

export interface PlotSeriesSpec {
  name: string;
  tone?: SpecTone;
  dashed?: boolean;
  data: PlotPointSpec[];
}

export interface PlotTabSpec {
  id: string;
  label: string;
  mark?: "line" | "bar" | "dot" | "area";
  series: PlotSeriesSpec[];
  caption?: string;
  properties?: SpecProperty[];
}

export interface PlotWidgetSpec {
  kind: "plot";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  mark: "line" | "bar" | "dot" | "area";
  xLabel?: string;
  yLabel?: string;
  height?: number;
  series?: PlotSeriesSpec[];
  tabs?: PlotTabSpec[];
  properties?: SpecProperty[];
}

export interface Surface3DCameraSpec {
  phi?: number;
  theta?: number;
  gamma?: number;
  distance?: number;
}

export interface Surface3DPointSpec {
  x: ExprNum;
  y: ExprNum;
  z: ExprNum;
  tone?: SpecTone;
  glow?: boolean;
  label?: string;
}

export interface Surface3DVectorSpec {
  from?: [ExprNum, ExprNum, ExprNum];
  to: [ExprNum, ExprNum, ExprNum];
  tone?: SpecTone;
}

export interface Surface3DWidgetSpec {
  kind: "surface3d";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  height?: number;
  expr: string;
  uRange?: [number, number];
  vRange?: [number, number];
  resolution?: [number, number];
  tone?: SpecTone;
  opacity?: number;
  gloss?: number;
  mesh?: boolean;
  axes?: boolean;
  camera?: Surface3DCameraSpec;
  sliders?: PlaneSliderSpec[];
  points3d?: Surface3DPointSpec[];
  vectors3d?: Surface3DVectorSpec[];
  properties?: SpecProperty[];
}

export interface EquationStepSpec {
  latex: string;
  label?: string;
  caption?: string;
  isolate?: string[];
  t2c?: Record<string, SpecTone | string>;
  keyMap?: Record<string, string>;
  flash?: string;
  properties?: SpecProperty[];
}

export interface EquationWidgetSpec {
  kind: "equation";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  height?: number;
  steps: EquationStepSpec[];
  fontSize?: number;
  properties?: SpecProperty[];
}

export interface ManimAxesConfigSpec {
  xRange?: [number, number] | [number, number, number];
  yRange?: [number, number] | [number, number, number];
  zRange?: [number, number] | [number, number, number];
}

export interface ManimEquationOverlaySpec {
  latex: string;
  position?: [ExprNum, ExprNum];
  isolate?: string[];
  t2c?: Record<string, SpecTone | string>;
  fontSize?: number;
}

export interface ManimSurfaceSpec {
  expr: string;
  uRange?: [number, number];
  vRange?: [number, number];
  resolution?: [number, number];
  tone?: SpecTone;
  opacity?: number;
  gloss?: number;
  mesh?: boolean;
}

export interface ManimSceneTabSpec {
  id: string;
  label: string;
  caption?: string;
  sliderValues?: Record<string, number>;
  curves?: PlaneCurveSpec[];
  surfaces?: ManimSurfaceSpec[];
  vectors?: PlaneVectorSpec[];
  segments?: PlaneSegmentSpec[];
  polygons?: PlanePolygonSpec[];
  points?: PlanePointSpec[];
  points3d?: Surface3DPointSpec[];
  vectors3d?: Surface3DVectorSpec[];
  equations?: ManimEquationOverlaySpec[];
  vectorField?: PlaneVectorFieldSpec;
  properties?: SpecProperty[];
}

export interface ManimSceneWidgetSpec {
  kind: "manim";
  title: string;
  subtitle?: string;
  meta?: string;
  caption?: string;
  height?: number;
  mode?: "2d" | "3d";
  axes?: boolean | ManimAxesConfigSpec;
  camera?: Surface3DCameraSpec;
  sliders?: PlaneSliderSpec[];
  curves?: PlaneCurveSpec[];
  surfaces?: ManimSurfaceSpec[];
  vectors?: PlaneVectorSpec[];
  segments?: PlaneSegmentSpec[];
  polygons?: PlanePolygonSpec[];
  points?: PlanePointSpec[];
  points3d?: Surface3DPointSpec[];
  vectors3d?: Surface3DVectorSpec[];
  equations?: ManimEquationOverlaySpec[];
  vectorField?: PlaneVectorFieldSpec;
  animate?: "create" | "none";
  tabs?: ManimSceneTabSpec[];
  properties?: SpecProperty[];
}

export type WidgetSpec =
  | TreeWidgetSpec
  | GraphWidgetSpec
  | PlaneWidgetSpec
  | TraceWidgetSpec
  | PlotWidgetSpec
  | Surface3DWidgetSpec
  | EquationWidgetSpec
  | ManimSceneWidgetSpec;

export type ValidationResult =
  | { ok: true; spec: WidgetSpec }
  | { ok: false; errors: string[] };

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isNonEmptyString(v: unknown): v is string {
  return typeof v === "string" && v.trim().length > 0;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function checkTone(val: unknown, path: string, errors: string[]) {
  if (val === undefined) return;
  if (typeof val !== "string" || !VALID_TONES.has(val as SpecTone)) {
    errors.push(`${path}: tone must be one of ${Array.from(VALID_TONES).join(", ")}`);
  }
}

function checkProperties(val: unknown, path: string, errors: string[]) {
  if (val === undefined) return;
  if (!Array.isArray(val)) {
    errors.push(`${path}: must be an array of { key, value } objects`);
    return;
  }
  val.forEach((item, i) => {
    const p = `${path}[${i}]`;
    if (!isRecord(item)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    if (!isNonEmptyString(item.key)) errors.push(`${p}.key: must be a non-empty string`);
    if (typeof item.value !== "string" && !isFiniteNum(item.value)) {
      errors.push(`${p}.value: must be a string or finite number`);
    }
    checkTone(item.tone, `${p}.tone`, errors);
  });
}

function checkTreeNode(val: unknown, path: string, errors: string[], depth = 0) {
  if (depth > 32) {
    errors.push(`${path}: tree nesting exceeds maximum depth of 32`);
    return;
  }
  if (!isRecord(val)) {
    errors.push(`${path}: must be a tree node object with a label`);
    return;
  }
  if (!isNonEmptyString(val.label)) {
    errors.push(`${path}.label: must be a non-empty string`);
  }
  if (val.sub !== undefined && typeof val.sub !== "string") {
    errors.push(`${path}.sub: must be a string`);
  }
  if (val.dashed !== undefined && typeof val.dashed !== "boolean") {
    errors.push(`${path}.dashed: must be a boolean`);
  }
  checkTone(val.tone, `${path}.tone`, errors);
  if (val.children !== undefined) {
    if (!Array.isArray(val.children)) {
      errors.push(`${path}.children: must be an array`);
    } else {
      val.children.forEach((child, idx) =>
        checkTreeNode(child, `${path}.children[${idx}]`, errors, depth + 1)
      );
    }
  }
}

function checkGraphNodesAndEdges(
  nodes: unknown,
  edges: unknown,
  path: string,
  errors: string[]
) {
  const ids = new Set<string>();
  if (!Array.isArray(nodes) || nodes.length === 0) {
    errors.push(`${path}.nodes: must be a non-empty array`);
  } else {
    nodes.forEach((n, i) => {
      const p = `${path}.nodes[${i}]`;
      if (!isRecord(n)) {
        errors.push(`${p}: must be an object`);
        return;
      }
      if (!isNonEmptyString(n.id)) {
        errors.push(`${p}.id: must be a non-empty string`);
      } else if (ids.has(n.id)) {
        errors.push(`${p}.id: duplicate node id "${n.id}"`);
      } else {
        ids.add(n.id);
      }
      if (!isNonEmptyString(n.label)) errors.push(`${p}.label: must be a non-empty string`);
      checkTone(n.tone, `${p}.tone`, errors);
    });
  }

  if (!Array.isArray(edges)) {
    errors.push(`${path}.edges: must be an array`);
  } else {
    edges.forEach((e, i) => {
      const p = `${path}.edges[${i}]`;
      if (!isRecord(e)) {
        errors.push(`${p}: must be an object`);
        return;
      }
      if (!isNonEmptyString(e.from)) errors.push(`${p}.from: must be a non-empty string`);
      else if (ids.size > 0 && !ids.has(e.from)) {
        errors.push(`${p}.from: references unknown node id "${e.from}"`);
      }
      if (!isNonEmptyString(e.to)) errors.push(`${p}.to: must be a non-empty string`);
      else if (ids.size > 0 && !ids.has(e.to)) {
        errors.push(`${p}.to: references unknown node id "${e.to}"`);
      }
      checkTone(e.tone, `${p}.tone`, errors);
    });
  }
}

function checkExprNum(
  val: unknown,
  path: string,
  allowedVars: Set<string>,
  errors: string[]
) {
  if (typeof val !== "number" && typeof val !== "string") {
    errors.push(`${path}: must be a number or numeric expression string`);
  } else {
    const err = validateExprSyntax(val, allowedVars);
    if (err) errors.push(`${path}: ${err}`);
  }
}

function checkExprPair(
  val: unknown,
  path: string,
  sliderIds: Set<string>,
  errors: string[]
) {
  if (!Array.isArray(val) || val.length !== 2) {
    errors.push(`${path}: must be a [x, y] pair`);
    return;
  }
  for (let idx = 0; idx < 2; idx++) {
    checkExprNum(val[idx], `${path}[${idx}]`, sliderIds, errors);
  }
}

function checkExprTriple(
  val: unknown,
  path: string,
  sliderIds: Set<string>,
  errors: string[]
) {
  if (!Array.isArray(val) || val.length !== 3) {
    errors.push(`${path}: must be a [x, y, z] triple`);
    return;
  }
  for (let idx = 0; idx < 3; idx++) {
    checkExprNum(val[idx], `${path}[${idx}]`, sliderIds, errors);
  }
}

function checkRange2(val: unknown, path: string, errors: string[]) {
  if (
    !Array.isArray(val) ||
    val.length !== 2 ||
    !isFiniteNum(val[0]) ||
    !isFiniteNum(val[1]) ||
    val[0] >= val[1]
  ) {
    errors.push(`${path}: must be [min, max] with finite numbers and min < max`);
  }
}

function checkAxisRange(val: unknown, path: string, errors: string[]) {
  if (!Array.isArray(val) || (val.length !== 2 && val.length !== 3)) {
    errors.push(`${path}: must be [min, max] or [min, max, step]`);
    return;
  }
  if (!isFiniteNum(val[0]) || !isFiniteNum(val[1]) || val[0] >= val[1]) {
    errors.push(`${path}: min and max must be finite numbers with min < max`);
  }
  if (val.length === 3 && (!isFiniteNum(val[2]) || val[2] <= 0)) {
    errors.push(`${path}[2]: step must be a positive finite number`);
  }
}

function checkSliders(val: unknown, errors: string[]): Set<string> {
  const sliderIds = new Set<string>();
  if (val === undefined) return sliderIds;
  if (!Array.isArray(val)) {
    errors.push("sliders: must be an array");
    return sliderIds;
  }
  val.forEach((s, i) => {
    const p = `sliders[${i}]`;
    if (!isRecord(s)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    if (!isNonEmptyString(s.id)) errors.push(`${p}.id: must be a non-empty string`);
    else sliderIds.add(s.id);
    if (!isNonEmptyString(s.label)) errors.push(`${p}.label: must be a non-empty string`);
    if (!isFiniteNum(s.min) || !isFiniteNum(s.max) || s.min >= s.max) {
      errors.push(`${p}: min and max must be finite numbers with min < max`);
    }
    if (!isFiniteNum(s.value)) errors.push(`${p}.value: must be a finite number`);
    if (s.step !== undefined && (!isFiniteNum(s.step) || s.step <= 0)) {
      errors.push(`${p}.step: must be a positive number`);
    }
  });
  return sliderIds;
}

function checkCamera(val: unknown, path: string, errors: string[]) {
  if (val === undefined) return;
  if (!isRecord(val)) {
    errors.push(`${path}: must be an object`);
    return;
  }
  for (const k of ["phi", "theta", "gamma", "distance"] as const) {
    if (val[k] !== undefined && !isFiniteNum(val[k])) {
      errors.push(`${path}.${k}: must be a finite number`);
    }
  }
  if (val.distance !== undefined && isFiniteNum(val.distance) && val.distance <= 0) {
    errors.push(`${path}.distance: must be positive`);
  }
}

function checkPoints3D(val: unknown, path: string, sliderIds: Set<string>, errors: string[]) {
  if (val === undefined) return;
  if (!Array.isArray(val)) {
    errors.push(`${path}: must be an array`);
    return;
  }
  val.forEach((pt, i) => {
    const p = `${path}[${i}]`;
    if (!isRecord(pt)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    checkExprTriple([pt.x, pt.y, pt.z], p, sliderIds, errors);
    checkTone(pt.tone, `${p}.tone`, errors);
    if (pt.glow !== undefined && typeof pt.glow !== "boolean") {
      errors.push(`${p}.glow: must be a boolean`);
    }
    if (pt.label !== undefined && typeof pt.label !== "string") {
      errors.push(`${p}.label: must be a string`);
    }
  });
}

function checkVectors3D(val: unknown, path: string, sliderIds: Set<string>, errors: string[]) {
  if (val === undefined) return;
  if (!Array.isArray(val)) {
    errors.push(`${path}: must be an array`);
    return;
  }
  val.forEach((vec, i) => {
    const p = `${path}[${i}]`;
    if (!isRecord(vec)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    if (vec.from !== undefined) {
      checkExprTriple(vec.from, `${p}.from`, sliderIds, errors);
    }
    checkExprTriple(vec.to, `${p}.to`, sliderIds, errors);
    checkTone(vec.tone, `${p}.tone`, errors);
  });
}

function checkSurfaceConfig(
  obj: Record<string, unknown>,
  path: string,
  sliderIds: Set<string>,
  errors: string[]
) {
  const surfaceVars = new Set(["x", "y", "u", "v", ...sliderIds]);
  if (!isNonEmptyString(obj.expr)) {
    errors.push(`${path}expr: must be a non-empty math expression string in x, y`);
  } else {
    const err = validateExprSyntax(obj.expr, surfaceVars);
    if (err) errors.push(`${path}expr: ${err}`);
  }
  if (obj.uRange !== undefined) checkRange2(obj.uRange, `${path}uRange`, errors);
  if (obj.vRange !== undefined) checkRange2(obj.vRange, `${path}vRange`, errors);
  if (obj.resolution !== undefined) {
    if (
      !Array.isArray(obj.resolution) ||
      obj.resolution.length !== 2 ||
      !isFiniteNum(obj.resolution[0]) ||
      !isFiniteNum(obj.resolution[1]) ||
      obj.resolution[0] < 2 ||
      obj.resolution[1] < 2
    ) {
      errors.push(`${path}resolution: must be [uRes, vRes] with numbers >= 2`);
    }
  }
  checkTone(obj.tone, `${path}tone`, errors);
  if (obj.opacity !== undefined && (!isFiniteNum(obj.opacity) || obj.opacity < 0 || obj.opacity > 1)) {
    errors.push(`${path}opacity: must be a number between 0 and 1`);
  }
  if (obj.gloss !== undefined && (!isFiniteNum(obj.gloss) || obj.gloss < 0 || obj.gloss > 1)) {
    errors.push(`${path}gloss: must be a number between 0 and 1`);
  }
  if (obj.mesh !== undefined && typeof obj.mesh !== "boolean") {
    errors.push(`${path}mesh: must be a boolean`);
  }
}

function checkEquationsList(
  val: unknown,
  path: string,
  sliderIds: Set<string>,
  errors: string[]
) {
  if (val === undefined) return;
  if (!Array.isArray(val)) {
    errors.push(`${path}: must be an array`);
    return;
  }
  val.forEach((eq, i) => {
    const p = `${path}[${i}]`;
    if (!isRecord(eq)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    if (!isNonEmptyString(eq.latex)) {
      errors.push(`${p}.latex: must be a non-empty LaTeX string`);
    }
    if (eq.position !== undefined) {
      checkExprPair(eq.position, `${p}.position`, sliderIds, errors);
    }
    if (eq.isolate !== undefined && (!Array.isArray(eq.isolate) || !eq.isolate.every((s) => typeof s === "string"))) {
      errors.push(`${p}.isolate: must be an array of strings`);
    }
    if (eq.t2c !== undefined && !isRecord(eq.t2c)) {
      errors.push(`${p}.t2c: must be an object mapping token -> tone or hex color`);
    }
    if (eq.fontSize !== undefined && (!isFiniteNum(eq.fontSize) || eq.fontSize <= 0)) {
      errors.push(`${p}.fontSize: must be a positive number`);
    }
  });
}

function checkPlaneGeometry(
  obj: Record<string, unknown>,
  prefix: string,
  sliderIds: Set<string>,
  errors: string[]
) {
  if (obj.curves !== undefined) {
    if (!Array.isArray(obj.curves)) {
      errors.push(`${prefix}curves: must be an array`);
    } else {
      const curveVars = new Set(["x", ...sliderIds]);
      obj.curves.forEach((curve, i) => {
        const p = `${prefix}curves[${i}]`;
        if (!isRecord(curve)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        if (!isNonEmptyString(curve.expr)) {
          errors.push(`${p}.expr: must be a non-empty math expression string in x`);
        } else {
          const err = validateExprSyntax(curve.expr, curveVars);
          if (err) errors.push(`${p}.expr: ${err}`);
        }
        if (curve.range !== undefined) {
          checkRange2(curve.range, `${p}.range`, errors);
        }
        checkTone(curve.tone, `${p}.tone`, errors);
        if (curve.strokeWidth !== undefined && (!isFiniteNum(curve.strokeWidth) || curve.strokeWidth <= 0)) {
          errors.push(`${p}.strokeWidth: must be a positive number`);
        }
        if (curve.animate !== undefined && curve.animate !== "create") {
          errors.push(`${p}.animate: must be "create"`);
        }
        if (curve.label !== undefined && typeof curve.label !== "string") {
          errors.push(`${p}.label: must be a string`);
        }
      });
    }
  }

  if (obj.vectorField !== undefined) {
    const p = `${prefix}vectorField`;
    if (!isRecord(obj.vectorField)) {
      errors.push(`${p}: must be an object { fx, fy }`);
    } else {
      const vfVars = new Set(["x", "y", ...sliderIds]);
      if (!isNonEmptyString(obj.vectorField.fx)) {
        errors.push(`${p}.fx: must be a non-empty math expression string in x, y`);
      } else {
        const err = validateExprSyntax(obj.vectorField.fx, vfVars);
        if (err) errors.push(`${p}.fx: ${err}`);
      }
      if (!isNonEmptyString(obj.vectorField.fy)) {
        errors.push(`${p}.fy: must be a non-empty math expression string in x, y`);
      } else {
        const err = validateExprSyntax(obj.vectorField.fy, vfVars);
        if (err) errors.push(`${p}.fy: ${err}`);
      }
      checkTone(obj.vectorField.tone, `${p}.tone`, errors);
      if (obj.vectorField.step !== undefined && (!isFiniteNum(obj.vectorField.step) || obj.vectorField.step <= 0)) {
        errors.push(`${p}.step: must be a positive number`);
      }
      if (
        obj.vectorField.maxLength !== undefined &&
        (!isFiniteNum(obj.vectorField.maxLength) || obj.vectorField.maxLength <= 0)
      ) {
        errors.push(`${p}.maxLength: must be a positive number`);
      }
    }
  }

  if (obj.polygons !== undefined) {
    if (!Array.isArray(obj.polygons)) {
      errors.push(`${prefix}polygons: must be an array`);
    } else {
      obj.polygons.forEach((poly, i) => {
        const p = `${prefix}polygons[${i}]`;
        if (!isRecord(poly) || !Array.isArray(poly.points) || poly.points.length < 3) {
          errors.push(`${p}.points: must be an array of at least 3 [x, y] pairs`);
          return;
        }
        poly.points.forEach((pt, j) => checkExprPair(pt, `${p}.points[${j}]`, sliderIds, errors));
        checkTone(poly.tone, `${p}.tone`, errors);
      });
    }
  }

  for (const field of ["vectors", "segments"] as const) {
    const arr = obj[field];
    if (arr !== undefined) {
      if (!Array.isArray(arr)) {
        errors.push(`${prefix}${field}: must be an array`);
      } else {
        arr.forEach((seg, i) => {
          const p = `${prefix}${field}[${i}]`;
          if (!isRecord(seg)) {
            errors.push(`${p}: must be an object`);
            return;
          }
          checkExprPair(seg.from, `${p}.from`, sliderIds, errors);
          checkExprPair(seg.to, `${p}.to`, sliderIds, errors);
          checkTone(seg.tone, `${p}.tone`, errors);
        });
      }
    }
  }

  if (obj.points !== undefined) {
    if (!Array.isArray(obj.points)) {
      errors.push(`${prefix}points: must be an array`);
    } else {
      obj.points.forEach((pt, i) => {
        const p = `${prefix}points[${i}]`;
        if (!isRecord(pt)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        checkExprPair([pt.x, pt.y], p, sliderIds, errors);
        checkTone(pt.tone, `${p}.tone`, errors);
        if (pt.glow !== undefined && typeof pt.glow !== "boolean") {
          errors.push(`${p}.glow: must be a boolean`);
        }
      });
    }
  }

  if (obj.labels !== undefined) {
    if (!Array.isArray(obj.labels)) {
      errors.push(`${prefix}labels: must be an array`);
    } else {
      obj.labels.forEach((lbl, i) => {
        const p = `${prefix}labels[${i}]`;
        if (!isRecord(lbl)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        checkExprPair([lbl.x, lbl.y], p, sliderIds, errors);
        if (!isNonEmptyString(lbl.text)) errors.push(`${p}.text: must be a non-empty string`);
        checkTone(lbl.tone, `${p}.tone`, errors);
      });
    }
  }
}

function checkPlotSeries(val: unknown, path: string, errors: string[]) {
  if (!Array.isArray(val) || val.length === 0) {
    errors.push(`${path}: must be a non-empty array of series`);
    return;
  }
  val.forEach((s, i) => {
    const p = `${path}[${i}]`;
    if (!isRecord(s)) {
      errors.push(`${p}: must be an object`);
      return;
    }
    if (!isNonEmptyString(s.name)) errors.push(`${p}.name: must be a non-empty string`);
    checkTone(s.tone, `${p}.tone`, errors);
    if (!Array.isArray(s.data) || s.data.length === 0) {
      errors.push(`${p}.data: must be a non-empty array of { x, y } points`);
    } else {
      s.data.forEach((pt, j) => {
        if (!isRecord(pt)) {
          errors.push(`${p}.data[${j}]: must be an object`);
          return;
        }
        if (typeof pt.x !== "string" && !isFiniteNum(pt.x)) {
          errors.push(`${p}.data[${j}].x: must be a number or string`);
        }
        if (!isFiniteNum(pt.y)) {
          errors.push(`${p}.data[${j}].y: must be a finite number`);
        }
      });
    }
  });
}

/** Validates any parsed JSON value as a `WidgetSpec`, returning clear LLM-friendly repair messages. */
export function validateWidgetSpec(input: unknown): ValidationResult {
  const errors: string[] = [];
  if (!isRecord(input)) {
    return { ok: false, errors: ["Spec root must be a JSON object"] };
  }

  const kind = input.kind;
  if (
    kind !== "tree" &&
    kind !== "graph" &&
    kind !== "plane" &&
    kind !== "trace" &&
    kind !== "plot" &&
    kind !== "surface3d" &&
    kind !== "equation" &&
    kind !== "manim"
  ) {
    return {
      ok: false,
      errors: [
        'kind: must be one of "tree", "graph", "plane", "trace", "plot", "surface3d", "equation", or "manim"',
      ],
    };
  }

  if (!isNonEmptyString(input.title)) {
    errors.push("title: must be a non-empty string");
  }
  if (input.subtitle !== undefined && typeof input.subtitle !== "string") {
    errors.push("subtitle: must be a string");
  }
  if (input.caption !== undefined && typeof input.caption !== "string") {
    errors.push("caption: must be a string");
  }

  if (kind === "tree") {
    if (
      input.orientation !== undefined &&
      input.orientation !== "vertical" &&
      input.orientation !== "horizontal"
    ) {
      errors.push('orientation: must be "vertical" or "horizontal"');
    }
    if (!input.root && !input.tabs) {
      errors.push("tree spec must provide either root or tabs");
    }
    if (input.root !== undefined) {
      checkTreeNode(input.root, "root", errors);
    }
    if (input.tabs !== undefined) {
      if (!Array.isArray(input.tabs) || input.tabs.length === 0) {
        errors.push("tabs: must be a non-empty array");
      } else {
        input.tabs.forEach((tab, i) => {
          const p = `tabs[${i}]`;
          if (!isRecord(tab)) {
            errors.push(`${p}: must be an object`);
            return;
          }
          if (!isNonEmptyString(tab.id)) errors.push(`${p}.id: must be a non-empty string`);
          if (!isNonEmptyString(tab.label)) errors.push(`${p}.label: must be a non-empty string`);
          checkTreeNode(tab.root, `${p}.root`, errors);
          checkProperties(tab.properties, `${p}.properties`, errors);
        });
      }
    }
    checkProperties(input.properties, "properties", errors);
  } else if (kind === "graph") {
    if (
      input.direction !== undefined &&
      !["LR", "TB", "RIGHT", "DOWN"].includes(String(input.direction))
    ) {
      errors.push('direction: must be one of "LR", "TB", "RIGHT", or "DOWN"');
    }
    if (input.tabs !== undefined) {
      if (!Array.isArray(input.tabs) || input.tabs.length === 0) {
        errors.push("tabs: must be a non-empty array");
      } else {
        input.tabs.forEach((tab, i) => {
          const p = `tabs[${i}]`;
          if (!isRecord(tab)) {
            errors.push(`${p}: must be an object`);
            return;
          }
          if (!isNonEmptyString(tab.id)) errors.push(`${p}.id: must be a non-empty string`);
          if (!isNonEmptyString(tab.label)) errors.push(`${p}.label: must be a non-empty string`);
          checkGraphNodesAndEdges(tab.nodes, tab.edges, p, errors);
          checkProperties(tab.properties, `${p}.properties`, errors);
        });
      }
    } else {
      checkGraphNodesAndEdges(input.nodes, input.edges, "graph", errors);
    }
    checkProperties(input.properties, "properties", errors);
  } else if (kind === "plane") {
    if (!isRecord(input.viewBox)) {
      errors.push("viewBox: must be an object { x: [min, max], y: [min, max] }");
    } else {
      for (const axis of ["x", "y"] as const) {
        const range = input.viewBox[axis];
        if (
          !Array.isArray(range) ||
          range.length !== 2 ||
          !isFiniteNum(range[0]) ||
          !isFiniteNum(range[1]) ||
          range[0] >= range[1]
        ) {
          errors.push(`viewBox.${axis}: must be [min, max] with min < max`);
        }
      }
    }

    const sliderIds = checkSliders(input.sliders, errors);

    checkPlaneGeometry(input, "", sliderIds, errors);

    if (input.splitLine !== undefined) {
      if (!isRecord(input.splitLine) || !isNonEmptyString(input.splitLine.sliderId)) {
        errors.push("splitLine.sliderId: must reference a slider id");
      } else if (!sliderIds.has(input.splitLine.sliderId)) {
        errors.push(`splitLine.sliderId: unknown slider "${input.splitLine.sliderId}"`);
      }
    }

    if (input.partition !== undefined) {
      if (!isRecord(input.partition)) {
        errors.push("partition: must be an object");
      } else {
        if (!isNonEmptyString(input.partition.sliderId) || !sliderIds.has(input.partition.sliderId)) {
          errors.push("partition.sliderId: must reference a defined slider id");
        }
        if (!Array.isArray(input.partition.items) || input.partition.items.length === 0) {
          errors.push("partition.items: must be a non-empty array of polygons");
        } else {
          input.partition.items.forEach((item, i) => {
            if (!isRecord(item) || !Array.isArray(item.points) || item.points.length < 3) {
              errors.push(`partition.items[${i}].points: must have at least 3 [x, y] vertices`);
            }
          });
        }
      }
    }

    if (input.sideTree !== undefined) {
      checkTreeNode(input.sideTree, "sideTree", errors);
    }

    for (const modeField of ["modes", "tabs"] as const) {
      const modeList = input[modeField];
      if (modeList !== undefined) {
        if (!Array.isArray(modeList) || modeList.length === 0) {
          errors.push(`${modeField}: must be a non-empty array`);
        } else {
          modeList.forEach((m, i) => {
            const p = `${modeField}[${i}]`;
            if (!isRecord(m)) {
              errors.push(`${p}: must be an object`);
              return;
            }
            if (!isNonEmptyString(m.id)) errors.push(`${p}.id: must be a non-empty string`);
            if (!isNonEmptyString(m.label)) errors.push(`${p}.label: must be a non-empty string`);
            checkPlaneGeometry(m, `${p}.`, sliderIds, errors);
            checkProperties(m.properties, `${p}.properties`, errors);
            if (m.sideTree !== undefined) checkTreeNode(m.sideTree, `${p}.sideTree`, errors);
          });
        }
      }
    }
    checkProperties(input.properties, "properties", errors);
  } else if (kind === "trace") {
    if (!Array.isArray(input.code) || input.code.length === 0) {
      errors.push("code: must be a non-empty array of code lines");
    } else if (!input.code.every((l) => typeof l === "string")) {
      errors.push("code: every line must be a string");
    }
    const lineCount = Array.isArray(input.code) ? input.code.length : 0;
    if (!Array.isArray(input.steps) || input.steps.length === 0) {
      errors.push("steps: must be a non-empty array of execution steps");
    } else {
      input.steps.forEach((st, i) => {
        const p = `steps[${i}]`;
        if (!isRecord(st)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        if (
          !isFiniteNum(st.line) ||
          !Number.isInteger(st.line) ||
          st.line < 1 ||
          (lineCount > 0 && st.line > lineCount)
        ) {
          errors.push(`${p}.line: must be an integer between 1 and ${lineCount}`);
        }
        checkProperties(st.state, `${p}.state`, errors);
      });
    }
  } else if (kind === "plot") {
    if (!["line", "bar", "dot", "area"].includes(String(input.mark))) {
      errors.push('mark: must be one of "line", "bar", "dot", or "area"');
    }
    if (input.tabs !== undefined) {
      if (!Array.isArray(input.tabs) || input.tabs.length === 0) {
        errors.push("tabs: must be a non-empty array");
      } else {
        input.tabs.forEach((tab, i) => {
          const p = `tabs[${i}]`;
          if (!isRecord(tab)) {
            errors.push(`${p}: must be an object`);
            return;
          }
          if (!isNonEmptyString(tab.id)) errors.push(`${p}.id: must be a non-empty string`);
          if (!isNonEmptyString(tab.label)) errors.push(`${p}.label: must be a non-empty string`);
          checkPlotSeries(tab.series, `${p}.series`, errors);
          checkProperties(tab.properties, `${p}.properties`, errors);
        });
      }
    } else {
      checkPlotSeries(input.series, "series", errors);
    }
    checkProperties(input.properties, "properties", errors);
  } else if (kind === "surface3d") {
    const sliderIds = checkSliders(input.sliders, errors);
    checkSurfaceConfig(input, "", sliderIds, errors);
    if (input.axes !== undefined && typeof input.axes !== "boolean") {
      errors.push("axes: must be a boolean");
    }
    checkCamera(input.camera, "camera", errors);
    checkPoints3D(input.points3d, "points3d", sliderIds, errors);
    checkVectors3D(input.vectors3d, "vectors3d", sliderIds, errors);
    checkProperties(input.properties, "properties", errors);
  } else if (kind === "equation") {
    if (!Array.isArray(input.steps) || input.steps.length === 0) {
      errors.push("steps: must be a non-empty array of equation steps");
    } else {
      input.steps.forEach((step, i) => {
        const p = `steps[${i}]`;
        if (!isRecord(step)) {
          errors.push(`${p}: must be an object`);
          return;
        }
        if (!isNonEmptyString(step.latex)) {
          errors.push(`${p}.latex: must be a non-empty LaTeX string`);
        }
        if (step.label !== undefined && typeof step.label !== "string") {
          errors.push(`${p}.label: must be a string`);
        }
        if (step.caption !== undefined && typeof step.caption !== "string") {
          errors.push(`${p}.caption: must be a string`);
        }
        if (step.flash !== undefined && typeof step.flash !== "string") {
          errors.push(`${p}.flash: must be a string`);
        }
        if (
          step.isolate !== undefined &&
          (!Array.isArray(step.isolate) || !step.isolate.every((s) => typeof s === "string"))
        ) {
          errors.push(`${p}.isolate: must be an array of strings`);
        }
        if (step.t2c !== undefined && !isRecord(step.t2c)) {
          errors.push(`${p}.t2c: must be an object mapping token -> tone or hex color`);
        }
        if (step.keyMap !== undefined && !isRecord(step.keyMap)) {
          errors.push(`${p}.keyMap: must be an object mapping sourceToken -> targetToken`);
        }
        checkProperties(step.properties, `${p}.properties`, errors);
      });
    }
    if (input.fontSize !== undefined && (!isFiniteNum(input.fontSize) || input.fontSize <= 0)) {
      errors.push("fontSize: must be a positive number");
    }
    checkProperties(input.properties, "properties", errors);
  } else if (kind === "manim") {
    if (input.mode !== undefined && input.mode !== "2d" && input.mode !== "3d") {
      errors.push('mode: must be "2d" or "3d"');
    }
    if (input.animate !== undefined && input.animate !== "create" && input.animate !== "none") {
      errors.push('animate: must be "create" or "none"');
    }
    if (input.axes !== undefined && typeof input.axes !== "boolean") {
      if (!isRecord(input.axes)) {
        errors.push("axes: must be a boolean or { xRange?, yRange?, zRange? }");
      } else {
        if (input.axes.xRange !== undefined) checkAxisRange(input.axes.xRange, "axes.xRange", errors);
        if (input.axes.yRange !== undefined) checkAxisRange(input.axes.yRange, "axes.yRange", errors);
        if (input.axes.zRange !== undefined) checkAxisRange(input.axes.zRange, "axes.zRange", errors);
      }
    }
    const sliderIds = checkSliders(input.sliders, errors);
    checkCamera(input.camera, "camera", errors);
    checkPlaneGeometry(input, "", sliderIds, errors);
    if (input.surfaces !== undefined) {
      if (!Array.isArray(input.surfaces)) {
        errors.push("surfaces: must be an array");
      } else {
        input.surfaces.forEach((surf, i) => {
          if (!isRecord(surf)) {
            errors.push(`surfaces[${i}]: must be an object`);
            return;
          }
          checkSurfaceConfig(surf, `surfaces[${i}].`, sliderIds, errors);
        });
      }
    }
    checkPoints3D(input.points3d, "points3d", sliderIds, errors);
    checkVectors3D(input.vectors3d, "vectors3d", sliderIds, errors);
    checkEquationsList(input.equations, "equations", sliderIds, errors);
    if (input.tabs !== undefined) {
      if (!Array.isArray(input.tabs) || input.tabs.length === 0) {
        errors.push("tabs: must be a non-empty array");
      } else {
        input.tabs.forEach((tab, i) => {
          const p = `tabs[${i}]`;
          if (!isRecord(tab)) {
            errors.push(`${p}: must be an object`);
            return;
          }
          if (!isNonEmptyString(tab.id)) errors.push(`${p}.id: must be a non-empty string`);
          if (!isNonEmptyString(tab.label)) errors.push(`${p}.label: must be a non-empty string`);
          checkPlaneGeometry(tab, `${p}.`, sliderIds, errors);
          if (tab.surfaces !== undefined) {
            if (!Array.isArray(tab.surfaces)) {
              errors.push(`${p}.surfaces: must be an array`);
            } else {
              tab.surfaces.forEach((surf, j) => {
                if (!isRecord(surf)) {
                  errors.push(`${p}.surfaces[${j}]: must be an object`);
                  return;
                }
                checkSurfaceConfig(surf, `${p}.surfaces[${j}].`, sliderIds, errors);
              });
            }
          }
          checkPoints3D(tab.points3d, `${p}.points3d`, sliderIds, errors);
          checkVectors3D(tab.vectors3d, `${p}.vectors3d`, sliderIds, errors);
          checkEquationsList(tab.equations, `${p}.equations`, sliderIds, errors);
          checkProperties(tab.properties, `${p}.properties`, errors);
        });
      }
    }
    checkProperties(input.properties, "properties", errors);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, spec: input as unknown as WidgetSpec };
}
