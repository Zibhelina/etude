import { useRef, useState } from "react";
import { Archive, ArchiveRestore, MoreHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { leafOf } from "@/components/move-deck";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { useRetainedValue } from "@/lib/motion-presence";

export function useDeckActions(onChanged: () => void) {
  const { t, fmtNumber } = useI18n();
  const [deleting, setDeleting] = useState<{ name: string; items: number; cards: number } | null>(null);
  const shownDeleting = useRetainedValue(deleting);
  const [busy, setBusy] = useState(false);

  const archive = async (name: string, archived: boolean) => {
    if (busy) return;
    setBusy(true);
    try {
      await api.setDeckArchived(name, archived);
      toast.success(t(archived ? "decks.actions.archivedToast" : "decks.actions.restoredToast", { name: leafOf(name) }), {
        action: {
          label: t("decks.common.undo"),
          onClick: async () => {
            try {
              await api.setDeckArchived(name, !archived);
              onChanged();
            } catch (e) {
              toast.error((e as Error).message);
            }
          },
        },
      });
      onChanged();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (name: string, items = false) => {
    await api.deleteDeck(name, items);
    setDeleting(null);
    toast.success(t("decks.actions.deletedToast", { name: leafOf(name) }));
    onChanged();
  };

  const requestDelete = async (name: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const usage = await api.deckUsage(name);
      if (usage.items) setDeleting({ name, ...usage });
      else await remove(name);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting || busy) return;
    setBusy(true);
    try {
      await remove(deleting.name, true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const deleteDialog = (
    <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && !busy && setDeleting(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{shownDeleting ? t("decks.actions.deleteTitle", { name: leafOf(shownDeleting.name) }) : t("decks.actions.deleteTitleFallback")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("decks.actions.deleteBody", { count: shownDeleting?.cards ?? 0, n: fmtNumber(shownDeleting?.cards ?? 0) })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>{t("decks.common.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" disabled={busy} onClick={(e) => { e.preventDefault(); void confirmDelete(); }}>{t("decks.common.delete")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );

  return { archive, requestDelete, deleteDialog, busy };
}

/** One entry in a deck's menu; `"-"` is a separator. */
export type DeckMenuEntry = "-" | { icon: React.ReactNode; label: string; onSelect(): void; destructive?: boolean };

function deckEntries(t: ReturnType<typeof useI18n>["t"], archived: boolean | undefined, onArchive: () => void, onDelete: () => void, extra: DeckMenuEntry[] = []): DeckMenuEntry[] {
  return [
    ...extra,
    ...(extra.length ? ["-" as const] : []),
    { icon: archived ? <ArchiveRestore /> : <Archive />, label: archived ? t("decks.common.restore") : t("decks.common.archiveAction"), onSelect: onArchive },
    { icon: <Trash2 />, label: archived ? t("decks.common.deleteForGoodEllipsis") : t("decks.common.deleteEllipsis"), onSelect: onDelete, destructive: true },
  ];
}

type DeckMenuProps = {
  name: string;
  archived?: boolean;
  onArchive(): void;
  onDelete(): void;
  disabled?: boolean;
  /** Entries above Archive/Delete (move, rename…). */
  extra?: DeckMenuEntry[];
};

/** The ⋯ button on a deck row. */
export function DeckMenu({ name, archived, onArchive, onDelete, disabled, extra, className }: DeckMenuProps & { className?: string }) {
  const { t } = useI18n();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" disabled={disabled} className={cn("size-10 text-muted-foreground hover:text-foreground sm:size-8", className)} aria-label={t("decks.actions.moreFor", { name: leafOf(name) })}>
          <MoreHorizontal className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {deckEntries(t, archived, onArchive, onDelete, extra).map((e, i) => e === "-"
          ? <DropdownMenuSeparator key={i} />
          : <DropdownMenuItem key={i} className="h-10 sm:h-9" variant={e.destructive ? "destructive" : "default"} onClick={e.onSelect}>{e.icon}{e.label}</DropdownMenuItem>)}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** One trigger for the list. Resolve actions (including sibling checks) only on open. */
export function DeckContextMenu({ menuFor, disabled, children }: {
  menuFor(name: string): DeckMenuProps | undefined;
  disabled: boolean;
  children: React.ReactNode;
}) {
  const { t } = useI18n();
  const target = useRef<string | null>(null);
  const [name, setName] = useState<string | null>(null);
  const select = (event: React.MouseEvent) => {
    target.current = (event.target as Element).closest<HTMLElement>("[data-deck]")?.dataset.deck ?? null;
  };
  const menu = name && menuFor(name);
  const entries = useRetainedValue(menu ? deckEntries(t, menu.archived, menu.onArchive, menu.onDelete, menu.extra) : null);
  return (
    <ContextMenu open={!!menu} onOpenChange={(open) => setName(open ? target.current : null)}>
      <ContextMenuTrigger asChild disabled={disabled} onContextMenu={select} onPointerDown={select}>{children}</ContextMenuTrigger>
      <ContextMenuContent className="w-56">
        {entries?.map((e, i) => e === "-"
          ? <ContextMenuSeparator key={i} />
          : <ContextMenuItem key={i} className="h-9" variant={e.destructive ? "destructive" : "default"} onSelect={e.onSelect}>{e.icon}{e.label}</ContextMenuItem>)}
      </ContextMenuContent>
    </ContextMenu>
  );
}
