import { useMemo, useRef, useState } from "react";
import { ChevronDown, Database, FileArchive, FileText, Folder, Link2, LoaderCircle, Paperclip, Rows3, StickyNote, Upload } from "lucide-react";
import { toast } from "sonner";
import { NOTION_MAX_UPLOAD } from "../../../src/core/notion-types";
import { api, type NoteSummary, type NotionPreview } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { Action } from "@/components/ui/workspace";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const counts = [
  ["databases", Database, "notes.notion.databases"],
  ["pages", FileText, "notes.pagesAria"],
  ["rows", Rows3, "notes.notion.rows"],
  ["rowBodies", StickyNote, "notes.notion.rowBodies"],
  ["relations", Link2, "notes.notion.relations"],
  ["media", Paperclip, "notes.notion.media"],
  ["folders", Folder, "editor.folders.listAria"],
  ["pdfs", FileText, "notes.kind.pdf"],
] as const;

function destinations(notes: NoteSummary[]) {
  const byId = new Map(notes.map((n) => [n.id, n]));
  return notes.filter((n) => n.kind === "folder" && !n.archived && !n.local && !n.share?.readonly).map((n) => {
    const path = [n.title];
    const seen = new Set([n.id]);
    let parent = n.parentId && byId.get(n.parentId);
    while (parent && !seen.has(parent.id)) {
      path.unshift(parent.title);
      seen.add(parent.id);
      parent = parent.parentId && byId.get(parent.parentId);
    }
    return { id: n.id, path: path.join(" › ") };
  }).sort((a, b) => a.path.localeCompare(b.path));
}

interface Props {
  notes: NoteSummary[];
  onClose(): void;
  beforeImport(): Promise<void>;
  onImported(root: string, parent: string | null): Promise<void>;
}

