import { useRef, useState, type KeyboardEvent } from "react";
import { Pencil } from "lucide-react";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { isComputed } from "../../../../src/core/database.ts";
import { dt, findOption, useDb, type CellValue, type DatabaseProperty } from "./shared";
import { type CellProps, type FieldProps, Value } from "./cell/value";
import { Choices } from "./cell/choices-field";
import { PersonField } from "./cell/person-field";
import { VerificationField } from "./cell/verification-field";
import { DateField } from "./cell/date-field";
import { FilesField } from "./cell/file-picker";

export { isSafeFormulaHref, FormulaRichView, PersonChip, Pill, Media } from "./cell/rich-value";
export { dateValue, DateText } from "./cell/date-value";
export { rowUrl, copyLink, subitemAncestors } from "./cell/relation-index";
export { Value } from "./cell/value";
export { FilePicker } from "./cell/file-picker";

export function Field(props: FieldProps) {
  const { p, change, close } = props;
  if (p.options || p.type === "relation") return <Choices {...props} />;
  if (p.type === "person") return <PersonField {...props} />;
  if (p.type === "verification") return <VerificationField {...props} />;
  if (p.type === "date") return <DateField {...props} />;
  if (p.type === "files") return <FilesField {...props} />;
  if (p.type === "checkbox") {
    return (
      <>
        {[true, false].map((b) => (
          <button
            type="button"
            key={String(b)}
            className="db-action"
            onClick={() => {
              change(b);
              close();
            }}
          >
            {dt(b ? "is_checked" : "is_unchecked")}
          </button>
        ))}
      </>
    );
  }
  return <TextInput {...props} />;
}

/** Reads a typed number, held to the property's limits. Undefined means the text is not a number. */
export function parseNumber(p: DatabaseProperty, text: string): number | null | undefined {
  if (!text.trim()) return null;
  let n = Number(text);
  if (!Number.isFinite(n)) return undefined;
  if (p.numberMin !== undefined && n < p.numberMin) n = p.numberMin;
  if (p.numberMax !== undefined && n > p.numberMax) n = p.numberMax;
  return n;
}

export function TextInput({ p, value, change, close, tab }: FieldProps & { tab?: (back: boolean) => void }) {
  const [text, setText] = useState(String(value ?? ""));
  const finished = useRef(false);
  const commit = (accept = true) => {
    if (finished.current) return;
    finished.current = true;
    if (accept && text !== String(value ?? "")) {
      if (p.type === "number") {
        const n = parseNumber(p, text);
        if (n !== undefined) change(n);
      } else {
        change(text);
      }
    }
    close();
  };
  const key = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" || e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      commit(e.key !== "Escape");
      if (e.key === "Tab") tab?.(e.shiftKey);
    }
  };
  const common = { autoFocus: true, value: text, "aria-label": p.name, onKeyDown: key, onBlur: () => commit() };
  return p.type === "text" ? (
    <textarea {...common} rows={2} onChange={(e) => setText(e.target.value)} />
  ) : (
    <input
      {...common}
      type={p.type === "number" ? "number" : "text"}
      step="any"
      min={p.type === "number" ? p.numberMin : undefined}
      max={p.type === "number" ? p.numberMax : undefined}
      onChange={(e) => setText(e.target.value)}
    />
  );
}

export function Cell({
  p,
  row,
  change,
  empty,
  editing,
  onEditing,
}: CellProps & { change?: (v: CellValue) => void; empty?: boolean; editing?: boolean; onEditing?: (on: boolean) => void }) {
  const { readonly, setCell } = useDb("cells");
  const [local, setLocal] = useState(false);
  const active = editing ?? local;
  const toggle = onEditing ?? setLocal;
  const value = row.props[p.id];
  const apply = change ?? ((v: CellValue) => setCell(row, p, v));
  const visual = <Value p={p} row={row} />;

  if (p.type === "button") return <span className="db-value">{visual}</span>;
  if (isComputed(p.type) || readonly) return <span className="db-value">{visual}</span>;

  if (p.type === "checkbox") {
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={!!value}
        aria-label={p.name}
        className="db-value"
        onClick={(e) => {
          e.stopPropagation();
          apply(!value);
        }}
      >
        {visual}
      </button>
    );
  }

  if (p.type === "status" && p.statusShowAs === "checkbox") {
    const opt = findOption(p, value);
    const group = opt?.group ?? "todo";
    const completeOpt = p.options?.find((o) => o.group === "complete");
    const defaultNonComplete = p.defaultOptionId && p.options?.find((o) => o.id === p.defaultOptionId && o.group !== "complete");
    const todoOpt = defaultNonComplete || p.options?.find((o) => o.group === "todo") || p.options?.[0];
    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={group === "complete" ? true : group === "in_progress" ? "mixed" : false}
        aria-label={p.name}
        title={opt?.name ?? p.name}
        className="db-value"
        onClick={(e) => {
          e.stopPropagation();
          if (group === "complete") apply(todoOpt?.id ?? null);
          else apply(completeOpt?.id ?? todoOpt?.id ?? null);
        }}
      >
        {visual}
      </button>
    );
  }

  const isEmptyValue =
    p.type === "verification"
      ? false
      : value == null || value === "" || (Array.isArray(value) && !value.length);

  return (
    <Popover open={active} onOpenChange={toggle}>
      <PopoverTrigger asChild>
        <div
          tabIndex={0}
          role="button"
          aria-label={p.name}
          className="db-value"
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              toggle(true);
            }
          }}
        >
          {empty && isEmptyValue ? <span className="db-muted">{dt("empty")}</span> : visual}
          {["url", "phone", "email", "files", "relation"].includes(p.type) && <Pencil className="db-hover" size={13} />}
        </div>
      </PopoverTrigger>
      <ToolPopover
        align="start"
        collisionPadding={10}
        sideOffset={6}
        className="db-ui db-pop"
        onKeyDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <Field
          p={p}
          value={value}
          change={apply}
          close={() => toggle(false)}
          row={row}
          useVerifyAction={!change}
        />
      </ToolPopover>
    </Popover>
  );
}
