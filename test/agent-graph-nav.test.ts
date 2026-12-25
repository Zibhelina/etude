import { test } from "node:test";
import assert from "node:assert/strict";
import {
  applyPinchToCamera,
  applyWheelToCamera,
  classifyGraphShortcut,
  GRAPH_MAX_SCALE,
  GRAPH_MIN_SCALE,
  isPanKeyCode,
  KEY_PAN_SHIFT_MULT,
  KEY_PAN_SPEED_PX_PER_SEC,
  NODE_NUDGE_PX,
  NODE_NUDGE_SHIFT_PX,
  panDeltaFromHeldKeys,
  stepTouchInertia,
  wheelZoomFactor,
  zoomCameraAt,
  type CameraState,
} from "../web/src/lib/agent-graph-nav.ts";

const BASE_CAM: CameraState = { x: 100, y: 80, scale: 1, animate: true };

test("two-finger MacBook trackpad scroll pans smoothly in both axes and disables animation", () => {
  const next = applyWheelToCamera(
    BASE_CAM,
    { deltaX: 24, deltaY: -18, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: false },
    400,
    300,
  );
  assert.equal(next.x, 76);
  assert.equal(next.y, 98);
  assert.equal(next.scale, 1);
  assert.equal(next.animate, false);
});

test("Shift + vertical mouse wheel pans horizontally", () => {
  const next = applyWheelToCamera(
    BASE_CAM,
    { deltaX: 0, deltaY: 60, deltaMode: 0, ctrlKey: false, metaKey: false, shiftKey: true },
    400,
    300,
  );
  assert.equal(next.x, 40);
  assert.equal(next.y, 80);
  assert.equal(next.scale, 1);
  assert.equal(next.animate, false);
});

test("DOM_DELTA_LINE wheel events scale by 16px per line", () => {
  const next = applyWheelToCamera(
    BASE_CAM,
    { deltaX: 0, deltaY: 3, deltaMode: 1, ctrlKey: false, metaKey: false, shiftKey: false },
    400,
    300,
  );
  assert.equal(next.x, 100);
  assert.equal(next.y, 32);
  assert.equal(next.scale, 1);
});

test("MacBook trackpad pinch (ctrlKey + small/fractional deltaY) zooms around cursor seamlessly", () => {
  const anchorX = 420;
  const anchorY = 260;
  const worldBeforeX = (anchorX - BASE_CAM.x) / BASE_CAM.scale;
  const worldBeforeY = (anchorY - BASE_CAM.y) / BASE_CAM.scale;

  const zoomedIn = applyWheelToCamera(
    BASE_CAM,
    { deltaX: 0, deltaY: -12.5, deltaMode: 0, ctrlKey: true, metaKey: false, shiftKey: false },
    anchorX,
    anchorY,
  );
  assert.ok(zoomedIn.scale > 1.12 && zoomedIn.scale < 1.15);
  assert.equal(zoomedIn.animate, false);

  const worldAfterX = (anchorX - zoomedIn.x) / zoomedIn.scale;
  const worldAfterY = (anchorY - zoomedIn.y) / zoomedIn.scale;
  assert.ok(Math.abs(worldAfterX - worldBeforeX) < 1e-6);
  assert.ok(Math.abs(worldAfterY - worldBeforeY) < 1e-6);
});

test("Cmd/Ctrl + notched mouse wheel zooms by crisp steps and clamps within bounds", () => {
  assert.equal(wheelZoomFactor(-100, 0), 1.16);
  assert.equal(wheelZoomFactor(100, 0), 1 / 1.16);
  assert.equal(wheelZoomFactor(-3, 1), 1.16);

  const clampedMax = zoomCameraAt(BASE_CAM, 200, 200, 99, false);
  assert.equal(clampedMax.scale, GRAPH_MAX_SCALE);

  const clampedMin = zoomCameraAt(BASE_CAM, 200, 200, 0.01, false);
  assert.equal(clampedMin.scale, GRAPH_MIN_SCALE);
});

test("held pan keys compute normalized diagonal velocity and Shift sprint", () => {
  assert.equal(isPanKeyCode("ArrowRight"), true);
  assert.equal(isPanKeyCode("KeyW"), true);
  assert.equal(isPanKeyCode("KeyF"), false);

  const right = panDeltaFromHeldKeys(new Set(["ArrowRight"]), 0.05, false);
  assert.ok(Math.abs(right.dx + KEY_PAN_SPEED_PX_PER_SEC * 0.05) < 1e-6);
  assert.equal(right.dy, 0);

  const diag = panDeltaFromHeldKeys(new Set(["KeyD", "KeyS"]), 0.05, true);
  const expected = (KEY_PAN_SPEED_PX_PER_SEC * KEY_PAN_SHIFT_MULT * 0.05) / Math.SQRT2;
  assert.ok(Math.abs(diag.dx + expected) < 1e-6);
  assert.ok(Math.abs(diag.dy + expected) < 1e-6);

  // Opposite keys cancel cleanly
  const cancel = panDeltaFromHeldKeys(new Set(["ArrowLeft", "ArrowRight"]), 0.05, false);
  assert.deepEqual(cancel, { dx: 0, dy: 0 });
});

