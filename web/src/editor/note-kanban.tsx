// /kanban: a board inside a page. The board is a note of its own (kind "kanban", in the folder you pick when you
// make it), and the page holds a portal that shows it live: add cards, drag them, open them, right there. ↗ opens
// the board on its own. Edits save to the board, so they show wherever it is.
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ArrowUpRight, Folder, KanbanSquare } from "lucide-react";
import { api, ApiError, type KanbanBoard, type Note, type NoteSummary } from "@/lib/api";
import { jsonFetch } from "@/lib/http";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { t as tr, useI18n } from "@/lib/i18n";
import { KanbanView, type CardEditorProps } from "./kanban-board";
import { KANBAN_CHANGED, kanbanChanged, latestBoard, markBoardSaved, saveBoardPatch, syncLatestBoard } from "./kanban-events";
import type { NoteLinkOptions } from "./note-link";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    kanbanEmbed: { insertKanban: (attrs?: { id?: string | null; title?: string }) => ReturnType };
  }
}

export interface KanbanEmbedOptions {
  /** The page the block is in (its folder is where a new board goes by default). */
  page(): { id: string; title: string } | null;
  /** Where [[links]] on a card's page find and open pages. */
  links(): NoteLinkOptions | null;
  /** Renders the NoteEditor inside an open card sheet (injected to break the kanban-board → note-editor cycle). */
  renderEditor?(props: CardEditorProps): ReactNode;
}

const SAVE_MS = 500;
const noLinks: NoteLinkOptions = { pages: () => [], create: async (title) => ({ id: "", title, icon: null, path: "" }), open: () => {}, titleOf: () => null };
const display = (n: { title: string }) => n.title.trim() || tr("notes.editor.common.untitled");

type Template = "basic" | "week" | "empty";
const TEMPLATES: { id: Template; name: string; hint: string; cols: number[] }[] = [
  { id: "basic", name: "To do · Doing · Done", hint: "The usual three", cols: [2, 1, 3] },
  { id: "week", name: "A week", hint: "Mon to Weekend", cols: [1, 0, 1, 0, 1] },
  { id: "empty", name: "Empty", hint: "Make your own columns", cols: [] },
];

