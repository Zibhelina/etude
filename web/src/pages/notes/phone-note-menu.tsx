// Phone only: the "…" of a page, board, database, PDF, canvas or folder as a bottom sheet, with its Move, Cover, Icon,
// Text style, Export and Rename steps. The same sheet opens when a row or a pinned card in the library is held.
import { createContext, useContext, useMemo, useState } from "react";
import { Archive, Check, Download, FileText, Folder, FolderInput, FolderOutput, ImagePlus, MoreHorizontal, PencilLine, Pin, PinOff, Search, Share, Smile, SquareArrowOutUpRight, Trash2, Type } from "lucide-react";
import { ActionSheet, type SheetAction } from "@/components/phone-shell";
import { NameSheet, NotebookSheet } from "@/components/phone-notebook-sheets";
import { NoteIconPicker } from "@/editor/note-icon";
import type { Note, NoteLook, NoteSummary } from "@/lib/api";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { buildCrumbs, display, isFolder } from "./helpers";
import { CoverPicker, PAGE_FONTS, PAGE_SIZES } from "./page-look";

export interface PhoneMenuActions {
  list: NoteSummary[];
  canShare: boolean;
  share(id: string): void;
  setPinned(ids: string[], on: boolean): Promise<void>;
  rename(id: string, title: string): Promise<void>;
  move(id: string, parentId: string | null): Promise<void>;
  /** To the Archive with an Undo, or to the folder's trash for a file on this device. */
  archive(n: NoteSummary): void;
  askDelete(id: string): void;
  makePage(n: NoteSummary): void;
}

export const PhoneMenuCtx = createContext<PhoneMenuActions | null>(null);
/** What the back button at the top says: the folder this was opened from, or Notebook. */
export const PhoneBackCtx = createContext<string | null>(null);

export type ExportChoice = { label: string; onClick(): void };

/** What only an open page can do. A row held in the library has none of it. */
export interface OpenPageActions {
  look: NoteLook;
  icon: string | null;
  setLook(patch: Partial<NoteLook>): void;
  setIcon(icon: string | null): void;
  uploadCover(f: File): void;
}

type Step = "root" | "move" | "cover" | "icon" | "style" | "export" | "rename";

export function PhoneNoteMenu({ note, open, onClose, onOpen, page, exports = [], extra = [], onFind, canRename = true, readonly }: {
  note: Pick<NoteSummary, "id" | "title" | "kind"> & Partial<NoteSummary>;
  open: boolean;
  onClose(): void;
  onOpen?(): void;
  page?: OpenPageActions;
  exports?: ExportChoice[];
  extra?: SheetAction[];
  onFind?(): void;
  /** Off where the title is typed on the page itself. */
  canRename?: boolean;
  readonly?: boolean;
}) {
  const { t } = useI18n();
  const ctx = useContext(PhoneMenuCtx);
  const [step, setStep] = useState<Exclude<Step, "root"> | null>(null);
  const row = ctx?.list.find((n) => n.id === note.id);
  const n = (row ?? note) as NoteSummary;
  const ro = readonly || !!n.share?.readonly || !!n.local?.locked;
  const root = !!n.local?.root;
  const title = display(n);
  const close = () => setStep(null);
  const groups: SheetAction[][] = [];
  if (onOpen) groups.push([{ label: t("notes.common.open"), icon: SquareArrowOutUpRight, onClick: onOpen }]);
  if (row && ctx)
    groups.push([
      ...(root ? [] : [{ label: t(n.pinned ? "notes.menu.unpin" : "notes.menu.pin"), icon: n.pinned ? PinOff : Pin, onClick: () => void ctx.setPinned([n.id], !n.pinned) }]),
      ...(page && !ro ? [
        { label: t(page.look.cover ? "notes.view.changeCover" : "notes.view.addCover"), icon: ImagePlus, onClick: () => setStep("cover") },
        { label: t(page.icon ? "notes.view.changeIconAria" : "notes.view.addIcon"), icon: Smile, onClick: () => setStep("icon") },
      ] : []),
      ...(canRename && !ro ? [{ label: t("notes.menu.rename"), icon: PencilLine, onClick: () => setStep("rename") }] : []),
    ]);
  groups.push([
    ...(row && ctx?.canShare && !n.local ? [{ label: t("notes.share.share"), icon: Share, onClick: () => ctx.share(n.id) }] : []),
    ...(exports.length ? [{ label: t("decks.detail.exportSection"), icon: Download, onClick: () => (exports.length === 1 ? exports[0].onClick() : setStep("export")) }] : []),
    ...(row && !ro && !root ? [{ label: t("editor.common.move"), icon: FolderInput, onClick: () => setStep("move") }] : []),
    ...(row && ctx && !ro && !n.local && isFolder(n) ? [{ label: t("notes.menu.turnIntoPage"), icon: FileText, onClick: () => ctx.makePage(n) }] : []),
    ...extra,
  ]);
  groups.push([
    // The keyboard can't open while the sheet still holds the focus.
    ...(onFind ? [{ label: t(ro ? "notes.view.findInPage" : "notes.view.findAndReplace"), icon: Search, onClick: () => void setTimeout(onFind, 0) }] : []),
    ...(page && !ro ? [{ label: t("notes.phone.textStyle"), icon: Type, onClick: () => setStep("style") }] : []),
  ]);
  if (row && ctx && !ro && !root)
    groups.push(n.local
      ? [{ label: t("notes.menu.moveToTrash"), icon: Trash2, tone: "danger", onClick: () => ctx.archive(n) }]
      : [
          { label: t("notes.menu.archive"), icon: Archive, onClick: () => ctx.archive(n) },
          { label: t("settings.common.delete"), icon: Trash2, tone: "danger", onClick: () => ctx.askDelete(n.id) },
        ]);
  return (
    <>
      <ActionSheet open={open} onClose={onClose} title={title} groups={groups} />
      <ActionSheet open={step === "export"} onClose={close} title={t("decks.detail.exportSection")} groups={[exports.map((e) => ({ ...e, icon: Download }))]} />
      {ctx && row && <>
        <NameSheet open={step === "rename"} title={t("notes.menu.rename")} initial={n.title} placeholder={title} action={t("editor.common.save")} onClose={close}
          onSubmit={(name) => ctx.rename(n.id, name).then(() => true, () => false)} />
        <MoveSheet open={step === "move"} note={n} list={ctx.list} onClose={close} onMove={(to) => void ctx.move(n.id, to)} />
      </>}
      {page && <>
        <NotebookSheet open={step === "cover"} onClose={close} title={t(page.look.cover ? "notes.view.changeCover" : "notes.view.addCover")} done={t("decks.common.done")}>
          <CoverPicker hasCover={!!page.look.cover} onPick={(id) => (haptic("selection"), page.setLook({ cover: { kind: "preset", id } }))} onUpload={(f) => (close(), page.uploadCover(f))} onRemove={() => (page.setLook({ cover: undefined }), close())} />
        </NotebookSheet>
        <NotebookSheet open={step === "icon"} onClose={close} title={t(page.icon ? "notes.view.changeIconAria" : "notes.view.addIcon")} done={t("decks.common.done")}>
          <NoteIconPicker icon={page.icon} onPick={(icon) => (page.setIcon(icon), close())} onRemove={() => (page.setIcon(null), close())} />
        </NotebookSheet>
        <NotebookSheet open={step === "style"} onClose={close} title={t("notes.phone.textStyle")} done={t("decks.common.done")}>
          <h3 className="pn-form-label">{t("notes.view.font")}</h3>
          <div className="pn-style-row">
            {PAGE_FONTS.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={(page.look.font ?? "sans") === id} onClick={() => (haptic("selection"), page.setLook({ font: id === "sans" ? undefined : id }))} className={cn("note-menu-font", `font-${id}`)}>
                <span aria-hidden>Ag</span>{t(label)}
              </button>
            ))}
          </div>
          <h3 className="pn-form-label">{t("notes.view.textSize")}</h3>
          <div className="pn-style-row">
            {PAGE_SIZES.map(([id, label]) => (
              <button key={id} type="button" aria-pressed={(page.look.size ?? "normal") === id} onClick={() => (haptic("selection"), page.setLook({ size: id === "normal" ? undefined : id }))} className={`is-${id}`}>
                <span aria-hidden>Aa</span>{t(label)}
              </button>
            ))}
          </div>
        </NotebookSheet>
      </>}
    </>
  );
}

