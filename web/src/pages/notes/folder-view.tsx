import { useContext } from "react";
import { ShareBits } from "@/components/note-share";
import { FolderExplorer, type FolderExplorerProps } from "./folder-explorer";
import { buildCrumbs, display } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";

export function FolderView(props: Omit<FolderExplorerProps, "all" | "tree" | "breadcrumbs"> & Partial<Pick<FolderExplorerProps, "all" | "tree">>) {
  const { folder, kids, onBack, all = [folder, ...kids], tree = new Map([[folder.id, kids]]) } = props;
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  return (
    <article className="note-page note-canvas-page">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? <span className="ns-tabname"><span className="truncate">{display(folder)}</span></span>}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-2">
          <ShareBits note={folder} />
        </span>
      </div>
      <FolderExplorer key={folder.id} {...props} hideNav all={all} tree={tree}
        breadcrumbs={<NoteBreadcrumbs crumbs={buildCrumbs(all, folder.parentId)} current={display(folder)} onPick={props.onPick} />} />
    </article>
  );
}
