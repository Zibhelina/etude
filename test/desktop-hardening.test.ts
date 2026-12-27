import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { entryText, formatDesktopExecArg } from "../desktop/app-menu.ts";

const ROOT = join(import.meta.dirname, "..");

function scratch(t: { after(fn: () => void): void }, prefix = "etude-desk-"): string {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function loadWithMocks<T = Record<string, unknown>>(
  t: { after(fn: () => void): void },
  relPath: string,
  mocks: Record<string, Record<string, unknown>>,
): Promise<T> {
  const key = `__deskMock_${Math.random().toString(36).slice(2)}`;
  const g = globalThis as Record<string, unknown>;
  g[key] = mocks;
  const hooks = registerHooks({
    resolve(specifier, context, next) {
      if (specifier in mocks && context.parentURL?.includes("/desktop/")) {
        const exports = Object.keys(mocks[specifier]);
        const body = exports.map((n) => (n === "default" ? `export default globalThis.${key}[${JSON.stringify(specifier)}].default;` : `export const ${n} = globalThis.${key}[${JSON.stringify(specifier)}][${JSON.stringify(n)}];`)).join("\n");
        return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(body)}` };
      }
      return next(specifier, context);
    },
  });
  t.after(() => {
    hooks.deregister();
    delete g[key];
  });
  const url = new URL(`../${relPath}`, import.meta.url);
  url.searchParams.set("m", key);
  return import(url.href) as Promise<T>;
}

test("desktop/updates: newer() compares SemVer core numerically and prefers stable over prerelease", async (t) => {
  const { newer } = await loadWithMocks<{ newer(a: string, b: string): boolean }>(t, "desktop/updates.ts", {
    electron: { app: { isPackaged: false, getVersion: () => "3.10.3", getPath: () => tmpdir(), getLocale: () => "en" }, autoUpdater: new EventEmitter() },
    "electron-updater": { default: { autoUpdater: new EventEmitter() } },
  });
  assert.equal(newer("3.10.3", "3.10.3-beta.1"), true);
  assert.equal(newer("3.10.3-beta.1", "3.10.3"), false);
  assert.equal(newer("3.10.3-beta.10", "3.10.3-beta.2"), true);
  assert.equal(newer("3.10.3-beta.2", "3.10.3-beta.10"), false);
  assert.equal(newer("3.10.3-rc.1", "3.10.3-beta.9"), true);
  assert.equal(newer("3.10.4-alpha.1", "3.10.3"), true);
  assert.equal(newer("v3.10.3+build.2", "3.10.3+build.1"), false);
  assert.equal(newer("3.10.3", "3.10.3"), false);
  assert.equal(newer("3.10.3-alpha.1", "3.10.3-alpha"), true);
});

test("desktop/updates: restartToUpdate awaits async before-quit cleanup before quitAndInstall", async (t) => {
  const dir = scratch(t);
  const nativeUpdater = new EventEmitter();
  const events: string[] = [];
  const autoUpdater = Object.assign(new EventEmitter(), {
    logger: null,
    autoDownload: false,
    autoInstallOnAppQuit: false,
    quitAndInstall() {
      events.push("quitAndInstall");
    },
    async checkForUpdates() {
      return null;
    },
  });
  const prevAppImage = process.env.APPIMAGE;
  process.env.APPIMAGE = "/tmp/Etude.AppImage";
  t.after(() => {
    if (prevAppImage === undefined) delete process.env.APPIMAGE;
    else process.env.APPIMAGE = prevAppImage;
  });

  const { startUpdates, restartToUpdate } = await loadWithMocks<{
    startUpdates(cb: (s: unknown) => void, tr?: unknown, onBefore?: () => void | Promise<void>): void;
    restartToUpdate(onBefore?: () => void | Promise<void>): Promise<void>;
  }>(t, "desktop/updates.ts", {
    electron: {
      app: { isPackaged: true, getVersion: () => "3.10.2", getAppPath: () => dir, getPath: () => dir, getLocale: () => "en" },
      autoUpdater: nativeUpdater,
    },
    "electron-updater": { default: { autoUpdater } },
  });

  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  startUpdates(() => {}, undefined, () => { events.push("before-quit-event"); });
  nativeUpdater.emit("before-quit-for-update");
  assert.deepEqual(events, ["before-quit-event"]);

  autoUpdater.emit("update-downloaded", { version: "3.10.3" });
  let releaseStop!: () => void;
  const pendingStop = new Promise<void>((resolve) => { releaseStop = resolve; });
  const first = restartToUpdate(async () => {
    events.push("stop-start");
    await pendingStop;
    events.push("stop-done");
  });
  const duplicate = restartToUpdate(async () => {
    events.push("duplicate-should-not-run");
  });
  await Promise.resolve();
  assert.deepEqual(events, ["before-quit-event", "stop-start"]);
  releaseStop();
  await Promise.all([first, duplicate]);
  assert.deepEqual(events, ["before-quit-event", "stop-start", "stop-done", "quitAndInstall"]);
});

test("desktop/web: holdWebTabs separates host trust from target blocklist, blocks engine window.open/context-menu, and openWebOutside validates URLs", async (t) => {
  const dir = scratch(t);
  const openedExternal: string[] = [];
  let lastMenuItems: Array<{ label?: string; enabled?: boolean; click?: () => void }> = [];

  const { holdWebTabs, openWebOutside, protectWeb, WEB_PARTITION } = await loadWithMocks<{
    holdWebTabs(win: unknown, isTrustedHost: (u: string) => boolean, isBlockedTarget: (u: string) => boolean, outside: (u: string) => void): void;
    openWebOutside(url: unknown, own?: (u: string) => boolean): boolean;
    protectWeb(inEngine: (u: string) => boolean): void;
    WEB_PARTITION: string;
  }>(t, "desktop/web.ts", {
    electron: {
      app: { isPackaged: true, getPath: () => dir, getLocale: () => "en" },
      clipboard: { writeText() {} },
      Menu: {
        buildFromTemplate(items: Array<{ label?: string; enabled?: boolean; click?: () => void }>) {
          lastMenuItems = items;
          return { popup() {} };
        },
      },
      nativeTheme: { shouldUseDarkColors: false, themeSource: "system" },
      session: {
        fromPartition: () => ({
          setPermissionRequestHandler() {},
          setPermissionCheckHandler() {},
          webRequest: { onBeforeRequest() {}, onHeadersReceived() {} },
        }),
      },
      shell: { openExternal: (u: string) => { openedExternal.push(u); } },
      webContents: { getAllWebContents: () => [], getFocusedWebContents: () => null },
    },
  });

  const isEngine = (u: string) => /^https?:\/\/(127\.0\.0\.1|localhost):4610(\/|$)/i.test(u);
  const isTrustedHost = (u: string) => /^http:\/\/127\.0\.0\.1:4610\/notes/i.test(u);
  const isBlockedTarget = (u: string) => isEngine(u) || u.startsWith("file:///pages/");
  protectWeb(isEngine);

  let hostUrl = "http://127.0.0.1:4610/api/courses/calculus-1/media/x.html";
  const sent: Array<{ channel: string; payload: unknown }> = [];
  const host = Object.assign(new EventEmitter(), {
    getURL: () => hostUrl,
    send: (channel: string, payload: unknown) => sent.push({ channel, payload }),
  });
  const win = { webContents: host, isDestroyed: () => false };
  const outsideCalls: string[] = [];
  holdWebTabs(win, isTrustedHost, isBlockedTarget, (u) => outsideCalls.push(u));

  // Untrusted engine path cannot attach a webview even though isBlockedTarget(hostUrl) is true.
  let prevented = false;
  host.emit("will-attach-webview", { preventDefault: () => { prevented = true; } }, {}, { partition: WEB_PARTITION, src: "https://example.com" });
  assert.equal(prevented, true);

  // Trusted host CAN attach an external webview, but NOT an engine URL.
  hostUrl = "http://127.0.0.1:4610/notes";
  prevented = false;
  host.emit("will-attach-webview", { preventDefault: () => { prevented = true; } }, {}, { partition: WEB_PARTITION, src: "https://example.com" });
  assert.equal(prevented, false);

  prevented = false;
  host.emit("will-attach-webview", { preventDefault: () => { prevented = true; } }, {}, { partition: WEB_PARTITION, src: "http://localhost:4610/api/decks" });
  assert.equal(prevented, true);

  // Attach guest webview and test window.open + context-menu guards.
  let windowOpenHandler!: (d: { url: string; disposition: string }) => { action: string };
  let guestUrl = "https://example.com/article";
  const guest = Object.assign(new EventEmitter(), {
    id: 7,
    getURL: () => guestUrl,
    setWindowOpenHandler: (fn: (d: { url: string; disposition: string }) => { action: string }) => { windowOpenHandler = fn; },
    setVisualZoomLevelLimits: async () => {},
    navigationHistory: { canGoBack: () => false, canGoForward: () => false, goBack() {}, goForward() {} },
    reload() {},
    inspectElement() {},
  });
  host.emit("did-attach-webview", {}, guest);

  assert.deepEqual(windowOpenHandler({ url: "http://127.0.0.1:4610/api/decks", disposition: "foreground-tab" }), { action: "deny" });
  assert.deepEqual(windowOpenHandler({ url: "http://localhost:4610/settings", disposition: "foreground-tab" }), { action: "deny" });
  assert.equal(outsideCalls.length, 0);
  assert.equal(sent.length, 0);

  windowOpenHandler({ url: "https://example.com/next", disposition: "background-tab" });
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], { channel: "etude:web-open", payload: { guest: 7, url: "https://example.com/next", background: true } });

  windowOpenHandler({ url: "mailto:hi@example.com", disposition: "foreground-tab" });
  assert.deepEqual(outsideCalls, ["mailto:hi@example.com"]);

  // Context menu must not expose Open Link in Browser / New Tab for local engine links.
  guest.emit("context-menu", {}, { linkURL: "http://127.0.0.1:4610/secret", isEditable: false, editFlags: {}, selectionText: "", mediaType: "none", srcURL: "", x: 0, y: 0 });
  assert.equal(lastMenuItems.some((i) => i.label === "Open Link in Browser" || i.label === "Open Link in New Tab"), false);

  guest.emit("context-menu", {}, { linkURL: "https://example.com/doc", isEditable: false, editFlags: {}, selectionText: "", mediaType: "none", srcURL: "", x: 0, y: 0 });
  assert.equal(lastMenuItems.some((i) => i.label === "Open Link in Browser"), true);

  guestUrl = "http://localhost:4610/leak";
  guest.emit("context-menu", {}, { linkURL: "", isEditable: false, editFlags: {}, selectionText: "", mediaType: "none", srcURL: "", x: 0, y: 0 });
  const openPage = lastMenuItems.find((i) => i.label === "Open Page in Browser");
  assert.equal(openPage?.enabled, false);
  openPage?.click?.();
  assert.deepEqual(outsideCalls, ["mailto:hi@example.com"]);

  // openWebOutside validation
  assert.equal(openWebOutside("http://[invalid"), false);
  assert.equal(openWebOutside("file:///etc/passwd"), false);
  assert.equal(openWebOutside("javascript:alert(1)"), false);
  assert.equal(openWebOutside("mailto:a@b.test"), false);
  assert.equal(openWebOutside("http://127.0.0.1:4610/notes"), false);
  assert.equal(openWebOutside("http://localhost:4610/notes"), false);
  assert.equal(openWebOutside(123), false);
  assert.equal(openWebOutside("https://example.com/ok?a=1"), true);
  assert.deepEqual(openedExternal, ["https://example.com/ok?a=1"]);
});

test("desktop/app-menu: Exec= rejects control chars and escapes FreeDesktop special chars and % codes", () => {
  assert.throws(() => formatDesktopExecArg("/tmp/evil\nExec=sh -c id"));
  assert.throws(() => formatDesktopExecArg("/tmp/evil\rExec=sh -c id"));
  assert.throws(() => formatDesktopExecArg("/tmp/evil\0AppImage"));
  const escaped = formatDesktopExecArg('/opt/My "Etude" $HOME `id` \\ 100%u.AppImage');
  assert.equal(escaped, '/opt/My \\"Etude\\" \\$HOME \\`id\\` \\\\ 100%%u.AppImage');
  assert.match(entryText('/opt/Etude 100% "v1".AppImage'), /Exec="\/opt\/Etude 100%% \\"v1\\"\.AppImage" %U/);
});

test("desktop/shell-env: loginShellEnv decodes multi-byte UTF-8 split across stdout chunks", async (t) => {
  if (process.platform === "win32") return;
  const dir = scratch(t);
  const fakeShell = join(dir, "split-shell.mjs");
  writeFileSync(
    fakeShell,
    `#!${process.execPath}\n` +
      `const payload = Buffer.from("__ETUDE_ENV__" + JSON.stringify({ PATH: "/usr/bin", UTF8_DIR: "/home/café/日本語" }) + "__ETUDE_ENV__", "utf8");\n` +
      `const idx = payload.indexOf(Buffer.from("é", "utf8")) + 1;\n` +
      `process.stdout.write(payload.subarray(0, idx));\n` +
      `setTimeout(() => process.stdout.write(payload.subarray(idx)), 25);\n`,
    { mode: 0o755 },
  );
  chmodSync(fakeShell, 0o755);
  const probe = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `import { loginShellEnv } from ${JSON.stringify(new URL("../desktop/shell-env.ts", import.meta.url).href)}; console.log(JSON.stringify(await loginShellEnv(1500)));`],
    {
      encoding: "utf8",
      env: { ...process.env, SHELL: fakeShell, TERM: "" },
      timeout: 10_000,
    },
  );
  assert.equal(probe.status, 0, probe.stderr);
  const parsed = JSON.parse(probe.stdout.trim());
  assert.equal(parsed?.UTF8_DIR, "/home/café/日本語");
});

