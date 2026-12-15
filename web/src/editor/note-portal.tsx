// A portal: a window in a page onto another note. This one opens onto a web file (a note of its own in the tree,
// its HTML its content) and runs it live and sandboxed. Edit it through the portal or open it full; the change shows
// through every portal to it. (A canvas's portal is in note-canvas.)
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Code2, RotateCw, Square, SquareDashed } from "lucide-react";
import { api, ApiError, type Note, type NoteSummary } from "@/lib/api";
import { createEditorWriters, saveEditorPatch } from "@/lib/local-save";
import { isLocal } from "@/lib/transport";
import { navigate } from "@/lib/router";
import { Action } from "@/components/ui/workspace";
import { AnyCodeEditor } from "@/components/live-editor";
import { cn } from "@/lib/utils";
import { t as tr, useI18n } from "@/lib/i18n";
import { FullButton, WidgetFrame, useWidgetRoom } from "./note-embed";
import { RESIZE_ATTRS, useResizable } from "./note-resize";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    portal: { insertPortal: (attrs?: { id?: string | null; title?: string }) => ReturnType };
  }
}

export interface PortalOptions {
  /** The page the block is in: a new web file goes inside it. */
  page(): { id: string; title: string } | null;
}

/** Sent with a web file's id whenever it's saved, so every place showing it runs the new version. */
export const WEB_CHANGED = "etude:web-changed";
export const webChanged = (id: string) => window.dispatchEvent(new CustomEvent(WEB_CHANGED, { detail: id }));

const SAVE_MS = 500;

const isMissing = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 410);
const missingTarget = () => new ApiError(tr("notes.editor.portal.missing"), 404);

const writers = createEditorWriters<string, Note>({
  delay: SAVE_MS,
  recovery: {
    kind: "web",
    create: (content, title) => api.createNote({ kind: "web", title, content }),
    clear: id => webNoteCache.delete(id),
  },
  error: (error) => toast.error(tr("notes.editor.portal.saveError", { error: error.message })),
  isMissing,
  async save(id, content, base, keepalive) {
    const note = await saveEditorPatch(id, { content, base }, keepalive, api.updateNote, ApiError);
    if (note.archived || note.kind !== "web") throw missingTarget();
    return note;
  },
  saved(note) {
    rememberWebNote(note);
    webChanged(note.id);
  },
});

const WEB_CACHE_MAX = 64;
const PORTAL_H_MAX = 128;
const webNoteCache = new Map<string, Note>();
const portalHeightCache = new Map<string, number>();

function rememberWebNote(n: Note) {
  webNoteCache.delete(n.id);
  webNoteCache.set(n.id, n);
  while (webNoteCache.size > WEB_CACHE_MAX) {
    const oldest = webNoteCache.keys().next().value;
    if (oldest === undefined) break;
    webNoteCache.delete(oldest);
  }
}

function rememberPortalHeight(id: string, height: number) {
  if (!Number.isFinite(height) || height <= 0) return;
  const rounded = Math.round(height);
  portalHeightCache.delete(id);
  portalHeightCache.set(id, rounded);
  while (portalHeightCache.size > PORTAL_H_MAX) {
    const oldest = portalHeightCache.keys().next().value;
    if (oldest === undefined) break;
    portalHeightCache.delete(oldest);
  }
}

function Picker({ onPick, onNew, onCancel }: { onPick(n: NoteSummary): void; onNew(): void; onCancel(): void }) {
  const { t } = useI18n();
  const [list, setList] = useState<NoteSummary[] | null>(null);
  useEffect(() => void api.notes().then((l) => setList(l.filter((n) => n.kind === "web"))).catch(() => setList([])), []);
  return (
    <div className="note-cards-setup" contentEditable={false}>
      <div className="text-[13px] text-muted-foreground">{t("notes.editor.portal.pickPrompt")}</div>
      <div className="note-canvas-pick">
        <button type="button" onClick={onNew} className="note-canvas-pick-row is-new">{t("notes.editor.portal.newWebFileOption")}</button>
        {list?.map((n) => (
          <button key={n.id} type="button" onClick={() => onPick(n)} className="note-canvas-pick-row">
            <Code2 className="size-4 shrink-0" /> <span className="truncate">{n.title.trim() || t("notes.editor.portal.untitled")}</span>
          </button>
        ))}
      </div>
      <div className="flex justify-end">
        <button type="button" onClick={onCancel} className="note-cards-btn">{t("notes.editor.common.cancel")}</button>
      </div>
    </div>
  );
}

