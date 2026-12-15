import { draftId } from "./composer.ts";

export type PasteRow = { id: string; front: string; back: string };
export type PasteSide = "front" | "back";

export function emptyRow(): PasteRow {
  return { id: draftId(), front: "", back: "" };
}

// Split only at the first tab. Keep any surplus cells intact and editable in
// the answer, including an empty third column. Don't infer punctuation.
export function clipboardRows(text: string, side: PasteSide = "front"): PasteRow[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  while (lines.length && !lines.at(-1)!.trim()) lines.pop();
  return lines.map((line) => {
    const tab = line.indexOf("\t");
    return tab < 0
      ? { ...emptyRow(), [side]: line }
      : { id: draftId(), front: line.slice(0, tab), back: line.slice(tab + 1) };
  });
}

export function blankRow(row: PasteRow) {
  return !row.front.trim() && !row.back.trim();
}

export function rowIssue(row: PasteRow) {
  if (row.front.includes("\t") || row.back.includes("\t")) return "ambiguous";
  if (blankRow(row)) return "blank";
  if (!row.front.trim()) return "front";
  if (!row.back.trim()) return "back";
  return null;
}

export type RowIssue = ReturnType<typeof rowIssue>;

export function cellTouchKey(rowId: string, side: PasteSide): string {
  return `${rowId}:${side}`;
}

/**
 * Returns the validation issue that should be visibly highlighted for a row.
 * - Trailing blank rows (`index > last`) never show issues.
 * - Extra tab columns (`"ambiguous"`) show immediately because pasting 3+ columns needs repair.
 * - Empty `"back"` / `"front"` issues only show on submit attempt or after that missing field has
 *   been blurred/touched, never prematurely while typing Front or tabbing into an untouched Back.
 * - Interior `"blank"` holes show on submit attempt or after either cell of the row was touched.
 */
export function visibleRowIssue(
  row: PasteRow,
  index: number,
  last: number,
  opts: { submitted?: boolean; touched?: ReadonlySet<string> } = {},
): RowIssue {
  if (index > last) return null;
  const issue = rowIssue(row);
  if (!issue || issue === "ambiguous" || opts.submitted) return issue;
  const touched = opts.touched;
  if (!touched) return null;
  if (issue === "front" || issue === "back") {
    return touched.has(cellTouchKey(row.id, issue)) ? issue : null;
  }
  return touched.has(cellTouchKey(row.id, "front")) || touched.has(cellTouchKey(row.id, "back")) ? issue : null;
}

export function parsedRows(rows: PasteRow[]): { pairs: PasteRow[]; invalid: boolean } {
  const end = rows.findLastIndex((row) => !blankRow(row)) + 1;
  const pairs = rows.slice(0, end).filter((row) => !rowIssue(row));
  return { pairs, invalid: pairs.length !== end };
}
