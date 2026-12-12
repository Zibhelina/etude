import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Schema } from "@tiptap/pm/model";
import {
  computeResizedWidth,
  IMAGE_MIN_WIDTH,
  normalizeImageAlign,
  normalizeImageWidth,
  parseMarkdownAltWidth,
  presetWidthPx,
  setMarkdownImageWidth,
} from "../web/src/editor/image-resize-math.ts";
import { isNoOpTarget, moved, trailingEmptyStart } from "../web/src/editor/note-handle-logic.ts";
import { docToHtml, docToMarkdown, markdownToDoc } from "../src/core/notes-md.ts";
import { blockList } from "../src/core/notes-edit.ts";

describe("image resize math", () => {
  it("tracks 1:1 on left/right aligned images and 2x symmetrically when centered", () => {
    const leftRight = computeResizedWidth({
      edge: "right",
      align: "left",
      startWidth: 400,
      startHeight: 300,
      dx: 60,
      dy: 0,
      columnWidth: 720,
      snap: false,
    });
    assert.equal(leftRight.width, 460);

    const centerRight = computeResizedWidth({
      edge: "right",
      align: "center",
      startWidth: 400,
      startHeight: 300,
      dx: 60,
      dy: 0,
      columnWidth: 720,
      snap: false,
    });
    assert.equal(centerRight.width, 520);

    const rightLeft = computeResizedWidth({
      edge: "left",
      align: "right",
      startWidth: 400,
      startHeight: 300,
      dx: -50,
      dy: 0,
      columnWidth: 720,
      snap: false,
    });
    assert.equal(rightLeft.width, 450);
  });

  it("scales corner drags along the dominant axis while preserving aspect ratio", () => {
    const diag = computeResizedWidth({
      edge: "corner-br",
      align: "left",
      startWidth: 400,
      startHeight: 200,
      dx: 0,
      dy: 50,
      columnWidth: 800,
      snap: false,
    });
    assert.equal(diag.width, 500);

    const bl = computeResizedWidth({
      edge: "corner-bl",
      align: "right",
      startWidth: 400,
      startHeight: 200,
      dx: -80,
      dy: 0,
      columnWidth: 800,
      snap: false,
    });
    assert.equal(bl.width, 480);
  });

  it("clamps to min width and column width, and snaps softly to preset stops and natural width", () => {
    const tiny = computeResizedWidth({
      edge: "right",
      align: "left",
      startWidth: 200,
      startHeight: 200,
      dx: -500,
      dy: 0,
      columnWidth: 720,
    });
    assert.equal(tiny.width, IMAGE_MIN_WIDTH);

    const snapped50 = computeResizedWidth({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 200,
      dx: 57, // 357 is within 6px of 360 (50% of 720)
      dy: 0,
      columnWidth: 720,
    });
    assert.equal(snapped50.width, 360);
    assert.equal(snapped50.snappedTo, "50%");

    const unsnapped = computeResizedWidth({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 200,
      dx: 57,
      dy: 0,
      columnWidth: 720,
      snap: false,
    });
    assert.equal(unsnapped.width, 357);
    assert.equal(unsnapped.snappedTo, null);

    const snappedNat = computeResizedWidth({
      edge: "right",
      align: "left",
      startWidth: 400,
      startHeight: 200,
      dx: 28, // 428 is within 6px of natural 432
      dy: 0,
      columnWidth: 720,
      naturalWidth: 432,
    });
    assert.equal(snappedNat.width, 432);
    assert.equal(snappedNat.snappedTo, "natural");
  });

  it("computes preset widths cleanly for both large and small images", () => {
    assert.equal(presetWidthPx(50, 720, 1200), 360);
    assert.equal(presetWidthPx(100, 720, 1200), null);
    assert.equal(presetWidthPx(100, 720, 320), 720);
    assert.equal(normalizeImageAlign("center"), "center");
    assert.equal(normalizeImageAlign("left"), null);
    assert.equal(normalizeImageWidth("420"), 420);
    assert.equal(normalizeImageWidth(0), null);
  });
});

