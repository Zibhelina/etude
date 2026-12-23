// Where the collection lives, importing packs and exporting everything.
import { useState } from "react";
import { ArchiveRestore, CircleAlert, CircleCheck, Download, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { api } from "@/lib/api";
import { etudeDownload, saveBlobFile } from "@/lib/local-url";
import { backupLocalCollection, localCore, serverless } from "@/lib/native";
import { Block, CopyValue, PhoneRow, Section, rich } from "@/components/settings-ui";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { useRetainedValue } from "@/lib/motion-presence";
import { usePhone } from "@/lib/phone";

type Counts = { created: number; updated: number; unchanged: number };
interface ImportReport {
  file: string;
  ok: boolean;
  items?: Counts;
  types?: Counts;
  decks?: number;
  presets?: number;
  tags?: number;
  error?: string;
}

export function DataSection({ dbPath, mediaDir }: { dbPath: string; mediaDir: string }) {
  const { t } = useI18n();
  const phone = usePhone();
  const [reports, setReports] = useState<ImportReport[]>([]);
  const [busy, setBusy] = useState(false);

  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.multiple = true;
    input.onchange = async () => {
      const files = Array.from(input.files ?? []);
      if (!files.length) return;
      setBusy(true);
      const out: ImportReport[] = [];
      for (const f of files) {
        try {
          let pack: unknown;
          try {
            pack = JSON.parse(await f.text());
          } catch (e) {
            throw new Error(t("settings.data.invalidJson", { error: (e as Error).message }));
          }
          const r = await api.importPack(pack);
          out.push({ file: f.name, ok: true, items: r.items, types: r.types, decks: r.decks, presets: r.presets, tags: r.tags });
        } catch (e) {
          out.push({ file: f.name, ok: false, error: (e as Error).message });
        }
        setReports([...out]);
      }
      setBusy(false);
    };
    input.click();
  };

  const stamp = new Date().toISOString().slice(0, 10);
  const reportList = reports.length > 0 && (
    <ul className="flex flex-col gap-2">
      {reports.map((r, i) => (
        <li key={i} className="flex gap-3 rounded-[12px] bg-foreground/[0.04] phone:bg-[var(--phone-wash)] px-3.5 py-3 text-sm">
          {r.ok ? <CircleCheck className="mt-0.5 size-4 shrink-0 text-success" /> : <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />}
          <div className="min-w-0 flex-1">
            <div className="break-all font-medium">{r.file}</div>
            {r.ok && r.items ? (
              <div className="mt-1 text-xs leading-relaxed text-muted-foreground">
                {rich(
                  t("settings.data.import.itemsSummary", {
                    created: fmtNumber(r.items.created),
                    updated: fmtNumber(r.items.updated),
                    unchanged: fmtNumber(r.items.unchanged),
                  }),
                  { n: (c) => <span className="tabular text-foreground/90">{c}</span> },
                )}
                {r.types && r.types.created + r.types.updated > 0 && (
                  t("settings.data.import.typesSummary", { created: fmtNumber(r.types.created), updated: fmtNumber(r.types.updated) })
                )}
                {!!r.decks && t("settings.data.import.decksSummary", { count: r.decks, n: fmtNumber(r.decks) })}
                {!!r.presets && t("settings.data.import.presetsSummary", { count: r.presets, n: fmtNumber(r.presets) })}
              </div>
            ) : (
              <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap break-words font-mono text-xs text-destructive">{r.error}</pre>
            )}
          </div>
        </li>
      ))}
    </ul>
  );

  return (
    <Section
      id="data"
      title={t("settings.data.title")}
      description={serverless() ? t("settings.data.descriptionServerless") : phone ? undefined : t("settings.data.descriptionLocal")}
    >
      {serverless() ? (
        <BrowserBackup />
      ) : phone ? null : (
        <Block>
          <div className="grid gap-4">
            <CopyValue label={t("settings.data.database")} value={dbPath} />
            <CopyValue label={t("settings.data.mediaFolder")} value={mediaDir} />
            <p className="text-sm text-muted-foreground">{t("settings.data.mediaFolderHint")}</p>
          </div>
        </Block>
      )}
      {phone ? (
        <>
          <PhoneRow
            icon={<Upload />}
            title={t("settings.data.import.title")}
            hint={t("settings.data.import.description")}
            busy={busy}
            onClick={pick}
          />
          {reports.length > 0 && <Block>{reportList}</Block>}
          <PhoneRow
            icon={<Download />}
            title={t("settings.data.export.title")}
            hint={t("settings.data.export.descriptionServerless")}
            href={api.exportUrl({})}
            download={`etude-${stamp}.pack.json`}
            onClick={(e) => etudeDownload(e as React.MouseEvent<HTMLAnchorElement>)}
          />
        </>
      ) : (
        <>
          <Block
            title={t("settings.data.import.title")}
            description={t("settings.data.import.description")}
            stackAside
            aside={
              <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={pick} disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}{t("settings.data.import.chooseFiles")}
              </Button>
            }
          >
            {reportList}
          </Block>
          <Block
            title={t("settings.data.export.title")}
            description={serverless() ? t("settings.data.export.descriptionServerless") : t("settings.data.export.descriptionLocal")}
            stackAside
            aside={
              <Button asChild variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8">
                <a href={api.exportUrl({})} download={`etude-${stamp}.pack.json`} onClick={etudeDownload}>
                  <Download className="size-4" />{t("settings.data.export.button")}
                </a>
              </Button>
            }
          />
        </>
      )}
    </Section>
  );
}