test("keyboard shortcut classifier covers Cmd/Ctrl zoom, single keys, Figma Shift+1/2, cluster cycle, and Alt node nudge", () => {
  const key = (overrides: Partial<Parameters<typeof classifyGraphShortcut>[0]>) =>
    classifyGraphShortcut({
      key: "",
      code: "",
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      ...overrides,
    });

  assert.deepEqual(key({ key: "=", code: "Equal", metaKey: true }), { type: "zoom-in" });
  assert.deepEqual(key({ key: "-", code: "Minus", ctrlKey: true }), { type: "zoom-out" });
  assert.deepEqual(key({ key: "0", code: "Digit0", metaKey: true }), { type: "zoom-100" });

  assert.deepEqual(key({ key: "+", code: "Equal", shiftKey: true }), { type: "zoom-in" });
  assert.deepEqual(key({ key: "=", code: "Equal" }), { type: "zoom-in" });
  assert.deepEqual(key({ key: "-", code: "Minus" }), { type: "zoom-out" });
  assert.deepEqual(key({ key: "0", code: "Digit0" }), { type: "zoom-100" });

  assert.deepEqual(key({ key: "f", code: "KeyF" }), { type: "fit-all" });
  assert.deepEqual(key({ key: "!", code: "Digit1", shiftKey: true }), { type: "fit-all" });
  assert.deepEqual(key({ key: "c", code: "KeyC" }), { type: "focus-selected" });
  assert.deepEqual(key({ key: "@", code: "Digit2", shiftKey: true }), { type: "focus-selected" });

  assert.deepEqual(key({ key: ",", code: "Comma" }), { type: "prev-cluster" });
  assert.deepEqual(key({ key: ".", code: "Period" }), { type: "next-cluster" });
  assert.deepEqual(key({ key: "/", code: "Slash" }), { type: "focus-search" });
  assert.deepEqual(key({ key: "?", code: "Slash", shiftKey: true }), { type: "toggle-shortcuts" });

  assert.deepEqual(key({ key: "ArrowRight", code: "ArrowRight", altKey: true }), {
    type: "nudge-node",
    dx: NODE_NUDGE_PX,
    dy: 0,
  });
  assert.deepEqual(key({ key: "ArrowUp", code: "ArrowUp", altKey: true, shiftKey: true }), {
    type: "nudge-node",
    dx: 0,
    dy: -NODE_NUDGE_SHIFT_PX,
  });

  // Never steals global sidebar brackets [ / ], Cmd+F, or non-US keys sharing physical Minus code
  assert.equal(key({ key: "[", code: "BracketLeft" }), null);
  assert.equal(key({ key: "]", code: "BracketRight" }), null);
  assert.equal(key({ key: "f", code: "KeyF", metaKey: true }), null);
  assert.equal(key({ key: "ß", code: "Minus", metaKey: true }), null);
});

test("touch pinch+pan keeps world anchor under midpoint and clamps to expanded min scale", () => {
  const startCamX = 40;
  const startCamY = 60;
  const startScale = 0.8;
  const startMidX = 200;
  const startMidY = 300;
  const worldX = (startMidX - startCamX) / startScale;
  const worldY = (startMidY - startCamY) / startScale;

  // Simultaneous 1.5x zoom + midpoint pan (+30, -20)
  const next = applyPinchToCamera(startCamX, startCamY, startScale, startMidX, startMidY, 100, 230, 280, 150);
  assert.ok(Math.abs(next.scale - 1.2) < 1e-6);
  assert.equal(next.animate, false);
  assert.ok(Math.abs((230 - next.x) / next.scale - worldX) < 1e-6);
  assert.ok(Math.abs((280 - next.y) / next.scale - worldY) < 1e-6);

  // Pinching all the way out clamps cleanly to GRAPH_MIN_SCALE (0.15)
  const zoomedOut = applyPinchToCamera(startCamX, startCamY, startScale, startMidX, startMidY, 200, 200, 300, 10);
  assert.equal(zoomedOut.scale, GRAPH_MIN_SCALE);
  assert.equal(GRAPH_MIN_SCALE, 0.15);
});

test("touch pan inertia glides smoothly and decays to rest", () => {
  let cam: CameraState = { x: 0, y: 0, scale: 0.6, animate: false };
  let vx = 1.2;
  let vy = -0.6;
  let steps = 0;
  while (steps < 200) {
    const res = stepTouchInertia(cam, vx, vy, 16.667);
    cam = res.camera;
    vx = res.vx;
    vy = res.vy;
    steps += 1;
    if (!res.active) break;
  }
  assert.ok(steps > 10 && steps < 100, `expected natural stop within ~40-60 frames, got ${steps}`);
  assert.ok(cam.x > 150 && cam.y < -75);
  assert.equal(vx, 0);
  assert.equal(vy, 0);
});
