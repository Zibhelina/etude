// Interactive touch-first Canvas host for Etude Sinuca.
// Supports iPad touch aiming (smooth relative angular rotation + 1-tap target snap),
// direct cue pull-back on desktop/touch, ball-in-hand dragging, and 60fps simulation loop.

import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import { sinucaAudio } from "./audio";
import { createSinucaFx, spawnChalkPuff, spawnImpactSparks, spawnPocketBurst, stepSinucaFx } from "./fx";
import { clampCuePlacement, computeAimPreview, isTableMoving, stepPhysics } from "./physics";
import { computeTableLayout, renderSinucaFrame, screenToTable } from "./renderer";
import { getLegalTargetIds } from "./rules";
import { BALL_R, BALL_STYLES, POCKETS, type AimGuideMode, type FeltTheme, type MatchState } from "./types";

interface SinucaCanvasProps {
  matchRef: React.MutableRefObject<MatchState>;
  aimAngleRef: React.MutableRefObject<number>;
  pullbackRef: React.MutableRefObject<number>;
  spinRef: React.MutableRefObject<{ x: number; y: number }>;
  strikeFlashRef: React.MutableRefObject<number>;
  felt: FeltTheme;
  aimGuide: AimGuideMode;
  fineAim: boolean;
  onShotComplete: () => void;
  onCueDragPower: (power: number, active: boolean) => void;
  onCommitShot: (power: number) => void;
  onBallPlaced: () => void;
}

type DragKind = "none" | "aim" | "cue-pull" | "place-cue";

function normalizeAngleDelta(d: number): number {
  let out = d;
  while (out > Math.PI) out -= Math.PI * 2;
  while (out < -Math.PI) out += Math.PI * 2;
  return out;
}

