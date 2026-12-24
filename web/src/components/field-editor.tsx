// Edits an item's fields from its type's schema. Common JSON shapes get real forms;
// anything else falls back to a JSON editor, so every type stays editable.
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, ChevronRight, EyeOff, MoreVertical, Plus, Trash2, X } from "lucide-react";
import { ClozeEditor } from "@/components/cloze-editor";
import { guidedKind, isChoice, type Choice } from "@/lib/guided-fields";
import "./field-editor.css";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CodeEditor } from "@/components/code-editor";
import { AnyCodeEditor, LiveMarkdown } from "@/components/live-editor";
import type { CardType, FieldSpec } from "@/lib/api";
import { cn } from "@/lib/utils";
import { MediaPasteProvider } from "@/components/media-paste";
import { MediaTextInput, useMediaInput } from "@/components/media-input";
import { OcclusionEditor, type OcclusionBox } from "@/components/occlusion-editor";
import { useI18n } from "@/lib/i18n";

type Fields = Record<string, unknown>;

/** A code field's language: fixed (`"python"`), or read from another field (`"field:language"`). */
function codeLanguage(spec: FieldSpec, fields: Fields, specs: FieldSpec[]): string {
  const l = spec.language ?? "js";
  if (!l.startsWith("field:")) return l;
  const name = l.slice(6);
  const v = fields[name] ?? specs.find((f) => f.name === name)?.default;
  return typeof v === "string" ? v : "";
}

interface FieldEditorProps {
  fields: FieldSpec[];
  value: Fields;
  onChange(v: Fields): void;
  onMediaPendingChange?(pending: boolean): void;
  type?: CardType;
  composer?: boolean;
  compact?: boolean;
  advanced?: ReactNode;
  developer?: ReactNode;
  advancedCount?: number;
}

