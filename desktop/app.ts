// The Etude desktop app: windows showing the engine (`etude serve` from this folder), plus the few things a browser
// tab can't do. The first window is the main one (its size and place are kept, errors show there); New window
// (File, Ctrl+Shift+N, the page's right-click menu) opens more, each with its own tabs (web/src/lib/window-store.ts).
// Card frames keep exactly the access they have in a browser.
import { app, session, shell, systemPreferences, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { refreshAppImageCommand } from "./command.ts";
import { Engine } from "./engine.ts";
import { probeAt, remoteOrigin } from "./find.ts";
import { createDesktopI18n, type DesktopI18n } from "./i18n.ts";
import { StartupError, startupErrorMessage } from "./startup-error.ts";
import { offerAppMenuEntry, offerApplicationsFolder, remoteSetting } from "./integrate.ts";
import { log, logEngine } from "./log.ts";
import { loginShellEnv } from "./shell-env.ts";
import { restartToUpdate, startUpdates } from "./updates.ts";
import { holdWebTabs, protectWeb } from "./web.ts";
import { createWindowManager, currentPath, loadState, PAGES, type WindowManager } from "./window-manager.ts";
import { registerIpcHandlers } from "./ipc-handlers.ts";
import { installMenu } from "./menu.ts";

const HERE = import.meta.dirname;
const ROOT = join(HERE, "..");
const VERSION: string = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;
const isMac = process.platform === "darwin";
/** What Etude's own pages may use (plus audio-only microphone for Ask dictation). Camera, location, notifications and card frames stay refused. */
const PERMISSIONS = new Set(["clipboard-read", "clipboard-sanitized-write", "fullscreen", "midi", "midiSysex"]);
const isAudioMedia = (permission: string, mediaTypes?: string[]) =>
  permission === "media" && (!mediaTypes?.length || mediaTypes.every((m) => m === "audio"));

let engine: Engine | null = null;
let env: Record<string, string | undefined> = process.env;
let i18n: DesktopI18n = createDesktopI18n({
  root: ROOT,
  systemLocales: () => ["en"],
  allowPseudo: !app.isPackaged,
});
const dt = (key: string, params?: Record<string, string | number | boolean | null | undefined>) => i18n.t(key, params);
let booting = false;
let pendingBoot: { path: string; previous: Engine | null } | null = null;
let quitting = false;
let skipTelemetryFlush = false;
let stoppingEngine: Promise<void> = Promise.resolve();
let lastCrash = 0;
let watching: NodeJS.Timeout | null = null;
let windows: WindowManager;
const refreshMenu = () => installMenu(i18n, windows, () => engine, boot);

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => {
    const w = windows?.front();
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.show();
    w.focus();
  });
  app.on("window-all-closed", () => app.quit());
  // A renderer can still cancel beforeunload during Quit. Keep the engine available
  // for Save until every window has actually agreed to close.
  app.on("will-quit", (e) => {
    if (quitting || !engine?.owned) return void stopEngine();
    quitting = true;
    e.preventDefault();
    const flush = skipTelemetryFlush
      ? Promise.resolve()
      : (() => {
          const headers: Record<string, string> = { "content-type": "application/json" };
          if (engine.token) headers.authorization = `Bearer ${engine.token}`;
          return fetch(`${engine.origin}/api/telemetry/session/end`, {
            method: "POST",
            headers,
            body: JSON.stringify({ reason: "close", flush: true }),
            signal: AbortSignal.timeout(600),
          }).catch(() => {});
        })();
    // The engine closes its database before the app is gone.
    flush
      .then(() => stopEngine())
      .finally(() => app.quit());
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
    windows = windowManager();
    protect();
    answer();
    refreshMenu();
    windows.createWindow(undefined, initialState);
    try {
      if (await offerApplicationsFolder(windows.main!)) return;
    } catch (e) {
      log(`couldn't offer Applications folder: ${(e as Error).message}`);
    }

    startUpdates((s) => windows.allWindows().forEach((w) => w.webContents.send("etude:update", s)), undefined, prepareForUpdateQuit);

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
      if (windows.main) await offerAppMenuEntry(windows.main, ROOT);
    } catch (e) {
      log(`couldn't fit into the system: ${(e as Error).message}`);
    }
  });
}

// ---------------------------------------------------------------- engine

