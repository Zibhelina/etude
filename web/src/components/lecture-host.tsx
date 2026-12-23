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

// "Record lecture" can be pressed before the page and its lazy recorder have loaded. The page's recorder takes the
// request once it is there.
let wanted: string | null = null;
const requests = new Set<() => void>();
export function requestLecture(noteId: string) {
  wanted = noteId;
  requests.forEach(listener => listener());
}
export function takeLectureRequest(noteId: string) {
  if (wanted !== noteId) return false;
  wanted = null;
  return true;
}
export function onLectureRequest(listener: () => void) {
  requests.add(listener);
  return () => { requests.delete(listener); };
}

export function LectureHost() {
  const Dock = useSyncExternalStore(subscribe, () => dock);
  return Dock ? <Dock /> : null;
}