export function FieldEditor({ fields: specs, value, onChange, onMediaPendingChange, type, composer, compact, advanced, developer, advancedCount = 0 }: FieldEditorProps) {
  const { t, fmtNumber } = useI18n();
  const latest = useRef(value);
  latest.current = value;
  const kind = type && guidedKind({ ...type, fields: specs });
  // Count jobs, not fields: even the same canvas can receive another drop before its first upload completes.
  const pending = useRef(0);
  const report = useRef(onMediaPendingChange);
  report.current = onMediaPendingChange;
  const track = useCallback((busy: boolean) => {
    const previous = pending.current;
    pending.current = Math.max(0, previous + (busy ? 1 : -1));
    if ((previous === 0) !== (pending.current === 0)) report.current?.(pending.current > 0);
  }, []);
  useEffect(() => () => { if (pending.current) report.current?.(false); }, []);
  const set = (name: string, v: unknown) => patch({ [name]: v });
  const occlusion = (!type || kind === "occlusion") && specs.find((f) => f.editor === "occlusion");
  const owned = new Set(occlusion ? ["image", "mode"] : kind === "mcq" ? ["multiple"] : []);
  const patch = (p: Record<string, unknown>) => {
    const next = { ...latest.current };
    for (const [k, v] of Object.entries(p)) {
      if (v === undefined || v === "") delete next[k];
      else next[k] = v;
    }
    latest.current = next;
    onChange(next);
  };
  const renderField = (spec: FieldSpec) => {
    const { name } = spec;
    const v = value[name];
    const update = (next: unknown) => set(name, next);
    if (spec === occlusion) return (
      <div key={name} data-field={name}>
        <div data-field="image">
          <OcclusionEditor image={String(value.image ?? "")} mode={String(value.mode ?? "")}
            boxes={(Array.isArray(v) ? v : []) as OcclusionBox[]}
            onChange={(p) => patch({ ...(p.image !== undefined ? { image: p.image } : {}), ...(p.boxes !== undefined ? { [name]: p.boxes } : {}), ...(p.mode !== undefined ? { mode: p.mode === "hide-all" ? undefined : p.mode } : {}) })}
            onPendingChange={track} />
        </div>
      </div>
    );
    if (kind === "cloze" && name === "text") return <div key={name} data-field={name}><ClozeEditor value={String(v ?? "")} onChange={update} /></div>;
    if (kind && ["front", "back", "prompt"].includes(name)) {
      const answer = name === "back";
      const label = answer ? t("cardFields.answer") : t("cardFields.question");
      return (
        <div key={name} data-field={name} className="cf-side">
          <div className="cf-label">{label}</div>
          <LiveMarkdown imageTools ariaLabel={label} value={String(v ?? "")} onChange={update} minLines={compact ? 1 : 2}
            placeholder={answer ? t("cardFields.answerExample") : t("cardFields.questionExample")} />
        </div>
      );
    }
    if (kind === "mcq" && name === "options" && (v === undefined || (Array.isArray(v) && v.every(isChoice)))) {
      return <GuidedChoices key={name} options={v ?? []} multiple={value.multiple as boolean | undefined} patch={patch} />;
    }
    if (kind === "typed" && name === "answers" && (v === undefined || (Array.isArray(v) && v.every((a) => typeof a === "string")))) {
      return <AcceptedAnswers key={name} value={v ?? []} onChange={update} />;
    }
    if (kind === "typed" && name === "match") return (
      <label key={name} data-field={name} className="cf-list"><span className="cf-label">{t("cardFields.match")}</span>
        <select className="cf-select" value={String(v ?? "loose")} onChange={(e) => update(e.target.value === "loose" ? undefined : e.target.value)}>
          <option value="loose">{t("cardFields.loose")}</option>
          <option value="exact">{t("cardFields.exact")}</option>
          <option value="regex">{t("cardFields.regex")}</option>
          {typeof v === "string" && !["loose", "exact", "regex"].includes(v) && <option value={v}>{v}</option>}
        </select>
      </label>
    );
    if (kind === "mcq" && name === "shuffle") return (
      <label key={name} data-field={name} className="cf-toggle"><input type="checkbox" checked={v !== false} onChange={(e) => update(e.target.checked ? undefined : false)} />{t("cardFields.shuffle")}</label>
    );
    const labels: Record<string, string> = { extra: t("cardFields.extra"), explanation: t("cardFields.explanation"), header: t("cardFields.header"), placeholder: t("cardFields.placeholder") };
    if (kind && labels[name]) return (
      <div key={name} data-field={name} className="cf-list">
        <span className="cf-label">{labels[name]}</span>
        {spec.kind === "markdown" ? <LiveMarkdown ariaLabel={labels[name]} value={String(v ?? "")} onChange={update} />
          : <Input aria-label={labels[name]} value={String(v ?? "")} onChange={(e) => update(e.target.value)} />}
      </div>
    );
    return (
      <FieldRow key={name} spec={spec}>
        <FieldInput spec={spec} value={v} language={spec.kind === "code" ? codeLanguage(spec, value, specs) : undefined} onChange={update} />
      </FieldRow>
    );
  };
  const visible = specs.filter((f) => !owned.has(f.name));
  const hidden = visible.filter((f) => (composer || compact) && !f.required && (kind || f.name === "extra" || f.name === "explanation"));
  const notes = hidden.filter((f) => f.name === "extra" || f.name === "explanation");
  const count = advancedCount + Number(value.generator !== undefined) + hidden.filter((f) => value[f.name] !== undefined && value[f.name] !== f.default).length;
  const generator = (
      <FieldRow spec={{ name: "generator", kind: "code", label: t("editor.fields.generatorLabel"), description: t("editor.fields.generatorDesc") }}>
        {value.generator !== undefined ? (
          <div className="flex flex-col gap-2">
            <CodeEditor lang="js" value={String(value.generator ?? "")} onChange={(v) => set("generator", v)} minHeight={140} />
            <Button variant="ghost" size="sm" className="self-start text-muted-foreground" onClick={() => set("generator", undefined)}>{t("editor.fields.removeGenerator")}</Button>
          </div>
        ) : (
          <Button variant="outline" size="sm" className="self-start gap-1.5" onClick={() => set("generator", "// rng.int(a, b), rng.pick([...]), rng.float(a, b, digits)\nreturn {};\n")}>
            <Plus className="size-4" /> {t("editor.fields.addGenerator")}
          </Button>
        )}
      </FieldRow>
  );
  return (
    <MediaPasteProvider onPendingChange={track}>
      <div className={cn("cf-fields", compact && "is-compact")}>
        {visible.filter((f) => !hidden.includes(f)).map(renderField)}
        {!compact && (composer ? (
          <details>
            <summary className="cf-summary"><ChevronRight />{t("cardFields.advanced")}{count > 0 && <span className="cf-count">({fmtNumber(count)})</span>}</summary>
            <div className="cf-stack">
              {notes.map(renderField)}
              {advanced}
              {hidden.filter((f) => !notes.includes(f)).map(renderField)}
              <details>
                <summary className="cf-summary"><ChevronRight />{t("cardFields.developer")}</summary>
                <div className="cf-stack">{generator}{developer}</div>
              </details>
            </div>
          </details>
        ) : generator)}
      </div>
    </MediaPasteProvider>
  );
}