/** Starts (or reuses) the engine and shows `path` in it. */
async function boot(path = "/", previous = engine) {
  if (booting || !windows.main || quitting) return;
  booting = true;
  if (!windows.showingStarting) windows.showPage("starting.html");
  let started: Engine | null = null;
  try {
    await stopEngine();
    if (quitting) return;
    if (!app.isPackaged && !existsSync(join(ROOT, "web", "dist", "index.html")))
      throw new StartupError("webNotBuilt", `The web app isn't built yet. Run \`npm run build\` in ${ROOT}, then try again.`, { command: "`npm run build`", root: ROOT });
    started = await Engine.start({ root: ROOT, env, log, output: logEngine, remote: remoteOrigin(env.ETUDE_REMOTE ?? remoteSetting()) });
    if (quitting) {
      await started.stop();
      return;
    }
    engine = started;
    const active = started;
    engine.onExit = (code) => stopped(code, active);
    refreshMenu();
    log(engine.owned ? `engine ${engine.version} ready at ${engine.origin}` : engine.remote ? `using the Etude at ${engine.origin} (${engine.version}, ${engine.collection})` : `using the engine already running at ${engine.origin} (${engine.version}) for the same collection`);
    if (!engine.owned) watch(engine);
    await windows.showEngine(engine, previous, path);
  } catch (e) {
    // If the engine exited during showEngine(), stopped() either queued recovery or showed the crash page.
    if (!pendingBoot && !quitting && (!started || engine === started)) {
      log(`couldn't start: ${(e as Error).message}`);
      windows.showError(dt("desktop.page.couldNotStartTitle"), startupErrorMessage(e, dt));
    }
  } finally {
    booting = false;
    const next = pendingBoot;
    pendingBoot = null;
    if (next && !quitting) void boot(next.path, next.previous);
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
function stopped(code: number, exitedEngine: Engine) {
  if (engine !== exitedEngine) return;
  const path = currentPath(windows.main, engine);
  const previous = engine;
  engine = null;
  const recover = () => {
    if (booting) pendingBoot = { path, previous };
    else void boot(path, previous);
  };
  if (code === 75) {
    log("the engine is restarting after an update");
    return recover();
  }
  log(`the engine stopped (exit code ${code})`);
  keepForReport("engine.exit", { message: `the engine stopped by itself (exit code ${code})` });
  if (Date.now() - lastCrash > 60_000) {
    lastCrash = Date.now();
    return recover();
  }
  windows.showError(dt("desktop.page.stoppedTitle"), dt("desktop.page.stoppedTwiceDetail", { code }));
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
      // Give both local and remote engines consecutive tries before tearing down the window:
      // a brief event-loop pause or network blink shouldn't kick the user to an error screen.
      const allowed = res.kind === "free" && !e.remote ? 2 : 4;
      if (++misses < allowed) {
        schedule();
        return;
      }
      void stopEngine();
      if (e.remote) windows.showError(dt("desktop.page.remoteNotAnsweringTitle", { host: new URL(e.origin).hostname.split(".")[0] }), dt("desktop.page.remoteNotAnsweringDetail", { origin: e.origin }));
      else windows.showError(dt("desktop.page.terminalEngineStoppedTitle"), dt("desktop.page.terminalEngineStoppedDetail"));
    }, 5000);
  };
  schedule();
}

function stopEngine(): Promise<void> {
  if (watching) clearTimeout(watching);
  watching = null;
  const current = engine;
  engine = null;
  if (current?.owned) {
    const done = current.stop();
    stoppingEngine = stoppingEngine.catch(() => {}).then(() => done);
  }
  return stoppingEngine;
}

/** Let updater exits skip the async telemetry flush while still awaiting owned engine shutdown. */
function prepareForUpdateQuit() {
  skipTelemetryFlush = true;
}

function windowManager() {
  const options: Electron.BrowserWindowConstructorOptions = {
    // Narrower or shorter than the desktop layout holds (about 480×400), Minimi's squished face takes over.
    minWidth: 200,
    minHeight: 220,
    title: "Etude",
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
  };
  return createWindowManager({
    engine: () => engine, i18n, keepForReport, protectNavigation, options,
    cancelQuit: () => { quitting = false; skipTelemetryFlush = false; },
  });
}

