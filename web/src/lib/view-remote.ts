// The app's end of `etude view`: it tells the server what the app shows, and carries out the commands the CLI or
// an agent leaves for it. The app shell does what's about the whole app (the sidebar, the Ask panel, which screen);
// the Notebook page does its tabs and panes. Until the Notebook is on screen, a command for it waits here and the
// app goes to the Notebook.
import { api, type ViewCommand, type ViewShell } from "@/lib/api";
import { onWindowWake } from "@/lib/focus-wake";
import { isRealtimeConnected, onRealtimeState, subscribeView } from "@/lib/realtime";
import { appPath, navigate } from "@/lib/router";
import { isLocal } from "@/lib/transport";

type Handler = (cmd: ViewCommand) => Promise<void> | void;
let handler: Handler | null = null;
let shellHandler: Handler | null = null;
let waiting: (ViewCommand & { seq: number })[] = [];
let applied: number | undefined;
let failed: { seq: number; error: string } | undefined;
let route = typeof location === "undefined" ? "/" : appPath() + location.search;
let panes: unknown[] = [];
let shell: ViewShell | undefined;
let heard = false;
let started = false;

/** What the app itself does, without the Notebook. */
const SHELL = new Set<ViewCommand["action"]>(["sidebar", "pages", "panel", "go", "sidebar-items", "workspace", "workspace-home"]);

// With more than one window open (lib/window-store.ts; or on another computer showing the same engine), the one used
// last answers: it carries out the commands and says what it shows. The others keep counting so they don't replay old
// commands when they take over. Windows of one browser agree through localStorage; the server (/api/view/owner) has
// the last word across browsers and computers.
const OWNER_KEY = "etude.view.owner";
const me = Math.random().toString(36).slice(2, 10);
/** The window that answers, as "id time": it renews the time while it's open, so a window that crashed stops counting. */
const owner = (): string | null => {
  try {
    const [id, at] = (localStorage.getItem(OWNER_KEY) ?? "").split(" ");
    return id && Date.now() - Number(at) < 60_000 ? id : null;
  } catch {
    return me;
  }
};
/** The window the server last heard was used, from the command polls; undefined until one answered. */
let serverOwner: string | null | undefined;
const mine = () => {
  if (serverOwner && serverOwner !== me) return false;
  const o = owner();
  return o === null || o === me;
};
const tellServer = () => void api.viewOwner(me).then((r) => (serverOwner = r.owner), () => {});
let lastStampAt = 0;
let lastClaimCheckAt = 0;
const stamp = () => {
  lastStampAt = Date.now();
  try {
    localStorage.setItem(OWNER_KEY, `${me} ${lastStampAt}`);
  } catch {}
};
function claim() {
  const now = Date.now();
  if (serverOwner === me && owner() === me) {
    if (now - lastClaimCheckAt < 500) return;
    lastClaimCheckAt = now;
    if (now - lastStampAt > 2_000) stamp();
    return;
  }
  lastClaimCheckAt = now;
  tellServer();
  serverOwner = me;
  stamp();
  lastReportedJson = null;
  report(true);
}

// All surviving windows receive the same removal event. If they all claim at once,
// the server and localStorage can pick different winners and every window ignores the next command.
function claimVacancy() {
  const take = () => {
    if (owner() === null) claim();
  };
  if (navigator.locks) void navigator.locks.request(OWNER_KEY, take).catch(take);
  else take();
}

let lastReportedJson: string | null = null;
let reportTimer: ReturnType<typeof setTimeout> | null = null;

const report = (force = false) => {
  if (reportTimer !== null) {
    clearTimeout(reportTimer);
    reportTimer = null;
  }
  if (isLocal() || !heard || !mine()) return;
  const payload = { route, panes, shell, applied, failed };
  const json = JSON.stringify(payload);
  if (!force && json === lastReportedJson) return;
  lastReportedJson = json;
  void api.viewState(payload).catch(() => {
    if (lastReportedJson === json) lastReportedJson = null;
  });
};

const scheduleReport = (delayMs = 100) => {
  if (isLocal()) return;
  if (reportTimer !== null) clearTimeout(reportTimer);
  reportTimer = setTimeout(() => {
    reportTimer = null;
    report(false);
  }, delayMs);
};

async function run(c: ViewCommand & { seq: number }) {
  // Another window answers (the palette's own, seq -1, are always this window's).
  if (c.seq >= 0 && !mine()) return;
  const h = SHELL.has(c.action) ? shellHandler : handler;
  if (!h) {
    waiting.push(c);
    if (!SHELL.has(c.action)) navigate("/notes", { top: true });
    return;
  }
  try {
    await h(c);
  } catch (e) {
    if (c.seq < 0) return;
    failed = { seq: c.seq, error: (e as Error)?.message || String(e) };
  }
  // seq -1: the palette's own, which nobody outside waits on.
  if (c.seq < 0) return;
  applied = c.seq;
  // The page reports its new panes on its own; debounce coalesces them with `applied` or flushes even if nothing moved.
  scheduleReport(100);
}

