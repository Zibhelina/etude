// How this copy of the app gets new versions:
//   self    it downloads them in the background and installs on restart (Windows, the AppImage, a
//           signed Mac app); never in the middle of anything
//   link    it says a new version is out and links to the download (an unsigned Mac app, .deb, .rpm)
//   system  the system's package manager updates it (the AUR)
//   none    a checkout, which the engine's own git updater handles
import { app, autoUpdater as nativeAutoUpdater } from "electron";
import updater from "electron-updater";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { TranslateFn, TranslateParams } from "../src/i18n/index.ts";
import { createDesktopI18n, type DesktopI18n } from "./i18n.ts";
import { log } from "./log.ts";

let fallbackI18n: DesktopI18n | null = null;
let customT: TranslateFn | undefined;
function readLocalePref(): string {
  try {
    const s = JSON.parse(readFileSync(join(app.getPath("userData"), "window.json"), "utf8"));
    return typeof s.locale === "string" ? s.locale : "auto";
  } catch {
    return "auto";
  }
}
function tr(t: TranslateFn | undefined, key: string, fallback: string, params?: TranslateParams): string {
  let fn = t ?? customT;
  if (!fn) {
    const pref = readLocalePref();
    if (!fallbackI18n) {
      fallbackI18n = createDesktopI18n({
        root: join(import.meta.dirname, ".."),
        systemLocales: () => {
          const list = typeof app.getPreferredSystemLanguages === "function" ? app.getPreferredSystemLanguages() : [];
          return list.length ? list : [app.getLocale()];
        },
        allowPseudo: !app.isPackaged,
        initialPref: pref,
      });
    } else if (fallbackI18n.pref() !== pref) {
      fallbackI18n.setPref(pref);
    }
    fn = fallbackI18n.t;
  }
  const out = fn(key, params);
  return out === key ? (params ? fallback.replace(/\{([A-Za-z0-9_]+)\}/g, (w, k) => (k in params ? String(params[k] ?? "") : w)) : fallback) : out;
}

export type UpdateMode = "self" | "link" | "system" | "none";

export interface UpdateState {
  mode: UpdateMode;
  version: string;
  /** The newer version found (being downloaded until ready). */
  latest: string | null;
  ready: boolean;
  percent: number | null;
  checked: string | null;
  error?: string;
}

const EVERY = 6 * 60 * 60 * 1000;
const CHECK_THROTTLE_MS = 10 * 60_000;
const RELEASE_API = "https://api.github.com/repos/Zibhelina/etude/releases/latest";

export function newer(a: string, b: string): boolean {
  const split = (v: string) => {
    const clean = v.trim().replace(/^v/i, "").split("+")[0];
    const dash = clean.indexOf("-");
    const core = (dash >= 0 ? clean.slice(0, dash) : clean).split(".").map((x) => Number(x) || 0);
    const pre = dash >= 0 ? clean.slice(dash + 1).split(".").filter(Boolean) : [];
    return { core, pre };
  };
  const pa = split(a);
  const pb = split(b);
  for (let i = 0; i < Math.max(pa.core.length, pb.core.length); i++) {
    const diff = (pa.core[i] ?? 0) - (pb.core[i] ?? 0);
    if (diff !== 0) return diff > 0;
  }
  if (pa.pre.length === 0 && pb.pre.length === 0) return false;
  if (pa.pre.length === 0) return true;
  if (pb.pre.length === 0) return false;
  for (let i = 0; i < Math.max(pa.pre.length, pb.pre.length); i++) {
    const xa = pa.pre[i];
    const xb = pb.pre[i];
    if (xa === undefined) return false;
    if (xb === undefined) return true;
    if (xa === xb) continue;
    const na = /^\d+$/.test(xa);
    const nb = /^\d+$/.test(xb);
    if (na && nb) return Number(xa) > Number(xb);
    if (na !== nb) return !na;
    return xa > xb;
  }
  return false;
}

/** What went wrong, in a line someone can act on. */
function plain(e: unknown, t?: TranslateFn): string {
  const m = String((e as Error)?.message ?? e);
  if (/Cannot find latest[\w-]*\.yml/.test(m)) return tr(t, "desktop.updates.noSystemUpdate", "The newest release doesn't have this system's update yet.");
  if (/ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ETIMEDOUT|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED/.test(m)) return tr(t, "desktop.updates.noGithubConnection", "No connection to GitHub right now.");
  return m.split("\n")[0].slice(0, 160);
}