function protectNavigation(w: BrowserWindow) {
  const wc = w.webContents;
  // Etude's pages stay in the window. A web link goes to the Notebook as a web tab (which may hand it back to the
  // browser: Settings, or no Notebook to show it); anything else opens outside. Untrusted engine routes (frames,
  // media, raw files) never load as a top-level app page.
  wc.setWindowOpenHandler(({ url }) => {
    if (isTrustedEnginePage(url)) void wc.loadURL(url);
    else if (windows.webLinks.get(wc.id) && /^https?:\/\//i.test(url) && isTrustedEnginePage(wc.getURL()) && !engine?.contains(url)) wc.send("etude:web-open", { url, guest: null });
    else if (!engine?.contains(url)) openOutside(url);
    return { action: "deny" };
  });
  // The page says when it takes web links (a Notebook that can show them, Settings allowing); a new page hasn't yet.
  wc.on("did-navigate", () => windows.webLinks.set(wc.id, false));
  holdWebTabs(w, isTrustedEnginePage, (url) => !!engine?.contains(url) || url.startsWith(PAGES), openOutside);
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
    // The engine under another name isn't one of Etude's pages.
    if (!e.isMainFrame && engine?.contains(e.url) && !engine.owns(e.url)) return e.preventDefault();
    if (e.isMainFrame || isOwnPage(e.url) || !!engine?.contains(e.url) || /^about:(blank|srcdoc)$/.test(e.url)) return;
    const fromTrustedParent = e.frame?.parent === wc.mainFrame && isTrustedEnginePage(wc.mainFrame.url);
    const fromUntrustedFrame =
      (!!e.frame?.url && !!engine?.contains(e.frame.url) && isUntrustedEnginePath(e.frame.url)) ||
      (!!e.initiator?.url && !!engine?.contains(e.initiator.url) && isUntrustedEnginePath(e.initiator.url));
    if (fromTrustedParent && !fromUntrustedFrame && isAllowedVideoEmbed(e.url)) return;
    e.preventDefault();
    log(`stopped a card frame navigating away (${e.url.split(":")[0]}:)`);
  });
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
  "/api/market/cover",
  "/api/market/media",
  "/api/market/coming-soon",
  "/api/market/paid-media",
];
/** A chat's files and the pages its agent made. */
const UNTRUSTED_CHAT_FILE = /^\/api\/agent\/conversations\/[^/]+\/(shown|attachments)(\/|$)/;
/** A course's media assets served from imported course packages. */
const UNTRUSTED_COURSE_MEDIA = /^\/api\/courses\/[^/]+\/media(\/|$)/;

/** Untrusted sandboxed frames, media, and raw file routes on the engine origin: never allowed as a top-level app page, permission holder, or IPC sender. */
function isUntrustedEnginePath(url: string): boolean {
  let path: string;
  try {
    // An encoded ".." only shows once decoded, so it's resolved here.
    const parts = [];
    for (const part of decodeURIComponent(new URL(url).pathname).toLowerCase().split(/[\\/]+/)) {
      if (part === "..") parts.pop();
      else if (part && part !== ".") parts.push(part);
    }
    path = "/" + parts.join("/");
  } catch {
    return true;
  }
  return UNTRUSTED_ENGINE_PREFIXES.some((p) => path === p || path.startsWith(p + "/")) || UNTRUSTED_CHAT_FILE.test(path) || UNTRUSTED_COURSE_MEDIA.test(path);
}

const isAllowedVideoEmbed = (url: string): boolean => {
  try {
    const u = new URL(url);
    return u.origin === "https://www.youtube-nocookie.com" || u.origin === "https://player.vimeo.com";
  } catch {
    return false;
  }
};

const isTrustedEnginePage = (url: string) => !!engine?.owns(url) && !isUntrustedEnginePath(url);
const isOwnPage = (url: string) => url.startsWith(PAGES) || isTrustedEnginePage(url);

function openOutside(url: string) {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return;
  }
  if (!["http:", "https:", "mailto:"].includes(u.protocol)) return log(`refused to open a ${u.protocol} link`);
  if (engine?.contains(u.toString())) return;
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
    windows.allWindows().find((w) => e.sender === w.webContents && e.senderFrame === w.webContents.mainFrame && isOwnPage(e.senderFrame.url)) ?? null;
  registerIpcHandlers({
    fromWindow, isUntrustedEnginePath, i18n, boot, refreshMenu,
    engine: () => engine,
    env: () => env,
    restart: () => restartToUpdate(async () => {
      prepareForUpdateQuit();
      await stopEngine();
    }),
    windows,
    takePending() {
      const list = readPending();
      try {
        writeFileSync(pendingPath(), "[]");
      } catch (error) {
        log(`could not clear pending reports: ${(error as Error).message}`);
      }
      return list;
    },
  });
}