describe("markdown image width syntax and round-tripping", () => {
  it("updates and clears widths on Obsidian wiki embeds and standard Markdown images", () => {
    assert.equal(setMarkdownImageWidth("![[sketch.png]]", 420), "![[sketch.png|420]]");
    assert.equal(setMarkdownImageWidth("![[sketch.png|300]]", 420), "![[sketch.png|420]]");
    assert.equal(setMarkdownImageWidth("![[sketch.png|300x200]]", 420), "![[sketch.png|420]]");
    assert.equal(setMarkdownImageWidth("![[sketch.png|Wizard|300]]", 420), "![[sketch.png|Wizard|420]]");
    assert.equal(setMarkdownImageWidth("![[sketch.png|420]]", null), "![[sketch.png]]");
    assert.equal(setMarkdownImageWidth("![[sketch.png|Wizard|420]]", null), "![[sketch.png|Wizard]]");

    assert.equal(setMarkdownImageWidth("![Wizard](wiz.jpg)", 420), "![Wizard|420](wiz.jpg)");
    assert.equal(setMarkdownImageWidth("![Wizard|300](wiz.jpg)", 420), "![Wizard|420](wiz.jpg)");
    assert.equal(setMarkdownImageWidth("![](wiz.jpg)", 420), "![|420](wiz.jpg)");
    assert.equal(setMarkdownImageWidth("![|420](wiz.jpg)", null), "![](wiz.jpg)");
    assert.equal(setMarkdownImageWidth('![Wizard|300](wiz.jpg "ref")', 500), '![Wizard|500](wiz.jpg "ref")');

    assert.deepEqual(parseMarkdownAltWidth("Wizard|420"), { alt: "Wizard", width: 420 });
    assert.deepEqual(parseMarkdownAltWidth("|320x200"), { alt: "", width: 320 });
    assert.deepEqual(parseMarkdownAltWidth("plain alt"), { alt: "plain alt", width: null });
  });

  it("preserves image width across markdownToDoc, docToMarkdown, docToHtml, and blockList exactness", () => {
    const doc = markdownToDoc("![Wizard|420](https://example.com/wiz.jpg)\n\n![[ref.png|300]]", {
      media: (t) => `/media/files/${t}`,
    });
    assert.equal(doc.content?.length, 2);
    assert.deepEqual(doc.content?.[0], {
      type: "image",
      attrs: { src: "https://example.com/wiz.jpg", alt: "Wizard", width: 420 },
    });
    assert.deepEqual(doc.content?.[1], {
      type: "image",
      attrs: { src: "/media/files/ref.png", alt: "ref.png", width: 300 },
    });

    const md = docToMarkdown(doc);
    assert.equal(md.trim(), "![Wizard|420](https://example.com/wiz.jpg)\n\n![ref.png|300](/media/files/ref.png)");

    const alignedDoc = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: "https://example.com/wiz.jpg", alt: "Wizard", width: 420 } },
        { type: "image", attrs: { src: "https://example.com/wiz.jpg", alt: "Wizard", width: 420, align: "center" } },
      ],
    };
    const html = docToHtml(alignedDoc, "Design");
    assert.match(html, /width="420"/);
    assert.match(html, /text-align:center/);

    const list = blockList(alignedDoc);
    assert.equal(list[0].exact, true);
    assert.equal(list[1].exact, false);
  });
});

