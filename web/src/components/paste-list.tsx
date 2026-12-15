import { useId, useLayoutEffect, useRef, useState, type ClipboardEvent, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { blankRow, cellTouchKey, clipboardRows, emptyRow, rowIssue, visibleRowIssue, type PasteRow, type PasteSide } from "@/lib/paste-list";
import "./paste-list.css";

export function PasteList({ rows, onChange, disabled, submitted = false, onActive }: {
  rows: PasteRow[];
  onChange(rows: PasteRow[]): void;
  disabled?: boolean;
  submitted?: boolean;
  onActive(index: number): void;
}) {
  const { t, fmtNumber } = useI18n();
  const prefix = useId();
  const grid = useRef<HTMLDivElement>(null);
  const pending = useRef<number | null>(null);
  const [touched, setTouched] = useState<Set<string>>(() => new Set());
  const last = rows.findLastIndex((row) => !blankRow(row));
  const focus = (i: number) => grid.current?.querySelector<HTMLTextAreaElement>(`[data-question="${i}"]`)?.focus();
  useLayoutEffect(() => {
    if (pending.current != null) focus(pending.current);
    pending.current = null;
  }, [rows]);

  function markTouched(keys: string[]) {
    setTouched((prev) => {
      if (keys.every((k) => prev.has(k))) return prev;
      const next = new Set(prev);
      for (const k of keys) next.add(k);
      return next;
    });
  }

  function append() {
    pending.current = rows.length;
    onChange([...rows, emptyRow()]);
  }

  function remove(i: number) {
    const removed = rows[i];
    const next = rows.filter((_, j) => j !== i);
    if (!next.length) next.push(emptyRow());
    if (removed) {
      setTouched((prev) => {
        const fk = cellTouchKey(removed.id, "front");
        const bk = cellTouchKey(removed.id, "back");
        if (!prev.has(fk) && !prev.has(bk)) return prev;
        const copy = new Set(prev);
        copy.delete(fk);
        copy.delete(bk);
        return copy;
      });
    }
    pending.current = Math.min(i, next.length - 1);
    onChange(next);
  }

  function tab(e: KeyboardEvent<HTMLTextAreaElement>, i: number) {
    if (e.key !== "Tab" || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.nativeEvent.isComposing) return;
    // Tab out of a fresh trailing row normally: the grid must never trap focus.
    if (i === rows.length - 1 && i > last) return;
    e.preventDefault();
    markTouched([cellTouchKey(rows[i].id, "back")]);
    if (i === rows.length - 1) append();
    else focus(i + 1);
  }

  function paste(e: ClipboardEvent<HTMLTextAreaElement>, i: number, side: PasteSide) {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\r\n]/.test(text)) return; // Normal single-cell paste at the caret.
    e.preventDefault();
    const incoming = clipboardRows(text, side);
    if (!incoming.length) return;
    // Never overwrite neighbouring cards, including those awaiting a retry.
    const replace = blankRow(rows[i]);
    const start = replace ? i : i + 1;
    if (replace) incoming[0].id = rows[i].id;
    const pastedKeys: string[] = [];
    for (const row of incoming) {
      if (rowIssue(row)) {
        pastedKeys.push(cellTouchKey(row.id, "front"), cellTouchKey(row.id, "back"));
      }
    }
    if (pastedKeys.length) markTouched(pastedKeys);
    pending.current = start;
    onChange([...rows.slice(0, start), ...incoming, ...rows.slice(i + 1)]);
  }

  return (
    <div className="paste-grid" ref={grid}>
      <p id={`${prefix}-hint`}>{t("pasteGrid.instructions")}</p>
      <div className="paste-grid-head" aria-hidden="true">
        <span>{t("pasteGrid.question")}</span><span>{t("pasteGrid.answer")}</span>
      </div>
      {rows.map((row, i) => {
        const n = fmtNumber(i + 1);
        const issue = visibleRowIssue(row, i, last, { submitted, touched });
        const error = `${prefix}-error-${i}`;
        const cell = (side: PasteSide) => {
          const front = side === "front";
          const invalid = issue === side || issue === "blank" || (issue === "ambiguous" && row[side].includes("\t"));
          return (
            <textarea
              rows={1} disabled={disabled} dir="auto" data-question={front ? i : undefined}
              aria-label={front ? t("pasteGrid.rowQuestion", { n }) : t("pasteGrid.rowAnswer", { n })}
              placeholder={front ? t("pasteGrid.question") : t("pasteGrid.answer")}
              aria-invalid={invalid || undefined}
              aria-describedby={invalid ? error : front && !i ? `${prefix}-hint` : undefined}
              value={row[side]}
              onFocus={() => onActive(i)}
              onBlur={() => markTouched([cellTouchKey(row.id, side)])}
              onPaste={(e) => paste(e, i, side)}
              onKeyDown={front ? undefined : (e) => tab(e, i)}
              onChange={(e) => {
                const next = rows.slice();
                next[i] = { ...row, [side]: e.currentTarget.value };
                onChange(next);
              }}
            />
          );
        };
        const removeLabel = t("pasteGrid.remove", { n });
        return (
          <div className="paste-grid-row" key={row.id}>
            <span aria-hidden="true">{n}</span>
            {cell("front")}{cell("back")}
            <Button type="button" variant="ghost" size="icon" disabled={disabled} aria-label={removeLabel} title={removeLabel} onClick={() => remove(i)}>
              <X aria-hidden="true" />
            </Button>
            {issue && (
              <p id={error}>
                {issue === "ambiguous" ? t("pasteGrid.ambiguous") : issue === "blank" ? t("pasteGrid.emptyRow")
                  : issue === "front" ? t("pasteGrid.missingFront") : t("pasteGrid.missingBack")}
              </p>
            )}
          </div>
        );
      })}
      <Button type="button" variant="ghost" className="mt-2 min-h-11" disabled={disabled} onClick={append}>
        <Plus aria-hidden="true" />{t("pasteGrid.add")}
      </Button>
    </div>
  );
}