/** The prompt a new /kanban block shows: a new board (its name, the folder it lives in, how it starts) or one you have. */
function Setup({ pageId, onMade, onPick, onCancel }: { pageId: string | null; onMade(n: Note): void; onPick(n: NoteSummary): void; onCancel(): void }) {
  const { t } = useI18n();
  const [list, setList] = useState<NoteSummary[] | null>(null);
  const [mode, setMode] = useState<"new" | "existing">("new");
  const [name, setName] = useState("");
  const [folder, setFolder] = useState<string | null | undefined>(undefined);
  const [tpl, setTpl] = useState<Template>("basic");
  const [busy, setBusy] = useState(false);
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => void api.notes().then(setList).catch(() => setList([])), []);
  useEffect(() => void (mode === "new" && nameRef.current?.focus()), [mode]);
  const by = useMemo(() => new Map((list ?? []).map((n) => [n.id, n])), [list]);
  const folders = useMemo(() => (list ?? []).filter((n) => n.kind === "folder" && !n.archived), [list]);
  const depth = (n: NoteSummary) => {
    let d = 0;
    const seen = new Set<string>();
    for (let p = n.parentId ? by.get(n.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? by.get(p.parentId) : undefined) {
      seen.add(p.id);
      d++;
    }
    return d;
  };
  const pathOf = (id: string | null) => {
    const out: string[] = [];
    const seen = new Set<string>();
    for (let p = id ? by.get(id) : undefined; p && !seen.has(p.id); p = p.parentId ? by.get(p.parentId) : undefined) {
      seen.add(p.id);
      out.unshift(display(p));
    }
    return out.length ? out.join(" / ") : t("notes.editor.kanban.notebookRoot");
  };
  // The page's own folder by default.
  const pageFolder = useMemo(() => {
    const page = pageId ? by.get(pageId) : undefined;
    const seen = new Set<string>();
    for (let p = page?.parentId ? by.get(page.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? by.get(p.parentId) : undefined) {
      seen.add(p.id);
      if (p.kind === "folder") return p.id;
    }
    return null;
  }, [by, pageId]);
  const where = folder === undefined ? pageFolder : folder;
  const boards = (list ?? []).filter((n) => n.kind === "kanban" && !n.archived);
  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const n = await api.createNote({ kind: "kanban", title: name.trim() || t("notes.editor.kanban.untitledBoard"), parentId: where, template: tpl });
      window.dispatchEvent(new Event("etude:notes-changed"));
      toast.success(t("notes.editor.kanban.savedInToast", { path: pathOf(where) }));
      onMade(n);
    } catch (e) {
      setBusy(false);
      toast.error(t("notes.editor.kanban.createError", { error: (e as Error).message }));
    }
  };
  return (
    <div className="kb-setup" contentEditable={false} onKeyDown={(e) => e.key === "Escape" && (e.preventDefault(), onCancel())}>
      <div className="kb-setup-head">
        <b>{mode === "new" ? t("notes.editor.kanban.newKanban") : t("notes.editor.kanban.addBoard")}</b>
        <div className="kb-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === "new"} className={cn(mode === "new" && "is-on")} onClick={() => setMode("new")}>{t("notes.editor.kanban.tabNew")}</button>
          <button type="button" role="tab" aria-selected={mode === "existing"} className={cn(mode === "existing" && "is-on")} onClick={() => setMode("existing")}>{t("notes.editor.kanban.tabExisting")}</button>
        </div>
      </div>
      {mode === "new" ? (
        <div className="kb-setup-body">
          <label className="kb-field">{t("notes.editor.kanban.nameLabel")}</label>
          <input ref={nameRef} className="kb-input" value={name} placeholder={t("notes.editor.kanban.untitledBoard")} spellCheck={false} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (e.preventDefault(), void create())} />
          <label className="kb-field">{t("notes.editor.kanban.saveInLabel")}</label>
          <div className="kb-folders" role="listbox" aria-label={t("notes.editor.kanban.folderAria")}>
            <button type="button" role="option" aria-selected={where === null} className={cn("kb-folder", where === null && "is-on")} onClick={() => setFolder(null)}>
              <Folder className="size-4" /> {t("notes.editor.kanban.notebookRoot")} <span className="kb-folder-tag">{where === null ? "✓" : t("notes.editor.kanban.topLevelTag")}</span>
            </button>
            {folders.map((f) => (
              <button key={f.id} type="button" role="option" aria-selected={where === f.id} className={cn("kb-folder", where === f.id && "is-on")} style={{ paddingLeft: 10 + (depth(f) + 1) * 16 }} onClick={() => setFolder(f.id)}>
                <Folder className="size-4" /> <span className="truncate">{display(f)}</span>
                <span className="kb-folder-tag">{where === f.id ? "✓" : f.id === pageFolder ? t("notes.editor.kanban.thisPageFolderTag") : ""}</span>
              </button>
            ))}
          </div>
          <label className="kb-field">{t("notes.editor.kanban.startWithLabel")}</label>
          <div className="kb-tpls">
            {TEMPLATES.map((item) => (
              <button key={item.id} type="button" className={cn("kb-tpl", tpl === item.id && "is-on")} onClick={() => setTpl(item.id)}>
                <span className={cn("kb-tpl-mini", !item.cols.length && "is-empty")}>
                  {item.cols.map((n, i) => (
                    <i key={i}>{Array.from({ length: n }, (_, j) => <b key={j} />)}</i>
                  ))}
                </span>
                <span className="kb-tpl-name">{t(`notes.editor.kanban.tpl.${item.id}Name`)}</span>
                <span className="kb-tpl-hint">{t(`notes.editor.kanban.tpl.${item.id}Hint`)}</span>
              </button>
            ))}
          </div>
          <div className="kb-setup-foot">
            <span className="kb-path">{pathOf(where)} / <b>{name.trim() || t("notes.editor.kanban.untitledBoard")}</b></span>
            <button type="button" className="kb-btn is-ghost" onClick={onCancel}>{t("notes.editor.common.cancel")}</button>
            <button type="button" className="kb-btn" disabled={busy} onClick={() => void create()}>{t("notes.editor.kanban.createAndAdd")}</button>
          </div>
        </div>
      ) : (
        <div className="kb-setup-body">
          {list === null ? (
            <div className="kb-muted">{t("notes.editor.common.loading")}</div>
          ) : boards.length ? (
            <div className="kb-existing">
              {boards.map((b) => (
                <button key={b.id} type="button" className="kb-exrow" onClick={() => onPick(b)}>
                  <KanbanSquare className="size-4" />
                  <span className="min-w-0 flex-1 text-left">
                    <b className="block truncate">{display(b)}</b>
                    <span className="kb-muted block truncate">{pathOf(b.parentId)}</span>
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="kb-muted">{t("notes.editor.kanban.noBoardsYet")}</div>
          )}
          <div className="kb-setup-foot">
            <span className="kb-path">{t("notes.editor.kanban.pickBoardHint")}</span>
            <button type="button" className="kb-btn is-ghost" onClick={onCancel}>{t("notes.editor.common.cancel")}</button>
          </div>
        </div>
      )}
    </div>
  );
}

/** A board, kept current and saved: used by the portal (the full view keeps its own through the page's saver). */
export function useBoardNote(id: string | null) {
  const [note, setNote] = useState<Note | null | "missing">(null);
  const me = useRef(Math.random().toString(36).slice(2));
  const pending = useRef<KanbanBoard | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlight = useRef<Promise<void> | null>(null);
  const keepaliveReq = useRef(false);
  const mounted = useRef(true);
  const saving = useRef(false);
  const stamp = useRef<string | null>(null);
  const lastEdit = useRef(0);
  const loadSeq = useRef(0);
  const load = useCallback(() => {
    const seq = ++loadSeq.current;
    if (!id) {
      stamp.current = null;
      return setNote(null);
    }
    api
      .note(id)
      .then((n) => {
        if (!mounted.current || seq !== loadSeq.current) return;
        if (n.kind !== "kanban" || n.archived) {
          stamp.current = null;
          setNote("missing");
          return;
        }
        if (pending.current || saving.current) {
          setNote((cur) => (cur && cur !== "missing" ? { ...n, board: pending.current ?? cur.board } : { ...n, board: pending.current ?? n.board }));
          return;
        }
        stamp.current = n.updated;
        if (n.board && !syncLatestBoard(n.id, n.board, n.updated)) {
          setNote({ ...n, board: latestBoard(n.id) ?? n.board });
          return;
        }
        setNote(n);
      })
      .catch(() => mounted.current && seq === loadSeq.current && setNote("missing"));
  }, [id]);
  useEffect(load, [load]);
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
            const b = pending.current;
            pending.current = null;
            const useKeepalive = keepaliveReq.current;
            keepaliveReq.current = false;
            try {
              const n = await saveBoardPatch(targetId, { board: b }, async (patch) => {
                if (useKeepalive && new TextEncoder().encode(JSON.stringify(patch)).byteLength < 56_000) {
                  const { res, data } = await jsonFetch<Note & { error?: string }>("PATCH", `/api/notes/${encodeURIComponent(targetId)}`, patch, { keepalive: true });
                  if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
                  return data as Note;
                }
                return api.updateNote(targetId, patch);
              });
              if (!n) continue;
              stamp.current = n.updated;
              loadSeq.current++;
              if (!pending.current) {
                if (markBoardSaved(targetId, n.updated, n.board ?? b, b) && mounted.current) {
                  setNote((cur) => (cur && cur !== "missing" ? { ...cur, updated: n.updated, board: n.board ?? b } : cur));
                }
              }
            } catch (e) {
              if (!pending.current) {
                pending.current = b;
                toast.error(tr("notes.editor.kanban.saveError", { error: (e as Error).message }));
                break;
              }
              toast.error(tr("notes.editor.kanban.saveError", { error: (e as Error).message }));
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
  const change = useCallback(
    (b: KanbanBoard) => {
      loadSeq.current++;
      setNote((cur) => (cur && cur !== "missing" ? { ...cur, board: b } : cur));
      pending.current = b;
      lastEdit.current = Date.now();
      if (id) kanbanChanged(id, b, me.current, { updated: stamp.current, dirty: true });
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => void flush(), SAVE_MS);
    },
    [flush, id],
  );
  // Another place in this window changed it: follow. Coming back to the window: read it again (the CLI, an agent).
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail as { id: string; board: KanbanBoard; from: string };
      if (d.id === id && d.from !== me.current) setNote((cur) => (cur && cur !== "missing" ? { ...cur, board: d.board } : cur));
    };
    const back = () => document.visibilityState === "visible" && !pending.current && !saving.current && Date.now() - lastEdit.current > 1500 && load();
    window.addEventListener(KANBAN_CHANGED, h);
    window.addEventListener("focus", back);
    return () => {
      window.removeEventListener(KANBAN_CHANGED, h);
      window.removeEventListener("focus", back);
    };
  }, [id, load]);
  return { note, change, flush, me: me.current };
}

