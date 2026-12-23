// What the phone composer's + opens: photos, files, or a page from the Notebook.
import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, FileUp, Image as ImageIcon, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { PhoneAskSearch, PhoneAskSheet, PhoneAskSkeleton, type AskViewport } from "@/components/phone-ask-sheet";
import { PhoneNotebookIcon } from "@/components/phone-icons";
import { api, type NoteSummary } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { fmtDate, useI18n } from "@/lib/i18n";

/** A page as the Markdown file the message carries. */
export function noteFile(title: string, text: string): File {
  const name = title.replace(/[\\/:*?"<>|\n]+/g, " ").trim().slice(0, 80) || "note";
  return new File([`# ${title}\n\n${text}`], `${name}.md`, { type: "text/markdown" });
}

export function PhoneAskAttach({ open, onClose, vp, onPhotos, onFiles, onAdd }: {
  open: boolean;
  onClose(): void;
  vp: AskViewport;
  onPhotos(): void;
  onFiles(): void;
  onAdd(files: File[]): void;
}) {
  const { t } = useI18n();
  const [level, setLevel] = useState<"root" | "notes">("root");
  const [notes, setNotes] = useState<NoteSummary[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState("");
  const [adding, setAdding] = useState<string | null>(null);
  const openRef = useRef(open);
  openRef.current = open;

  useEffect(() => {
    if (!open) return;
    setLevel("root");
    setQuery("");
    setNotes(null);
    setAdding(null);
  }, [open]);
  useEffect(() => {
    if (!open || level !== "notes") return;
    const ctl = new AbortController();
    setFailed(false);
    api.notes(false, { signal: ctl.signal }).then(
      (list) => setNotes(list.filter((n) => !n.kind || n.kind === "page").sort((a, b) => b.updated.localeCompare(a.updated))),
      () => {
        if (!ctl.signal.aborted) setFailed(true);
      },
    );
    return () => ctl.abort();
  }, [open, level, attempt]);

  const q = query.trim().toLowerCase();
  const shown = useMemo(() => (notes ?? []).filter((n) => !q || n.title.toLowerCase().includes(q)).slice(0, 80), [notes, q]);

  const addNote = async (n: NoteSummary) => {
    if (adding) return;
    haptic("light");
    setAdding(n.id);
    try {
      const note = await api.note(n.id);
      if (!openRef.current) return;
      if (!note.text.trim()) {
        toast(t("agent.phone.attach.emptyNote"));
        return;
      }
      onAdd([noteFile(note.title.trim() || t("agent.phone.attach.untitled"), note.text)]);
      onClose();
    } catch (e) {
      toast.error(t("agent.attach.failed", { name: n.title }), { description: (e as Error).message });
    } finally {
      setAdding(null);
    }
  };
  const choose = (run: () => void) => () => {
    haptic("light");
    // The picker has to open inside the tap that asked for it.
    run();
    onClose();
  };

  const inNotes = level === "notes";
  return (
    <PhoneAskSheet
      open={open}
      onClose={onClose}
      onBack={inNotes ? () => { haptic("light"); setLevel("root"); } : undefined}
      backLabel={t("agent.phone.attach.title")}
      vp={vp}
      tall={inNotes}
      title={t(inNotes ? "agent.phone.attach.note" : "agent.phone.attach.title")}
      data-phone-ask-attach-sheet={level}
    >
      {inNotes ? (
        <>
          <PhoneAskSearch value={query} onChange={setQuery} label={t("agent.phone.attach.searchNotes")} placeholder={t("agent.phone.attach.searchNotes")} />
          <div className="m-ask-sheet-scroll">
            {failed ? (
              <div className="m-ask-sheet-empty" role="alert">
                <p>{t("agent.phone.attach.notesFailed")}</p>
                <button type="button" className="m-ask-btn" onClick={() => setAttempt((n) => n + 1)}>{t("compose.retry")}</button>
              </div>
            ) : !notes ? (
              <PhoneAskSkeleton rows={6} label={t("decks.common.loading")} />
            ) : !shown.length ? (
              <div className="m-ask-sheet-empty"><p>{t(q ? "agent.phone.attach.noMatch" : "home.phone.noNotes")}</p></div>
            ) : (
              shown.map((n) => (
                <button key={n.id} type="button" className="m-ac-row" disabled={!!adding} onClick={() => void addNote(n)}>
                  <span className="m-ac-row-ic"><PhoneNotebookIcon className="size-[18px]" /></span>
                  <span className="m-ac-row-body">
                    <strong>{n.title.trim() || t("agent.phone.attach.untitled")}</strong>
                    <small>{fmtDate(n.updated, { month: "short", day: "numeric" })}</small>
                  </span>
                  {adding === n.id && <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" />}
                </button>
              ))
            )}
          </div>
        </>
      ) : (
        <div className="px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
          <button type="button" className="m-ac-row" onClick={choose(onPhotos)}>
            <span className="m-ac-row-ic"><ImageIcon className="size-[19px]" strokeWidth={1.75} /></span>
            <span className="m-ac-row-body"><strong>{t("agent.phone.attach.photos")}</strong></span>
          </button>
          <button type="button" className="m-ac-row" onClick={choose(onFiles)}>
            <span className="m-ac-row-ic"><FileUp className="size-[19px]" strokeWidth={1.75} /></span>
            <span className="m-ac-row-body">
              <strong>{t("agent.phone.attach.files")}</strong>
              <small>{t("agent.phone.attach.filesHint")}</small>
            </span>
          </button>
          <button type="button" className="m-ac-row" onClick={() => { haptic("light"); setLevel("notes"); }}>
            <span className="m-ac-row-ic"><PhoneNotebookIcon className="size-[19px]" /></span>
            <span className="m-ac-row-body">
              <strong>{t("agent.phone.attach.note")}</strong>
              <small>{t("agent.phone.attach.noteHint")}</small>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        </div>
      )}
    </PhoneAskSheet>
  );
}
