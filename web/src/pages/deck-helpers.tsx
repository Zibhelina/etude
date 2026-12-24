// Shared Library helpers and dialogs used by both desktop (`decks.tsx`) and phone (`phone-decks.tsx`) views,
// kept separate to avoid a circular dependency between those modules.
import { Action, Field } from "@/components/ui/workspace";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { FolderPlus, Layers, Plus, Upload } from "lucide-react";
import { navigate } from "@/lib/router";
import { archivedPath, samePath } from "@/lib/composer";
import "./deck-entry.css";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Mark } from "@/components/phone-mark";
import { api, type DeckNode, type InstalledCourseInfo, type LibraryStats, type Stats } from "@/lib/api";
import { DATA_EVENT } from "@/lib/agent";
import { EtudeImg } from "@/lib/local-url";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import { haptic } from "@/lib/haptics";
import { pickImportFiles } from "@/components/anki-import-button";
import { cn } from "@/lib/utils";
import { fmtDate, fmtNumber, t, useI18n } from "@/lib/i18n";
import { studyRemainingCounts } from "@/lib/study-counts";
import { resolveSingleDeckCover, type DeckSkinBundle, type DeckSkinSlot } from "@/lib/deck-skins";

/** The decks, courses and today's numbers, reloaded when the window comes back into focus (deduplicated). */
export function useLibrary({ inlineError = false }: { inlineError?: boolean } = {}) {
  const [decks, setDecks] = useState<DeckNode[] | null>(null);
  const [courses, setCourses] = useState<InstalledCourseInfo[]>([]);
  const [stats, setStats] = useState<LibraryStats | Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inflightRef = useRef<Promise<unknown> | null>(null);
  const lastFetchedAtRef = useRef(0);
  const loadedRef = useRef(false);

  const fetchLibrary = useCallback(() => {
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
        loadedRef.current = true;
        setError(null);
      })
      .catch((e) => {
        setError((e as Error).message);
        // The phone shows a first load that failed in the page itself.
        if (!inlineError || loadedRef.current) toast.error((e as Error).message);
      })
      .finally(() => {
        if (inflightRef.current === p) inflightRef.current = null;
      });
    inflightRef.current = p;
    return p;
  }, [inlineError]);

  // Every mutation (including moves and imports) needs a read started after it finished. Callers that arrive
  // while one is running share the next.
  const queuedRef = useRef<Promise<unknown> | null>(null);
  const reload = useCallback(() => {
    if (!inflightRef.current) return fetchLibrary();
    queuedRef.current ??= inflightRef.current.then(() => {
      queuedRef.current = null;
      return fetchLibrary();
    });
    return queuedRef.current;
  }, [fetchLibrary]);

  // A sync or an assistant change arrives as an event and as a new screen revision together: read once for both.
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const refresh = useCallback(() => {
    refreshTimer.current ??= setTimeout(() => {
      refreshTimer.current = undefined;
      void reload();
    }, 0);
  }, [reload]);
  useEffect(() => () => {
    clearTimeout(refreshTimer.current);
    refreshTimer.current = undefined;
  }, []);
  useScreenRefresh(refresh);

  useEffect(() => {
    void fetchLibrary();
    const onFocus = () => {
      if (Date.now() - lastFetchedAtRef.current < 5_000) return;
      void fetchLibrary();
    };
    window.addEventListener("focus", onFocus);
    window.addEventListener(SYNC_RECEIVED_EVENT, refresh);
    window.addEventListener(DATA_EVENT, refresh);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SYNC_RECEIVED_EVENT, refresh);
      window.removeEventListener(DATA_EVENT, refresh);
    };
  }, [fetchLibrary, refresh]);
  return { decks, courses, stats, error, reload, afterSave: reload };
}

/** The date over the title, like "Thursday, Nov 5". */
export const todayKicker = () => fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" });

