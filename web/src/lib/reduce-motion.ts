// Reduce motion (Settings → Appearance): follows the OS ("system"), forces reduced motion ("on"),
// or keeps full motion ("off"). Persisted with the collection and mirrored to localStorage + <html data-reduce-motion>.
import { useEffect, useState } from "react";
import { api } from "@/lib/api";

export type ReduceMotionPref = "system" | "on" | "off";

const KEY = "etude.reduceMotion";
const EVENT = "etude:reduce-motion";

const isValid = (v: unknown): v is ReduceMotionPref => v === "system" || v === "on" || v === "off";

function readInitial(): ReduceMotionPref {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    return isValid(raw) ? raw : "system";
  } catch {
    return "system";
  }
}

let pref: ReduceMotionPref = readInitial();
let loaded = false;

function applyDataset(v: ReduceMotionPref) {
  if (typeof document !== "undefined") {
    document.documentElement.dataset.reduceMotion = v;
  }
}

applyDataset(pref);

export const getReduceMotion = (): ReduceMotionPref => pref;

export function prefersReducedMotion(): boolean {
  if (pref === "on") return true;
  if (pref === "off") return false;
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function setReduceMotion(v: ReduceMotionPref, opts: { save?: boolean } = {}) {
  pref = isValid(v) ? v : "system";
  applyDataset(pref);
  try {
    localStorage.setItem(KEY, pref);
  } catch {}
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(EVENT, { detail: pref }));
  }
  if (opts.save !== false) return api.saveSettings({ reduceMotion: pref });
}

function loadOnce() {
  if (loaded) return;
  loaded = true;
  api
    .settings()
    .then((s: any) => {
      if (isValid(s?.reduceMotion) && s.reduceMotion !== pref) {
        setReduceMotion(s.reduceMotion, { save: false });
      }
    })
    .catch(() => {});
}

export function startReduceMotion() {
  applyDataset(pref);
  loadOnce();
}

export function useReduceMotion(): ReduceMotionPref {
  const [v, setV] = useState<ReduceMotionPref>(pref);
  useEffect(() => {
    const h = () => setV(pref);
    window.addEventListener(EVENT, h);
    loadOnce();
    return () => window.removeEventListener(EVENT, h);
  }, []);
  return v;
}
