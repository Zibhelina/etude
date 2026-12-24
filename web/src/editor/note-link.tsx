// [[Page links]]: an inline node that points at another page by id and keeps the title it was written with,
// so a link to a page that doesn't exist yet resolves once a page gets that name. Typing [[ opens a page
// picker (filter by typing, Enter picks, or makes a new page with that title). Clicking a link opens it.
import { NoteIcon } from "./note-icon";
import { Node, mergeAttributes, type Editor, type Range } from "@tiptap/core";
import { ReactNodeViewRenderer, NodeViewWrapper, type NodeViewProps } from "@tiptap/react";
import Suggestion, { type SuggestionProps } from "@tiptap/suggestion";
import { PluginKey, type EditorState } from "@tiptap/pm/state";
import { createSuggestionPortal } from "@/editor/suggestion-portal";
import { useEffect, useRef, useState } from "react";
import { ExternalLink, Table2 } from "lucide-react";
import { toast } from "sonner";
import { Popover, PopoverAnchor } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { api } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { t as tr, useI18n } from "@/lib/i18n";

export interface PageRef {
  id: string;
  title: string;
  icon: string | null;
  /** Where it sits ("Algorithms › Week 1"). */
  path: string;
}

export interface NoteLinkOptions {
  /** Pages to offer for a query (filtered and ranked). */
  pages(query: string): PageRef[];
  /** Makes a page with this title and returns it. */
  create(title: string): Promise<PageRef>;
  /** Opens a page. */
  open(id: string): void;
  /** The current title of a page, so links follow renames. */
  titleOf(id: string): string | null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteLink: { insertNoteLink: (attrs: { id: string | null; title: string; label?: string | null }) => ReturnType };
  }
}

const dbLinkIds = new Set<string>();
const dbLinkListeners = new Set<() => void>();
let dbLinkLoaded = false;
let dbLinkFetch: Promise<void> | null = null;
let dbLinkEpoch = 0;

function refreshDatabaseLinkIds(force = false) {
  if (!force && (dbLinkLoaded || dbLinkFetch)) return;
  const run = ++dbLinkEpoch;
  dbLinkFetch = api
    .databases()
    .then((list) => {
      if (run !== dbLinkEpoch) return;
      dbLinkIds.clear();
      for (const n of list) {
        if (n.kind === "database" && !n.archived) dbLinkIds.add(n.id);
      }
      dbLinkLoaded = true;
      dbLinkListeners.forEach((fn) => fn());
    })
    .catch(() => {
      // Allow clean retry on next mount or change event.
    })
    .finally(() => {
      if (run === dbLinkEpoch) dbLinkFetch = null;
    });
}

function onNotesChangedForDbLinks() {
  dbLinkLoaded = false;
  refreshDatabaseLinkIds(true);
}

function useIsDatabaseLink(id: string | null, active: boolean): boolean {
  const [match, setMatch] = useState(() => (active && id ? dbLinkIds.has(id) : false));
  useEffect(() => {
    if (!active || !id) {
      setMatch(false);
      return;
    }
    const sync = () => setMatch(dbLinkIds.has(id));
    sync();
    const first = dbLinkListeners.size === 0;
    dbLinkListeners.add(sync);
    if (first) window.addEventListener("etude:notes-changed", onNotesChangedForDbLinks);
    refreshDatabaseLinkIds();
    return () => {
      dbLinkListeners.delete(sync);
      if (dbLinkListeners.size === 0) {
        window.removeEventListener("etude:notes-changed", onNotesChangedForDbLinks);
        dbLinkEpoch++;
        dbLinkFetch = null;
        dbLinkLoaded = false;
      }
    };
  }, [id, active]);
  return match;
}

function linkAloneInParagraph(editor: Editor, pos: number): { before: number; after: number } | null {
  const docSize = editor.state.doc.content.size;
  if (pos < 0 || pos > docSize) return null;
  const $pos = editor.state.doc.resolve(pos);
  if ($pos.parent.type.name !== "paragraph") return null;
  const targetOffset = pos - $pos.start();
  let alone = true;
  $pos.parent.forEach((child, offset) => {
    if (offset === targetOffset) return;
    if (!child.isText || (child.text ?? "").trim() !== "") alone = false;
  });
  return alone ? { before: $pos.before($pos.depth), after: $pos.after($pos.depth) } : null;
}

