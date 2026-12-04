// Sidebar & mobile page-tree leaf components for the Notebook screen: shared indicator,
// recursive tree rows with drag/rename/context-menu hooks, and inline rename input.
import { useContext, useEffect, useRef } from "react";
import { ChevronRight, Code2, FileCode2, Folder, FolderOpen, HardDrive, Plus, RefreshCw, Users } from "lucide-react";
import type { NoteSummary } from "@/lib/api";
import type { GroupColor } from "@/lib/note-layout";
import { NoteIcon } from "@/editor/note-icon";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { PresenceDots, ShareCtx, waitingKeyText } from "@/components/note-share";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { display, fallbackIcon, isFile, isFolder, isWeb, kindTag, type Tree } from "./helpers";

export type MenuEntry = { label: string; onSelect(): void; disabled?: boolean; danger?: boolean; /** A group's colour, shown as a dot before the label. */ dot?: GroupColor } | "sep";
/** "new": open it in a new tab and go there; "background": add the tab and stay where you are. */
export type TabMode = "new" | "background";
export type DragProps = { start(n: NoteSummary, e: React.PointerEvent<HTMLElement>): void; draggingId: string | null; draggingMany: boolean; targetId: string | null };
/** The row whose name is being typed in place (a new folder, or Rename). */
export type RenameProps = { id: string | null; done(id: string, title: string | null): void };
/** Several pages picked at once with Shift+click, to move, archive or open together. */
export type SelectProps = { ids: Set<string>; shift(id: string): void; clear(): void };

/** Evaluates tree context-menu items only while Radix actually mounts the open portal content. */
function TreeContextMenuItems({ menuItems, note }: { menuItems(n: NoteSummary): MenuEntry[]; note: NoteSummary }) {
  return (
    <>
      {menuItems(note).map((m, i) =>
        m === "sep" ? (
          <ContextMenuSeparator key={i} />
        ) : (
          <ContextMenuItem key={i} disabled={m.disabled} variant={m.danger ? "destructive" : "default"} onSelect={m.onSelect}>
            {m.label}
          </ContextMenuItem>
        ),
      )}
    </>
  );
}

/** The people mark on a shared root, saying so when this device is still getting the folder's key. */
export function SharedMark({ space }: { space: string }) {
  const { t } = useI18n();
  const waiting = useContext(ShareCtx)?.status?.spaces.some((s) => s.id === space && s.waitingKey);
  return <Users className={cn("note-row-shared", waiting && "is-waiting")} aria-label={waiting ? t("notes.tree.sharedWaitingAria") : t("notes.tree.shared")}><title>{waiting ? waitingKeyText() : t("notes.tree.shared")}</title></Users>;
}

