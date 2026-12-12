// Pure geometry, column-sharing, and Markdown syntax helpers for image resizing in native pages and .md files.

export type ImageAlign = "left" | "center" | "right";
export type ImageResizeEdge = "left" | "right" | "bottom" | "corner-br" | "corner-bl";

export const IMAGE_MIN_WIDTH = 80;
export const IMAGE_MIN_HEIGHT = 48;
export const IMAGE_LOCKED_MIN_HEIGHT = 20;
export const IMAGE_MAX_HEIGHT = 2000;
export const COLUMN_MIN_WIDTH = IMAGE_MIN_WIDTH;
export const IMAGE_WIDTH_PRESETS = [25, 50, 75, 100] as const;

const SNAP_RADIUS_PX = 6;
const ASPECT_MATCH_PX = 2;
const EQUAL_WEIGHT_EPS = 0.002;

export function normalizeImageAlign(v: unknown): ImageAlign | null {
  return v === "center" || v === "right" ? v : null;
}

export function normalizeImageWidth(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(n);
}

export function normalizeImageHeight(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.round(Math.min(IMAGE_MAX_HEIGHT, n));
}

export function normalizeImageCropPos(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0 || n > 100) return null;
  const rounded = Math.round(n * 10) / 10;
  return Math.abs(rounded - 50) < 0.05 ? null : rounded;
}

export interface CropPanInput {
  startX: number;
  startY: number;
  /** Pointer deltas already divided by cssZoom. */
  dx: number;
  dy: number;
  frameWidth: number;
  frameHeight: number;
  naturalWidth: number;
  naturalHeight: number;
  snap?: boolean;
}

export interface CropPanResult {
  cropX: number;
  cropY: number;
  persistX: number | null;
  persistY: number | null;
  canPanX: boolean;
  canPanY: boolean;
}

const PAN_CENTER_SNAP_PX = 4;

/** Compute 1:1 object-position percentages when dragging a cropped (object-fit: cover) image inside its frame. */
export function computeCropPan(input: CropPanInput): CropPanResult {
  const { startX, startY, dx, dy, frameWidth, frameHeight, naturalWidth, naturalHeight, snap = true } = input;
  if (frameWidth <= 0 || frameHeight <= 0 || naturalWidth <= 0 || naturalHeight <= 0) {
    const cx = Math.max(0, Math.min(100, Math.round(startX * 10) / 10));
    const cy = Math.max(0, Math.min(100, Math.round(startY * 10) / 10));
    return { cropX: cx, cropY: cy, persistX: normalizeImageCropPos(cx), persistY: normalizeImageCropPos(cy), canPanX: false, canPanY: false };
  }

  const scale = Math.max(frameWidth / naturalWidth, frameHeight / naturalHeight);
  const slackX = Math.max(0, naturalWidth * scale - frameWidth);
  const slackY = Math.max(0, naturalHeight * scale - frameHeight);
  const canPanX = slackX > 1;
  const canPanY = slackY > 1;

  const panAxis = (start: number, delta: number, slack: number, canPan: boolean): number => {
    if (!canPan) return 50;
    let next = Math.max(0, Math.min(100, start - (delta / slack) * 100));
    if (snap && Math.abs(((next - 50) / 100) * slack) <= PAN_CENTER_SNAP_PX) {
      next = 50;
    }
    return Math.round(next * 10) / 10;
  };

  const cropX = panAxis(startX, dx, slackX, canPanX);
  const cropY = panAxis(startY, dy, slackY, canPanY);
  return {
    cropX,
    cropY,
    persistX: canPanX ? normalizeImageCropPos(cropX) : null,
    persistY: canPanY ? normalizeImageCropPos(cropY) : null,
    canPanX,
    canPanY,
  };
}

export function normalizeColumnWidth(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  if (!Number.isFinite(n) || n < 0.05 || n > 4) return null;
  return Math.round(n * 10000) / 10000;
}

/** Convert pixel widths of columns in a row into relative flex weights whose average is 1 (null when all equal). */
export function columnWeightsFromWidths(widths: number[]): (number | null)[] {
  const n = widths.length;
  if (n < 2) return widths.map(() => null);
  const sum = widths.reduce((a, b) => a + b, 0);
  if (sum <= 0) return widths.map(() => null);
  const raw = widths.map((w) => Math.max(0.05, Math.round(((w / sum) * n) * 10000) / 10000));
  if (raw.every((w) => Math.abs(w - 1) <= EQUAL_WEIGHT_EPS)) return raw.map(() => null);
  return raw;
}

