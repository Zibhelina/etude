import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Columns3, Database, FileText, Folder, FolderInput, FolderPlus, PenTool, Plus } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { DrawerSearch, DrawerSection } from "@/components/drawer";
import { api, isFsId, type NoteSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { findPages } from "@/lib/page-find";
import { NOTE_PICK_EVENT, runNotesAction, type NotesAction } from "@/lib/sidebar-slot";
import { display } from "./helpers";
import { DrawerGlyph, VirtualTreeList, type TabMode } from "./tree";

const quickCreate = [
  ["new", FileText, "notes.kind.page", "shell.sidebar.notes.newPage"],
  ["new-folder", Folder, "notes.kind.folder", "shell.sidebar.notes.newFolder"],
  ["new-canvas", PenTool, "notes.kind.canvas", "shell.sidebar.notes.newCanvas"],
  ["new-kanban", Columns3, "notes.start.board", "shell.sidebar.notes.newKanban"],
  ["new-database", Database, "notes.kind.database", "notes.menu.newDatabase"],
] as const;

function QuickCreate({ run }: { run: (action: NotesAction) => void }) {
  const { t, locale } = useI18n();
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bar.current!;
    const labels = [...el.querySelectorAll("span")];
    const measure = () => {
      const needed = labels.reduce((sum, label) => sum + label.offsetWidth + 5, 0);
      el.classList.toggle("is-compact", needed > el.clientWidth);
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const item of [el, ...labels]) observer.observe(item);
    return () => observer.disconnect();
  }, [locale]);
  return (
    <div ref={bar} className="drawer-bar drawer-create">
      {quickCreate.map(([action, Icon, label, title]) => (
        <button type="button" key={action} className="drawer-tile" title={t(title)} aria-label={t(title)} onClick={() => run(action)}>
          <Icon size={16} /><span>{t(label)}</span>
        </button>
      ))}
    </div>
  );
}

// Search the index, not the expanded rows. The server knows the files in unopened directories.
function useDrawerSearch(list: NoteSummary[] | null, query: string, hasDisk: boolean) {
  const [disk, setDisk] = useState<{ query: string; files: NoteSummary[] } | null>(null);
  useEffect(() => {
    if (!query || !hasDisk) return;
    let live = true;
    const timer = setTimeout(() => {
      api.searchNotes(query, 100, "files").then(
        (files) => live && setDisk({ query, files }),
        () => live && setDisk({ query, files: [] }),
      );
    }, 140);
    return () => { live = false; clearTimeout(timer); };
  }, [query, hasDisk]);
  return useMemo(() => {
    if (!query || !list) return [];
    const matches = findPages(list, query, list.length).map(({ n }) => n);
    const seen = new Set(matches.map((n) => n.id));
    return hasDisk && disk?.query === query ? matches.concat(disk.files.filter((n) => !seen.has(n.id))) : matches;
  }, [list, query, disk, hasDisk]);
}

type Props = ComponentProps<typeof VirtualTreeList> & { list: NoteSummary[] | null; local: boolean; invites: ReactNode };