export function NotionImportDialog({ notes, onClose, beforeImport, onImported }: Props) {
  const { t, fmtNumber } = useI18n();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File>();
  const [preview, setPreview] = useState<NotionPreview>();
  const [parent, setParent] = useState("");
  const [busy, setBusy] = useState<"preview" | "import" | null>(null);
  const [error, setError] = useState("");
  const [over, setOver] = useState(false);
  const folders = useMemo(() => destinations(notes), [notes]);

  const choose = async (next?: File) => {
    if (!next || busy) return;
    setPreview(undefined);
    setFile(next);
    if (!/\.zip$/i.test(next.name) || next.size > NOTION_MAX_UPLOAD) return setError(t("notes.notion.invalid"));
    setError("");
    setBusy("preview");
    try {
      setPreview(await api.previewNotionZip(next));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    if (busy || !file || !preview) return;
    setBusy("import");
    setError("");
    try {
      await beforeImport();
      const result = await api.importNotionZip(file, parent || null);
      if (!result.rootId) throw new Error(t("notes.notion.invalid"));
      toast.success(t("notes.import.success", { summary: result.stats.rootName }));
      await onImported(result.rootId, parent || null);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => { if (!open && busy !== "import") onClose(); }}>
      <DialogContent className="min-w-0 grid-cols-[minmax(0,1fr)] gap-5 rounded-[18px] max-w-[490px] !bg-card !backdrop-blur-none border-[var(--et-tile-border)]" aria-describedby={undefined} showCloseButton={busy !== "import"}>
        <DialogHeader>
          <DialogTitle className="text-[19px] font-semibold tracking-tight">{t("notes.notion.import")}</DialogTitle>
        </DialogHeader>
        <input type="file" ref={input} hidden accept=".zip,application/zip" onChange={(e) => {
          void choose(e.target.files?.[0]);
          e.target.value = "";
        }} />
        {preview && file ? (
          <>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <FileArchive className="size-[17px] shrink-0 text-muted-foreground" />
              <span title={file.name} className="truncate font-medium">{file.name}</span>
              <Action className="ml-auto" variant="ghost" disabled={!!busy} onClick={() => input.current?.click()}>{t("notes.notion.change")}</Action>
            </div>
            <dl className="grid grid-cols-2 border-t border-[var(--et-glass-border)] text-[13px] tabular-nums" aria-live="polite">
              {counts.map(([field, Icon, label], i) => (
                <div key={field} className={"flex min-w-0 items-center gap-2 border-b border-[var(--et-glass-border)] py-3 " + (i % 2 ? "border-l pl-4" : "pr-4")}>
                  <dt className="flex items-center gap-2 text-muted-foreground">
                    <Icon className="size-4 shrink-0 phone:hidden" />{t(label)}
                  </dt>
                  <dd className="ml-auto text-base font-semibold">{fmtNumber(preview[field])}</dd>
                </div>
              ))}
            </dl>
            <label className="grid min-w-0 gap-2 text-[13px] font-medium">
              {t("notes.notion.destination")}
              <span className="relative flex min-w-0 items-center">
                <Folder className="pointer-events-none absolute left-3 size-4 text-muted-foreground" />
                <select className="h-10 w-full min-w-0 appearance-none truncate rounded-[10px] border border-[var(--et-glass-border)] bg-[var(--et-input-bg)] pr-9 pl-9 text-sm outline-ring [&_option]:bg-background"
                  disabled={!!busy} value={parent} onChange={(e) => setParent(e.target.value)}>
                  <option value="">{t("notes.notebook")}</option>
                  {folders.map((f) => <option key={f.id} value={f.id}>{f.path}</option>)}
                </select>
                <ChevronDown className="pointer-events-none absolute right-3 size-4 text-muted-foreground" />
              </span>
            </label>
            {preview.warnings.length > 0 && (
              <details className="text-[13px]">
                <summary className="cursor-pointer font-medium tabular-nums">{t("notes.notion.warnings")} ({fmtNumber(preview.warnings.length)})</summary>
                <ul className="mt-2 list-disc space-y-1 pl-5 [overflow-wrap:anywhere] text-muted-foreground">
                  {preview.warnings.map((warning, i) => {
                    const info = preview.warningDetails?.[i];
                    if (!info) return <li key={`${i}-${warning}`}>{warning}</li>;
                    const key = "notes.notion." + info.kind;
                    const label = t(key);
                    const heading =
                      label !== key
                        ? label
                        : info.kind === "button"
                          ? "Notion button actions are not included in Markdown & CSV exports"
                          : warning;
                    return <li key={`${i}-${warning}`}>{heading === warning ? warning : `${heading} · ${info.detail}`}</li>;
                  })}
                </ul>
              </details>
            )}
            <div className="flex justify-end gap-2">
              <Action variant="ghost" disabled={!!busy} onClick={onClose}>{t("notes.common.cancel")}</Action>
              <Action disabled={!!busy} onClick={() => void submit()}>
                {busy && <LoaderCircle className="motion-safe:animate-spin" />}
                {t(busy ? "notes.import.loading" : "notes.start.import")}
              </Action>
            </div>
          </>
        ) : (
          <div className="grid gap-4">
            <button type="button" disabled={!!busy} onClick={() => input.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); e.stopPropagation(); setOver(false); void choose(e.dataTransfer.files[0]); }}
              className={"flex min-h-36 flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed px-4 text-sm font-medium outline-ring transition-colors " +
                (over ? "border-primary bg-primary/10" : "border-foreground/25 hover:bg-foreground/5")}>
              {busy ? <LoaderCircle className="size-6 motion-safe:animate-spin" /> : <Upload className="size-6 text-muted-foreground" />}
              <span role="status">{t(busy ? "notes.notion.reading" : "notes.notion.choose")}</span>
            </button>
            <section className="rounded-xl border border-[var(--et-glass-border)] bg-[var(--et-input-bg)] px-4 py-3.5" aria-label={t("notes.notion.tutorialTitle")}>
              <h3 className="text-[12.5px] font-semibold tracking-tight text-foreground">{t("notes.notion.tutorialTitle")}</h3>
              <ol className="mt-2.5 grid gap-2 text-[12.5px] leading-[1.45] text-muted-foreground">
                {(["step1", "step2", "step3", "step4"] as const).map((step, i) => (
                  <li key={step} className="flex items-start gap-2.5">
                    <span className="mt-0.5 inline-flex size-[18px] shrink-0 items-center justify-center rounded-full border border-[var(--et-glass-border)] text-[11px] font-semibold tabular-nums text-foreground">
                      {i + 1}
                    </span>
                    <span>{t("notes.notion." + step)}</span>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        )}
        {error && <p role="alert" className="text-sm break-words text-destructive">{t("notes.import.error", { error })}</p>}
      </DialogContent>
    </Dialog>
  );
}
