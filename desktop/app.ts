// The Etude desktop app: windows showing the engine (`etude serve` from this folder), plus the few things a browser
// tab can't do. The first window is the main one (its size and place are kept, errors show there); New window
// (File, Ctrl+Shift+N, the page's right-click menu) opens more, each with its own tabs (web/src/lib/window-store.ts).
// Card frames keep exactly the access they have in a browser.
import { app, BrowserWindow, dialog, ipcMain, Menu, screen, session, shell, systemPreferences, type IpcMainInvokeEvent, type MenuItemConstructorOptions } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { commandState, installCommand, refreshAppImageCommand } from "./command.ts";
import { Engine } from "./engine.ts";
import { probeAt, remoteOrigin } from "./find.ts";
import { createDesktopI18n, type DesktopI18n } from "./i18n.ts";
import { localizeMenuRoles } from "./menu-i18n.ts";
import { StartupError, startupErrorMessage } from "./startup-error.ts";
import { offerAppMenuEntry, offerApplicationsFolder, remoteSetting } from "./integrate.ts";
import { log, logDir, logEngine } from "./log.ts";
import { loginShellEnv } from "./shell-env.ts";
import { checkForUpdates, restartToUpdate, startUpdates, updateState } from "./updates.ts";
import { focusedWebTab, followScheme, holdWebTabs, openWebOutside, protectWeb } from "./web.ts";
import { windowBounds } from "./window-bounds.ts";

const HERE = import.meta.dirname;
const ROOT = join(HERE, "..");
const PAGES = pathToFileURL(join(HERE, "pages")).href + "/";
const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const DEFAULT_BG = "#070707";
const isMac = process.platform === "darwin";
/** What Etude's own pages may use (plus audio-only microphone for Ask dictation). Camera, location, notifications and card frames stay refused. */
const PERMISSIONS = new Set(["clipboard-read", "clipboard-sanitized-write", "fullscreen", "midi", "midiSysex"]);
const isAudioMedia = (permission: string, mediaTypes?: string[]) =>
  permission === "media" && (!mediaTypes?.length || mediaTypes.every((m) => m === "audio"));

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
let engine: Engine | null = null;
let env: Record<string, string | undefined> = process.env;
let bg = DEFAULT_BG;
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;
const clampZoom = (v: unknown) => {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? Math.round(Math.min(2, Math.max(0.5, n)) * 100) / 100 : 1;
};
let zoomFactor = 1;
let i18n: DesktopI18n = createDesktopI18n({
  root: ROOT,
  systemLocales: () => ["en"],
  allowPseudo: !app.isPackaged,
});
const dt = (key: string, params?: Record<string, string | number | boolean | null | undefined>) => i18n.t(key, params);
let booting = false;
let quitting = false;
let showingStarting = false;
let lastCrash = 0;
let watching: NodeJS.Timeout | null = null;
/** Whether the page in each window (by its webContents id) opens web links as Notebook tabs (it says so through the bridge). */
const webLinks = new Map<number, boolean>();

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const w = front();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  });
  app.on("window-all-closed", () => app.quit());
  // A renderer can still cancel beforeunload during Quit. Keep the engine available
  // for Save until every window has actually agreed to close.
  app.on("will-quit", (e) => {
    if (quitting || !engine?.owned) return stopEngine();
    quitting = true;
    e.preventDefault();
    const headers: Record<string, string> = { "content-type": "application/json" };
    if (engine.token) headers.authorization = `Bearer ${engine.token}`;
    fetch(`${engine.origin}/api/telemetry/session/end`, {
      method: "POST",
      headers,
      body: JSON.stringify({ reason: "close", flush: true }),
      signal: AbortSignal.timeout(600),
    })
      .catch(() => {})
      .finally(() => {
        stopEngine();
        app.quit();
      });
  });
  app.setAboutPanelOptions({ applicationName: "Etude", applicationVersion: VERSION, website: "https://etude.study" });
  app.whenReady().then(async () => {
    log(`Etude ${VERSION} starting (Electron ${process.versions.electron}, ${process.platform})`);
    // Start slow external probes (login shell env, remote server reachability) immediately so they run
    // concurrently with i18n, window creation, and first paint of starting.html.
    const shellEnvTask = loginShellEnv();
    const configuredRemote = remoteOrigin(process.env.ETUDE_REMOTE ?? remoteSetting());
    const remoteProbeTask = configuredRemote ? probeAt(configuredRemote).catch(() => null) : null;
    const applyShellEnv = (shellEnv: Record<string, string> | null) => {
      if (!shellEnv) return;
      env = { ...shellEnv, ...process.env, PATH: shellEnv.PATH ?? process.env.PATH };
      log(`took PATH and ${Object.keys(shellEnv).length - 1} other settings from the login shell`);
    };

    const initialState = loadState();
    i18n = createDesktopI18n({
      root: ROOT,
      systemLocales: () => {
        const list = typeof app.getPreferredSystemLanguages === "function" ? app.getPreferredSystemLanguages() : [];
        return list.length ? list : [app.getLocale()];
      },
      allowPseudo: !app.isPackaged,
      initialPref: initialState.locale,
    });
    protect();
    answer();
    Menu.setApplicationMenu(menu());
    createWindow(undefined, initialState);
    if (await offerApplicationsFolder(win!)) return;

    startUpdates((s) => allWindows().forEach((w) => w.webContents.send("etude:update", s)), undefined, prepareForUpdateQuit);

    // If a configured remote server is already reachable, connect immediately without blocking on login-shell env.
    const remoteReady = remoteProbeTask ? (await remoteProbeTask)?.kind === "etude" : false;
    if (remoteReady) {
      void shellEnvTask.then(applyShellEnv);
    } else {
      // What the app was given wins (the session's display, a test's ETUDE_HOME); the shell adds the rest, and its fuller PATH.
      applyShellEnv(await shellEnvTask);
    }
    await boot();
    // Niceties: if one fails, Etude still works.
    try {
      refreshAppImageCommand();
      if (win) await offerAppMenuEntry(win, ROOT);
    } catch (e) {
      log(`couldn't fit into the system: ${(e as Error).message}`);
    }
  });
}