/** New, learning and due as marks with numbers, then a quiet note (subdecks, cards, or nothing due). */
export function DeckCounts({ d, note, className, tracks }: { d: DeckNode; note?: string; className?: string; tracks?: string }) {
  const { t: tr, fmtNumber: fn } = useI18n();
  const watch = d.mode === "watch";
  const rem = studyRemainingCounts(d);
  const items = watch
    ? []
    : [
        { v: rem.new, kind: "new" as const, cls: "text-new", key: "decks.common.countNew" },
        { v: rem.learning, kind: "learn" as const, cls: "text-learn", key: "decks.common.countLearning" },
        { v: rem.review, kind: "due" as const, cls: "text-review", key: "decks.common.countDue" },
      ].filter((i) => i.v);
  const lead = watch
    ? tr("decks.counts.tourCards", { count: d.cards, n: fn(d.cards) })
    : !items.length
      ? d.cards
        ? tr("decks.common.nothingDue")
        : tr("decks.common.empty")
      : null;
  return (
    <span
      className={cn("flex min-w-0 items-center gap-x-2 overflow-hidden text-[13px] whitespace-nowrap text-muted-foreground tabular", tracks && !lead && "grid font-semibold", className)}
      style={tracks && !lead ? { gridTemplateColumns: tracks } : undefined}
    >
      {items.map((i) => (
        <span key={i.kind} className={cn("inline-flex shrink-0 items-center gap-1 font-semibold", i.cls)}
          style={tracks ? { gridColumn: { new: 1, learn: 2, due: 3 }[i.kind] } : undefined}
          aria-label={tr(i.key, { n: fn(i.v) })}>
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

/** Desktop rows, covers and the deck page: all three marks stay in place, with zeroes dimmed. `labels` spells them out. */
export function DeckTally({ d, tracks, labels }: { d: DeckNode; tracks?: string; labels?: boolean }) {
  const { t: tr, fmtNumber: fn } = useI18n();
  const rem = studyRemainingCounts(d);
  if (d.mode === "watch" || !rem.total) {
    return (
      <span className="dk-tally">
        <small>{d.mode === "watch" ? tr("decks.counts.tourCards", { count: d.cards, n: fn(d.cards) }) : tr(d.cards ? "decks.common.nothingDue" : "decks.common.empty")}</small>
      </span>
    );
  }
  return (
    <span className="dk-tally" data-counts style={tracks ? { gridTemplateColumns: tracks } : undefined}>
      {([["new", rem.new, "decks.common.countNew"], ["learn", rem.learning, "decks.common.countLearning"], ["due", rem.review, "decks.common.countDue"]] as const).map(([kind, v, key]) => {
        const label = tr(key, { n: fn(v) });
        return <span key={kind} data-kind={kind} data-zero={v ? undefined : ""} title={label} aria-label={label}><Mark kind={kind} />{labels ? label : fn(v)}</span>;
      })}
    </span>
  );
}

/** A deck's cover image: its own skin bundle at the requested layout slot, or the editorial artwork its name maps to. */
export function DeckArt({ skin, skinBundle, slot = "card", name }: { skin?: string | null; skinBundle?: DeckSkinBundle | null; slot?: DeckSkinSlot; name: string }) {
  const [failed, setFailed] = useState<string>();
  const own = resolveSingleDeckCover({ name, skin, skinBundle }, slot, false);
  const src = own && own !== failed ? own : resolveSingleDeckCover({ name }, slot, true);
  if (!src) return null;
  const props = { src, alt: "", draggable: false, onError: () => setFailed(src) };
  // Uploaded covers go through the media bridge (the web edition has no server); bundled art doesn't need it.
  return src.startsWith("/media/") ? <EtudeImg {...props} /> : <img loading="lazy" decoding="async" {...props} />;
}

const LazyNewItemDialog = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));

/** Keep a single draft and its receipt alive while the page changes underneath it. */
export function useDeckComposer(onCreated: () => void, defaultDeck?: string) {
  const [open, setOpen] = useState(false);
  const [mounted, setMounted] = useState(false);
  const [tab, setTab] = useState<"single" | "paste">("single");
  const start = useCallback((initial: "single" | "paste" = "single") => {
    setTab(initial);
    setMounted(true);
    setOpen(true);
  }, []);
  const composer = (
    <div className="deck-entry-receipt">
      {mounted && (
        <Suspense fallback={null}>
          <LazyNewItemDialog open={open} onOpenChange={setOpen} defaultDeck={defaultDeck} initialTab={tab} onCreated={onCreated} />
        </Suspense>
      )}
    </div>
  );
  return { composer, start, open };
}

export function EmptyDecks({ onMake, onNew, onImport }: { onMake(): void; onNew(): void; onImport(): void }) {
  const { t } = useI18n();
  return (
    <section className="deck-entry phone:mx-5">
      <span className="deck-entry-emblem" aria-hidden><Layers size={22} /></span>
      <h2>{t("deckEntry.start")}</h2>
      <div className="deck-entry-actions">
        <Button onClick={onMake}><Plus />{t("deckEntry.make")}</Button>
        <Button variant="outline" onClick={onNew}><FolderPlus />{t("decks.common.newDeck")}</Button>
        <Button variant="ghost" onClick={onImport}><Upload />{t("decks.common.import")}</Button>
      </div>
    </section>
  );
}

export function NewDeckDialog({ open, onOpenChange, onDone }: { open: boolean; onOpenChange(o: boolean): void; onDone(): void }) {
  const { t: tr } = useI18n();
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) {
      setName("");
      setError("");
      setBusy(false);
    }
  }, [open]);

  const create = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy || !name.trim()) return;
    const parts = name.split("::").map((part) => part.trim());
    if (parts.some((part) => !part)) return setError(tr("deckEntry.invalidName"));
    const path = parts.join("::");
    setBusy(true);
    try {
      // Explain conflicts inline. The atomic write also checks for races with other windows.
      const existing = await api.decks(true);
      if (archivedPath(path, existing)) return setError(tr("deckEntry.archived"));
      if (existing.some((d) => samePath(d.name, path))) return setError(tr("deckEntry.exists"));
      const created = await api.createDeck(path, true);
      haptic("success");
      onOpenChange(false);
      setName("");
      setError("");
      onDone();
      navigate(`/deck?name=${encodeURIComponent(created.name)}`);
    } catch (e) {
      haptic("error");
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (busy) return;
      if (!next) { setError(""); setName(""); }
      onOpenChange(next);
    }}>
      <DialogContent aria-describedby={undefined}>
        <form onSubmit={create} className="grid gap-4">
          <DialogHeader><DialogTitle>{tr("decks.common.newDeck")}</DialogTitle></DialogHeader>
          <label className="grid gap-2 text-sm font-medium">
            {tr("decks.newDialog.namePlaceholder")}
            <Field
              autoFocus
              value={name}
              disabled={busy}
              aria-invalid={!!error}
              enterKeyHint="done"
              onChange={(e) => { setName(e.target.value); setError(""); }}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing && !e.repeat) { e.preventDefault(); void create(); } }}
            />
          </label>
          {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          <DialogFooter>
            <Action type="submit" disabled={busy || !name.trim()}>
              {busy ? tr("decks.common.loading") : tr("decks.common.create")}
            </Action>
          </DialogFooter>
        </form>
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
    <Action variant="outline" onClick={pick}><Upload className="size-4" />{tr("decks.common.import")}</Action>
  );
}

