import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { api, type NoteSummary } from "@/lib/api";
import type { HomeRecentItem } from "@/lib/home";
import { homeShelfNotes } from "@/lib/home-notes";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { display } from "@/pages/notes/helpers";
import { HomeSection } from "@/components/home-primitives";
import { NotePreviewCard, useNotePreviews } from "@/components/note-start";

/** Desktop screen tabs already have Notebook's live list and optimistic pin handler. */
export const HomeNotebookContext = createContext<{
  list: NoteSummary[] | null;
  onOpen(id: string, tab?: "new" | "background"): void;
  onPin(id: string, on: boolean): Promise<void>;
} | null>(null);

export function HomeShelf({ items, onOpen }: { items: HomeRecentItem[]; onOpen(id: string): void }) {
  const { t } = useI18n();
  const notebook = useContext(HomeNotebookContext);
  const inNotebook = !!notebook;
  const [standalone, setStandalone] = useState<NoteSummary[] | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());

  // Standalone Home (phone) doesn't mount the Notebook workspace.
  useEffect(() => {
    if (inNotebook) return;
    let live = true;
    void Promise.allSettled([api.pinnedNotes(), api.recentNotes(12)]).then(([pins, recent]) => {
      if (!live) return;
      const notes = new Map<string, NoteSummary>();
      if (recent.status === "fulfilled") for (const n of recent.value) notes.set(n.id, n);
      if (pins.status === "fulfilled") for (const n of pins.value) notes.set(n.id, n);
      setStandalone([...notes.values()]);
    });
    return () => { live = false; };
  }, [inNotebook, items]);

  const list = notebook ? notebook.list : standalone;
  const { visibleNotes, byId } = useMemo(() => {
    const byId = new Map(list?.map((n) => [n.id, n]));
    const pins = list?.filter((n) => n.pinned).sort((a, b) => a.pinned!.localeCompare(b.pinned!)) ?? [];
    const recent = list?.filter((n) => n.opened && !n.pinned && n.kind !== "folder")
      .sort((a, b) => b.opened!.localeCompare(a.opened!)).slice(0, 12) ?? [];
    return { byId, visibleNotes: list ? homeShelfNotes(pins, items, recent) : [] };
  }, [list, items]);
  const previews = useNotePreviews(visibleNotes);
  if (!visibleNotes.length) return null;

  async function pin(id: string, on: boolean) {
    if (busy.has(id)) return;
    setBusy((prev) => new Set(prev).add(id));
    try {
      if (notebook) return await notebook.onPin(id, on);
      const note = await api.pinNote(id, on);
      setStandalone((prev) => [...(prev ?? []).filter((n) => n.id !== id), note]);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t("editor.common.couldNotSave"));
    } finally {
      setBusy((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }

  return (
    <HomeSection title={t("shell.nav.notebook")} link={t("settings.onboarding.openNotebook")} onOpen={() => navigate("/notes")}>
      <div className="ns-shelf">
        {visibleNotes.map((note) => {
          const full = byId.get(note.id);
          const parent = full?.parentId ? byId.get(full.parentId) : undefined;
          return (
            <NotePreviewCard key={note.id} note={full ?? note} preview={previews.get(note.id)} where={parent && display(parent)}
              onOpen={notebook?.onOpen ?? onOpen} onPin={(on) => void pin(note.id, on)} pinBusy={busy.has(note.id)} />
          );
        })}
      </div>
    </HomeSection>
  );
}