export function SinucaCanvas({
  matchRef,
  aimAngleRef,
  pullbackRef,
  spinRef,
  strikeFlashRef,
  felt,
  aimGuide,
  fineAim,
  onShotComplete,
  onCueDragPower,
  onCommitShot,
  onBallPlaced,
}: SinucaCanvasProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fxRef = useRef(createSinucaFx());
  const layoutRef = useRef({ portrait: false, scale: 1, offsetX: 0, offsetY: 0, cssW: 800, cssH: 450, dpr: 1 });
  const dragRef = useRef<{
    kind: DragKind;
    pointerId: number;
    lastAngle: number;
    startTableX: number;
    startTableY: number;
    moved: boolean;
    pullPower: number;
  }>({
    kind: "none",
    pointerId: -1,
    lastAngle: 0,
    startTableX: 0,
    startTableY: 0,
    moved: false,
    pullPower: 0,
  });

  const propsRef = useRef({
    felt,
    aimGuide,
    fineAim,
    onShotComplete,
    onCueDragPower,
    onCommitShot,
    onBallPlaced,
  });
  propsRef.current = {
    felt,
    aimGuide,
    fineAim,
    onShotComplete,
    onCueDragPower,
    onCommitShot,
    onBallPlaced,
  };

  // Resize observer keeps canvas sharp on iPad rotation & desktop resize.
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;

    const updateSize = () => {
      const rect = wrap.getBoundingClientRect();
      const cssW = Math.max(200, Math.floor(rect.width));
      const cssH = Math.max(200, Math.floor(rect.height));
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
      const fit = computeTableLayout(cssW, cssH);
      layoutRef.current = { ...fit, cssW, cssH, dpr };
    };

    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(wrap);
    return () => ro.disconnect();
  }, []);

  // Main 60fps animation & physics loop.
  useEffect(() => {
    let rafId = 0;
    let lastTs = performance.now();

    const frame = (ts: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (ts - lastTs) / 1000));
      lastTs = ts;

      const state = matchRef.current;
      const { felt: curFelt, aimGuide: curAimGuide, onShotComplete: finishShot } = propsRef.current;

      if (strikeFlashRef.current > 0.92) {
        const cue = state.balls.find((b) => b.id === 0 && !b.potted);
        if (cue) spawnChalkPuff(fxRef.current, cue.x, cue.y, aimAngleRef.current);
      }
      if (strikeFlashRef.current > 0) {
        strikeFlashRef.current = Math.max(0, strikeFlashRef.current - dt * 6);
      }

      stepSinucaFx(fxRef.current, dt);

      if (state.phase === "shooting") {
        const events = stepPhysics(state.balls, dt, state.shotRecord);
        sinucaAudio.playPhysicsEvents(events);
        for (const ev of events) {
          if (ev.kind === "pocket" && ev.pocketId !== undefined) {
            const p = POCKETS[ev.pocketId];
            if (p) {
              const color = BALL_STYLES[ev.ballA]?.color ?? "#f6f3eb";
              const label = ev.ballA === 0 ? "Foul!" : ev.ballA === 8 ? "8-Ball!" : `#${ev.ballA}`;
              spawnPocketBurst(fxRef.current, p.x, p.y, color, label);
            }
          } else if (ev.kind === "ball" && ev.intensity > 0.35) {
            const ba = state.balls.find((b) => b.id === ev.ballA);
            if (ba) spawnImpactSparks(fxRef.current, ba.x, ba.y, ev.intensity);
          }
        }
        if (!isTableMoving(state.balls)) {
          finishShot();
        }
      }

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext("2d");
      if (ctx) {
        const l = layoutRef.current;
        const canShowCue =
          state.phase === "aiming" ||
          state.phase === "ball-in-hand" ||
          state.phase === "bot-thinking" ||
          strikeFlashRef.current > 0.05;
        const aim =
          canShowCue && state.phase !== "shooting"
            ? computeAimPreview(state.balls, aimAngleRef.current, spinRef.current.y, curAimGuide === "pro")
            : null;
        const legalIds = state.phase === "aiming" || state.phase === "ball-in-hand" ? getLegalTargetIds(state) : [];

        renderSinucaFrame(ctx, l.cssW, l.cssH, l.dpr, {
          balls: state.balls,
          felt: curFelt,
          portrait: l.portrait,
          phase: state.phase,
          kitchenOnly: state.kitchenOnly,
          aim,
          cueAngle: aimAngleRef.current,
          pullback: pullbackRef.current,
          legalTargetIds: legalIds,
          showCue: canShowCue,
          offsetX: l.offsetX,
          offsetY: l.offsetY,
          scale: l.scale,
          strikeFlash: strikeFlashRef.current,
          fx: fxRef.current,
        });
      }

      rafId = requestAnimationFrame(frame);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, [matchRef, aimAngleRef, pullbackRef, spinRef, strikeFlashRef]);

  const toTable = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    return screenToTable(e.clientX, e.clientY, canvas.getBoundingClientRect(), layoutRef.current);
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    sinucaAudio.unlock();
    const state = matchRef.current;
    if (state.phase !== "aiming" && state.phase !== "ball-in-hand") return;
    const cue = state.balls.find((b) => b.id === 0 && !b.potted);
    if (!cue) return;

    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = toTable(e);
    const dx = pt.x - cue.x;
    const dy = pt.y - cue.y;
    const dist = Math.hypot(dx, dy);

    // Ball-in-hand: grabbing near cue ball (or tapping open felt inside zone) repositions cue ball.
    if (state.phase === "ball-in-hand" && dist < 56) {
      dragRef.current = {
        kind: "place-cue",
        pointerId: e.pointerId,
        lastAngle: 0,
        startTableX: pt.x,
        startTableY: pt.y,
        moved: false,
        pullPower: 0,
      };
      const pos = clampCuePlacement(state.balls, pt.x, pt.y, state.kitchenOnly);
      cue.x = pos.x;
      cue.y = pos.y;
      return;
    }

    // Check if user grabbed directly along the cue shaft behind the cue ball (direct pull-back shot!).
    const backX = -Math.cos(aimAngleRef.current);
    const backY = -Math.sin(aimAngleRef.current);
    const alongBack = dx * backX + dy * backY;
    const perp = Math.abs(dx * -backY + dy * backX);
    if (alongBack > BALL_R + 6 && alongBack < 280 && perp < 24 && e.pointerType === "mouse") {
      dragRef.current = {
        kind: "cue-pull",
        pointerId: e.pointerId,
        lastAngle: aimAngleRef.current,
        startTableX: pt.x,
        startTableY: pt.y,
        moved: false,
        pullPower: 0,
      };
      return;
    }

    // Otherwise: smooth touch/pointer aiming!
    const pointerAngle = Math.atan2(dy, dx);
    dragRef.current = {
      kind: "aim",
      pointerId: e.pointerId,
      lastAngle: pointerAngle,
      startTableX: pt.x,
      startTableY: pt.y,
      moved: false,
      pullPower: 0,
    };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag.kind === "none" || drag.pointerId !== e.pointerId) return;
    const state = matchRef.current;
    const cue = state.balls.find((b) => b.id === 0 && !b.potted);
    if (!cue) return;

    const pt = toTable(e);
    if (Math.hypot(pt.x - drag.startTableX, pt.y - drag.startTableY) > 6) {
      drag.moved = true;
    }

    if (drag.kind === "place-cue") {
      const pos = clampCuePlacement(state.balls, pt.x, pt.y, state.kitchenOnly);
      cue.x = pos.x;
      cue.y = pos.y;
      return;
    }

    if (drag.kind === "cue-pull") {
      const backX = -Math.cos(aimAngleRef.current);
      const backY = -Math.sin(aimAngleRef.current);
      const pullDist = (pt.x - drag.startTableX) * backX + (pt.y - drag.startTableY) * backY;
      const pwr = Math.max(0, Math.min(1, pullDist / 160));
      drag.pullPower = pwr;
      pullbackRef.current = pwr;
      propsRef.current.onCueDragPower(pwr, true);
      return;
    }

    if (drag.kind === "aim") {
      const curAngle = Math.atan2(pt.y - cue.y, pt.x - cue.x);
      const delta = normalizeAngleDelta(curAngle - drag.lastAngle);
      drag.lastAngle = curAngle;
      const sensitivity = propsRef.current.fineAim ? 0.24 : 0.92;
      aimAngleRef.current += delta * sensitivity;
    }
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const drag = dragRef.current;
    if (drag.kind === "none" || drag.pointerId !== e.pointerId) return;
    const state = matchRef.current;
    const cue = state.balls.find((b) => b.id === 0 && !b.potted);

    if (drag.kind === "place-cue") {
      propsRef.current.onBallPlaced();
    } else if (drag.kind === "cue-pull") {
      const pwr = drag.pullPower;
      pullbackRef.current = 0;
      propsRef.current.onCueDragPower(0, false);
      if (pwr >= 0.06) {
        propsRef.current.onCommitShot(pwr);
      }
    } else if (drag.kind === "aim" && !drag.moved && cue) {
      // Quick tap on any target ball or spot snaps aim straight to that point (great on iPad!).
      const pt = toTable(e);
      if (Math.hypot(pt.x - cue.x, pt.y - cue.y) > 10) {
        aimAngleRef.current = Math.atan2(pt.y - cue.y, pt.x - cue.x);
      }
    }

    dragRef.current.kind = "none";
    dragRef.current.pointerId = -1;
  };

  return (
    <div ref={wrapRef} className="sinuca-canvas-wrap">
      <canvas
        ref={canvasRef}
        data-sinuca-canvas
        className="sinuca-canvas"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
      />
    </div>
  );
}
