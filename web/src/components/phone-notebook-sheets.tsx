// Phone only: the Notebook's bottom sheets (a frame, a short form with one name in it, and the Create list).
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Code2, Database, FileDown, FilePlus2, FileType, FolderPlus, Mic, PenTool, SquareKanban } from "lucide-react";
import { ActionSheet, useSheetDetent } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";
import { t } from "@/lib/i18n";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";

const FOCUSABLE = "button:enabled, input:enabled, select:enabled, textarea:enabled, a[href]";

export function NotebookSheet({ open, onClose, title, done, children }: {
  open: boolean;
  onClose(): void;
  title: string;
  /** The word that closes it: Cancel for a form, Done for a picker. */
  done: string;
  children: ReactNode;
}) {
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose, expandable: false });
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement;
    const el = root.current;
    // iOS only raises the keyboard for a focus made close to the tap.
    (el?.querySelector<HTMLElement>("[data-autofocus]") ?? el)?.focus({ preventScroll: true });
    return () => {
      if (before instanceof HTMLElement && before.isConnected && !before.matches("input, textarea, [contenteditable]")) before.focus({ preventScroll: true });
    };
  }, [open]);
  if (!presence.mounted) return null;
  return createPortal(
    <div
      ref={root}
      tabIndex={-1}
      className="pn-sheet-root fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      {...presence.props}
      onKeyDown={(e) => {
        if (e.defaultPrevented || e.nativeEvent.isComposing || !e.currentTarget.contains(e.target as Node)) return;
        if (e.key === "Escape") {
          e.preventDefault();
          onClose();
        } else if (e.key === "Tab") {
          const all = e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE);
          const first = all[0], last = all[all.length - 1];
          if (!first || e.target === e.currentTarget || e.target === (e.shiftKey ? first : last)) {
            e.preventDefault();
            (e.shiftKey ? last : first)?.focus();
          }
        }
      }}
    >
      <div className="m-scrim-in score-scrim absolute inset-0" data-state={presence.state} data-closing={presence.closing ? "" : undefined} onClick={presence.closing ? undefined : onClose} />
      <div
        ref={sheet.ref}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        className="m-glass-sheet-in pn-form-sheet absolute inset-x-0 bottom-0"
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-2 active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        <div className="pn-sheet-bar">
          <span />
          <h2>{title}</h2>
          <button type="button" onClick={onClose}>{done}</button>
        </div>
        <div className="pn-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** New folder, New database, New board and Rename: one name, one button. */
export function NameSheet({ open, title, initial = "", placeholder, action, onClose, onSubmit, children }: {
  open: boolean;
  title: string;
  initial?: string;
  placeholder: string;
  action: string;
  onClose(): void;
  /** Resolves once it's saved. A failure keeps the sheet and what was typed. */
  onSubmit(name: string): Promise<boolean>;
  children?: ReactNode;
}) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const field = useId();
  useEffect(() => {
    if (open) (setName(initial), setBusy(false));
  }, [open, initial]);
  const submit = async () => {
    const value = name.trim();
    if (!value || busy) return;
    haptic("medium");
    setBusy(true);
    if (await onSubmit(value)) onClose();
    else setBusy(false);
  };
  return (
    <NotebookSheet open={open} onClose={onClose} title={title} done={t("notes.common.cancel")}>
      <form onSubmit={(e) => (e.preventDefault(), void submit())}>
        <div className="pn-form-field">
          <label className="pn-form-label" htmlFor={field}>{t("notes.tree.nameAria")}</label>
          <input id={field} data-autofocus value={name} onChange={(e) => setName(e.target.value)} placeholder={placeholder} maxLength={120} autoComplete="off" enterKeyHint="done" className="pn-form-input" />
        </div>
        {children}
        <button type="submit" disabled={!name.trim() || busy} className="pn-mono-cta pn-form-cta">{action}</button>
      </form>
    </NotebookSheet>
  );
}

export type CreateKind = "page" | "lecture" | "database" | "kanban" | "canvas" | "folder" | "web" | "pdf" | "import";

export function CreateSheet({ open, onClose, onCreate }: { open: boolean; onClose(): void; onCreate(kind: CreateKind): void }) {
  const item = (kind: CreateKind, label: string, icon: React.ComponentType<{ className?: string }>) => ({ label, icon, onClick: () => onCreate(kind) });
  return (
    <ActionSheet
      open={open}
      onClose={onClose}
      title={t("notes.newFile.create")}
      groups={[[
        item("page", t("notes.menu.newPage"), FilePlus2),
        item("lecture", t("notes.phone.recordLecture"), Mic),
        item("database", t("notes.menu.newDatabase"), Database),
        item("kanban", t("notes.editor.kanban.tabNew"), SquareKanban),
        item("canvas", t("notes.menu.newCanvas"), PenTool),
        item("folder", t("notes.menu.newFolder"), FolderPlus),
        item("web", t("notes.menu.newWebFile"), Code2),
      ], [
        item("pdf", t("notes.menu.addPdf"), FileType),
        item("import", t("notes.phone.importFiles"), FileDown),
      ]]}
    />
  );
}