/** The folders this can go to: never itself or one inside it, and a file on this device stays among its folders. */
function MoveSheet({ open, note, list, onClose, onMove }: { open: boolean; note: NoteSummary; list: NoteSummary[]; onClose(): void; onMove(parent: string | null): void }) {
  const { t } = useI18n();
  const places = useMemo(() => {
    if (!open) return [];
    const by = new Map(list.map((n) => [n.id, n]));
    return list
      .filter((f) => isFolder(f) && f.id !== note.id && !!f.local === !!note.local && !f.share?.readonly)
      .map((f) => ({ f, path: buildCrumbs(by, f.parentId) }))
      .filter(({ path }) => !path.some((p) => p.id === note.id))
      .sort((a, b) => [...a.path, a.f].map(display).join("/").localeCompare([...b.path, b.f].map(display).join("/")));
  }, [open, list, note]);
  const go = (to: string | null) => {
    haptic("medium");
    onClose();
    if (to !== note.parentId) onMove(to);
  };
  return (
    <NotebookSheet open={open} onClose={onClose} title={t("editor.common.move")} done={t("notes.common.cancel")}>
      <div className="pn-move">
        {!note.local && (
          <button type="button" aria-pressed={!note.parentId} onClick={() => go(null)}>
            <FolderOutput aria-hidden /><span>{t("editor.folders.topLevel")}</span>{!note.parentId && <Check aria-hidden />}
          </button>
        )}
        {places.map(({ f, path }) => (
          <button key={f.id} type="button" aria-pressed={note.parentId === f.id} onClick={() => go(f.id)}>
            <Folder aria-hidden /><span>{display(f)}{path.length > 0 && <small>{path.map(display).join(" › ")}</small>}</span>{note.parentId === f.id && <Check aria-hidden />}
          </button>
        ))}
        {!places.length && <p>{t("notes.phone.noFolders")}</p>}
      </div>
    </NotebookSheet>
  );
}

/** The "…" at the end of a phone's top bar and the sheet behind it. */
export function PhoneMoreButton({ label, ...menu }: Omit<Parameters<typeof PhoneNoteMenu>[0], "open" | "onClose" | "note"> & { label: string; note: Note }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label={label} className="note-row-act is-visible" onClick={() => (haptic("light"), setOpen(true))}><MoreHorizontal className="size-4" /></button>
      <PhoneNoteMenu {...menu} open={open} onClose={() => setOpen(false)} />
    </>
  );
}
