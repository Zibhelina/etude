// Plugin frames: the hidden controller and the views, with the bridge both load.
import { netConnectOrigins } from "../core/plugins.ts";
import { esc, injectIntoHead } from "./frame-html.ts";

// ------------------------------------------------------------------ plugin frames

/**
 * Strict Content-Security-Policy for plugin controller and view iframes.
 * No external scripts, no eval, no sub-frames, and outbound `connect-src` is `'none'`
 * unless the user explicitly granted `net:<host>` permissions.
 */
export function pluginCsp(granted: string[]): string {
  const origins = netConnectOrigins(granted);
  return [
    "default-src 'none'",
    "script-src 'unsafe-inline'",
    "style-src 'unsafe-inline'",
    "img-src data: blob:",
    "media-src data: blob:",
    "font-src data:",
    `connect-src ${origins.length ? origins.join(" ") : "'none'"}`,
    "frame-src 'none'",
    "object-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
  ].join("; ");
}

function pluginBridgeScript(pluginId: string, mode: "controller" | "view", view: string | null): string {
  const meta = JSON.stringify({ pluginId, mode, view }).replace(/</g, "\\u003c");
  return `(() => {
  const META = ${meta};
  let seq = 0;
  const pending = new Map();
  const cmdHandlers = new Map();
  const msgHandlers = [];
  const actionHandlers = [];
  const reviewHandlers = [];
  const uiResetHandlers = [];

  function call(op, args) {
    const id = ++seq;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      window.parent.postMessage({ etudePlugin: META.pluginId, kind: "call", id, op, args: args ?? [] }, "*");
    });
  }

  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || d.etudePlugin !== META.pluginId) return;
    if (d.kind === "reply" && pending.has(d.id)) {
      const p = pending.get(d.id);
      pending.delete(d.id);
      if (d.ok) p.resolve(d.value);
      else p.reject(new Error(d.error || "plugin call failed"));
      return;
    }
    if (d.kind === "theme" && d.vars && typeof d.vars === "object") {
      for (const [k, v] of Object.entries(d.vars)) {
        if (typeof k === "string" && k.startsWith("--") && typeof v === "string") {
          document.documentElement.style.setProperty(k, v);
        }
      }
      if (typeof d.colorScheme === "string" && /^(light|dark|light dark|dark light)$/.test(d.colorScheme)) {
        document.documentElement.style.colorScheme = d.colorScheme;
      }
      return;
    }
    if (d.kind === "runCommand" && cmdHandlers.has(d.commandId)) {
      Promise.resolve(cmdHandlers.get(d.commandId)()).catch((err) => {
        window.parent.postMessage({ etudePlugin: META.pluginId, kind: "error", message: String(err?.message || err) }, "*");
      });
      return;
    }
    if (d.kind === "message") {
      for (const fn of msgHandlers) try { fn(d.payload); } catch {}
      return;
    }
    if (d.kind === "action") {
      for (const fn of actionHandlers) try { fn(d.actionId); } catch {}
      return;
    }
    if (d.kind === "review") {
      for (const fn of reviewHandlers) try { fn(d.review); } catch {}
      return;
    }
    if (d.kind === "uiReset") {
      for (const fn of uiResetHandlers) try { fn(); } catch {}
    }
  });

  window.etude = Object.freeze({
    pluginId: META.pluginId,
    mode: META.mode,
    view: META.view,
    commands: Object.freeze({
      register(cmd) {
        if (!cmd || typeof cmd.id !== "string" || typeof cmd.run !== "function") throw new Error("command requires id and run()");
        const registration = call("commands.register", [{ id: cmd.id, label: String(cmd.label || cmd.id), shortcut: cmd.shortcut ? String(cmd.shortcut) : undefined, contextMenu: !!cmd.contextMenu }]);
        // Controllers often register commands without awaiting them. Only keep accepted
        // handlers, and still return the original promise to callers that handle errors.
        registration.then(
          () => cmdHandlers.set(cmd.id, cmd.run),
          (error) => console.warn("Plugin command unavailable", META.pluginId, cmd.id, error.message)
        );
        return registration;
      },
    }),
    floating: Object.freeze({
      open: (opts) => call("floating.open", [opts ?? {}]),
      close: () => call("floating.close", []),
      isOpen: () => call("floating.isOpen", []),
      resize: (opts) => call("floating.resize", [opts ?? {}]),
      post: (payload) => call("floating.post", [payload]),
    }),
    ui: Object.freeze({
      setStyle: (css) => call("ui.setStyle", [String(css ?? "")]),
      clearStyle: () => call("ui.clearStyle", []),
      getStyle: () => call("ui.getStyle", []),
      setLayout: (layout) => call("ui.setLayout", [layout ?? {}]),
      clearLayout: () => call("ui.clearLayout", []),
      getLayout: () => call("ui.getLayout", []),
      openScreen: (screenId) => call("ui.openScreen", [String(screenId ?? "")]),
      navigate: (route) => call("ui.navigate", [String(route ?? "")]),
    }),
    storage: Object.freeze({
      get: (key) => call("storage.get", [String(key)]),
      set: (key, value) => call("storage.set", [String(key), value]),
      getAll: () => call("storage.getAll", []),
      appendEvent: (kind, payload) => call("storage.appendEvent", [String(kind), payload]),
      listEvents: (opts) => call("storage.listEvents", [opts ?? {}]),
    }),
    notify: (opts) => call("notify", [opts ?? {}]),
    read: Object.freeze({
      decks: () => call("read.decks", []),
      cards: (opts) => call("read.cards", [opts ?? {}]),
      reviews: (opts) => call("read.reviews", [opts ?? {}]),
      notes: (opts) => call("read.notes", [opts ?? {}]),
    }),
    write: Object.freeze({
      createCard: (opts) => call("write.createCard", [opts ?? {}]),
      createNote: (opts) => call("write.createNote", [opts ?? {}]),
    }),
    onMessage: (fn) => { if (typeof fn === "function") msgHandlers.push(fn); },
    onAction: (fn) => { if (typeof fn === "function") actionHandlers.push(fn); },
    onReview: (fn) => { if (typeof fn === "function") reviewHandlers.push(fn); },
    onUiReset: (fn) => { if (typeof fn === "function") uiResetHandlers.push(fn); },
  });

  window.parent.postMessage({ etudePlugin: META.pluginId, kind: "ready", mode: META.mode, view: META.view }, "*");
})();`;
}

