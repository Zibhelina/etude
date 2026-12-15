import { useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from "react";
import { EditorView } from "@codemirror/view";
import { X } from "lucide-react";
import { itemEditBase, type ItemEditBase } from "../../../src/core/item-edit.ts";
import { api, type CardType, type ItemDetail, type ItemReceipt, type TypeSummary } from "@/lib/api";
import { destination, draftId, receiptGroups, saveRows, type Candidate, type Destination } from "@/lib/composer";
import { fieldProblem, guidedKind } from "@/lib/guided-fields";
import { emptyRow, parsedRows, type PasteRow } from "@/lib/paste-list";
import { startBatch } from "@/lib/study-batch";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/device";
import { refreshSidebarDueBadge } from "@/lib/home";
import { Dialog, DialogContent, DialogTitle } from "./ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "./ui/alert-dialog";
import { Input } from "./ui/input";
import { TagInput } from "./tag-input";
import { FieldEditor } from "./field-editor";
import { CardTypePicker } from "./card-type-picker";
import { ComposerDeck } from "./composer-deck";
import { DraftPreview } from "./item-preview";
import { PasteList } from "./paste-list";
import { BatchReceipt } from "./batch-receipt";
import "./card-composer.css";

export { BatchReceipt };
export type ComposerHandle = { focusQuestion(): void; expand(): void };
type Tab = "single" | "paste";
type Shared = {
  defaultDeck?: string;
  types?: TypeSummary[];
  onCreated?(id: string): void;
  onFinish?(saved: ItemReceipt[]): void;
  onSessionChange?(active: boolean): void;
  destinationRevision?: string;
};
export type CompactComposerProps = Shared & { ref?: Ref<ComposerHandle>; onExpandedChange?(open: boolean): void };
type DialogProps = Shared & { open: boolean; onOpenChange(open: boolean): void; decks?: string[]; initialTab?: Tab };

/** Mount the host above the changing contents of a page. A receipt survives closing its dialog. */
export function NewItemDialog({ open, onOpenChange, initialTab, ...props }: DialogProps) {
  const [receipt, setReceipt] = useState<ItemReceipt[]>([]);
  const [more, setMore] = useState<string>();
  if (!open) return <BatchReceipt saved={receipt} onAddMore={(deck) => { setMore(deck); onOpenChange(true); }} />;
  return <Composer {...props} defaultDeck={more ?? props.defaultDeck} initialTab={more ? "single" : initialTab} close={(saved) => {
    if (saved.length) setReceipt(saved);
    setMore(undefined);
    onOpenChange(false);
  }} />;
}

export function CompactComposer({ ref, onExpandedChange, ...props }: CompactComposerProps) {
  const [generation, reset] = useState(0);
  const [receipt, setReceipt] = useState<ItemReceipt[]>([]);
  const [more, setMore] = useState<string>();
  return <>
    {!more && <BatchReceipt saved={receipt} onAddMore={setMore} />}
    <Composer key={generation} {...props} defaultDeck={more ?? props.defaultDeck} handle={ref} inline={!more} onExpandedChange={onExpandedChange}
      close={(saved) => {
        if (saved.length) setReceipt(saved);
        setMore(undefined); reset((v) => v + 1);
      }} />
  </>;
}

type Draft = { id: string; custom: string; fields: Record<string, unknown> };
const blank = (): Draft => ({ id: draftId(), custom: "", fields: {} });
const populated = (draft: Draft) => !!draft.custom.trim() || Object.values(draft.fields).some((v) => typeof v === "string" ? !!v.trim() : v != null);
const inputs = 'textarea, input:not([type=hidden],[type=file],[type=checkbox],[type=radio]), [contenteditable=true]';
// This preference lasts only for this app instance. It is revalidated against the deck tree on every open.
let lastChoice: Destination | undefined;

function Composer({ handle, inline, onExpandedChange, defaultDeck, initialTab, types: supplied, onCreated, onFinish, onSessionChange, destinationRevision, close }: Shared & {
  inline?: boolean; handle?: Ref<ComposerHandle>; initialTab?: Tab; onExpandedChange?(open: boolean): void; close(saved: ItemReceipt[]): void;
}) {
  const { t, fmtNumber } = useI18n();
  const phone = usePhone();
  const [expanded, setExpanded] = useState(!inline);
  const [defs, setDefs] = useState<Record<string, CardType>>({});
  const [types, setTypes] = useState<TypeSummary[]>(supplied ?? []);
  const [type, setType] = useState("basic");
  const [decks, setDecks] = useState<Candidate[]>([]);
  const [deck, setDeck] = useState<Destination>({ name: "", id: null });
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() => ({ basic: blank() }));
  const [tags, setTags] = useState<string[]>([]);
  const [pin, setPin] = useState(false);
  const [tab, setTab] = useState<Tab>(initialTab ?? "single");
  const [rows, setRows] = useState<PasteRow[]>(() => [emptyRow()]);
  const [pasteSubmitted, setPasteSubmitted] = useState(false);
  const [active, setActive] = useState(0);
  const [saved, setSaved] = useState<ItemReceipt[]>([]);
  const [editing, setEditing] = useState<(ItemDetail & { editBase: ItemEditBase }) | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [wide, setWide] = useState(false);
  const [preview, setPreview] = useState(false);
  const lock = useRef(false);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const form = useRef<HTMLDivElement>(null);
  const lastInput = useRef<HTMLElement | null>(null);
  const restore = useRef<(() => void) | null>(null);
  const current = editing?.type ?? type;
  const def = defs[current];
  const draft = drafts[type];
  const pasteable = def && guidedKind(def) === "basic" && !editing;
  const paste = pasteable && tab === "paste";
  const { pairs, invalid } = useMemo(() => parsedRows(rows), [rows]);
  const groups = useMemo(() => receiptGroups(saved), [saved]);
  const blocked = busy || pending;
  const dirty = Object.values(drafts).some(populated) || pairs.length > 0 || invalid || (!pin && tags.length > 0);
  const last = saved.at(-1);
  const [chosen, setChosen] = useState(false);
  // Activity reconnects effects on return to Home. Refresh the tree, but never
  // silently retarget a draft to a new sole deck or another pane's last choice.
  const inSession = chosen || dirty || blocked || expanded || !!last;
  const keepDestination = useRef(false);
  useLayoutEffect(() => {
    keepDestination.current = inSession && !!deck.name;
    onSessionChange?.(inSession);
  }, [inSession, deck.name, onSessionChange]);
  const focus = (name?: string) => {
    const field = name ? form.current?.querySelector<HTMLElement>(`[data-field="${CSS.escape(name)}"]`) : form.current;
    const target = field?.querySelector<HTMLElement>(inputs) ?? form.current?.querySelector<HTMLElement>(inputs);
    if (target) {
      for (let parent = target.closest("details"); parent; parent = parent.parentElement?.closest("details") ?? null) parent.open = true;
      target.focus({ preventScroll: true }); target.scrollIntoView({ block: "nearest" });
    }
  };
  function capture() {
    const el = lastInput.current;
    const top = scroll.current?.scrollTop ?? 0;
    const index = Array.from(form.current?.querySelectorAll(inputs) ?? []).indexOf(el!);
    const range = el && EditorView.findFromDOM(el)?.state.selection;
    const selection = el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement ? [el.selectionStart, el.selectionEnd] : null;
    restore.current = () => {
      const target = form.current?.querySelectorAll<HTMLElement>(inputs)[index];
      if (target) {
        target.focus({ preventScroll: true });
        if (range) EditorView.findFromDOM(target)?.dispatch({ selection: range });
        if (selection?.[0] != null && (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) target.setSelectionRange(selection[0], selection[1]);
      } else focus();
      if (scroll.current) scroll.current.scrollTop = top;
    };
  }
  function promote() { setExpanded(true); onExpandedChange?.(true); }
  useImperativeHandle(handle, () => ({ focusQuestion: () => focus(), expand: promote }));
  useEffect(() => {
    let live = true;
    setLoadError(false);
    Promise.all([api.decks(true), supplied?.length ? supplied : api.types()]).then(([tree, available]) => {
      if (!live) return;
      setDecks(tree); setTypes(available);
      if (!keepDestination.current) setDeck(destination(tree, t("compose.myCards"), defaultDeck, lastChoice));
    }).catch(() => { if (live) setLoadError(true); });
    return () => { live = false; };
  }, [retry, destinationRevision]);
  useEffect(() => {
    if (def) return;
    let live = true;
    api.type(current).then((d) => {
      if (!live) return;
      setDefs((all) => ({ ...all, [current]: d }));
      if (guidedKind(d) !== "basic") {
        setTab("single");
        if (!expanded) promote();
      }
    }).catch(() => { if (live) setLoadError(true); });
    return () => { live = false; };
  }, [current, retry, def]);
  useLayoutEffect(() => {
    if (!expanded || !root) return;
    const el = root;
    const observer = new ResizeObserver(([entry]) => {
      const side = !phone && entry.contentRect.width >= 820;
      setWide(side); if (side) setPreview(false);
    });
    observer.observe(el);
    const vv = window.visualViewport;
    function resize() {
      el.style.setProperty("--cc-height", `${vv?.height ?? window.innerHeight}px`);
      el.style.setProperty("--cc-top", `${vv?.offsetTop ?? 0}px`);
    }
    resize(); vv?.addEventListener("resize", resize); vv?.addEventListener("scroll", resize);
    return () => { observer.disconnect(); vv?.removeEventListener("resize", resize); vv?.removeEventListener("scroll", resize); };
  }, [expanded, phone, root]);
  useEffect(() => {
    if (!expanded || !root || !def || preview) return;
    const frame = requestAnimationFrame(() => {
      if (restore.current) { restore.current(); restore.current = null; }
      else focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [expanded, root, def, paste, preview, editing?.id, draft.id]);

  function finish(items: ItemReceipt[]) {
    onExpandedChange?.(false); close(items);
    if (items.length) { refreshSidebarDueBadge(); onCreated?.(items.at(-1)!.itemId); }
    onFinish?.(items);
  }
  function requestClose() {
    if (blocked || lock.current) return;
    if (preview) return setPreview(false);
    if (editing) return setEditing(null);
    if (dirty) setConfirm(true); else finish(saved);
  }
  function update(patch: Partial<Draft>) {
    setError(""); setDrafts((all) => ({ ...all, [type]: { ...all[type], ...patch } }));
  }
  function changeType(id: string) {
    setError(""); setTab("single"); setType(id);
    if (!drafts[id]) setDrafts({ ...drafts, [id]: blank() });
  }
  async function editLast() {
    if (!last || lock.current) return;
    lock.current = true; setBusy(true); setError("");
    try {
      const item = await api.item(last.itemId);
      setEditing({ ...item, editBase: itemEditBase(item) });
    }
    catch (e) { setError((e as Error).message); }
    finally { lock.current = false; setBusy(false); }
  }
  async function submit(action: "next" | "finish" | "study") {
    if (!def || lock.current || blocked || preview || loadError) return;
    if (paste && (invalid || !pairs.length)) {
      setPasteSubmitted(true);
      return setError(t("compose.fixRows"));
    }
    if (!paste) {
      const problem = fieldProblem(def, editing?.fields ?? draft.fields);
      if (problem) { setError(problem.message); focus(problem.name); return; }
    }
    if (!editing && !deck.name) {
      setError(t("compose.choose")); root?.querySelector<HTMLElement>("[data-deck-picker]")?.focus(); return;
    }
    lock.current = true; setBusy(true); setError("");
    try {
      if (editing) {
        const { id, type, deck, fields, tags, source, notes, archived } = editing;
        const { item } = await api.saveItem(id, { type, deck, fields, tags, source, notes, archived, editBase: editing.editBase });
        setSaved(saved.map((r) => r.itemId === id ? { ...r, deck: item.deck, cardIds: item.cards.map((c) => c.id) } : r));
        setEditing(null); return;
      }
      const confirmed = [...saved];
      let target = deck;
      const write = (id: string, fields: Draft["fields"]) =>
        api.createItem(id, { type, deck: target.name, fields, tags, expectedDeckId: target.id });
      const acknowledge = (r: ItemReceipt) => {
        confirmed.push(r); setSaved([...confirmed]);
        if (target.id == null && r.deckId) {
          target = { id: r.deckId, name: r.deck }; setDeck(target);
          const created: Candidate = { id: r.deckId, name: r.deck, mode: "study", archived: false };
          setDecks((tree) => [...tree.filter((d) => d.id !== created.id), created]);
        }
        lastChoice = target;
      };
      if (paste) {
        const result = await saveRows(pairs, ({ id, front, back }) => write(id, { front, back }), acknowledge);
        setActive(0); setRows(result.remaining.length ? result.remaining : [emptyRow()]);
        if (!result.remaining.length) setPasteSubmitted(false);
        if (result.error) throw result.error;
      } else {
        acknowledge(await write(draft.custom.trim() || draft.id, draft.fields));
        setDrafts({ ...drafts, [type]: blank() });
      }
      if (!pin && !paste) setTags([]);
      if (action === "study") {
        const r = confirmed.at(-1)!;
        finish(confirmed); startBatch(r.deck, r.cardIds, r.cardIds.length === 1); return;
      }
      const otherDraft = Object.entries(drafts).some(([id, d]) => (paste || id !== type) && populated(d));
      if (action === "finish" && !otherDraft && (paste || !pairs.length && !invalid)) finish(confirmed);
      else if (!expanded) promote();
      else if (paste) setTab("single");
    } catch (e) {
      const message = editing && (e as { status?: number }).status === 409 ? t("error.conflict") : (e as Error).message;
      setError(message === "Deck is archived" ? t("compose.archived") : message.startsWith("Deck changed.") ? t("compose.changed") : message);
      if ((e as { status?: number }).status === 409) {
        api.decks(true).then(setDecks).catch(() => setLoadError(true));
      }
    } finally { lock.current = false; setBusy(false); }
  }
  const picker = <ComposerDeck decks={decks} value={deck} onChange={(d) => { setChosen(true); setDeck(d); setError(""); }} disabled={blocked || !!editing} />;
  const tagEditor = <div className="grid gap-2">
    <span className="text-sm font-medium">{t("editor.common.tags")}</span>
    <TagInput value={editing?.tags ?? tags} known={[]} onChange={(tags) => editing ? setEditing({ ...editing, tags }) : setTags(tags)} />
    {!editing && <label className="cc-pin"><input type="checkbox" checked={pin} onChange={(e) => setPin(e.target.checked)} />{t("compose.pin")}</label>}
  </div>;
  const status = loadError ? <button onClick={() => setRetry(retry + 1)}>{t("compose.retry")}</button>
    : error ? <p role="alert" className="cc-error">{error}</p> : pending ? <p role="status">{t("editor.item.copyingMedia")}</p> : null;
  const fields = <div ref={form} className="cc-fields" hidden={preview} aria-busy={busy}
    onFocusCapture={(e) => { if (e.target.matches(inputs)) lastInput.current = e.target; }}
    onBeforeInputCapture={(e) => { if (lock.current) e.preventDefault(); }}>
    {paste ? <PasteList rows={rows} submitted={pasteSubmitted} onChange={(nextRows) => {
        setRows(nextRows);
        setError("");
        if (pasteSubmitted && !parsedRows(nextRows).invalid) setPasteSubmitted(false);
      }} onActive={setActive} disabled={busy} />
      : def && <FieldEditor key={editing?.id ?? current} type={def} fields={def.fields} composer compact={!expanded}
        value={editing?.fields ?? draft.fields} onMediaPendingChange={setPending}
        onChange={(fields) => { if (!lock.current) editing ? setEditing({ ...editing, fields }) : update({ fields }); }}
        advanced={tagEditor} advancedCount={Number((editing?.tags ?? tags).length > 0) + Number(!editing && !!draft.custom)}
        developer={!editing && <label className="grid gap-1 text-sm">{t("editor.newItem.idLabel")} {t("editor.newItem.idHint")}
          <Input value={draft.custom} placeholder={t("editor.newItem.idPlaceholder")} onChange={(e) => update({ custom: e.target.value })} />
        </label>} />}
  </div>;
  const shortcut = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing || e.repeat || e.defaultPrevented || confirm || !root?.contains(e.target as Node)) return;
    if ((e.target as HTMLElement).closest('.cm-editor:not(.live-md *), [role=menu], [data-inline-input], [role=combobox]')) return;
    e.preventDefault(); void submit(paste ? "finish" : "next");
  };
  const next = <button className={expanded ? "cc-primary" : ""} aria-keyshortcuts="Control+Enter Meta+Enter" disabled={blocked || !def} onMouseDown={(e) => e.preventDefault()} onClick={() => submit("next")}>
    {t("compose.next")}</button>;
  if (!expanded) return <div ref={setRoot} className="cc-inline" onKeyDownCapture={shortcut}>
    {fields}<div className="cc-context">{picker}<button disabled={blocked} onClick={() => { capture(); promote(); }}>{t("compose.more")}</button></div>
    {status}<div className="cc-actions"><button className="cc-primary" disabled={blocked || !def} onClick={() => submit("study")}>{t("compose.study")}</button>{next}</div>
  </div>;
  const showPreview = wide || preview;
  const row = rows[active] ?? rows[0];
  return <Dialog open onOpenChange={(open) => { if (!open) requestClose(); }}>
    <DialogContent ref={setRoot} className="cc-dialog" showCloseButton={false} aria-describedby={undefined} onOpenAutoFocus={(e) => e.preventDefault()} onKeyDownCapture={shortcut}>
      <header className="cc-head">
        <DialogTitle>{t(editing ? "compose.edit" : "compose.title")}</DialogTitle>
        {pasteable && !preview && <div className="cc-tabs" role="tablist">
          {(["single", "paste"] as const).map((key) => <button role="tab" aria-selected={tab === key} key={key} disabled={blocked} onClick={() => { setTab(key); setPasteSubmitted(false); setError(""); }}>{t(`compose.${key}`)}</button>)}
        </div>}
        {!wide && <button disabled={!def || blocked} onClick={() => { if (!preview) capture(); setPreview(!preview); }}>{t(preview ? "shell.context.back" : "editor.typeEditor.preview")}</button>}
        <button aria-label={t("editor.common.close")} disabled={blocked} onClick={requestClose}><X size={19} /></button>
      </header>
      <div ref={scroll} className="cc-scroll" data-side={wide}>
        <div hidden={preview} className="cc-form">
          {!editing && <div className="cc-context">{picker}<div className="cc-type"><span>{t("compose.type")}</span><CardTypePicker types={types} value={type} onChange={changeType} disabled={blocked || paste} /></div></div>}
          {fields}
        </div>
        {showPreview && def && <aside><DraftPreview key={editing?.id ?? (paste ? row.id : draft.id)} type={def} fields={editing?.fields ?? (paste ? { front: row.front, back: row.back } : draft.fields)} /></aside>}
      </div>
      {!preview && <footer className="cc-foot">
        {status && <div className="basis-full">{status}</div>}
        <div className="cc-count"><span role="status" aria-live="polite">{groups.map(({ deck, cardIds }) => t("compose.added", { count: cardIds.length, n: fmtNumber(cardIds.length), deck })).join(" · ")}</span>
          {last && !editing && <button disabled={blocked} onClick={editLast}>{t("compose.edit")}</button>}
        </div>
        <div className="cc-actions">
          {editing ? <><button disabled={blocked} onClick={requestClose}>{t("editor.common.cancel")}</button><button disabled={blocked} className="cc-primary" onClick={() => submit("next")}>{t("editor.common.save")}</button></>
          : paste ? <button className="cc-primary" disabled={blocked || !pairs.length} onClick={() => submit("finish")}>{t("compose.addList", { count: pairs.length, n: fmtNumber(pairs.length) })}</button>
          : <><button disabled={blocked} onClick={() => populated(draft) ? submit("finish") : requestClose()}>{t(populated(draft) ? "compose.saveFinish" : "compose.finish")}</button>{next}</>}
        </div>
      </footer>}
      <AlertDialog open={confirm} onOpenChange={setConfirm}><AlertDialogContent>
        <AlertDialogHeader><AlertDialogTitle>{t("compose.discard")}</AlertDialogTitle><AlertDialogDescription>{t("compose.discardBody")}</AlertDialogDescription></AlertDialogHeader>
        <AlertDialogFooter><AlertDialogCancel>{t("compose.keep")}</AlertDialogCancel><AlertDialogAction onClick={() => finish(saved)}>{t("compose.discardAction")}</AlertDialogAction></AlertDialogFooter>
      </AlertDialogContent></AlertDialog>
    </DialogContent>
  </Dialog>;
}
