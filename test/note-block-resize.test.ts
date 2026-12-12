import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Schema } from "@tiptap/pm/model";
import {
  COLUMN_MIN_WIDTH,
  computeBlockResize,
  IMAGE_MAX_HEIGHT,
  presetWidthPx,
} from "../web/src/editor/image-resize-math.ts";
import {
  isNoOpTarget,
  moved,
  resolveBlockGeometryAtPoint,
  type RectLike,
} from "../web/src/editor/note-handle-logic.ts";

describe("column atom block hit-testing and drag-out", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "text*" },
      text: { group: "inline" },
      image: { group: "block", atom: true, attrs: { alt: { default: "" }, width: { default: null } } },
      mathBlock: {
        group: "block",
        atom: true,
        attrs: { latex: { default: "" }, width: { default: null }, align: { default: null } },
      },
      codeBlock: {
        group: "block",
        content: "text*",
        attrs: { language: { default: "" }, width: { default: null }, height: { default: null }, align: { default: null } },
      },
      callout: {
        group: "block",
        content: "block+",
        attrs: { kind: { default: "note" }, width: { default: null }, align: { default: null } },
      },
      horizontalRule: { group: "block", atom: true },
      column: { content: "block+" },
      columns: { group: "block", content: "column{2,4}" },
    },
  });

  const p = (txt?: string) => schema.nodes.paragraph.create(null, txt ? schema.text(txt) : null);
  const img = (alt: string) => schema.nodes.image.create({ alt });
  const math = (latex: string, attrs: Record<string, unknown> = {}) => schema.nodes.mathBlock.create({ latex, ...attrs });
  const code = (txt: string, attrs: Record<string, unknown> = {}) =>
    schema.nodes.codeBlock.create(attrs, txt ? schema.text(txt) : null);
  const callout = (txt: string, attrs: Record<string, unknown> = {}) =>
    schema.nodes.callout.create(attrs, [p(txt)]);
  const col = (...kids: ReturnType<typeof p>[]) => schema.nodes.column.create(null, kids);
  const cols = (...cs: ReturnType<typeof col>[]) => schema.nodes.columns.create(null, cs);

  it("resolves an atom mathBlock placed below an image inside Column 2 without stealing to the columns row", () => {
    // Layout:
    //   doc: [p("intro"), columns([col1(p("left")), col2(img("hero"), math("E=mc^2"))]), math("a^2+b^2", { width: 300 })]
    const doc = schema.nodes.doc.create(null, [
      p("intro"),
      cols(col(p("left")), col(img("hero"), math("E=mc^2"))),
      math("a^2+b^2", { width: 300, align: "center" }),
    ]);

    // Locate exact node positions cleanly
    let colsPos = -1;
    let col1Pos = -1;
    let col1ParaPos = -1;
    let col2Pos = -1;
    let col2ImgPos = -1;
    let col2MathPos = -1;
    let topMathPos = -1;
    doc.descendants((node, pos, parent) => {
      if (node.type.name === "columns") colsPos = pos;
      else if (node.type.name === "column") {
        if (col1Pos < 0) col1Pos = pos;
        else col2Pos = pos;
      } else if (parent?.type.name === "column") {
        if (node.type.name === "paragraph") col1ParaPos = pos;
        else if (node.type.name === "image") col2ImgPos = pos;
        else if (node.type.name === "mathBlock") col2MathPos = pos;
      } else if (parent?.type.name === "doc" && node.type.name === "mathBlock") {
        topMathPos = pos;
      }
    });

    // Two 300px columns with a 28px gap at x=[100..400] and x=[428..728]
    const rects = new Map<number, RectLike>([
      [colsPos, { left: 100, right: 728, top: 60, bottom: 320 }],
      [col1Pos, { left: 100, right: 400, top: 60, bottom: 320 }],
      [col1ParaPos, { left: 100, right: 400, top: 60, bottom: 310 }],
      [col2Pos, { left: 428, right: 728, top: 60, bottom: 320 }],
      [col2ImgPos, { left: 428, right: 728, top: 60, bottom: 220 }],
      [col2MathPos, { left: 428, right: 728, top: 230, bottom: 310 }],
      // Top-level narrowed centered mathBlock (inner box 264..564 inside docBox 100..728)
      [topMathPos, { left: 264, right: 564, top: 340, bottom: 400 }],
    ]);
    const rectOf = (pos: number) => rects.get(pos) ?? null;
    const docBox: RectLike = { left: 100, right: 728, top: 0, bottom: 500 };

    // 1. Direct hover on mathBlock inside Column 2 returns mathBlock (not columns!)
    const hitMath = resolveBlockGeometryAtPoint(doc, rectOf, 550, 270, { pad: true, docBox });
    assert.equal(hitMath?.pos, col2MathPos);
    assert.equal(hitMath?.node.type.name, "mathBlock");

    // 2. Hovering leftward into Column 2's 28px grip gutter keeps targeting mathBlock — even 2px from Col 1's right edge!
    const hitGripMid = resolveBlockGeometryAtPoint(doc, rectOf, 412, 270, { pad: true, docBox });
    assert.equal(hitGripMid?.pos, col2MathPos);
    const hitGripNearCol1 = resolveBlockGeometryAtPoint(doc, rectOf, 402, 270, { pad: true, docBox });
    assert.equal(hitGripNearCol1?.pos, col2MathPos);

    // 3. Exact hit inside Column 1 is NEVER stolen by Column 2's grip gutter
    const hitCol1 = resolveBlockGeometryAtPoint(doc, rectOf, 398, 270, { pad: true, docBox });
    assert.equal(hitCol1?.pos, col1ParaPos);

    // 4. Far left gutter outside the columns row (x < rowRect.left + 2) targets the whole columns row
    const hitRow = resolveBlockGeometryAtPoint(doc, rectOf, 90, 270, { pad: true, docBox });
    assert.equal(hitRow?.pos, colsPos);
    assert.equal(hitRow?.node.type.name, "columns");

    // 5. Drag targeting (pad: false) over the vertical margin between image and mathBlock in Col 2 stays inside Col 2
    const dragGap = resolveBlockGeometryAtPoint(doc, rectOf, 550, 227, { pad: false, docBox });
    assert.equal(dragGap?.pos, col2MathPos);

    // 6. Top-level narrowed mathBlock: exact hit, 28px left gutter hit, and empty horizontal space beside it all resolve cleanly
    assert.equal(resolveBlockGeometryAtPoint(doc, rectOf, 400, 370, { pad: true, docBox })?.pos, topMathPos);
    assert.equal(resolveBlockGeometryAtPoint(doc, rectOf, 245, 370, { pad: true, docBox })?.pos, topMathPos);
    assert.equal(resolveBlockGeometryAtPoint(doc, rectOf, 140, 370, { pad: true, docBox })?.pos, topMathPos);
    assert.equal(resolveBlockGeometryAtPoint(doc, rectOf, 680, 370, { pad: false, docBox })?.pos, topMathPos);
  });

  it("moves an atom mathBlock below an image inside a column back out to top-level, above the image, or into a new column", () => {
    const doc = schema.nodes.doc.create(null, [
      p("top"),
      cols(col(p("left")), col(img("hero"), math("E=mc^2"))),
      p("bottom"),
    ]);

    let col1Pos = -1;
    let col2ImgPos = -1;
    let col2MathPos = -1;
    let bottomPos = -1;
    doc.descendants((node, pos, parent) => {
      if (node.type.name === "column" && col1Pos < 0) col1Pos = pos;
      if (parent?.type.name === "column" && node.type.name === "image") col2ImgPos = pos;
      if (parent?.type.name === "column" && node.type.name === "mathBlock") col2MathPos = pos;
      if (parent?.type.name === "doc" && node.type.name === "paragraph" && node.textContent === "bottom") bottomPos = pos;
    });

    const src = { pos: col2MathPos, node: doc.nodeAt(col2MathPos)!, kind: "block" as const };

    // 1. Move mathBlock out of Column 2 to top-level below the columns row
    assert.equal(isNoOpTarget(doc, src, { kind: "between", pos: bottomPos }), false);
    const outBelow = moved(doc, schema, src, { kind: "between", pos: bottomPos });
    assert.ok(outBelow);
    assert.deepEqual(
      outBelow.map((n) => n.type.name),
      ["paragraph", "columns", "mathBlock", "paragraph"],
    );
    assert.equal(outBelow[1].childCount, 2);
    assert.equal(outBelow[1].child(1).childCount, 1);
    assert.equal(outBelow[1].child(1).firstChild?.type.name, "image");
    assert.equal(outBelow[2].attrs.latex, "E=mc^2");

    // 2. Move mathBlock out of Column 2 to the very top of the document
    const outTop = moved(doc, schema, src, { kind: "between", pos: 0 });
    assert.ok(outTop);
    assert.deepEqual(
      outTop.map((n) => n.type.name),
      ["mathBlock", "paragraph", "columns", "paragraph"],
    );

    // 3. Reorder mathBlock above the image inside Column 2
    const aboveImg = moved(doc, schema, src, { kind: "between", pos: col2ImgPos });
    assert.ok(aboveImg);
    const col2After = aboveImg[1].child(1);
    assert.deepEqual(
      Array.from({ length: col2After.childCount }, (_, i) => col2After.child(i).type.name),
      ["mathBlock", "image"],
    );

    // 4. Move mathBlock to the left of Column 1 -> becomes a 3-column row [mathBlock | left | hero]
    const sideCol = moved(doc, schema, src, { kind: "sideCol", pos: col1Pos, side: "left" });
    assert.ok(sideCol);
    assert.equal(sideCol[1].type.name, "columns");
    assert.equal(sideCol[1].childCount, 3);
    assert.equal(sideCol[1].child(0).firstChild?.type.name, "mathBlock");
    assert.equal(sideCol[1].child(2).firstChild?.type.name, "image");

    // 5. Also verify codeBlock and callout move cleanly out of columns
    const richDoc = schema.nodes.doc.create(null, [
      cols(col(code("const x = 1;", { width: 240 })), col(callout("Note body", { align: "center" }))),
    ]);
    let calloutPos = -1;
    richDoc.descendants((node, pos) => {
      if (node.type.name === "callout") calloutPos = pos;
    });
    const unwrapped = moved(
      richDoc,
      schema,
      { pos: calloutPos, node: richDoc.nodeAt(calloutPos)!, kind: "block" },
      { kind: "between", pos: richDoc.content.size },
    );
    assert.ok(unwrapped);
    assert.deepEqual(
      unwrapped.map((n) => n.type.name),
      ["codeBlock", "callout"],
    );
    assert.equal(unwrapped[0].attrs.width, 240);
    assert.equal(unwrapped[1].attrs.align, "center");
  });
});