/** Re-normalize a row's column weights (e.g. after removing a column) so their average stays 1 (null when all equal). */
export function normalizeRowColumnWeights(weights: (number | null | undefined)[]): (number | null)[] {
  const n = weights.length;
  if (n < 2) return weights.map(() => null);
  const vals = weights.map((w) => normalizeColumnWidth(w) ?? 1);
  return columnWeightsFromWidths(vals);
}

export interface ColumnResizeInput {
  colWidths: number[];
  colIndex: number;
  targetWidth: number;
  direction: "left" | "right";
  minColWidth?: number;
  /** Minimum width of the resized content block (defaults to IMAGE_MIN_WIDTH). */
  minContentWidth?: number;
  /**
   * When true, the dragged handle sits directly on the column boundary facing `direction`
   * (e.g. left handle of a left-aligned image in colIndex > 0, or right handle of a right-aligned
   * image in colIndex < n - 1). Every pixel of change shifts that boundary 1:1 with the pointer
   * so the opposite edge of the image stays completely stationary.
   */
  dividerTrack?: boolean;
  /** Starting image width before drag began (used with `dividerTrack` and smooth restore). */
  startWidth?: number;
  /** Allow restoring an expanded column back toward equal share when shrinking a full-width image. */
  allowRestoreOnShrink?: boolean;
}

export interface ColumnResizeResult {
  colWidths: number[];
  changed: boolean;
  effectiveColumnWidth: number;
  imageWidth: number;
}

/** Compute updated column widths when an image in `colIndex` wants `targetWidth`.
 * Always borrows from or returns space ONLY to columns on `direction`'s side so dragging one
 * handle never moves the opposite edge of the image. In `dividerTrack` mode, moving the handle
 * on a column boundary shifts that divider 1:1 in both directions (keeping the far edge fixed). */
export function computeColumnResize(input: ColumnResizeInput): ColumnResizeResult {
  const {
    colWidths,
    colIndex,
    targetWidth,
    direction,
    dividerTrack = false,
    startWidth,
    allowRestoreOnShrink = true,
  } = input;
  const n = colWidths.length;
  const minW = Math.max(1, input.minColWidth ?? COLUMN_MIN_WIDTH);
  const minContentRaw = Math.max(1, input.minContentWidth ?? IMAGE_MIN_WIDTH);
  if (n < 2 || colIndex < 0 || colIndex >= n) {
    const col = Math.max(minW, colWidths[colIndex] ?? minW);
    const minContent = Math.min(col, minContentRaw);
    const w = Math.max(minContent, Math.min(col, targetWidth));
    return { colWidths: colWidths.slice(), changed: false, effectiveColumnWidth: col, imageWidth: w };
  }

  const next = colWidths.slice();
  const usable = next.reduce((a, b) => a + b, 0);
  const equal = usable / n;
  const curCol = next[colIndex];
  const minContent = Math.min(curCol, minContentRaw);

  // Strictly same-side neighbors only: a left drag never touches right columns and vice versa.
  const sideNeighbors: number[] = [];
  if (direction === "left") {
    for (let i = colIndex - 1; i >= 0; i--) sideNeighbors.push(i);
  } else {
    for (let i = colIndex + 1; i < n; i++) sideNeighbors.push(i);
  }

  if (sideNeighbors.length === 0) {
    const w = dividerTrack
      ? Math.max(minContent, Math.min(curCol, startWidth ?? curCol))
      : Math.max(minContent, Math.min(curCol, targetWidth));
    return { colWidths: next, changed: false, effectiveColumnWidth: curCol, imageWidth: w };
  }

  if (dividerTrack) {
    const w0 = Math.max(minContent, Math.min(curCol, startWidth ?? curCol));
    const delta = targetWidth - w0;
    if (delta > 0.5) {
      let need = delta;
      let gained = 0;
      for (const k of sideNeighbors) {
        if (need <= 0.001) break;
        const spare = Math.max(0, next[k] - minW);
        const take = Math.min(spare, need);
        if (take > 0) {
          next[k] -= take;
          need -= take;
          gained += take;
        }
      }
      next[colIndex] = curCol + gained;
      return {
        colWidths: next,
        changed: gained > 0.5,
        effectiveColumnWidth: next[colIndex],
        imageWidth: Math.max(minContent, Math.min(next[colIndex], w0 + gained)),
      };
    }
    if (delta < -0.5) {
      const maxShrink = Math.max(0, Math.min(w0 - minContent, curCol - Math.max(minW, minContent)));
      const giveTotal = Math.min(maxShrink, -delta);
      if (giveTotal > 0.5) {
        next[colIndex] = curCol - giveTotal;
        let give = giveTotal;
        for (const k of sideNeighbors) {
          if (give <= 0.001) break;
          const deficit = Math.max(0, equal - next[k]);
          const add = Math.min(deficit, give);
          if (add > 0) {
            next[k] += add;
            give -= add;
          }
        }
        if (give > 0.001) {
          next[sideNeighbors[0]] += give;
        }
        return {
          colWidths: next,
          changed: true,
          effectiveColumnWidth: next[colIndex],
          imageWidth: Math.max(minContent, w0 - giveTotal),
        };
      }
    }
    return {
      colWidths: next,
      changed: false,
      effectiveColumnWidth: curCol,
      imageWidth: w0,
    };
  }

  const sideSpare = sideNeighbors.reduce((s, k) => s + Math.max(0, next[k] - minW), 0);
  const maxCol = curCol + sideSpare;

  if (targetWidth > curCol + 0.5) {
    const wantCol = Math.min(maxCol, targetWidth);
    let need = wantCol - curCol;
    let gained = 0;
    for (const k of sideNeighbors) {
      if (need <= 0.001) break;
      const spare = Math.max(0, next[k] - minW);
      const take = Math.min(spare, need);
      if (take > 0) {
        next[k] -= take;
        need -= take;
        gained += take;
      }
    }
    next[colIndex] = curCol + gained;
    const changed = gained > 0.5;
    return {
      colWidths: next,
      changed,
      effectiveColumnWidth: next[colIndex],
      imageWidth: Math.min(next[colIndex], Math.max(minContent, wantCol)),
    };
  }

  const fillsColBefore = startWidth == null || startWidth >= curCol - 2;
  if (allowRestoreOnShrink && fillsColBefore && targetWidth < curCol - 0.5 && curCol > equal + 0.5) {
    const floorCol = Math.max(Math.max(minW, minContent), Math.min(curCol, equal));
    const nextMyCol = Math.max(floorCol, targetWidth);
    let give = curCol - nextMyCol;
    if (give > 0.5) {
      next[colIndex] = nextMyCol;
      // First restore compressed same-side neighbors (those currently below equal share), closest first.
      for (const k of sideNeighbors) {
        if (give <= 0.001) break;
        const deficit = Math.max(0, equal - next[k]);
        const add = Math.min(deficit, give);
        if (add > 0) {
          next[k] += add;
          give -= add;
        }
      }
      if (give > 0.001) {
        next[sideNeighbors[0]] += give;
      }
      return {
        colWidths: next,
        changed: true,
        effectiveColumnWidth: next[colIndex],
        imageWidth: Math.max(minContent, Math.min(next[colIndex], targetWidth)),
      };
    }
  }

  return {
    colWidths: next,
    changed: false,
    effectiveColumnWidth: curCol,
    imageWidth: Math.max(minContent, Math.min(curCol, targetWidth)),
  };
}