// ---------------------------------------------------------------- engine

/** Starts (or reuses) the engine and shows `path` in it. */
async function boot(path = "/", previous = engine) {
  if (booting || !win) return;
  booting = true;
  stopEngine();
  if (!showingStarting) showPage("starting.html");
  try {
    if (!app.isPackaged && !existsSync(join(ROOT, "web", "dist", "index.html")))
      throw new StartupError("webNotBuilt", `The web app isn't built yet. Run \`npm run build\` in ${ROOT}, then try again.`, { command: "`npm run build`", root: ROOT });
    engine = await Engine.start({ root: ROOT, env, log, output: logEngine, remote: remoteOrigin(env.ETUDE_REMOTE ?? remoteSetting()) });
    engine.onExit = stopped;
    Menu.setApplicationMenu(menu());
    log(engine.owned ? `engine ${engine.version} ready at ${engine.origin}` : engine.remote ? `using the Etude at ${engine.origin} (${engine.version}, ${engine.collection})` : `using the engine already running at ${engine.origin} (${engine.version}) for the same collection`);
    if (!engine.owned) watch(engine);
    // The other windows come back to where they were, with their tabs (the engine may be at a new address).
    for (const w of extras) if (!w.isDestroyed()) void w.loadURL(engine.url(withWindow(currentPath(w, previous), "extra"))).catch(() => {});
    showingStarting = false;
    await win?.loadURL(engine.url(path));
  } catch (e) {
    log(`couldn't start: ${(e as Error).message}`);
    showError(dt("desktop.page.couldNotStartTitle"), startupErrorMessage(e, dt));
  } finally {
    booting = false;
  }
}

