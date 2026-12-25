// Pure validation and normalization for Etudim declarative widget configs inside Course v2 blocks.

export const ETUDIM_SPEC_KINDS: ReadonlySet<string> = new Set([
  "tree",
  "graph",
  "plane",
  "trace",
  "plot",
  "surface3d",
  "equation",
  "manim",
]);

export function isEtudimSpecKind(kind: string): boolean {
  return ETUDIM_SPEC_KINDS.has(kind);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export type ResolvedEtudimConfig =
  | { ok: true; kind: string; spec: Record<string, unknown>; height?: number }
  | { ok: false; reason: "missing-spec" | "missing-kind" | "unsupported-kind"; kind?: string };

const MIN_FRAME_HEIGHT = 120;
const MAX_FRAME_HEIGHT = 1800;

/**
 * Extracts and validates `block.config?.spec` for `widget: "etudim"`.
 * Leaves frame `height` undefined unless explicitly specified on `config.height` / `config.frameHeight`
 * so `HtmlFrame` auto-sizes responsively without clipping controls or captions.
 */
export function resolveEtudimConfig(config?: Record<string, unknown>): ResolvedEtudimConfig {
  if (!isPlainRecord(config) || !isPlainRecord(config.spec)) {
    return { ok: false, reason: "missing-spec" };
  }
  const rawSpec = config.spec;
  const rawKind = typeof rawSpec.kind === "string" ? rawSpec.kind.trim() : "";
  if (!rawKind) {
    return { ok: false, reason: "missing-kind" };
  }
  if (!isEtudimSpecKind(rawKind)) {
    return { ok: false, reason: "unsupported-kind", kind: rawKind };
  }
  const spec = rawKind === rawSpec.kind ? rawSpec : { ...rawSpec, kind: rawKind };
  const explicitHeight =
    typeof config.frameHeight === "number" && Number.isFinite(config.frameHeight) && config.frameHeight > 0
      ? config.frameHeight
      : typeof config.height === "number" && Number.isFinite(config.height) && config.height > 0
        ? config.height
        : undefined;
  const height =
    explicitHeight !== undefined
      ? Math.max(MIN_FRAME_HEIGHT, Math.min(MAX_FRAME_HEIGHT, Math.round(explicitHeight)))
      : undefined;

  return { ok: true, kind: rawKind, spec, height };
}