export function TreeRow({ n, depth, tree, open, setOpen, current, onPick, onAdd, onMenu, menuItems, inSidebar, dnd, rename, sel }: {
  sel: SelectProps;
  dnd: DragProps;
  rename: RenameProps;
  menuItems(n: NoteSummary): MenuEntry[];
  inSidebar?: boolean;
  n: NoteSummary;
  depth: number;
  tree: Tree;
  open: Set<string>;
  setOpen(id: string, on: boolean): void;
  current: string | null;
  onPick(id: string, tab?: TabMode): void;
  onAdd(parent: string): void;
  onMenu(n: NoteSummary): React.ReactNode;
}) {
  const { t } = useI18n();
  const kids = tree.get(n.id) ?? [];
  const expanded = open.has(n.id);
  const on = current === n.id;
  const folder = isFolder(n);
  const editing = rename.id === n.id;
  const picked = sel.ids.has(n.id);
  const ro = !!n.share?.readonly;
  // A folder on disk is listed when it's unfolded: until then it has an arrow if it holds anything.
  const hasKids = kids.length > 0 || (n.local?.type === "dir" && n.children !== 0 && !n.local.root?.missing);
  return (
    <>
      <ContextMenu>
      <ContextMenuTrigger asChild>
      <div
        role="treeitem"
        aria-selected={on}
        aria-expanded={hasKids ? expanded : undefined}
        data-note-row={n.id}
        className={cn("note-row group", on && "is-on", picked && "is-sel", (dnd.draggingId === n.id || (dnd.draggingMany && picked)) && "is-dragged", dnd.targetId === n.id && "is-drop-into", n.local?.root?.missing && "is-missing")}
        data-kind={folder ? "folder" : "page"}
        title={n.local?.root ? (n.local.root.missing ? t("notes.tree.folderMissingTooltip", { path: n.local.root.path }) : n.local.root.path) : undefined}
        onPointerDown={(e) => !editing && !ro && !n.local?.root && dnd.start(n, e)}
        // In the sidebar the pages start under the word Notes and nest by indent only.
        style={{ paddingLeft: (inSidebar ? 28 : 6) + depth * 16 }}
        // A folder has no page of its own: clicking it opens or closes it.
        // Ctrl/⌘+click or a middle click opens the page in a new tab.
        // Shift+click picks a run of pages, from the last one picked (or the open page) to this one.
        onClick={(e) => {
          if (editing) return;
          if (e.shiftKey) return void (e.preventDefault(), sel.shift(n.id));
          if (sel.ids.size) sel.clear();
          if (folder) setOpen(n.id, !expanded);
          else onPick(n.id, e.ctrlKey || e.metaKey ? "background" : undefined);
        }}
        onContextMenu={() => !picked && sel.ids.size && sel.clear()}
        onMouseDown={(e) => e.button === 1 && !folder && e.preventDefault()}
        onAuxClick={(e) => e.button === 1 && !folder && !editing && onPick(n.id, "background")}
      >
        <button
          type="button"
          tabIndex={-1}
          aria-label={expanded ? t("notes.tree.foldAria") : t("notes.tree.unfoldAria")}
          onClick={(e) => {
            e.stopPropagation();
            setOpen(n.id, !expanded);
          }}
          className={cn("note-row-chev", !hasKids && "invisible")}
        >
          <ChevronRight className={cn("size-3.5 transition-transform duration-150", expanded && "rotate-90")} />
        </button>
        {/* Like Obsidian, the list shows names only; a page's icon shows here when you ask for it (right-click → Show icon). */}
        {n.look?.showIcon && (
          <span className="note-row-icon" aria-hidden>
            {folder && !n.icon ? (expanded && kids.length ? <FolderOpen className="size-4" /> : <Folder className="size-4" />) : isFile(n) && !n.icon ? <FileCode2 className="size-4" /> : isWeb(n) && !n.icon ? <Code2 className="size-4" /> : <NoteIcon icon={n.icon} size={18} fallback={fallbackIcon(n)} />}
          </span>
        )}
        {editing ? (
          <RenameInput initial={n.title || (folder ? t("notes.untitled.folder") : "")} onDone={(title) => rename.done(n.id, title)} />
        ) : (
          <span className={cn("min-w-0 flex-1 truncate", !n.title.trim() && "text-muted-foreground")}>{display(n)}</span>
        )}
        {!editing && n.share && <PresenceDots note={n.id} />}
        {!editing && n.share?.root && <SharedMark space={n.share.space} />}
        {!editing && n.local?.synced === "root" && <RefreshCw className="note-row-shared" data-synced aria-label={t("notes.tree.syncedAria")} />}
        {!editing && n.local?.root && <HardDrive className="note-row-shared" aria-label={t("notes.tree.localFolderAria")} />}
        {!editing && kindTag(n) && <span className="note-row-tag">{kindTag(n)}</span>}
        <span className="note-row-acts" onClick={(e) => e.stopPropagation()}>
          {onMenu(n)}
          {!inSidebar && !ro && (
            <button type="button" aria-label={t("notes.tree.addInsideAria")} title={t("notes.tree.addInsideAria")} onClick={() => onAdd(n.id)} className="note-row-act">
              <Plus className="size-3.5" />
            </button>
          )}
        </span>
      </div>
      </ContextMenuTrigger>
      <ContextMenuContent className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
        <TreeContextMenuItems menuItems={menuItems} note={n} />
      </ContextMenuContent>
      </ContextMenu>
      {expanded && kids.map((k) => <TreeRow key={k.id} n={k} depth={depth + 1} tree={tree} open={open} setOpen={setOpen} current={current} onPick={onPick} onAdd={onAdd} onMenu={onMenu} menuItems={menuItems} inSidebar={inSidebar} dnd={dnd} rename={rename} sel={sel} />)}
    </>
  );
}

/** Typing a name in place: Enter or clicking away keeps it, Esc leaves it as it was. */
export function RenameInput({ initial, onDone }: { initial: string; onDone(title: string | null): void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  const born = useRef(performance.now());
  useEffect(() => {
    // A closing menu hands focus back to whatever opened it, so take it back once that has happened.
    const grab = () => {
      const el = ref.current;
      if (!el || done.current) return;
      el.focus();
      el.select();
    };
    grab();
    const t1 = setTimeout(grab, 0);
    const t2 = setTimeout(grab, 120);
    return () => (clearTimeout(t1), clearTimeout(t2));
  }, []);
  const finish = (t: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(t);
  };
  return (
    <input
      ref={ref}
      defaultValue={initial}
      aria-label={t("notes.tree.nameAria")}
      maxLength={200}
      className="note-row-rename"
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") finish(e.currentTarget.value);
        else if (e.key === "Escape") finish(null);
      }}
      onBlur={(e) => {
        // Focus stolen right after it appeared (a menu closing): take it back instead of finishing.
        if (performance.now() - born.current < 400) {
          const el = e.currentTarget;
          setTimeout(() => !done.current && (el.focus(), el.select()), 0);
          return;
        }
        finish(e.currentTarget.value);
      }}
    />
  );
}
