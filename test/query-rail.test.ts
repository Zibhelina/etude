import assert from "node:assert/strict";
import { sidebarChatTitle } from "../web/src/lib/chat-title.ts";
import { describe, it } from "node:test";
import {
  buildQueryRailEntries,
  extractQueryLabel,
  isPointerInQueryRailMargin,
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

  it("reveals when the pointer enters the right margin past the composer", () => {
    // Wide pane [260, 1440] with centered 608px composer [546, 1154] -> right margin is (1154, 1440].
    assert.equal(isPointerInQueryRailMargin(900, 260, 1440, 1154), false);
    assert.equal(isPointerInQueryRailMargin(1154, 260, 1440, 1154), false);
    assert.equal(isPointerInQueryRailMargin(1155, 260, 1440, 1154), true);
    assert.equal(isPointerInQueryRailMargin(1438, 260, 1440, 1154), true);
    // Outside the pane bounds never triggers.
    assert.equal(isPointerInQueryRailMargin(259, 260, 1440, 1154), false);
    assert.equal(isPointerInQueryRailMargin(1441, 260, 1440, 1154), false);

    // Narrow pane [800, 1200] where composer fills up to px-4 right gutter (1184):
    // hovering the Send button inside the composer (1160) stays hidden; gutter past 1184 reveals.
    assert.equal(isPointerInQueryRailMargin(1160, 800, 1200, 1184), false);
    assert.equal(isPointerInQueryRailMargin(1190, 800, 1200, 1184), true);

    // Fallback edge strip when no composer/content rect is available.
    assert.equal(isPointerInQueryRailMargin(1160, 800, 1200, null), false);
    assert.equal(isPointerInQueryRailMargin(1170, 800, 1200, null), true);
  });
});

it("shortens generated GitHub titles without rewriting custom titles or other links", () => {
  const url = "https://github.com/example/project/pull/123?view=files";
  assert.equal(sidebarChatTitle(url, true), "PR #123 · example/project");
  assert.equal(sidebarChatTitle(url, false), url);
  assert.equal(sidebarChatTitle("https://github.com/example/project/issues/7 More", true), "#7 · example/project More");
  const other = "https://example.test/example/project/pull/123";
  assert.equal(sidebarChatTitle(other, true), other);
});
