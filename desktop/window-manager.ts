import { app, BrowserWindow, dialog, screen, type BrowserWindowConstructorOptions } from "electron";
import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { Engine } from "./engine.ts";
import type { DesktopI18n } from "./i18n.ts";
import { windowBounds } from "./window-bounds.ts";
import { log } from "./log.ts";

export const PAGES = pathToFileURL(join(import.meta.dirname, "pages")).href + "/";
const DEFAULT_BG = "#070707";
const clampZoom = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(2, Math.max(0.5, n)) * 100) / 100 : 1;
};
interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized?: boolean;
  bg?: string;
  zoom?: number;
  locale?: string;
}

const statePath = () => join(app.getPath("userData"), "window.json");

export function loadState(): WindowState {
  try {
    const s = JSON.parse(readFileSync(statePath(), "utf8"));
    return {
      x: s.x, y: s.y, width: s.width, height: s.height,
      maximized: !!s.maximized,
      bg: /^#[0-9a-f]{6}$/i.test(s.bg) ? s.bg : undefined,
      zoom: typeof s.zoom === "number" && Number.isFinite(s.zoom) ? clampZoom(s.zoom) : undefined,
      locale: typeof s.locale === "string" ? s.locale : undefined,
    };
  } catch {
    return { width: 1180, height: 800 };
  }
}

/** `path` with ?window=: "new" starts that window empty, "extra" keeps what it had (web/src/lib/window-store.ts). */
function withWindow(path: string, kind: "new" | "extra"): string {
  const u = new URL("http://etude" + path);
  u.searchParams.set("window", kind);
  return u.pathname + u.search + u.hash;
}

/** Where a window is in the engine, without the password, to come back to after a restart. */
export function currentPath(w: BrowserWindow | null, source: Engine | null): string {
  const url = w?.webContents.getURL() ?? "";
  if (!source?.contains(url)) return "/";
  const u = new URL(url);
  u.searchParams.delete("token");
  return u.pathname + u.search + u.hash;
}

interface WindowHost {
  engine(): Engine | null;
  i18n: DesktopI18n;
  options: BrowserWindowConstructorOptions;
  protectNavigation(w: BrowserWindow): void;
  cancelQuit(): void;
  keepForReport(kind: string, error: unknown): void;
}

