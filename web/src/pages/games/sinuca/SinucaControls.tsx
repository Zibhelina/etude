// iPad-first touch controls for Sinuca:
// - Vertical pull-back Cue Power Rail (slide down to charge, slide back up to cancel, release to shoot)
// - Interactive Cue-Ball Spin / English pad (follow, draw, left/right english)
// - Precision Fine-Aim toggle & rail side-swap for left/right-handed iPad play

import { useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { ArrowLeftRight, Crosshair, RotateCcw } from "lucide-react";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { sinucaAudio } from "./audio";

interface PowerRailProps {
  disabled: boolean;
  externalPower: number;
  side: "left" | "right";
  fineAim: boolean;
  onToggleFineAim: () => void;
  onToggleSide: () => void;
  onPowerChange: (power: number, dragging: boolean) => void;
  onShoot: (power: number) => void;
  onNudgeAim: (deltaRad: number) => void;
}

export function SinucaPowerRail({
  disabled,
  externalPower,
  side,
  fineAim,
  onToggleFineAim,
  onToggleSide,
  onPowerChange,
  onShoot,
  onNudgeAim,
}: PowerRailProps) {
  const { t } = useI18n();
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragPower, setDragPower] = useState(0);
  const [dragging, setDragging] = useState(false);
  const startYRef = useRef(0);
  const pointerIdRef = useRef(-1);

  const displayPower = dragging ? dragPower : externalPower;
  const pct = Math.round(displayPower * 100);
  const inCancelZone = dragging && displayPower < 0.05;

  const updateFromPointer = (clientY: number) => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const usable = Math.max(96, rect.height - 32);
    const delta = clientY - startYRef.current;
    const next = Math.max(0, Math.min(1, delta / usable));
    setDragPower(next);
    onPowerChange(next, true);
    return next;
  };

  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    sinucaAudio.unlock();
    e.currentTarget.setPointerCapture(e.pointerId);
    pointerIdRef.current = e.pointerId;
    startYRef.current = e.clientY;
    setDragging(true);
    setDragPower(0);
    onPowerChange(0, true);
    haptic("light");
  };

  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerIdRef.current !== e.pointerId) return;
    updateFromPointer(e.clientY);
  };

  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragging || pointerIdRef.current !== e.pointerId) return;
    const finalPower = updateFromPointer(e.clientY);
    setDragging(false);
    setDragPower(0);
    pointerIdRef.current = -1;
    onPowerChange(0, false);
    if (finalPower >= 0.05) {
      haptic("medium");
      onShoot(finalPower);
    }
  };

  return (
    <aside
      data-sinuca-power-rail
      data-side={side}
      className={cn("sinuca-rail", side === "left" ? "is-left" : "is-right")}
      aria-label={t("games.sinuca.powerRailAria")}
    >
      <div className="sinuca-rail-tools">
        <button
          type="button"
          className={cn("sinuca-rail-btn", fineAim && "is-active")}
          onClick={() => {
            haptic("selection");
            onToggleFineAim();
          }}
          aria-pressed={fineAim}
          title={t("games.sinuca.fineAim")}
          aria-label={t("games.sinuca.fineAim")}
        >
          <Crosshair className="size-3.5" strokeWidth={1.85} />
          <span className="sinuca-rail-micro">{t("games.sinuca.fineShort")}</span>
        </button>
        <button
          type="button"
          className="sinuca-rail-btn"
          onClick={() => {
            haptic("selection");
            onToggleSide();
          }}
          title={t("games.sinuca.swapRail")}
          aria-label={t("games.sinuca.swapRail")}
        >
          <ArrowLeftRight className="size-3.5" strokeWidth={1.85} />
          <span className="sinuca-rail-micro">{t("games.sinuca.sideShort")}</span>
        </button>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-label={t("games.sinuca.pullToShoot")}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-disabled={disabled}
        data-sinuca-power-track
        className={cn("sinuca-power-track", disabled && "is-disabled", dragging && "is-dragging", inCancelZone && "is-cancel")}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === "ArrowLeft") { e.preventDefault(); onNudgeAim(-0.015); }
          else if (e.key === "ArrowRight") { e.preventDefault(); onNudgeAim(0.015); }
          else if (e.key === " " || e.key === "Enter") {
            e.preventDefault();
            sinucaAudio.unlock();
            onShoot(0.62);
          }
        }}
      >
        <div className="sinuca-power-ticks" aria-hidden="true">
          <span /><span /><span /><span /><span />
        </div>
        <div
          className="sinuca-power-fill"
          style={{ height: `${pct}%` }}
          aria-hidden="true"
        />
        <div
          className="sinuca-power-cue"
          style={{ transform: `translate3d(0, ${displayPower * 72}%, 0)` }}
          aria-hidden="true"
        >
          <span className="sinuca-power-tip" />
          <span className="sinuca-power-shaft" />
          <span className="sinuca-power-butt" />
        </div>
        <span className="sinuca-power-label">
          {dragging ? (inCancelZone ? t("games.sinuca.cancel") : `${pct}%`) : t("games.sinuca.pull")}
        </span>
      </div>

      <div className="sinuca-rail-nudge">
        <span className="sinuca-rail-micro-head">{t("games.sinuca.aimShort")}</span>
        <button
          type="button"
          className="sinuca-rail-btn sinuca-nudge-btn"
          disabled={disabled}
          onClick={() => onNudgeAim(-0.008)}
          aria-label={t("games.sinuca.nudgeLeft")}
          title={t("games.sinuca.nudgeLeft")}
        >
          −
        </button>
        <button
          type="button"
          className="sinuca-rail-btn sinuca-nudge-btn"
          disabled={disabled}
          onClick={() => onNudgeAim(0.008)}
          aria-label={t("games.sinuca.nudgeRight")}
          title={t("games.sinuca.nudgeRight")}
        >
          +
        </button>
      </div>
    </aside>
  );
}

