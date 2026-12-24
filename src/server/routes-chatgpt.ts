// Sign in with the ChatGPT plan, and the first launch's one-time claim, which also asks whether the browser is local.
import type { Context, Hono } from "hono";
import { EtudeError, type Etude } from "../core/engine.ts";
import { chatGptNativeHost, readChatGptHostId } from "../core/chatgpt.ts";
import { body } from "./http.ts";
import { forwardedHost } from "./route-ctx.ts";

export function chatGptRoutes(app: Hono, etude: Etude) {
  // The sign-in listener runs here, so its 127.0.0.1 callback only reaches a browser on this machine.
  let login: { url: string; started: number; opened?: boolean; error?: string; cancel?: () => void } | null = null;
  let models: { at: number; rows: { slug: string; displayName: string }[] } | null = null;
  const loginState = () => (login ? (login.error ? { state: "error", error: login.error } : { state: "pending", url: login.url }) : null);
  const isLoopbackHost = (h: string) => /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?)$/i.test(h.replace(/:\d+$/, ""));
  const requestHost = (c: Context) => forwardedHost(c);
  const localBrowser = (c: Context) => {
    const rawHost = (c.req.header("host") ?? "").split(",")[0].trim();
    if (rawHost && !isLoopbackHost(rawHost)) return false;
    const rawFwdList = (c.req.header("x-forwarded-host") ?? "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const rawFwd = rawFwdList.length ? rawFwdList[rawFwdList.length - 1] : "";
    if (rawFwd && !isLoopbackHost(rawFwd)) return false;
    return isLoopbackHost(requestHost(c));
  };
  // Device-local first launch only. Remote windows never take the local workspace's one-shot claim.
  app.post("/api/settings/navigation/claim", (c) => c.json({ claimed: (String(process.platform) === "browser" || localBrowser(c)) && etude.db.claimNavigationDefaults() }));
  const cancelActiveLogin = () => {
    const prev = login;
    login = null;
    try {
      prev?.cancel?.();
    } catch {
      // Best-effort shutdown of the loopback listener.
    }
  };

  app.post("/api/chatgpt/login", async (c) => {
    const host = requestHost(c);
    // The phone apps run this app in the page's worker with their own listener and browser sheet.
    const nativeApp = !!chatGptNativeHost();
    if (!nativeApp && !localBrowser(c))
      return c.json({
        remote: true,
        host,
        cli: "etude settings chatgpt login",
        message:
          "Sign-in finishes on 127.0.0.1, which this browser can't reach. Run `etude settings chatgpt login` on the machine running Etude; if that machine has no browser, sign in here and run `etude settings chatgpt import <file>` there with the copied ~/.etude/chatgpt.json.",
      });
    const b = await body<{ restart?: unknown }>(c).catch((): { restart?: unknown } => ({}));
    if (b.restart) cancelActiveLogin();
    if (login && !login.error) return c.json({ pending: true, url: login.url, host, opened: login.opened });
    const session = await etude.chatgptLogin().catch((e) => {
      throw new EtudeError(`couldn't start ChatGPT sign-in: ${(e as Error).message}`, 502);
    });
    const current: { url: string; started: number; opened?: boolean; error?: string; cancel?: () => void } = {
      url: session.url,
      started: Date.now(),
      opened: session.opened,
      cancel: session.cancel,
    };
    login = current;
    session.wait.then(
      () => {
        if (login === current) login = null;
      },
      (e: Error) => {
        if (login === current) current.error = e.message;
      },
    );
    return c.json({ pending: true, url: session.url, host, opened: session.opened });
  });

  app.post("/api/chatgpt/cancel", (c) => {
    cancelActiveLogin();
    return c.json({ cancelled: true, ...etude.chatgptStatus(), login: loginState() });
  });

  app.get("/api/chatgpt/status", async (c) => {
    const status = etude.chatgptStatus();
    if (status.signedIn && status.plan === "enabled" && (!models || Date.now() - models.at > 5 * 60 * 1000)) {
      const rows = await etude.chatgptModels().catch(() => []);
      models = { at: Date.now(), rows };
    }
    return c.json({
      ...status,
      hostId: readChatGptHostId(etude.home),
      models: status.signedIn ? (models?.rows ?? []) : [],
      login: loginState(),
    });
  });

  app.post("/api/chatgpt/logout", async (c) => {
    cancelActiveLogin();
    models = null;
    return c.json({ ...(await etude.chatgptLogout()), ...etude.chatgptStatus() });
  });
}