function AcceptedAnswers({ value, onChange }: { value: string[]; onChange(v: string[] | undefined): void }) {
  const { t, fmtNumber } = useI18n();
  const answers = value.length ? value : [""];
  const list = useRef<HTMLDivElement>(null);
  return (
    <div className="cf-list" data-field="answers" ref={list}>
      <div className="cf-label">{t("cardFields.accepted")}</div>
      {answers.map((answer, i) => (
        <div key={i} className="cf-line">
          <Input value={answer} aria-label={t("cardFields.answerNumber", { n: fmtNumber(i + 1) })} placeholder={i === 0 ? t("cardFields.answerExample") : undefined}
            onChange={(e) => onChange(answers.length === 1 && !e.target.value ? undefined : answers.with(i, e.target.value))} />
          {answers.length > 1 && <button type="button" className="cf-remove" aria-label={t("cardFields.removeAnswer", { n: fmtNumber(i + 1) })} onClick={() => onChange(answers.filter((_, k) => k !== i))}><X /></button>}
        </div>
      ))}
      <button className="cf-add" type="button" onClick={() => {
        onChange([...answers, ""]);
        requestAnimationFrame(() => list.current?.querySelectorAll("input")[answers.length]?.focus());
      }}><Plus />{t("cardFields.another")}</button>
    </div>
  );
}

function GuidedChoices({ options, multiple, patch }: { options: Choice[]; multiple?: boolean; patch(v: Fields): void }) {
  const { t, fmtNumber } = useI18n();
  const group = useId();
  const list = useRef<HTMLDivElement>(null);
  const rows = options.slice();
  while (rows.length < 2) rows.push({ text: "" });
  const several = multiple ?? rows.filter((o) => o.correct).length > 1;
  return (
    <div className="cf-list" data-field="options" ref={list}>
      <div className="cf-label">{t("cardFields.options")}</div>
      {rows.map((o, i) => {
        const n = fmtNumber(i + 1);
        const update = (changes: Partial<Choice>) => patch({ options: rows.with(i, { ...o, ...changes }) });
        return (
          <div className="cf-option" key={i}>
            <div className="cf-line">
              <label className="cf-mark" title={t("cardFields.correct", { n })}>
                <input type={several ? "checkbox" : "radio"} name={group} checked={!!o.correct} aria-label={t("cardFields.correct", { n })}
                  onChange={(e) => several ? update({ correct: e.target.checked }) : patch({ options: rows.map((row, j) => ({ ...row, correct: j === i })) })} />
              </label>
              <LiveMarkdown value={o.text} onChange={(text) => update({ text })} minLines={1} ariaLabel={t("cardFields.option", { n })} placeholder={t("cardFields.option", { n })} />
              {rows.length > 2 && <button type="button" className="cf-remove" aria-label={t("cardFields.removeOption", { n })} onClick={() => patch({ options: rows.filter((_, j) => i !== j) })}><X /></button>}
            </div>
            {o.why != null ? (
              <Input value={o.why} aria-label={t("cardFields.optionExplanation", { n })} placeholder={t("cardFields.explanation")} onChange={(e) => update({ why: e.target.value })} />
            ) : (
              <button type="button" className="cf-why" onClick={(e) => {
                const row = e.currentTarget.parentElement;
                update({ why: "" });
                requestAnimationFrame(() => row?.querySelector<HTMLInputElement>(":scope > input")?.focus());
              }}>{t("cardFields.addExplanation")}</button>
            )}
          </div>
        );
      })}
      <button className="cf-add" type="button" onClick={() => {
        patch({ options: [...rows, { text: "" }] });
        requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>(".cm-content")[rows.length]?.focus());
      }}><Plus />{t("cardFields.addOption")}</button>
      <label className="cf-toggle" data-field="multiple"><input type="checkbox" checked={several} onChange={(e) => {
        // Preserve text, explanations and the first correct choice when switching back to radio mode.
        const first = rows.findIndex((o) => o.correct);
        patch(e.target.checked ? { multiple: true } : { multiple: false, options: rows.map((o, i) => ({ ...o, correct: i === first })) });
      }} />{t("cardFields.several")}</label>
    </div>
  );
}