function KanbanBlock({ node, updateAttributes, deleteNode, selected, extension, editor }: NodeViewProps) {
  const { t } = useI18n();
  const editable = editor.isEditable;
  const id = (node.attrs.id as string | null) || null;
  const opts = extension.options as KanbanEmbedOptions;
  const { note, change, flush } = useBoardNote(id);
  const [fresh, setFresh] = useState(false);
  const [path, setPath] = useState("");
  useEffect(() => {
    if (!note || note === "missing") return;
    let live = true;
    api.notes().then((l) => {
      if (!live) return;
      const by = new Map(l.map((n) => [n.id, n]));
      const out: string[] = [];
      const seen = new Set<string>();
      for (let p = note.parentId ? by.get(note.parentId) : undefined; p && !seen.has(p.id); p = p.parentId ? by.get(p.parentId) : undefined) {
        seen.add(p.id);
        out.unshift(display(p));
      }
      setPath(out.join(" / "));
    }).catch(() => {});
    return () => void (live = false);
  }, [note && note !== "missing" ? note.parentId : null]);
  // The board's name follows a rename, in the block too (exports and links use it).
  useEffect(() => {
    if (editable && note && note !== "missing" && note.title !== node.attrs.title) updateAttributes({ title: note.title });
  }, [editable, note && note !== "missing" ? note.title : null]);
  const title = note && note !== "missing" ? note.title.trim() || t("notes.editor.kanban.untitledBoard") : (node.attrs.title as string) || t("notes.editor.kanban.defaultBoardName");
  const links = opts.links() ?? noLinks;
  return (
    <NodeViewWrapper className={cn("kb-embed", selected && "is-on")}>
      {!id ? (
        editable ? (
          <Setup
            pageId={opts.page()?.id ?? null}
            onMade={(n) => (setFresh(true), updateAttributes({ id: n.id, title: n.title }))}
            onPick={(n) => updateAttributes({ id: n.id, title: n.title })}
            onCancel={() => deleteNode()}
          />
        ) : (
          <div className="kb-embed-empty" contentEditable={false}>{t("notes.editor.kanban.emptyReadOnly")}</div>
        )
      ) : note === "missing" ? (
        <div className="kb-embed-empty" contentEditable={false}>{t("notes.editor.kanban.missing")}</div>
      ) : note === null ? (
        <div className="kb-embed-empty" contentEditable={false}>{t("notes.editor.common.loading")}</div>
      ) : (
        <div className="kb-embed-inner" contentEditable={false}>
          <div className="kb-embed-head">
            <KanbanSquare className="size-4 kb-embed-icon" />
            <b className="truncate">{title}</b>
            <span className="kb-muted truncate">{path || t("notes.editor.kanban.notebookRoot")}</span>
            <span className="flex-1" />
            <button type="button" className="kb-btn is-ghost" title={t("notes.editor.common.openTitle", { title })} onClick={() => void flush().then(() => navigate(`/notes?id=${encodeURIComponent(note.id)}`))}>
              <ArrowUpRight className="size-4" /> {t("notes.editor.common.open")}
            </button>
          </div>
          <KanbanView boardId={note.id} boardTitle={title} board={note.board!} onChange={change} links={links} compact startAdding={editable && fresh} readOnly={!editable} renderEditor={opts.renderEditor} />
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const KanbanEmbed = Node.create<KanbanEmbedOptions>({
  name: "kanbanEmbed",
  group: "block",
  atom: true,
  // Moved with the ⋮⋮ grip only: dragging a card must never drag the block.
  draggable: false,
  selectable: true,
  addOptions() {
    return { page: () => null, links: () => null };
  },
  addAttributes() {
    return {
      id: { default: null, parseHTML: (el: HTMLElement) => el.dataset.kanban || null },
      title: { default: "", parseHTML: (el: HTMLElement) => el.dataset.title || "" },
    };
  },
  parseHTML: () => [{ tag: "div[data-etude-kanban]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-etude-kanban": "", "data-kanban": node.attrs.id ?? "", "data-title": node.attrs.title ?? "" })],
  addNodeView() {
    // The board and the prompt are their own: ProseMirror leaves their events (keys, pointer, typing) and DOM alone.
    return ReactNodeViewRenderer(KanbanBlock, {
      stopEvent: ({ event }) => !!(event.target as HTMLElement | null)?.closest?.(".kb-embed-inner, .kb-setup"),
      ignoreMutation: () => true,
    });
  },
  addCommands() {
    return { insertKanban: (attrs = {}) => ({ commands }) => commands.insertContent({ type: this.name, attrs }) };
  },
});
