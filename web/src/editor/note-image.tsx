// Resizable, alignable image block for native Etude pages: side + corner drag handles with live size readout,
// double-click reset to original size, and a floating quick bar for width presets (25/50/75/100%) and alignment.
import { useEffect, useRef, useState } from "react";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { BubbleMenu } from "@tiptap/react/menus";
import Image from "@tiptap/extension-image";
import { NodeSelection } from "@tiptap/pm/state";
import type { Editor } from "@tiptap/core";
import { AlignCenter, AlignLeft, AlignRight, RotateCcw } from "lucide-react";
import { acquireBlobUrl, ownPath } from "@/lib/local-url";
import { isLocal } from "@/lib/transport";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import {
  computeResizedWidth,
  IMAGE_WIDTH_PRESETS,
  normalizeImageAlign,
  normalizeImageWidth,
  presetWidthPx,
  type ImageAlign,
  type ImageResizeEdge,
} from "./image-resize-math";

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
  const [loaded, setLoaded] = useState(false);
  const [live, setLive] = useState<{ width: number; percent: number; snappedTo: string | null } | null>(null);

  useEffect(() => () => dragCleanupRef.current?.(), []);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      if (src) rememberImageSize(src, el.naturalWidth, el.naturalHeight);
      setLoaded(true);
    } else {
      setLoaded(false);
    }
  }, [resolvedSrc, src]);

  const cached = src && savedWidth == null ? imageSizeCache.get(src) : undefined;
  const displayWidth = live ? live.width : savedWidth;
  const corner: "corner-bl" | "corner-br" = align === "right" ? "corner-bl" : "corner-br";
  const resizeTitle = t("notes.editor.image.resizeTitle");

  const startResize = (edge: ImageResizeEdge) => (e: React.PointerEvent<HTMLSpanElement>) => {
    if (!editable || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const pos = typeof getPos === "function" ? getPos() : undefined;
    if (typeof pos === "number") editor.commands.setNodeSelection(pos);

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

    let latest: { width: number; percent: number; snappedTo: string | null } | null = null;
    const cursorClass =
      edge === "corner-br"
        ? "note-resizing-nwse"
        : edge === "corner-bl"
          ? "note-resizing-nesw"
          : "note-resizing-x";
    document.body.classList.add(cursorClass, "note-resizing-img");

    const move = (ev: PointerEvent) => {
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
      if (latest) {
        // Keep full-width images responsive when they naturally fill the column.
        const nextWidth = latest.width >= Math.round(col) - 2 && (naturalW == null || naturalW >= col - 4) ? null : latest.width;
        updateAttributes({ width: nextWidth, height: null });
      }
      setLive(null);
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

  const selectSelf = () => {
    if (!editable) return;
    const pos = typeof getPos === "function" ? getPos() : undefined;
    if (typeof pos === "number") editor.commands.setNodeSelection(pos);
  };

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
        onClick={selectSelf}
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
            if (src && el.naturalWidth > 0 && el.naturalHeight > 0) rememberImageSize(src, el.naturalWidth, el.naturalHeight);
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
    </NodeViewWrapper>
  );
}

/** Floating quick bar when an image is selected: width presets (25/50/75/100%), original-size reset, and alignment. */
export function ImageBar({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const [, bump] = useState(0);

  useEffect(() => {
    const onUpdate = () => bump((n) => n + 1);
    editor.on("selectionUpdate", onUpdate);
    editor.on("transaction", onUpdate);
    return () => {
      editor.off("selectionUpdate", onUpdate);
      editor.off("transaction", onUpdate);
    };
  }, [editor]);

  const sel = editor.state.selection;
  const imgNode = sel instanceof NodeSelection && sel.node.type.name === "image" ? sel.node : null;
  const savedWidth = imgNode ? normalizeImageWidth(imgNode.attrs.width) : null;
  const align: ImageAlign = imgNode ? normalizeImageAlign(imgNode.attrs.align) ?? "left" : "left";

  const metrics = () => {
    if (!(sel instanceof NodeSelection) || sel.node.type.name !== "image") return null;
    const dom = editor.view.nodeDOM(sel.from) as HTMLElement | null;
    if (!dom) return null;
    const frame = dom.querySelector<HTMLElement>(".note-img-frame") ?? dom;
    const img = frame.querySelector<HTMLImageElement>("img");
    const z = cssZoom(frame) || 1;
    const col = dom.getBoundingClientRect().width / z || 720;
    const curW = frame.getBoundingClientRect().width / z || col;
    const naturalW = img && img.naturalWidth > 0 ? img.naturalWidth : null;
    return { col, curW, naturalW, frame };
  };

  const m = imgNode ? metrics() : null;
  const curPct = m ? Math.round((m.curW / Math.max(1, m.col)) * 100) : null;

  const patchImage = (patch: Record<string, unknown>) => {
    const cur = editor.state.selection;
    if (!(cur instanceof NodeSelection) || cur.node.type.name !== "image") return;
    const pos = cur.from;
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...cur.node.attrs, ...patch });
    tr.setSelection(NodeSelection.create(tr.doc, pos));
    editor.view.dispatch(tr);
    editor.view.focus();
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

  return (
    <BubbleMenu
      editor={editor}
      pluginKey="imageBar"
      shouldShow={({ editor: e }) =>
        e.isEditable &&
        e.isFocused &&
        e.state.selection instanceof NodeSelection &&
        e.state.selection.node.type.name === "image"
      }
      appendTo={() => document.body}
      options={{ strategy: "fixed", placement: "top", offset: 8, flip: { padding: 8 }, shift: { padding: 8 } }}
      getReferencedVirtualElement={() => {
        const info = metrics();
        if (!info) return null;
        return {
          getBoundingClientRect: () => info.frame.getBoundingClientRect(),
          getClientRects: () => info.frame.getClientRects(),
        } as any;
      }}
      className="note-bubble note-img-bar"
      aria-label={t("notes.editor.image.toolbarAria")}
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
        className="flex size-7 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-35 disabled:pointer-events-none"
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
    </BubbleMenu>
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
