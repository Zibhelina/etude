import { useEffect, useState } from "react";
import { FileCode2 } from "lucide-react";
import { fileLanguage } from "@/editor/file-editor";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";

/** New file: asks for the name with its extension first, since the extension is what decides the language. */
export function NewFileDialog({ open, onClose, onCreate }: { open: boolean; onClose(): void; onCreate(name: string): void }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  useEffect(() => void (open && setName("")), [open]);
  const clean = name.trim();
  const bad = /[\\/:*?"<>|]/.test(clean);
  const lang = clean ? (/\.m$/i.test(clean) ? "MATLAB" : fileLanguage(clean)?.name ?? null) : null;
  const ok = !!clean && !bad;
  const submit = () => ok && onCreate(clean);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="note-newfile sm:max-w-[26rem]" onOpenAutoFocus={(e) => (e.preventDefault(), (e.currentTarget as HTMLElement).querySelector("input")?.focus())}>
        <DialogTitle className="text-[17px]">{t("notes.newFile.title")}</DialogTitle>
        <DialogDescription className="text-[13px]">{t("notes.newFile.desc")}</DialogDescription>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="main.py"
            aria-label={t("notes.newFile.nameAria")}
            spellCheck={false}
            autoComplete="off"
            maxLength={200}
            className="note-newfile-input"
          />
          <div className={cn("flex min-h-[18px] items-center gap-1.5 text-[12.5px]", bad ? "text-[var(--danger)]" : "text-muted-foreground")} aria-live="polite">
            {bad ? (
              t("notes.newFile.invalidChars")
            ) : clean ? (
              <>
                <FileCode2 className="size-3.5" /> {lang ?? t("notes.view.plainText")}
              </>
            ) : null}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="lib-raised inline-flex h-9 items-center rounded-[10px] px-4 text-[14px] font-[600]">{t("notes.common.cancel")}</button>
            <button type="submit" disabled={!ok} className="lib-primary inline-flex h-9 items-center rounded-[10px] px-4 text-[14px] font-[600] disabled:opacity-50">{t("notes.newFile.create")}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