/** Resize the pair of adjacent columns `(dividerIndex, dividerIndex + 1)` by pointer delta `dx`. */
export function computeDividerResize(
  colWidths: number[],
  dividerIndex: number,
  dx: number,
  snap = true,
  minColWidth = COLUMN_MIN_WIDTH,
): number[] {
  const n = colWidths.length;
  if (n < 2 || dividerIndex < 0 || dividerIndex >= n - 1) return colWidths.slice();
  const next = colWidths.slice();
  const a = next[dividerIndex];
  const b = next[dividerIndex + 1];
  const pair = a + b;
  const minW = Math.min(minColWidth, pair / 2);
  let nextA = Math.max(minW, Math.min(pair - minW, a + dx));
  if (snap) {
    const usable = colWidths.reduce((s, w) => s + w, 0);
    const equal = usable / n;
    const targets = [pair / 2, equal];
    for (const target of targets) {
      if (target >= minW && target <= pair - minW && Math.abs(nextA - target) <= SNAP_RADIUS_PX) {
        nextA = target;
        break;
      }
    }
  }
  next[dividerIndex] = nextA;
  next[dividerIndex + 1] = pair - nextA;
  return next;
}

export interface RowColumnsContext {
  widths: number[];
  index: number;
  /** Optional rendered widths of primary content (e.g. images) inside each column for flush snapping. */
  contentWidths?: (number | null)[];
}

export interface ImageResizeInput {
  edge: ImageResizeEdge;
  align: ImageAlign;
  startWidth: number;
  startHeight: number;
  /** True if the image already had an explicit saved height (cropped) before drag began. */
  hadCustomHeight?: boolean;
  /** Pointer deltas already divided by cssZoom. */
  dx: number;
  dy: number;
  columnWidth: number;
  rowColumns?: RowColumnsContext | null;
  naturalWidth?: number | null;
  naturalHeight?: number | null;
  /** Rendered heights of images in sibling columns for alignment snapping. */
  siblingHeights?: number[];
  /** True = Shift held (lock aspect ratio). False = unlocked width/height with crop. */
  lockAspect: boolean;
  snap?: boolean;
}