interface SpinPadProps {
  spinX: number;
  spinY: number;
  onChange: (x: number, y: number) => void;
}

export function SinucaSpinPad({ spinX, spinY, onChange }: SpinPadProps) {
  const { t } = useI18n();
  const ballRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const updateFromEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = ballRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const maxR = r.width * 0.36;
    let dx = (e.clientX - cx) / maxR;
    let dy = -(e.clientY - cy) / maxR; // Up = positive follow spin
    const len = Math.hypot(dx, dy);
    if (len > 1) {
      dx /= len;
      dy /= len;
    }
    onChange(Math.round(dx * 100) / 100, Math.round(dy * 100) / 100);
  };

  return (
    <div className="sinuca-spin-pad" data-sinuca-spin-pad>
      <div className="sinuca-spin-head">
        <span>{t("games.sinuca.spinTitle")}</span>
        <button
          type="button"
          className="sinuca-spin-reset"
          onClick={() => onChange(0, 0)}
          disabled={spinX === 0 && spinY === 0}
        >
          <RotateCcw className="size-3" />
          {t("games.sinuca.spinCenter")}
        </button>
      </div>
      <div
        ref={ballRef}
        className="sinuca-spin-ball"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          draggingRef.current = true;
          updateFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (draggingRef.current) updateFromEvent(e);
        }}
        onPointerUp={() => {
          draggingRef.current = false;
        }}
        onPointerCancel={() => {
          draggingRef.current = false;
        }}
      >
        <span className="sinuca-spin-cross-h" aria-hidden="true" />
        <span className="sinuca-spin-cross-v" aria-hidden="true" />
        <span
          className="sinuca-spin-dot"
          style={{
            left: `${50 + spinX * 36}%`,
            top: `${50 - spinY * 36}%`,
          }}
        />
      </div>
      <div className="sinuca-spin-caption">
        {spinY > 0.25
          ? t("games.sinuca.spinFollow")
          : spinY < -0.25
            ? t("games.sinuca.spinDraw")
            : Math.abs(spinX) > 0.25
              ? t("games.sinuca.spinEnglish")
              : t("games.sinuca.spinNeutral")}
      </div>
    </div>
  );
}