// ---------------------------------------------------------------- error reports
// Errors in this main process (and an engine that stopped by itself) are kept in userData until the window opens; the
// page hands them to the engine as anonymous reports, which go out only if Settings → Privacy allows
// (web/src/lib/telemetry.ts, src/core/telemetry.ts). Native crashes of Electron itself aren't covered.
const pendingPath = () => join(app.getPath("userData"), "telemetry-pending.json");
type Pending = { kind: string; message: string; stack?: string };
function readPending(): Pending[] {
  try {
    const j = JSON.parse(readFileSync(pendingPath(), "utf8"));
    return Array.isArray(j) ? j.slice(-20) : [];
  } catch {
    return [];
  }
}
function keepForReport(kind: string, err: unknown) {
  try {
    const e = err as { name?: string; message?: string; stack?: string };
    const list = readPending();
    list.push({ kind, message: String(e?.message ? `${e.name && e.name !== "Error" ? e.name + ": " : ""}${e.message}` : err).slice(0, 2000), stack: String(e?.stack ?? "").slice(0, 16_000) });
    writeFileSync(pendingPath(), JSON.stringify(list.slice(-20)));
  } catch {}
}
process.on("uncaughtException", (err) => {
  log(`uncaught exception in the main process: ${err?.stack ?? err}`);
  keepForReport("desktop.main", err);
});
process.on("unhandledRejection", (reason) => {
  log(`unhandled rejection in the main process: ${(reason as Error)?.stack ?? reason}`);
  keepForReport("desktop.rejection", reason);
});

/** The engine this app started stopped by itself. */
function stopped(code: number) {
  const path = currentPath();
  const previous = engine;
  engine = null;
  if (code === 75) {
    log("the engine is restarting after an update");
    return void boot(path, previous);
  }
  log(`the engine stopped (exit code ${code})`);
  keepForReport("engine.exit", { message: `the engine stopped by itself (exit code ${code})` });
  if (Date.now() - lastCrash > 60_000) {
    lastCrash = Date.now();
    return void boot(path, previous);
  }
  showError(dt("desktop.page.stoppedTitle"), dt("desktop.page.stoppedTwiceDetail", { code }));
}

/** An engine started in a terminal (or on another computer) can stop at any time; show it instead of a page that no longer answers. */
function watch(e: Engine) {
  let misses = 0;
  const schedule = () => {
    watching = setTimeout(async () => {
      watching = null;
      if (engine !== e) return;
      const res = await probeAt(e.origin);
      if (engine !== e) return;
      if (res.kind === "etude") {
        misses = 0;
        schedule();
        return;
      }
      // Another computer gets a few tries: a network that blinks shouldn't close the window.
      if (e.remote && ++misses < 3) {
        schedule();
        return;
      }
      stopEngine();
      if (e.remote) showError(dt("desktop.page.remoteNotAnsweringTitle", { host: new URL(e.origin).hostname.split(".")[0] }), dt("desktop.page.remoteNotAnsweringDetail", { origin: e.origin }));
      else showError(dt("desktop.page.terminalEngineStoppedTitle"), dt("desktop.page.terminalEngineStoppedDetail"));
    }, 5000);
  };
  schedule();
}

function stopEngine() {
  if (watching) clearTimeout(watching);
  watching = null;
  if (engine?.owned) engine.stop();
  engine = null;
}

/** Let updater exits skip the async flush once the windows have closed. */
function prepareForUpdateQuit() {
  quitting = true;
}

// ---------------------------------------------------------------- window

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