/** Sandboxed hidden controller iframe for a plugin's `main.js`. */
export function pluginControllerFrame(pluginId: string, mainJs: string, granted: string[]): string {
  const bridge = pluginBridgeScript(pluginId, "controller", null);
  return `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${pluginCsp(granted)}">
</head>
<body>
<script>${esc(bridge)}</script>
<script>
(async () => {
  try {
    const etude = window.etude;
${esc(mainJs)}
  } catch (err) {
    window.parent.postMessage({ etudePlugin: ${JSON.stringify(pluginId)}, kind: "error", message: String(err && err.message || err) }, "*");
  }
})();
</script>
</body>
</html>`;
}

/** Sandboxed UI view iframe for one of a plugin's HTML views (floating panel, sidebar, tab). */
export function pluginViewFrame(pluginId: string, viewId: string, viewHtml: string, granted: string[]): string {
  const bridge = pluginBridgeScript(pluginId, "view", viewId);
  // Strip any author-supplied CSP or <base> tag so the host's CSP always wins.
  const cleaned = viewHtml
    .replace(/<meta[^>]+http-equiv\s*=\s*["']?content-security-policy["']?[^>]*>/gi, "")
    .replace(/<base\b[^>]*>/gi, "");
  const headInject = `<meta http-equiv="Content-Security-Policy" content="${pluginCsp(granted)}">\n<script>${esc(bridge)}</script>\n`;
  return injectIntoHead(cleaned, headInject);
}
