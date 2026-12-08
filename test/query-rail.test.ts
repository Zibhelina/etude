import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildQueryRailEntries,
  extractQueryLabel,
  pickActiveQueryIndex,
} from "../web/src/components/agent/query-rail-model.ts";

describe("query-rail-model", () => {
  it("normalizes whitespace and truncates long labels cleanly", () => {
    assert.equal(extractQueryLabel("  first line\n\n  second   line  ", undefined), "first line second line");
    const long = "word ".repeat(40);
    const label = extractQueryLabel(long, undefined);
    assert.ok(label.endsWith("…"));
    assert.ok(label.length <= 112);
  });

  it("falls back cleanly for attachment-only messages", () => {
    assert.equal(extractQueryLabel("", [{ name: "lecture-slide.png", mime: "image/png" }]), "lecture-slide.png");
    assert.equal(extractQueryLabel("   ", [{ mime: "image/jpeg" }]), "Image attachment");
    assert.equal(extractQueryLabel("", [{ mime: "application/pdf" }]), "1 attachment");
    assert.equal(extractQueryLabel("", [{ name: "a.png" }, { name: "b.png" }]), "2 attachments");
    assert.equal(extractQueryLabel("", []), "Message");
  });

  it("filters only user queries, deduplicates live user, and preserves order", () => {
    const entries = buildQueryRailEntries(
      [
        { id: 1, role: "user", created: "2026-12-07T10:00:00Z", content: { text: "First question" } },
        { id: 2, role: "assistant", content: { text: "Answer 1" } },
        { id: 3, role: "user", created: "2026-12-07T10:05:00Z", content: { text: "Second question" } },
      ],
      { id: 3, role: "user", content: { text: "Second question" } },
    );
    assert.equal(entries.length, 2);
    assert.deepEqual(entries.map((e) => [e.id, e.index, e.label]), [
      ["1", 0, "First question"],
      ["3", 1, "Second question"],
    ]);

    const withLive = buildQueryRailEntries(
      [{ id: 1, role: "user", content: { text: "First" } }],
      { id: -1, role: "user", content: { text: "Streaming now" } },
    );
    assert.equal(withLive.length, 2);
    assert.equal(withLive[1].label, "Streaming now");
  });

  it("tracks active query index across top, middle, and bottom scroll positions", () => {
    const tops = [12, 420, 980, 1600];
    const vh = 500;
    const sh = 2400;

    assert.equal(pickActiveQueryIndex([], 0, vh, sh), -1);
    assert.equal(pickActiveQueryIndex([12], 0, vh, sh), 0);
    assert.equal(pickActiveQueryIndex(tops, 0, vh, sh), 0);
    assert.equal(pickActiveQueryIndex(tops, 300, vh, sh), 1);
    assert.equal(pickActiveQueryIndex(tops, 860, vh, sh), 2);
    assert.equal(pickActiveQueryIndex(tops, 1450, vh, sh), 3);
    // At bottom of scroll, always highlights the newest query even if the last reply is huge.
    assert.equal(pickActiveQueryIndex([10, 80], 1890, vh, sh), 1);
  });
});