export function NotebookDrawer({ list, rows, local, invites, onPick, ...tree }: Props) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [workspaceOpen, setWorkspaceOpen] = useState(true);
  const [localOpen, setLocalOpen] = useState(true);
  const [workspace, files] = useMemo(() => [rows.filter((r) => !r.note.local), rows.filter((r) => r.note.local)], [rows]);
  const [pinned, recent] = useMemo(() => [
    list?.filter((n) => n.pinned).sort((a, b) => a.pinned!.localeCompare(b.pinned!)) ?? [],
    list?.filter((n) => n.opened && !n.pinned && n.kind !== "folder").sort((a, b) => b.opened!.localeCompare(a.opened!)).slice(0, 12) ?? [],
  ], [list]);
  const matches = useDrawerSearch(list, query.trim(), files.length > 0);
  const pick = useCallback((id: string, mode?: TabMode) => {
    onPick(id, mode);
    window.dispatchEvent(new Event(NOTE_PICK_EVENT));
  }, [onPick]);
  // A folder created from the header menu must be visible for inline naming, too.
  useEffect(() => {
    if (!tree.rename.id) return;
    setQuery("");
    if (isFsId(tree.rename.id)) setLocalOpen(true);
    else setWorkspaceOpen(true);
  }, [tree.rename.id]);
  const run = (action: NotesAction) => {
    setQuery("");
    runNotesAction(action);
    if (action !== "new-folder") window.dispatchEvent(new Event(NOTE_PICK_EVENT));
  };
  // Shortcuts must not have data-note-row: only canonical tree items are drop targets.
  const shortcuts = (group: string, notes: NoteSummary[]) => notes.map((n) => (
    <button type="button" key={`${group}:${n.id}`} className={`note-row pl-1.5 ${tree.current === n.id ? "is-on" : ""}`}
      title={n.local?.path || display(n)} onClick={(e) => pick(n.id, e.metaKey || e.ctrlKey ? "background" : undefined)}
      onAuxClick={(e) => { if (e.button === 1) { e.preventDefault(); pick(n.id, "background"); } }}>
      <DrawerGlyph note={n} /><span className="truncate">{display(n)}</span>
    </button>
  ));
  const importMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="drawer-icon" aria-label={t("notes.start.import")} title={t("notes.start.importNotes")}>
          <FolderInput size={15} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={() => run("import-md")}>{t("notes.start.importFiles")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run("import-vault")}>{t("notes.start.importVault")}</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => run("import-notion")}>{t("notes.notion.import")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const add = (disk: boolean) => {
    const label = disk ? t("shell.sidebar.notes.openFolder") : t("shell.sidebar.notes.newPage");
    return (
      <button type="button" className="drawer-icon" title={label} aria-label={label} onClick={() => run(disk ? "open-folder" : "new")}>
        {disk ? <FolderPlus size={15} /> : <Plus size={15} />}
      </button>
    );
  };
  return (
    <>
      <DrawerSearch room="notes" label={t("notes.sidebar.search")} value={query} onChange={setQuery} onEnter={() => matches[0] && pick(matches[0].id)} />
      <QuickCreate run={run} />
      <div className="drawer-scroll relative">
        {invites}
        {query.trim() ? (
          <div className="pt-2">{matches.length ? shortcuts("match", matches) : <p className="sb-pages-empty">{t("notes.editor.find.noResults")}</p>}</div>
        ) : (
          <>
            {pinned.length > 0 && <DrawerSection key="pinned" label={t("notes.start.pinned")} count={pinned.length}>{shortcuts("pin", pinned)}</DrawerSection>}
            {recent.length > 0 && <DrawerSection key="recent" defaultOpen={false} label={t("notes.sidebar.recent")} count={recent.length}>{shortcuts("recent", recent)}</DrawerSection>}
            <div data-note-tree-surface>
              <DrawerSection label={t("notes.sidebar.workspace")} count={workspace.filter((r) => !r.depth).length} action={<>{importMenu}{add(false)}</>} open={workspaceOpen} onOpenChange={setWorkspaceOpen}>
                {list && !workspace.length ? <p className="sb-pages-empty">{t("notes.sidebar.empty")}</p> : (
                  <div role="tree" aria-label={t("notes.pagesAria")} className="flex flex-col gap-px">
                    <VirtualTreeList {...tree} rows={workspace} inSidebar onPick={pick} />
                  </div>
                )}
              </DrawerSection>
              {(local || files.length > 0) && (
                <DrawerSection label={t("notes.sidebar.local")} count={files.filter((r) => !r.depth).length} action={local && add(true)} open={localOpen} onOpenChange={setLocalOpen}>
                  <div role="tree" aria-label={t("notes.sidebar.local")} className="flex flex-col gap-px">
                    <VirtualTreeList {...tree} rows={files} inSidebar onPick={pick} />
                  </div>
                </DrawerSection>
              )}
            </div>
          </>
        )}
      </div>
    </>
  );
}
