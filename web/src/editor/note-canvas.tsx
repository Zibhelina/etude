// /canvas: a canvas inside a page. The canvas is a note of its own (in the tree, under the page), and the page
// holds a block that shows it. At rest the block is a picture of the drawing, so the page scrolls normally; click
// it and it becomes the live board right there. Click outside (or Esc) and it's a picture again. Edits save to
// the canvas, so they show wherever the canvas is.
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Maximize2, Minimize2 } from "lucide-react";
import { api, ApiError, type CanvasScene, type Note, type NoteSummary } from "@/lib/api";
import { jsonFetch } from "@/lib/http";
import { isLocal } from "@/lib/transport";
import { navigate } from "@/lib/router";
import { useScheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { t as tr, useI18n } from "@/lib/i18n";
import { CanvasBoard, loadExcalidraw, sceneForBoard } from "./canvas-board";
import { RESIZE_ATTRS, useResizable } from "./note-resize";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    canvasEmbed: { insertCanvasEmbed: (attrs?: { id?: string | null; title?: string }) => ReturnType };
  }
}

export interface CanvasEmbedOptions {
  /** The page the block is in: a new canvas goes inside it. */
  page(): { id: string; title: string } | null;
}

const SAVE_MS = 600;
const DEFAULT_H = 460;

/** The drawing as an SVG picture, in the page's scheme (also the start page's canvas cards). */
export function Preview({ scene, dark }: { scene: CanvasScene; dark: boolean }) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [empty, setEmpty] = useState(!scene.elements.length);
  useEffect(() => {
    let live = true;
    setEmpty(!scene.elements.length);
    if (!scene.elements.length) return;
    (async () => {
      const [m, data] = await Promise.all([loadExcalidraw(), sceneForBoard(scene)]);
      const svg = await m.exportToSvg({
        elements: data.elements as any,
        appState: { ...data.appState, exportBackground: false, exportWithDarkMode: dark } as any,
        files: data.files as any,
        exportPadding: 20,
        // The page already has Excalidraw's fonts; inlining them needs eval, which the app's CSP refuses.
        skipInliningFonts: true,
      } as any);
      if (!live || !box.current) return;
      svg.removeAttribute("width");
      svg.removeAttribute("height");
      box.current.replaceChildren(svg);
    })().catch(() => {});
    return () => void (live = false);
  }, [scene, dark]);
  return (
    <>
      {empty && <div className="note-canvas-empty">{t("notes.editor.canvas.emptyPrompt")}</div>}
      <div ref={box} className={cn("note-canvas-svg", empty && "hidden")} aria-hidden />
    </>
  );
}

function Picker({ onPick, onNew, onCancel }: { onPick(n: NoteSummary): void; onNew(): void; onCancel(): void }) {
  const { t } = useI18n();
  const [list, setList] = useState<NoteSummary[] | null>(null);
  useEffect(() => void api.notes().then((l) => setList(l.filter((n) => n.kind === "canvas"))).catch(() => setList([])), []);
  return (
    <div className="note-cards-setup" contentEditable={false}>
      <div className="text-[13px] text-muted-foreground">{t("notes.editor.canvas.pickPrompt")}</div>
      <div className="note-canvas-pick">
        <button type="button" onClick={onNew} className="note-canvas-pick-row is-new">{t("notes.editor.canvas.newCanvasOption")}</button>
        {list?.map((n) => (
          <button key={n.id} type="button" onClick={() => onPick(n)} className="note-canvas-pick-row">
            🎨 <span className="truncate">{n.title.trim() || t("notes.editor.canvas.untitled")}</span>
          </button>
        ))}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={onCancel} className="note-cards-btn">{t("notes.editor.common.cancel")}</button>
      </div>
    </div>
  );
}

