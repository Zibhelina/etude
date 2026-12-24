import { app, dialog, ipcMain, Notification, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { dirname } from "node:path";
import { validateNotification, type NotificationInput } from "../src/core/notifications.ts";
import { appendPathDir, commandState, installCommand } from "./command.ts";
import type { Engine } from "./engine.ts";
import type { DesktopI18n } from "./i18n.ts";
import { log, logDir } from "./log.ts";
import { checkForUpdates, updateState } from "./updates.ts";
import { followScheme, openWebOutside } from "./web.ts";
import type { WindowManager } from "./window-manager.ts";

interface Bridge {
  fromWindow(event: IpcMainInvokeEvent): BrowserWindow | null;
  engine(): Engine | null;
  env(): NodeJS.ProcessEnv;
  i18n: DesktopI18n;
  takePending(): { kind: string; message: string; stack?: string }[];
  boot(): Promise<void>;
  restart(): void | Promise<void>;
  refreshMenu(): void;
  windows: WindowManager;
  isUntrustedEnginePath(url: string): boolean;
}

export function registerIpcHandlers(bridge: Bridge) {
  const { fromWindow, i18n, windows, isUntrustedEnginePath } = bridge;
  const recent = new Set<string>();
  ipcMain.handle("etude:notify", (event, raw: unknown) => {
    const sender = fromWindow(event);
    if (!sender || !Notification.isSupported() || !raw || typeof raw !== "object") return false;
    const { id, ...input } = raw as NotificationInput & { id: unknown };
    if (typeof id !== "string" || !/^[a-f0-9-]{36}$/i.test(id)) return false;
    if (recent.has(id)) return true;
    const { title, body, silent, chatId, noteId, route } = validateNotification(input);
    const notification = new Notification({ title, body, silent });
    notification.once("click", () => {
      const w = sender.isDestroyed() ? windows.allWindows().find((win) => !win.isDestroyed()) : sender;
      if (!w) return;
      if (w.isMinimized()) w.restore();
      w.show();
      w.focus();
      w.webContents.send("etude:notification-click", { id, chatId, noteId, route });
    });
    notification.show();
    recent.add(id);
    if (recent.size > 200) recent.delete(recent.values().next().value!);
    return true;
  });
  ipcMain.handle("etude:telemetry-pending", (e) => fromWindow(e) ? bridge.takePending() : []);
  ipcMain.handle("etude:retry", (e) => {
    if (fromWindow(e)) void bridge.boot();
  });
  ipcMain.handle("etude:show-logs", (e) => {
    if (fromWindow(e)) void shell.openPath(logDir());
  });
  ipcMain.handle("etude:update-status", (e, check: unknown) => (fromWindow(e) ? (check ? checkForUpdates(true) : updateState()) : null));
  ipcMain.handle("etude:update-restart", (e) => (fromWindow(e) ? bridge.restart() : undefined));
  ipcMain.handle("etude:command-status", (e) => (fromWindow(e) ? commandState(bridge.env()) : null));
  ipcMain.handle("etude:command-install", async (e) => {
    if (!fromWindow(e)) return null;
    try {
      const env = bridge.env();
      const state = await installCommand(env);
      if (state.ours && state.path) appendPathDir(env, dirname(state.path));
      return state;
    } catch (err) {
      log(`couldn't install the etude command: ${(err as Error).message}`);
      return { ...commandState(bridge.env()), error: (err as Error).message };
    }
  });
  ipcMain.handle("etude:web-links", (e, on: unknown) => {
    if (fromWindow(e)) windows.webLinks.set(e.sender.id, on === true);
  });
  // Pages in web tabs show their dark or light look with Etude's theme (Google, GitHub… read prefers-color-scheme).
  ipcMain.handle("etude:web-scheme", (e, s: unknown) => {
    if (fromWindow(e) && (s === "light" || s === "dark" || s === "system")) followScheme(s);
  });
  ipcMain.handle("etude:web-outside", (e, url: unknown) => {
    if (fromWindow(e)) openWebOutside(url, (u) => !!bridge.engine()?.contains(u));
  });
  // Another window, showing an address in the engine ("/notes?id=…").
  ipcMain.handle("etude:new-window", (e, path: unknown) => {
    if (fromWindow(e) && typeof path === "string" && /^\/(?!\/)/.test(path) && path.length < 4000 && !isUntrustedEnginePath(`http://etude${path}`)) windows.openWindow(path);
  });
  ipcMain.handle("etude:zoom-get", (e) => (fromWindow(e) ? windows.zoomFactor : 1));
  ipcMain.handle("etude:zoom-set", (e, factor: unknown) => {
    if (!fromWindow(e)) return windows.zoomFactor;
    windows.applyZoomFactor(factor);
    return windows.zoomFactor;
  });
  ipcMain.handle("etude:locale-get", (e) => {
    if (!fromWindow(e)) return { pref: "auto", system: "en" };
    return { pref: i18n.pref(), system: app.getLocale(), allowPseudo: !app.isPackaged };
  });
  ipcMain.handle("etude:locale-set", (e, next: unknown) => {
    if (!fromWindow(e)) return { pref: i18n.pref(), locale: i18n.locale() };
    const updated = i18n.setPref(typeof next === "string" ? next : "auto");
    bridge.refreshMenu();
    windows.save();
    for (const w of windows.allWindows()) w.webContents.send("etude:locale", updated);
    return updated;
  });
  ipcMain.handle("etude:pick-folder", async (e) => {
    const w = fromWindow(e);
    if (!w) return null;
    // A folder picked here is this computer's, and the collection is on the other one.
    const engine = bridge.engine();
    if (engine?.remote) {
      await dialog.showMessageBox(w, { type: "info", message: i18n.t("desktop.dialog.remoteFolderTitle"), detail: i18n.t("desktop.dialog.remoteFolderDetail", { origin: engine.origin }) });
      return null;
    }
    const r = await dialog.showOpenDialog(w, { properties: ["openDirectory", "createDirectory"] });
    return r.canceled ? null : (r.filePaths[0] ?? null);
  });
}
