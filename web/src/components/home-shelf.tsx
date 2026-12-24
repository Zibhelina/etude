import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, type NoteSummary } from "@/lib/api";
import type { HomeRecentItem } from "@/lib/home";
import { HomeNotebookContext } from "@/lib/home-notebook-context";
import { homeShelfNotes } from "@/lib/home-notes";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { HomeSection } from "@/components/home-primitives";
import { Action, ListGroup } from "@/components/ui/workspace";
import { NotePreviewCard } from "@/components/note-start";
import { useNotePreviews, type PreviewNote } from "@/components/note-preview-utils";

export { HomeNotebookContext };

const initialCards = 4;

function NoteGroup({ notes, pinned, busy, open, pin }: {
  notes: PreviewNote[]; pinned: boolean; busy: Set<string>;
  open(id: string, tab?: "new" | "background"): void;
  pin(id: string, on: boolean): void;
}) {
  const { t, fmtNumber } = useI18n();
  const [all, setAll] = useState(false);
  const visible = all ? notes : notes.slice(0, initialCards);
  const previews = useNotePreviews(visible);
  if (!notes.length) return null;
  const label = t(pinned ? "notes.start.pinned" : "notes.sidebar.recent");
  return <ListGroup label={label}>
    <div className="ns-shelf">
      {visible.map(note => <NotePreviewCard key={note.id} note={note} preview={previews.get(note.id)}
        onOpen={open} onPin={on => pin(note.id, on)} pinBusy={busy.has(note.id)} />)}
    </div>
    {notes.length > initialCards && <Action variant="ghost" aria-expanded={all} onClick={() => setAll(!all)}>
      {all ? t("stats.action.showFewer") : t("decks.detail.showMore", { n: fmtNumber(notes.length - initialCards) })}
    </Action>}
  </ListGroup>;
}

export function useHomeShelf(items: HomeRecentItem[], onOpen: (id: string) => void) {
  const { t } = useI18n();
  const notebook = useContext(HomeNotebookContext);
  const inNotebook = !!notebook;
  const [standalone, setStandalone] = useState<NoteSummary[] | null>(null);
  const revision = useRef(0);
  const [unavailable, setUnavailable] = useState(false);
  const [busy, setBusy] = useState<Set<string>>(new Set());

  // Standalone Home (phone) doesn't mount the Notebook workspace.
  useEffect(() => {
    if (inNotebook) return;
    const read = revision.current;
    let live = true;
    void Promise.allSettled([api.pinnedNotes(), api.recentNotes(12)]).then(([pins, recent]) => {
      if (!live || read !== revision.current) return;
      setUnavailable(pins.status === "rejected" || recent.status === "rejected");
      const notes = new Map<string, NoteSummary>();
      if (recent.status === "fulfilled") for (const n of recent.value) notes.set(n.id, n);
      if (pins.status === "fulfilled") for (const n of pins.value) notes.set(n.id, n);
      setStandalone([...notes.values()]);
    });
    return () => { live = false; };
  }, [inNotebook, items]);

  const list = notebook ? notebook.list : standalone;
  const { pins, recent } = useMemo(() => {
    if (!list) return { pins: [], recent: [] };
    const pins = list.filter(n => n.pinned).sort((a, b) => a.pinned!.localeCompare(b.pinned!));
    const opened = list.filter(n => n.opened && !n.pinned && n.kind !== "folder")
      .sort((a, b) => b.opened!.localeCompare(a.opened!));
    const recent: PreviewNote[] = homeShelfNotes(pins, items, opened, pins.length + 12).slice(pins.length);
    recent.sort((a, b) => (b.opened ?? b.updated).localeCompare(a.opened ?? a.updated));
    return { pins, recent };
  }, [list, items]);

  async function pin(id: string, on: boolean) {
    if (busy.has(id)) return;
    setBusy((prev) => new Set(prev).add(id));
    try {
      if (notebook) return await notebook.onPin(id, on);
      const note = await api.pinNote(id, on);
      revision.current++;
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

  // Standalone Home has no pane to pick a tab in. Carry that intent into Notebook.
  const open = notebook?.onOpen ?? ((id: string, tab?: "new" | "background") => {
    if (tab === "new") navigate(`/notes?id=${encodeURIComponent(id)}&tab=new`);
    else onOpen(id);
  });
  return { pins, recent, busy, open, pin, list, inNotebook, unavailable: !notebook && unavailable };
}

export function HomeShelf({ items, onOpen }: { items: HomeRecentItem[]; onOpen(id: string): void }) {
  const { t } = useI18n();
  const { pins, recent, busy, open, pin } = useHomeShelf(items, onOpen);
  if (!pins.length && !recent.length) return null;
  return (
    <HomeSection title={t("shell.nav.notebook")} link={t("settings.onboarding.openNotebook")} onOpen={() => navigate("/notes")}>
      <div className="home-note-groups">
        <NoteGroup notes={pins} pinned busy={busy} open={open} pin={pin} />
        <NoteGroup notes={recent} pinned={false} busy={busy} open={open} pin={pin} />
      </div>
    </HomeSection>
  );
}
