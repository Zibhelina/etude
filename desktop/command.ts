// The etude command: the app's own CLI on the PATH, for terminals, scripts and agents, always the
// same version as the app. The .deb, .rpm and AUR packages install it as /usr/bin/etude. Here the
// app installs it on a Mac (/usr/local/bin, after the admin password), on Windows (its folder on
// the user's PATH) and from the AppImage (~/.local/bin). An etude from anywhere else stays.
import { app } from "electron";
import { execFile } from "node:child_process";
import { accessSync, constants, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { delimiter, dirname, join } from "node:path";
import type { TranslateFn, TranslateParams } from "../src/i18n/index.ts";
import { createDesktopI18n, type DesktopI18n } from "./i18n.ts";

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

const BIN = join(import.meta.dirname, "bin");
const MARK = "etude-desktop launcher";
const appImageLauncher = () => join(homedir(), ".local", "bin", "etude");

export interface CommandState {
  /** Where `etude` is found on the PATH or at the install destination. */
  path: string | null;
  /** That one is this app's. */
  ours: boolean;
  canInstall: boolean;
  /** One line on how it's installed here, or why the app doesn't. */
  note: string;
}

/** True when `path` is a symbolic link whose target no longer exists. */
export function isDanglingSymlink(path: string): boolean {
  const stat = lstatSync(path, { throwIfNoEntry: false });
  return !!stat?.isSymbolicLink() && !existsSync(path);
}

/** Appends `dir` to `env`'s active PATH key (preserving Windows `Path` casing) if not already present. */
export function appendPathDir(env: Record<string, string | undefined>, dir: string, platform = process.platform): void {
  if (!dir) return;
  const sep = platform === "win32" ? ";" : ":";
  const key = env.PATH !== undefined ? "PATH" : env.Path !== undefined ? "Path" : "PATH";
  const parts = (env[key] ?? "").split(sep).filter(Boolean);
  const exists = parts.some((p) => (platform === "win32" ? p.toLowerCase() === dir.toLowerCase() : p === dir));
  if (!exists) env[key] = [...parts, dir].join(sep);
}

function commandPath(env: Record<string, string | undefined>): string | null {
  const names = process.platform === "win32" ? ["etude.cmd", "etude.exe", "etude"] : ["etude"];
  for (const dir of (env.PATH ?? env.Path ?? "").split(delimiter).filter(Boolean)) {
    for (const name of names) {
      const file = join(dir, name);
      try {
        if (!statSync(file).isFile()) continue;
        accessSync(file, constants.X_OK);
        return file;
      } catch {}
    }
  }
  // A command installed by another package must survive even if this session omits its folder.
  if (app.isPackaged) {
    const target = process.platform === "darwin" ? "/usr/local/bin/etude" : process.env.APPIMAGE ? appImageLauncher() : null;
    if (target && existsSync(target)) return target;
  }
  return null;
}

function isOurs(path: string): boolean {
  try {
    if (process.platform === "win32") return dirname(path).toLowerCase() === BIN.toLowerCase();
    if (!statSync(path).isFile()) return false;
    if (realpathSync(path) === realpathSync(join(BIN, "etude"))) return true;
    return readFileSync(path, "utf8").includes(MARK);
  } catch {
    return false;
  }
}

export function commandState(env: Record<string, string | undefined>, t?: TranslateFn): CommandState {
  const path = commandPath(env);
  const ours = !!path && isOurs(path);
  if (!app.isPackaged) return { path, ours, canInstall: false, note: tr(t, "desktop.command.noteCheckout", "From a checkout, `npm link` puts etude on the PATH.") };
  if (process.platform === "linux" && !process.env.APPIMAGE) return { path, ours, canInstall: false, note: tr(t, "desktop.command.noteSystemPackage", "Installed with the app as /usr/bin/etude.") };
  const note =
    process.platform === "darwin"
      ? tr(t, "desktop.command.noteMac", "Installs /usr/local/bin/etude. macOS asks for your password once.")
      : process.platform === "win32"
        ? tr(t, "desktop.command.noteWindows", "Adds Etude's command folder to your PATH. Terminals opened afterwards find it.")
        : tr(t, "desktop.command.noteAppImage", "Installs ~/.local/bin/etude. Most systems have that folder on the PATH.");
  return { path, ours, canInstall: !path || ours, note };
}

/** The AppImage's launcher: it runs the CLI from wherever the AppImage is mounted this time. */
function appImageScript(appImage: string): string {
  const q = `'${appImage.replaceAll("'", `'\\''`)}'`;
  return `#!/bin/sh\n# ${MARK}: the etude command from the Etude AppImage.\nELECTRON_RUN_AS_NODE=1 exec ${q} -e 'import(require("node:url").pathToFileURL(process.env.APPDIR + "/resources/app/bin/etude.js"))' etude "$@"\n`;
}

function run(cmd: string, args: string[]): Promise<void> {
  return new Promise((done, fail) => execFile(cmd, args, (err, _out, stderr) => (err ? fail(new Error(String(stderr || err.message).trim())) : done())));
}

export async function installCommand(env: Record<string, string | undefined>, t?: TranslateFn): Promise<CommandState> {
  const before = commandState(env, t);
  if (!before.canInstall || before.ours) return before;
  if (process.platform === "darwin") {
    if (/['"\\]/.test(BIN)) throw new Error(tr(t, "desktop.command.errorMoveToApps", "Move Etude to the Applications folder first."));
    const target = "/usr/local/bin/etude";
    const link = isDanglingSymlink(target)
      ? `([ -L ${target} ] && [ ! -e ${target} ] && ln -sf '${join(BIN, "etude")}' ${target})`
      : `ln -s '${join(BIN, "etude")}' ${target}`;
    const shell = `mkdir -p /usr/local/bin && ${link}`;
    await run("osascript", ["-e", `do shell script "${shell}" with administrator privileges`]);
    appendPathDir(env, "/usr/local/bin");
  } else if (process.platform === "win32") {
    const bin = BIN.replaceAll("'", "''");
    const add = `$p = [Environment]::GetEnvironmentVariable('Path', 'User'); $parts = @($p -split ';' | Where-Object { $_ }); if ($parts -notcontains '${bin}') { [Environment]::SetEnvironmentVariable('Path', (($parts + '${bin}') -join ';'), 'User') }`;
    await run("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", add]);
    appendPathDir(env, BIN);
  } else if (process.env.APPIMAGE) {
    const target = appImageLauncher();
    mkdirSync(dirname(target), { recursive: true });
    if (isDanglingSymlink(target)) unlinkSync(target);
    writeFileSync(target, appImageScript(process.env.APPIMAGE), { flag: "wx", mode: 0o755 });
    appendPathDir(env, dirname(target));
  }
  return commandState({ ...env, PATH: [env.PATH ?? env.Path, process.platform === "win32" ? BIN : dirname(appImageLauncher()), "/usr/local/bin"].filter(Boolean).join(delimiter) }, t);
}

/** An AppImage that moved keeps its command working: the launcher follows it. */
export function refreshAppImageCommand() {
  const appImage = process.env.APPIMAGE;
  if (!appImage || !lstatSync(appImageLauncher(), { throwIfNoEntry: false })?.isFile()) return;
  const text = readFileSync(appImageLauncher(), "utf8");
  if (text.includes(MARK) && text !== appImageScript(appImage)) writeFileSync(appImageLauncher(), appImageScript(appImage));
}
