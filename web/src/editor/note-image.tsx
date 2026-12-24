// Resizable, alignable image block for native Etude pages: side + corner drag handles with live size readout,
// double-click reset to original size, click-to-preview semi-fullscreen lightbox, and a zero-delay floating
// quick bar for width presets (25/50/75/100%) and alignment.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import Image from "@tiptap/extension-image";
import { NodeSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/core";
import { AlignCenter, AlignLeft, AlignRight, RotateCcw, X } from "lucide-react";
import { acquireBlobUrl, ownPath } from "@/lib/local-url";
import { isLocal } from "@/lib/transport";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";
import {
  columnWeightsFromWidths,
  computeCropPan,
  computeImageResize,
  IMAGE_MAX_HEIGHT,
  IMAGE_MIN_HEIGHT,
  IMAGE_WIDTH_PRESETS,
  normalizeImageAlign,
  normalizeImageCropPos,
  normalizeImageHeight,
  normalizeImageWidth,
  presetWidthPx,
  type CropPanResult,
  type ImageAlign,
  type ImageResizeEdge,
  type ImageResizeResult,
  type RowColumnsContext,
} from "./image-resize-math";

const IMG_LAYOUT_EVENT = "etude:note-img-layout";

/** Remembers natural dimensions of loaded images so remounting a note reserves the exact box before decode. */
const imageSizeCache = new Map<string, { w: number; h: number }>();

function rememberImageSize(src: string, w: number, h: number) {
  if (w <= 0 || h <= 0) return;
  imageSizeCache.delete(src);
  imageSizeCache.set(src, { w, h });
  while (imageSizeCache.size > 256) {
    const oldest = imageSizeCache.keys().next().value;
    if (oldest === undefined) break;
    imageSizeCache.delete(oldest);
  }
}

function useImageBlobSrc(src: string | null): string | undefined {
  const own = isLocal() ? ownPath(src) : null;
  const [blob, setBlob] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (!own) {
      setBlob(undefined);
      return;
    }
    let alive = true;
    const handle = acquireBlobUrl(own);
    handle.promise.then(
      (u) => {
        if (alive) setBlob(u);
      },
      () => {
        if (alive) setBlob(undefined);
      },
    );
    return () => {
      alive = false;
      handle.release();
    };
  }, [own]);
  return own ? blob : src || undefined;
}

const ALIGN_BUTTONS: { id: ImageAlign; Icon: typeof AlignLeft }[] = [
  { id: "left", Icon: AlignLeft },
  { id: "center", Icon: AlignCenter },
  { id: "right", Icon: AlignRight },
];

/** Semi-fullscreen lightbox when clicking directly on an image in a note. */
function NoteImageLightbox({
  open,
  src,
  alt,
  natural,
  onClose,
}: {
  open: boolean;
  src: string | undefined;
  alt: string;
  natural: { w: number; h: number } | null;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const active = open && Boolean(src);
  const presence = usePresence(active, EXIT_MS.modal);
  const shown = useRetainedValue(active && src ? { src, alt, natural } : null, presence.mounted);
  const [vp, setVp] = useState(() => ({
    w: typeof window !== "undefined" ? window.innerWidth : 1280,
    h: typeof window !== "undefined" ? window.innerHeight : 800,
  }));
  const [dims, setDims] = useState<{ w: number; h: number } | null>(natural);

  useEffect(() => {
    setDims(natural);
  }, [natural, src]);

  useEffect(() => {
    if (!active) return;
    document.body.classList.add("note-image-lightbox-open");
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      onClose();
    };
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    onResize();
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("resize", onResize);
    return () => {
      document.body.classList.remove("note-image-lightbox-open");
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("resize", onResize);
    };
  }, [active, onClose]);

  if (!presence.mounted || !shown) return null;

  const size = dims ?? shown.natural;
  let boxStyle: React.CSSProperties | undefined;
  if (size && size.w > 0 && size.h > 0) {
    const maxW = Math.max(200, vp.w * 0.92);
    const maxH = Math.max(200, vp.h * 0.92);
    const scale = Math.min(maxW / size.w, maxH / size.h, 2.5);
    boxStyle = {
      width: `${Math.round(size.w * scale)}px`,
      height: `${Math.round(size.h * scale)}px`,
    };
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      aria-label={shown.alt || t("agent.rich.pictureAria")}
      className="et-modal-scrim fixed inset-0 z-[80] flex cursor-zoom-out items-center justify-center overflow-hidden bg-black/85 p-4"
      onClick={(e) => {
        e.stopPropagation();
        onClose();
      }}
    >
      <img
        src={shown.src}
        alt={shown.alt}
        draggable={false}
        style={boxStyle}
        onLoad={(e) => {
          const el = e.currentTarget;
          if (el.naturalWidth > 0 && el.naturalHeight > 0) setDims({ w: el.naturalWidth, h: el.naturalHeight });
        }}
        onAnimationEnd={presence.onAnimationEnd}
        className="et-modal-box max-h-[92dvh] max-w-[92vw] min-h-0 min-w-0 rounded-xl object-contain shadow-2xl"
      />
      <button
        type="button"
        aria-label={t("agent.close")}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className="absolute top-4 right-4 grid size-9 place-items-center rounded-full bg-white/10 text-white transition-colors hover:bg-white/20"
      >
        <X className="size-4" />
      </button>
    </div>,
    document.body,
  );
}