export interface ImageResizeResult {
  width: number;
  height: number;
  /** Height to persist in document attrs: null when uncropped, integer px when cropped. */
  persistHeight: number | null;
  percent: number;
  cropped: boolean;
  /** Updated column pixel widths if inside a columns row and widths changed, else null. */
  columnWidths: number[] | null;
  effectiveColumnWidth: number;
  snappedTo: string | null;
}

function snapValue(raw: number, min: number, max: number, targets: { px: number; label: string }[]): { value: number; snappedTo: string | null } {
  const clamped = Math.max(min, Math.min(max, raw));
  let best = clamped;
  let snappedTo: string | null = null;
  let bestDist = SNAP_RADIUS_PX + 0.001;
  for (const t of targets) {
    if (t.px < min - 0.5 || t.px > max + 0.5) continue;
    const d = Math.abs(clamped - t.px);
    if (d < bestDist) {
      bestDist = d;
      best = Math.max(min, Math.min(max, t.px));
      snappedTo = t.label;
    }
  }
  return { value: best, snappedTo };
}

function widthSnapTargets(
  col: number,
  minWidth: number,
  maxWidth: number,
  w0: number,
  naturalWidth: number | null,
  rowColumns: RowColumnsContext | null | undefined,
  direction: "left" | "right",
  dividerTrack: boolean,
  hasSideNeighbor: boolean,
  allowRestore: boolean,
): { px: number; label: string }[] {
  const targets: { px: number; label: string }[] = [];
  if (!dividerTrack) {
    targets.push(
      { px: col * 0.25, label: "25%" },
      { px: col * 0.5, label: "50%" },
      { px: col * 0.75, label: "75%" },
      { px: col, label: "100%" },
    );
  }
  if (naturalWidth && naturalWidth >= minWidth && naturalWidth <= maxWidth) {
    targets.push({ px: naturalWidth, label: "natural" });
  }
  if (hasSideNeighbor && rowColumns && rowColumns.widths.length >= 2) {
    const n = rowColumns.widths.length;
    const usable = rowColumns.widths.reduce((a, b) => a + b, 0);
    const equal = usable / n;
    const idx = rowColumns.index;
    const neighborIdx = direction === "left" ? idx - 1 : idx + 1;
    const neighborColW = rowColumns.widths[neighborIdx];
    const neighborContentW = rowColumns.contentWidths?.[neighborIdx];
    if (dividerTrack) {
      if (Math.abs(equal - col) > 2) {
        targets.push({ px: w0 + (equal - col), label: "equal" });
      }
      for (const frac of [0.5, 2 / 3, 0.75]) {
        const colTarget = usable * frac;
        if (Math.abs(colTarget - col) > SNAP_RADIUS_PX) {
          const px = w0 + (colTarget - col);
          if (px >= minWidth && px <= maxWidth) {
            targets.push({ px, label: `${Math.round(frac * 100)}%` });
          }
        }
      }
      if (neighborColW != null && neighborContentW != null && neighborContentW >= COLUMN_MIN_WIDTH && neighborContentW < neighborColW - 4) {
        const flush = w0 + (neighborColW - neighborContentW);
        if (flush <= maxWidth) targets.push({ px: flush, label: "fit" });
      }
    } else {
      if (allowRestore && Math.abs(equal - col) > 2) {
        targets.push({ px: equal, label: "equal" });
      }
      for (const frac of [0.5, 2 / 3, 0.75]) {
        const px = usable * frac;
        if (px > col + SNAP_RADIUS_PX && px <= maxWidth) {
          targets.push({ px, label: `${Math.round(frac * 100)}%` });
        }
      }
      // Snap cleanly where the immediate same-side donor column meets its content width (all empty gap absorbed, zero squeeze yet).
      if (neighborColW != null && neighborContentW != null && neighborContentW >= COLUMN_MIN_WIDTH && neighborContentW < neighborColW - 4) {
        const flush = col + (neighborColW - neighborContentW);
        if (flush <= maxWidth) targets.push({ px: flush, label: "fit" });
      }
    }
  }
  return targets;
}

function computeRawWidth(w0: number, signed: number, align: ImageAlign, col: number, canExpandIntoCol: boolean): number {
  if (align !== "center") return w0 + signed;
  const doubled = w0 + signed * 2;
  if (!canExpandIntoCol || doubled <= col) return doubled;
  // Smooth continuous transition from 2x centered inside column to 1x when expanding into a single neighbor side.
  const fillDelta = Math.max(0, (col - w0) / 2);
  return Math.max(w0, col) + (signed - fillDelta);
}