function FieldRow({ spec, children }: { spec: FieldSpec; children: React.ReactNode }) {
  const { t } = useI18n();
  return (
    <div data-field={spec.name} className="flex flex-col gap-1.5">
      <div className="flex items-baseline gap-2">
        <label className="text-sm font-medium">{spec.label ?? spec.name}</label>
        {spec.required && <span className="text-xs text-muted-foreground">{t("editor.fields.requiredBadge")}</span>}
        {spec.private && (
          <span className="flex items-center gap-1 text-xs text-muted-foreground" title={t("editor.fields.privateTitle")}>
            <EyeOff className="size-3" /> {t("editor.fields.privateBadge")}
          </span>
        )}
      </div>
      {spec.description && <p className="-mt-1 text-xs text-muted-foreground">{spec.description}</p>}
      {children}
    </div>
  );
}

type PairValue = [string, string];
type PartValue = { label: string; answer: number; unit?: string; tolerance?: number };

function FieldInput({ spec, value, onChange, language }: { spec: FieldSpec; value: unknown; onChange(v: unknown): void; language?: string }) {
  const { t } = useI18n();
  if (value != null && (spec.editor || spec.kind === "list") && (
    !Array.isArray(value) || (spec.editor === "choices" && !value.every(isChoice)) ||
    (spec.editor === "pairs" && !value.every((p) => Array.isArray(p) && p.length === 2 && p.every((x) => typeof x === "string"))) ||
    (spec.editor === "parts" && !value.every((p) => p && typeof p.label === "string" && typeof p.answer === "number")) ||
    (spec.kind === "list" && !value.every((item) => typeof item === "string"))
  )) return <JsonInput value={value} onChange={onChange} />;
  if (spec.editor === "choices") return <ChoicesEditor value={(value as Choice[]) ?? []} onChange={onChange} />;
  if (spec.editor === "pairs") return <PairsEditor value={(value as PairValue[]) ?? []} onChange={onChange} />;
  if (spec.editor === "parts") return <PartsEditor value={value as PartValue[] | undefined} onChange={onChange} />;
  switch (spec.kind) {
    case "markdown":
      return <LiveMarkdown value={String(value ?? "")} onChange={(v) => onChange(v)} placeholder={spec.default !== undefined ? String(spec.default) : t("editor.fields.markdownPlaceholder")} />;
    case "code":
      return <AnyCodeEditor language={language ?? "js"} value={String(value ?? "")} onChange={onChange} minLines={4} />;
    case "html":
      return <AutoTextarea value={String(value ?? "")} onChange={(v) => onChange(v)} mono placeholder="HTML" mediaFormat="html" />;
    case "text":
      return <MediaTextInput value={String(value ?? "")} placeholder={spec.default !== undefined ? t("editor.fields.defaultPlaceholder", { value: String(spec.default) }) : ""} onChange={onChange} />;
    case "number":
      return <NumberInput value={value as number | undefined} placeholder={spec.default !== undefined ? t("editor.fields.defaultPlaceholder", { value: String(spec.default) }) : ""} onChange={onChange} />;
    case "boolean":
      return (
        <div className="flex items-center gap-2">
          <Switch checked={value === undefined ? !!spec.default : !!value} onCheckedChange={(v) => onChange(v)} />
          {value === undefined && <span className="text-xs text-muted-foreground">{t("editor.fields.defaultBadge")}</span>}
        </div>
      );
    case "list":
      return <ListEditor value={(value as string[]) ?? []} onChange={(v) => onChange(v.length ? v : undefined)} />;
    default:
      return <JsonInput value={value} onChange={onChange} />;
  }
}