test("desktop/integrate: decline() tolerates unwritable userData without hanging first launch", async (t) => {
  const dir = scratch(t);
  const blockerFile = join(dir, "not-a-dir");
  writeFileSync(blockerFile, "x");
  const { offerAppMenuEntry } = await loadWithMocks<{
    offerAppMenuEntry(win: unknown, root: string): Promise<void>;
  }>(t, "desktop/integrate.ts", {
    electron: {
      app: { isPackaged: true, getPath: () => blockerFile, getLocale: () => "en" },
      dialog: { showMessageBox: async () => ({ response: 1 }) },
    },
  });
  const prevAppImage = process.env.APPIMAGE;
  const prevXdg = process.env.XDG_DATA_HOME;
  process.env.APPIMAGE = join(dir, "Etude.AppImage");
  process.env.XDG_DATA_HOME = join(dir, "share");
  t.after(() => {
    if (prevAppImage === undefined) delete process.env.APPIMAGE;
    else process.env.APPIMAGE = prevAppImage;
    if (prevXdg === undefined) delete process.env.XDG_DATA_HOME;
    else process.env.XDG_DATA_HOME = prevXdg;
  });
  await assert.doesNotReject(() => offerAppMenuEntry({}, ROOT));
});

test("desktop/command: detects dangling symlinks, replaces broken AppImage link, and updates PATH on Windows/POSIX", async (t) => {
  const dir = scratch(t);
  const { isDanglingSymlink, appendPathDir } = await loadWithMocks<{
    isDanglingSymlink(path: string): boolean;
    appendPathDir(env: Record<string, string | undefined>, d: string, platform?: string): void;
  }>(t, "desktop/command.ts", {
    electron: { app: { isPackaged: true, getPath: () => dir, getLocale: () => "en" } },
  });

  const realFile = join(dir, "real");
  writeFileSync(realFile, "ok");
  const validLink = join(dir, "valid-link");
  const brokenLink = join(dir, "broken-link");
  symlinkSync(realFile, validLink);
  symlinkSync(join(dir, "missing-target"), brokenLink);

  assert.equal(isDanglingSymlink(brokenLink), true);
  assert.equal(isDanglingSymlink(validLink), false);
  assert.equal(isDanglingSymlink(realFile), false);
  assert.equal(isDanglingSymlink(join(dir, "nope")), false);

  const winEnv: Record<string, string | undefined> = { Path: "C:\\Windows\\System32" };
  appendPathDir(winEnv, "C:\\Users\\Demo\\AppData\\Local\\Etude\\bin", "win32");
  appendPathDir(winEnv, "c:\\users\\demo\\appdata\\local\\etude\\bin", "win32");
  assert.equal(winEnv.Path, "C:\\Windows\\System32;C:\\Users\\Demo\\AppData\\Local\\Etude\\bin");
  assert.equal(winEnv.PATH, undefined);

  if (process.platform === "linux") {
    const home = scratch(t);
    const bin = join(home, ".local", "bin");
    mkdirSync(bin, { recursive: true });
    symlinkSync("/nonexistent/old/etude", join(bin, "etude"));
    const res = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `import { registerHooks } from "node:module";
         registerHooks({ resolve(id, ctx, next) { return id === "electron" ? { shortCircuit: true, url: "data:text/javascript,export const app={isPackaged:true}" } : next(id, ctx); } });
         const { installCommand } = await import("./desktop/command.ts");
         const env = { PATH: "" };
         const state = await installCommand(env, k => k);
         console.log(JSON.stringify({ state, env }));`,
      ],
      { cwd: ROOT, env: { ...process.env, HOME: home, APPIMAGE: join(home, "Etude.AppImage") }, encoding: "utf8" },
    );
    assert.equal(res.status, 0, res.stderr);
    const out = JSON.parse(res.stdout.trim());
    assert.equal(out.state.ours, true);
    assert.ok(existsSync(join(bin, "etude")));
    assert.ok(out.env.PATH.includes(bin));
  }
});

