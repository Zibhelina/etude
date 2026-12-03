import type { TranslateFn } from "../src/i18n/core.ts";

type MenuTree = { items: MenuEntry[] };
type MenuEntry = { role?: string | null; label: string; submenu?: MenuTree | null };

const ROLE_KEYS: Record<string, string> = {
  editmenu: "edit", undo: "undo", redo: "redo", cut: "cut", copy: "copy", paste: "paste",
  pasteandmatchstyle: "pasteAndMatchStyle", delete: "delete", selectall: "selectAll",
  startspeaking: "startSpeaking", stopspeaking: "stopSpeaking", windowmenu: "window",
  minimize: "minimize", zoom: "zoom", close: "close", front: "bringAllToFront",
  togglefullscreen: "toggleFullScreen", toggledevtools: "toggleDeveloperTools", help: "help",
  services: "services", hide: "hide", hideothers: "hideOthers", unhide: "showAll",
};

/** Localize Electron's generated role menus without replacing their native actions or shortcuts. */
export function localizeMenuRoles(menu: MenuTree, t: TranslateFn, locale: string, isMac: boolean): void {
  // Keep Electron's existing English labels and platform conventions exactly as they were.
  if (locale === "en") return;
  for (const item of menu.items) {
    const role = item.role?.toLowerCase();
    const suffix = role === "about" ? (isMac ? "aboutMac" : "about")
      : role === "quit" ? (isMac ? "quitMac" : "quit")
      : role ? ROLE_KEYS[role] : undefined;
    if (suffix) item.label = t(`desktop.menu.role.${suffix}`);
    else if (!role && item.label === "Speech" && item.submenu?.items.some((child) => child.role?.toLowerCase() === "startspeaking")) {
      item.label = t("desktop.menu.role.speech");
    }
    if (item.submenu) localizeMenuRoles(item.submenu, t, locale, isMac);
  }
}