function loadState(): WindowState {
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

function saveState(w: BrowserWindow) {
  if (w !== win) return;
  try {
    const locale = i18n.pref();
    writeFileSync(statePath(), JSON.stringify({ ...w.getNormalBounds(), maximized: w.isMaximized(), bg, ...(zoomFactor !== 1 ? { zoom: zoomFactor } : {}), ...(locale !== "auto" ? { locale } : {}) }));
  } catch {}
}

function applyZoomFactor(factor: number, broadcast = true) {
  zoomFactor = clampZoom(factor);
  for (const w of allWindows()) {
    w.webContents.setZoomFactor(zoomFactor);
    if (broadcast) w.webContents.send("etude:zoom", zoomFactor);
  }
  if (win && !win.isDestroyed()) saveState(win);
}

/** `path` with ?window=: "new" starts that window empty, "extra" keeps what it had (web/src/lib/window-store.ts). */
function withWindow(path: string, kind: "new" | "extra"): string {
  const u = new URL("http://etude" + path);
  u.searchParams.set("window", kind);
  return u.pathname + u.search + u.hash;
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
    // Narrower or shorter than the desktop layout holds (about 480×400), Minimi's squished face takes over.
    minWidth: 200,
    minHeight: 220,
    title: "Etude",
    backgroundColor: bg,
    show: false,
    autoHideMenuBar: !isMac,
    icon: isMac ? undefined : join(ROOT, "web", "dist", "icon-512.png"),
    webPreferences: {
      preload: join(HERE, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      // A spellchecker would underline a misspelled answer before it's graded.
      spellcheck: false,
      // Listening cards play their audio as the card appears.
      autoplayPolicy: "no-user-gesture-required",
      // Web pages in Notebook tabs (web.ts keeps each one an ordinary, separate browser page).
      webviewTag: true,
    },
  });
  if (extra) extras.add(w);
  else win = w;
  if (state.maximized) w.maximize();
  w.once("ready-to-show", () => w.show());
  w.on("close", () => saveState(w));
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
    else quitting = false;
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

  // The window's renderer crashing (out of memory, a GPU fault) is kept for an anonymous report too.
  wc.on("render-process-gone", (_e, d) => {
    if (d.reason !== "clean-exit") keepForReport("desktop.renderer", { message: `the window stopped (${d.reason}, exit code ${d.exitCode})` });
  });
  wc.on("did-change-theme-color", (_e, color) => {
    if (color && /^#[0-9a-f]{6}$/i.test(color)) bg = color;
  });
  // Etude's pages stay in the window. A web link goes to the Notebook as a web tab (which may hand it back to the
  // browser: Settings, or no Notebook to show it); anything else opens outside. Untrusted engine routes (frames,
  // media, raw files) never load as a top-level app page.
  wc.setWindowOpenHandler(({ url }) => {
    if (isTrustedEnginePage(url)) void wc.loadURL(url);
    else if (webLinks.get(wc.id) && /^https?:\/\//i.test(url) && isTrustedEnginePage(wc.getURL()) && !engine?.contains(url)) wc.send("etude:web-open", { url, guest: null });
    else if (!engine?.contains(url)) openOutside(url);
    return { action: "deny" };
  });
  // The page says when it takes web links (a Notebook that can show them, Settings allowing); a new page hasn't yet.
  wc.on("did-navigate", () => webLinks.set(wc.id, false));
  holdWebTabs(w, (url) => !!engine?.contains(url) || url.startsWith(PAGES), openOutside);
  const keepInside = (e: { preventDefault(): void }, url: string) => {
    if (isOwnPage(url)) return;
    e.preventDefault();
    if (!engine?.contains(url)) openOutside(url);
  };
  wc.on("will-navigate", keepInside);
  wc.on("will-redirect", keepInside);
  // Card/plugin/course frames stay on Etude's origin (the main frame is handled above); direct video embed iframes
  // on the trusted main app page may load YouTube (privacy-enhanced) or Vimeo players.
  wc.on("will-frame-navigate", (e) => {
    if (e.isMainFrame || isOwnPage(e.url) || !!engine?.contains(e.url) || /^about:(blank|srcdoc)$/.test(e.url)) return;
    const fromTrustedParent = e.frame?.parent === wc.mainFrame && isTrustedEnginePage(wc.mainFrame.url);
    const fromUntrustedFrame =
      (!!e.frame?.url && !!engine?.contains(e.frame.url) && isUntrustedEnginePath(e.frame.url)) ||
      (!!e.initiator?.url && !!engine?.contains(e.initiator.url) && isUntrustedEnginePath(e.initiator.url));
    if (fromTrustedParent && !fromUntrustedFrame && isAllowedVideoEmbed(e.url)) return;
    e.preventDefault();
    log(`stopped a card frame navigating away (${e.url.split(":")[0]}:)`);
  });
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

const UNTRUSTED_ENGINE_PREFIXES = [
  "/frame",
  "/frame-home",
  "/frame-plugin",
  "/frame-course",
  "/frame-doc",
  "/media",
  "/type-assets",
  "/api/folders/raw",
  "/api/account/covers",
];

/** Untrusted sandboxed frames, media, and raw file routes on the engine origin: never allowed as a top-level app page, permission holder, or IPC sender. */
function isUntrustedEnginePath(url: string): boolean {
  let path: string;
  try {
    path = decodeURIComponent(new URL(url).pathname).replace(/\/+/g, "/").toLowerCase();
  } catch {
    return true;
  }
  return UNTRUSTED_ENGINE_PREFIXES.some((p) => path === p || path.startsWith(p + "/"));
}

const isAllowedVideoEmbed = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.origin === "https://www.youtube-nocookie.com" || u.origin === "https://player.vimeo.com";
  } catch {
    return false;
  }
};

const isTrustedEnginePage = (url: string) => !!engine?.contains(url) && !isUntrustedEnginePath(url);
const isOwnPage = (url: string) => url.startsWith(PAGES) || isTrustedEnginePage(url);

/** Where a window is in the engine, without the password, to come back to after a restart. */
function currentPath(w: BrowserWindow | null = win, source = engine): string {
  const url = w?.webContents.getURL() ?? "";
  if (!source?.contains(url)) return "/";
  const u = new URL(url);
  u.searchParams.delete("token");
  return u.pathname + u.search + u.hash;
}

function openOutside(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return;
  }
  if (!["http:", "https:", "mailto:"].includes(u.protocol)) return log(`refused to open a ${u.protocol} link`);
  void shell.openExternal(u.toString());
}

