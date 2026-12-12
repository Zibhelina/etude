import { draftId } from "./composer.ts";

export type PasteRow = { id: string; front: string; back: string };

export function emptyRow(): PasteRow {
  return { id: draftId(), front: "", back: "" };
}

// Split only at the first tab. Keep any surplus cells intact and editable in
// the answer, including an empty third column. Don't infer punctuation.
export function clipboardRows(text: string, side: "front" | "back" = "front"): PasteRow[] {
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

export function parsedRows(rows: PasteRow[]): { pairs: PasteRow[]; invalid: boolean } {
  const end = rows.findLastIndex((row) => !blankRow(row)) + 1;
  const pairs = rows.slice(0, end).filter((row) => !rowIssue(row));
  return { pairs, invalid: pairs.length !== end };
}