describe("flexible block resize math (mathBlock, codeBlock, callout)", () => {
  it("tracks left/right 1:1, center 2x symmetrically, and pins outer margins at top-level", () => {
    // Left-aligned block dragged via right handle: 1:1
    const leftGrow = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 400,
      startHeight: 120,
      dx: 80,
      dy: 0,
      columnWidth: 720,
      minWidth: 160,
      snap: false,
    });
    assert.equal(leftGrow.width, 480);
    assert.equal(leftGrow.columnWidths, null);

    // Left-aligned block dragged via left handle at top-level: pinned/immovable
    const leftPinned = computeBlockResize({
      edge: "left",
      align: "left",
      startWidth: 400,
      startHeight: 120,
      dx: -60,
      dy: 0,
      columnWidth: 720,
      minWidth: 160,
      snap: false,
    });
    assert.equal(leftPinned.width, 400);
    assert.equal(leftPinned.columnWidths, null);

    // Right-aligned block dragged via right handle at top-level: pinned/immovable
    const rightPinned = computeBlockResize({
      edge: "right",
      align: "right",
      startWidth: 400,
      startHeight: 120,
      dx: 60,
      dy: 0,
      columnWidth: 720,
      minWidth: 180,
      snap: false,
    });
    assert.equal(rightPinned.width, 400);

    // Center-aligned block dragged via right or left handle: 2x symmetric
    const centerRight = computeBlockResize({
      edge: "right",
      align: "center",
      startWidth: 360,
      startHeight: 120,
      dx: 50,
      dy: 0,
      columnWidth: 720,
      minWidth: 160,
      snap: false,
    });
    assert.equal(centerRight.width, 460);

    const centerLeft = computeBlockResize({
      edge: "left",
      align: "center",
      startWidth: 360,
      startHeight: 120,
      dx: -40,
      dy: 0,
      columnWidth: 720,
      minWidth: 160,
      snap: false,
    });
    assert.equal(centerLeft.width, 440);
  });

  it("enforces minWidth/column clamping and snaps softly to 25/50/75/100% presets unless disabled", () => {
    const minClamped = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 120,
      dx: -400,
      dy: 0,
      columnWidth: 720,
      minWidth: 180,
      snap: false,
    });
    assert.equal(minClamped.width, 180);

    const maxClamped = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 600,
      startHeight: 120,
      dx: 400,
      dy: 0,
      columnWidth: 720,
      minWidth: 180,
      snap: false,
    });
    assert.equal(maxClamped.width, 720);

    // Soft snap within 6px of 50% (360px)
    const snap50 = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 120,
      dx: 57,
      dy: 0,
      columnWidth: 720,
      minWidth: 160,
      snap: true,
    });
    assert.equal(snap50.width, 360);
    assert.equal(snap50.snappedTo, "50%");
    assert.equal(snap50.percent, 50);

    // Alt disables snap
    const noSnap = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 300,
      startHeight: 120,
      dx: 57,
      dy: 0,
      columnWidth: 720,
      minWidth: 160,
      snap: false,
    });
    assert.equal(noSnap.width, 357);
    assert.equal(noSnap.snappedTo, null);

    // Narrow column smaller than minWidth (e.g. 140px col in 4-column row) clamps cleanly without inverting bounds
    const narrowCol = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 140,
      startHeight: 100,
      dx: -50,
      dy: 0,
      columnWidth: 140,
      minWidth: 180,
      snap: false,
    });
    assert.equal(narrowCol.width, 140);

    // Preset math matches ImageBar
    assert.equal(presetWidthPx(25, 720, null), 180);
    assert.equal(presetWidthPx(50, 720, null), 360);
    assert.equal(presetWidthPx(75, 720, null), 540);
    assert.equal(presetWidthPx(100, 720, null), null);
  });

  it("tracks column dividers 1:1 for pinned inner handles and borrows/snaps cleanly against neighbor blocks", () => {
    // Left-aligned block in Column 2 (colIndex = 1): dragging LEFT handle shifts divider 1:1 keeping right edge fixed
    const divGrow = computeBlockResize({
      edge: "left",
      align: "left",
      startWidth: 220,
      startHeight: 120,
      dx: -60,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [140, 220] },
      minWidth: 160,
      snap: false,
    });
    assert.equal(divGrow.width, 280);
    assert.deepEqual(divGrow.columnWidths, [254, 374]);
    assert.equal(divGrow.columnWidths![0] + divGrow.width, 314 + 220);

    // Dragging LEFT handle rightward shrinks while respecting minWidth (180) and keeping right edge fixed
    const divShrink = computeBlockResize({
      edge: "left",
      align: "left",
      startWidth: 260,
      startHeight: 120,
      dx: 120, // wants 140, clamped to minWidth=180 -> max shrink 80px
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [200, 260] },
      minWidth: 180,
      snap: false,
    });
    assert.equal(divShrink.width, 180);
    assert.deepEqual(divShrink.columnWidths, [394, 234]);
    assert.equal(divShrink.columnWidths![0] + divShrink.width, 314 + 260);

    // Flush snap against neighbor block width in adjacent column
    const flushFit = computeBlockResize({
      edge: "left",
      align: "left",
      startWidth: 314,
      startHeight: 120,
      dx: -172, // 486 is within 6px of flush point 314 + (314 - 140) = 488
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 1, contentWidths: [140, 314] },
      minWidth: 160,
      snap: true,
    });
    assert.equal(flushFit.width, 488);
    assert.equal(flushFit.snappedTo, "fit");
    assert.deepEqual(flushFit.columnWidths, [140, 488]);

    // Right-aligned block in Column 1 (colIndex = 0) mirrors divider tracking via right handle
    const rightCol0 = computeBlockResize({
      edge: "right",
      align: "right",
      startWidth: 220,
      startHeight: 120,
      dx: 50,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 0, contentWidths: [220, 200] },
      minWidth: 180,
      snap: false,
    });
    assert.equal(rightCol0.width, 270);
    assert.deepEqual(rightCol0.columnWidths, [364, 264]);

    // Borrowing cannot shrink neighbor column below COLUMN_MIN_WIDTH
    const maxBorrow = computeBlockResize({
      edge: "right",
      align: "left",
      startWidth: 314,
      startHeight: 120,
      dx: 400,
      dy: 0,
      columnWidth: 314,
      rowColumns: { widths: [314, 314], index: 0, contentWidths: [314, 200] },
      minWidth: 180,
      snap: false,
    });
    assert.deepEqual(maxBorrow.columnWidths, [628 - COLUMN_MIN_WIDTH, COLUMN_MIN_WIDTH]);
    assert.equal(maxBorrow.width, 628 - COLUMN_MIN_WIDTH);
  });

  it("supports bottom-edge scrollable height resize for codeBlock with clamping", () => {
    const grown = computeBlockResize({
      edge: "bottom",
      align: "left",
      startWidth: 500,
      startHeight: 180,
      dx: 30,
      dy: 90,
      columnWidth: 720,
      minHeight: 80,
    });
    assert.equal(grown.width, 500);
    assert.equal(grown.height, 270);
    assert.equal(grown.columnWidths, null);

    const minH = computeBlockResize({
      edge: "bottom",
      align: "left",
      startWidth: 500,
      startHeight: 180,
      dx: 0,
      dy: -500,
      columnWidth: 720,
      minHeight: 80,
    });
    assert.equal(minH.height, 80);

    const maxH = computeBlockResize({
      edge: "bottom",
      align: "left",
      startWidth: 500,
      startHeight: 180,
      dx: 0,
      dy: 5000,
      columnWidth: 720,
      minHeight: 80,
    });
    assert.equal(maxH.height, IMAGE_MAX_HEIGHT);
  });
});
