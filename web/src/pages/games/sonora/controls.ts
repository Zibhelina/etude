// Pointer, touch, wheel and keyboard input. Drag looks around, a tap picks a place or a bell.

import * as THREE from "three";

export interface ControlActions {
  unlock(): void;
  tap(ndc: THREE.Vector2): void;
  tune(dir: 1 | -1): void;
  ping(): void;
  reference(): void;
}

interface Pointer {
  id: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  dragging: boolean;
}

export class Controls {
  yaw = 0;
  pitch = 0;
  zoom = 1;
  private enabled = false;
  private readonly canvas: HTMLCanvasElement;
  private readonly actions: ControlActions;
  private readonly keys = new Set<string>();
  private readonly pointers = new Map<number, Pointer>();

  constructor(canvas: HTMLCanvasElement, actions: ControlActions) {
    this.canvas = canvas;
    this.actions = actions;
    this.bind();
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.keys.clear();
  }

  resetView(): void {
    this.yaw = 0;
    this.pitch = 0;
    this.zoom = 1;
  }

  /** Swim direction held on the keyboard, relative to the camera, or null. */
  direction(into: THREE.Vector3): THREE.Vector3 | null {
    const held = (...codes: string[]) => codes.some((c) => this.keys.has(c));
    const ix = (held("KeyD", "ArrowRight") ? 1 : 0) - (held("KeyA", "ArrowLeft") ? 1 : 0);
    const iz = (held("KeyS", "ArrowDown") ? 1 : 0) - (held("KeyW", "ArrowUp") ? 1 : 0);
    if (!ix && !iz) return null;
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    return into.set(ix * c + iz * s, 0, iz * c - ix * s).normalize();
  }

  dispose(): void {
    const c = this.canvas;
    c.removeEventListener("pointerdown", this.onDown);
    c.removeEventListener("pointermove", this.onMove);
    c.removeEventListener("pointerup", this.onUp);
    c.removeEventListener("pointercancel", this.onCancel);
    c.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
  }

  private bind(): void {
    const c = this.canvas;
    c.addEventListener("pointerdown", this.onDown);
    c.addEventListener("pointermove", this.onMove);
    c.addEventListener("pointerup", this.onUp);
    c.addEventListener("pointercancel", this.onCancel);
    c.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
  }

  private readonly onDown = (e: PointerEvent) => {
    this.actions.unlock();
    if (!this.enabled) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.pointers.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, dragging: false });
  };

  private readonly onMove = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    if (!p.dragging && Math.hypot(e.clientX - p.startX, e.clientY - p.startY) < 9) return;
    p.dragging = true;
    if (this.pointers.size === 2) {
      const other = [...this.pointers.values()].find((o) => o.id !== p.id);
      if (other) {
        const before = Math.hypot(p.x - other.x, p.y - other.y);
        const after = Math.hypot(e.clientX - other.x, e.clientY - other.y);
        this.setZoom(this.zoom * (before / Math.max(1, after)));
      }
    } else {
      this.yaw = THREE.MathUtils.clamp(this.yaw - dx * 0.0052, -0.95, 0.95);
      this.pitch = THREE.MathUtils.clamp(this.pitch + dy * 0.0036, -0.17, 0.5);
    }
    p.x = e.clientX;
    p.y = e.clientY;
  };

  private readonly onUp = (e: PointerEvent) => {
    const p = this.pointers.get(e.pointerId);
    this.pointers.delete(e.pointerId);
    if (!p || p.dragging || !this.enabled) return;
    const rect = this.canvas.getBoundingClientRect();
    const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    const ny = 1 - ((e.clientY - rect.top) / rect.height) * 2;
    this.actions.tap(new THREE.Vector2(nx, ny));
  };

  private readonly onCancel = (e: PointerEvent) => {
    this.pointers.delete(e.pointerId);
  };

  private readonly onWheel = (e: WheelEvent) => {
    if (!this.enabled) return;
    e.preventDefault();
    this.setZoom(this.zoom * Math.exp(e.deltaY * 0.0009));
  };

  private setZoom(z: number): void {
    this.zoom = THREE.MathUtils.clamp(z, 0.72, 1.3);
  }

  private readonly onKeyDown = (e: KeyboardEvent) => {
    if (!this.enabled || e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target?.closest("input, textarea, select, [contenteditable='true'], [role='dialog'], [role='menu']")) return;
    const { code } = e;
    if (code === "Space") {
      if (target?.closest("button, a")) return;
      e.preventDefault();
      if (!e.repeat) this.actions.ping();
    } else if (code === "KeyQ" || code === "KeyE") {
      e.preventDefault();
      this.actions.tune(code === "KeyE" ? 1 : -1);
    } else if (code === "KeyR") {
      if (!e.repeat) this.actions.reference();
    } else if (/^(Arrow(Up|Down|Left|Right)|Key[WASD])$/.test(code)) {
      e.preventDefault();
      this.keys.add(code);
    } else {
      return;
    }
    this.actions.unlock();
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.code);
  };

  private readonly onBlur = () => {
    this.keys.clear();
    this.pointers.clear();
  };
}
