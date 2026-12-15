import assert from "node:assert/strict";
import test from "node:test";
import { cellTouchKey, clipboardRows, emptyRow, parsedRows, rowIssue, visibleRowIssue } from "../web/src/lib/paste-list.ts";

test("spreadsheet and Quizlet TSV accept mixed line endings and preserve punctuation and Markdown", () => {
  const rows = clipboardRows("¿Qué?\t**What?**\r\n2,500\t2.500\r明日\ttomorrow\n\t\n   ");
  assert.equal(rows.length, 3);
  assert.equal(rows[0].front, "¿Qué?");
  assert.equal(rows[0].back, "**What?**");
  assert.equal(rows[1].front, "2,500");
  assert.equal(rows[2].back, "tomorrow");
  assert.deepEqual(parsedRows([...rows, emptyRow(), emptyRow()]), { pairs: rows, invalid: false });
});

test("blank lists are inert; interior holes and one-sided rows block submission", () => {
  assert.deepEqual(parsedRows([emptyRow()]), { pairs: [], invalid: false });
  assert.deepEqual(clipboardRows("\r\n \t\r"), []);
  const rows = clipboardRows("\none\t1\n\n , : - ; \n \ttwo\nthree\t   \nend\t4");
  assert.deepEqual(rows.map(rowIssue), ["blank", null, "blank", "back", "front", "back", null]);
  assert.deepEqual(parsedRows(rows), { pairs: [rows[1], rows[6]], invalid: true });
  assert.equal(clipboardRows("uno\ndos", "back")[1].back, "dos");
});

test("extra columns remain editable, even if empty; correction retains the row's identity", () => {
  const rows = clipboardRows("a\tb\tc\nd\te\t\n\t\tanswer");
  assert.deepEqual(rows.map(rowIssue), ["ambiguous", "ambiguous", "ambiguous"]);
  assert.equal(rows[0].back, "b\tc");
  assert.deepEqual(parsedRows(rows), { pairs: [], invalid: true });
  const fixed = { ...rows[0], back: "b and c" };
  assert.deepEqual(parsedRows([fixed]), { pairs: [fixed], invalid: false });
  assert.equal(fixed.id, rows[0].id);
});

test("identical terms have distinct persistent draft IDs across validation, edits and retries", () => {
  const rows = clipboardRows("word\tmeaning\n".repeat(10));
  const ids = new Set(rows.map((r: { id: string }) => r.id));
  assert.equal(ids.size, 10);
  assert.ok(!ids.has(emptyRow().id));
  const remaining = parsedRows(rows).pairs.slice(6);
  remaining[0] = { ...remaining[0], front: "edited" };
  assert.equal(parsedRows(remaining).pairs[0].id, rows[6].id);
});

test("paste-list validation suppresses empty-Back errors until Back is blurred or submitted", () => {
  const row = { ...emptyRow(), front: "Capital of France", back: "" };
  const touched = new Set<string>();

  // Typing Front without touching Back must not flash "Add an answer".
  assert.equal(visibleRowIssue(row, 0, 0, { touched }), null);

  // Tabbing out of Front into an untouched Back blurs Front only — still no error!
  touched.add(cellTouchKey(row.id, "front"));
  assert.equal(visibleRowIssue(row, 0, 0, { touched }), null);

  // Blurring empty Back (e.g. tabbing past without typing an answer) reveals the error.
  touched.add(cellTouchKey(row.id, "back"));
  assert.equal(visibleRowIssue(row, 0, 0, { touched }), "back");

  // Submit attempt reveals untouched missing Back, missing Front, and interior blank holes immediately,
  // while leaving trailing blank rows clean.
  const backOnly = { ...emptyRow(), front: "", back: "Paris" };
  const hole = emptyRow();
  const tail = emptyRow();
  assert.equal(visibleRowIssue(backOnly, 0, 1, { touched: new Set([cellTouchKey(backOnly.id, "back")]) }), null);
  assert.equal(visibleRowIssue(backOnly, 0, 1, { submitted: true }), "front");
  assert.equal(visibleRowIssue(row, 0, 0, { submitted: true }), "back");
  assert.equal(visibleRowIssue(hole, 0, 1, { touched: new Set() }), null);
  assert.equal(visibleRowIssue(hole, 0, 1, { submitted: true }), "blank");
  assert.equal(visibleRowIssue(tail, 2, 1, { submitted: true }), null);

  // Extra tab columns ("ambiguous") always surface immediately even before blur/submit.
  const extra = { ...emptyRow(), front: "a", back: "b\tc" };
  assert.equal(visibleRowIssue(extra, 0, 0, { touched: new Set() }), "ambiguous");
});
