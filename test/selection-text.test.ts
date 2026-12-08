import { test } from "node:test";
import assert from "node:assert/strict";
import { formatQuotedMessage, splitQuotedMessage } from "../web/src/lib/selection-text.ts";

test("formatQuotedMessage: prefixes single- and multi-line excerpts cleanly", () => {
  assert.equal(
    formatQuotedMessage("so orbiting $v_0$, $v_1$, or $v_2$ needs three different jumps", "what's the problem?"),
    "> so orbiting $v_0$, $v_1$, or $v_2$ needs three different jumps\n\nwhat's the problem?",
  );
  assert.equal(
    formatQuotedMessage("line one\n\nline two", "explain"),
    "> line one\n>\n> line two\n\nexplain",
  );
  assert.equal(formatQuotedMessage("   ", "plain"), "plain");
});

test("splitQuotedMessage: extracts leading quote + body and ignores ordinary messages", () => {
  const res = splitQuotedMessage("> so orbiting $v_0$, $v_1$, or $v_2$ needs three different jumps\n\nwhat's the problem?");
  assert.deepEqual(res, {
    quote: "so orbiting $v_0$, $v_1$, or $v_2$ needs three different jumps",
    body: "what's the problem?",
  });

  const multi = splitQuotedMessage("> line one\n>\n> line two\n\nfirst\nsecond");
  assert.deepEqual(multi, {
    quote: "line one\n\nline two",
    body: "first\nsecond",
  });

  assert.equal(splitQuotedMessage("just a normal question"), null);
  assert.equal(splitQuotedMessage("> quote with no body"), null);
  assert.equal(splitQuotedMessage("> quote without blank line\nbody"), null);
});
