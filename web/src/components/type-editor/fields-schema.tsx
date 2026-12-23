// Edits a type's field schema: add, remove, reorder, and each field's kind, flags and default.
import { useEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, EyeOff, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { FieldSpec } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { FIELD_NAME, renderRich } from "./starter";

const KINDS: { value: FieldSpec["kind"]; labelKey: string; hintKey?: string }[] = [
  { value: "markdown", labelKey: "editor.schema.kind.markdown", hintKey: "editor.schema.kindHint.markdown" },
  { value: "text", labelKey: "editor.schema.kind.text", hintKey: "editor.schema.kindHint.text" },
  { value: "number", labelKey: "editor.schema.kind.number" },
  { value: "boolean", labelKey: "editor.schema.kind.boolean" },
  { value: "list", labelKey: "editor.schema.kind.list", hintKey: "editor.schema.kindHint.list" },
  { value: "json", labelKey: "editor.schema.kind.json", hintKey: "editor.schema.kindHint.json" },
  { value: "code", labelKey: "editor.schema.kind.code", hintKey: "editor.schema.kindHint.code" },
];

const EDITORS = [
  { value: "none", labelKey: "editor.schema.editor.none" },
  { value: "choices", labelKey: "editor.schema.editor.choices" },
  { value: "pairs", labelKey: "editor.schema.editor.pairs" },
  { value: "parts", labelKey: "editor.schema.editor.parts" },
];

export function FieldsSchema({
  fields,
  onChange,
  onRename,
  itemCount,
}: {
  fields: FieldSpec[];
  onChange(f: FieldSpec[]): void;
  /** Lets the editor carry sample values over when a field is renamed. */
  onRename?(from: string, to: string): void;
  itemCount: number;
}) {
  const { t, fmtNumber } = useI18n();
  const [open, setOpen] = useState<number | null>(null);
  const names = fields.map((f) => f.name);
  const set = (i: number, f: FieldSpec) => onChange(fields.map((x, k) => (k === i ? f : x)));
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= fields.length) return;
    const next = fields.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    if (open === i) setOpen(j);
    else if (open === j) setOpen(i);
  };
  const add = () => {
    let n = fields.length + 1;
    while (names.includes(`field${n}`)) n++;
    onChange([...fields, { name: `field${n}`, kind: "markdown" }]);
    setOpen(fields.length);
  };

  return (
    <div className="flex flex-col gap-3">
      {itemCount > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("editor.schema.existingItemsNote", { count: itemCount, n: fmtNumber(itemCount) })}
        </p>
      )}
      {!fields.length && <div className="te-group rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">{t("editor.schema.noFields")}</div>}
      <div className="flex flex-col gap-2">
        {fields.map((f, i) => {
          const badName = !FIELD_NAME.test(f.name);
          const dup = names.indexOf(f.name) !== i;
          const expanded = open === i;
          return (
            <div key={i} className={cn("te-group rounded-lg border bg-card/30", (badName || dup) && "border-destructive/60")}>
              <div className="flex flex-wrap items-center gap-2 p-2 sm:flex-nowrap">
                <button
                  className="flex size-9 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => setOpen(expanded ? null : i)}
                  aria-label={expanded ? t("editor.schema.collapseField") : t("editor.schema.expandField")}
                  aria-expanded={expanded}
                >
                  <ChevronRight className={cn("size-4 transition-transform", expanded && "rotate-90")} />
                </button>
                <Input
                  value={f.name}
                  onChange={(e) => {
                    const name = e.target.value.replace(/\s+/g, "_");
                    onRename?.(f.name, name);
                    set(i, { ...f, name });
                  }}
                  className="h-9 min-w-0 flex-1 basis-32 font-mono text-[13px]"
                  aria-label={t("editor.schema.fieldNameAria")}
                  spellCheck={false}
                />
                <Select value={f.kind} onValueChange={(v) => set(i, { ...f, kind: v as FieldSpec["kind"], default: undefined })}>
                  <SelectTrigger className="h-9 w-[7.5rem] shrink-0" aria-label={t("editor.schema.kindAria")}><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {KINDS.map((k) => (
                      <SelectItem key={k.value} value={k.value}>{t(k.labelKey)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <div className="ml-auto flex shrink-0 items-center gap-0.5">
                  <Button variant="ghost" size="icon" className="size-9" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("editor.fields.moveUp")}><ArrowUp className="size-4" /></Button>
                  <Button variant="ghost" size="icon" className="size-9" onClick={() => move(i, 1)} disabled={i === fields.length - 1} aria-label={t("editor.fields.moveDown")}><ArrowDown className="size-4" /></Button>
                  <Button variant="ghost" size="icon" className="size-9" onClick={() => { onChange(fields.filter((_, k) => k !== i)); setOpen(null); }} aria-label={t("editor.schema.removeFieldAria")}><Trash2 className="size-4" /></Button>
                </div>
              </div>
              {!expanded && (f.required || f.private || f.label) && (
                <div className="-mt-1 flex flex-wrap gap-x-3 gap-y-1 px-[3.25rem] pb-2 text-xs text-muted-foreground">
                  {f.label && <span>“{f.label}”</span>}
                  {f.required && <span>{t("editor.fields.requiredBadge")}</span>}
                  {f.private && <span className="flex items-center gap-1"><EyeOff className="size-3" />{t("editor.fields.privateBadge")}</span>}
                </div>
              )}
              {(badName || dup) && (
                <p className="px-3 pb-2 text-xs text-destructive">{dup ? t("editor.schema.duplicateName", { name: f.name }) : t("editor.schema.invalidName")}</p>
              )}
              <SmoothFold open={expanded} unmountWhenClosed>
                <FieldDetails field={f} onChange={(nf) => set(i, nf)} />
              </SmoothFold>
            </div>
          );
        })}
      </div>
      <Button variant="outline" size="sm" className="h-9 self-start gap-1.5" onClick={add}><Plus className="size-4" />{t("editor.schema.addField")}</Button>
    </div>
  );
}

function FieldDetails({ field: f, onChange }: { field: FieldSpec; onChange(f: FieldSpec): void }) {
  const { t } = useI18n();
  const kind = KINDS.find((k) => k.value === f.kind);
  return (
    <div className="flex flex-col gap-4 border-t px-3 py-4 sm:px-4">
      {kind?.hintKey && <p className="-mt-1 text-xs text-muted-foreground">{t(kind.hintKey)}</p>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Labeled label={t("editor.schema.labelField")} hint={t("editor.schema.labelHint")}>
          <Input value={f.label ?? ""} onChange={(e) => onChange({ ...f, label: e.target.value || undefined })} placeholder={f.name} />
        </Labeled>
        <Labeled label={t("editor.schema.editorField")} hint={t("editor.schema.editorHint")}>
          <Select value={f.editor ?? "none"} onValueChange={(v) => onChange({ ...f, editor: v === "none" ? undefined : (v as FieldSpec["editor"]) })}>
            <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>
              {EDITORS.map((e) => <SelectItem key={e.value} value={e.value}>{t(e.labelKey)}</SelectItem>)}
            </SelectContent>
          </Select>
        </Labeled>
      </div>
      <Labeled label={t("editor.schema.descriptionField")} hint={t("editor.schema.descriptionHint")}>
        <Input value={f.description ?? ""} onChange={(e) => onChange({ ...f, description: e.target.value || undefined })} />
      </Labeled>
      <Labeled label={t("editor.schema.defaultField")} hint={t("editor.schema.defaultHint")}>
        <DefaultInput field={f} onChange={(d) => onChange({ ...f, default: d })} />
      </Labeled>
      <div className="flex flex-col gap-3 sm:flex-row sm:gap-8">
        <label className="flex min-h-9 items-center gap-2.5 text-sm">
          <Switch checked={!!f.required} onCheckedChange={(v) => onChange({ ...f, required: v || undefined })} />
          {t("editor.schema.requiredToggle")}
        </label>
        <label className="flex min-h-9 items-center gap-2.5 text-sm">
          <Switch checked={!!f.private} onCheckedChange={(v) => onChange({ ...f, private: v || undefined })} />
          <span>{renderRich(t, "editor.schema.privateToggle", {}, { private: <span className="text-muted-foreground">{t("editor.schema.privateParen")}</span> })}</span>
        </label>
      </div>
    </div>
  );
}

function Labeled({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium">{label}</span>
      {children}
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    </div>
  );
}

function DefaultInput({ field: f, onChange }: { field: FieldSpec; onChange(v: unknown): void }) {
  const { t } = useI18n();
  const [text, setText] = useState(() => toText(f));
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setText(toText(f));
    setError(null);
  }, [f.kind]);

  if (f.kind === "boolean")
    return (
      <Select value={f.default === undefined ? "unset" : String(f.default)} onValueChange={(v) => onChange(v === "unset" ? undefined : v === "true")}>
        <SelectTrigger className="w-full sm:w-48"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="unset">{t("editor.schema.noDefault")}</SelectItem>
          <SelectItem value="true">true</SelectItem>
          <SelectItem value="false">false</SelectItem>
        </SelectContent>
      </Select>
    );
  const structured = f.kind === "list" || f.kind === "json";
  return (
    <div className="flex flex-col gap-1">
      <Input
        value={text}
        className={cn((structured || f.kind === "number") && "font-mono text-[13px]")}
        placeholder={structured ? (f.kind === "list" ? '["a", "b"]' : t("editor.schema.jsonValuePlaceholder")) : t("editor.schema.noDefault")}
        onChange={(e) => {
          const val = e.target.value;
          setText(val);
          if (!val.trim()) {
            setError(null);
            return onChange(undefined);
          }
          if (f.kind === "number") {
            const n = Number(val);
            if (Number.isFinite(n)) {
              setError(null);
              onChange(n);
            } else setError(t("editor.schema.notANumber"));
          } else if (structured) {
            try {
              const v = JSON.parse(val);
              if (f.kind === "list" && !Array.isArray(v)) throw new Error(t("editor.schema.listMustBeArray"));
              setError(null);
              onChange(v);
            } catch (err) {
              setError((err as Error).message);
            }
          } else onChange(val);
        }}
      />
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}

function toText(f: FieldSpec): string {
  if (f.default === undefined) return "";
  if (f.kind === "list" || f.kind === "json") return JSON.stringify(f.default);
  return String(f.default);
}