export function createWindowManager(host: WindowHost) {
  const { i18n, keepForReport } = host;
  const dt = i18n.t;

  /** The main window. */
  let win: BrowserWindow | null = null;
  /** The windows opened after it. */
  const extras = new Set<BrowserWindow>();
  const allWindows = () => [win, ...extras].filter((w): w is BrowserWindow => !!w && !w.isDestroyed());
  /** The window in front (the menu's commands act on it). */
  const front = (): BrowserWindow | null => {
    const f = BrowserWindow.getFocusedWindow();
    return f && allWindows().includes(f) ? f : (win ?? allWindows()[0] ?? null);
  };
  let bg = DEFAULT_BG;
  let zoomFactor = 1;
  let showingStarting = false;
  /** Whether the page in each window (by its webContents id) opens web links as Notebook tabs (it says so through the bridge). */
  const webLinks = new Map<number, boolean>();

  let saveTimer: ReturnType<typeof setTimeout> | null = null;
  let saveSeq = 0;
  let pendingWrite: Promise<void> = Promise.resolve();

  function serializeState(w: BrowserWindow): string {
    const locale = i18n.pref();
    return JSON.stringify({ ...w.getNormalBounds(), maximized: w.isMaximized(), bg, ...(zoomFactor !== 1 ? { zoom: zoomFactor } : {}), ...(locale !== "auto" ? { locale } : {}) });
  }

  function saveStateSync(w: BrowserWindow) {
    if (w !== win || w.isDestroyed()) return;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    const seq = ++saveSeq;
    let payload: string;
    try {
      payload = serializeState(w);
    } catch (error) {
      log(`could not save window state: ${(error as Error).message}`);
      return;
    }
    const target = statePath();
    const tmp = `${target}.${seq}.sync.tmp`;
    try {
      writeFileSync(tmp, payload);
      renameSync(tmp, target);
    } catch (error) {
      try {
        writeFileSync(target, payload);
      } catch {}
      log(`could not save window state: ${(error as Error).message}`);
    }
    // If an older async write was already in flight, ensure this final payload wins if the process stays alive.
    pendingWrite = pendingWrite.then(async () => {
      if (seq !== saveSeq) return;
      const finalTmp = `${target}.${seq}.final.tmp`;
      try {
        await writeFile(finalTmp, payload);
        if (seq !== saveSeq) {
          await unlink(finalTmp).catch(() => {});
          return;
        }
        await rename(finalTmp, target);
      } catch {
        await unlink(finalTmp).catch(() => {});
      }
    });
  }

  function scheduleSaveState(w: BrowserWindow) {
    if (w !== win || w.isDestroyed()) return;
    if (saveTimer) clearTimeout(saveTimer);
    const seq = ++saveSeq;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      if (seq !== saveSeq || w !== win || w.isDestroyed()) return;
      let payload: string;
      try {
        payload = serializeState(w);
      } catch (error) {
        log(`could not save window state: ${(error as Error).message}`);
        return;
      }
      pendingWrite = pendingWrite.then(async () => {
        if (seq !== saveSeq) return;
        const target = statePath();
        const tmp = `${target}.${seq}.tmp`;
        try {
          await writeFile(tmp, payload);
          if (seq !== saveSeq) {
            await unlink(tmp).catch(() => {});
            return;
          }
          await rename(tmp, target);
        } catch (error) {
          await unlink(tmp).catch(() => {});
          log(`could not save window state: ${(error as Error).message}`);
        }
      });
    }, 250);
    saveTimer.unref?.();
  }

  function applyZoomFactor(factor: unknown) {
    zoomFactor = clampZoom(factor);
    for (const w of allWindows()) {
      w.webContents.setZoomFactor(zoomFactor);
      w.webContents.send("etude:zoom", zoomFactor);
    }
    if (win && !win.isDestroyed()) scheduleSaveState(win);
  }

  /** Another window showing `path` in the engine, a little below and right of the one in front, the same size. */
  function openWindow(path: string) {
    if (!win) return createWindow();
    createWindow(path);
  }

  function createWindow(extraPath?: string, preloadedState?: WindowState) {
    const extra = extraPath !== undefined;
    const from = extra ? front()?.getNormalBounds() : undefined;
    const state: WindowState = from ? { x: from.x + 32, y: from.y + 32, width: from.width, height: from.height } : (preloadedState ?? loadState());
    if (!extra) {
      bg = state.bg ?? DEFAULT_BG;
      if (state.zoom !== undefined) zoomFactor = state.zoom;
    }
    const w = new BrowserWindow({
      ...windowBounds(state, screen.getAllDisplays().map((d) => d.workArea), screen.getPrimaryDisplay().workArea),
      ...host.options,
      backgroundColor: bg,
    });
    if (extra) extras.add(w);
    else win = w;
    if (state.maximized) w.maximize();
    w.once("ready-to-show", () => w.show());
    w.on("close", () => saveStateSync(w));
    w.on("resize", () => scheduleSaveState(w));
    w.on("move", () => scheduleSaveState(w));
    w.on("maximize", () => scheduleSaveState(w));
    w.on("unmaximize", () => scheduleSaveState(w));
    const wc = w.webContents;
    wc.on("will-prevent-unload", (event) => {
      const choice = dialog.showMessageBoxSync(w, {
        type: "warning",
        message: dt("editor.common.unsavedChanges"),
        detail: dt("editor.typeEditor.leaveTitle"),
        buttons: [dt("editor.typeEditor.keepEditing"), dt("editor.common.discard")],
        defaultId: 0,
        cancelId: 0,
      });
      // In Electron preventing this event allows the requested unload to continue.
      if (choice === 1) event.preventDefault();
      else host.cancelQuit();
    });
    const id = wc.id;
    wc.setZoomFactor(zoomFactor);
    wc.on("did-finish-load", () => wc.setZoomFactor(zoomFactor));
    w.on("closed", () => {
      webLinks.delete(id);
      extras.delete(w);
      if (win !== w) return;
      // The main window closed with others still open: the oldest of them becomes the main one.
      win = [...extras][0] ?? null;
      if (win) extras.delete(win);
    });

    // Recover just this window. Restarting the engine would interrupt edits in other windows.
    let lastRecovery = 0;
    wc.on("render-process-gone", (_e, d) => {
      if (d.reason === "clean-exit") return;
      keepForReport("desktop.renderer", { message: `the window stopped (${d.reason}, exit code ${d.exitCode})` });
      setImmediate(async () => {
        const needsReload = () => !w.isDestroyed() && !wc.isDestroyed() && wc.isCrashed() && host.engine()?.contains(wc.getURL());
        if (!needsReload()) return;
        if (Date.now() - lastRecovery < 60_000) {
          const choice = await dialog.showMessageBox(w, {
            type: "warning",
            message: dt("desktop.page.stoppedTitle"),
            detail: dt("desktop.page.stoppedTwiceDetail", { code: d.exitCode }),
            buttons: [dt("desktop.page.tryAgain"), dt("desktop.integrate.notNow")],
            cancelId: 1,
          });
          if (choice.response !== 0 || !needsReload()) return;
        }
        lastRecovery = Date.now();
        wc.reload();
      });
    });
    wc.on("did-change-theme-color", (_e, color) => {
      if (color && /^#[0-9a-f]{6}$/i.test(color)) bg = color;
    });
    host.protectNavigation(w);
    const engine = host.engine();
    if (extra && engine) void w.loadURL(engine.url(withWindow(extraPath, "new"))).catch(() => {});
    else showPage("starting.html", {}, w);
  }

  function showPage(name: string, params: Record<string, string> = {}, w: BrowserWindow | null = win) {
    if (w === win) showingStarting = name === "starting.html";
    const base: Record<string, string> = {
      bg,
      lang: i18n.langAttr(),
      ...(name === "starting.html" ? { starting: dt("desktop.page.starting") } : {}),
      ...(name === "error.html" ? { retry: dt("desktop.page.tryAgain"), logs: dt("desktop.page.showLogs") } : {}),
      ...params,
    };
    void w?.loadURL(PAGES + name + "?" + new URLSearchParams(base)).catch(() => {});
  }

  /** In every window: none of them can show Etude without the engine. */
  function showError(title: string, detail: string) {
    for (const w of allWindows()) showPage("error.html", { title, detail }, w);
  }

  async function showEngine(engine: Engine, previous: Engine | null, path: string) {
    // The other windows come back to where they were, with their tabs (the engine may be at a new address).
    for (const w of extras) if (!w.isDestroyed()) void w.loadURL(engine.url(withWindow(currentPath(w, previous), "extra"))).catch(() => {});
    showingStarting = false;
    await win?.loadURL(engine.url(path));
  }

  return {
    createWindow, openWindow, showEngine, showPage, showError, front, allWindows, webLinks, applyZoomFactor,
    get main() { return win; },
    get showingStarting() { return showingStarting; },
    get zoomFactor() { return zoomFactor; },
    save() { if (win && !win.isDestroyed()) scheduleSaveState(win); },
  };
}
export type WindowManager = ReturnType<typeof createWindowManager>;
