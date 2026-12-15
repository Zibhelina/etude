import { useSyncExternalStore, type ComponentType } from "react";

// A recording can outlive the Notebook route. Only the active recorder supplies a dock.
let dock: ComponentType | null = null;
const listeners = new Set<() => void>();
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function setLectureDock(next: ComponentType | null) {
  dock = next;
  listeners.forEach(listener => listener());
}

export function LectureHost() {
  const Dock = useSyncExternalStore(subscribe, () => dock);
  return Dock ? <Dock /> : null;
}