describe("image and column drag-drop logic", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "text*" },
      text: { group: "inline" },
      image: { group: "block", atom: true, attrs: { alt: { default: "" } } },
      column: { content: "block+" },
      columns: { group: "block", content: "column{2,4}" },
    },
  });
  const p = (txt?: string) => schema.nodes.paragraph.create(null, txt ? schema.text(txt) : null);
  const img = (alt: string) => schema.nodes.image.create({ alt });
  const col = (...kids: ReturnType<typeof p>[]) => schema.nodes.column.create(null, kids);
  const cols = (...cs: ReturnType<typeof col>[]) => schema.nodes.columns.create(null, cs);

  it("detects trailing empty paragraphs without collapsing non-empty ends", () => {
    const withTrailing = schema.nodes.doc.create(null, [p(), cols(col(img("L")), col(img("R"))), p(), p()]);
    // p() size 2, cols size 8 -> trailing empty paragraphs start at pos 10
    assert.equal(trailingEmptyStart(withTrailing), 10);

    const nonEmptyEnd = schema.nodes.doc.create(null, [cols(col(img("L")), col(img("R"))), p("caption")]);
    assert.equal(trailingEmptyStart(nonEmptyEnd), null);

    const allEmpty = schema.nodes.doc.create(null, [p(), p()]);
    assert.equal(trailingEmptyStart(allEmpty), 2);
  });

  it("flags self and adjacent no-op drop targets while allowing real column moves", () => {
    const doc = schema.nodes.doc.create(null, [p(), cols(col(img("L")), col(img("R"))), p()]);
    // Positions: p=0..2, cols=2..10, col0=3..6, imgL=4..5, col1=6..9, imgR=7..8, p2=10..12
    const leftImg = { pos: 4, node: doc.nodeAt(4)!, kind: "block" as const };
    const rightImg = { pos: 7, node: doc.nodeAt(7)!, kind: "block" as const };

    // Dropping on itself (before/after) is a no-op
    assert.equal(isNoOpTarget(doc, leftImg, { kind: "between", pos: 4 }), true);
    assert.equal(isNoOpTarget(doc, leftImg, { kind: "between", pos: 5 }), true);
    // Dropping sole-child col0 on col0 or immediately left of col1 is a no-op
    assert.equal(isNoOpTarget(doc, leftImg, { kind: "sideCol", pos: 3, side: "left" }), true);
    assert.equal(isNoOpTarget(doc, leftImg, { kind: "sideCol", pos: 6, side: "left" }), true);
    // Symmetric: dropping sole-child col1 immediately right of col0 is a no-op
    assert.equal(isNoOpTarget(doc, rightImg, { kind: "sideCol", pos: 3, side: "right" }), true);

    // Real moves are allowed
    assert.equal(isNoOpTarget(doc, leftImg, { kind: "sideCol", pos: 6, side: "right" }), false);
    assert.equal(isNoOpTarget(doc, leftImg, { kind: "between", pos: 10 }), false);
    assert.equal(isNoOpTarget(doc, rightImg, { kind: "sideCol", pos: 3, side: "left" }), false);
  });

  it("rebuilds documents cleanly for unwrapping, swapping, and duplicate image nodes", () => {
    const doc = schema.nodes.doc.create(null, [p(), cols(col(img("L")), col(img("R"))), p()]);
    const leftImg = { pos: 4, node: doc.nodeAt(4)!, kind: "block" as const };

    // Drop left image below the columns row (at pos 10, before trailing empty p) -> unwraps columns
    const below = moved(doc, schema, leftImg, { kind: "between", pos: 10 });
    assert.ok(below);
    assert.deepEqual(
      below.map((n) => (n.type.name === "image" ? n.attrs.alt : n.type.name)),
      ["paragraph", "R", "L", "paragraph"],
    );

    // Swap left image to right of col1 -> [R | L]
    const swapped = moved(doc, schema, leftImg, { kind: "sideCol", pos: 6, side: "right" });
    assert.ok(swapped);
    const row = swapped[1];
    assert.equal(row.type.name, "columns");
    assert.equal(row.child(0).firstChild?.attrs.alt, "R");
    assert.equal(row.child(1).firstChild?.attrs.alt, "L");

    // Duplicate shared leaf node reference still moves cleanly
    const shared = img("DUP");
    const dupDoc = schema.nodes.doc.create(null, [shared, shared]);
    const movedDup = moved(dupDoc, schema, { pos: 0, node: shared, kind: "block" }, { kind: "sideBlock", pos: 1, side: "right" });
    assert.ok(movedDup);
    assert.equal(movedDup.length, 1);
    assert.equal(movedDup[0].type.name, "columns");

    // Multi-block column drag into a full 4-column row must be rejected instead of creating 5 columns
    const fullRow = schema.nodes.doc.create(null, [
      cols(col(img("A"), img("B")), col(img("C")), col(img("D")), col(img("E"))),
    ]);
    // Positions: cols=0..15, col0=1..5 (imgA=2, imgB=3), col1=5..8, col2=8..11, col3=11..14
    const multiBlock = { pos: 2, node: fullRow.nodeAt(2)!, kind: "block" as const };
    assert.equal(moved(fullRow, schema, multiBlock, { kind: "sideCol", pos: 8, side: "left" }), null);

    // Reordering a sole-child column inside a 4-column row still works cleanly (stays at 4 columns)
    const soloBlock = { pos: 6, node: fullRow.nodeAt(6)!, kind: "block" as const };
    const reordered = moved(fullRow, schema, soloBlock, { kind: "sideCol", pos: 11, side: "right" });
    assert.ok(reordered);
    assert.equal(reordered[0].type.name, "columns");
    assert.equal(reordered[0].childCount, 4);
  });
});
