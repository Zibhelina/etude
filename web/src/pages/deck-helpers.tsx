// Shared Library helpers and dialogs used by both desktop (`decks.tsx`) and phone (`phone-decks.tsx`) views,
// kept separate to avoid a circular dependency between those modules.
import { useCallback, useEffect, useRef, useState } from "react";
import { Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Mark } from "@/components/phone-shell";
import { api, type DeckNode, type InstalledCourseInfo, type LibraryStats, type Stats } from "@/lib/api";
import { isIOSApp } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";

/** The decks, courses and today's numbers, reloaded when the window comes back into focus (deduplicated). */
export function useLibrary() {
  const [decks, setDecks] = useState<DeckNode[] | null>(null);
  const [courses, setCourses] = useState<InstalledCourseInfo[]>([]);
  const [stats, setStats] = useState<LibraryStats | Stats | null>(null);
  const inflightRef = useRef<Promise<unknown> | null>(null);
  const lastFetchedAtRef = useRef(0);

  const reload = useCallback(() => {
    if (inflightRef.current) return inflightRef.current;
    const p = Promise.all([
      api.decks().then((all) => setDecks(all.filter((d) => !d.archived))),
      api.courses().then((r) => setCourses(r.courses)).catch(() => {}),
      api
        .libraryStats(14)
        .catch(() => api.stats({}, 14))
        .then(setStats)
        .catch(() => {}),
    ])
      .then(() => {
        lastFetchedAtRef.current = Date.now();
      })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => {
        if (inflightRef.current === p) inflightRef.current = null;
      });
    inflightRef.current = p;
    return p;
  }, []);

  useEffect(() => {
    void reload();
    const onFocus = () => {
      if (Date.now() - lastFetchedAtRef.current < 5_000) return;
      void reload();
    };
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [reload]);
  return { decks, courses, stats, reload };
}

/** The date over the title, like "Thursday, Nov 5". */
export const todayKicker = () => fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" });

/** New, learning and due as marks with numbers, then a quiet note (subdecks, cards, or nothing due). */
export function DeckCounts({ d, note, className }: { d: DeckNode; note?: string; className?: string }) {
  const { t: tr, fmtNumber: fn } = useI18n();
  const watch = d.mode === "watch";
  const items = watch
    ? []
    : [
        { v: d.new, kind: "new" as const, cls: "text-new", key: "decks.common.countNew" },
        { v: d.learning, kind: "learn" as const, cls: "text-learn", key: "decks.common.countLearning" },
        { v: d.review, kind: "due" as const, cls: "text-review", key: "decks.common.countDue" },
      ].filter((i) => i.v);
  const lead = watch
    ? tr("decks.counts.tourCards", { count: d.cards, n: fn(d.cards) })
    : !items.length
      ? d.cards
        ? tr("decks.common.nothingDue")
        : tr("decks.common.empty")
      : null;
  return (
    <span className={cn("flex min-w-0 items-center gap-x-2 overflow-hidden text-[13px] whitespace-nowrap text-muted-foreground tabular", className)}>
      {items.map((i) => (
        <span key={i.kind} className={cn("inline-flex shrink-0 items-center gap-1 font-semibold", i.cls)} aria-label={tr(i.key, { n: fn(i.v) })}>
          <Mark kind={i.kind} />
          {fn(i.v)}
        </span>
      ))}
      {lead && <span className="shrink-0">{lead}</span>}
      {note && (
        <span className="inline-flex min-w-0 items-center gap-2">
          <span aria-hidden className="shrink-0 text-muted-foreground/50">·</span>
          <span className="min-w-0 truncate">{note}</span>
        </span>
      )}
    </span>
  );
}

export function NewDeckDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange(o: boolean): void; onDone(): void }) {
  const { t: tr } = useI18n();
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
          <DialogTitle>{tr("decks.common.newDeck")}</DialogTitle>
          <DialogDescription>{tr("decks.newDialog.description")}</DialogDescription>
        </DialogHeader>
        <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder={tr("decks.newDialog.namePlaceholder")} aria-label={tr("decks.newDialog.namePlaceholder")} />
        <DialogFooter>
          <Button onClick={create} disabled={!name.trim()}>{tr("decks.common.create")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ImportButton({ onDone, phone }: { onDone(): void; phone?: boolean }) {
  const { t: tr } = useI18n();
  const pick = useImportPicker(onDone);
  if (phone)
    return (
      <button onClick={pick} className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border bg-card text-[15px] active:bg-accent"><Upload className="size-4" />{tr("decks.common.importFile")}</button>
    );
  return (
    <Button variant="outline" size="sm" className="gap-1.5" onClick={pick}><Upload className="size-4" />{tr("decks.common.import")}</Button>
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
            const parts = [
              t("decks.import.itemsSummary", {
                created: fmtNumber(r.items.created),
                updated: fmtNumber(r.items.updated),
                unchanged: fmtNumber(r.items.unchanged),
              }),
              t("decks.common.cardsCount", { count: r.cards, n: fmtNumber(r.cards) }),
              t("decks.import.reviewsCount", { count: r.reviews, n: fmtNumber(r.reviews) }),
              ...(r.media.files ? [t("decks.import.mediaPart", { n: fmtNumber(r.media.files) })] : []),
              ...(r.skipped.length ? [t("decks.import.skippedPart", { n: fmtNumber(r.skipped.length) })] : []),
            ];
            toast.success(t("decks.import.importedTitle", { file: f.name }), { description: parts.join(" · ") });
          } else if (/\.(html|htm)$/i.test(f.name)) {
            const r = await api.importCourse({ html: await f.text(), filename: f.name });
            toast.success(t(r.status === "updated" ? "decks.import.updatedCourse" : "decks.import.importedCourse", { name: r.course.manifest.name }));
          } else {
            const parsed = JSON.parse(await f.text());
            if ((parsed?.manifest?.etude === "course/1" && typeof parsed?.html === "string") || (parsed?.etudeMarket === 1 && parsed?.kind === "course")) {
              const r = await api.importCourse(parsed);
              toast.success(t(r.status === "updated" ? "decks.import.updatedCourse" : "decks.import.importedCourse", { name: r.course.manifest.name }));
            } else {
              const r = await api.importPack(parsed);
              const assetCount = (r.assets?.created ?? 0) + (r.assets?.updated ?? 0);
              const parts = [
                t("decks.import.itemsSummary", {
                  created: fmtNumber(r.items.created),
                  updated: fmtNumber(r.items.updated),
                  unchanged: fmtNumber(r.items.unchanged),
                }),
                ...(assetCount ? [t("decks.import.assetFilesCount", { count: assetCount, n: fmtNumber(assetCount) })] : []),
              ];
              toast.success(t("decks.import.importedTitle", { file: f.name }), { description: parts.join(" · ") });
            }
          }
        } catch (e) {
          toast.error(t("decks.import.failedTitle", { file: f.name }), { description: (e as Error).message.slice(0, 400) });
        }
      }
      onDone();
    };
    input.click();
  };
  return pick;
}