function LinkView({ node, extension, editor, getPos }: NodeViewProps) {
  const { t } = useI18n();
  const opts = extension.options as NoteLinkOptions;
  const editable = editor.isEditable;
  const id = node.attrs.id as string | null;
  const current = id ? opts.titleOf(id) : null;
  const label = (node.attrs.label as string | null) || current || (node.attrs.title as string);
  // A link to a file in a folder on this computer names a place on disk: it's followed as it is (the tree only knows
  // the folders that are unfolded, so the file may not be in the list), and never taken for a page to make.
  const onDisk = !!id && id.startsWith("fs:");
  const missing = !id || (current === null && !onDisk);
  const canEmbed = editable && !!id && !missing && !node.attrs.rowId && !!editor.schema.nodes.databaseEmbed;
  const isDatabase = useIsDatabaseLink(id, canEmbed);
  const [menuOpen, setMenuOpen] = useState(false);

  const pos = typeof getPos === "function" ? getPos() : undefined;
  const docSize = editor.state.doc.content.size;
  const alone = isDatabase && typeof pos === "number" && pos >= 0 && pos <= docSize ? !!linkAloneInParagraph(editor, pos) : false;

  const turnIntoInline = () => {
    if (!id || !canEmbed || editor.isDestroyed || typeof getPos !== "function") return;
    const at = getPos();
    const size = editor.state.doc.content.size;
    if (typeof at !== "number" || at < 0 || at + node.nodeSize > size) return;
    setMenuOpen(false);
    const para = linkAloneInParagraph(editor, at);
    const range = para ? { from: para.before, to: para.after } : { from: at, to: at + node.nodeSize };
    if (range.from < 0 || range.to > size || range.from > range.to) return;
    editor
      .chain()
      .focus()
      .insertContentAt(range, { type: "databaseEmbed", attrs: { id, title: label } })
      .run();
  };

  const inlineLabel = (() => {
    const key = "notes.database.turnIntoInline";
    const value = t(key);
    return value === key ? "Turn into inline database" : value;
  })();

  const openDbLabel = (() => {
    const key = "notes.database.openDatabase";
    const value = t(key);
    return value === key ? "Open database" : value;
  })();

  const linkSpan = (
    <span
      role="link"
      tabIndex={-1}
      onMouseDown={(e) => {
        // A plain click follows the link; Alt/Shift-click puts the cursor there instead.
        if (e.button !== 0 || e.altKey || e.shiftKey) return;
        e.preventDefault();
        if (id && !missing && node.attrs.rowId) navigate(`/notes?id=${encodeURIComponent(id)}&row=${encodeURIComponent(node.attrs.rowId)}`);
        else if (id && !missing) opts.open(id);
        else if (editor.isEditable) {
          void opts
            .create(String(node.attrs.title))
            .then((p) => opts.open(p.id))
            .catch((err) => toast.error(t("notes.editor.link.createError", { error: (err as Error).message })));
        }
      }}
      onContextMenu={
        isDatabase
          ? (e) => {
              e.preventDefault();
              e.stopPropagation();
              setMenuOpen(true);
            }
          : undefined
      }
    >
      {label}
    </span>
  );

  if (!isDatabase) {
    return (
      <NodeViewWrapper
        as="span"
        className={cn("note-link", missing && "is-missing")}
        data-note-link=""
        title={
          missing
            ? editable
              ? t("notes.editor.link.missingEditableTitle", { title: String(node.attrs.title) })
              : t("notes.editor.link.missingReadOnlyTitle", { title: String(node.attrs.title) })
            : undefined
        }
      >
        {linkSpan}
      </NodeViewWrapper>
    );
  }

  return (
    <NodeViewWrapper as="span" className="note-link group/dblink inline-flex items-center" data-note-link="" data-database-link="">
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverAnchor asChild>{linkSpan}</PopoverAnchor>
        <ToolPopover
          align="start"
          sideOffset={6}
          collisionPadding={10}
          className="db-ui db-pop !w-auto min-w-[210px] !bg-card !backdrop-blur-none"
          onKeyDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            className="db-action"
            onClick={() => {
              setMenuOpen(false);
              if (id) opts.open(id);
            }}
          >
            <ExternalLink size={15} />
            {openDbLabel}
          </button>
          <button type="button" className="db-action" onClick={turnIntoInline}>
            <Table2 size={15} />
            {inlineLabel}
          </button>
        </ToolPopover>
      </Popover>
      {alone && (
        <button
          type="button"
          contentEditable={false}
          title={inlineLabel}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            turnIntoInline();
          }}
          className="ml-1.5 inline-flex items-center gap-1 rounded-md border border-[var(--et-tile-border)] bg-[var(--card)] px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:opacity-100 group-hover/dblink:opacity-100 group-focus-within/dblink:opacity-100 pointer-coarse:opacity-100"
        >
          <Table2 className="size-3" />
          <span>{inlineLabel}</span>
        </button>
      )}
    </NodeViewWrapper>
  );
}