export function AutoTextarea({ value, onChange, mono, placeholder, className, mediaFormat }: { value: string; onChange(v: string): void; mono?: boolean; placeholder?: string; className?: string; mediaFormat?: "html" }) {
  const media = useMediaInput(value, onChange, mediaFormat);
  return (
    <Textarea
      value={value}
      placeholder={placeholder}
      onChange={(e) => media.change(e.target.value)}
      onPaste={media.paste}
      onDrop={media.drop}
      className={cn("field-sizing-content min-h-16 resize-y", mono && "font-mono text-[13px]", className)}
    />
  );
}

function NumberInput({ value, onChange, placeholder, className }: { value: number | undefined; onChange(v: number | undefined): void; placeholder?: string; className?: string }) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  useEffect(() => {
    if (Number(text) !== value) setText(value === undefined ? "" : String(value));
  }, [value]);
  return (
    <Input
      className={cn("font-mono", className)}
      inputMode="decimal"
      value={text}
      placeholder={placeholder}
      onChange={(e) => {
        setText(e.target.value);
        const t = e.target.value.trim();
        if (t === "") onChange(undefined);
        else if (Number.isFinite(Number(t))) onChange(Number(t));
      }}
    />
  );
}

function JsonInput({ value, onChange }: { value: unknown; onChange(v: unknown): void }) {
  const [text, setText] = useState(() => (value === undefined ? "" : JSON.stringify(value, null, 2)));
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex flex-col gap-1">
      <CodeEditor
        lang="json"
        value={text}
        lineNumbers={false}
        minHeight={60}
        onChange={(t) => {
          setText(t);
          if (!t.trim()) {
            setError(null);
            onChange(undefined);
            return;
          }
          try {
            onChange(JSON.parse(t));
            setError(null);
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      />
      {error && <span className="text-xs text-destructive">{error}</span>}
    </div>
  );
}

function Rows<T>({ items, onChange, render, empty, add }: { items: T[]; onChange(v: T[]): void; render(item: T, set: (v: T) => void, i: number): React.ReactNode; empty: T; add: string }) {
  const { t } = useI18n();
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= items.length) return;
    const next = items.slice();
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  const remove = (i: number) => onChange(items.filter((_, k) => k !== i));
  return (
    <div className="flex flex-col gap-2">
      {items.map((it, i) => (
        <div key={i} className="group flex items-start gap-1.5">
          <div className="min-w-0 flex-1">{render(it, (v) => onChange(items.map((x, k) => (k === i ? v : x))), i)}</div>
          {/* Desktop: inline icons. Phone: one menu button, so rows stay one line tall. */}
          <div className="hidden shrink-0 gap-0.5 pt-1 opacity-40 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 sm:flex">
            <Button variant="ghost" size="icon" className="size-7" onClick={() => move(i, -1)} disabled={i === 0} aria-label={t("editor.fields.moveUp")}><ArrowUp className="size-3.5" /></Button>
            <Button variant="ghost" size="icon" className="size-7" onClick={() => move(i, 1)} disabled={i === items.length - 1} aria-label={t("editor.fields.moveDown")}><ArrowDown className="size-3.5" /></Button>
            <Button variant="ghost" size="icon" className="size-7" onClick={() => remove(i)} aria-label={t("editor.common.remove")}><Trash2 className="size-3.5" /></Button>
          </div>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-9 shrink-0 text-muted-foreground sm:hidden" aria-label={t("editor.fields.rowActionsAria")}><MoreVertical className="size-4" /></Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp />{t("editor.fields.moveUp")}</DropdownMenuItem>
              <DropdownMenuItem disabled={i === items.length - 1} onClick={() => move(i, 1)}><ArrowDown />{t("editor.fields.moveDown")}</DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onClick={() => remove(i)}><Trash2 />{t("editor.common.remove")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ))}
      <Button variant="outline" size="sm" className="h-10 self-start gap-1.5 sm:h-8" onClick={() => onChange([...items, structuredClone(empty)])}>
        <Plus className="size-4" /> {add}
      </Button>
    </div>
  );
}

function ListEditor({ value, onChange }: { value: string[]; onChange(v: string[]): void }) {
  const { t } = useI18n();
  return <Rows items={value} onChange={onChange} empty="" add={t("editor.common.add")} render={(v, set, i) => <Input value={v} onChange={(e) => set(e.target.value)} placeholder={`#${i + 1}`} />} />;
}

function ChoicesEditor({ value, onChange }: { value: { text: string; correct?: boolean; why?: string }[]; onChange(v: unknown): void }) {
  const { t } = useI18n();
  return (
    <Rows
      items={value}
      onChange={onChange}
      empty={{ text: "" }}
      add={t("editor.fields.addOption")}
      render={(o, set) => (
        <div className={cn("flex flex-col gap-1.5 rounded-md border p-2", o.correct && "border-good/50 bg-good/5")}>
          <div className="flex items-start gap-2">
            <button
              type="button"
              onClick={() => set({ ...o, correct: !o.correct || undefined })}
              className={cn("mt-1.5 flex size-5 shrink-0 items-center justify-center rounded border", o.correct ? "border-good bg-good text-background" : "border-input")}
              title={o.correct ? t("editor.fields.correctTitle") : t("editor.fields.markCorrectTitle")}
            >
              {o.correct && <Check className="size-3.5" />}
            </button>
            <LiveMarkdown className="min-w-0 flex-1 border-0 shadow-none focus-within:shadow-none" minLines={1} value={o.text} onChange={(t) => set({ ...o, text: t })} placeholder={t("editor.fields.optionTextPlaceholder")} />
          </div>
          <Input className="h-8 border-dashed text-sm" value={o.why ?? ""} onChange={(e) => set({ ...o, why: e.target.value || undefined })} placeholder={t("editor.fields.optionWhyPlaceholder")} />
        </div>
      )}
    />
  );
}

function PairsEditor({ value, onChange }: { value: PairValue[]; onChange(v: unknown): void }) {
  const { t } = useI18n();
  return (
    <Rows
      items={value}
      onChange={onChange}
      empty={["", ""] as [string, string]}
      add={t("editor.fields.addPair")}
      render={(p, set) => (
        <div className="grid gap-1.5 rounded-md border p-1.5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:border-0 sm:p-0">
          <LiveMarkdown minLines={1} value={p[0]} onChange={(v) => set([v, p[1]])} placeholder={t("editor.fields.pairLeftPlaceholder")} />
          <LiveMarkdown minLines={1} value={p[1]} onChange={(v) => set([p[0], v])} placeholder={t("editor.fields.pairRightPlaceholder")} />
        </div>
      )}
    />
  );
}

function PartsEditor({ value, onChange }: { value: PartValue[] | undefined; onChange(v: unknown): void }) {
  const { t } = useI18n();
  if (!value?.length)
    return (
      <Button variant="outline" size="sm" className="self-start gap-1.5" onClick={() => onChange([{ label: "", answer: 0 }])}>
        <Plus className="size-4" /> {t("editor.fields.makeMultiPart")}
      </Button>
    );
  return (
    <Rows
      items={value}
      onChange={(v) => onChange(v.length ? v : undefined)}
      empty={{ label: "", answer: 0 }}
      add={t("editor.fields.addPart")}
      render={(p, set) => (
        <div className="grid grid-cols-3 gap-1.5 rounded-md border p-1.5 sm:grid-cols-[1fr_7rem_5rem_5rem] sm:gap-2 sm:border-0 sm:p-0">
          <Input className="col-span-3 sm:col-span-1" value={p.label} onChange={(e) => set({ ...p, label: e.target.value })} placeholder={t("editor.fields.partLabelPlaceholder")} />
          <NumberInput value={p.answer} onChange={(v) => set({ ...p, answer: v ?? 0 })} placeholder={t("editor.fields.partAnswerPlaceholder")} />
          <Input value={p.unit ?? ""} onChange={(e) => set({ ...p, unit: e.target.value || undefined })} placeholder={t("editor.fields.partUnitPlaceholder")} />
          <NumberInput value={p.tolerance} onChange={(v) => set({ ...p, tolerance: v })} placeholder={t("editor.fields.partTolerancePlaceholder")} />
        </div>
      )}
    />
  );
}
