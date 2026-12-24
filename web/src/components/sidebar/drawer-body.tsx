import { ChevronsDownUp, ChevronsLeft, Pin, Plus, Waypoints } from "lucide-react";
import { DrawerHeader } from "@/components/drawer";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import { LazySidebarChatsPanel, preloadNoteGraph } from "@/lib/lazy-pages";
import { openNoteGraph } from "@/lib/note-graph-event";
import { navigate } from "@/lib/router";
import { runNotesAction, setNotesPagesOpen, setNotesSlot, type NotesAction, type SidebarDrawerKind } from "@/lib/sidebar-slot";
import { NoteCreationItems } from "./menus";

/** What a drawer shows, docked or as a hover preview. */
export function DrawerBody({ kind, isDocked, overlayNotes, closePeek, closeDock, dockDrawer }: {
  kind: SidebarDrawerKind;
  isDocked: boolean;
  overlayNotes: boolean;
  closePeek(): void;
  closeDock(): void;
  dockDrawer(kind: SidebarDrawerKind): void;
}) {
  const { t } = useI18n();
  const runNoteDrawerAction = (a: NotesAction) => {
    if (!isDocked && a !== "new-folder" && a !== "fold-all") closePeek();
    if (overlayNotes && a !== "new-folder" && a !== "fold-all") closeDock();
    if (!runNotesAction(a)) {
      setNotesPagesOpen(true);
      navigate("/notes", { top: true });
    }
  };

  // Mount ONLY the active drawer pane (Notebook OR Agents), never both simultaneously.
  // Register setNotesSlot exclusively when the Notebook drawer is active.
  if (kind === "notes") {
    return (
      <div className="sb-drawer-stage">
        <div className="sb-drawer-pane" data-pane="notes" data-active="true">
          <DrawerHeader title={t("notes.notebook")} label={isDocked ? t("shell.sidebar.notes.hidePages") : t("shell.sidebar.pinNotes")}
            icon={isDocked ? <ChevronsLeft size={16} /> : <Pin size={16} />} onToggle={isDocked ? closeDock : () => dockDrawer("notes")}>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="drawer-icon" aria-label={t("editor.common.create")} title={t("editor.common.create")}><Plus size={18} /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60" onCloseAutoFocus={(e) => e.preventDefault()}>
                <NoteCreationItems run={(action) => runNoteDrawerAction(action)} />
              </DropdownMenuContent>
            </DropdownMenu>
          </DrawerHeader>
          <div ref={setNotesSlot} data-notes-slot className="sb-pages-flyout flex min-h-0 flex-1 flex-col" />
          <div className="drawer-footer">
            <button type="button" title={t("shell.sidebar.notes.viewGraph")} onPointerEnter={preloadNoteGraph} onFocus={preloadNoteGraph}
              onClick={() => { closePeek(); openNoteGraph(); }}>
              <Waypoints size={15} />{t("notes.graph.title")}
            </button>
            <button type="button" className="drawer-icon" title={t("shell.sidebar.notes.foldAll")} aria-label={t("shell.sidebar.notes.foldAll")}
              onClick={() => runNoteDrawerAction("fold-all")}><ChevronsDownUp size={16} /></button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="sb-drawer-stage">
      <div className="sb-drawer-pane" data-pane="agents" data-active="true">
        <LazySidebarChatsPanel
          visible
          onClose={isDocked ? closeDock : closePeek}
          onHeaderAction={isDocked ? closeDock : () => dockDrawer("agents")}
          headerIcon={isDocked ? <ChevronsLeft size={16} /> : <Pin size={16} />}
          headerActionLabel={isDocked ? t("agent.sidebar.closeSidebarAria") : t("shell.sidebar.pin")}
          closeOnPick={!isDocked}
        />
      </div>
    </div>
  );
}
