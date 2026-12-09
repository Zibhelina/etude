// Folders of the Types page: the folder menu and the move / name dialogs. Folders only organize the page.
import { useEffect, useState } from "react";
import { Check, Folder, FolderInput, FolderOpen, FolderPlus, Inbox, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { api } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { useRetainedValue } from "@/lib/motion-presence";
import { renderRich } from "./starter";

export const leaf = (path: string) => path.split("::").pop()!;
export const parentOf = (path: string) => path.split("::").slice(0, -1).join("::");
export const within = (path: string, folder: string) => path === folder || path.startsWith(folder + "::");

export type MoveTarget = { kind: "type"; id: string; name: string; folder: string } | { kind: "folder"; path: string };
export type FolderDialog = { mode: "create"; parent: string } | { mode: "rename"; path: string };

export function FolderMenu(p: { name: string; onNewType(): void; onNewFolder(): void; onRename(): void; onMove(): void; onDelete(): void; className?: string }) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className={cn("size-8 shrink-0 text-muted-foreground", p.className)} aria-label={t("editor.folders.menuAria", { name: p.name })} onClick={(e) => e.stopPropagation()}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
        <DropdownMenuItem onClick={p.onNewType}><Plus />{t("editor.folders.newTypeHere")}</DropdownMenuItem>
        <DropdownMenuItem onClick={p.onNewFolder}><FolderPlus />{t("editor.folders.newFolderInside")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={p.onRename}><Pencil />{t("editor.folders.renameEllipsis")}</DropdownMenuItem>
        <DropdownMenuItem onClick={p.onMove}><FolderInput />{t("editor.folders.moveToEllipsis")}</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onClick={p.onDelete}><Trash2 />{t("editor.folders.deleteFolderEllipsis")}</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Pick a folder for a type (or a parent for a folder), or make a new one on the spot. Works without dragging, so on phones too. */
export function MoveDialog({ target, folders, onOpenChange, onMoveType, onMoveFolder }: {
  target: MoveTarget | null;
  folders: string[];
  onOpenChange(o: boolean): void;
  onMoveType(id: string, folder: string): Promise<void>;
  onMoveFolder(path: string, parent: string): Promise<void>;
}) {
  const { t } = useI18n();
  const shown = useRetainedValue(target);
  const [pick, setPick] = useState("");
  const [fresh, setFresh] = useState("");
  useEffect(() => {
    if (!target) return;
    setPick(target.kind === "type" ? target.folder : parentOf(target.path));
    setFresh("");
  }, [target]);

  const sorted = [...folders].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  const options = shown?.kind === "folder" ? sorted.filter((f) => !within(f, shown.path)) : sorted;
  const current = shown ? (shown.kind === "type" ? shown.folder : parentOf(shown.path)) : "";
  const freshName = fresh.replace(/::/g, " ").trim();
  const dest = freshName ? (pick ? `${pick}::${freshName}` : freshName) : pick;
  const title = shown
    ? shown.kind === "type"
      ? t("editor.folders.moveTypeTitle", { name: shown.name })
      : t("editor.folders.moveFolderTitle", { name: leaf(shown.path) })
    : "";

  const go = async () => {
    if (!target || dest === current) return;
    if (target.kind === "type") await onMoveType(target.id, dest);
    else {
      if (freshName) await api.createTypeFolder(dest).catch(() => {});
      await onMoveFolder(target.path, dest);
    }
    onOpenChange(false);
  };

  return (
    <Dialog open={Boolean(target)} onOpenChange={onOpenChange}>
      {shown && (
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md" onOpenAutoFocus={(e) => e.preventDefault()}>
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{t("editor.folders.moveDesc")}</DialogDescription>
          </DialogHeader>
          <div className="flex max-h-72 flex-col gap-0.5 overflow-y-auto rounded-xl border bg-card/40 p-1.5" role="listbox" aria-label={t("editor.folders.listAria")}>
            {["", ...options].map((f) => {
              const chosen = pick === f;
              return (
                <button
                  key={f || "(top)"}
                  role="option"
                  aria-selected={chosen}
                  className={cn("flex min-h-10 shrink-0 items-center gap-2.5 rounded-lg pr-2.5 text-left text-sm outline-none transition-colors hover:bg-accent/60 focus-visible:ring-1 focus-visible:ring-ring", chosen && "font-medium text-highlight")}
                  style={{ paddingLeft: `${0.625 + 1 * (f ? f.split("::").length - 1 : 0)}rem` }}
                  onClick={() => setPick(f)}
                >
                  {f ? (chosen ? <FolderOpen className="size-4 shrink-0 text-highlight" /> : <Folder className="size-4 shrink-0 text-muted-foreground" />) : <Inbox className={cn("size-4 shrink-0", chosen ? "text-highlight" : "text-muted-foreground")} />}
                  <span className="min-w-0 flex-1 truncate">{f ? leaf(f) : shown.kind === "type" ? t("editor.folders.noFolder") : t("editor.folders.topLevel")}</span>
                  {f === current && <span className="shrink-0 text-xs font-normal text-muted-foreground">{t("editor.folders.hereNow")}</span>}
                  <Check className={cn("size-4 shrink-0 text-highlight", !chosen && "invisible")} />
                </button>
              );
            })}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] text-muted-foreground">
              {pick
                ? renderRich(t, "editor.folders.newFolderInsideHint", {}, { folder: <span className="text-foreground">{leaf(pick)}</span> })
                : t("editor.folders.newFolderTopHint")}
            </span>
            <Input value={fresh} onChange={(e) => setFresh(e.target.value)} onKeyDown={(e) => e.key === "Enter" && go()} placeholder={t("editor.folders.newFolderPlaceholder")} className="h-10" />
          </div>
          <DialogFooter>
            <Button onClick={go} disabled={dest === current} className="h-10 gap-1.5 sm:h-9">
              <FolderInput className="size-4" />
              {freshName
                ? t("editor.folders.moveToNew", { name: freshName })
                : dest
                  ? t("editor.folders.moveToDest", { folder: leaf(dest) })
                  : shown.kind === "type"
                    ? t("editor.folders.takeOut")
                    : t("editor.folders.moveToTop")}
            </Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}

export function FolderNameDialog({ state, folders, onOpenChange, onDone }: { state: FolderDialog | null; folders: string[]; onOpenChange(o: boolean): void; onDone(path: string, from?: string): Promise<void> }) {
  const { t } = useI18n();
  const shown = useRetainedValue(state);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!state) return;
    setBusy(false);
    setName(state.mode === "rename" ? leaf(state.path) : "");
  }, [state]);

  const parent = shown ? (shown.mode === "create" ? shown.parent : parentOf(shown.path)) : "";
  const clean = name.replace(/::/g, " ").trim();
  const path = parent ? `${parent}::${clean}` : clean;
  const same = shown?.mode === "rename" && path === shown.path;
  const taken = folders.includes(path) && !same;
  const ok = Boolean(shown) && !!clean && !taken && !busy && !same;

  const save = async () => {
    if (!state || !ok) return;
    setBusy(true);
    try {
      if (state.mode === "create") await api.createTypeFolder(path);
      else await api.renameTypeFolder(state.path, path);
      await onDone(path, state.mode === "rename" ? state.path : undefined);
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  return (
    <Dialog open={Boolean(state)} onOpenChange={onOpenChange}>
      {shown && (
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{shown.mode === "create" ? t("editor.folders.newFolderTitle") : t("editor.folders.renameFolderTitle")}</DialogTitle>
            <DialogDescription>{shown.mode === "create" ? (parent ? t("editor.folders.insideParent", { parent: parent.split("::").join(" › ") }) : t("editor.folders.atTopLevel")) : t("editor.folders.renameDesc")}</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder={t("editor.folders.namePlaceholder")} className={cn("h-10", taken && "border-destructive")} />
            {taken && <span className="text-xs text-destructive">{t("editor.folders.alreadyExists", { name: clean })}</span>}
          </div>
          <DialogFooter>
            <Button onClick={save} disabled={!ok} className="h-10 sm:h-9">{shown.mode === "create" ? t("editor.folders.createButton") : t("editor.folders.renameButton")}</Button>
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