function updateMode(): UpdateMode {
  if (!app.isPackaged) return "none";
  if (process.platform === "win32" || process.env.APPIMAGE) return "self";
  if (process.platform === "darwin") {
    try {
      const info = JSON.parse(readFileSync(join(app.getAppPath(), "package.json"), "utf8"));
      return info.etudeDesktop?.macSigned ? "self" : "link";
    } catch {
      return "link";
    }
  }
  // electron-builder marks .deb and .rpm installs; the AUR recipe marks its own as "pacman".
  try {
    return readFileSync(join(process.resourcesPath, "package-type"), "utf8").trim() === "pacman" ? "system" : "link";
  } catch {
    return "link";
  }
}

let state: UpdateState = { mode: "none", version: "", latest: null, ready: false, percent: null, checked: null };
let initialized = false;
let inflight: Promise<UpdateState> | null = null;
let notify: (s: UpdateState) => void = () => {};
let beforeQuitForUpdate: (() => void | Promise<void>) | undefined;
let restarting = false;

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch };
  notify(state);
}

function ensureInitialized() {
  if (initialized) return;
  initialized = true;
  state = { ...state, mode: updateMode(), version: app.getVersion() };
}

export const updateState = () => {
  ensureInitialized();
  return state;
};

export function startUpdates(onChange: (s: UpdateState) => void, t?: TranslateFn, onBeforeQuitForUpdate?: () => void | Promise<void>) {
  notify = onChange;
  if (t) customT = t;
  if (onBeforeQuitForUpdate) beforeQuitForUpdate = onBeforeQuitForUpdate;
  ensureInitialized();
  log(`updates: ${state.mode}`);
  notify(state);
  if (state.mode === "none") return;
  if (state.mode === "self") {
    const { autoUpdater } = updater;
    autoUpdater.logger = { info: (m) => log(`update: ${m}`), warn: (m) => log(`update: ${m}`), error: (m) => log(`update error: ${m}`), debug: () => {} };
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on("update-available", (info) => set({ latest: info.version, percent: 0, error: undefined }));
    autoUpdater.on("download-progress", (p) => set({ percent: Math.round(p.percent) }));
    autoUpdater.on("update-downloaded", (info) => set({ latest: info.version, ready: true, percent: 100 }));
    autoUpdater.on("update-not-available", () => set({ latest: null, error: undefined }));
    autoUpdater.on("error", (e) => set({ error: plain(e) }));
    nativeAutoUpdater.on("before-quit-for-update", () => void beforeQuitForUpdate?.());
  }
  setTimeout(() => void checkForUpdates(false), 10_000);
  setInterval(() => void checkForUpdates(false), EVERY);
}

async function checkRelease(t?: TranslateFn): Promise<UpdateState> {
  const at = new Date().toISOString();
  try {
    const res = await fetch(RELEASE_API, { headers: { Accept: "application/vnd.github+json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(tr(t, "desktop.updates.githubStatus", "GitHub answered {status}", { status: res.status }));
    const tag = String(((await res.json()) as { tag_name?: string }).tag_name ?? "").replace(/^v/, "");
    set({ latest: tag && newer(tag, state.version) ? tag : null, checked: at, error: undefined });
  } catch (e) {
    set({ checked: at, error: plain(e, t) });
  }
  return state;
}

export async function checkForUpdates(force = true, t?: TranslateFn): Promise<UpdateState> {
  ensureInitialized();
  if (state.mode === "none" || state.ready) return state;
  if (inflight) return inflight;
  if (state.mode !== "self") {
    if (!force && state.checked && Date.now() - Date.parse(state.checked) < CHECK_THROTTLE_MS) return state;
    inflight = checkRelease(t).finally(() => {
      inflight = null;
    });
    return inflight;
  }
  inflight = (async () => {
    set({ checked: new Date().toISOString() });
    try {
      const res = await updater.autoUpdater.checkForUpdates();
      res?.downloadPromise?.catch(() => {});
    } catch (e) {
      set({ error: plain(e, t) });
    }
    return state;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

export async function restartToUpdate(onBeforeQuit?: () => void | Promise<void>): Promise<void> {
  if (!state.ready || restarting) return;
  restarting = true;
  try {
    await (onBeforeQuit ?? beforeQuitForUpdate)?.();
    updater.autoUpdater.quitAndInstall();
  } catch (e) {
    restarting = false;
    throw e;
  }
}
