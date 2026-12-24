// When the server starts handing out a new build of the web app (an update, a deploy, `npm run build` on a
// checkout), an open window picks it up by itself instead of running the old code until someone presses reload.
// It reloads only at a safe moment: nothing waiting to be saved, no text typed into a box that isn't saved yet, no
// dialog open, and the user idle for a few seconds (longer while studying), or the window in the background.
// The open tabs, page and route come back as they were: they live in the URL and localStorage.
import { toast } from "sonner";
import { api } from "@/lib/api";
import { onWindowWake } from "@/lib/focus-wake";
import { appPath } from "@/lib/router";
import { isLocal } from "@/lib/transport";
import { t } from "@/lib/i18n";

const holds = new Set<() => boolean>();
/** Something with unsaved work (a page's saver) says "not now" while `busy()` is true. Returns the release. */
export function holdReload(busy: () => boolean): () => void {
  holds.add(busy);
  return () => void holds.delete(busy);
}

const FLAG = "etude.reloaded-for-build";
const POLL_MS = 15_000;
const TRY_MS = 3_000;

/** The entry script this window runs, as index.html names it (null in development, where there's no build). */
function mine(): string | null {
  const s = [...document.querySelectorAll<HTMLScriptElement>('script[type="module"][src]')].map((x) => new URL(x.src, location.href).pathname).find((p) => /\/assets\/[^/]+\.js$/.test(p));
  return s ?? null;
}

let lastInput = Date.now();
const touch = () => void (lastInput = Date.now());

function safe(): boolean {
  if ([...holds].some((busy) => busy())) return false;
  if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return false;
  const a = document.activeElement as (HTMLElement & { value?: string; type?: string }) | null;
  if (a) {
    if ((a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !["checkbox", "radio", "range", "button", "submit"].includes(a.type ?? ""))) && a.value) return false;
    if (a.isContentEditable && (a.textContent ?? "").trim().length > 0) return false;
  }
  if (document.visibilityState === "hidden") return true;
  const quiet = /^\/(study|watch)\b/.test(appPath()) ? 30_000 : 5_000;
  return Date.now() - lastInput >= quiet;
}

let checkBuild: (() => Promise<boolean>) | undefined;

/** A deploy can remove a lazy page before the next poll. Only recover if the server confirms a new build. */
export async function recoverStalePage(error: unknown): Promise<boolean> {
  if (!(error instanceof Error) || !/failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|unable to preload css/i.test(error.message)) return false;
  return checkBuild ? checkBuild() : false;
}

/** Starts watching for a new build. Call once, at startup. */
export function startLiveReload() {
  if (isLocal()) return; // the phone apps carry their own copy of the app
  const have = mine();
  if (!have) return;
  if (sessionStorage.getItem(FLAG)) {
    sessionStorage.removeItem(FLAG);
    setTimeout(() => toast.success(t("shell.update.reloaded"), { description: t("shell.update.reloadedDescription") }), 600);
  }
  for (const e of ["keydown", "pointerdown", "pointermove", "wheel", "touchstart"]) window.addEventListener(e, touch, { passive: true, capture: true });
  let waiting = false;
  const tryReload = () => {
    if (!safe()) return void setTimeout(tryReload, TRY_MS);
    sessionStorage.setItem(FLAG, "1");
    location.reload();
  };
  const check = async () => {
    if (waiting) return true;
    try {
      const { entry } = await api.appBuild();
      if (!waiting && entry && entry !== have) {
        waiting = true;
        tryReload();
      }
    } catch {
      // The server is restarting or away: look again later.
    }
    return waiting;
  };
  checkBuild = check;
  let pollTimer: ReturnType<typeof setInterval> | null = null;
  const startPoll = () => {
    if (pollTimer !== null || document.hidden) return;
    pollTimer = setInterval(() => {
      if (!document.hidden) void check();
    }, POLL_MS);
  };
  const stopPoll = () => {
    if (pollTimer !== null) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
  };
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) stopPoll();
    else startPoll();
  });
  startPoll();
  onWindowWake(() => {
    if (!document.hidden) void check();
  }, { visibility: true, cooldownMs: 2000 });
}