function NoteImageView({ node, updateAttributes, selected, editor, getPos }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const src = (node.attrs.src as string | null) ?? null;
  const alt = (node.attrs.alt as string | null) ?? "";
  const title = (node.attrs.title as string | null) ?? undefined;
  const savedWidth = normalizeImageWidth(node.attrs.width);
  const savedHeight = normalizeImageHeight(node.attrs.height);
  const savedCropX = normalizeImageCropPos(node.attrs.cropX);
  const savedCropY = normalizeImageCropPos(node.attrs.cropY);
  const align: ImageAlign = normalizeImageAlign(node.attrs.align) ?? "left";
  const resolvedSrc = useImageBlobSrc(src);

  const blockRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const panCleanupRef = useRef<(() => void) | null>(null);
  const justResizedRef = useRef(false);
  const justResizedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasSelectedOnDownRef = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(() => (src ? imageSizeCache.get(src) ?? null : null));
  const [live, setLive] = useState<ImageResizeResult | null>(null);
  const [liveEdge, setLiveEdge] = useState<ImageResizeEdge | null>(null);
  const [livePan, setLivePan] = useState<{ cropX: number; cropY: number } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(
    () => () => {
      dragCleanupRef.current?.();
      panCleanupRef.current?.();
      if (justResizedTimerRef.current) clearTimeout(justResizedTimerRef.current);
    },
    [],
  );

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      const sz = { w: el.naturalWidth, h: el.naturalHeight };
      if (src) rememberImageSize(src, sz.w, sz.h);
      setNaturalSize(sz);
      setLoaded(true);
    } else {
      setLoaded(false);
      setNaturalSize(src ? imageSizeCache.get(src) ?? null : null);
    }
  }, [resolvedSrc, src]);

  // Notify the floating ImageBar synchronously after alignment/size commits to DOM so it tracks with 0ms delay.
  useLayoutEffect(() => {
    window.dispatchEvent(new Event(IMG_LAYOUT_EVENT));
  }, [align, savedWidth, savedHeight, loaded]);

  const cached = src && savedWidth == null ? imageSizeCache.get(src) : undefined;
  const displayWidth = live ? live.width : savedWidth;
  const displayHeight = live ? (live.cropped ? live.height : null) : savedHeight;
  const isCropped = displayHeight != null;
  const hasPanSlack = (() => {
    if (!isCropped || displayHeight == null) return false;
    if (!naturalSize) return true;
    const fw = displayWidth ?? (frameRef.current?.clientWidth || 0);
    const fh = displayWidth != null ? displayHeight : frameRef.current?.clientHeight || displayHeight;
    if (fw <= 0 || fh <= 0) return true;
    const p = computeCropPan({
      startX: 50,
      startY: 50,
      dx: 0,
      dy: 0,
      frameWidth: fw,
      frameHeight: fh,
      naturalWidth: naturalSize.w,
      naturalHeight: naturalSize.h,
      snap: false,
    });
    return p.canPanX || p.canPanY;
  })();
  const canPan = Boolean(editable && selected && hasPanSlack);
  const resizeTitle = t("notes.editor.image.resizeTitle");

  const startResize = (edge: ImageResizeEdge) => (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!editable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    dragCleanupRef.current?.();

    const pos = typeof getPos === "function" ? getPos() : undefined;
    if (typeof pos === "number") {
      editor.commands.setNodeSelection(pos);
      editor.view.focus();
    }

    const frame = frameRef.current;
    const block = blockRef.current;
    const img = imgRef.current;
    if (!frame || !block) return;

    const handle = e.currentTarget;
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {}

    const z = cssZoom(frame) || 1;
    const col = block.getBoundingClientRect().width / z || 720;
    const rect = frame.getBoundingClientRect();
    const w0 = rect.width / z;
    const h0 = rect.height / z || w0;
    const naturalW = img && img.naturalWidth > 0 ? img.naturalWidth : naturalSize?.w ?? cached?.w ?? null;
    const naturalH = img && img.naturalHeight > 0 ? img.naturalHeight : naturalSize?.h ?? cached?.h ?? null;
    const x0 = e.clientX;
    const y0 = e.clientY;

    // Detect enclosing horizontal columns row so dragging can borrow available space & shrink neighbor columns.
    const myColEl = block.closest<HTMLElement>(".note-col");
    const rowEl = myColEl?.parentElement?.classList.contains("note-cols") ? myColEl.parentElement : null;
    const colEls = rowEl ? Array.from(rowEl.querySelectorAll<HTMLElement>(":scope > .note-col")) : [];
    const myColIndex = myColEl ? colEls.indexOf(myColEl) : -1;
    const isHorizontalRow =
      colEls.length >= 2 &&
      myColIndex >= 0 &&
      Math.abs(colEls[0].getBoundingClientRect().top - colEls[1].getBoundingClientRect().top) <= 12;

    const savedColInline = isHorizontalRow ? colEls.map((c) => c.style.getPropertyValue("--col-w")) : [];
    const rowColumns: RowColumnsContext | null = isHorizontalRow
      ? {
          widths: colEls.map((c) => c.getBoundingClientRect().width / z),
          index: myColIndex,
          contentWidths: colEls.map((c, idx) => {
            if (idx === myColIndex) return w0;
            const f = c.querySelector<HTMLElement>(".note-img-frame, .note-block-frame");
            return f ? f.getBoundingClientRect().width / z : null;
          }),
        }
      : null;
    const siblingHeights: number[] = isHorizontalRow
      ? colEls.flatMap((c, idx) =>
          idx === myColIndex
            ? []
            : Array.from(c.querySelectorAll<HTMLElement>(".note-img-frame")).map((f) => f.getBoundingClientRect().height / z),
        )
      : [];

    const restoreColInline = () => {
      if (!isHorizontalRow) return;
      colEls.forEach((c, i) => {
        if (savedColInline[i]) c.style.setProperty("--col-w", savedColInline[i]);
        else c.style.removeProperty("--col-w");
      });
    };

    let moved = false;
    let cancelled = false;
    let latest: ImageResizeResult | null = null;
    let lastClientX = x0;
    let lastClientY = y0;
    const cursorClass =
      edge === "corner-br"
        ? "note-resizing-nwse"
        : edge === "corner-bl"
          ? "note-resizing-nesw"
          : edge === "bottom"
            ? "note-resizing-y"
            : "note-resizing-x";
    setLiveEdge(edge);
    document.body.classList.add(cursorClass, "note-resizing-img");

    const applyAt = (clientX: number, clientY: number, shiftKey: boolean, altKey: boolean) => {
      lastClientX = clientX;
      lastClientY = clientY;
      if (Math.abs(clientX - x0) > 2 || Math.abs(clientY - y0) > 2) moved = true;
      const res = computeImageResize({
        edge,
        align,
        startWidth: w0,
        startHeight: h0,
        hadCustomHeight: savedHeight != null,
        dx: (clientX - x0) / z,
        dy: (clientY - y0) / z,
        columnWidth: col,
        rowColumns,
        naturalWidth: naturalW,
        naturalHeight: naturalH,
        siblingHeights,
        lockAspect: shiftKey,
        snap: !altKey,
      });
      latest = res;
      if (isHorizontalRow) {
        if (res.columnWidths) {
          const weights = columnWeightsFromWidths(res.columnWidths);
          colEls.forEach((c, i) => {
            const w = weights[i];
            if (w != null) c.style.setProperty("--col-w", String(w));
            else c.style.removeProperty("--col-w");
          });
        } else {
          restoreColInline();
        }
      }
      setLive(res);
    };

    let moveRaf = 0;
    let pendingMove: { x: number; y: number; shiftKey: boolean; altKey: boolean } | null = null;
    const flushMove = () => {
      moveRaf = 0;
      const pt = pendingMove;
      pendingMove = null;
      if (pt) applyAt(pt.x, pt.y, pt.shiftKey, pt.altKey);
    };

    const move = (ev: PointerEvent) => {
      pendingMove = { x: ev.clientX, y: ev.clientY, shiftKey: ev.shiftKey, altKey: ev.altKey };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushMove);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopPropagation();
        cancelled = true;
        finish();
        return;
      }
      if ((ev.key === "Shift" || ev.key === "Alt") && moved) {
        if (pendingMove) flushMove();
        applyAt(lastClientX, lastClientY, ev.shiftKey, ev.altKey);
      }
    };

    const cleanup = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      pendingMove = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("keyup", onKey, true);
      document.body.classList.remove(cursorClass, "note-resizing-img");
      restoreColInline();
      try {
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      } catch {}
      dragCleanupRef.current = null;
    };

    const cancel = () => {
      cancelled = true;
      finish();
    };

    const finish = () => {
      if (!cancelled && pendingMove) flushMove();
      cleanup();
      if (moved) {
        justResizedRef.current = true;
        if (justResizedTimerRef.current) clearTimeout(justResizedTimerRef.current);
        justResizedTimerRef.current = setTimeout(() => {
          justResizedRef.current = false;
        }, 250);
      }
      if (!cancelled && latest && moved) {
        const effCol = latest.effectiveColumnWidth;
        const fillsCol = latest.width >= Math.round(effCol) - 2 && (naturalW == null || naturalW >= effCol - 4);
        const nextWidth =
          edge === "bottom" && !latest.columnWidths && savedWidth == null && w0 >= col - 4 && (naturalW == null || naturalW >= col - 4)
            ? null
            : fillsCol
              ? null
              : latest.width;
        const nextHeight = latest.persistHeight;

        const imgPos = typeof getPos === "function" ? getPos() : undefined;
        if (latest.columnWidths && isHorizontalRow && typeof imgPos === "number") {
          const { doc } = editor.state;
          const imgNode = doc.nodeAt(imgPos);
          const $pos = doc.resolve(imgPos);
          let rowPos = -1;
          for (let d = $pos.depth; d > 0; d--) {
            if ($pos.node(d).type.name === "columns") {
              rowPos = $pos.before(d);
              break;
            }
          }
          const rowNode = rowPos >= 0 ? doc.nodeAt(rowPos) : null;
          if (imgNode && rowNode && rowNode.type.name === "columns" && rowNode.childCount === latest.columnWidths.length) {
            const weights = columnWeightsFromWidths(latest.columnWidths);
            const tr = editor.state.tr;
            let cPos = rowPos + 1;
            rowNode.forEach((colNode, _offset, i) => {
              const nextColW = weights[i] ?? null;
              if ((colNode.attrs.width ?? null) !== nextColW) {
                tr.setNodeMarkup(cPos, undefined, { ...colNode.attrs, width: nextColW });
              }
              cPos += colNode.nodeSize;
            });
            tr.setNodeMarkup(imgPos, undefined, {
              ...imgNode.attrs,
              width: nextWidth,
              height: nextHeight,
              ...(nextHeight == null ? { cropX: null, cropY: null } : {}),
            });
            try {
              tr.setSelection(NodeSelection.create(tr.doc, imgPos));
            } catch {}
            editor.view.dispatch(tr);
          } else {
            updateAttributes({
              width: nextWidth,
              height: nextHeight,
              ...(nextHeight == null ? { cropX: null, cropY: null } : {}),
            });
          }
        } else {
          updateAttributes({
            width: nextWidth,
            height: nextHeight,
            ...(nextHeight == null ? { cropX: null, cropY: null } : {}),
          });
        }
      }
      setLive(null);
      setLiveEdge(null);
      window.dispatchEvent(new Event(IMG_LAYOUT_EVENT));
    };

    dragCleanupRef.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("keyup", onKey, true);
  };

  const resetSize = (e: React.MouseEvent) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    updateAttributes({ width: null, height: null, cropX: null, cropY: null });
  };

  const resetHeight = (e: React.MouseEvent) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    updateAttributes({ height: null, cropX: null, cropY: null });
  };

  const onFramePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(".note-img-rs, .note-img-rs-corner")) {
      wasSelectedOnDownRef.current = false;
      return;
    }
    if (!editable) {
      wasSelectedOnDownRef.current = true;
      return;
    }
    const pos = typeof getPos === "function" ? getPos() : undefined;
    const cur = editor.state.selection;
    const alreadySelected =
      editor.view.hasFocus() &&
      typeof pos === "number" &&
      cur instanceof NodeSelection &&
      cur.from === pos;
    wasSelectedOnDownRef.current = alreadySelected;

    // When a cropped image is already selected, dragging directly on it pans/reframes its focal point (1:1);
    // clicking without dragging (<= 3px) still opens the uncropped semi-fullscreen lightbox.
    if (!alreadySelected || !isCropped || e.button !== 0) return;

    const frame = frameRef.current;
    const img = imgRef.current;
    if (!frame) return;
    const z = cssZoom(frame) || 1;
    const rect = frame.getBoundingClientRect();
    const fw = rect.width / z;
    const fh = rect.height / z;
    const naturalW = img && img.naturalWidth > 0 ? img.naturalWidth : naturalSize?.w ?? cached?.w ?? null;
    const naturalH = img && img.naturalHeight > 0 ? img.naturalHeight : naturalSize?.h ?? cached?.h ?? null;
    if (!naturalW || !naturalH) return;

    const probe = computeCropPan({
      startX: savedCropX ?? 50,
      startY: savedCropY ?? 50,
      dx: 0,
      dy: 0,
      frameWidth: fw,
      frameHeight: fh,
      naturalWidth: naturalW,
      naturalHeight: naturalH,
      snap: false,
    });
    if (!probe.canPanX && !probe.canPanY) return;

    const x0 = e.clientX;
    const y0 = e.clientY;
    const startX = savedCropX ?? 50;
    const startY = savedCropY ?? 50;
    let moved = false;
    let cancelled = false;
    let latest: CropPanResult | null = null;

    let panRaf = 0;
    let pendingPan: { x: number; y: number; altKey: boolean } | null = null;
    const applyPan = (clientX: number, clientY: number, altKey: boolean) => {
      const dx = (clientX - x0) / z;
      const dy = (clientY - y0) / z;
      if (!moved) {
        if (Math.hypot(clientX - x0, clientY - y0) <= 3) return;
        moved = true;
        document.body.classList.add("note-panning-img");
        try {
          frame.setPointerCapture(e.pointerId);
        } catch {}
      }
      const res = computeCropPan({
        startX,
        startY,
        dx,
        dy,
        frameWidth: fw,
        frameHeight: fh,
        naturalWidth: naturalW,
        naturalHeight: naturalH,
        snap: !altKey,
      });
      latest = res;
      setLivePan({ cropX: res.cropX, cropY: res.cropY });
    };
    const flushPan = () => {
      panRaf = 0;
      const pt = pendingPan;
      pendingPan = null;
      if (pt) applyPan(pt.x, pt.y, pt.altKey);
    };
    const move = (ev: PointerEvent) => {
      pendingPan = { x: ev.clientX, y: ev.clientY, altKey: ev.altKey };
      if (!panRaf) panRaf = requestAnimationFrame(flushPan);
    };

    const onKey = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      cancelled = true;
      finish();
    };

    const cleanup = () => {
      if (panRaf) {
        cancelAnimationFrame(panRaf);
        panRaf = 0;
      }
      pendingPan = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", onKey, true);
      document.body.classList.remove("note-panning-img");
      try {
        if (frame.hasPointerCapture(e.pointerId)) frame.releasePointerCapture(e.pointerId);
      } catch {}
      panCleanupRef.current = null;
    };

    const cancel = () => {
      cancelled = true;
      finish();
    };

    const finish = () => {
      if (!cancelled && pendingPan) flushPan();
      cleanup();
      if (moved) {
        wasSelectedOnDownRef.current = false;
        justResizedRef.current = true;
        if (justResizedTimerRef.current) clearTimeout(justResizedTimerRef.current);
        justResizedTimerRef.current = setTimeout(() => {
          justResizedRef.current = false;
        }, 250);
        if (!cancelled && latest) {
          updateAttributes({ cropX: latest.persistX, cropY: latest.persistY });
        }
      }
      setLivePan(null);
    };

    panCleanupRef.current?.();
    panCleanupRef.current = cancel;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", onKey, true);
  };

  const onFrameClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(".note-img-rs, .note-img-rs-corner")) return;
    if (
      justResizedRef.current ||
      document.body.classList.contains("note-resizing-img") ||
      document.body.classList.contains("note-panning-img") ||
      document.body.classList.contains("note-dragging-block")
    ) {
      return;
    }

    // 1st click selects the image (showing outline + size/align toolbar); 2nd click (while selected, or
    // double-click, or 1st click in read-only mode) opens the 100% semi-fullscreen preview.
    if (editable && !wasSelectedOnDownRef.current) {
      const pos = typeof getPos === "function" ? getPos() : undefined;
      if (typeof pos === "number") {
        editor.commands.setNodeSelection(pos);
        editor.view.focus();
      }
      return;
    }

    if (!resolvedSrc) return;
    e.preventDefault();
    e.stopPropagation();
    wasSelectedOnDownRef.current = false;
    // Blur editor so the selection toolbar does not linger behind or after closing the semi-fullscreen preview.
    (editor.view.dom as HTMLElement).blur();
    setLightboxOpen(true);
  };

  const closeLightbox = useCallback(() => setLightboxOpen(false), []);

  const frameStyle: React.CSSProperties | undefined = isCropped
    ? live
      ? { width: `${live.width}px`, height: `${live.height}px` }
      : displayWidth != null
        ? { width: `${displayWidth}px`, aspectRatio: `${displayWidth} / ${displayHeight}` }
        : { width: "100%", height: `${displayHeight}px` }
    : displayWidth != null
      ? { width: `${displayWidth}px` }
      : undefined;

  const displayCropX = livePan ? livePan.cropX : savedCropX ?? 50;
  const displayCropY = livePan ? livePan.cropY : savedCropY ?? 50;

  const imgStyle: React.CSSProperties | undefined = isCropped
    ? displayCropX !== 50 || displayCropY !== 50
      ? { objectPosition: `${displayCropX}% ${displayCropY}%` }
      : undefined
    : !loaded && cached && displayWidth == null
      ? { aspectRatio: `${cached.w} / ${cached.h}`, width: `min(100%, ${cached.w}px)` }
      : displayWidth != null
        ? { width: "100%" }
        : undefined;

  return (
    <NodeViewWrapper
      ref={blockRef}
      className={cn("note-img-block", selected && "is-selected", live && "is-resizing")}
      data-align={align}
      onMouseDown={(e: React.MouseEvent) => {
        if ((e.target as HTMLElement | null)?.closest?.(".note-img-frame")) return;
        // Clicking the empty horizontal space beside a resized image deselects it instead of re-focusing it.
        e.preventDefault();
        e.stopPropagation();
        (editor.view.dom as HTMLElement).blur();
      }}
    >
      <div
        ref={frameRef}
        className={cn(
          "note-img-frame",
          isCropped && "is-cropped",
          canPan && "is-pannable",
          editable && !canPan && "is-draggable",
          selected && "is-on",
          live && "is-resizing",
          livePan && "is-panning",
        )}
        style={frameStyle}
        draggable={editable && !canPan}
        data-drag-handle=""
        onMouseDown={(e) => {
          const target = e.target as HTMLElement | null;
          if (canPan && !target?.closest?.(".note-img-rs, .note-img-rs-corner")) {
            e.preventDefault();
          }
        }}
        onDragStart={(e) => {
          const target = e.target as HTMLElement | null;
          if (
            !editable ||
            canPan ||
            target?.closest?.(".note-img-rs, .note-img-rs-corner") ||
            document.body.classList.contains("note-resizing-img") ||
            document.body.classList.contains("note-panning-img")
          ) {
            e.preventDefault();
          }
        }}
        onPointerDown={onFramePointerDown}
        onClick={onFrameClick}
      >
        <img
          ref={imgRef}
          src={resolvedSrc}
          alt={alt}
          title={title}
          draggable={false}
          style={imgStyle}
          onLoad={(e) => {
            const el = e.currentTarget;
            if (el.naturalWidth > 0 && el.naturalHeight > 0) {
              const sz = { w: el.naturalWidth, h: el.naturalHeight };
              if (src) rememberImageSize(src, sz.w, sz.h);
              setNaturalSize(sz);
            }
            setLoaded(true);
          }}
        />
        {editable && (
          <>
            <span
              contentEditable={false}
              draggable={false}
              role="separator"
              aria-orientation="vertical"
              aria-label={resizeTitle}
              title={resizeTitle}
              className={cn("note-img-rs note-img-rs-l", liveEdge === "left" && "is-active")}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={startResize("left")}
              onDoubleClick={resetSize}
            />
            <span
              contentEditable={false}
              draggable={false}
              role="separator"
              aria-orientation="vertical"
              aria-label={resizeTitle}
              title={resizeTitle}
              className={cn("note-img-rs note-img-rs-r", liveEdge === "right" && "is-active")}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={startResize("right")}
              onDoubleClick={resetSize}
            />
            <span
              contentEditable={false}
              draggable={false}
              role="separator"
              aria-orientation="horizontal"
              aria-label={resizeTitle}
              title={resizeTitle}
              className={cn("note-img-rs note-img-rs-b", liveEdge === "bottom" && "is-active")}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={startResize("bottom")}
              onDoubleClick={resetHeight}
            />
            {(
              [
                ["corner-bl", "is-bl"],
                ["corner-br", "is-br"],
              ] as const
            ).map(([edgeId, cls]) => (
              <span
                key={edgeId}
                contentEditable={false}
                draggable={false}
                aria-label={resizeTitle}
                title={resizeTitle}
                className={cn("note-img-rs-corner", cls, liveEdge === edgeId && "is-active")}
                onMouseDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => e.stopPropagation()}
                onPointerDown={startResize(edgeId)}
                onDoubleClick={resetSize}
              />
            ))}
          </>
        )}
        {live && (
          <div className="note-img-badge" contentEditable={false} aria-live="polite">
            {live.cropped ? `${live.width} × ${live.height}` : `${live.width} px · ${live.percent}%`}
          </div>
        )}
        {livePan && !live && (
          <div className="note-img-badge" contentEditable={false} aria-live="polite">
            {Math.round(livePan.cropX)}% · {Math.round(livePan.cropY)}%
          </div>
        )}
      </div>
      <NoteImageLightbox
        open={lightboxOpen}
        src={resolvedSrc}
        alt={alt}
        natural={naturalSize}
        onClose={closeLightbox}
      />
    </NodeViewWrapper>
  );
}

