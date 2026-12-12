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
  computeResizedWidth,
  IMAGE_WIDTH_PRESETS,
  normalizeImageAlign,
  normalizeImageWidth,
  presetWidthPx,
  type ImageAlign,
  type ImageResizeEdge,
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
      className="et-modal-scrim fixed inset-0 z-[80] flex cursor-zoom-out items-center justify-center overflow-hidden bg-black/85 p-4 backdrop-blur-sm"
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
  const align: ImageAlign = normalizeImageAlign(node.attrs.align) ?? "left";
  const resolvedSrc = useImageBlobSrc(src);

  const blockRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  const justResizedRef = useRef(false);
  const justResizedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wasSelectedOnDownRef = useRef(false);
  const [loaded, setLoaded] = useState(false);
  const [naturalSize, setNaturalSize] = useState<{ w: number; h: number } | null>(() => (src ? imageSizeCache.get(src) ?? null : null));
  const [live, setLive] = useState<{ width: number; percent: number; snappedTo: string | null } | null>(null);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  useEffect(
    () => () => {
      dragCleanupRef.current?.();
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

  // Notify the floating ImageBar synchronously after alignment/width commits to DOM so it tracks with 0ms delay.
  useLayoutEffect(() => {
    window.dispatchEvent(new Event(IMG_LAYOUT_EVENT));
  }, [align, savedWidth, loaded]);

  const cached = src && savedWidth == null ? imageSizeCache.get(src) : undefined;
  const displayWidth = live ? live.width : savedWidth;
  const corner: "corner-bl" | "corner-br" = align === "right" ? "corner-bl" : "corner-br";
  const resizeTitle = t("notes.editor.image.resizeTitle");

  const startResize = (edge: ImageResizeEdge) => (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!editable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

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
    const naturalW = img && img.naturalWidth > 0 ? img.naturalWidth : cached?.w ?? null;
    const x0 = e.clientX;
    const y0 = e.clientY;

    let moved = false;
    let latest: { width: number; percent: number; snappedTo: string | null } | null = null;
    const cursorClass =
      edge === "corner-br"
        ? "note-resizing-nwse"
        : edge === "corner-bl"
          ? "note-resizing-nesw"
          : "note-resizing-x";
    document.body.classList.add(cursorClass, "note-resizing-img");

    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) > 2 || Math.abs(ev.clientY - y0) > 2) moved = true;
      const res = computeResizedWidth({
        edge,
        align,
        startWidth: w0,
        startHeight: h0,
        dx: (ev.clientX - x0) / z,
        dy: (ev.clientY - y0) / z,
        columnWidth: col,
        naturalWidth: naturalW,
        snap: !ev.altKey,
      });
      latest = res;
      setLive(res);
    };

    const cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", finish);
      window.removeEventListener("pointercancel", finish);
      document.body.classList.remove(cursorClass, "note-resizing-img");
      try {
        if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
      } catch {}
      dragCleanupRef.current = null;
    };

    const finish = () => {
      cleanup();
      if (moved) {
        justResizedRef.current = true;
        if (justResizedTimerRef.current) clearTimeout(justResizedTimerRef.current);
        justResizedTimerRef.current = setTimeout(() => {
          justResizedRef.current = false;
        }, 250);
      }
      if (latest) {
        // Keep full-width images responsive when they naturally fill the column.
        const nextWidth = latest.width >= Math.round(col) - 2 && (naturalW == null || naturalW >= col - 4) ? null : latest.width;
        updateAttributes({ width: nextWidth, height: null });
      }
      setLive(null);
      window.dispatchEvent(new Event(IMG_LAYOUT_EVENT));
    };

    dragCleanupRef.current?.();
    dragCleanupRef.current = cleanup;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", finish);
    window.addEventListener("pointercancel", finish);
  };

  const resetSize = (e: React.MouseEvent) => {
    if (!editable) return;
    e.preventDefault();
    e.stopPropagation();
    updateAttributes({ width: null, height: null });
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
    wasSelectedOnDownRef.current =
      editor.view.hasFocus() &&
      typeof pos === "number" &&
      cur instanceof NodeSelection &&
      cur.from === pos;
  };

  const onFrameClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement | null;
    if (target?.closest?.(".note-img-rs, .note-img-rs-corner")) return;
    if (justResizedRef.current || document.body.classList.contains("note-resizing-img") || document.body.classList.contains("note-dragging-block")) return;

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

  const imgStyle: React.CSSProperties | undefined =
    !loaded && cached && displayWidth == null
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
        className={cn("note-img-frame", editable && "is-draggable", selected && "is-on", live && "is-resizing")}
        style={displayWidth != null ? { width: `${displayWidth}px` } : undefined}
        draggable={editable}
        data-drag-handle=""
        onDragStart={(e) => {
          const target = e.target as HTMLElement | null;
          if (!editable || target?.closest?.(".note-img-rs, .note-img-rs-corner") || document.body.classList.contains("note-resizing-img")) {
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
              className="note-img-rs note-img-rs-l"
              onMouseDown={(e) => e.stopPropagation()}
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
              className="note-img-rs note-img-rs-r"
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={startResize("right")}
              onDoubleClick={resetSize}
            />
            <span
              contentEditable={false}
              draggable={false}
              aria-label={resizeTitle}
              title={resizeTitle}
              className={cn("note-img-rs-corner", corner === "corner-bl" ? "is-bl" : "is-br")}
              onMouseDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={startResize(corner)}
              onDoubleClick={resetSize}
            />
          </>
        )}
        {live && (
          <div className="note-img-badge" contentEditable={false} aria-live="polite">
            {live.width} px · {live.percent}%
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
    const onUpdate = () => {
      if (editor.isDestroyed) return;
      setFocused(editor.view.hasFocus());
      bump((n) => n + 1);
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
    const curW = frame.getBoundingClientRect().width / z || col;
    const naturalW = img && img.naturalWidth > 0 ? img.naturalWidth : null;
    return { col, curW, naturalW, frame, dom };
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

  // Synchronously track the image frame on render, align/width changes, ResizeObserver, scroll, and resize.
  useLayoutEffect(() => {
    if (!visible) return;
    reposition();
    const info = metrics();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(reposition) : null;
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
      if (e.key === "Escape" && !document.body.classList.contains("note-image-lightbox-open")) {
        (editor.view.dom as HTMLElement).blur();
        setFocused(false);
      }
    };
    window.addEventListener(IMG_LAYOUT_EVENT, reposition);
    window.addEventListener("scroll", reposition, true);
    window.addEventListener("resize", reposition);
    document.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      ro?.disconnect();
      window.removeEventListener(IMG_LAYOUT_EVENT, reposition);
      window.removeEventListener("scroll", reposition, true);
      window.removeEventListener("resize", reposition);
      document.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [visible, imgPos, savedWidth, align, metrics, reposition, editor]);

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
    const next = presetWidthPx(pct, info.col, info.naturalW);
    patchImage({ width: next, height: null });
  };

  const applyAlign = (next: ImageAlign) => {
    patchImage({ align: next === "left" ? null : next });
  };

  const resetOriginal = () => {
    patchImage({ width: null, height: null });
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
        disabled={savedWidth == null}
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
        renderHTML: (attrs: Record<string, any>) => {
          const w = normalizeImageWidth(attrs.width);
          return w ? { width: String(w) } : {};
        },
      },
      align: {
        default: null,
        parseHTML: (el: HTMLElement) => normalizeImageAlign(el.getAttribute("data-align")),
        renderHTML: (attrs: Record<string, any>) => {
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