function CanvasView({ node, updateAttributes, deleteNode, selected, extension, editor }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const editableRef = useRef(editable);
  editableRef.current = editable;
  const { id } = node.attrs as { id: string | null };
  const dark = useScheme() === "dark";
  const [note, setNote] = useState<Note | null | "missing">(null);
  const [editing, setEditing] = useState(false);
  // Full screen over the page, for real drawing; Esc or the button brings it back.
  const [full, setFull] = useState(false);
  const [rev, setRev] = useState(0);
  const rs = useResizable(node.attrs, (a) => editable && updateAttributes(a));
  const wrap = useRef<HTMLDivElement>(null);
  const pending = useRef<CanvasScene | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const keepaliveReq = useRef(false);
  const mounted = useRef(true);
  const stamp = useRef<string | null>(null);
  const saving = useRef(false);
  const inViewRef = useRef(typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);

  useEffect(() => {
    if (!id) {
      stamp.current = null;
      return setNote(null);
    }
    let live = true;
    api
      .note(id)
      .then((n) => {
        if (!live) return;
        stamp.current = n.updated;
        setNote(n.kind === "canvas" && !n.archived ? n : "missing");
      })
      .catch(() => live && setNote("missing"));
    return () => void (live = false);
  }, [id]);

  // Reload when the canvas changes outside this block (CLI, an agent, another tab), even if left open.
  useEffect(() => {
    if (!id || isLocal()) return;
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible" || saving.current || pending.current || timer.current || !stamp.current) return;
      checking = true;
      try {
        const { updated } = await api.noteStamp(id);
        if (!live || updated === stamp.current || saving.current || pending.current || timer.current) return;
        const latest = await api.note(id);
        if (!live || saving.current || pending.current || timer.current) return;
        stamp.current = latest.updated;
        setNote(latest.kind === "canvas" && !latest.archived ? latest : "missing");
        setRev((r) => r + 1);
      } catch {
      } finally {
        checking = false;
      }
    };
    let io: IntersectionObserver | null = null;
    if (typeof IntersectionObserver !== "undefined" && wrap.current) {
      io = new IntersectionObserver(
        (entries) => {
          const visible = entries.some((e) => e.isIntersecting);
          const was = inViewRef.current;
          inViewRef.current = visible;
          if (visible && !was) void check();
        },
        { rootMargin: "300px 0px" },
      );
      io.observe(wrap.current);
    } else {
      inViewRef.current = true;
    }
    const iv = setInterval(() => {
      if (inViewRef.current) void check();
    }, 2000);
    const now = () => void check();
    window.addEventListener("focus", now);
    window.addEventListener("etude:notes-changed", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      live = false;
      io?.disconnect();
      clearInterval(iv);
      window.removeEventListener("focus", now);
      window.removeEventListener("etude:notes-changed", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [id]);

  const flush = useCallback(
    (opts?: { keepalive?: boolean }): Promise<void> => {
      if (timer.current) {
        clearTimeout(timer.current);
        timer.current = null;
      }
      if (opts?.keepalive) keepaliveReq.current = true;
      if (inFlight.current) return inFlight.current;
      if (!pending.current || !id) return Promise.resolve();
      const targetId = id;
      saving.current = true;
      let run: Promise<void> | null = null;
      run = (async () => {
        try {
          while (pending.current) {
            const s = pending.current;
            pending.current = null;
            const useKeepalive = keepaliveReq.current;
            keepaliveReq.current = false;
            try {
              const patch = { scene: s };
              let n: Note;
              if (useKeepalive && new TextEncoder().encode(JSON.stringify(patch)).byteLength < 56_000) {
                const { res, data } = await jsonFetch<Note & { error?: string }>("PATCH", `/api/notes/${encodeURIComponent(targetId)}`, patch, { keepalive: true });
                if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
                n = data as Note;
              } else {
                n = await api.updateNote(targetId, patch);
              }
              stamp.current = n.updated;
              if (!pending.current && mounted.current) {
                setNote((cur) => (cur && cur !== "missing" ? { ...cur, scene: n.scene, title: n.title, updated: n.updated } : cur));
              }
            } catch (e) {
              if (!pending.current) {
                pending.current = s;
                toast.error(tr("notes.editor.canvas.saveError", { error: (e as Error).message }));
                break;
              }
              toast.error(tr("notes.editor.canvas.saveError", { error: (e as Error).message }));
              if (timer.current) break;
            }
          }
        } finally {
          if (inFlight.current === run) inFlight.current = null;
          saving.current = false;
        }
      })();
      inFlight.current = run;
      return run;
    },
    [id],
  );
  useEffect(() => {
    mounted.current = true;
    const onUnload = () => void flush({ keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void flush({ keepalive: true });
    };
    window.addEventListener("pagehide", onUnload);
    window.addEventListener("beforeunload", onUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      mounted.current = false;
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      void flush({ keepalive: true });
    };
  }, [flush]);

  const queue = useCallback(
    (s: CanvasScene) => {
      if (!editableRef.current) return;
      pending.current = s;
      if (!mounted.current) return void flush({ keepalive: true });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_MS);
    },
    [flush],
  );

  // Opening the board moves the focus into it, so keys (space, tool letters) are the board's and never type into the page.
  useEffect(() => {
    if (!editing && !full) return;
    let tries = 0;
    const t = setInterval(() => {
      const el = wrap.current?.querySelector<HTMLElement>(".excalidraw");
      if (el || ++tries > 40) clearInterval(t);
      if (el) {
        (document.activeElement as HTMLElement | null)?.blur?.();
        el.focus({ preventScroll: true });
      }
    }, 50);
    return () => clearInterval(t);
  }, [editing, full]);

  // Out of the board: a click anywhere else, or Esc when nothing in the board is using it.
  useEffect(() => {
    if (!editing && !full) return;
    const done = () => {
      setEditing(false);
      setFull(false);
      void flush().then(() => {
        if (id && !pending.current && !saving.current) {
          api.note(id).then((n) => {
            if (!mounted.current || pending.current || saving.current) return;
            stamp.current = n.updated;
            setNote(n);
          }).catch(() => {});
        }
      });
    };
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (full || wrap.current?.contains(t) || t.closest?.(".excalidraw-modal-container, .excalidraw .popover, [data-radix-popper-content-wrapper]")) return;
      done();
    };
    const key = (e: KeyboardEvent) => {
      // Space is Excalidraw's hand (hold and drag to pan); the page must not scroll with it.
      if (e.key === " " && wrap.current?.contains(document.activeElement) && !(document.activeElement as HTMLElement | null)?.matches?.("textarea, input")) e.preventDefault();
      if (e.key !== "Escape" || !wrap.current?.contains(document.activeElement)) return;
      // Only while typing a label does Esc stay with Excalidraw (those containers are always in its DOM).
      if (full && !document.querySelector("textarea.excalidraw-wysiwyg")) return void setFull(false);
      // Excalidraw uses Esc to drop a selection or leave text first; a second Esc with nothing going on leaves.
      if (document.querySelector("textarea.excalidraw-wysiwyg")) return;
      setTimeout(done, 0);
    };
    document.addEventListener("pointerdown", down, true);
    // Capture: Excalidraw stops Esc from bubbling.
    document.addEventListener("keydown", key, true);
    return () => {
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("keydown", key, true);
    };
  }, [editing, flush, id, full]);

  const makeNew = async () => {
    if (!editor.isEditable) return;
    const page = (extension.options as CanvasEmbedOptions).page();
    try {
      const n = await api.createNote({ unique: true, kind: "canvas", title: page?.title ? t("notes.editor.canvas.newTitleFromPage", { page: page.title }) : t("notes.editor.canvas.defaultName"), parentId: page?.id ?? null });
      window.dispatchEvent(new Event("etude:notes-changed"));
      updateAttributes({ id: n.id, title: n.title });
      setNote(n);
      setEditing(true);
    } catch (e) {
      toast.error(t("notes.editor.canvas.createError", { error: (e as Error).message }));
    }
  };

  const height = rs.height ?? DEFAULT_H;
  const title = note && note !== "missing" ? note.title.trim() || t("notes.editor.canvas.untitled") : t("notes.editor.canvas.defaultName");
  const showBoard = (editing && editable) || full;
  return (
    <NodeViewWrapper ref={(el: HTMLDivElement | null) => ((rs.box as any).current = el, (wrap.current = el))} className={cn("note-cards note-canvas", selected && "is-on", showBoard && "is-editing", full && "is-full", rs.resizing && "is-resizing")} style={{ width: rs.width ?? undefined }} onDragStart={(e: React.DragEvent) => showBoard && e.preventDefault()}>
      {note && note !== "missing" && (
        <div className="note-canvas-acts" contentEditable={false}>
          <button
            type="button"
            onClick={() => {
              if (editable) setEditing(true);
              setFull((f) => !f);
            }}
            className="note-canvas-act"
            title={full ? t("notes.editor.common.backIntoPageEsc", { key: "Esc" }) : editable ? t("notes.editor.canvas.drawFullScreen") : t("notes.editor.canvas.viewFullScreen")}
            aria-label={full ? t("notes.editor.common.backIntoPage") : t("notes.editor.common.fullScreen")}
          >
            {full ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
          {!full && (
            <button type="button" onClick={() => void flush().then(() => navigate(`/notes?id=${encodeURIComponent(note.id)}`))} className="note-canvas-act" title={t("notes.editor.common.openTitle", { title })} aria-label={t("notes.editor.common.openTitle", { title })}>
              <ArrowUpRight className="size-4" />
            </button>
          )}
        </div>
      )}
      {!id ? (
        editable ? (
          <Picker onNew={() => void makeNew()} onPick={(n) => updateAttributes({ id: n.id, title: n.title })} onCancel={() => deleteNode()} />
        ) : (
          <div className="note-canvas-empty" contentEditable={false}>{t("notes.editor.canvas.emptyReadOnly")}</div>
        )
      ) : note === "missing" ? (
        <div className="note-canvas-empty" contentEditable={false}>{t("notes.editor.canvas.missing")}</div>
      ) : note === null ? (
        <div className="note-canvas-empty" contentEditable={false} style={{ height }}>{t("notes.editor.common.loading")}</div>
      ) : showBoard ? (
        <div className="note-cards-frame" contentEditable={false} style={full ? undefined : { height }}>
          <CanvasBoard key={`${id}:${rev}`} canvasId={id} scene={note.scene!} onChange={editable ? queue : () => {}} name={title} embedded readOnly={!editable} />
        </div>
      ) : (
        <button type="button" className="note-cards-frame note-canvas-rest" contentEditable={false} style={{ height }} onClick={() => editable && setEditing(true)} aria-label={editable ? t("notes.editor.canvas.drawOnAria", { title }) : title}>
          <Preview scene={note.scene!} dark={dark} />
        </button>
      )}
      {editable && rs.handles}
    </NodeViewWrapper>
  );
}

export const CanvasEmbed = Node.create<CanvasEmbedOptions>({
  name: "canvasEmbed",
  group: "block",
  atom: true,
  // Moved with the ⋮⋮ grip only: a draggable block turned every stroke on the board into a drag of the block.
  draggable: false,
  selectable: true,
  addOptions() {
    return { page: () => null };
  },
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.dataset.canvas || null },
      title: { default: "", parseHTML: (el: HTMLElement) => el.dataset.title || "" },
      ...RESIZE_ATTRS,
    };
  },
  parseHTML: () => [{ tag: "div[data-etude-canvas]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-etude-canvas": "", "data-canvas": node.attrs.id ?? "", "data-title": node.attrs.title ?? "" })],
  addNodeView() {
    // Everything inside the board is Excalidraw's: ProseMirror leaves its events and DOM changes alone.
    return ReactNodeViewRenderer(CanvasView, {
      // Keys too while you draw: the focus is in the board, and a key reaching the page would replace the block.
      stopEvent: ({ event }) => !!(event.target as HTMLElement | null)?.closest?.(".note-canvas-board, .note-cards-setup") || (event.type.startsWith("key") && !!document.activeElement?.closest?.(".note-canvas-board")),
      ignoreMutation: () => true,
    });
  },
  addCommands() {
    return { insertCanvasEmbed: (attrs = {}) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) };
  },
});