/** Zero-delay floating quick bar when an image is selected: width presets (25/50/75/100%), original-size reset,
 * and alignment. Syncs position synchronously on alignment/width changes and hides immediately when unfocused
 * or when no image is selected. */
export function ImageBar({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const [, bump] = useState(0);
  const [focused, setFocused] = useState(() => editor.view.hasFocus());
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let wasImage = editor.state.selection instanceof NodeSelection && editor.state.selection.node.type.name === "image";
    const onUpdate = () => {
      if (editor.isDestroyed) return;
      const isImg = editor.state.selection instanceof NodeSelection && editor.state.selection.node.type.name === "image";
      setFocused(editor.view.hasFocus());
      if (isImg || wasImage) {
        wasImage = isImg;
        bump((n) => n + 1);
      }
    };
    const onFocus = () => setFocused(true);
    const onBlur = () => setFocused(false);
    editor.on("selectionUpdate", onUpdate);
    editor.on("transaction", onUpdate);
    editor.on("focus", onFocus);
    editor.on("blur", onBlur);
    return () => {
      editor.off("selectionUpdate", onUpdate);
      editor.off("transaction", onUpdate);
      editor.off("focus", onFocus);
      editor.off("blur", onBlur);
    };
  }, [editor]);

  const sel = editor.state.selection;
  const nodeSel = sel instanceof NodeSelection && sel.node.type.name === "image" ? sel : null;
  const imgPos = nodeSel ? nodeSel.from : null;
  const imgNode = nodeSel ? nodeSel.node : null;
  const savedWidth = imgNode ? normalizeImageWidth(imgNode.attrs.width) : null;
  const savedHeight = imgNode ? normalizeImageHeight(imgNode.attrs.height) : null;
  const savedCropX = imgNode ? normalizeImageCropPos(imgNode.attrs.cropX) : null;
  const savedCropY = imgNode ? normalizeImageCropPos(imgNode.attrs.cropY) : null;
  const align: ImageAlign = imgNode ? normalizeImageAlign(imgNode.attrs.align) ?? "left" : "left";
  const visible = Boolean(editor.isEditable && focused && imgNode && imgPos !== null);

  const metrics = useCallback(() => {
    if (editor.isDestroyed) return null;
    const cur = editor.state.selection;
    if (!(cur instanceof NodeSelection) || cur.node.type.name !== "image") return null;
    const dom = editor.view.nodeDOM(cur.from) as HTMLElement | null;
    if (!dom) return null;
    const frame = dom.querySelector<HTMLElement>(".note-img-frame") ?? dom;
    const img = frame.querySelector<HTMLImageElement>("img");
    const z = cssZoom(frame) || 1;
    const col = dom.getBoundingClientRect().width / z || 720;
    const fRect = frame.getBoundingClientRect();
    const curW = fRect.width / z || col;
    const curH = fRect.height / z || 0;
    const naturalW = img && img.naturalWidth > 0 ? img.naturalWidth : null;
    return { col, curW, curH, naturalW, frame, dom };
  }, [editor]);

  const reposition = useCallback(() => {
    const bar = barRef.current;
    if (!bar) return;
    const info = metrics();
    if (!info) {
      bar.style.visibility = "hidden";
      return;
    }
    const fr = info.frame.getBoundingClientRect();
    if (fr.width <= 0 || fr.height <= 0 || fr.bottom < 48 || fr.top > window.innerHeight) {
      bar.style.visibility = "hidden";
      return;
    }
    const bw = bar.offsetWidth || 280;
    const bh = bar.offsetHeight || 38;
    const left = Math.min(Math.max(8, fr.left + fr.width / 2 - bw / 2), Math.max(8, window.innerWidth - bw - 8));
    const aboveTop = fr.top - bh - 8;
    const top = aboveTop >= 56 ? aboveTop : Math.min(Math.max(8, window.innerHeight - bh - 8), fr.bottom + 8);
    bar.style.left = `${Math.round(left)}px`;
    bar.style.top = `${Math.round(top)}px`;
    bar.style.visibility = "visible";
  }, [metrics]);

  // Synchronously track the image frame on render, align/width changes, ResizeObserver, scroll, and resize (rAF-coalesced).
  useLayoutEffect(() => {
    if (!visible) return;
    reposition();
    const info = metrics();
    let repoRaf = 0;
    const scheduleReposition = () => {
      if (repoRaf) return;
      repoRaf = requestAnimationFrame(() => {
        repoRaf = 0;
        reposition();
      });
    };
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(scheduleReposition) : null;
    if (ro && info) {
      ro.observe(info.frame);
      ro.observe(info.dom);
      if (barRef.current) ro.observe(barRef.current);
    }
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target) return;
      if (barRef.current?.contains(target)) return;
      if (info?.frame.contains(target)) return;
      // Clicking anywhere outside the selected image's frame and toolbar (including the empty space
      // beside a resized image or outside the editor) hides the bar immediately, without blocking
      // switching selection to another image frame.
      if (!editor.view.dom.contains(target) || (target.closest(".note-img-block") && !target.closest(".note-img-frame"))) {
        (editor.view.dom as HTMLElement).blur();
      }
      if (!editor.view.dom.contains(target) || !target.closest(".note-img-frame")) setFocused(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !document.body.classList.contains("note-image-lightbox-open") &&
        !document.body.classList.contains("note-resizing-img") &&
        !document.body.classList.contains("note-panning-img") &&
        !document.body.classList.contains("note-resizing-x")
      ) {
        (editor.view.dom as HTMLElement).blur();
        setFocused(false);
      }
    };
    window.addEventListener(IMG_LAYOUT_EVENT, scheduleReposition);
    window.addEventListener("scroll", scheduleReposition, true);
    window.addEventListener("resize", scheduleReposition);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      if (repoRaf) cancelAnimationFrame(repoRaf);
      ro?.disconnect();
      window.removeEventListener(IMG_LAYOUT_EVENT, scheduleReposition);
      window.removeEventListener("scroll", scheduleReposition, true);
      window.removeEventListener("resize", scheduleReposition);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [visible, imgPos, savedWidth, savedHeight, align, metrics, reposition, editor]);

  if (!visible) return null;

  const m = metrics();
  const effW = m
    ? savedWidth != null
      ? Math.min(m.col, savedWidth)
      : m.naturalW != null
        ? Math.min(m.col, m.naturalW)
        : m.curW
    : null;
  const curPct = m && effW != null ? Math.round((effW / Math.max(1, m.col)) * 100) : null;

  const patchImage = (patch: Record<string, unknown>) => {
    const cur = editor.state.selection;
    if (!(cur instanceof NodeSelection) || cur.node.type.name !== "image") return;
    const pos = cur.from;
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.node.attrs, ...patch });
    tr.setSelection(NodeSelection.create(tr.doc, pos));
    editor.view.dispatch(tr);
    editor.view.focus();
    reposition();
    requestAnimationFrame(reposition);
  };

  const applyPreset = (pct: number) => {
    const info = metrics();
    if (!info) return;
    const nextW = presetWidthPx(pct, info.col, info.naturalW);
    const targetW = nextW ?? info.col;
    const baseH = info.curH > 0 ? info.curH : savedHeight ?? 0;
    const nextH =
      savedHeight != null && info.curW > 0 && baseH > 0
        ? Math.min(IMAGE_MAX_HEIGHT, Math.max(IMAGE_MIN_HEIGHT, Math.round(baseH * (targetW / info.curW))))
        : null;
    patchImage({ width: nextW, height: nextH });
  };

  const applyAlign = (next: ImageAlign) => {
    patchImage({ align: next === "left" ? null : next });
  };

  const resetOriginal = () => {
    patchImage({ width: null, height: null, cropX: null, cropY: null });
  };

  const stop = (e: React.MouseEvent) => e.preventDefault();

  return createPortal(
    <div
      ref={barRef}
      role="toolbar"
      aria-label={t("notes.editor.image.toolbarAria")}
      className="note-bubble note-img-bar"
      style={{ visibility: "hidden", left: 0, top: 0 }}
    >
      {IMAGE_WIDTH_PRESETS.map((pct) => {
        const active = curPct != null && Math.abs(curPct - pct) <= 2;
        const label = t("notes.editor.image.widthPercent", { percent: pct });
        return (
          <button
            key={pct}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onMouseDown={stop}
            onClick={() => applyPreset(pct)}
            className={cn(
              "h-7 rounded-[7px] px-2 text-[12px] font-medium tabular-nums text-muted-foreground hover:bg-accent hover:text-foreground",
              active && "bg-accent text-foreground",
            )}
          >
            {pct}%
          </button>
        );
      })}
      <button
        type="button"
        aria-label={t("notes.editor.image.originalSize")}
        title={t("notes.editor.image.originalSize")}
        disabled={savedWidth == null && savedHeight == null && savedCropX == null && savedCropY == null}
        onMouseDown={stop}
        onClick={resetOriginal}
        className="flex size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35"
      >
        <RotateCcw className="size-3.5" />
      </button>
      <span className="mx-0.5 my-1.5 w-px bg-border" aria-hidden />
      {ALIGN_BUTTONS.map(({ id, Icon }) => {
        const label = t(`notes.editor.format.align.${id}`);
        const active = align === id;
        return (
          <button
            key={id}
            type="button"
            aria-label={label}
            title={label}
            aria-pressed={active}
            onMouseDown={stop}
            onClick={() => applyAlign(id)}
            className={cn(
              "flex size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground",
              active && "bg-accent text-foreground",
            )}
          >
            <Icon className="size-3.5" />
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

/** Etude's NoteImage extension: safe media/https URLs, serverless blob rendering, width + alignment persistence, and interactive resize handles. */
export const NoteImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      src: {
        default: null,
        parseHTML: (el: HTMLElement) => {
          const s = el.getAttribute("src") || el.getAttribute("data-etude-src") || "";
          return /^(\/media\/files\/|https:\/\/)/.test(s) ? s : null;
        },
      },
      width: {
        default: null,
        parseHTML: (el: HTMLElement) => normalizeImageWidth(el.getAttribute("width") ?? el.dataset.width),
        renderHTML: (attrs: Record<string, unknown>) => {
          const w = normalizeImageWidth(attrs.width);
          return w ? { width: String(w) } : {};
        },
      },
      height: {
        default: null,
        parseHTML: (el: HTMLElement) => normalizeImageHeight(el.getAttribute("height") ?? el.dataset.height),
        renderHTML: (attrs: Record<string, unknown>) => {
          const h = normalizeImageHeight(attrs.height);
          return h ? { height: String(h) } : {};
        },
      },
      cropX: {
        default: null,
        parseHTML: (el: HTMLElement) => normalizeImageCropPos(el.getAttribute("data-crop-x")),
        renderHTML: (attrs: Record<string, unknown>) => {
          const x = normalizeImageCropPos(attrs.cropX);
          return x != null ? { "data-crop-x": String(x) } : {};
        },
      },
      cropY: {
        default: null,
        parseHTML: (el: HTMLElement) => normalizeImageCropPos(el.getAttribute("data-crop-y")),
        renderHTML: (attrs: Record<string, unknown>) => {
          const y = normalizeImageCropPos(attrs.cropY);
          return y != null ? { "data-crop-y": String(y) } : {};
        },
      },
      align: {
        default: null,
        parseHTML: (el: HTMLElement) => normalizeImageAlign(el.getAttribute("data-align")),
        renderHTML: (attrs: Record<string, unknown>) => {
          const a = normalizeImageAlign(attrs.align);
          return a ? { "data-align": a } : {};
        },
      },
    };
  },
  addNodeView() {
    return ReactNodeViewRenderer(NoteImageView);
  },
  renderHTML({ HTMLAttributes }) {
    const src = HTMLAttributes.src as string | undefined;
    return ["img", isLocal() && ownPath(src) ? { ...HTMLAttributes, src: undefined, "data-etude-src": src } : HTMLAttributes];
  },
}).configure({ inline: false });
