import { EditorView, WidgetType } from "@codemirror/view";
import { cssZoom } from "@/lib/pane-zoom";
import { t } from "@/lib/i18n";
import {
  computeImageResize,
  IMAGE_MAX_HEIGHT,
  IMAGE_MIN_HEIGHT,
  IMAGE_WIDTH_PRESETS,
  presetWidthPx,
  setMarkdownImageSize,
  type ImageResizeEdge,
  type ImageResizeResult,
} from "../image-resize-math";

/** Count how many times `needle` occurs in `haystack` strictly before `offset`. */
export function occurrenceBefore(haystack: string, needle: string, offset: number): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while (idx < offset) {
    const hit = haystack.indexOf(needle, idx);
    if (hit < 0 || hit >= offset) break;
    count++;
    idx = hit + needle.length;
  }
  return count;
}

/** Locate the `occ`-th occurrence of `needle` in `haystack`, falling back to the first match. */
function nthIndexOf(haystack: string, needle: string, occ: number): number {
  if (!needle) return -1;
  let idx = 0;
  for (let i = 0; i <= occ; i++) {
    const hit = haystack.indexOf(needle, idx);
    if (hit < 0) return i === 0 ? -1 : haystack.indexOf(needle);
    if (i === occ) return hit;
    idx = hit + needle.length;
  }
  return -1;
}