interface PickerHandle {
  key(e: KeyboardEvent): boolean;
}
type Row = { kind: "page"; page: PageRef } | { kind: "new"; title: string };

function Picker({ rows, query, onPick, handle }: { rows: Row[]; query: string; onPick(r: Row): void; handle: React.MutableRefObject<PickerHandle | null> }) {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const revealSelection = useRef(false);
  useEffect(() => {
    revealSelection.current = false;
    setAt(0);
    if (list.current) list.current.scrollTop = 0;
  }, [rows]);
  useEffect(() => {
    if (!revealSelection.current) return;
    revealSelection.current = false;
    list.current?.querySelector<HTMLElement>(`[data-i="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }, [at]);
  handle.current = {
    key(e) {
      if (!rows.length) return false;
      if (e.key === "ArrowDown") {
        revealSelection.current = true;
        setAt((a) => (a + 1) % rows.length);
        return true;
      }
      if (e.key === "ArrowUp") {
        revealSelection.current = true;
        setAt((a) => (a - 1 + rows.length) % rows.length);
        return true;
      }
      if (e.key === "Enter" || e.key === "Tab") return onPick(rows[at] ?? rows[0]), true;
      return false;
    },
  };
  return (
    <div ref={list} role="listbox" aria-label={t("notes.editor.link.pickerAria")} className="note-slash">
      <div className="px-2.5 pt-1.5 pb-1 text-[11px] font-[650] tracking-wide text-muted-foreground uppercase">{query ? t("notes.editor.link.linkToHeader") : t("notes.editor.link.recentPagesHeader")}</div>
      {!rows.length && <div className="px-2.5 py-2 text-[13px] text-muted-foreground">{t("notes.editor.link.emptyHint")}</div>}
      {rows.map((r, i) => (
        <button
          key={r.kind === "page" ? r.page.id : "new"}
          data-i={i}
          role="option"
          aria-selected={i === at}
          onMouseMove={() => {
            if (at !== i) setAt(i);
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            onPick(r);
          }}
          className={cn("flex w-full items-center gap-2.5 rounded-[8px] px-2 py-1.5 text-left", i === at && "bg-accent")}
        >
          {r.kind === "page" ? (
            <>
              <span className="flex w-5 shrink-0 justify-center" aria-hidden><NoteIcon icon={r.page.icon} size={18} /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px]">{r.page.title || t("notes.editor.common.untitled")}</span>
                {r.page.path && <span className="block truncate text-[12px] text-muted-foreground">{r.page.path}</span>}
              </span>
            </>
          ) : (
            <>
              <span className="w-5 shrink-0 text-center text-muted-foreground" aria-hidden>+</span>
              <span className="min-w-0 flex-1 truncate text-[14px]">{t("notes.editor.link.newPageOption", { title: r.title })}</span>
            </>
          )}
        </button>
      ))}
    </div>
  );
}

export const NoteLink = Node.create<NoteLinkOptions>({
  name: "noteLink",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  addOptions() {
    return { pages: () => [], create: async (t) => ({ id: "", title: t, icon: null, path: "" }), open: () => {}, titleOf: () => null };
  },
  addAttributes() {
    return {
      id: { default: null },
      title: { default: "" },
      label: { default: null },
      rowId: { default: null },
    };
  },
  parseHTML() {
    return [
      {
        tag: "a[data-note-link]",
        getAttrs: (el) => {
          const dom = el as HTMLElement;
          return {
            id: dom.dataset.id || null,
            title: dom.dataset.title ?? dom.textContent ?? "",
            label: dom.dataset.label || null,
          };
        },
      },
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    return [
      "a",
      mergeAttributes(HTMLAttributes, {
        "data-note-link": "",
        "data-id": node.attrs.id ?? "",
        "data-title": node.attrs.title,
        ...(node.attrs.label ? { "data-label": node.attrs.label } : {}),
      }),
      node.attrs.label || node.attrs.title,
    ];
  },
  renderText({ node }) {
    return node.attrs.label ? `[[${node.attrs.title}|${node.attrs.label}]]` : `[[${node.attrs.title}]]`;
  },
  addNodeView() {
    return ReactNodeViewRenderer(LinkView, { as: "span" });
  },
  addCommands() {
    return {
      insertNoteLink:
        (attrs) =>
        ({ chain }) =>
          chain().insertContent([{ type: this.name, attrs }, { type: "text", text: " " }]).run(),
    };
  },
  addProseMirrorPlugins() {
    const opts = this.options;
    const pluginKey = new PluginKey("noteLinkSuggest");
    return [
      Suggestion<Row, Row>({
        editor: this.editor,
        pluginKey,
        char: "[[",
        allowSpaces: true,
        allowedPrefixes: null,
        allow: ({ state, range }: { state: EditorState; range: Range }) => !state.doc.resolve(range.from).parent.type.spec.code,
        items: ({ query }: { query: string }) => {
          const q = query.replace(/\]+$/, "").trim();
          const pages = opts.pages(q).slice(0, 8);
          const rows: Row[] = pages.map((page) => ({ kind: "page", page }));
          if (q && !pages.some((p) => p.title.toLowerCase() === q.toLowerCase())) rows.push({ kind: "new", title: q });
          return rows;
        },
        command: ({ editor, range, props }: { editor: Editor; range: Range; props: Row }) => {
          // Swallow a "]]" the person may have typed already.
          const after = editor.state.doc.textBetween(range.to, Math.min(range.to + 2, editor.state.doc.content.size));
          const r = after === "]]" ? { from: range.from, to: range.to + 2 } : range;
          if (props.kind === "page") editor.chain().focus().deleteRange(r).insertNoteLink({ id: props.page.id, title: props.page.title }).run();
          else if (editor.isEditable) {
            editor.chain().focus().deleteRange(r).insertNoteLink({ id: null, title: props.title }).run();
            void opts
              .create(props.title)
              .then((p) => {
                if (editor.isDestroyed) return;
                // Point the link we just wrote at the new page.
                const { state } = editor;
                let tr = state.tr;
                state.doc.descendants((n, pos) => {
                  if (n.type.name === "noteLink" && !n.attrs.id && n.attrs.title === props.title) tr = tr.setNodeMarkup(pos, undefined, { ...n.attrs, id: p.id });
                });
                if (tr.docChanged) editor.view.dispatch(tr);
              })
              .catch((err) => toast.error(tr("notes.editor.link.createError", { error: (err as Error).message })));
          }
        },
        render: () => {
          const portal = createSuggestionPortal(this.editor, pluginKey);
          const handle: { current: PickerHandle | null } = { current: null };
          let props: SuggestionProps<Row, Row> | null = null;
          const place = (host: HTMLDivElement) => {
            const r = props?.clientRect?.();
            if (!r) return;
            const h = host.offsetHeight || 300;
            const below = r.bottom + 6 + h < window.innerHeight;
            host.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - host.offsetWidth - 8))}px`;
            host.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
          };
          const schedulePlace = (host: HTMLDivElement) => {
            requestAnimationFrame(() => {
              if (portal.host === host) place(host);
            });
          };
          const renderPicker = (p: SuggestionProps<Row, Row>) => (
            <Picker rows={p.items} query={p.query} onPick={(r) => p.command(r)} handle={handle} />
          );
          return {
            onStart(p: SuggestionProps<Row, Row>) {
              props = p;
              portal.mount(renderPicker(p), schedulePlace);
            },
            onUpdate(p: SuggestionProps<Row, Row>) {
              props = p;
              portal.update(renderPicker(p), schedulePlace);
            },
            onKeyDown({ event }: { event: KeyboardEvent }) {
              if (!portal.host) return false;
              if (event.key === "Escape") {
                portal.close();
                return true;
              }
              return handle.current?.key(event) ?? false;
            },
            onExit() {
              props = null;
              handle.current = null;
              portal.close();
            },
          };
        },
      } as any),
    ];
  },
});
