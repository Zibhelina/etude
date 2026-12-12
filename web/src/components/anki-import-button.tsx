import { useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { announceDataChange } from "@/lib/agent-events";
import { api, type AnkiImportReport } from "@/lib/api";
import { fmtNumber, t, useI18n } from "@/lib/i18n";
import { isIOSApp } from "@/lib/platform";
import { addBeforeNavigate, navigate } from "@/lib/router";

function AnkiConfirmation({ file, finish }: { file: File; finish(report: AnkiImportReport | null): void }) {
  const { t } = useI18n();
  const [scheduling, setScheduling] = useState(true);
  const [busy, setBusy] = useState(false);
  const submitted = useRef(false);
  const cancel = () => { if (!submitted.current) finish(null); };
  const submit = async () => {
    if (submitted.current) return;
    submitted.current = true;
    setBusy(true);
    try {
      finish(await api.importAnki(file, { scheduling }));
    } catch (error) {
      importFailed(file, error);
      finish(null);
    }
  };
  return (
    <Dialog open onOpenChange={(open) => { if (!open) cancel(); }}>
      <DialogContent showCloseButton={false} className="grid-cols-1">
        <DialogHeader className="pr-0">
          <DialogTitle>{t("decks.empty.importAnki")}</DialogTitle>
          <DialogDescription className="text-base font-medium text-foreground [overflow-wrap:anywhere]"><bdi>{file.name}</bdi></DialogDescription>
        </DialogHeader>
        <div className="space-y-1 border-t border-[var(--et-hairline)] pt-2">
          <label className="flex min-h-11 items-center gap-3 text-[15px]">
            <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={scheduling} disabled={busy} onChange={(e) => setScheduling(e.target.checked)} />
            {t("decks.import.ankiScheduling")}
          </label>
          <p className="text-sm text-muted-foreground">{t("decks.import.ankiConflicts")}</p>
        </div>
        <DialogFooter>
          <Button type="button" variant="ghost" size="lg" disabled={busy} onClick={cancel}>{t("decks.common.cancel")}</Button>
          <Button type="button" size="lg" disabled={busy} onClick={submit} aria-live="polite">{busy ? t("decks.import.importing") : t("decks.common.import")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function importFailed(file: File, error: unknown) {
  toast.error(t("decks.import.failedTitle", { file: file.name }), { description: (error instanceof Error ? error.message : String(error)).slice(0, 400) });
}

// The invoking menu may be gone by the time the system picker returns. Host just
// the portalled dialog for this file, including when a batch contains several.
async function confirmAnki(file: File) {
  const root = createRoot(document.createDocumentFragment());
  try {
    return await new Promise<AnkiImportReport | null>((finish) => root.render(<AnkiConfirmation file={file} finish={finish} />));
  } finally {
    root.unmount();
  }
}

function reportImport(file: File, r: AnkiImportReport) {
  const parts = [
    t("decks.import.itemsSummary", { created: fmtNumber(r.items.created), updated: fmtNumber(r.items.updated), unchanged: fmtNumber(r.items.unchanged) }),
    t("decks.common.cardsCount", { count: r.cards, n: fmtNumber(r.cards) }),
    t("decks.import.reviewsCount", { count: r.reviews, n: fmtNumber(r.reviews) }),
    ...(r.media.files ? [t("decks.import.mediaPart", { n: fmtNumber(r.media.files) })] : []),
    ...(r.skipped.length ? [t("decks.import.skippedPart", { n: fmtNumber(r.skipped.length) })] : []),
  ];
  toast.success(t("decks.import.importedTitle", { file: file.name }), { description: parts.join(" · "), duration: 8000 });
}

/** Home accepts a single package. Decks and Browse also handle packs and courses. */
export function pickImportFiles(onImported: () => void, importOther?: (file: File) => Promise<void>) {
  const input = document.createElement("input");
  input.type = "file";
  // Safari and WKWebView grey out unknown extensions if accept is set on iOS.
  const ios = isIOSApp() || /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (!ios) input.accept = importOther ? ".json,.apkg,.colpkg,.html,.htm,application/json,text/html" : ".apkg,.colpkg";
  input.multiple = !!importOther;
  const trigger = document.activeElement;
  input.onchange = async () => {
    let imported = false;
    let anki = false;
    let left = false;
    const unsubscribe = addBeforeNavigate(() => { left = true; });
    try {
      for (const file of Array.from(input.files ?? [])) {
        if (left) break;
        try {
          const isAnki = /\.(apkg|colpkg)$/i.test(file.name);
          if (isAnki && file.size) {
            const report = await confirmAnki(file);
            if (!report) continue;
            reportImport(file, report);
            anki = true;
          } else if (importOther && !isAnki) {
            await importOther(file);
          } else {
            throw new Error(t("decks.import.ankiInvalid"));
          }
          imported = true;
        } catch (error) {
          importFailed(file, error);
        }
      }
      if (imported) onImported();
    } finally {
      unsubscribe();
    }
    // The importer reports a deck count, not names. Never infer one from the filename.
    if (anki && !left) navigate("/?library=1");
    else if (!left && trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
  };
  try {
    input.click();
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "AbortError")) toast.error(t("decks.import.pickerFailed"));
  }
}

export function AnkiImportButton({ className, children, onImported = announceDataChange }: { className?: string; children: ReactNode; onImported?(): void }) {
  return <button type="button" className={className} onClick={() => pickImportFiles(onImported)}>{children}</button>;
}