// ---------------------------------------------------------------- permissions and the bridge

function allowPermissionRequest(permission: string, done: (grant: boolean) => void, mediaTypes?: string[]) {
  if (isAudioMedia(permission, mediaTypes)) {
    if (isMac) {
      void systemPreferences.askForMediaAccess("microphone").then(
        (ok) => done(ok),
        () => done(false),
      );
      return;
    }
    return done(true);
  }
  done(PERMISSIONS.has(permission));
}

function allowPermissionCheck(permission: string, mediaType?: string): boolean {
  if (permission === "media") {
    if (mediaType === "video") return false;
    if (!isMac) return true;
    const status = systemPreferences.getMediaAccessStatus("microphone");
    return status !== "denied" && status !== "restricted";
  }
  return PERMISSIONS.has(permission);
}

function protect() {
  protectWeb((url) => !!engine?.contains(url));
  const ses = session.defaultSession;
  ses.setPermissionRequestHandler((_wc, permission, done, details) => (details.isMainFrame && isTrustedEnginePage(details.requestingUrl) ? allowPermissionRequest(permission, done, "mediaTypes" in details ? details.mediaTypes : undefined) : done(false)));
  // Card frames and media/raw-file routes share the engine's origin, so top-frame + trusted app path keeps them out.
  ses.setPermissionCheckHandler((wc, permission, origin, details) => details.isMainFrame && isTrustedEnginePage(details.requestingUrl || wc?.getURL() || origin) && allowPermissionCheck(permission, "mediaType" in details ? details.mediaType : undefined));
}

