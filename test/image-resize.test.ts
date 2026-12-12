import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeResizedWidth,
  IMAGE_MIN_WIDTH,
  normalizeImageAlign,
  normalizeImageWidth,
  parseMarkdownAltWidth,
  presetWidthPx,
  setMarkdownImageWidth,
} from "../web/src/editor/image-resize-math.ts";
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