/** A web file's HTML, kept current: it reloads when it's saved anywhere in this window, or when its stamp changes on return. */
export function useWebNote(id: string | null) {
  const cached = id ? (webNoteCache.get(id) ?? null) : null;
  const [note, setNote] = useState<Note | null | "missing">(cached);
  const [unavailable, setUnavailable] = useState(false);
  const seqRef = useRef(0);
  const stampRef = useRef<string | null>(cached?.updated ?? null);
  const checkingRef = useRef(false);
  const load = useCallback(() => {
    const seq = ++seqRef.current;
    if (!id) {
      stampRef.current = null;
      return setNote(null);
    }
    api
      .note(id)
      .then((n) => {
        if (seq !== seqRef.current) return;
        setUnavailable(false);
        if (n.kind !== "web" || n.archived) throw missingTarget();
        writers.get(id)?.observe(n.updated);
        stampRef.current = n.updated;
        rememberWebNote(n);
        setNote((cur) =>
          cur && cur !== "missing" && cur.id === n.id && cur.updated === n.updated && cur.content === n.content && cur.title === n.title ? cur : n,
        );
      })
      .catch((e) => {
        if (seq !== seqRef.current) return;
        stampRef.current = null;
        if (isMissing(e)) {
          webNoteCache.delete(id);
          writers.get(id)?.missing(e);
          setNote("missing");
        } else if (!webNoteCache.has(id)) {
          setUnavailable(true);
        }
      });
  }, [id]);
  useEffect(() => {
    let live = true;
    const hit = id ? (webNoteCache.get(id) ?? null) : null;
    stampRef.current = hit?.updated ?? null;
    if (hit) setNote((cur) => (cur && cur !== "missing" && cur.id === hit.id && cur.updated === hit.updated ? cur : hit));
    checkingRef.current = false;
    load();
    if (!id) {
      return () => {
        live = false;
        seqRef.current++;
      };
    }
    const changed = (e: Event) => (e as CustomEvent).detail === id && load();
    const back = () => {
      if (document.visibilityState !== "visible") return;
      if (!stampRef.current || isLocal()) {
        load();
        return;
      }
      if (checkingRef.current) return;
      checkingRef.current = true;
      const seq = seqRef.current;
      api
        .noteStamp(id)
        .then(({ updated }) => {
          if (!live || seq !== seqRef.current) return;
          if (updated !== stampRef.current) load();
        })
        .catch(() => {
          if (live && seq === seqRef.current) load();
        })
        .finally(() => {
          if (live) checkingRef.current = false;
        });
    };
    window.addEventListener(WEB_CHANGED, changed);
    window.addEventListener("focus", back);
    document.addEventListener("visibilitychange", back);
    return () => {
      live = false;
      seqRef.current++;
      checkingRef.current = false;
      window.removeEventListener(WEB_CHANGED, changed);
      window.removeEventListener("focus", back);
      document.removeEventListener("visibilitychange", back);
    };
  }, [id, load]);
  return [note, setNote, unavailable, load] as const;
}