export function useImportPicker(onDone: () => void) {
  return () => pickImportFiles(onDone, importPackOrCourse);
}

export function isCourseImportPayload(parsed: unknown): boolean {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
  const obj = parsed as Record<string, unknown>;
  const manifest = obj.manifest && typeof obj.manifest === "object" ? (obj.manifest as Record<string, unknown>) : null;
  const pkg = obj.package && typeof obj.package === "object" ? (obj.package as Record<string, unknown>) : null;
  const pkgManifest = pkg?.manifest && typeof pkg.manifest === "object" ? (pkg.manifest as Record<string, unknown>) : null;
  return (
    (manifest?.etude === "course/1" && typeof obj.html === "string") ||
    manifest?.etude === "course/2" ||
    obj.etude === "course/2" ||
    (pkgManifest?.etude === "course/1" && typeof pkg?.html === "string") ||
    pkgManifest?.etude === "course/2" ||
    (obj.etudeMarket === 1 && obj.kind === "course")
  );
}

async function importPackOrCourse(file: File) {
  const html = /\.(html|htm)$/i.test(file.name);
  const parsed = html ? { html: await file.text(), filename: file.name } : JSON.parse(await file.text());
  if (html || isCourseImportPayload(parsed)) {
    const r = await api.importCourse(parsed);
    toast.success(
      t(r.status === "updated" ? "decks.import.updatedCourse" : "decks.import.importedCourse", { name: r.course.manifest.name }),
      { action: { label: t("notes.common.open"), onClick: () => navigate("/courses") } },
    );
    return;
  }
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
  toast.success(t("decks.import.importedTitle", { file: file.name }), { description: parts.join(" · ") });
}
