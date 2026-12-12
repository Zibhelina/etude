import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { copyMediaPaste, readMediaPaste, type MediaFormat } from "@/lib/media-paste";
import { t } from "@/lib/i18n";

export type ImportPaste = (data: DataTransfer | File, format: MediaFormat) => Promise<string> | null;
const MediaPasteContext = createContext<ImportPaste | null>(null);
const PendingContext = createContext(false);
export const useMediaPaste = () => useContext(MediaPasteContext);
export const usePendingPaste = () => useContext(PendingContext);

export function MediaPasteProvider({ children, onPendingChange }: { children: ReactNode; onPendingChange?(pending: boolean): void }) {
  const pending = useRef(0);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  const change = useRef(onPendingChange);
  change.current = onPendingChange;
  useEffect(() => {
    alive.current = true;
    return () => { alive.current = false; if (pending.current) change.current?.(false); };
  }, []);
  const copy = useCallback<ImportPaste>((data, format) => {
    let paste;
    try { paste = data instanceof File ? { sources: [{ file: data }] } : readMediaPaste(data); } catch {
      return null;
    }
    if (!paste) return null;
    if (++pending.current === 1) {
      setBusy(true);
      change.current?.(true);
    }
    const id = toast.loading(t("media.paste.copying"));
    const job = paste.sources.length > 1 && !paste.template
      ? Promise.allSettled(paste.sources.map((source) => copyMediaPaste({ sources: [source] }, format))).then((results) =>
          results.map((result) => {
            if (result.status === "rejected") throw result.reason;
            return result.value;
          }).join("\n"))
      : copyMediaPaste(paste, format);
    return job.then((text) => {
      toast.dismiss(id);
      return text;
    }, (e) => {
      toast.error(t("media.paste.copyFailed"), { id, description: (e as Error).message });
      throw e;
    }).finally(() => {
      if (--pending.current === 0 && alive.current) {
        setBusy(false);
        change.current?.(false);
      }
    });
  }, []);
  return <MediaPasteContext.Provider value={copy}><PendingContext.Provider value={busy}>{children}</PendingContext.Provider></MediaPasteContext.Provider>;
}
