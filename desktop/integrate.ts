// Fitting the app into the system, asked once each: on a Mac, living in Applications (updates need
// it there); from the AppImage, an entry in the app menu (an AppImage is just a file until then).
import { app, dialog, type BrowserWindow } from "electron";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { TranslateFn, TranslateParams } from "../src/i18n/index.ts";
import { createDesktopI18n, type DesktopI18n } from "./i18n.ts";
import { log } from "./log.ts";

let fallbackI18n: DesktopI18n | null = null;
function readLocalePref(): string {
  try {
    const s = JSON.parse(readFileSync(join(app.getPath("userData"), "window.json"), "utf8"));
    return typeof s.locale === "string" ? s.locale : "auto";
  } catch {
    return "auto";
  }
}
function tr(t: TranslateFn | undefined, key: string, fallback: string, params?: TranslateParams): string {
  let fn = t;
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

const prefsPath = () => join(app.getPath("userData"), "desktop.json");

/** Another computer's Etude this app opens when it answers (`remote` in desktop.json), or undefined. */
export const remoteSetting = (): unknown => prefs().remote;

function prefs(): { declined?: string[]; remote?: unknown } {
  try {
    const p = JSON.parse(readFileSync(prefsPath(), "utf8"));
    if (!p || typeof p !== "object" || Array.isArray(p)) return {};
    if (!Array.isArray(p.declined)) delete p.declined;
    return p;
  } catch {
    return {};
  }
}

function decline(what: string) {
  const p = prefs();
  writeFileSync(prefsPath(), JSON.stringify({ ...p, declined: [...new Set([...(p.declined ?? []), what])] }));
}

/** True when the app is moving (and restarting from Applications). */
export async function offerApplicationsFolder(win: BrowserWindow, t?: TranslateFn): Promise<boolean> {
  if (process.platform !== "darwin" || !app.isPackaged || app.isInApplicationsFolder() || prefs().declined?.includes("applications")) return false;
  const { response } = await dialog.showMessageBox(win, {
    type: "question",
    message: tr(t, "desktop.integrate.moveAppsTitle", "Move Etude to the Applications folder?"),
    detail: tr(t, "desktop.integrate.moveAppsDetail", "Etude updates itself only from there. It opens again right after moving."),
    buttons: [tr(t, "desktop.integrate.moveAppsConfirm", "Move to Applications"), tr(t, "desktop.integrate.notNow", "Not now")],
    defaultId: 0,
    cancelId: 1,
  });
  if (response !== 0) {
    decline("applications");
    return false;
  }
  try {
    return app.moveToApplicationsFolder();
  } catch (e) {
    log(`couldn't move to Applications: ${(e as Error).message}`);
    return false;
  }
}

const desktopEntry = () => join(homedir(), ".local", "share", "applications", "etude-desktop.desktop");

function entryText(appImage: string): string {
  return ["[Desktop Entry]", "Type=Application", "Name=Etude", "Comment=Spaced repetition with programmable card types", `Exec="${appImage.replaceAll('"', '\\"')}" %U`, "Icon=etude-desktop", "Categories=Education;", "Terminal=false", ""].join("\n");
}

function writeEntry(appImage: string, root: string) {
  const icon = join(homedir(), ".local", "share", "icons", "hicolor", "512x512", "apps", "etude-desktop.png");
  mkdirSync(join(icon, ".."), { recursive: true });
  copyFileSync(join(root, "web", "dist", "icon-512.png"), icon);
  mkdirSync(join(desktopEntry(), ".."), { recursive: true });
  writeFileSync(desktopEntry(), entryText(appImage));
}

/** Offers the app menu entry the first time; afterwards keeps it pointing at the AppImage if it moved. */
export async function offerAppMenuEntry(win: BrowserWindow, root: string, t?: TranslateFn) {
  const appImage = process.env.APPIMAGE;
  if (!appImage) return;
  if (existsSync(desktopEntry())) {
    if (readFileSync(desktopEntry(), "utf8") !== entryText(appImage)) writeEntry(appImage, root);
    return;
  }
  if (prefs().declined?.includes("menu")) return;
  const { response } = await dialog.showMessageBox(win, {
    type: "question",
    message: tr(t, "desktop.integrate.appMenuTitle", "Add Etude to your app menu?"),
    detail: tr(t, "desktop.integrate.appMenuDetail", "Then you can open it like any other app. If you move this file later, Etude updates the entry when it opens."),
    buttons: [tr(t, "desktop.integrate.appMenuConfirm", "Add to app menu"), tr(t, "desktop.integrate.notNow", "Not now")],
    defaultId: 0,
    cancelId: 1,
  });
  if (response === 0) writeEntry(appImage, root);
  else decline("menu");
}