export class ImageWidget extends WidgetType {
  private dragCleanup: (() => void) | null = null;
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly width: number | null,
    readonly height: number | null,
    readonly block: boolean,
    readonly raw: string,
    readonly occ: number,
  ) {
    super();
  }
  eq(o: ImageWidget) {
    return (
      o.src === this.src &&
      o.alt === this.alt &&
      o.width === this.width &&
      o.height === this.height &&
      o.block === this.block &&
      o.raw === this.raw &&
      o.occ === this.occ
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement(this.block ? "div" : "span");
    wrap.className = this.block ? "cm-md-img cm-md-img-block" : "cm-md-img";
    const frame = document.createElement("span");
    frame.className = this.block ? "cm-md-img-frame is-active" : "cm-md-img-frame";
    const img = document.createElement("img");
    img.alt = this.alt;
    img.draggable = false;

    const applyBox = (w: number | null, h: number | null, livePx = false) => {
      const cropped = h != null;
      frame.classList.toggle("is-cropped", cropped);
      if (cropped) {
        if (livePx && w != null) {
          frame.style.width = `${w}px`;
          frame.style.height = `${h}px`;
          frame.style.aspectRatio = "";
        } else if (w != null) {
          frame.style.width = `${w}px`;
          frame.style.height = "";
          frame.style.aspectRatio = `${w} / ${h}`;
        } else {
          frame.style.width = "100%";
          frame.style.height = `${h}px`;
          frame.style.aspectRatio = "";
        }
        img.style.width = "";
      } else {
        frame.style.width = w != null ? `${w}px` : "";
        frame.style.height = "";
        frame.style.aspectRatio = "";
        img.style.width = w != null ? "100%" : "";
      }
    };
    applyBox(this.width, this.height);

    // The picture arrives after the line was measured: the editor measures again, or clicks and arrow keys below
    // it would land a few lines off.
    img.onload = () => {
      syncActivePreset();
      view.requestMeasure();
    };
    // A picture that isn't there shows its name, the way the file names it.
    img.onerror = () => {
      wrap.classList.add("is-missing");
      wrap.textContent = this.alt || t("notes.editor.markdown.pictureNotFound");
      view.requestMeasure();
    };
    img.src = this.src;
    frame.appendChild(img);
    wrap.appendChild(frame);

    const measureCol = (z: number) => {
      const host = this.block
        ? wrap
        : wrap.closest<HTMLElement>(".cm-line") ?? wrap.closest<HTMLElement>(".cm-content");
      if (!host) return 720;
      const cs = getComputedStyle(host);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      return Math.max(80, host.getBoundingClientRect().width / z - padX);
    };

    const commitSize = (nextWidth: number | null, nextHeight: number | null) => {
      if (view.state.readOnly) return;
      let pos: number;
      try {
        pos = view.posAtDOM(wrap);
      } catch {
        return;
      }
      const line = view.state.doc.lineAt(pos);
      const hit = nthIndexOf(line.text, this.raw, this.occ);
      if (hit < 0) return;
      const from = line.from + hit;
      const to = from + this.raw.length;
      const nextRaw = setMarkdownImageSize(this.raw, nextWidth, nextHeight);
      if (nextRaw === this.raw) return;
      view.dispatch({ changes: { from, to, insert: nextRaw } });
      view.requestMeasure();
    };

    const presetButtons: { pct: number; el: HTMLButtonElement }[] = [];
    const syncActivePreset = () => {
      if (!presetButtons.length) return;
      const z = cssZoom(frame) || 1;
      const col = measureCol(z);
      const curW = frame.getBoundingClientRect().width / z;
      if (curW <= 0) return;
      const pct = Math.round((curW / col) * 100);
      for (const b of presetButtons) {
        const on = Math.abs(pct - b.pct) <= 2;
        b.el.classList.toggle("is-on", on);
        b.el.setAttribute("aria-pressed", String(on));
      }
    };

    if (!view.state.readOnly) {
      const resizeTitle = t("notes.editor.image.resizeTitle");
      const badge = document.createElement("span");
      badge.className = "note-img-badge";
      badge.style.display = "none";

      const startResize = (edge: ImageResizeEdge) => (e: PointerEvent) => {
        if (view.state.readOnly || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.dragCleanup?.();

        const handle = e.currentTarget as HTMLElement;
        try {
          handle.setPointerCapture(e.pointerId);
        } catch {}

        const z = cssZoom(frame) || 1;
        const col = measureCol(z);
        const rect = frame.getBoundingClientRect();
        const w0 = rect.width / z;
        const h0 = rect.height / z || w0;
        const naturalW = img.naturalWidth > 0 ? img.naturalWidth : null;
        const naturalH = img.naturalHeight > 0 ? img.naturalHeight : null;
        const x0 = e.clientX;
        const y0 = e.clientY;
        const cursorClass =
          edge === "corner-br"
            ? "note-resizing-nwse"
            : edge === "corner-bl"
              ? "note-resizing-nesw"
              : edge === "bottom"
                ? "note-resizing-y"
                : "note-resizing-x";

        let latest: ImageResizeResult | null = null;
        let moved = false;
        let cancelled = false;
        let lastX = x0;
        let lastY = y0;
        frame.classList.add("is-resizing");
        handle.classList.add("is-active");
        document.body.classList.add(cursorClass, "note-resizing-img");

        const applyAt = (clientX: number, clientY: number, shiftKey: boolean, altKey: boolean) => {
          lastX = clientX;
          lastY = clientY;
          if (Math.abs(clientX - x0) > 2 || Math.abs(clientY - y0) > 2) moved = true;
          const res = computeImageResize({
            edge,
            align: "left",
            startWidth: w0,
            startHeight: h0,
            hadCustomHeight: this.height != null,
            dx: (clientX - x0) / z,
            dy: (clientY - y0) / z,
            columnWidth: col,
            naturalWidth: naturalW,
            naturalHeight: naturalH,
            lockAspect: shiftKey,
            snap: !altKey,
          });
          latest = res;
          applyBox(res.width, res.cropped ? res.height : null, true);
          badge.textContent = res.cropped ? `${res.width} × ${res.height}` : `${res.width} px · ${res.percent}%`;
          badge.style.display = "";
          view.requestMeasure();
        };

        const move = (ev: PointerEvent) => {
          applyAt(ev.clientX, ev.clientY, ev.shiftKey, ev.altKey);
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
            applyAt(lastX, lastY, ev.shiftKey, ev.altKey);
          }
        };

        const cancel = () => {
          cancelled = true;
          finish();
        };

        const finish = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", finish);
          window.removeEventListener("pointercancel", cancel);
          window.removeEventListener("keydown", onKey, true);
          window.removeEventListener("keyup", onKey, true);
          frame.classList.remove("is-resizing");
          handle.classList.remove("is-active");
          document.body.classList.remove(cursorClass, "note-resizing-img");
          badge.style.display = "none";
          try {
            if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
          } catch {}
          this.dragCleanup = null;
          if (cancelled || !moved || !latest) {
            applyBox(this.width, this.height);
            view.requestMeasure();
            return;
          }
          const fillsCol = latest.width >= Math.round(col) - 2 && (naturalW == null || naturalW >= col - 4);
          const nextW =
            edge === "bottom" && this.width == null && w0 >= col - 4 && (naturalW == null || naturalW >= col - 4)
              ? null
              : fillsCol
                ? null
                : latest.width;
          commitSize(nextW, latest.persistHeight);
        };

        this.dragCleanup = cancel;
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", finish);
        window.addEventListener("pointercancel", cancel);
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("keyup", onKey, true);
      };

      const makeHandle = (cls: string, edge: ImageResizeEdge, dblResetHeightOnly = false) => {
        const h = document.createElement("span");
        h.className = cls;
        h.title = resizeTitle;
        h.setAttribute("aria-label", resizeTitle);
        h.addEventListener("mousedown", (e) => e.stopPropagation());
        h.addEventListener("pointerdown", startResize(edge));
        h.addEventListener("dblclick", (e) => {
          e.preventDefault();
          e.stopPropagation();
          commitSize(dblResetHeightOnly ? this.width : null, null);
        });
        return h;
      };

      frame.appendChild(makeHandle("note-img-rs note-img-rs-r", "right"));
      frame.appendChild(makeHandle("note-img-rs note-img-rs-b", "bottom", true));
      frame.appendChild(makeHandle("note-img-rs-corner is-br", "corner-br"));
      frame.appendChild(badge);

      const bar = document.createElement("span");
      bar.className = "cm-md-img-bar";
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", t("notes.editor.image.toolbarAria"));
      bar.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });

      for (const pct of IMAGE_WIDTH_PRESETS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cm-md-img-btn";
        btn.textContent = `${pct}%`;
        const label = t("notes.editor.image.widthPercent", { percent: pct });
        btn.title = label;
        btn.setAttribute("aria-label", label);
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const z = cssZoom(frame) || 1;
          const col = measureCol(z);
          const fRect = frame.getBoundingClientRect();
          const curW = fRect.width / z || col;
          const curH = fRect.height / z || this.height || 0;
          const naturalW = img.naturalWidth > 0 ? img.naturalWidth : null;
          const nextW = presetWidthPx(pct, col, naturalW);
          const targetW = nextW ?? col;
          const nextH =
            this.height != null && curW > 0 && curH > 0
              ? Math.min(IMAGE_MAX_HEIGHT, Math.max(IMAGE_MIN_HEIGHT, Math.round(curH * (targetW / curW))))
              : null;
          commitSize(nextW, nextH);
        });
        presetButtons.push({ pct, el: btn });
        bar.appendChild(btn);
      }

      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "cm-md-img-btn cm-md-img-reset";
      reset.textContent = "↺";
      reset.title = t("notes.editor.image.originalSize");
      reset.setAttribute("aria-label", t("notes.editor.image.originalSize"));
      reset.disabled = this.width == null && this.height == null;
      reset.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        commitSize(null, null);
      });
      bar.appendChild(reset);
      frame.appendChild(bar);
      frame.addEventListener("pointerenter", syncActivePreset);
      if (this.block) requestAnimationFrame(syncActivePreset);
    }

    return wrap;
  }
  destroy() {
    this.dragCleanup?.();
  }
  ignoreEvent(event: Event) {
    const el = event.target as HTMLElement | null;
    return !!el?.closest?.(".note-img-rs, .note-img-rs-corner, .cm-md-img-bar");
  }
}
