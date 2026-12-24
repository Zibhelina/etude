import { memo, Suspense, useState } from "react";
import { LazyEtudexPage, LazyNotesPage } from "@/lib/lazy-pages";
import { useDockedDrawer, useNotesSlot } from "@/lib/sidebar-slot";
import { cn } from "@/lib/utils";

/** Memoized workbench hosts so toggling sidebar/chrome state never re-renders mounted Notebook or Etudex trees.
 *  Each workbench mounts lazily on first visit (or Notebook drawer open) and stays mounted afterward so switching stays instant. */
export const NotesWorkbenchHost = memo(function NotesWorkbenchHost({
  id,
  active,
}: {
  id: string | null;
  active: boolean;
}) {
  const dockedDrawer = useDockedDrawer();
  const notesSlot = useNotesSlot();
  const wantsNotes = active || dockedDrawer === "notes" || notesSlot !== null;
  const [mounted, setMounted] = useState(wantsNotes);
  if (wantsNotes && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      data-workbench-layer="notes"
      className={cn("workbench-layer", !active && "is-backgrounded")}
      aria-hidden={!active || undefined}
      inert={!active || undefined}
    >
      <Suspense fallback={null}>
        <LazyNotesPage id={id} active={active} />
      </Suspense>
    </div>
  );
});

export const EtudexWorkbenchHost = memo(function EtudexWorkbenchHost({ active }: { active: boolean }) {
  const [mounted, setMounted] = useState(active);
  if (active && !mounted) setMounted(true);
  if (!mounted) return null;
  return (
    <div
      data-workbench-layer="etudex"
      className={cn("workbench-layer", !active && "is-backgrounded")}
      aria-hidden={!active || undefined}
      inert={!active || undefined}
    >
      <Suspense fallback={null}>
        <LazyEtudexPage active={active} />
      </Suspense>
    </div>
  );
});
