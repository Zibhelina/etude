import { createRequire } from "node:module";
import { join, resolve } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";

const desktop = resolve(import.meta.dirname, "../../desktop");

/** XDG_CONFIG_HOME alone does not separate Electron profiles on macOS. */
export function desktopLaunch(home: string, port: number) {
  const profile = join(home, "profile");
  mkdirSync(profile, { recursive: true });
  writeFileSync(join(profile, "window.json"), JSON.stringify({ locale: "en", width: 1400, height: 900 }));
  const env = {
    ...(process.platform === "win32" ? {
      USERPROFILE: home, APPDATA: join(home, "Roaming"), LOCALAPPDATA: join(home, "Local"),
      SystemRoot: process.env.SystemRoot, TEMP: home, TMP: home, ComSpec: process.env.ComSpec,
    } : {}),
    PATH: process.env.PATH, HOME: home, TMPDIR: home, TERM: "dumb", XDG_CONFIG_HOME: join(home, "config"),
    ETUDE_HOME: home, ETUDE_PORT: String(port), ETUDE_TELEMETRY: "0", LANG: "en_US.UTF-8", LC_ALL: "en_US.UTF-8",
  };
  return {
    executablePath: createRequire(join(desktop, "package.json"))("electron"),
    args: ["--user-data-dir=" + profile, "--lang=en-US",
      ...(process.platform === "darwin" ? ["--use-mock-keychain"] : []),
      ...(process.platform === "linux" ? ["--ozone-platform=headless"] : []), desktop],
    env, cwd: desktop,
  };
}
