// New type (described to Ask Etude, copied from another, or blank) and import dialogs.
import { useEffect, useState } from "react";
import { Check, Code2, Copy, FileJson, Loader2, Plus, Upload, WandSparkles } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { askEtude } from "@/lib/agent-events";
import { faceSrc, minimiFaceId } from "@/lib/minimi-face";
import { useFunMode } from "@/lib/fun";
import { api, type CardType, type TypeSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { BLANK_SAMPLE, blankType, builtinTypeName, exportShape, slugify, stashPending, TYPE_ID, typesFromJson } from "./starter";
import { TypeThumb } from "./type-card";

export type Start = "describe" | "copy" | "blank";

export function NewTypeDialog({
  open,
  onOpenChange,
  types,
  from,
  initialSource,
  folder,
  start,
}: {
  open: boolean;
  onOpenChange(o: boolean): void;
  types: TypeSummary[];
  /** Duplicate this draft (from the editor) instead of offering a choice. */
  from?: { def: CardType; sample: Record<string, unknown> };
  /** Preselect "copy" with this type id (from a type's menu). */
  initialSource?: string;
  /** File the new type in this Types-page folder when it's saved. */
  folder?: string;
  /** Which way to start when the dialog opens. */
  start?: Start;
}) {
  const { t } = useI18n();
  const fun = useFunMode();
  const [mode, setMode] = useState<Start>("describe");
  const [source, setSource] = useState("");
  const [name, setName] = useState("");
  const [id, setId] = useState("");
  const [idTouched, setIdTouched] = useState(false);
  const [nameTouched, setNameTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [describe, setDescribe] = useState("");
  const shipped = types.filter((item) => item.shipped).sort((a, b) => builtinTypeName(a, t).localeCompare(builtinTypeName(b, t)));

  const pickSource = (v: string, force = false) => {
    setSource(v);
    const item = types.find((x) => x.id === v);
    if (item && (force || !nameTouched)) setName(t("editor.typeDialog.copyName", { name: builtinTypeName(item, t) }));
    if (force || !idTouched) setId(freeId(`${v}-copy`, types));
  };

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setIdTouched(false);
    setNameTouched(false);
    setDescribe("");
    if (from) {
      setMode("copy");
      setName(t("editor.typeDialog.copyName", { name: builtinTypeName(from.def, t) }));
      setId(freeId(`${from.def.id}-copy`, types));
    } else if (initialSource) {
      setMode("copy");
      pickSource(initialSource, true);
    } else {
      setMode(start ?? "describe");
      if (start === "copy") pickSource(shipped.find((item) => item.id === "typed")?.id ?? shipped[0]?.id ?? "", true);
      else {
        setSource("");
        setName("");
        setId("");
      }
    }
  }, [open]);

  const choose = (m: Start) => {
    setMode(m);
    if (m === "copy" && !source) pickSource(shipped.find((item) => item.id === "typed")?.id ?? shipped[0]?.id ?? "", true);
    if (m === "blank" && !nameTouched) {
      setName("");
      if (!idTouched) setId("");
    }
  };

  const taken = types.some((item) => item.id === id);
  const validId = TYPE_ID.test(id);
  const canCreate =
    mode === "describe" ? describe.trim().length > 3 && !busy : !!name.trim() && validId && !taken && (mode === "blank" || !!from || !!source) && !busy;
  const sourceItem = types.find((item) => item.id === source);
  const sourceName = sourceItem ? builtinTypeName(sourceItem, t) : source;

  const create = async () => {
    if (!canCreate) return;
    if (mode === "describe") {
      onOpenChange(false);
      askEtude(
        folder
          ? t("editor.typeDialog.askPromptFolder", { folder, description: describe.trim() })
          : t("editor.typeDialog.askPrompt", { description: describe.trim() }),
      );
      return;
    }
    setBusy(true);
    try {
      let def: CardType;
      let sample: Record<string, unknown> | undefined;
      let fromId: string | undefined;
      if (mode === "blank") {
        def = blankType(id, name.trim());
        sample = { ...BLANK_SAMPLE };
      } else if (from) {
        def = { ...exportShape(from.def), id, name: name.trim() };
        sample = from.sample;
        fromId = from.def.id;
      } else {
        const src = await api.type(source);
        def = { ...exportShape(src), id, name: name.trim() };
        fromId = source;
      }
      stashPending({ def, sample, from: fromId, ...(folder ? { folder } : {}) });
      onOpenChange(false);
      navigate(`/types/${encodeURIComponent(id)}?edit=1`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(false);
    }
  };

  const who = fun ? "Minimi" : "Etude";
  const starts: { k: Start; icon: React.ReactNode; title: string; sub: string }[] = [
    {
      k: "describe",
      icon: fun ? <img src={faceSrc(minimiFaceId())} alt="" className="size-full object-cover" /> : <Logo className="size-6" />,
      title: t("editor.types.startDescribeTitle"),
      sub: t("editor.types.startDescribeSub", { who }),
    },
    { k: "copy", icon: <Copy className="size-5" />, title: t("editor.types.startCopyTitle"), sub: t("editor.types.startCopySub") },
    { k: "blank", icon: <Code2 className="size-5" />, title: t("editor.types.startBlankTitle"), sub: t("editor.types.startBlankSub") },
  ];

  const nameAndId = (
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("editor.common.name")}</span>
        <Input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            setNameTouched(true);
            if (!idTouched) setId(slugify(e.target.value));
          }}
          onKeyDown={(e) => e.key === "Enter" && create()}
          placeholder={t("editor.typeDialog.namePlaceholder")}
          className="h-10"
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-medium">{t("editor.common.id")}</span>
        <Input
          value={id}
          onChange={(e) => {
            setIdTouched(true);
            setId(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-").slice(0, 64));
          }}
          onKeyDown={(e) => e.key === "Enter" && create()}
          className={cn("h-10 font-mono text-[13px]", id && (!validId || taken) && "border-destructive")}
          spellCheck={false}
          placeholder="true-false"
        />
      </label>
      <span className={cn("-mt-1 text-xs sm:col-span-2", id && (!validId || taken) ? "text-destructive" : "text-muted-foreground")}>
        {taken ? t("editor.typeDialog.idTaken", { id }) : id && !validId ? t("editor.typeDialog.idInvalid") : t("editor.typeDialog.idHint")}
      </span>
    </div>
  );

  if (from)
    return (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("editor.typeDialog.duplicateTitle", { name: builtinTypeName(from.def, t) })}</DialogTitle>
            <DialogDescription>{t("editor.typeDialog.duplicateDesc")}</DialogDescription>
          </DialogHeader>
          {nameAndId}
          <DialogFooter>
            <Button onClick={create} disabled={!canCreate} className="h-10 gap-1.5 sm:h-9">
              {busy ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}{t("editor.typeDialog.openInEditor")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] gap-5 overflow-y-auto p-5 sm:max-w-2xl sm:p-7" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader>
          <DialogTitle className="score-serif text-[1.65rem] font-normal">{folder ? t("editor.typeDialog.newInFolderTitle", { folder: folder.split("::").pop()! }) : t("editor.typeDialog.newTitle")}</DialogTitle>
          <DialogDescription>{t("editor.typeDialog.howToStart")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-2.5 sm:grid-cols-3" role="radiogroup" aria-label={t("editor.typeDialog.startFromAria")}>
          {starts.map((o) => (
            <button
              key={o.k}
              role="radio"
              aria-checked={mode === o.k}
              data-start={o.k}
              onClick={() => choose(o.k)}
              className={cn(
                "te-choice flex flex-col items-start gap-1.5 rounded-xl border p-3.5 text-left transition-colors hover:bg-accent/50 max-sm:grid max-sm:grid-cols-[2.5rem_1fr] max-sm:gap-x-3",
                mode === o.k ? "border-foreground shadow-[inset_0_0_0_1px_var(--foreground)]" : "border-border",
              )}
            >
              <span className={cn("flex size-11 items-center justify-center overflow-hidden rounded-xl bg-muted max-sm:row-span-2", o.k === "describe" && fun && "rounded-full bg-transparent", mode === o.k ? "text-foreground" : "text-muted-foreground")}>{o.icon}</span>
              <b className="text-[15px] font-semibold">{o.title}</b>
              <span className="text-[13px] leading-snug text-muted-foreground">{o.sub}</span>
            </button>
          ))}
        </div>

        {mode === "describe" && (
          <div className="flex flex-col gap-2">
            <Textarea
              autoFocus
              value={describe}
              onChange={(e) => setDescribe(e.target.value)}
              onKeyDown={(e) => (e.metaKey || e.ctrlKey) && e.key === "Enter" && create()}
              placeholder={t("editor.typeDialog.describePlaceholder")}
              className="min-h-28 text-[15px]"
            />
            <p className="text-[13px] text-muted-foreground">{t("editor.typeDialog.describeNote", { who })}</p>
          </div>
        )}
        {mode === "copy" && (
          <div className="flex flex-col gap-3">
            <div className="grid max-h-[15.5rem] auto-rows-max grid-cols-2 gap-2 overflow-y-auto p-0.5 sm:grid-cols-3" role="listbox" aria-label={t("editor.typeDialog.builtinTypesAria")}>
              {shipped.map((item) => (
                <button key={item.id} role="option" aria-selected={source === item.id} data-pick={item.id} onClick={() => pickSource(item.id)} className={cn("te-choice overflow-hidden rounded-xl border text-left transition-colors hover:bg-accent/40", source === item.id ? "border-foreground shadow-[inset_0_0_0_1px_var(--foreground)]" : "border-border")}>
                  <TypeThumb t={item} className="h-[4.75rem]" base={620} />
                  <span className={cn("block truncate px-3 py-2 text-[13.5px] font-medium", source === item.id && "text-highlight")}>{builtinTypeName(item, t)}</span>
                </button>
              ))}
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] text-muted-foreground">{t("editor.typeDialog.orCopyAny")}</span>
              <Select value={source} onValueChange={(v) => pickSource(v)}>
                <SelectTrigger className="h-10 w-full"><SelectValue placeholder={t("editor.typeDialog.pickTypePlaceholder")} /></SelectTrigger>
                <SelectContent>
                  {types.map((item) => (
                    <SelectItem key={item.id} value={item.id}>{builtinTypeName(item, t)} <span className="font-mono text-xs text-muted-foreground">{item.id}</span></SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {nameAndId}
          </div>
        )}
        {mode === "blank" && (
          <div className="flex flex-col gap-3">
            <p className="text-[13px] text-muted-foreground">{t("editor.typeDialog.blankNote")}</p>
            {nameAndId}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <span className="mr-auto text-[13px] text-muted-foreground">{mode === "copy" ? t("editor.typeDialog.copyFooterHint") : ""}</span>
          <Button variant="outline" className="types-raised h-10 px-4 text-[15px]" onClick={() => onOpenChange(false)}>{t("editor.common.cancel")}</Button>
          <Button onClick={create} disabled={!canCreate} className="h-10 gap-1.5 px-4 text-[15px]">
            {busy ? <Loader2 className="size-4 animate-spin" /> : mode === "describe" ? <WandSparkles className="size-4" /> : mode === "copy" ? <Copy className="size-4" /> : <Plus className="size-4" />}
            {mode === "describe" ? t("editor.typeDialog.writeIt") : mode === "copy" ? t("editor.typeDialog.copyButton", { name: sourceName }) : t("editor.common.create")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function freeId(base: string, types: TypeSummary[]): string {
  const b = slugify(base) || "type";
  if (!types.some((t) => t.id === b)) return b;
  let n = 2;
  while (types.some((t) => t.id === `${b}-${n}`)) n++;
  return `${b}-${n}`;
}

type Candidate = { def: CardType; exists: TypeSummary | undefined; take: boolean };

export function ImportTypesDialog({ open, onOpenChange, types, onDone }: { open: boolean; onOpenChange(o: boolean): void; types: TypeSummary[]; onDone(): void }) {
  const { t, fmtNumber } = useI18n();
  const [file, setFile] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);

  useEffect(() => {
    if (!open) {
      setFile(null);
      setCandidates([]);
      setError(null);
      setBusy(false);
    }
  }, [open]);

  const read = async (f: File) => {
    setFile(f.name);
    setError(null);
    try {
      const found = typesFromJson(JSON.parse(await f.text()));
      if (!found.length) {
        setCandidates([]);
        setError(t("editor.typeImport.noneFound"));
        return;
      }
      setCandidates(found.map((def) => {
        const exists = types.find((item) => item.id === def.id);
        return { def, exists, take: !exists };
      }));
    } catch (e) {
      setCandidates([]);
      setError(t("editor.typeImport.readFailed", { file: f.name, error: (e as Error).message }));
    }
  };

  const pick = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".json,application/json";
    input.onchange = () => input.files?.[0] && read(input.files[0]);
    input.click();
  };

  const run = async () => {
    setBusy(true);
    let ok = 0;
    const failed: string[] = [];
    for (const c of candidates.filter((c) => c.take)) {
      try {
        await api.saveType(c.def);
        ok++;
      } catch (e) {
        failed.push(`${c.def.id}: ${(e as Error).message.replace(/^invalid type:\s*/, "")}`);
      }
    }
    setBusy(false);
    if (ok) toast.success(t("editor.typeImport.importedToast", { count: ok, n: fmtNumber(ok) }));
    onDone();
    if (failed.length) setError(failed.join("\n"));
    else onOpenChange(false);
  };

  const chosen = candidates.filter((c) => c.take).length;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("editor.typeImport.title")}</DialogTitle>
          <DialogDescription>{t("editor.typeImport.desc")}</DialogDescription>
        </DialogHeader>
        <button
          onClick={pick}
          onDragOver={(e) => { e.preventDefault(); setDrag(true); }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            const f = e.dataTransfer.files?.[0];
            if (f) read(f);
          }}
          className={cn("te-group flex min-h-28 flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-6 text-sm text-muted-foreground transition-colors hover:border-ring hover:text-foreground", drag && "border-highlight text-foreground")}
        >
          {file ? <FileJson className="size-5" /> : <Upload className="size-5" />}
          {file ? <span className="font-mono text-xs">{file}</span> : <span>{t("editor.typeImport.chooseOrDrop")}</span>}
        </button>
        {candidates.length > 0 && (
          <div className="te-group flex flex-col divide-y rounded-lg border">
            {candidates.map((c, i) => (
              <label key={c.def.id + i} className="flex min-h-12 cursor-pointer items-center gap-3 px-3 py-2">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--highlight)]"
                  checked={c.take}
                  onChange={(e) => setCandidates(candidates.map((x, k) => (k === i ? { ...x, take: e.target.checked } : x)))}
                />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{c.def.name || c.def.id}</div>
                  <div className="truncate font-mono text-xs text-muted-foreground">{c.def.id}</div>
                </div>
                <span className={cn("shrink-0 text-xs", c.exists ? "text-warning" : "text-muted-foreground")}>
                  {c.exists ? (c.exists.shipped ? t("editor.typeImport.replacesBuiltin") : t("editor.typeImport.replacesExisting")) : t("editor.typeImport.newBadge")}
                </span>
              </label>
            ))}
          </div>
        )}
        {error && <pre className="whitespace-pre-wrap break-words rounded-lg border border-destructive/50 bg-destructive/5 px-3 py-2 font-mono text-[12px] text-destructive">{error}</pre>}
        <DialogFooter>
          <Button onClick={run} disabled={!chosen || busy} className="h-10 gap-1.5 sm:h-9">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
            {chosen ? t("editor.typeImport.importCount", { count: chosen, n: fmtNumber(chosen) }) : t("editor.common.import")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
