// Pure pause & HUD-popover suspension state machine for LYSIS.

import type { Phase } from "./types.ts";

export interface SuspensionState {
  manualPaused: boolean;
  popoverOpen: boolean;
}

export function createSuspensionState(): SuspensionState {
  return { manualPaused: false, popoverOpen: false };
}

export function isSimulationSuspended(phase: Phase, state: Readonly<SuspensionState>): boolean {
  return phase !== "play" || state.manualPaused || state.popoverOpen;
}

export function setManualPause(state: SuspensionState, phase: Phase, next: boolean): boolean {
  if (next && phase !== "play") return state.manualPaused;
  state.manualPaused = next;
  return state.manualPaused;
}

export function setPopoverPause(state: SuspensionState, open: boolean): boolean {
  state.popoverOpen = open;
  return state.popoverOpen;
}
