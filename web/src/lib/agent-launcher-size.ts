// Diameter (px) of the floating corner Ask button on this device.
// Saved per device in localStorage, matching how its hidden state is stored.
import { useEffect, useState } from "react";

const KEY = "etude.askLauncher.size";
const EVENT = "etude:ask-launcher-size";

export interface LauncherSizePreset {
  readonly id: "xs" | "s" | "m" | "l" | "xl";
  readonly label: string;
  readonly px: number;
}

export const LAUNCHER_SIZE_PRESETS: readonly LauncherSizePreset[] = [
  { id: "xs", label: "XS", px: 32 },
  { id: "s", label: "S", px: 38 },
  { id: "m", label: "M", px: 44 },
  { id: "l", label: "L", px: 56 },
  { id: "xl", label: "XL", px: 72 },
] as const;

export const DEFAULT_LAUNCHER_SIZE_INDEX = 2;
export const DEFAULT_LAUNCHER_SIZE = LAUNCHER_SIZE_PRESETS[DEFAULT_LAUNCHER_SIZE_INDEX].px;
export const MIN_LAUNCHER_SIZE = LAUNCHER_SIZE_PRESETS[0].px;
export const MAX_LAUNCHER_SIZE = LAUNCHER_SIZE_PRESETS[LAUNCHER_SIZE_PRESETS.length - 1].px;

export function snapLauncherSize(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return DEFAULT_LAUNCHER_SIZE;
  let best = LAUNCHER_SIZE_PRESETS[0].px;
  let bestDist = Math.abs(value - best);
  for (let i = 1; i < LAUNCHER_SIZE_PRESETS.length; i++) {
    const px = LAUNCHER_SIZE_PRESETS[i].px;
    const dist = Math.abs(value - px);
    if (dist < bestDist) {
      best = px;
      bestDist = dist;
    }
  }
  return best;
}

export function launcherSizeIndex(size: number): number {
  const snapped = snapLauncherSize(size);
  const idx = LAUNCHER_SIZE_PRESETS.findIndex((p) => p.px === snapped);
  return idx >= 0 ? idx : DEFAULT_LAUNCHER_SIZE_INDEX;
}

function readStoredSize(): number {
  try {
    const raw = globalThis.localStorage?.getItem(KEY);
    if (!raw) return DEFAULT_LAUNCHER_SIZE;
    return snapLauncherSize(Number(raw));
  } catch {
    return DEFAULT_LAUNCHER_SIZE;
  }
}

let currentSize = readStoredSize();

export const getAgentLauncherSize = (): number => currentSize;

export function setAgentLauncherSize(size: number): number {
  const next = snapLauncherSize(size);
  currentSize = next;
  try {
    if (next === DEFAULT_LAUNCHER_SIZE) globalThis.localStorage?.removeItem(KEY);
    else globalThis.localStorage?.setItem(KEY, String(next));
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: next }));
  }
  return next;
}

export function setAgentLauncherSizeIndex(index: number): number {
  if (!Number.isFinite(index)) return setAgentLauncherSize(DEFAULT_LAUNCHER_SIZE);
  const clamped = Math.min(LAUNCHER_SIZE_PRESETS.length - 1, Math.max(0, Math.round(index)));
  return setAgentLauncherSize(LAUNCHER_SIZE_PRESETS[clamped].px);
}

export function resetAgentLauncherSize(): number {
  return setAgentLauncherSize(DEFAULT_LAUNCHER_SIZE);
}

export function useAgentLauncherSize(): number {
  const [size, setSize] = useState(currentSize);
  useEffect(() => {
    const onChange = () => setSize(currentSize);
    const onStorage = (e: StorageEvent) => {
      if (e.key === null || e.key === KEY) {
        currentSize = readStoredSize();
        setSize(currentSize);
      }
    };
    window.addEventListener(EVENT, onChange);
    window.addEventListener("storage", onStorage);
    return () => {
      window.removeEventListener(EVENT, onChange);
      window.removeEventListener("storage", onStorage);
    };
  }, []);
  return size;
}
