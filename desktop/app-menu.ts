import { existsSync, mkdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";

export function appMenuDataHome(home: string, dataHome: string | undefined) {
  return dataHome && isAbsolute(dataHome) ? dataHome : join(home, ".local", "share");
}

export const desktopEntry = (share: string) => join(share, "applications", "etude-desktop.desktop");

export function formatDesktopExecArg(appImage: string): string {
  if (/[\r\n\0]/.test(appImage)) throw new Error("AppImage path cannot contain newline or NUL characters");
  return appImage.replace(/[\\"$`]/g, "\\$&").replaceAll("%", "%%");
}

export function entryText(appImage: string): string {
  return ["[Desktop Entry]", "Type=Application", "Name=Etude", "Comment=Spaced repetition with programmable card types", `Exec="${formatDesktopExecArg(appImage)}" %U`, "Icon=etude-desktop", "Categories=Education;", "Terminal=false", ""].join("\n");
}

export function syncAppMenuEntry(share: string, appImage: string, root: string) {
  const theme = join(share, "icons", "hicolor");
  const icon = join(theme, "512x512", "apps", "etude-desktop.png");
  const png = readFileSync(join(root, "web", "dist", "icon-512.png"));
  if (!existsSync(icon) || !png.equals(readFileSync(icon))) {
    mkdirSync(dirname(icon), { recursive: true });
    writeFileSync(icon, png);
    // Icon theme caches watch the top-level directory for changes.
    const now = new Date();
    utimesSync(theme, now, now);
  }

  const entry = desktopEntry(share);
  const text = entryText(appImage);
  if (!existsSync(entry) || readFileSync(entry, "utf8") !== text) {
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, text);
  }
}
