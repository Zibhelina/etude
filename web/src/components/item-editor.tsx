// The card list rows, bulk actions and item editor shared by Browse and the deck page's Cards tab.
import { useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type Ref } from "react";
import { Archive, ArchiveRestore, ArrowLeft, Check, ChevronDown, ChevronLeft, Copy, Dices, FolderInput, History, Loader2, MoreHorizontal, Pause, Play, RotateCcw, Tag, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Markdown } from "@/components/markdown";
import { TagInput } from "./tag-input";
import { FieldEditor } from "@/components/field-editor";
import { ItemAiEdit } from "@/components/item-ai-edit";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { ItemPreview } from "@/components/item-preview";
import { HistoryPanel, MemoryPanel } from "@/components/item-memory";
import { builtinTypeName, renderRich } from "@/components/type-editor/starter";
import { editable, itemEditBase, mergeItemEdit, type ItemEdit, type ItemEditBase } from "../../../src/core/item-edit.ts";
import { api, humanInterval, relative, type CardType, type ItemDetail, type SearchRow } from "@/lib/api";
import { editorialSkinUrl, resolveDeckCover, type DeckCoverCandidate } from "@/lib/deck-skins";
import { useEtudeSrc } from "@/lib/local-url";
import { ActionSheet } from "@/components/phone-shell";
import { PhoneSheet } from "./phone-decks-sheets";
import { haptic } from "@/lib/haptics";
import { useFunMode } from "@/lib/fun";
import { t, useI18n } from "@/lib/i18n";
import { addNavigationGuard, LocationContext, navigate } from "@/lib/router";
import { useScreenRefresh } from "@/lib/screen-refresh";
import { guardScreenTab, ScreenTabContext } from "@/lib/screen-tabs";
import { cn } from "@/lib/utils";
import { useLongPress, usePhone } from "@/lib/phone";
import { insertCardFormat, PhoneFormatBar, phoneSides, PhoneTagPills, type CardFormatKind } from "./card-composer";
import "@/pages/phone-decks-rework.css";

export const STATE_CLS = ["text-new", "text-learn", "text-review", "text-learn"];

export type ItemRowData = SearchRow & { faces: number };

/** One row per item: an item with two faces has two cards but is listed once. */
export function groupItems(rows: SearchRow[]): ItemRowData[] {
  const seen = new Map<string, ItemRowData>();
  for (const r of rows) {
    const e = seen.get(r.itemId);
    if (e) e.faces++;
    else seen.set(r.itemId, { ...r, faces: 1 });
  }
  return [...seen.values()];
}

export const ORDERS = [
  ["relevance", "Best match"],
  ["added", "Order added"],
  ["deck", "Deck"],
  ["due", "Due"],
  ["lapses", "Most lapses"],
  ["difficulty", "Hardest"],
  ["updated", "Recently edited"],
] as const;