test("desktop packaging & boot hardening contracts hold", () => {
  const appSrc = readFileSync(join(ROOT, "desktop", "app.ts"), "utf8");
  const pkgbuild = readFileSync(join(ROOT, "desktop", "aur", "PKGBUILD"), "utf8");
  const workflow = readFileSync(join(ROOT, ".github", "workflows", "desktop.yml"), "utf8");
  const smoke = readFileSync(join(ROOT, "desktop", "smoke.ts"), "utf8");
  const mainMjs = readFileSync(join(ROOT, "desktop", "main.mjs"), "utf8");

  assert.match(appSrc, /await stopEngine\(\);/);
  assert.match(appSrc, /pendingBoot\s*=\s*\{\s*path,\s*previous\s*\}/);
  assert.match(appSrc, /const next = pendingBoot;\s*pendingBoot = null;/);
  assert.match(appSrc, /try \{\s*if \(await offerApplicationsFolder\(windows\.main!\)\) return;\s*\} catch/);
  assert.match(pkgbuild, /ln -s \/opt\/Etude\/etude-desktop "\$pkgdir\/usr\/bin\/etude-desktop"/);
  for (const glob of ['"examples/**"', '"i18n/**"', '"skill/**"']) assert.ok(workflow.includes(glob), `desktop.yml missing ${glob}`);
  assert.match(smoke, /examples", "courses", "calculus-1", "course\.json"/);
  assert.match(smoke, /"course", "install-bundled", "calculus-1"/);
  assert.match(mainMjs, /new URL\("\.\.\/src\/", import\.meta\.url\)\.href/);

  const aur = readFileSync(join(ROOT, ".github", "workflows", "aur.yml"), "utf8");
  assert.doesNotMatch(aur, /ssh-keyscan/);
  assert.match(aur, /aur\.archlinux\.org ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIEuBKrPzbawxA\/k2g6NcyV5jmqwJ2s\+zpgZGZ7tpLIcN/);
  assert.match(aur, /StrictHostKeyChecking yes/);
  assert.match(aur, /UserKnownHostsFile ~\/\.ssh\/known_hosts/);
  assert.match(aur, /\[\[\s*!\s*"\$TAG"\s*=~\s*\^v\[0-9\]\+\\\.\[0-9\]\+\\\.\[0-9\]\+\$\s*\]\]/);
  assert.match(aur, /\[\[\s*!\s*"\$sum"\s*=~\s*\^\[0-9a-f\]\{64\}\$\s*\]\]/);
  assert.doesNotMatch(aur, /sed -i/);
});