/** Unified image resize calculator supporting unlocked crop (default) and Shift aspect-lock, plus live column sharing. */
export function computeImageResize(input: ImageResizeInput): ImageResizeResult {
  const {
    edge,
    align,
    startWidth,
    startHeight,
    hadCustomHeight = false,
    dx,
    dy,
    rowColumns = null,
    naturalWidth = null,
    naturalHeight = null,
    siblingHeights = [],
    lockAspect,
    snap = true,
  } = input;

  const col = Math.max(IMAGE_MIN_WIDTH, input.columnWidth);
  const w0 = Math.max(1, startWidth);
  const h0 = Math.max(1, startHeight);
  const startAspect = w0 / h0;
  const natAspect = naturalWidth && naturalHeight && naturalWidth > 0 && naturalHeight > 0 ? naturalWidth / naturalHeight : null;

  const hasRow = Boolean(rowColumns && rowColumns.widths.length >= 2);
  const direction: "left" | "right" =
    edge === "left" || edge === "corner-bl" || (edge === "bottom" && align === "right")
      ? "left"
      : "right";
  const hasSideNeighbor = Boolean(
    hasRow &&
      rowColumns &&
      (direction === "left" ? rowColumns.index > 0 : rowColumns.index < rowColumns.widths.length - 1),
  );
  const isPinnedSide =
    (align === "left" && (edge === "left" || edge === "corner-bl")) ||
    (align === "right" && (edge === "right" || edge === "corner-br"));
  const dividerTrack = isPinnedSide && hasSideNeighbor;
  const isImmovablePinned = isPinnedSide && !hasSideNeighbor;

  let sideSpare = 0;
  if (hasSideNeighbor && rowColumns) {
    if (direction === "left") {
      for (let i = rowColumns.index - 1; i >= 0; i--) sideSpare += Math.max(0, rowColumns.widths[i] - COLUMN_MIN_WIDTH);
    } else {
      for (let i = rowColumns.index + 1; i < rowColumns.widths.length; i++) {
        sideSpare += Math.max(0, rowColumns.widths[i] - COLUMN_MIN_WIDTH);
      }
    }
  }

  const minWidth = isImmovablePinned
    ? Math.max(IMAGE_MIN_WIDTH, Math.round(w0))
    : dividerTrack
      ? Math.max(IMAGE_MIN_WIDTH, Math.round(w0 - Math.max(0, Math.min(w0 - IMAGE_MIN_WIDTH, col - COLUMN_MIN_WIDTH))))
      : IMAGE_MIN_WIDTH;
  const maxWidth = isImmovablePinned
    ? Math.max(IMAGE_MIN_WIDTH, Math.round(w0))
    : dividerTrack
      ? Math.max(w0, w0 + sideSpare)
      : Math.max(col, col + sideSpare);
  const allowRestore = align !== "center" && w0 >= col - 2;

  const finalizeWidth = (rawW: number) => {
    if (isImmovablePinned) {
      return {
        width: Math.max(IMAGE_MIN_WIDTH, Math.min(Math.round(col), Math.round(w0))),
        columnWidths: null,
        effectiveColumnWidth: col,
        snappedTo: null,
      };
    }
    const targets = snap
      ? widthSnapTargets(col, minWidth, maxWidth, w0, naturalWidth, rowColumns, direction, dividerTrack, hasSideNeighbor, allowRestore)
      : [];
    const snapped = snapValue(rawW, minWidth, maxWidth, targets);
    const width = Math.max(minWidth, Math.min(Math.round(maxWidth), Math.round(snapped.value)));
    if (hasSideNeighbor && rowColumns) {
      const colRes = computeColumnResize({
        colWidths: rowColumns.widths,
        colIndex: rowColumns.index,
        targetWidth: width,
        direction,
        dividerTrack,
        startWidth: w0,
        allowRestoreOnShrink: allowRestore,
      });
      return {
        width: Math.max(IMAGE_MIN_WIDTH, Math.round(colRes.imageWidth)),
        columnWidths: colRes.changed ? colRes.colWidths : null,
        effectiveColumnWidth: colRes.effectiveColumnWidth,
        snappedTo: snapped.snappedTo,
      };
    }
    return {
      width: Math.min(Math.round(col), width),
      columnWidths: null,
      effectiveColumnWidth: col,
      snappedTo: snapped.snappedTo,
    };
  };

  const finalizeHeight = (rawH: number, widthForNat: number) => {
    const targets: { px: number; label: string }[] = [];
    if (snap) {
      if (natAspect) targets.push({ px: widthForNat / natAspect, label: "natural" });
      for (const sh of siblingHeights) {
        if (Number.isFinite(sh) && sh >= IMAGE_MIN_HEIGHT && sh <= IMAGE_MAX_HEIGHT) {
          targets.push({ px: sh, label: "match" });
        }
      }
    }
    const snapped = snapValue(rawH, IMAGE_MIN_HEIGHT, IMAGE_MAX_HEIGHT, targets);
    return {
      height: Math.max(IMAGE_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(snapped.value))),
      snappedTo: snapped.snappedTo,
    };
  };

  const buildResult = (
    width: number,
    height: number,
    effectiveColumnWidth: number,
    columnWidths: number[] | null,
    snappedTo: string | null,
    forceUncropped = false,
  ): ImageResizeResult => {
    const matchesNatural = natAspect != null && Math.abs(height - width / natAspect) <= ASPECT_MATCH_PX;
    const uncropped = forceUncropped || matchesNatural;
    return {
      width,
      height,
      persistHeight: uncropped ? null : height,
      percent: Math.max(1, Math.min(100, Math.round((width / Math.max(1, effectiveColumnWidth)) * 100))),
      cropped: !uncropped,
      columnWidths,
      effectiveColumnWidth,
      snappedTo,
    };
  };

  // 1) Bottom edge handle
  if (edge === "bottom") {
    if (!lockAspect) {
      const width = Math.max(IMAGE_MIN_WIDTH, Math.round(w0));
      const hRes = finalizeHeight(h0 + dy, width);
      return buildResult(width, hRes.height, col, null, hRes.snappedTo, false);
    }
    // Shift + bottom: aspect-locked scale driven by dy
    const rawH = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, h0 + dy));
    const wRes = finalizeWidth(rawH * startAspect);
    let height = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(wRes.width / startAspect)));
    let width = wRes.width;
    let columnWidths = wRes.columnWidths;
    let effectiveCol = wRes.effectiveColumnWidth;
    if (Math.abs(height * startAspect - width) > 2) {
      const clampedW = finalizeWidth(height * startAspect);
      width = clampedW.width;
      columnWidths = clampedW.columnWidths;
      effectiveCol = clampedW.effectiveColumnWidth;
      height = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(width / startAspect)));
    }
    return buildResult(width, height, effectiveCol, columnWidths, wRes.snappedTo, !hadCustomHeight);
  }

  // 2) Side edge handles (left / right)
  if (edge === "left" || edge === "right") {
    const signed = edge === "right" ? dx : -dx;
    const rawW = computeRawWidth(w0, signed, align, col, hasSideNeighbor);
    const wRes = finalizeWidth(rawW);

    if (!lockAspect) {
      const height = Math.max(IMAGE_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(h0)));
      return buildResult(wRes.width, height, wRes.effectiveColumnWidth, wRes.columnWidths, wRes.snappedTo, false);
    }

    // Shift + left/right: aspect-locked scale
    let height = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(wRes.width / startAspect)));
    let width = wRes.width;
    let columnWidths = wRes.columnWidths;
    let effectiveCol = wRes.effectiveColumnWidth;
    if (Math.abs(height * startAspect - width) > 2) {
      const clampedW = finalizeWidth(height * startAspect);
      width = clampedW.width;
      columnWidths = clampedW.columnWidths;
      effectiveCol = clampedW.effectiveColumnWidth;
      height = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(width / startAspect)));
    }
    return buildResult(width, height, effectiveCol, columnWidths, wRes.snappedTo, !hadCustomHeight);
  }

  // 3) Corner handles (corner-bl / corner-br)
  const signedX = edge === "corner-br" ? dx : -dx;
  if (!lockAspect) {
    const rawW = computeRawWidth(w0, signedX, align, col, hasSideNeighbor);
    const wRes = finalizeWidth(rawW);
    const hRes = finalizeHeight(h0 + dy, wRes.width);
    return buildResult(wRes.width, hRes.height, wRes.effectiveColumnWidth, wRes.columnWidths, wRes.snappedTo ?? hRes.snappedTo, false);
  }

  // Shift + corner: dominant-axis aspect-locked scale
  const rawFromX = computeRawWidth(w0, signedX, align, col, hasSideNeighbor);
  const sx = rawFromX / w0;
  const sy = (h0 + dy) / h0;
  const scale = Math.abs(sx - 1) >= Math.abs(sy - 1) ? sx : sy;
  const wRes = finalizeWidth(w0 * scale);
  let height = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(wRes.width / startAspect)));
  let width = wRes.width;
  let columnWidths = wRes.columnWidths;
  let effectiveCol = wRes.effectiveColumnWidth;
  if (Math.abs(height * startAspect - width) > 2) {
    const clampedW = finalizeWidth(height * startAspect);
    width = clampedW.width;
    columnWidths = clampedW.columnWidths;
    effectiveCol = clampedW.effectiveColumnWidth;
    height = Math.max(IMAGE_LOCKED_MIN_HEIGHT, Math.min(IMAGE_MAX_HEIGHT, Math.round(width / startAspect)));
  }
  return buildResult(width, height, effectiveCol, columnWidths, wRes.snappedTo, !hadCustomHeight);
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