export function OrderSelect({ value, onChange, className }: { value: string; onChange(v: string): void; className?: string }) {
  const { t } = useI18n();
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" className={cn("h-7 w-auto gap-1 rounded-full border-0 px-2.5 text-xs shadow-none", className)}><SelectValue /></SelectTrigger>
      <SelectContent>
        {ORDERS.map(([v]) => <SelectItem key={v} value={v}>{t(`editor.order.${v}`)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

export function CheckBox({ checked, onClick, label, className }: { checked: boolean; onClick(e: React.MouseEvent): void; label: string; className?: string }) {
  return (
    <button
      className={cn("relative flex size-4 shrink-0 items-center justify-center rounded-[4px] border border-foreground/30 after:absolute after:-inset-3 after:content-['']", checked && "border-foreground bg-foreground text-background", className)}
      onClick={onClick}
      aria-label={label}
    >
      {checked && <Check className="size-3" />}
    </button>
  );
}

export function ItemRow({ row: r, active, checked, onOpen, onToggle, className, hideDeck, selecting }: { row: ItemRowData; active: boolean; checked: boolean; onOpen(): void; onToggle(): void; className?: string; hideDeck?: boolean; selecting?: boolean }) {
  const { t, fmtNumber } = useI18n();
  // Phones: no checkbox column until you press and hold a row; then taps select.
  const phone = usePhone();
  const { handlers, held } = useLongPress(onToggle);
  const showBox = !phone || selecting;
  return (
    <div
      data-item-row
      onClick={() => {
        if (held()) return;
        if (phone && selecting) onToggle();
        else onOpen();
      }}
      {...(phone ? handlers : {})}
      className={cn(
        "group flex cursor-pointer items-start gap-3 border-b px-3 py-3 transition-colors hover:bg-accent/40 phone:min-h-[4.25rem] phone:select-none phone:py-3.5 phone:[-webkit-touch-callout:none]",
        phone && checked && "bg-highlight/[0.07]",
        (r.suspended || r.archived) && "opacity-55",
        className,
      )}
    >
      {showBox && (
        <CheckBox
          checked={checked}
          className="mt-0.5"
          label={t("editor.common.select")}
          onClick={(e) => {
            e.stopPropagation();
            onToggle();
          }}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className={cn("line-clamp-2 text-sm leading-snug phone:text-[15px]", active && "font-medium text-highlight")} aria-current={active || undefined}>{r.title || <span className="text-muted-foreground">{r.itemId}</span>}</div>
        <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
          {!hideDeck && <><span className="truncate">{r.deck.split("::").slice(-1)[0]}</span><span>·</span></>}
          <span className="shrink-0">{r.type}</span>
          {r.generated && <Dices className="size-3 shrink-0" />}
          {r.faces > 1 && <span className="shrink-0">· {t("editor.common.cardCount", { count: r.faces, n: fmtNumber(r.faces) })}</span>}
          <div className="flex-1" />
          <span className={cn("shrink-0", STATE_CLS[r.state])}>{r.suspended ? t("editor.stateLower.suspended") : t(`editor.stateLower.${r.state}`)}</span>
          {r.state !== 0 && <span className="tabular shrink-0">{new Date(r.due) <= new Date() ? t("editor.stateLower.due") : humanInterval(r.due)}</span>}
        </div>
      </div>
    </div>
  );
}

/**
 * Selection-driven bulk actions over a set of items. `rows` are the card rows behind them
 * (card-level actions like suspend apply to every face). Renders the toolbar and its dialogs.
 */
export function BulkBar({ checked, rows, decks, tags, onClear, onDone, onDeleted, className }: { checked: Set<string>; rows: SearchRow[]; decks: string[]; tags: string[]; onClear(): void; onDone(): void; onDeleted?(ids: string[]): void; className?: string }) {
  const { t, fmtNumber } = useI18n();
  const [moveOpen, setMoveOpen] = useState(false);
  const [tagOpen, setTagOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ids = [...checked];
  const bulk = async (action: string, extra: Record<string, unknown> = {}) => {
    try {
      await api.bulkItems(action, ids, extra);
      toast.success(t("editor.bulk.itemsUpdated", { count: ids.length, n: fmtNumber(ids.length) }));
      if (action === "delete") onDeleted?.(ids);
      onClear();
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const bulkCards = async (action: string) => {
    const cardIds = rows.filter((r) => checked.has(r.itemId)).map((r) => r.cardId);
    try {
      await api.bulkCards(action, cardIds);
      toast.success(t("editor.bulk.cardsUpdated", { count: cardIds.length, n: fmtNumber(cardIds.length) }));
      onDone();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  return (
    <>
      {checked.size > 0 && (
        <div className={cn("flex flex-wrap items-center gap-1 border-b bg-accent/40 px-3 py-2 text-xs", className)}>
          <span className="mr-1 font-medium">{t("editor.bulk.selectedCount", { n: fmtNumber(checked.size) })}</span>
          <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={() => setMoveOpen(true)}><FolderInput className="size-3.5" />{t("editor.common.move")}</Button>
          <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-xs" onClick={() => setTagOpen(true)}><Tag className="size-3.5" />{t("editor.common.tags")}</Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button size="sm" variant="ghost" className="h-7 px-2" aria-label={t("editor.common.moreActions")}><MoreHorizontal className="size-4" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="start">
              <DropdownMenuItem onClick={() => bulkCards("suspend")}><Pause />{t("editor.common.suspend")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => bulkCards("unsuspend")}><Play />{t("editor.common.unsuspend")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => bulkCards("reset")}><RotateCcw />{t("editor.bulk.forgetScheduling")}</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={() => bulk("archive")}><Archive />{t("editor.common.archive")}</DropdownMenuItem>
              <DropdownMenuItem onClick={() => bulk("unarchive")}><ArchiveRestore />{t("editor.common.unarchive")}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => setConfirmDelete(true)}><Trash2 />{t("editor.common.deleteEllipsis")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <div className="flex-1" />
          <Button size="sm" variant="ghost" className="h-7 px-2" onClick={onClear} aria-label={t("editor.bulk.clearSelection")}><X className="size-4" /></Button>
        </div>
      )}
      <MoveDialog open={moveOpen} onOpenChange={setMoveOpen} decks={decks} onMove={(d) => bulk("move", { deck: d })} />
      <TagDialog open={tagOpen} onOpenChange={setTagOpen} tags={tags} onApply={(add, remove) => bulk("tag", { add, remove })} />
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("editor.bulk.deleteItemsTitle", { count: checked.size, n: fmtNumber(checked.size) })}</AlertDialogTitle>
            <AlertDialogDescription>{t("editor.bulk.deleteDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => bulk("delete")}>{t("editor.common.delete")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const HINT_KEY: Record<string, string> = {
  "is:due": "editor.filter.due",
  "is:new": "editor.filter.new",
  "is:suspended": "editor.filter.suspended",
  "prop:lapses>=2": "editor.filter.oftenMissed",
  "rated:1:1": "editor.filter.missedToday",
  "type:free": "editor.builtinType.free.name",
};

export function SearchHints({ onPick }: { onPick(s: string): void }) {
  const { t } = useI18n();
  const hints = ["is:due", "is:new", "is:suspended", "prop:lapses>=2", "rated:1:1", "type:free"];
  // Phones: plain words in one swipeable row; the query syntax still goes into the search box.
  if (usePhone())
    return (
      <div className="-mx-5 flex gap-2 overflow-x-auto px-5 [scrollbar-width:none]">
        {hints.map((h) => (
          <button key={h} onClick={() => onPick(h)} className="h-9 shrink-0 rounded-full border bg-card px-3.5 text-[13px] text-muted-foreground active:bg-accent active:text-foreground">{t(HINT_KEY[h])}</button>
        ))}
      </div>
    );
  return (
    <div className="flex flex-wrap gap-1.5">
      {hints.map((h) => (
        <button key={h} onClick={() => onPick(h)} className="h-7 rounded-full border-0 bg-[var(--et-matte)] px-3 font-mono text-xs text-muted-foreground transition-colors hover:bg-[var(--et-matte-hi)] hover:text-foreground pointer-coarse:h-9 pointer-coarse:px-3.5">{h}</button>
      ))}
    </div>
  );
}

/** What stops an image occlusion item from saving, in words; null when it's fine. Unlabeled boxes are allowed (they self-grade). */
function occlusionProblem(def: CardType | null, fields: Record<string, unknown>): string | null {
  const f = def?.fields.find((x) => x.editor === "occlusion");
  if (!f) return null;
  if (!fields.image) return t("editor.occlusion.problemNoImage");
  if (!Array.isArray(fields[f.name]) || !(fields[f.name] as unknown[]).length) return t("editor.occlusion.problemNoBoxes");
  return null;
}

type Draft = ItemEdit & { editBase: ItemEditBase };
const draftOf = (it: ItemDetail): Draft => ({ ...editable(it), editBase: itemEditBase(it) });

// Reapply changes made during a save or a bulk action to the returned item.
// Keep the original base on a conflict so a later save cannot silently overwrite it.
function rebaseDraft(previous: ItemEdit, current: Draft, latest: ItemDetail): Draft {
  if (current.editBase.type !== latest.type || current.editBase.created !== latest.created) return current;
  const merged = mergeItemEdit(previous, current, latest);
  return merged ? { ...merged, editBase: itemEditBase(latest) } : current;
}

/** "Countries › Africa": the top deck and the leaf, with the full path on hover. */
export function DeckCrumb({ deck, leafOnly, className }: { deck: string; leafOnly?: boolean; className?: string }) {
  const parts = deck.split("::");
  const top = parts[0], leaf = parts.length > 1 ? parts[parts.length - 1] : null;
  return (
    <span className={cn("flex min-w-0 items-center gap-1.5 text-[13.5px] font-medium text-muted-foreground", className)} title={parts.join(" › ")}>
      {leafOnly && leaf ? <b className="truncate font-semibold text-foreground">{leaf}</b> : (
        <>
          <b className={cn("shrink-0 truncate font-semibold text-foreground", leaf ? "max-w-[60%]" : "max-w-full")}>{top}</b>
          {leaf && <><span className="text-muted-foreground/60">{parts.length > 2 ? "› … ›" : "›"}</span><span className="truncate">{leaf}</span></>}
        </>
      )}
    </span>
  );
}

const TABS = [["edit", "editor.item.tabEdit"], ["memory", "editor.item.tabMemory"], ["history", "editor.item.tabHistory"]] as const;
type Tab = (typeof TABS)[number][0];

type RequestExit = (leave: () => void) => void;
type EditorHandle = { requestExit: RequestExit; refresh(ids: string[]): void };

// The parent owns row selection and the sheet. Only the current editor knows if it can leave.
export function useItemEditor() {
  const editorRef = useRef<EditorHandle>(null);
  const requestExit = useCallback<RequestExit>((leave) => {
    if (editorRef.current) editorRef.current.requestExit(leave);
    else leave();
  }, []);
  return { editorRef, requestExit };
}

/**
 * The item inspector: header, a live preview that flips, and Edit / Memory / History.
 * `closeAlways` shows the back control at every size (for editors opened in a sheet); Browse only needs it on phones.
 * `gutter` keeps the save bar's buttons clear of the corner Minimi / Ask bubble.
 * `closeX` puts a close button after the actions (for a drawer beside a table) instead of a back arrow;
 * it also lets the inspector fill a wide drawer instead of stopping at 760px.
 */
export function ItemEditor({ ref, id, decks, deckNodes, tags, onSaved, onDeleted, onDuplicate, onBack, closeAlways, closeX, gutter, onDirtyChange }: { ref?: Ref<EditorHandle>; id: string; decks: string[]; deckNodes?: readonly DeckCoverCandidate[]; tags: string[]; onSaved(stillDirty?: boolean): void; onDeleted(): void; onDuplicate(id: string): void; onBack(): void; closeAlways?: boolean; closeX?: boolean; gutter?: boolean; onDirtyChange?(dirty: boolean): void }) {
  const { t, fmtNumber } = useI18n();
  const [item, setItem] = useState<ItemDetail | null>(null);
  const [type, setType] = useState<CardType | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  draftRef.current = draft;
  const [loadError, setLoadError] = useState<string | null>(null);
  const inspector = useRef<HTMLDivElement>(null);
  const loadId = useRef(0);
  const savePending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [mediaPending, setMediaPending] = useState(false);
  const [tab, setTab] = useState<Tab>("edit");
  const [flipped, setFlipped] = useState(false);
  const [phonePreview, setPhonePreview] = useState(false);
  const [phoneMore, setPhoneMore] = useState(false);
  const [phoneHistory, setPhoneHistory] = useState(false);
  const [phoneActiveField, setPhoneActiveField] = useState<"front" | "back">("front");
  const phoneFrontRef = useRef<HTMLTextAreaElement>(null);
  const phoneBackRef = useRef<HTMLTextAreaElement>(null);
  const [confirm, setConfirm] = useState<null | "delete" | "forget">(null);
  const phone = usePhone();
  const fun = useFunMode();
  const phoneDeckCover = useEtudeSrc(resolveDeckCover(draft?.deck || item?.deck, deckNodes)) || editorialSkinUrl(draft?.deck || item?.deck || "deck");

  const load = useCallback(async (previous?: ItemDetail | null) => {
    const request = ++loadId.current;
    setRefreshing(true);
    setLoadError(null);
    try {
      const it = await api.item(id);
      if (request !== loadId.current) return;
      const def = await api.type(it.type);
      if (request !== loadId.current) return;
      setItem(it);
      setDraft((current) => previous && current ? rebaseDraft(current.editBase, current, it) : draftOf(it));
      setType(def);
    } catch (e) {
      if (request === loadId.current) setLoadError((e as Error).message);
    } finally {
      if (request === loadId.current) setRefreshing(false);
    }
  }, [id]);
  useEffect(() => {
    load();
    return () => { loadId.current++; };
  }, [load]);

  useScreenRefresh(() => {
    if (!savePending.current) void load(item);
  });

  const dirty = !!item && !!draft && JSON.stringify(editable(item)) !== JSON.stringify(editable(draft));
  useEffect(() => onDirtyChange?.(dirty), [dirty]);
  const [pendingExit, setPendingExit] = useState<(() => void) | null>(null);
  const requestExit: RequestExit = (leave) => {
    if (savePending.current) return;
    if (dirty || mediaPending) setPendingExit(() => leave);
    else leave();
  };
  useImperativeHandle(ref, () => ({
    requestExit,
    refresh(ids) { if (ids.includes(id)) void load(item); },
  }));
  const unsaved = dirty || mediaPending || saving;
  const paneRoute = useContext(LocationContext);
  const screenTab = useContext(ScreenTabContext);
  useEffect(() => {
    if (!unsaved || !screenTab) return;
    return guardScreenTab(screenTab, (leave) => {
      if (!savePending.current) setPendingExit(() => leave);
    });
  }, [screenTab, unsaved]);
  useEffect(() => {
    if (!unsaved || paneRoute !== null) return;
    const stop = addNavigationGuard((to, from, resume) => {
      const current = new URL(from, location.origin);
      if (current.searchParams.get("item") !== id) return false;
      const next = new URL(to, location.origin);
      if (next.pathname === current.pathname && next.searchParams.get("item") === id && next.searchParams.get("name") === current.searchParams.get("name")) return false;
      if (!savePending.current) setPendingExit(() => () => { stop(); resume(); });
      return true;
    });
    return stop;
  }, [unsaved, paneRoute, id]);
  useEffect(() => {
    if (!unsaved) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [unsaved]);

  const saveBlocked = refreshing || loadError !== null || mediaPending || saving;
  const save = useCallback(async () => {
    if (!item || !draft || saveBlocked || savePending.current) return;
    const problem = occlusionProblem(type, draft.fields);
    if (problem) return void toast.error(problem);
    savePending.current = true;
    setSaving(true);
    try {
      const r = await api.saveItem(item.id, { type: item.type, ...draft, archived: item.archived });
      const stillDirty = !!(draftRef.current && draftRef.current !== draft);
      setItem(r.item);
      setDraft((current) => current && current !== draft ? rebaseDraft(draft, current, r.item) : draftOf(r.item));
      toast.success(t("editor.common.saved"));
      onSaved(stillDirty);
    } catch (e) {
      if ((e as { status?: number }).status === 409) setConflict(true);
      else toast.error(t("editor.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      savePending.current = false;
      setSaving(false);
    }
  }, [item, draft, onSaved, saveBlocked, type, t]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const root = inspector.current;
      if (e.defaultPrevented || e.isComposing || !root || root.closest("[inert], [aria-hidden=true], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const t = e.target instanceof Element ? e.target : null;
      if (t && t !== document.body && !root.contains(t)) return;
      if (document.querySelector('[role=alertdialog], [role=menu], [role=listbox], [role=dialog]:not(:has(.item-inspector))')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (dirty && !e.repeat) save();
        return;
      }
      // Space flips the preview, unless you're typing or a dialog is open.
      if (e.key === " " && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !t?.closest("input, textarea, select, button, [contenteditable=true], .cm-editor")) {
        e.preventDefault();
        setFlipped((f) => !f);
      }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [dirty, save]);

  if (!item || !draft || !type) return loadError != null ? (
    <div role="alert" className="flex flex-col items-center gap-3 p-6">
      <p className="text-destructive">{loadError}</p>
      <Button onClick={() => load(item)}>{t("compose.retry")}</Button>
      <Button variant="outline" onClick={onBack}>{t("editor.common.close")}</Button>
    </div>
  ) : <EtudeLoadingScreen size={88} className="h-full min-h-[60dvh]" />;

  const action = (run: () => Promise<void>) => () => run().catch((e) => { toast.error((e as Error).message); });
  const copyId = action(async () => {
    await navigator.clipboard.writeText(item.id);
    toast(t("editor.item.copiedIdToast"));
  });
  const allSuspended = item.cards.every((c) => c.suspended);
  const archive = action(async () => {
    await api.bulkItems(item.archived ? "unarchive" : "archive", [item.id]);
    await load(item);
    onSaved(true);
    toast(item.archived ? t("editor.item.unarchivedToast") : t("editor.item.archivedToast"), {
      action: { label: t("editor.common.undo"), onClick: action(async () => { await api.bulkItems(item.archived ? "archive" : "unarchive", [item.id]); await load(item); onSaved(true); }) },
    });
  });
  const suspend = action(async () => {
    const ids = item.cards.filter((c) => Boolean(c.suspended) === allSuspended).map((c) => c.id);
    await api.bulkCards(allSuspended ? "unsuspend" : "suspend", ids);
    await load(item);
    onSaved(true);
    toast(allSuspended ? t("editor.item.unsuspendedToast") : t("editor.item.suspendedToast"), {
      action: { label: t("editor.common.undo"), onClick: action(async () => { await api.bulkCards(allSuspended ? "suspend" : "unsuspend", ids); await load(item); onSaved(true); }) },
    });
  });
  const forget = action(async () => {
    await api.bulkCards("reset", item.cards.map((c) => c.id));
    await load(item);
    onSaved(true);
    toast(t("editor.item.resetToast"));
  });
  const duplicate = action(async () => {
    const existing = new Set((await api.search(`id:${item.id}*`, { limit: 1000 })).rows.map((r) => r.itemId));
    let n = 2;
    while (existing.has(`${item.id}-${n}`)) n++;
    const newId = `${item.id}-${n}`;
    await api.createItem(newId, { type: item.type, ...editable(draft) });
    toast.success(t("editor.item.duplicatedToast"));
    onDuplicate(newId);
  });
  const del = action(async () => {
    await api.bulkItems("delete", [item.id]);
    toast.success(t("editor.common.deleted"));
    onDeleted();
  });
  const practice = () => navigate(`/study?card=${item.cards[0]?.id}&deck=${encodeURIComponent(item.deck)}`);
  const count = item.reviews.length + item.attempts.length;

  const actions = (
    <>
      <Button data-touch-target variant="secondary" className="min-h-11 min-w-11 gap-2 rounded-full px-4 font-medium" onClick={practice} aria-label={t("editor.item.practice")}><Play className="size-3 fill-current" /><span className="@max-[21rem]:hidden">{t("editor.item.practice")}</span></Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild><Button data-touch-target size="icon" variant="ghost" className="size-9 text-muted-foreground" aria-label={t("editor.common.more")}><MoreHorizontal className="size-5" /></Button></DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem disabled={mediaPending} onClick={duplicate}><Copy />{t("editor.common.duplicate")}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => navigate(`/types/${encodeURIComponent(item.type)}`)}><Dices />{t("editor.item.editCardType")}</DropdownMenuItem>
          <DropdownMenuItem onClick={copyId}><Copy />{t("editor.item.copyId")}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => setConfirm("forget")}><RotateCcw />{t("editor.common.startOver")}</DropdownMenuItem>
          <DropdownMenuItem onClick={suspend}><Pause />{allSuspended ? t("editor.common.unsuspend") : t("editor.common.suspend")}</DropdownMenuItem>
          <DropdownMenuItem onClick={archive}>{item.archived ? <ArchiveRestore /> : <Archive />}{item.archived ? t("editor.common.unarchive") : t("editor.common.archive")}</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={() => setConfirm("delete")}><Trash2 />{t("editor.common.deleteEllipsis")}</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
  const badges = (
    <>
      {item.archived && <span data-item-badge="" className="shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-muted-foreground border">{t("editor.item.archivedBadge")}</span>}
      {allSuspended && <span data-item-badge="" className="shrink-0 rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-muted-foreground border">{t("editor.stateLower.suspended")}</span>}
    </>
  );
  const back = closeAlways || phone;

  const dialogs = (
    <>
      <AlertDialog open={conflict} onOpenChange={setConflict}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("editor.common.couldNotSave")}</AlertDialogTitle>
            <AlertDialogDescription>{t("error.conflict")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.typeEditor.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { setDraft(null); void load(); }}>{t("editor.common.discard")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!pendingExit} onOpenChange={(open) => !open && setPendingExit(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("editor.common.unsavedChanges")}</AlertDialogTitle>
            <AlertDialogDescription>{t("editor.typeEditor.leaveTitle")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.typeEditor.keepEditing")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => pendingExit?.()}>{t("editor.common.discard")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm === "delete" ? t("editor.item.deleteTitle") : t("editor.item.resetTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{confirm === "delete" ? t("editor.item.deleteDesc") : t("editor.item.resetDesc")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("editor.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction variant={confirm === "delete" ? "destructive" : "default"} onClick={() => (confirm === "delete" ? del() : forget())}>{confirm === "delete" ? t("editor.common.delete") : t("editor.common.startOver")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );

  if (phone) {
    const sides = phoneSides(type);
    const frontKey = sides?.front ?? null;
    const backKey = sides?.back ?? null;
    const simpleTwoSide = !!sides;
    const frontVal = frontKey ? String(draft.fields[frontKey] ?? "") : "";
    const backVal = backKey ? String(draft.fields[backKey] ?? "") : "";
    const deckCover = phoneDeckCover;
    const selectedDeckLabel = draft.deck.split("::").pop() || draft.deck;

    const setSideField = (key: string, val: string) => {
      setDraft((cur) => (cur ? { ...cur, fields: { ...cur.fields, [key]: val } } : cur));
    };

    const handlePhoneFmt = (kind: CardFormatKind) => {
      if (!simpleTwoSide || !frontKey) return;
      haptic("light");
      const targetKey = phoneActiveField === "back" && backKey ? backKey : frontKey;
      const el = phoneActiveField === "back" && backKey ? phoneBackRef.current : phoneFrontRef.current;
      const val = targetKey === backKey ? backVal : frontVal;
      insertCardFormat(el, val, kind, (next) => setSideField(targetKey, next));
    };

    return (
      <div ref={inspector} className="item-inspector pdr-ce-shell h-full w-full">
        {loadError != null && <div role="alert" className="p-3 text-destructive">{loadError} <Button variant="outline" onClick={() => load(item)}>{t("compose.retry")}</Button></div>}
        <header className="pdr-ce-bar">
          <button
            type="button"
            className="pdr-ce-cancel"
            data-phone-back=""
            onClick={() => {
              haptic("light");
              onBack();
            }}
          >
            {t("editor.common.cancel")}
          </button>
          <h2>{t("decks.detail.editCardTitle")}</h2>
          <button
            type="button"
            className="pdr-ce-save-pill"
            disabled={!dirty || saveBlocked}
            onClick={() => {
              haptic("medium");
              void save();
            }}
          >
            {saving && <Loader2 className="size-3.5 animate-spin" />}
            <span>{t("editor.common.save")}</span>
          </button>
        </header>

        <div className="pdr-ce-meta-bar">
          <label className="pdr-ce-chip pdr-ce-chip-deck">
            {deckCover && <img src={deckCover} alt="" draggable={false} />}
            <span className="pdr-ce-chip-txt">{selectedDeckLabel}</span>
            <ChevronDown className="size-[13px]" />
            <select
              className="pdr-ce-native-select"
              aria-label={t("editor.common.deck")}
              value={draft.deck}
              onChange={(e) => setDraft({ ...draft, deck: e.target.value })}
            >
              {draft.deck && !decks.includes(draft.deck) && (
                <option value={draft.deck}>{draft.deck.split("::").pop() || draft.deck}</option>
              )}
              {decks.map((d) => (
                <option key={d} value={d}>{d.split("::").pop() || d}</option>
              ))}
            </select>
          </label>

          <span className="pdr-ce-chip pdr-ce-chip-type">
            <span className="pdr-ce-chip-txt">{builtinTypeName(type, t)}</span>
          </span>

          <button
            type="button"
            className={cn("pdr-ce-mode-btn", phonePreview && "is-on")}
            onClick={() => {
              haptic("selection");
              setPhonePreview((v) => !v);
            }}
          >
            {t(phonePreview ? "editor.common.edit" : "editor.typeEditor.preview")}
          </button>
        </div>

        <div className="pdr-ce-scroll">
          {phonePreview ? (
            simpleTwoSide ? (
              <div className="pdr-fc-card">
                <div className="pdr-fc-card-head">
                  <span className="pdr-fc-deck-chip">
                    {deckCover && <img src={deckCover} alt="" draggable={false} />}
                    <span>{draft.deck.split("::").join(" › ")}</span>
                  </span>
                  <span className="pdr-fc-type-chip">{builtinTypeName(type, t)}</span>
                </div>
                <div className="pdr-fc-q">
                  <Markdown className="prose-etude">{frontVal || item.id}</Markdown>
                </div>
                {backKey && (
                  <>
                    <div className="pdr-fc-div"><span>{t("cardFields.answer")}</span></div>
                    <div className="pdr-fc-a">
                      <Markdown className="prose-etude">{backVal}</Markdown>
                    </div>
                  </>
                )}
                {draft.tags.length > 0 && (
                  <div className="pdr-fc-tags">
                    {draft.tags.map((tag) => <span key={tag}>#{tag}</span>)}
                  </div>
                )}
              </div>
            ) : (
              <ItemPreview item={item} type={type} fields={draft.fields} dirty={dirty} flipped={flipped} onFlip={() => setFlipped((f) => !f)} />
            )
          ) : (
            <>
              {simpleTwoSide && frontKey ? (
                <>
                  <div className="pdr-ce-field-block" data-field={frontKey}>
                    <label className="pdr-ce-lbl" htmlFor="pdr-ie-front">{t("notes.editor.card.fieldFront")}</label>
                    <textarea
                      ref={phoneFrontRef}
                      id="pdr-ie-front"
                      className="pdr-ce-area pdr-ce-area-q"
                      rows={4}
                      value={frontVal}
                      placeholder={t("editor.phone.frontPlaceholder")}
                      onFocus={() => setPhoneActiveField("front")}
                      onChange={(e) => setSideField(frontKey, e.target.value)}
                    />
                  </div>
                  {backKey && (
                    <div className="pdr-ce-field-block" data-field={backKey}>
                      <label className="pdr-ce-lbl" htmlFor="pdr-ie-back">{t("notes.editor.card.fieldBack")}</label>
                      <textarea
                        ref={phoneBackRef}
                        id="pdr-ie-back"
                        className="pdr-ce-area pdr-ce-area-a"
                        rows={6}
                        value={backVal}
                        placeholder={t("editor.phone.backPlaceholder")}
                        onFocus={() => setPhoneActiveField("back")}
                        onChange={(e) => setSideField(backKey, e.target.value)}
                      />
                    </div>
                  )}
                </>
              ) : (
                <div className="browse-fields">
                  <FieldEditor key={item.id} type={type} fields={type.fields} value={draft.fields} onChange={(fields) => setDraft((current) => current && { ...current, fields })} onMediaPendingChange={setMediaPending} />
                </div>
              )}

              <PhoneTagPills
                tags={draft.tags}
                onChange={(nextTags) => setDraft({ ...draft, tags: nextTags })}
              />
              <div className="flex flex-col gap-1.5">
                <label className="pdr-ce-lbl" htmlFor="pdr-ie-notes">{t("editor.item.notesLabel")}</label>
                <input id="pdr-ie-notes" className="pdr-ce-input" value={draft.notes} placeholder={t("editor.item.notesPlaceholder")} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} />
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="pdr-ce-lbl" htmlFor="pdr-ie-source">{t("editor.item.sourceLabel")}</label>
                <input id="pdr-ie-source" className="pdr-ce-input" value={draft.source} placeholder={t("editor.item.sourcePlaceholder")} onChange={(e) => setDraft({ ...draft, source: e.target.value })} />
              </div>
              <div className="pdr-ce-more">
                <button type="button" onClick={() => { haptic("light"); setPhoneMore(true); }}>{t("editor.common.moreActions")}</button>
                <ItemAiEdit key={item.id} id={item.id} fields={draft.fields} specs={type.fields} onApply={(fields) => setDraft((current) => current && { ...current, fields })} />
              </div>
            </>
          )}
        </div>

        {!phonePreview && simpleTwoSide && (
          <PhoneFormatBar onFormat={handlePhoneFmt} />
        )}

        <ActionSheet
          open={phoneMore}
          onClose={() => setPhoneMore(false)}
          title={t("editor.common.moreActions")}
          groups={[
            [
              { label: t("editor.item.practice"), icon: Play, onClick: practice },
              { label: t("editor.item.tabHistory"), icon: History, onClick: () => setPhoneHistory(true) },
              { label: t("editor.common.duplicate"), icon: Copy, disabled: mediaPending, onClick: duplicate },
              { label: t("editor.item.copyId"), icon: Copy, onClick: copyId },
            ],
            [
              { label: t("editor.common.startOver"), icon: RotateCcw, onClick: () => setConfirm("forget") },
              { label: allSuspended ? t("editor.common.unsuspend") : t("editor.common.suspend"), icon: Pause, onClick: suspend },
              { label: item.archived ? t("editor.common.unarchive") : t("editor.common.archive"), icon: item.archived ? ArchiveRestore : Archive, onClick: archive },
            ],
            [{ label: t("editor.common.deleteEllipsis"), icon: Trash2, tone: "danger", onClick: () => setConfirm("delete") }],
          ]}
        />
        <PhoneSheet open={phoneHistory} onClose={() => setPhoneHistory(false)} title={t("editor.item.tabHistory")}><HistoryPanel item={item} /></PhoneSheet>
        {dialogs}
      </div>
    );
  }

  return (
    <div ref={inspector} className="item-inspector @container/insp min-h-full w-full">
    {loadError != null && <div role="alert" className="p-3 text-destructive">{loadError} <Button variant="outline" onClick={() => load(item)}>{t("compose.retry")}</Button></div>}
    <div className={cn("@container mx-auto flex min-h-full w-full flex-col px-[34px] pt-[22px] @max-[44rem]/insp:px-6 @max-[44rem]/insp:pt-[18px] phone:px-5! phone:pt-[calc(0.5rem+env(safe-area-inset-top))]!", closeX ? "max-w-[1100px]" : "max-w-[760px]", phone && !closeAlways && "browse-slide")}>
      {phone && !closeAlways ? (
        <>
          <div className="-mx-2 mb-1 flex h-12 items-center gap-1">
            <button data-touch-target data-phone-back="" className="flex items-center gap-0.5 py-1.5 pr-2 pl-0.5 text-base font-semibold" onClick={onBack} aria-label={t("editor.item.backToListAria")}><ChevronLeft className="size-6" />{t("editor.browse.title")}</button>
            <div className="flex-1" />
            {actions}
          </div>
          <div className="mb-3 flex items-center gap-2"><DeckCrumb deck={item.deck} className="flex-1" />{badges}</div>
        </>
      ) : (
        <div className="mb-4 flex min-h-11 items-center gap-1.5">
          {back && <Button data-touch-target size="icon" variant="ghost" className="-ml-2 size-9" onClick={onBack} aria-label={t("editor.item.backToListAria")}><ArrowLeft className="size-4" /></Button>}
          <DeckCrumb deck={item.deck} className="flex-1 @max-[36rem]:hidden" />
          <DeckCrumb deck={item.deck} leafOnly className="hidden flex-1 @max-[36rem]:flex" />
          {badges}
          {actions}
          {closeX && <Button data-touch-target size="icon" variant="ghost" className="-mr-2 size-9 text-muted-foreground" onClick={onBack} aria-label={t("editor.common.close")} title={t("editor.item.closeTitle")}><X className="size-5" /></Button>}
        </div>
      )}

      <ItemPreview item={item} type={type} fields={draft.fields} dirty={dirty} flipped={flipped} onFlip={() => setFlipped((f) => !f)} />

      <div role="tablist" className="stats-tabs mt-3 mb-5">
        {TABS.map(([k, labelKey]) => (
          <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5">
            {t(labelKey)}{k === "history" && count > 0 && <small className="text-xs tabular text-muted-foreground/70">{fmtNumber(count)}</small>}
          </button>
        ))}
      </div>

      {tab === "edit" && (
        <div className="flex flex-col gap-4 pb-6">
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-base font-[550] tracking-[-.02em]">{t("editor.item.contentHeading")}</h3>
            <ItemAiEdit key={item.id} id={item.id} fields={draft.fields} specs={type.fields} onApply={(fields) => setDraft((current) => current && { ...current, fields })} />
          </div>
          <div className="browse-fields">
            <FieldEditor key={item.id} type={type} fields={type.fields} value={draft.fields} onChange={(fields) => setDraft((current) => current && { ...current, fields })} onMediaPendingChange={setMediaPending} />
          </div>
          <div className="mt-1 grid gap-3.5 @xl:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className="browse-label">{t("editor.common.deck")}</label>
              <DeckInput value={draft.deck} decks={decks} onChange={(deck) => setDraft({ ...draft, deck })} />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className="browse-label">{t("editor.common.tags")}</label>
              <TagInput value={draft.tags} known={tags} onChange={(t) => setDraft({ ...draft, tags: t })} />
            </div>
          </div>
          <div className="grid gap-3.5 @xl:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className="browse-label">{t("editor.item.notesLabel")} <span className="font-medium text-muted-foreground/70">{t("editor.item.notesHint")}</span></label>
              <Input value={draft.notes} onChange={(e) => setDraft({ ...draft, notes: e.target.value })} placeholder={t("editor.item.notesPlaceholder")} className="h-11 rounded-[11px]" />
            </div>
            <div className="flex min-w-0 flex-col gap-1.5">
              <label className="browse-label">{t("editor.item.sourceLabel")}</label>
              <Input value={draft.source} onChange={(e) => setDraft({ ...draft, source: e.target.value })} placeholder={t("editor.item.sourcePlaceholder")} className="h-11 rounded-[11px]" />
            </div>
          </div>
          <div className="text-[13px] text-muted-foreground">
            {renderRich(t, "editor.item.metaLine", { when: relative(item.created) }, {
              type: <button className="font-semibold text-foreground underline-offset-2 hover:underline" onClick={() => navigate(`/types/${encodeURIComponent(item.type)}`)}>{builtinTypeName(type, t)}</button>,
              id: <button className="font-mono text-xs hover:text-foreground" title={t("editor.item.copyId")} onClick={copyId}>{item.id}</button>,
            })}
          </div>
        </div>
      )}
      {tab === "memory" && <MemoryPanel item={item} onPractice={practice} onForget={() => setConfirm("forget")} onSuspend={suspend} />}
      {tab === "history" && <HistoryPanel item={item} />}

      <div
        data-savebar
        inert={!dirty && !mediaPending}
        className={cn(
          "browse-savebar sticky bottom-0 z-[3] -mx-[34px] mt-auto flex items-center gap-2.5 px-[34px] pt-3.5 pb-[18px] transition-[opacity,transform] duration-200 @max-[44rem]/insp:-mx-6 @max-[44rem]/insp:px-6 phone:-mx-5! phone:px-5!",
          gutter && (fun ? "desktop:pr-[112px]!" : "desktop:pr-[84px]!"),
          dirty || mediaPending ? "opacity-100" : "pointer-events-none translate-y-2 opacity-0",
        )}
      >
        <span className="text-[13.5px] font-medium text-muted-foreground">{mediaPending ? t("editor.item.copyingMedia") : t("editor.common.unsavedChanges")}</span>
        <div className="flex-1" />
        <Button variant="outline" className="h-10 rounded-[11px] px-4" disabled={saving || mediaPending} onClick={() => setDraft(draftOf(item))}>{t("editor.common.discard")}</Button>
        <Button className="h-10 gap-1.5 rounded-[11px] px-[18px] font-semibold" onClick={save} disabled={saveBlocked}>{saving && <Loader2 className="size-4 animate-spin" />}{t("editor.common.save")}</Button>
      </div>

      {dialogs}
    </div>
    </div>
  );
}

export function DeckInput({ value, decks, onChange }: { value: string; decks: string[]; onChange(v: string): void }) {
  const { t } = useI18n();
  const id = useMemo(() => `decks-${Math.random().toString(36).slice(2)}`, []);
  return (
    <>
      <Input list={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder={t("editor.deckInput.placeholder")} />
      <datalist id={id}>{decks.map((d) => <option key={d} value={d} />)}</datalist>
    </>
  );
}

export { TagInput };
export { NewItemDialog, CompactComposer, BatchReceipt } from "./card-composer";
export type { CompactComposerProps, ComposerHandle } from "./card-composer";

export function MoveDialog({ open, onOpenChange, decks, onMove }: { open: boolean; onOpenChange(o: boolean): void; decks: string[]; onMove(d: string): void }) {
  const { t } = useI18n();
  const [deck, setDeck] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("editor.moveDialog.title")}</DialogTitle></DialogHeader>
        <DeckInput value={deck} decks={decks} onChange={setDeck} />
        <DialogFooter><Button disabled={!deck.trim()} onClick={() => { onMove(deck.trim()); onOpenChange(false); }}>{t("editor.common.move")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function TagDialog({ open, onOpenChange, tags, onApply }: { open: boolean; onOpenChange(o: boolean): void; tags: string[]; onApply(add: string[], remove: string[]): void }) {
  const { t } = useI18n();
  const [add, setAdd] = useState<string[]>([]);
  const [remove, setRemove] = useState<string[]>([]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader><DialogTitle>{t("editor.tagDialog.title")}</DialogTitle></DialogHeader>
        <div className="flex flex-col gap-1.5"><label className="text-sm font-medium">{t("editor.common.add")}</label><TagInput value={add} known={tags} onChange={setAdd} /></div>
        <div className="flex flex-col gap-1.5"><label className="text-sm font-medium">{t("editor.common.remove")}</label><TagInput value={remove} known={tags} onChange={setRemove} /></div>
        <DialogFooter><Button onClick={() => { onApply(add, remove); onOpenChange(false); setAdd([]); setRemove([]); }}>{t("editor.common.apply")}</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
