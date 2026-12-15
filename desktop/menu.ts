import { Menu, shell, type MenuItemConstructorOptions } from "electron";
import type { Engine } from "./engine.ts";
import type { DesktopI18n } from "./i18n.ts";
import { logDir } from "./log.ts";
import { localizeMenuRoles } from "./menu-i18n.ts";
import { focusedWebTab } from "./web.ts";
import { currentPath, type WindowManager } from "./window-manager.ts";

const isMac = process.platform === "darwin";
const ZOOM_STEPS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2] as const;

export function installMenu(i18n: DesktopI18n, windows: WindowManager, getEngine: () => Engine | null, boot: () => Promise<void>) {
  const { front, openWindow } = windows;
  const dt = i18n.t;
  const frontPath = () => currentPath(front(), getEngine());

  /** Shows an Etude screen in the window in front: inside the running app when it's open, else by loading it. */
  function go(path: string) {
    const win = front();
    const engine = getEngine();
    if (!win || !engine) return;
    if (engine.contains(win.webContents.getURL())) void win.webContents.executeJavaScript(`history.pushState(null, "", ${JSON.stringify(path)}); dispatchEvent(new PopStateEvent("popstate"))`);
    else void win.loadURL(engine.url(path));
  }

  function reload() {
    const win = front();
    const engine = getEngine();
    if (win && engine?.contains(win.webContents.getURL())) win.webContents.reload();
    else void boot();
  }

  /** Zoom: the Notebook's focused pane when the page takes it, else the whole window (saved across launches). */
  async function zoom(by: 1 | -1 | 0, whole = false) {
    const wc = front()?.webContents;
    if (!wc) return;
    if (!whole && getEngine()?.contains(wc.getURL())) {
      const done = await wc.executeJavaScript(`
        document.activeElement?.closest("[data-terminal]")
          ? !document.activeElement.dispatchEvent(new CustomEvent("etude:terminal-zoom", { detail: ${by}, bubbles: true, cancelable: true }))
          : globalThis.etudePaneZoom ? globalThis.etudePaneZoom(${by}) : false
      `).catch(() => false);
      if (done === true) return;
    }
    const { zoomFactor } = windows;
    const next =
      by === 0
        ? 1
        : by > 0
          ? (ZOOM_STEPS.find((s) => s > zoomFactor + 0.005) ?? 2)
          : ([...ZOOM_STEPS].reverse().find((s) => s < zoomFactor - 0.005) ?? 0.5);
    windows.applyZoomFactor(next);
  }

  const settings: MenuItemConstructorOptions = { label: isMac ? dt("desktop.menu.settingsMac") : dt("desktop.menu.settings"), accelerator: "CmdOrCtrl+,", click: () => go("/settings") };
  const template: MenuItemConstructorOptions[] = [
    ...(isMac
      ? [{ label: "Etude", submenu: [{ role: "about" }, { type: "separator" }, settings, { type: "separator" }, { role: "services" }, { type: "separator" }, { role: "hide" }, { role: "hideOthers" }, { role: "unhide" }, { type: "separator" }, { role: "quit" }] } as MenuItemConstructorOptions]
      : []),
    {
      label: dt("desktop.menu.file"),
      submenu: [
        // The Notebook starts empty in it (a New tab); other screens open as they are.
        { label: dt("desktop.menu.newWindow"), accelerator: "CmdOrCtrl+Shift+N", click: () => openWindow(frontPath().startsWith("/notes") ? "/notes" : frontPath().split("?")[0]) },
        { type: "separator" },
        { label: dt("desktop.menu.openInBrowser"), accelerator: "CmdOrCtrl+Shift+O", click: () => { const engine = getEngine(); if (engine) void shell.openExternal(engine.url(frontPath())); } },
        { label: dt("desktop.menu.showCollectionFolder"), enabled: !!getEngine() && !getEngine()?.remote, click: () => { const engine = getEngine(); if (engine && !engine.remote) shell.showItemInFolder(engine.collection); } },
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
  Menu.setApplicationMenu(built);
}
