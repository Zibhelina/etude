// /canvas: a canvas inside a page. The canvas is a note of its own (in the tree, under the page), and the page
// holds a block that shows it. At rest the block is a picture of the drawing, so the page scrolls normally; click
// it and it becomes the live board right there. Click outside (or Esc) and it's a picture again. Edits save to
// the canvas, so they show wherever the canvas is.
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Maximize2, Minimize2 } from "lucide-react";
import { api, ApiError, type CanvasScene, type Note, type NoteSummary } from "@/lib/api";
import { Action } from "@/components/ui/workspace";
import { copyScene, createEditorWriters, draftRecoveryActions, missingEditorTarget, saveEditorPatch } from "@/lib/local-save";
import { sceneSaved } from "@/lib/note-saver";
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

const writers = createEditorWriters<CanvasScene, Note>({
  delay: SAVE_MS,
  recovery: {
    kind: "canvas",
    create: (scene, title) => api.createNote({ kind: "canvas", title, scene }),
    copy: copyScene,
  },
  error: (error) => toast.error(tr("notes.editor.canvas.saveError", { error: error.message })),
  async save(id, scene, base, keepalive) {
    const saved = await saveEditorPatch(id, { scene, base }, keepalive, api.updateNote, ApiError);
    if (saved.archived || !saved.scene) throw new ApiError(tr("notes.editor.canvas.missing"), 404);
    sceneSaved(scene);
    return saved;
  },
});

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
  const loadSeq = useRef(0);
  const target = useRef(id);
  target.current = id;
  const stamp = useRef<string | null>(null);
  const busy = useCallback(() => {
    const writer = writers.get(id);
    return writer?.pending || !!writer?.inFlight.current;
  }, [id]);
  const inViewRef = useRef(typeof IntersectionObserver === "undefined");

  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);

  const subscribe = useCallback((notify: () => void) => id ? writers.attach(id, (saved) => {
    loadSeq.current++;
    stamp.current = saved.updated;
    setNote(saved);
  }, notify) : () => {}, [id]);
  const showBoard = (editing && editable) || full;
  // The live surface owns its strokes. Only previews and recovery controls need updates.
  const visibleDraft = useSyncExternalStore(subscribe, () => {
    const pending = writers.get(id)?.draft;
    return pending && (!showBoard || pending.conflict || pending.failure) ? pending : null;
  });
  const draft = visibleDraft ?? writers.get(id)?.draft;
  const conflict = draft?.conflict ?? draft?.failure;
  useEffect(() => {
    if (draft?.missing) {
      setFull(false);
      setEditing(false);
    }
  }, [draft?.missing]);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    if (!id) {
      stamp.current = null;
      return setNote(null);
    }
    const writer = writers.get(id);
    try {
      const n = await api.note(id);
      if (seq !== loadSeq.current) return;
      if (n.kind !== "canvas" || n.archived) throw new ApiError(tr("notes.editor.canvas.missing"), 404);
      writer?.observe(n.updated);
      stamp.current = n.updated;
      setNote(n);
    } catch (error) {
      if (seq !== loadSeq.current) return;
      // Offline or a busy server: what's on screen stays, and the canvas is read again below.
      if (!missingEditorTarget(error)) return;
      writer?.missing(error);
      setNote("missing");
    }
  }, [id]);
  useEffect(() => {
    void load();
    const retry = () => {
      if (id && !stamp.current && !busy()) void load();
    };
    window.addEventListener("focus", retry);
    window.addEventListener("online", retry);
    return () => {
      loadSeq.current++;
      window.removeEventListener("focus", retry);
      window.removeEventListener("online", retry);
    };
  }, [id, load, busy]);

  // Discard and save-as-new both retire the old surface in every mounted copy.
  const hadConflict = useRef<string | null>(null);
  useEffect(() => {
    if (id && !draft && hadConflict.current === id) {
      setEditing(false);
      setFull(false);
      setNote(null);
      void load();
    }
    hadConflict.current = conflict ? id : null;
  }, [id, conflict, draft, load]);

  // Reload when the canvas changes outside this block (CLI, an agent, another tab), even if left open.
  useEffect(() => {
    if (!id || isLocal()) return;
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible" || busy() || !stamp.current) return;
      checking = true;
      const seq = loadSeq.current;
      try {
        const { updated } = await api.noteStamp(id);
        if (!live || seq !== loadSeq.current || updated === stamp.current || busy()) return;
        const latest = await api.note(id);
        if (!live || seq !== loadSeq.current || busy()) return;
        writers.get(id)?.observe(latest.updated);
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
    window.addEventListener("online", now);
    window.addEventListener("etude:notes-changed", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      live = false;
      io?.disconnect();
      clearInterval(iv);
      window.removeEventListener("focus", now);
      window.removeEventListener("online", now);
      window.removeEventListener("etude:notes-changed", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [id, busy]);

  const flush = useCallback((opts?: { keepalive?: boolean }) => writers.get(id)?.flush(opts) ?? Promise.resolve(), [id]);
  useEffect(() => {
    if (!id) return;
    const onUnload = () => void flush({ keepalive: true });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void flush({ keepalive: true });
    };
    window.addEventListener("pagehide", onUnload);
    if (!isLocal()) window.addEventListener("beforeunload", onUnload);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onUnload);
      window.removeEventListener("beforeunload", onUnload);
      document.removeEventListener("visibilitychange", onVisibility);
      onUnload();
    };
  }, [flush, id]);

  const queue = useCallback((scene: CanvasScene | (() => Promise<CanvasScene>), preview?: CanvasScene) => {
    const writer = writers.get(id);
    if (!editableRef.current || !writer || target.current !== id || writer.draft?.recovering) return;
    if (!writer.draft && (!note || note === "missing" || note.id !== id)) return;
    loadSeq.current++;
    // The exact preview object owns any pending picture bytes in sceneForBoard.
    const base = writer.draft?.base ?? stamp.current ?? (note && note !== "missing" ? note.updated : null);
    if (!base) return;
    const title = (note && note !== "missing" && note.title) || node.attrs.title || tr("notes.editor.canvas.defaultName");
    if (typeof scene === "function") writer.queue(base, scene, { prepare: true, preview, title });
    else writer.queue(base, () => scene, { preview: scene, title });
  }, [id, note, node.attrs.title]);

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
      const seq = loadSeq.current;
      void flush().then(() => {
        if (id && seq === loadSeq.current && !busy()) void load();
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
  }, [editing, flush, id, full, busy, load]);

  const makeNew = async () => {
    if (!editor.isEditable) return;
    const page = (extension.options as CanvasEmbedOptions).page();
    try {
      const n = await api.createNote({ unique: true, kind: "canvas", title: page?.title ? t("notes.editor.canvas.newTitleFromPage", { page: page.title }) : t("notes.editor.canvas.defaultName"), parentId: page?.id ?? null });
      window.dispatchEvent(new Event("etude:notes-changed"));
      updateAttributes({ id: n.id, title: n.title });
      stamp.current = n.updated;
      setNote(n);
      setEditing(true);
    } catch (e) {
      toast.error(t("notes.editor.canvas.createError", { error: (e as Error).message }));
    }
  };

  const height = rs.height ?? DEFAULT_H;
  const title = note && note !== "missing" ? note.title.trim() || t("notes.editor.canvas.untitled") : t("notes.editor.canvas.defaultName");
  const writer = writers.get(id);
  const scene = draft?.preview ?? (note && note !== "missing" && note.id === id ? note.scene : null);
  const actions = writer && draft && conflict && id ? draftRecoveryActions(t, toast, {
    newNote: t("notes.menu.newCanvas"),
    busy: !!(draft.recovering || writer.inFlight.current),
    read: async () => copyScene(draft.preview ?? await draft.read(), draft.title),
    discard: () => writer.discard(draft),
    save: async () => {
      const saved = await writer.recover(draft, node.attrs.title || title);
      if (!saved) return;
      window.dispatchEvent(new window.Event("etude:notes-changed"));
      if (target.current === id && editor.isEditable && !editor.isDestroyed && wrap.current?.isConnected) {
        updateAttributes({ id: saved.id, title: saved.title });
      }
    },
  }) : null;
  return (
    <NodeViewWrapper ref={(el: HTMLDivElement | null) => ((rs.box as any).current = el, (wrap.current = el))} className={cn("note-cards note-canvas", selected && "is-on", showBoard && "is-editing", full && "is-full", rs.resizing && "is-resizing")} style={{ width: rs.width ?? undefined }} onDragStart={(e: React.DragEvent) => showBoard && e.preventDefault()}>
      {actions && (
        <div role="alert" contentEditable={false} className="note-cards-setup flex flex-wrap items-center gap-2 p-3 text-sm">
          <span>{draft?.missing ? t("notes.editor.canvas.missing") : t("notes.save.error")}</span>
          {actions.map(({ label, onClick, disabled, destructive }) => (
            <Action key={label} variant="outline" className={cn("h-auto min-h-10 max-w-full whitespace-normal py-2", destructive && "text-destructive")}
              disabled={disabled} onClick={onClick}>{label}</Action>
          ))}
        </div>
      )}
      {note && note !== "missing" && note.id === id && !draft?.missing && (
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
      ) : draft?.missing ? null : !scene && note === "missing" ? (
        <div className="note-canvas-empty" contentEditable={false}>{t("notes.editor.canvas.missing")}</div>
      ) : !scene ? (
        <div className="note-canvas-empty" contentEditable={false} style={{ height }}>{t("notes.editor.common.loading")}</div>
      ) : showBoard ? (
        <div className="note-cards-frame" contentEditable={false} style={full ? undefined : { height }}>
          <CanvasBoard key={`${id}:${rev}`} canvasId={id} scene={scene} onChange={queue} onPrepare={queue} name={title} embedded readOnly={!editable || draft?.recovering} />
        </div>
      ) : (
        <button type="button" className="note-cards-frame note-canvas-rest" contentEditable={false} style={{ height }} onClick={() => editable && setEditing(true)} aria-label={editable ? t("notes.editor.canvas.drawOnAria", { title }) : title}>
          <Preview scene={scene} dark={dark} />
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
