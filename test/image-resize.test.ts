import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Schema } from "@tiptap/pm/model";
import {
  columnWeightsFromWidths,
  computeColumnResize,
  computeCropPan,
  computeDividerResize,
  computeImageResize,
  computeResizedWidth,
  IMAGE_MIN_HEIGHT,
  IMAGE_MIN_WIDTH,
  normalizeColumnWidth,
  normalizeImageAlign,
  normalizeImageCropPos,
  normalizeImageHeight,
  normalizeImageWidth,
  normalizeRowColumnWeights,
  parseMarkdownAltSize,
  parseMarkdownAltWidth,
  presetWidthPx,
  setMarkdownImageSize,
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
    assert.equal(normalizeImageHeight("260"), 260);
    assert.equal(normalizeImageHeight(-10), null);
    assert.equal(normalizeColumnWidth("1.5"), 1.5);
    assert.equal(normalizeColumnWidth(0.01), null);
  });

  it("supports unlocked width/height cropping without Shift and aspect-locked scaling with Shift", () => {
    // Side drag without Shift: width changes, height stays fixed (cropped)
    const freeSide = computeImageResize({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 400,
      dx: 120,
      dy: 0,
      columnWidth: 720,
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: false,
      snap: false,
    });
    assert.equal(freeSide.width, 420);
    assert.equal(freeSide.height, 400);
    assert.equal(freeSide.persistHeight, 400);
    assert.equal(freeSide.cropped, true);

    // Side drag with Shift: aspect ratio locked, stays uncropped
    const lockedSide = computeImageResize({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 400,
      dx: 120,
      dy: 0,
      columnWidth: 720,
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: true,
      snap: false,
    });
    assert.equal(lockedSide.width, 420);
    assert.equal(lockedSide.height, 560);
    assert.equal(lockedSide.persistHeight, null);
    assert.equal(lockedSide.cropped, false);

    // Bottom drag without Shift: height changes, width stays fixed, snaps to sibling height
    const freeBottom = computeImageResize({
      edge: "bottom",
      align: "left",
      startWidth: 314,
      startHeight: 420,
      dx: 0,
      dy: -162, // 258 is within 6px of sibling 260
      columnWidth: 314,
      naturalWidth: 900,
      naturalHeight: 1200,
      siblingHeights: [260],
      lockAspect: false,
      snap: true,
    });
    assert.equal(freeBottom.width, 314);
    assert.equal(freeBottom.height, 260);
    assert.equal(freeBottom.persistHeight, 260);
    assert.equal(freeBottom.snappedTo, "match");

    // Dragging bottom back near natural uncropped height snaps and clears crop
    const uncroppedSnap = computeImageResize({
      edge: "bottom",
      align: "left",
      startWidth: 300,
      startHeight: 200,
      hadCustomHeight: true,
      dx: 0,
      dy: 197, // 397 is within 6px of natural height 400 for width 300 (3:4 image)
      columnWidth: 720,
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: false,
      snap: true,
    });
    assert.equal(uncroppedSnap.height, 400);
    assert.equal(uncroppedSnap.persistHeight, null);
    assert.equal(uncroppedSnap.cropped, false);

    // Corner drag without Shift: independent W and H crop
    const freeCorner = computeImageResize({
      edge: "corner-br",
      align: "left",
      startWidth: 300,
      startHeight: 400,
      dx: 100,
      dy: -150,
      columnWidth: 720,
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: false,
      snap: false,
    });
    assert.equal(freeCorner.width, 400);
    assert.equal(freeCorner.height, 250);
    assert.equal(freeCorner.persistHeight, 250);
    assert.equal(freeCorner.cropped, true);

    // Bottom-left corner on col[1] (align="left"): shifts left divider 1:1 and moves bottom edge 1:1 while right edge stays fixed
    const bottomLeftCol1 = computeImageResize({
      edge: "corner-bl",
      align: "left",
      startWidth: 200,
      startHeight: 300,
      dx: -50,
      dy: 40,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [114, 200] },
      lockAspect: false,
      snap: false,
    });
    assert.equal(bottomLeftCol1.width, 250);
    assert.equal(bottomLeftCol1.height, 340);
    assert.deepEqual(bottomLeftCol1.columnWidths, [264, 364]);
    assert.equal(bottomLeftCol1.columnWidths![0] + bottomLeftCol1.width, 514);

    // Bottom drag with Shift: scales width proportionally with height
    const lockedBottom = computeImageResize({
      edge: "bottom",
      align: "left",
      startWidth: 300,
      startHeight: 400,
      dx: 0,
      dy: -100,
      columnWidth: 720,
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: true,
      snap: false,
    });
    assert.equal(lockedBottom.height, 300);
    assert.equal(lockedBottom.width, 225);
    assert.equal(lockedBottom.persistHeight, null);

    // Minimum height floor on free crop
    const minBottom = computeImageResize({
      edge: "bottom",
      align: "left",
      startWidth: 300,
      startHeight: 200,
      dx: 0,
      dy: -500,
      columnWidth: 720,
      lockAspect: false,
      snap: false,
    });
    assert.equal(minBottom.height, IMAGE_MIN_HEIGHT);
  });

  it("grows into neighbor column available space, shrinks sibling columns, and restores on shrink", () => {
    // Two-column layout scenario: left col 314px (narrow 114px), right col 314px (full 314px).
    // Dragging the right image's left handle leftward absorbs empty space and snaps flush at 514px.
    const flush = computeImageResize({
      edge: "left",
      align: "left",
      startWidth: 314,
      startHeight: 420,
      dx: -198, // 512 is within 6px of 514 flush point (314 + (314 - 114))
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [114, 314] },
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: false,
      snap: true,
    });
    assert.equal(flush.width, 514);
    assert.equal(flush.snappedTo, "fit");
    assert.deepEqual(flush.columnWidths, [114, 514]);

    // Dragging even further shrinks left column down to 80px minimum
    const maxGrow = computeImageResize({
      edge: "left",
      align: "left",
      startWidth: 314,
      startHeight: 420,
      dx: -400,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [114, 314] },
      naturalWidth: 900,
      naturalHeight: 1200,
      lockAspect: true,
      snap: false,
    });
    assert.equal(maxGrow.width, 548);
    assert.deepEqual(maxGrow.columnWidths, [80, 548]);

    // Shrinking an expanded column returns space to its compressed neighbor back to equal share
    const shrinkBack = computeColumnResize({
      colWidths: [114, 514],
      colIndex: 1,
      targetWidth: 220,
      direction: "left",
    });
    assert.equal(shrinkBack.changed, true);
    assert.deepEqual(shrinkBack.colWidths, [314, 314]);
    assert.equal(shrinkBack.imageWidth, 220);

    // 3-column borrow stays strictly on the drag side so dragging right never pulls the left column
    const threeColMid = computeColumnResize({
      colWidths: [200, 200, 200],
      colIndex: 1,
      targetWidth: 380,
      direction: "right",
    });
    assert.deepEqual(threeColMid.colWidths, [200, 320, 80]);
    assert.equal(threeColMid.imageWidth, 320);

    // Dragging col 0 rightward can still borrow across multiple same-side columns (col 1 then col 2)
    const threeColFirst = computeColumnResize({
      colWidths: [200, 200, 200],
      colIndex: 0,
      targetWidth: 500,
      direction: "right",
    });
    assert.deepEqual(threeColFirst.colWidths, [440, 80, 80]);

    // Left handle of a left-aligned image in col 1 (even narrower than its column!) tracks the left divider 1:1
    // in BOTH directions while keeping the right edge completely stationary.
    const leftGrowNarrow = computeImageResize({
      edge: "left",
      align: "left",
      startWidth: 200,
      startHeight: 400,
      dx: -60,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [114, 200] },
      lockAspect: false,
      snap: false,
    });
    assert.equal(leftGrowNarrow.width, 260);
    assert.deepEqual(leftGrowNarrow.columnWidths, [254, 374]);
    // Right edge screen X invariant: col0 + width stayed 314 + 200 = 514 === 254 + 260
    assert.equal(leftGrowNarrow.columnWidths![0] + leftGrowNarrow.width, 514);

    const leftShrinkNarrow = computeImageResize({
      edge: "left",
      align: "left",
      startWidth: 200,
      startHeight: 400,
      dx: 60,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [114, 200] },
      lockAspect: false,
      snap: false,
    });
    assert.equal(leftShrinkNarrow.width, 140);
    assert.deepEqual(leftShrinkNarrow.columnWidths, [374, 254]);
    assert.equal(leftShrinkNarrow.columnWidths![0] + leftShrinkNarrow.width, 514);

    // Dragging left handle right on an equal-width full-column image shrinks from the LEFT divider, not the right edge
    const leftShrinkEqual = computeImageResize({
      edge: "left",
      align: "left",
      startWidth: 314,
      startHeight: 400,
      dx: 60,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [114, 314] },
      lockAspect: false,
      snap: false,
    });
    assert.equal(leftShrinkEqual.width, 254);
    assert.deepEqual(leftShrinkEqual.columnWidths, [374, 254]);

    // Dragging right handle of rightmost col[1] NEVER steals from or returns space to col[0]
    const rightHandleShrinkExpanded = computeImageResize({
      edge: "right",
      align: "left",
      startWidth: 514,
      startHeight: 400,
      dx: -100,
      dy: 0,
      columnWidth: 514,
      rowColumns: { widths: [114, 514], index: 1, contentWidths: [114, 514] },
      lockAspect: false,
      snap: false,
    });
    assert.equal(rightHandleShrinkExpanded.width, 414);
    assert.equal(rightHandleShrinkExpanded.columnWidths, null);

    // Right handle of a right-aligned image in col 0 mirrors divider tracking with left edge pinned
    const rightAlignDivider = computeImageResize({
      edge: "right",
      align: "right",
      startWidth: 200,
      startHeight: 300,
      dx: 50,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 0, contentWidths: [200, 200] },
      lockAspect: false,
      snap: false,
    });
    assert.equal(rightAlignDivider.width, 250);
    assert.deepEqual(rightAlignDivider.columnWidths, [364, 264]);

    // Pinned edge against page margin cannot move the opposite edge
    const pinnedStandalone = computeImageResize({
      edge: "left",
      align: "left",
      startWidth: 300,
      startHeight: 200,
      dx: -80,
      dy: 0,
      columnWidth: 720,
      lockAspect: false,
      snap: false,
    });
    assert.equal(pinnedStandalone.width, 300);
    assert.equal(pinnedStandalone.columnWidths, null);

    // Divider resize snaps cleanly to equal split and normalizes weights (even 2px off-equal stays non-null)
    const divSnap = computeDividerResize([200, 400], 0, 97, true);
    assert.deepEqual(divSnap, [300, 300]);
    assert.deepEqual(columnWeightsFromWidths([300, 300]), [null, null]);
    assert.notDeepEqual(columnWeightsFromWidths([312, 316]), [null, null]);
    assert.deepEqual(columnWeightsFromWidths([150, 450]), [0.5, 1.5]);
    assert.deepEqual(normalizeRowColumnWeights([0.5, 1.0]), [0.6667, 1.3333]);
  });

  it("pans cropped images 1:1 with cursor drag, clamps to edges, and soft-snaps to center", () => {
    // 720x960 image in 514x259 frame -> scale=514/720, renderedH=685.33, slackY=426.33
    const down = computeCropPan({
      startX: 50,
      startY: 50,
      dx: 40,
      dy: 100, // drag down 100px -> reveals upper part of image (smaller cropY)
      frameWidth: 514,
      frameHeight: 259,
      naturalWidth: 720,
      naturalHeight: 960,
      snap: false,
    });
    assert.equal(down.canPanX, false);
    assert.equal(down.canPanY, true);
    assert.equal(down.cropX, 50);
    assert.equal(down.persistX, null);
    assert.ok(Math.abs(down.cropY - 26.5) < 0.2, `Expected ~26.5%, got ${down.cropY}`);
    assert.equal(down.persistY, down.cropY);

    // Clamps cleanly to 0% at top edge and 100% at bottom edge (0 must persist, not turn null)
    const topEdge = computeCropPan({
      startX: 50,
      startY: 50,
      dx: 0,
      dy: 500,
      frameWidth: 514,
      frameHeight: 259,
      naturalWidth: 720,
      naturalHeight: 960,
      snap: false,
    });
    assert.equal(topEdge.cropY, 0);
    assert.equal(topEdge.persistY, 0);

    // Soft-snaps back to center 50% (clearing persistY to null) when within 4px
    const centerSnap = computeCropPan({
      startX: 50,
      startY: 40,
      dx: 0,
      dy: -40, // ~2.6px away from exact center
      frameWidth: 514,
      frameHeight: 259,
      naturalWidth: 720,
      naturalHeight: 960,
      snap: true,
    });
    assert.equal(centerSnap.cropY, 50);
    assert.equal(centerSnap.persistY, null);
    assert.equal(normalizeImageCropPos(0), 0);
    assert.equal(normalizeImageCropPos(50), null);
    assert.equal(normalizeImageCropPos(120), null);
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

    assert.equal(setMarkdownImageSize("![Wizard](wiz.jpg)", 420, 260), "![Wizard|420x260](wiz.jpg)");
    assert.equal(setMarkdownImageSize("![Wizard|420x260](wiz.jpg)", null, 260), "![Wizard|x260](wiz.jpg)");
    assert.equal(setMarkdownImageSize("![[sketch.png|300]]", 420, 260), "![[sketch.png|420x260]]");
    assert.equal(setMarkdownImageSize("![[sketch.png|420x260]]", null, null), "![[sketch.png]]");

    assert.deepEqual(parseMarkdownAltWidth("Wizard|420"), { alt: "Wizard", width: 420 });
    assert.deepEqual(parseMarkdownAltWidth("|320x200"), { alt: "", width: 320 });
    assert.deepEqual(parseMarkdownAltWidth("plain alt"), { alt: "plain alt", width: null });
    assert.deepEqual(parseMarkdownAltSize("Wizard|420x260"), { alt: "Wizard", width: 420, height: 260 });
    assert.deepEqual(parseMarkdownAltSize("|x260"), { alt: "", width: null, height: 260 });
  });

  it("preserves image width, height, and column weights across markdownToDoc, docToMarkdown, docToHtml, and blockList exactness", () => {
    const doc = markdownToDoc("![Wizard|420x260](https://example.com/wiz.jpg)\n\n![[ref.png|300]]", {
      media: (t) => `/media/files/${t}`,
    });
    assert.equal(doc.content?.length, 2);
    assert.deepEqual(doc.content?.[0], {
      type: "image",
      attrs: { src: "https://example.com/wiz.jpg", alt: "Wizard", width: 420, height: 260 },
    });
    assert.deepEqual(doc.content?.[1], {
      type: "image",
      attrs: { src: "/media/files/ref.png", alt: "ref.png", width: 300 },
    });

    const md = docToMarkdown(doc);
    assert.equal(md.trim(), "![Wizard|420x260](https://example.com/wiz.jpg)\n\n![ref.png|300](/media/files/ref.png)");

    const alignedDoc = {
      type: "doc",
      content: [
        { type: "image", attrs: { src: "https://example.com/wiz.jpg", alt: "Wizard", width: 420, height: 260, cropY: 18.5 } },
        { type: "image", attrs: { src: "https://example.com/wiz.jpg", alt: "Wizard", width: 420, align: "center" } },
        {
          type: "columns",
          content: [
            { type: "column", attrs: { width: 0.5 }, content: [{ type: "paragraph" }] },
            { type: "column", attrs: { width: 1.5 }, content: [{ type: "paragraph" }] },
          ],
        },
      ],
    };
    const html = docToHtml(alignedDoc, "Design");
    assert.match(html, /width="420" height="260"/);
    assert.match(html, /object-fit:cover;object-position:50% 18\.5%/);
    assert.match(html, /text-align:center/);
    assert.match(html, /flex:0\.5 1 0%/);
    assert.match(html, /flex:1\.5 1 0%/);

    const list = blockList(alignedDoc);
    assert.equal(list[0].exact, false);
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