/** Backwards-compatible helper: compute aspect-locked pixel width within a single column. */
export function computeResizedWidth(input: ResizeInput): ResizeResult {
  const res = computeImageResize({
    ...input,
    lockAspect: true,
    hadCustomHeight: false,
  });
  const s = res.snappedTo;
  const snappedTo = s === "25%" || s === "50%" || s === "75%" || s === "100%" || s === "natural" ? s : null;
  return { width: res.width, percent: res.percent, snappedTo };
}

export type BlockResizeEdge = "left" | "right" | "bottom";

export interface BlockResizeInput {
  edge: BlockResizeEdge;
  align: ImageAlign;
  startWidth: number;
  startHeight: number;
  /** Pointer deltas already divided by cssZoom. */
  dx: number;
  dy: number;
  columnWidth: number;
  rowColumns?: RowColumnsContext | null;
  minWidth?: number;
  minHeight?: number;
  maxHeight?: number;
  snap?: boolean;
}

export interface BlockResizeResult {
  width: number;
  height: number | null;
  percent: number;
  /** Updated column pixel widths if inside a columns row and widths changed, else null. */
  columnWidths: number[] | null;
  effectiveColumnWidth: number;
  snappedTo: string | null;
}

/** Flexible resize calculator for non-image blocks (equations, code blocks, callouts):
 * supports left/center/right alignment, 1:1 column divider tracking / borrowing, soft preset snapping,
 * and optional scrollable bottom-edge height resizing. */
