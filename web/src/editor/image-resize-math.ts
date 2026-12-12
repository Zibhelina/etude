// Pure geometry and Markdown syntax helpers for image resizing in native pages and .md files.

export type ImageAlign = "left" | "center" | "right";
export type ImageResizeEdge = "left" | "right" | "corner-br" | "corner-bl";

export const IMAGE_MIN_WIDTH = 80;
export const IMAGE_WIDTH_PRESETS = [25, 50, 75, 100] as const;

const SNAP_RADIUS_PX = 6;

export function normalizeImageAlign(v: unknown): ImageAlign | null {
  return v === "center" || v === "right" ? v : null;
}

export function normalizeImageWidth(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export interface ResizeInput {
  edge: ImageResizeEdge;
  align: ImageAlign;
  startWidth: number;
  startHeight: number;
  /** Pointer deltas already divided by cssZoom. */
  dx: number;
  dy: number;
  columnWidth: number;
  naturalWidth?: number | null;
  snap?: boolean;
}

export interface ResizeResult {
  width: number;
  percent: number;
  snappedTo: "25%" | "50%" | "75%" | "100%" | "natural" | null;
}

/** Compute the new aspect-locked pixel width during a pointer drag on a side or corner handle. */
export function computeResizedWidth(input: ResizeInput): ResizeResult {
  const { edge, align, startWidth, startHeight, dx, dy, naturalWidth = null, snap = true } = input;
  const col = Math.max(IMAGE_MIN_WIDTH, input.columnWidth);
  const w0 = Math.max(1, startWidth);
  const h0 = Math.max(1, startHeight);

  let raw: number;
  if (edge === "left" || edge === "right") {
    const signed = edge === "right" ? dx : -dx;
    raw = w0 + (align === "center" ? signed * 2 : signed);
  } else {
    const hx = (edge === "corner-br" ? dx : -dx) * (align === "center" ? 2 : 1);
    const sx = (w0 + hx) / w0;
    const sy = (h0 + dy) / h0;
    const scale = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
    raw = w0 * scale;
  }

  const clamped = Math.max(IMAGE_MIN_WIDTH, Math.min(col, raw));
  let width = clamped;
  let snappedTo: ResizeResult["snappedTo"] = null;

  if (snap) {
    const targets: { px: number; label: NonNullable<ResizeResult["snappedTo"]> }[] = [
      { px: col * 0.25, label: "25%" },
      { px: col * 0.5, label: "50%" },
      { px: col * 0.75, label: "75%" },
      { px: col, label: "100%" },
    ];
    if (naturalWidth && naturalWidth >= IMAGE_MIN_WIDTH && naturalWidth <= col) {
      targets.push({ px: naturalWidth, label: "natural" });
    }
    let bestDist = SNAP_RADIUS_PX + 0.001;
    for (const target of targets) {
      const dist = Math.abs(clamped - target.px);
      if (dist < bestDist) {
        bestDist = dist;
        width = target.px;
        snappedTo = target.label;
      }
    }
  }

  const rounded = Math.max(IMAGE_MIN_WIDTH, Math.min(Math.round(col), Math.round(width)));
  return {
    width: rounded,
    percent: Math.max(1, Math.min(100, Math.round((rounded / col) * 100))),
    snappedTo,
  };
}

/** Pixel width to persist for a quick-bar percentage preset (returns null for 100% when the image naturally fills the column). */
export function presetWidthPx(percent: number, columnWidth: number, naturalWidth: number | null): number | null {
  const col = Math.max(IMAGE_MIN_WIDTH, columnWidth);
  if (percent >= 100) {
    if (naturalWidth == null || naturalWidth >= col - 4) return null;
    return Math.round(col);
  }
  return Math.max(IMAGE_MIN_WIDTH, Math.min(Math.round(col), Math.round(col * (percent / 100))));
}

/** Rewrite an Obsidian wiki image embed (![[img.png|300]]) or standard Markdown image (![alt|300](url)) with a new width, or clear width when null. */
export function setMarkdownImageWidth(raw: string, width: number | null): string {
  const w = width != null && Number.isFinite(width) && width > 0 ? String(Math.round(width)) : null;

  const wiki = /^!\[\[([\s\S]+)\]\]$/.exec(raw);
  if (wiki) {
    const parts = wiki[1].split("|");
    if (parts.length > 1 && /^\s*\d+(?:x\d+)?\s*$/.test(parts[parts.length - 1])) {
      parts.pop();
    }
    if (w) parts.push(w);
    return `![[${parts.join("|")}]]`;
  }

  const md = /^!\[([^\]]*)\](\([\s\S]*\))$/.exec(raw);
  if (md) {
    const baseAlt = md[1].replace(/\|\s*\d+(?:x\d+)?\s*$/, "");
    return w ? `![${baseAlt}|${w}]${md[2]}` : `![${baseAlt}]${md[2]}`;
  }

  return raw;
}

/** Parse trailing Obsidian-style |width (or |WxH) out of a Markdown image alt string. */
export function parseMarkdownAltWidth(alt: string): { alt: string; width: number | null } {
  const m = /^(.*?)\|\s*(\d+)(?:x\d+)?\s*$/.exec(alt);
  if (!m) return { alt, width: null };
  const n = parseInt(m[2], 10);
  return { alt: m[1].trim(), width: Number.isFinite(n) && n > 0 ? n : null };
}