/** The browser edition's backup: the whole collection (database and media) as one zip, and back. */
function BrowserBackup() {
  const { t } = useI18n();
  const phone = usePhone();
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
  const core = localCore();

  const download = async () => {
    if (!core) return;
    setBusy("backup");
    try {
      const zip = await backupLocalCollection();
      if (!zip) return;
      const d = new Date();
      const filename = `etude-backup-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.zip`;
      await saveBlobFile(new Blob([zip as BlobPart], { type: "application/zip" }), filename);
    } catch (e) {
      toast.error(t("settings.data.backup.failed", { error: (e as Error).message }));
    } finally {
      setBusy(null);
    }
  };

  const [pending, setPending] = useState<File | null>(null);
  const shownPending = useRetainedValue(pending);
  const pickBackup = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".zip,application/zip";
    input.onchange = () => setPending(input.files?.[0] ?? null);
    input.click();
  };
  const restore = async (f: File) => {
    if (!core) return;
    setBusy("restore");
    try {
      await core.call("_restore", new Uint8Array(await f.arrayBuffer()));
      location.reload();
    } catch (e) {
      toast.error((e as Error).message.replace(/^Error: /, ""));
      setBusy(null);
    }
  };

  const confirmRestore = (
    <AlertDialog open={Boolean(pending)} onOpenChange={(open) => !open && setPending(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("settings.data.backup.restoreTitle", { name: shownPending?.name ?? "" })}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("settings.data.backup.restoreDescription")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t("settings.common.cancel")}</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={() => pending && void restore(pending)}>{t("settings.data.backup.restoreConfirm")}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
  if (phone) {
    return (
      <>
        <PhoneRow
          icon={<Download />}
          title={t("settings.data.backup.download")}
          hint={t("settings.data.backup.description")}
          busy={busy === "backup"}
          disabled={!!busy}
          onClick={() => void download()}
        />
        <PhoneRow
          icon={<ArchiveRestore />}
          title={t("settings.data.backup.restore")}
          busy={busy === "restore"}
          disabled={!!busy}
          onClick={pickBackup}
        />
        {confirmRestore}
      </>
    );
  }

  return (
    <Block
      title={t("settings.data.backup.title")}
      description={t("settings.data.backup.description")}
      stackAside
      aside={
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={download} disabled={!!busy}>
            {busy === "backup" ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}{t("settings.data.backup.download")}
          </Button>
          <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" onClick={pickBackup} disabled={!!busy}>
            {busy === "restore" ? <Loader2 className="size-4 animate-spin" /> : <ArchiveRestore className="size-4" />}{t("settings.data.backup.restore")}
          </Button>
        </div>
      }
    >
      {confirmRestore}
    </Block>
  );
}