/** Starts listening, once, for the life of the app. Skipped in serverless/mobile mode where there is no CLI `etude view`. */
export function startViewRemote() {
  if (started || typeof window === "undefined" || isLocal()) return;
  started = true;
  if (document.hasFocus() || owner() === null) claim();
  onWindowWake(claim, { cooldownMs: 0 });
  // Closing (or reloading) the window that answered: one of the others takes over.
  window.addEventListener("pagehide", () => {
    if (owner() !== me) return;
    try {
      localStorage.removeItem(OWNER_KEY);
    } catch {}
  });
  window.addEventListener("storage", (e) => {
    if (e.key === OWNER_KEY && e.newValue === null) claimVacancy();
  });
  let seq: number | null = null;
  let queue: Promise<void> = Promise.resolve();
  const handleOwner = (remoteOwner: string | null | undefined) => {
    if (remoteOwner !== undefined) serverOwner = remoteOwner;
    // Nobody holds it (the server restarted, or the window that did went quiet): the one in front takes it.
    if (remoteOwner === null && document.hasFocus()) claim();
  };
  const applyBatch = (nextSeq: number, commands: (ViewCommand & { seq: number })[], remoteOwner?: string | null) => {
    handleOwner(remoteOwner);
    const fresh = commands.filter((c) => c.seq > (seq ?? -1));
    seq = Math.max(seq ?? 0, nextSeq);
    if (!fresh.length) return;
    queue = queue.then(async () => {
      for (const c of fresh) await run(c);
    });
  };

  // Primary channel: multiplexed WebSocket (/api/ws), consuming 0 HTTP/1.1 connection slots.
  subscribeView({
    getAfter: () => seq,
    onInit: (s, remoteOwner) => {
      seq = seq === null ? s : Math.max(seq, s);
      handleOwner(remoteOwner);
    },
    onCommands: (s, commands, remoteOwner) => applyBatch(s, commands, remoteOwner),
  });

  // Fallback when WS is unavailable (e.g. proxy blocking upgrades or offline): non-blocking short poll
  // (`wait=0`) with an in-flight guard — NEVER holds an HTTP/1.1 socket open for 20 s.
  let fallbackTimer: ReturnType<typeof setInterval> | null = null;
  let fallbackDelay: ReturnType<typeof setTimeout> | null = null;
  let polling = false;
  const pollOnce = async () => {
    if (polling || isRealtimeConnected()) return;
    if (document.visibilityState !== "visible" && !mine()) return;
    polling = true;
    try {
      const r = seq === null ? await api.viewCommands() : await api.viewCommands(seq, { wait: 0 });
      if (seq === null) {
        seq = r.seq;
        handleOwner(r.owner);
      } else {
        applyBatch(r.seq, r.commands, r.owner);
      }
    } catch {
      // Offline or restarting: next tick retries.
    } finally {
      polling = false;
    }
  };
  const stopFallback = () => {
    if (fallbackDelay) {
      clearTimeout(fallbackDelay);
      fallbackDelay = null;
    }
    if (fallbackTimer) {
      clearInterval(fallbackTimer);
      fallbackTimer = null;
    }
  };
  const startFallback = () => {
    if (isRealtimeConnected() || fallbackTimer) return;
    void pollOnce();
    fallbackTimer = setInterval(() => void pollOnce(), 1500);
  };
  onRealtimeState((connected) => {
    if (connected) stopFallback();
    else startFallback();
  });
  // Give the initial WS handshake a moment before starting the HTTP fallback poller.
  fallbackDelay = setTimeout(() => {
    fallbackDelay = null;
    if (!isRealtimeConnected()) startFallback();
  }, 600);
  // Still here: an app that goes quiet is taken as closed.
  setInterval(() => {
    if (owner() === me) stamp();
    else if (owner() === null) claimVacancy();
    if (serverOwner === me) tellServer();
    report(true);
  }, 20_000);
}

function flush() {
  const w = waiting.filter((c) => (SHELL.has(c.action) ? shellHandler : handler));
  if (!w.length) return;
  waiting = waiting.filter((c) => !w.includes(c));
  void (async () => {
    for (const c of w) await run(c);
  })();
}

/** The same commands from inside the app (the command palette): carried out here, or once the Notebook shows. */
export async function applyView(c: ViewCommand) {
  const h = SHELL.has(c.action) ? shellHandler : handler;
  if (!h) {
    waiting.push({ ...c, seq: -1 });
    if (!SHELL.has(c.action)) navigate("/notes", { top: true });
    return;
  }
  await h(c);
}

/** What the Notebook showed last (its panes, with their boxes), and the shell; empty until they've reported. */
export const viewNow = () => ({ panes: panes as ViewPane[], shell, heard });
export type ViewPane = { n: number; focused: boolean; front: { id: string; kind: string; title: string } | null; tabs: { id: string; kind: string; title: string }[]; box?: { x: number; y: number; w: number; h: number } };

/** The Notebook page takes the tab and pane commands while it's on screen. */
export function setViewHandler(h: Handler | null) {
  handler = h;
  if (h) flush();
}

/** The app shell takes the sidebar, the Ask panel and going to another screen. */
export function setShellHandler(h: Handler | null) {
  shellHandler = h;
  if (h) flush();
}

/** What the Notebook shows now, for `etude view show`. */
export function reportView(_route: string, p: unknown[]) {
  panes = p;
  heard = true;
  scheduleReport();
}

/** The screen, the sidebar, Notes' pages and the Ask panel. */
export function reportShell(r: string, s: ViewShell) {
  route = r;
  shell = s;
  heard = true;
  scheduleReport();
}