export function computeBlockResize(input: BlockResizeInput): BlockResizeResult {
  const {
    edge,
    align,
    startWidth,
    startHeight,
    dx,
    dy,
    rowColumns = null,
    minWidth = 160,
    minHeight = 80,
    maxHeight = IMAGE_MAX_HEIGHT,
    snap = true,
  } = input;

  const col = Math.max(IMAGE_MIN_WIDTH, input.columnWidth);
  const w0 = Math.max(1, startWidth);
  const h0 = Math.max(1, startHeight);

  if (edge === "bottom") {
    const minH = Math.max(40, Math.round(minHeight));
    const maxH = Math.max(minH, Math.round(maxHeight));
    const width = Math.max(IMAGE_MIN_WIDTH, Math.round(w0));
    const height = Math.max(minH, Math.min(maxH, Math.round(h0 + dy)));
    return {
      width,
      height,
      percent: Math.max(1, Math.min(100, Math.round((width / Math.max(1, col)) * 100))),
      columnWidths: null,
      effectiveColumnWidth: col,
      snappedTo: null,
    };
  }

  const effMinW = Math.max(IMAGE_MIN_WIDTH, Math.min(Math.round(col), Math.round(minWidth)));
  const hasRow = Boolean(rowColumns && rowColumns.widths.length >= 2);
  const direction: "left" | "right" = edge;
  const hasSideNeighbor = Boolean(
    hasRow &&
      rowColumns &&
      (direction === "left" ? rowColumns.index > 0 : rowColumns.index < rowColumns.widths.length - 1),
  );
  const isPinnedSide =
    (align === "left" && edge === "left") ||
    (align === "right" && edge === "right");
  const dividerTrack = isPinnedSide && hasSideNeighbor;
  const isImmovablePinned = isPinnedSide && !hasSideNeighbor;

  if (isImmovablePinned) {
    const width = Math.max(effMinW, Math.min(Math.round(col), Math.round(w0)));
    return {
      width,
      height: null,
      percent: Math.max(1, Math.min(100, Math.round((width / Math.max(1, col)) * 100))),
      columnWidths: null,
      effectiveColumnWidth: col,
      snappedTo: null,
    };
  }

  let sideSpare = 0;
  if (hasSideNeighbor && rowColumns) {
    if (direction === "left") {
      for (let i = rowColumns.index - 1; i >= 0; i--) sideSpare += Math.max(0, rowColumns.widths[i] - COLUMN_MIN_WIDTH);
    } else {
      for (let i = rowColumns.index + 1; i < rowColumns.widths.length; i++) {
        sideSpare += Math.max(0, rowColumns.widths[i] - COLUMN_MIN_WIDTH);
      }
    }
  }

  const minW = dividerTrack
    ? Math.max(effMinW, Math.round(w0 - Math.max(0, Math.min(w0 - effMinW, col - Math.max(COLUMN_MIN_WIDTH, effMinW)))))
    : effMinW;
  const maxW = dividerTrack
    ? Math.max(w0, w0 + sideSpare)
    : Math.max(col, col + sideSpare);
  const allowRestore = align !== "center" && w0 >= col - 2;

  const signed = edge === "right" ? dx : -dx;
  const rawW = computeRawWidth(w0, signed, align, col, hasSideNeighbor);
  const targets = snap
    ? widthSnapTargets(col, minW, maxW, w0, null, rowColumns, direction, dividerTrack, hasSideNeighbor, allowRestore)
    : [];
  const snapped = snapValue(rawW, minW, maxW, targets);
  const targetWidth = Math.max(minW, Math.min(Math.round(maxW), Math.round(snapped.value)));

  if (hasSideNeighbor && rowColumns) {
    const colRes = computeColumnResize({
      colWidths: rowColumns.widths,
      colIndex: rowColumns.index,
      targetWidth,
      direction,
      minColWidth: COLUMN_MIN_WIDTH,
      minContentWidth: effMinW,
      dividerTrack,
      startWidth: w0,
      allowRestoreOnShrink: allowRestore,
    });
    const width = Math.max(effMinW, Math.round(colRes.imageWidth));
    return {
      width,
      height: null,
      percent: Math.max(1, Math.min(100, Math.round((width / Math.max(1, colRes.effectiveColumnWidth)) * 100))),
      columnWidths: colRes.changed ? colRes.colWidths : null,
      effectiveColumnWidth: colRes.effectiveColumnWidth,
      snappedTo: snapped.snappedTo,
    };
  }

  const width = Math.max(effMinW, Math.min(Math.round(col), targetWidth));
  return {
    width,
    height: null,
    percent: Math.max(1, Math.min(100, Math.round((width / Math.max(1, col)) * 100))),
    columnWidths: null,
    effectiveColumnWidth: col,
    snappedTo: snapped.snappedTo,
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

/** Rewrite an Obsidian wiki image embed (![[img.png|300]]) or standard Markdown image (![alt|300](url)) with a new width/height (|W, |WxH, or |xH), or clear when both null. */
export function setMarkdownImageSize(raw: string, width: number | null, height: number | null): string {
  const w = width != null && Number.isFinite(width) && width > 0 ? Math.round(width) : null;
  const h = height != null && Number.isFinite(height) && height > 0 ? Math.round(height) : null;
  const token = w && h ? `${w}x${h}` : w ? String(w) : h ? `x${h}` : null;

  const wiki = /^!\[\[([\s\S]+)\]\]$/.exec(raw);
  if (wiki) {
    const parts = wiki[1].split("|");
    if (parts.length > 1 && /^\s*(?:\d+(?:x\d+)?|x\d+)\s*$/.test(parts[parts.length - 1])) {
      parts.pop();
    }
    if (token) parts.push(token);
    return `![[${parts.join("|")}]]`;
  }

  const md = /^!\[([^\]]*)\](\([\s\S]*\))$/.exec(raw);
  if (md) {
    const baseAlt = md[1].replace(/\|\s*(?:\d+(?:x\d+)?|x\d+)\s*$/, "");
    return token ? `![${baseAlt}|${token}]${md[2]}` : `![${baseAlt}]${md[2]}`;
  }

  return raw;
}

/** Rewrite an Obsidian wiki image embed (![[img.png|300]]) or standard Markdown image (![alt|300](url)) with a new width, or clear width when null. */
export function setMarkdownImageWidth(raw: string, width: number | null): string {
  return setMarkdownImageSize(raw, width, null);
}

/** Parse trailing Obsidian-style |W, |WxH, or |xH out of a Markdown image alt string. */
export function parseMarkdownAltSize(alt: string): { alt: string; width: number | null; height: number | null } {
  const m = /^(.*?)\|\s*(?:(\d+)(?:x(\d+))?|x(\d+))\s*$/.exec(alt);
  if (!m) return { alt, width: null, height: null };
  const w = m[2] ? parseInt(m[2], 10) : null;
  const hRaw = m[3] ?? m[4];
  const h = hRaw ? parseInt(hRaw, 10) : null;
  return {
    alt: m[1].trim(),
    width: w && Number.isFinite(w) && w > 0 ? w : null,
    height: h && Number.isFinite(h) && h > 0 ? h : null,
  };
}

/** Parse trailing Obsidian-style |width (or |WxH) out of a Markdown image alt string. */
export function parseMarkdownAltWidth(alt: string): { alt: string; width: number | null } {
  const { alt: clean, width } = parseMarkdownAltSize(alt);
  return { alt: clean, width };
}