/** The requests in preload.cjs, taken only from a window's top frame showing Etude or the app's own pages. */
function answer() {
  const fromWindow = (e: IpcMainInvokeEvent): BrowserWindow | null =>
    allWindows().find((w) => e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame && isOwnPage(e.senderFrame.url)) ?? null;
  // What keepForReport kept, handed over once (and cleared) when the page starts.
  ipcMain.handle("etude:telemetry-pending", (e) => {
    if (!fromWindow(e)) return [];
    const list = readPending();
    try {
      writeFileSync(pendingPath(), "[]");
    } catch {}
    return list;
  });
  ipcMain.handle("etude:retry", (e) => {
    if (fromWindow(e)) void boot();
  });
  ipcMain.handle("etude:show-logs", (e) => {
    if (fromWindow(e)) void shell.openPath(logDir());
  });
  ipcMain.handle("etude:update-status", (e, check: unknown) => (fromWindow(e) ? (check ? checkForUpdates(true) : updateState()) : null));
  ipcMain.handle("etude:update-restart", (e) => {
    if (fromWindow(e)) restartToUpdate(prepareForUpdateQuit);
  });
  ipcMain.handle("etude:command-status", (e) => (fromWindow(e) ? commandState(env) : null));
  ipcMain.handle("etude:command-install", async (e) => {
    if (!fromWindow(e)) return null;
    try {
      return await installCommand(env);
    } catch (err) {
      log(`couldn't install the etude command: ${(err as Error).message}`);
      return { ...commandState(env), error: (err as Error).message };
    }
  });
  ipcMain.handle("etude:web-links", (e, on: unknown) => {
    if (fromWindow(e)) webLinks.set(e.sender.id, on === true);
  });
  // Pages in web tabs show their dark or light look with Etude's theme (Google, GitHub… read prefers-color-scheme).
  ipcMain.handle("etude:web-scheme", (e, s: unknown) => {
    if (fromWindow(e) && (s === "light" || s === "dark" || s === "system")) followScheme(s);
  });
  ipcMain.handle("etude:web-outside", (e, url: unknown) => {
    if (fromWindow(e)) openWebOutside(url);
  });
  // Another window, showing an address in the engine ("/notes?id=…").
  ipcMain.handle("etude:new-window", (e, path: unknown) => {
    if (fromWindow(e) && typeof path === "string" && /^\/(?!\/)/.test(path) && path.length < 4000 && !isUntrustedEnginePath(`http://etude${path}`)) openWindow(path);
  });
  ipcMain.handle("etude:zoom-get", (e) => (fromWindow(e) ? zoomFactor : 1));
  ipcMain.handle("etude:zoom-set", (e, factor: unknown) => {
    if (!fromWindow(e)) return zoomFactor;
    applyZoomFactor(clampZoom(factor));
    return zoomFactor;
  });
  ipcMain.handle("etude:locale-get", (e) => {
    if (!fromWindow(e)) return { pref: "auto", system: "en" };
    return { pref: i18n.pref(), system: app.getLocale(), allowPseudo: !app.isPackaged };
  });
  ipcMain.handle("etude:locale-set", (e, next: unknown) => {
    if (!fromWindow(e)) return { pref: i18n.pref(), locale: i18n.locale() };
    const updated = i18n.setPref(typeof next === "string" ? next : "auto");
    Menu.setApplicationMenu(menu());
    if (win && !win.isDestroyed()) saveState(win);
    for (const w of allWindows()) w.webContents.send("etude:locale", updated);
    return updated;
  });
  ipcMain.handle("etude:pick-folder", async (e) => {
    const w = fromWindow(e);
    if (!w) return null;
    // A folder picked here is this computer's, and the collection is on the other one.
    if (engine?.remote) {
      await dialog.showMessageBox(w, { type: "info", message: dt("desktop.dialog.remoteFolderTitle"), detail: dt("desktop.dialog.remoteFolderDetail", { origin: engine.origin }) });
      return null;
    }
    const r = await dialog.showOpenDialog(w, { properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
}

// ---------------------------------------------------------------- menus

/** Shows an Etude screen in the window in front: inside the running app when it's open, else by loading it. */
function go(path: string) {
  const win = front();
  if (!win || !engine) return;
  if (engine.contains(win.webContents.getURL())) void win.webContents.executeJavaScript(`history.pushState(null, "", ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent("popstate"))`);
  else void win.loadURL(engine.url(path));
}

function reload() {
  const win = front();
  if (win && engine?.contains(win.webContents.getURL())) win.webContents.reload();
  else void boot();
}

/** Zoom: the Notebook's focused pane when the page takes it, else the whole window (saved across launches). */
async function zoom(by: 1 | -1 | 0, whole = false) {
  const wc = front()?.webContents;
  if (!wc) return;
  if (!whole && engine?.contains(wc.getURL())) {
    const done = await wc.executeJavaScript(`globalThis.etudePaneZoom ? globalThis.etudePaneZoom(${by}) : false`).catch(() => false);
    if (done === true) return;
  }
  const next =
    by === 0
      ? 1
      : by > 0
        ? (ZOOM_STEPS.find((s) => s > zoomFactor + 0.005) ?? 2)
        : ([...ZOOM_STEPS].reverse().find((s) => s < zoomFactor - 0.005) ?? 0.5);
  applyZoomFactor(next);
}

function menu(): Menu {
  const settings: MenuItemConstructorOptions = { label: isMac ? dt("desktop.menu.settingsMac") : dt("desktop.menu.settings"), accelerator: "CmdOrCtrl+,", click: () => go("/settings") };
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{ label: "Etude", submenu: [{ role: "about" }, { type: "separator" }, settings, { type: "separator" }, { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] } as MenuItemConstructorOptions]
      : []),
    {
      label: dt("desktop.menu.file"),
      submenu: [
        // The Notebook starts empty in it (a New tab); other screens open as they are.
        { label: dt("desktop.menu.newWindow"), accelerator: "CmdOrCtrl+Shift+N", click: () => openWindow(currentPath(front()).startsWith("/notes") ? "/notes" : currentPath(front()).split("?")[0]) },
        { type: "separator" },
        { label: dt("desktop.menu.openInBrowser"), accelerator: "CmdOrCtrl+Shift+O", click: () => engine && void shell.openExternal(engine.url(currentPath(front()))) },
        { label: dt("desktop.menu.showCollectionFolder"), enabled: !!engine && !engine.remote, click: () => engine && !engine.remote && shell.showItemInFolder(engine.collection) },
        ...(isMac ? [] : ([{ type: "separator" }, settings] as MenuItemConstructorOptions[])),
        { type: "separator" },
        isMac ? { role: "close" } : { role: "quit" },
      ],
    },
    { role: "editMenu" },
    {
      label: dt("desktop.menu.view"),
      submenu: [
        // With a web tab's page in front (it has the keyboard), these act on the page.
        { label: dt("desktop.menu.reload"), accelerator: "CmdOrCtrl+R", click: () => (focusedWebTab() ? focusedWebTab()!.reload() : reload()) },
        { label: dt("desktop.menu.back"), accelerator: isMac ? "Cmd+[" : "Alt+Left", click: () => (focusedWebTab() ?? front()?.webContents)?.navigationHistory.goBack() },
        { label: dt("desktop.menu.forward"), accelerator: isMac ? "Cmd+]" : "Alt+Right", click: () => (focusedWebTab() ?? front()?.webContents)?.navigationHistory.goForward() },
        { type: "separator" },
        // In the Notebook these zoom the pane you're in; elsewhere (and with the App items) the whole window.
        { label: dt("desktop.menu.actualSize"), accelerator: "CmdOrCtrl+0", click: () => void zoom(0) },
        { label: dt("desktop.menu.zoomIn"), accelerator: "CmdOrCtrl+Plus", click: () => void zoom(1) },
        { label: dt("desktop.menu.zoomIn"), accelerator: "CmdOrCtrl+=", visible: false, click: () => void zoom(1) },
        { label: dt("desktop.menu.zoomOut"), accelerator: "CmdOrCtrl+-", click: () => void zoom(-1) },
        {
          label: dt("desktop.menu.zoomWholeApp"),
          submenu: [
            { label: dt("desktop.menu.actualSize"), accelerator: "CmdOrCtrl+Alt+0", click: () => void zoom(0, true) },
            { label: dt("desktop.menu.zoomIn"), accelerator: "CmdOrCtrl+Alt+=", click: () => void zoom(1, true) },
            { label: dt("desktop.menu.zoomOut"), accelerator: "CmdOrCtrl+Alt+-", click: () => void zoom(-1, true) },
          ],
        },
        { type: "separator" },
        { role: "togglefullscreen" },
        { type: "separator" },
        { role: "toggleDevTools" },
      ],
    },
    { role: "windowMenu" },
    {
      role: "help",
      submenu: [
        { label: dt("desktop.menu.website"), click: () => void shell.openExternal("https://etude.study") },
        { label: dt("desktop.menu.reportProblem"), click: () => void shell.openExternal("https://github.com/Zibhelina/etude/issues") },
        { type: "separator" },
        { label: dt("desktop.menu.showLogs"), click: () => void shell.openPath(logDir()) },
        ...(isMac ? [] : ([{ type: "separator" }, { role: "about" }] as MenuItemConstructorOptions[])),
      ],
    },
  ];
  const built = Menu.buildFromTemplate(template);
  localizeMenuRoles(built, dt, i18n.locale(), isMac);
  return built;
}
