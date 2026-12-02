// Shared Library helpers and dialogs used by both desktop (`decks.tsx`) and phone (`phone-decks.tsx`) views,
// kept separate to avoid a circular dependency between those modules.
import { useEffect, useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Mark } from "@/components/phone-shell";
import { api, type DeckNode, type InstalledCourseInfo, type Stats } from "@/lib/api";
import { isIOSApp } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { fmtDate, fmtNumber } from "@/lib/i18n";

const plural = (n: number, w: string) => `${fmtNumber(n)} ${w}${n === 1 ? "" : "s"}`;

/** The decks, courses and today's numbers, reloaded when the window comes back into focus. */
export function useLibrary() {
  const [decks, setDecks] = useState<DeckNode[] | null>(null);
  const [courses, setCourses] = useState<InstalledCourseInfo[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const reload = () =>
    Promise.all([
      api.decks().then((all) => setDecks(all.filter((d) => !d.archived))),
      api.courses().then((r) => setCourses(r.courses)).catch(() => {}),
      api.stats({}, 14).then(setStats).catch(() => {}),
    ]).catch((e) => toast.error((e as Error).message));
  useEffect(() => {
    void reload();
    const onFocus = () => void reload();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, []);
  return { decks, courses, stats, reload };
}

/** The date over the title, like "Thursday, Nov 5". */
export const todayKicker = () => fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" });

/** New, learning and due as marks with numbers, then a quiet note (subdecks, cards, or nothing due). */
export function DeckCounts({ d, note, className }: { d: DeckNode; note?: string; className?: string }) {
  const watch = d.mode === "watch";
  const items = watch
    ? []
    : [
        { v: d.new, kind: "new" as const, cls: "text-new", label: "new" },
        { v: d.learning, kind: "learn" as const, cls: "text-learn", label: "learning" },
        { v: d.review, kind: "due" as const, cls: "text-review", label: "due" },
      ].filter((i) => i.v);
  const lead = watch ? `tour · ${plural(d.cards, "card")}` : !items.length ? (d.cards ? "Nothing due" : "Empty") : null;
  return (
    <span className={cn("flex min-w-0 items-center gap-x-3 overflow-hidden text-[13px] whitespace-nowrap text-muted-foreground tabular", className)}>
      {items.map((i) => (
        <span key={i.kind} className={cn("inline-flex items-center gap-1 font-semibold", i.cls)} aria-label={`${i.v} ${i.label}`}>
          <Mark kind={i.kind} />
          {fmtNumber(i.v)}
        </span>
      ))}
      {lead && <span>{lead}</span>}
      {note && <span className="inline-flex min-w-0 items-center gap-3 truncate"><span aria-hidden className="text-muted-foreground/50">·</span>{note}</span>}
    </span>
  );
}

export function NewDeckDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange(o: boolean): void; onDone(): void }) {
  const [name, setName] = useState("");
  const create = async () => {
    if (!name.trim()) return;
    try {
      await api.createDeck(name.trim());
      onOpenChange(false);
      setName("");
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New deck</DialogTitle>
          <DialogDescription>Use :: for subdecks, like Course::Week 1. You can pick an icon for it from its menu afterwards.</DialogDescription>
        </DialogHeader>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Deck name" aria-label="Deck name" />
        <DialogFooter>
          <Button onClick={create} disabled={!name.trim()}>Create</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImportButton({ onDone, phone }: { onDone(): void; phone?: boolean }) {
  const pick = useImportPicker(onDone);
  if (phone)
    return (
      <button onClick={pick} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border bg-card text-[15px] active:bg-accent"><Upload className="size-4" />Import a file</button>
    );
  return (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={pick}><Upload className="size-4" />Import</Button>
  );
}

/** Opens a file picker and imports every pack or Anki file chosen, with a toast per file. */
export function useImportPicker(onDone: () => void) {
  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    // iOS Safari and WKWebView grey out .apkg/.colpkg when accept lists unknown extensions, so leave accept open on iOS.
    const ios = isIOSApp() || (typeof navigator !== "undefined" && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)));
    if (!ios) input.accept = ".json,.apkg,.colpkg,.html,.htm,application/json,text/html";
    input.multiple = true;
    input.onchange = async () => {
      for (const f of Array.from(input.files ?? [])) {
        try {
          if (/\.(apkg|colpkg)$/i.test(f.name)) {
            const r = await api.importAnki(f);
            const media = r.media.files ? ` · ${r.media.files} media` : "";
            const skipped = r.skipped.length ? ` · ${r.skipped.length} skipped` : "";
            toast.success(`Imported ${f.name}`, { description: `${r.items.created} new, ${r.items.updated} updated, ${r.items.unchanged} unchanged · ${r.cards} cards · ${r.reviews} reviews${media}${skipped}` });
          } else if (/\.(html|htm)$/i.test(f.name)) {
            const r = await api.importCourse({ html: await f.text(), filename: f.name });
            toast.success(`${r.status === "updated" ? "Updated" : "Imported"} course ${r.course.manifest.name}`);
          } else {
            const parsed = JSON.parse(await f.text());
            if ((parsed?.manifest?.etude === "course/1" && typeof parsed?.html === "string") || (parsed?.etudeMarket === 1 && parsed?.kind === "course")) {
              const r = await api.importCourse(parsed);
              toast.success(`${r.status === "updated" ? "Updated" : "Imported"} course ${r.course.manifest.name}`);
            } else {
              const r = await api.importPack(parsed);
              const assets = r.assets?.created + r.assets?.updated ? ` · ${r.assets.created + r.assets.updated} asset files` : "";
              toast.success(`Imported ${f.name}`, { description: `${r.items.created} new, ${r.items.updated} updated, ${r.items.unchanged} unchanged${assets}` });
            }
          }
        } catch (e) {
          toast.error(`Couldn't import ${f.name}`, { description: (e as Error).message.slice(0, 400) });
        }
      }
      onDone();
    };
    input.click();
  };
  return pick;
}