function PortalView({ node, updateAttributes, deleteNode, selected, extension, editor }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const { id, bare } = node.attrs as { id: string | null; bare: boolean };
  const [editing, setEditing] = useState(false);
  const [run, setRun] = useState(0);
  const rs = useResizable(node.attrs, (a) => editable && updateAttributes(a));
  // Latch once near the viewport so off-screen portals don't load iframes until scrolled close, while keeping state after.
  const [near, setNear] = useState(() => !id || typeof IntersectionObserver === "undefined");
  const active = near || editing || !id;
  useEffect(() => {
    if (active) return;
    const el = rs.box.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setNear(true);
          io.disconnect();
        }
      },
      { rootMargin: "600px 0px" },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [active, rs.box]);
  const [note, setNote, unavailable, reload] = useWebNote(active ? id : null);
  const room = useWidgetRoom(rs.box, `${id}${run}`, editing);
  const subscribe = useCallback((notify: () => void) =>
    id ? writers.attach(id, setNote, notify) : () => {}, [id, setNote]);
  const draft = useSyncExternalStore(subscribe, () => writers.get(id)?.draft ?? null);

  // An archive and an ordinary revision conflict both return 409. Reuse the
  // sequenced GET so a late response cannot replace a newer target or draft.
  useEffect(() => {
    if (draft?.conflict && !draft.missing) reload();
  }, [draft?.conflict, draft?.missing, reload]);

  const recovering = draft?.recovering || !!writers.get(id)?.inFlight.current;
  useEffect(() => {
    // A PATCH can be the first indication that the target disappeared.
    if (!id || !draft?.missing) return;
    webNoteCache.delete(id);
    setNote("missing");
  }, [id, draft?.missing, setNote]);

  useEffect(() => {
    if (!editable) setEditing(false);
  }, [editable]);

  useEffect(() => {
    if (!id || !active || !note || note === "missing" || room.overlay || editing) return;
    const el = rs.box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const record = () => {
      const h = el.offsetHeight;
      if (h > 0) rememberPortalHeight(id, h);
    };
    record();
    const ro = new ResizeObserver(record);
    ro.observe(el);
    return () => ro.disconnect();
  }, [id, active, note, room.overlay, editing, rs.box]);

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

  const edit = (html: string) => {
    if (!editor.isEditable || !note || note === "missing" || note.id !== id) return;
    writers.get(id)?.queue(draft?.base ?? note.updated, () => html, { title: note.title || t("notes.editor.portal.defaultTitle") });
  };

  // Keep the block's title in step with the web file's, for search, export and the start page.
  useEffect(() => {
    if (editable && note && note !== "missing" && note.title !== node.attrs.title) updateAttributes({ title: note.title });
  }, [note, editable]); // eslint-disable-line react-hooks/exhaustive-deps

  const makeNew = async () => {
    if (!editor.isEditable) return;
    const page = (extension.options as PortalOptions).page();
    try {
      const n = await api.createNote({ unique: true, kind: "web", title: page?.title ? t("notes.editor.portal.newTitleFromPage", { page: page.title }) : t("notes.editor.portal.defaultTitle"), parentId: page?.id ?? null });
      window.dispatchEvent(new Event("etude:notes-changed"));
      updateAttributes({ id: n.id, title: n.title });
      setNote(n);
      setEditing(true);
    } catch (e) {
      toast.error(t("notes.editor.portal.createError", { error: (e as Error).message }));
    }
  };

  const edited = draft?.read();
  const html = typeof edited === "string" ? edited : note && note !== "missing" ? note.content ?? "" : "";
  const copyDraft = async () => {
    try {
      await navigator.clipboard.writeText(html);
      toast.success(t("settings.common.copied"));
    } catch (error) {
      toast.error(t("settings.common.copyFailed"), { description: String(error) });
    }
  };
  const target = useRef(id);
  target.current = id;
  const saveDraft = async () => {
    if (!id || !draft) return;
    try {
      const note = await writers.get(id)?.recover(draft, node.attrs.title || draft.title);
      if (!note) return;
      rememberWebNote(note);
      window.dispatchEvent(new window.Event("etude:notes-changed"));
      if (target.current === id && editor.isEditable && !editor.isDestroyed && rs.box.current?.isConnected) {
        updateAttributes({ id: note.id, title: note.title });
      }
    } catch (error) {
      toast.error(t("notes.editor.portal.createError", { error: (error as Error).message }));
    }
  };
  const discard = () => {
    const writer = writers.get(id);
    if (!id || !(draft?.conflict || draft?.failure) || !writer || writer.inFlight.current) return;
    if (window.confirm(t("compose.discard")) && writer.discard(draft)) webChanged(id);
  };
  const title = note && note !== "missing" ? note.title.trim() || t("notes.editor.portal.untitled") : t("notes.editor.portal.defaultTitle");
  return (
    <NodeViewWrapper ref={rs.box} className={cn("note-embed note-html note-portal", bare && !editing && "is-bare", selected && "is-on", editing && "is-editing", rs.resizing && "is-resizing", room.overlay && "is-full")} style={{ width: rs.width ?? undefined, zoom: room.zoom }} data-drag-handle="">
      {(draft?.conflict || draft?.failure) && (
        <div role="alert" contentEditable={false} className="note-cards-setup flex flex-wrap items-center gap-2 p-3 text-sm [&>button]:h-auto [&>button]:min-h-10 [&>button]:max-w-full [&>button]:py-2 [&>button]:whitespace-normal">
          <Action variant="outline" onClick={() => void copyDraft()}>{t("notes.editor.portal.copyDraft")}</Action>
          <Action disabled={recovering} onClick={() => void saveDraft()}>{t("notes.editor.portal.saveDraft")}</Action>
          <Action variant="ghost" className="text-destructive" disabled={recovering} onClick={discard}>
            {draft.missing ? t("notes.editor.portal.discardDraft") : t("editor.common.discard")}
          </Action>
        </div>
      )}
      {!id ? (
        editable ? (
          <Picker onNew={() => void makeNew()} onPick={(n) => updateAttributes({ id: n.id, title: n.title })} onCancel={() => deleteNode()} />
        ) : (
          <div className="note-canvas-empty" contentEditable={false}>{t("notes.editor.portal.emptyReadOnly")}</div>
        )
      ) : !active ? (
        <div className="note-canvas-empty" contentEditable={false} style={{ height: rs.height ?? (id ? portalHeightCache.get(id) : undefined) ?? 160 }}>{node.attrs.title || t("notes.editor.portal.defaultTitle")}</div>
      ) : note === "missing" || draft?.missing ? (
        <div className="note-canvas-empty flex-col gap-3 p-4 text-center" contentEditable={false}>
          <span role="status">{t("notes.editor.portal.missing")}</span>
        </div>
      ) : unavailable ? (
        <div className="note-canvas-empty" contentEditable={false}>{t("notes.graph.loadError")}</div>
      ) : note === null ? (
        <div className="note-canvas-empty" contentEditable={false} style={{ height: rs.height ?? (id ? portalHeightCache.get(id) : undefined) ?? 160 }}>{t("notes.editor.common.loading")}</div>
      ) : (
        <>
          <div className="note-embed-head" contentEditable={false}>
            <button type="button" className="flex min-w-0 items-center gap-2 hover:text-foreground" onClick={() => void flush().then(() => navigate(`/notes?id=${encodeURIComponent(note.id)}`))} title={t("notes.editor.common.openTitle", { title })}>
              <Code2 className="size-3.5 shrink-0" />
              <span className="truncate">{title}</span>
            </button>
            <span className="flex shrink-0 items-center gap-0.5">
              {editable && (
                <button type="button" onClick={() => updateAttributes({ bare: !bare })} className="note-cards-btn" title={bare ? t("notes.editor.portal.showInCardTitle") : t("notes.editor.portal.blendIntoPageTitle")} aria-label={bare ? t("notes.editor.portal.showCardAria") : t("notes.editor.portal.hideCardAria")}>
                  {bare ? <Square className="size-3.5" /> : <SquareDashed className="size-3.5" />}
                </button>
              )}
              <button type="button" onClick={() => setRun((r) => r + 1)} className="note-cards-btn" title={t("notes.editor.embed.runAgainTitle")} aria-label={t("notes.editor.portal.runAgainAria")}>
                <RotateCw className="size-3.5" />
              </button>
              <FullButton room={room} />
              {editable && (
                <button
                  type="button"
                  onClick={() => {
                    if (editing) void flush();
                    setEditing(!editing);
                  }}
                  className="note-cards-btn"
                >
                  {editing ? t("notes.editor.common.done") : t("notes.editor.common.edit")}
                </button>
              )}
              <button type="button" onClick={() => void flush().then(() => navigate(`/notes?id=${encodeURIComponent(note.id)}`))} className="note-cards-btn" title={t("notes.editor.common.openTitle", { title })} aria-label={t("notes.editor.common.openTitle", { title })}>
                <ArrowUpRight className="size-3.5" />
              </button>
            </span>
          </div>
          {editing && editable && !draft?.recovering && (
            <div className="note-embed-code" contentEditable={false} onKeyDown={(e) => e.stopPropagation()} onPaste={(e) => e.stopPropagation()}>
              <AnyCodeEditor value={html} onChange={edit} language="html" minLines={8} className="px-1 py-1" />
            </div>
          )}
          <WidgetFrame room={room} html={html} run={run} height={rs.height} title={title} />
        </>
      )}
      {editable && rs.handles}
    </NodeViewWrapper>
  );
}

export const Portal = Node.create<PortalOptions>({
  name: "portal",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addOptions() {
    return { page: () => null };
  },
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.dataset.note || null },
      title: { default: "", parseHTML: (el: HTMLElement) => el.dataset.title || "" },
      /** No card around it: the web file sits on the page like its own text; the toolbar shows on hover. */
      bare: { default: false, parseHTML: (el: HTMLElement) => el.dataset.bare === "true" },
      ...RESIZE_ATTRS,
    };
  },
  parseHTML: () => [{ tag: "div[data-etude-portal]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-etude-portal": "", "data-note": node.attrs.id ?? "", "data-title": node.attrs.title ?? "", ...(node.attrs.bare ? { "data-bare": "true" } : {}) })],
  addNodeView() {
    return ReactNodeViewRenderer(PortalView, {
      stopEvent: ({ event }) => !!(event.target as HTMLElement | null)?.closest?.(".note-embed-code, .note-cards-setup, .note-canvas-empty"),
    });
  },
  addCommands() {
    return { insertPortal: (attrs = {}) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) };
  },
});
