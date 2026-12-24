// Hosts enabled plugins inside sandboxed iframes (hidden controllers + draggable floating views).
// Desktop + Web only (never mounted on iOS/Android native apps).
import { shortcutBlocked } from "@/lib/shortcut-blocked";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GripHorizontal, Maximize2, Minimize2, ShieldAlert, X } from "lucide-react";
import { toast } from "sonner";
import { api, type InstalledPluginInfo } from "@/lib/api";
import { apiToken, etudeFetch, isLocal } from "@/lib/transport";
import { THEME_EVENT } from "@/lib/theme";
import { navigate } from "@/lib/router";
import { isAllowedPluginRoute } from "../../../src/core/plugin-layout.ts";
import {
  addPluginCommand,
  clearPluginCommands,
  getPluginCommands,
  playPluginChime,
  PLUGIN_REVIEW_EVENT,
  PLUGINS_EVENT,
} from "@/lib/plugins";
import {
  allPluginScreenFrames,
  applyPluginUiToDom,
  clearPluginRuntimeLayout,
  clearPluginRuntimeStyle,
  getPluginRuntimeLayout,
  getPluginRuntimeStyle,
  isPluginScreenWindow,
  PLUGIN_UI_CHANGED_EVENT,
  PLUGIN_UI_RESET_EVENT,
  prunePluginUi,
  setPluginManifestLayout,
  setPluginManifestStyle,
  setPluginRuntimeLayout,
  setPluginRuntimeStyle,
  setPluginSafeMode,
  setPluginScreens,
  togglePluginSafeMode,
  usePluginUiState,
  type PluginScreenMeta,
} from "@/lib/plugin-ui";
import { useI18n } from "@/lib/i18n";

const UI_STYLE_KV_KEY = "__etude_ui_style";
const UI_LAYOUT_KV_KEY = "__etude_ui_layout";
const UI_NAV_PERMS = ["ui.screen", "ui.floating", "ui.commands", "ui.sidebar", "ui.tab", "ui.block"];

interface FloatingState {
  pluginId: string;
  view: string;
  title: string;
  width: number;
  height: number;
  x: number;
  y: number;
  fullscreen?: boolean;
}

const THEME_VARS = [
  "--foreground",
  "--background",
  "--card",
  "--card-foreground",
  "--popover",
  "--popover-foreground",
  "--sidebar",
  "--sidebar-foreground",
  "--sidebar-border",
  "--sidebar-accent",
  "--secondary",
  "--secondary-foreground",
  "--border",
  "--input",
  "--primary",
  "--primary-foreground",
  "--accent",
  "--accent-foreground",
  "--muted",
  "--muted-foreground",
  "--new",
  "--learn",
  "--review",
  "--success",
  "--warning",
  "--danger",
  "--radius",
  "--font-sans",
  "--font-serif",
  "--font-mono",
];

function readThemeVars(): { vars: Record<string, string>; colorScheme: string } {
  const cs = getComputedStyle(document.documentElement);
  const vars: Record<string, string> = {};
  for (const name of THEME_VARS) {
    const val = cs.getPropertyValue(name).trim();
    if (val) vars[name] = val;
  }
  const colorScheme = cs.colorScheme && cs.colorScheme !== "normal"
    ? cs.colorScheme
    : document.documentElement.classList.contains("dark")
      ? "dark"
      : "light";
  return { vars, colorScheme };
}

const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n));

function frameUrl(path: string): string {
  const tok = apiToken();
  return tok ? `${path}?token=${encodeURIComponent(tok)}` : path;
}

function applyNonce(html: string): string {
  const nonce = (window as unknown as { __etudeFrameNonce?: string }).__etudeFrameNonce ?? "";
  return html.replaceAll('nonce="%ETUDE_NONCE%"', () => `nonce="${nonce}"`);
}

/** Loads a plugin frame either by URL (desktop server) or fetched srcdoc with nonce (serverless web). */
export function usePluginFrameSrc(path: string | null, revision = "") {
  const [doc, setDoc] = useState<{ path: string; revision: string; html: string } | null>(null);
  const local = isLocal();
  useEffect(() => {
    if (!path || !local) {
      setDoc(null);
      return;
    }
    let live = true;
    etudeFetch(path)
      .then((r) => (r.ok ? r.text() : ""))
      .then((html) => live && setDoc(html ? { path, revision, html: applyNonce(html) } : null))
      .catch(() => live && setDoc(null));
    return () => {
      live = false;
    };
  }, [path, local, revision]);
  return local ? { srcDoc: doc?.path === path && doc.revision === revision ? doc.html : undefined } : { src: path ? frameUrl(path) : undefined };
}

function matchShortcut(e: KeyboardEvent, shortcut?: string): boolean {
  if (!shortcut) return false;
  const parts = shortcut.split("+").map((p) => p.trim().toLowerCase());
  const key = parts[parts.length - 1];
  const wantMod = parts.includes("mod") || parts.includes("cmd") || parts.includes("ctrl");
  const wantAlt = parts.includes("alt") || parts.includes("opt");
  const wantShift = parts.includes("shift");
  return (e.metaKey || e.ctrlKey) === wantMod && e.altKey === wantAlt && e.shiftKey === wantShift && e.key.toLowerCase() === key;
}

export function PluginHost() {
  const uiState = usePluginUiState();
  const [plugins, setPlugins] = useState<InstalledPluginInfo[]>([]);
  const [floating, setFloating] = useState<Record<string, FloatingState>>({});
  const pluginsRef = useRef<Map<string, InstalledPluginInfo>>(new Map());
  const hydratedUiRef = useRef<Map<string, string>>(new Map());
  const controllerFrames = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const viewFrames = useRef<Map<string, HTMLIFrameElement>>(new Map());
  const floatingRef = useRef(floating);
  floatingRef.current = floating;
  const loadVersion = useRef(0);

  const loadPlugins = useCallback(async () => {
    const version = ++loadVersion.current;
    try {
      const res = await api.plugins();
      if (version !== loadVersion.current) return;
      const enabled = res.plugins.filter((p) => p.enabled);
      const active = new Map(enabled.map((p) => [p.id, p]));
      for (const [prevId, prev] of pluginsRef.current) {
        const next = active.get(prevId);
        // Commands belong to one controller instance. Its key also changes on permission edits.
        if (!next || next.hash !== prev.hash || next.granted.join(",") !== prev.granted.join(",")) {
          clearPluginCommands(prevId);
        }
        if (!next) hydratedUiRef.current.delete(prevId);
      }
      pluginsRef.current = active;
      prunePluginUi(enabled);

      for (const p of enabled) {
        const perms = new Set(p.granted);
        if (perms.has("ui.screen")) {
          const screens: PluginScreenMeta[] = [...(p.manifest.screens ?? [])];
          const home = p.manifest.layout?.homeScreen;
          if (home && p.manifest.views && home.view in p.manifest.views && !screens.some((s) => s.id === "home")) {
            screens.push({ id: "home", title: home.title ?? p.manifest.name, view: home.view, replaceHome: true });
          }
          setPluginScreens(p.id, screens);
        } else {
          setPluginScreens(p.id, []);
        }

        if (perms.has("ui.layout") && p.manifest.layout) {
          setPluginManifestLayout(p.id, p.manifest.layout);
        } else {
          setPluginManifestLayout(p.id, null);
        }

        if (perms.has("ui.style") && p.manifest.styles && p.manifest.styles.length > 0) {
          void api
            .pluginStyles(p.id)
            .then((st) => {
              const cur = pluginsRef.current.get(p.id);
              if (cur?.hash === p.hash && cur.granted.includes("ui.style")) {
                setPluginManifestStyle(p.id, st.css);
              }
            })
            .catch(() => {});
        } else {
          setPluginManifestStyle(p.id, "");
        }

        const hydrateSig = `${p.hash}:${perms.has("ui.style") ? 1 : 0}:${perms.has("ui.layout") ? 1 : 0}`;
        if (!perms.has("storage")) {
          hydratedUiRef.current.delete(p.id);
        } else if (hydratedUiRef.current.get(p.id) !== hydrateSig) {
          hydratedUiRef.current.set(p.id, hydrateSig);
          if (perms.has("ui.style") && !getPluginRuntimeStyle(p.id)) {
            void api
              .pluginKvGet(p.id, UI_STYLE_KV_KEY)
              .then((r) => {
                const cur = pluginsRef.current.get(p.id);
                if (typeof r.value === "string" && r.value && cur?.hash === p.hash && cur.granted.includes("ui.style") && !getPluginRuntimeStyle(p.id)) {
                  setPluginRuntimeStyle(p.id, r.value);
                }
              })
              .catch(() => {});
          }
          if (perms.has("ui.layout") && Object.keys(getPluginRuntimeLayout(p.id)).length === 0) {
            void api
              .pluginKvGet(p.id, UI_LAYOUT_KV_KEY)
              .then((r) => {
                const cur = pluginsRef.current.get(p.id);
                if (
                  r.value &&
                  typeof r.value === "object" &&
                  !Array.isArray(r.value) &&
                  cur?.hash === p.hash &&
                  cur.granted.includes("ui.layout") &&
                  Object.keys(getPluginRuntimeLayout(p.id)).length === 0
                ) {
                  setPluginRuntimeLayout(p.id, r.value);
                }
              })
              .catch(() => {});
          }
        }
      }

      setPlugins(enabled);
      setFloating((prev) => {
        const next: Record<string, FloatingState> = {};
        for (const [id, f] of Object.entries(prev)) {
          const plugin = active.get(id);
          if (plugin?.granted.includes("ui.floating") && Object.hasOwn(plugin.manifest.views ?? {}, f.view)) next[id] = f;
        }
        return next;
      });
    } catch {
      // Server not ready or older backend without /api/plugins.
    }
  }, []);

  useEffect(() => {
    void loadPlugins();
    const h = () => void loadPlugins();
    window.addEventListener(PLUGINS_EVENT, h);
    return () => {
      window.removeEventListener(PLUGINS_EVENT, h);
      ++loadVersion.current;
      for (const id of pluginsRef.current.keys()) clearPluginCommands(id);
      pluginsRef.current.clear();
    };
  }, [loadPlugins]);

  // Push live theme CSS variables into all mounted plugin iframes (controllers, floating views, screens).
  const broadcastTheme = useCallback(() => {
    const { vars, colorScheme } = readThemeVars();
    for (const [id, frame] of controllerFrames.current) {
      frame.contentWindow?.postMessage({ etudePlugin: id, kind: "theme", vars, colorScheme }, "*");
    }
    for (const [id, frame] of viewFrames.current) {
      frame.contentWindow?.postMessage({ etudePlugin: id, kind: "theme", vars, colorScheme }, "*");
    }
    for (const { pluginId, frame } of allPluginScreenFrames()) {
      frame.contentWindow?.postMessage({ etudePlugin: pluginId, kind: "theme", vars, colorScheme }, "*");
    }
  }, []);

  useEffect(() => {
    const onTheme = () => {
      applyPluginUiToDom();
      broadcastTheme();
    };
    const onUiChanged = () => broadcastTheme();
    const onUiReset = () => {
      for (const [id, p] of pluginsRef.current) {
        if (p.granted.includes("storage")) {
          void api.pluginKvSet(id, UI_STYLE_KV_KEY, null).catch(() => {});
          void api.pluginKvSet(id, UI_LAYOUT_KV_KEY, null).catch(() => {});
        }
        controllerFrames.current.get(id)?.contentWindow?.postMessage({ etudePlugin: id, kind: "uiReset" }, "*");
        viewFrames.current.get(id)?.contentWindow?.postMessage({ etudePlugin: id, kind: "uiReset" }, "*");
      }
      for (const { pluginId, frame } of allPluginScreenFrames()) {
        frame.contentWindow?.postMessage({ etudePlugin: pluginId, kind: "uiReset" }, "*");
      }
    };
    window.addEventListener(THEME_EVENT, onTheme);
    window.addEventListener(PLUGIN_UI_CHANGED_EVENT, onUiChanged);
    window.addEventListener(PLUGIN_UI_RESET_EVENT, onUiReset);
    return () => {
      window.removeEventListener(THEME_EVENT, onTheme);
      window.removeEventListener(PLUGIN_UI_CHANGED_EVENT, onUiChanged);
      window.removeEventListener(PLUGIN_UI_RESET_EVENT, onUiReset);
    };
  }, [broadcastTheme]);

  // Forward review events to plugins with `events.review`.
  useEffect(() => {
    const onRev = (e: Event) => {
      const review = (e as CustomEvent).detail;
      for (const [id, p] of pluginsRef.current) {
        if (!p.granted.includes("events.review")) continue;
        controllerFrames.current.get(id)?.contentWindow?.postMessage({ etudePlugin: id, kind: "review", review }, "*");
      }
    };
    window.addEventListener(PLUGIN_REVIEW_EVENT, onRev);
    return () => window.removeEventListener(PLUGIN_REVIEW_EVENT, onRev);
  }, []);

  // Global keyboard shortcut listener: emergency Safe Mode (Ctrl+Shift+Alt+0), Escape to exit floating fullscreen, and plugin commands.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.shiftKey && e.altKey && (e.code === "Digit0" || e.key === "0" || e.key === ")")) {
        e.preventDefault();
        const nowSafe = togglePluginSafeMode();
        toast(nowSafe ? "Interface plugins paused (Safe Mode)" : "Interface plugins resumed");
        return;
      }
      if (shortcutBlocked(e)) return;
      if (e.key === "Escape") {
        const fsIds = Object.values(floatingRef.current)
          .filter((f) => f.fullscreen)
          .map((f) => f.pluginId);
        if (fsIds.length) {
          e.preventDefault();
          setFloating((prev) => {
            const next = { ...prev };
            for (const id of fsIds) {
              if (next[id]) next[id] = { ...next[id], fullscreen: false };
            }
            return next;
          });
          return;
        }
      }
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      for (const cmd of getPluginCommands()) {
        if (matchShortcut(e, cmd.shortcut)) {
          e.preventDefault();
          cmd.run();
          return;
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Central postMessage RPC dispatcher with strict iframe-source + granted-permission checks.
  useEffect(() => {
    const onMsg = async (ev: MessageEvent) => {
      const d = ev.data;
      if (!d || typeof d !== "object" || typeof d.etudePlugin !== "string") return;
      const pluginId = d.etudePlugin as string;
      const plugin = pluginsRef.current.get(pluginId);
      if (!plugin) return;

      const ctrlWin = controllerFrames.current.get(pluginId)?.contentWindow ?? null;
      const viewWin = viewFrames.current.get(pluginId)?.contentWindow ?? null;
      const fromCtrl = !!ctrlWin && ev.source === ctrlWin;
      const fromView = !!viewWin && ev.source === viewWin;
      const fromScreen = isPluginScreenWindow(pluginId, ev.source);
      if (!fromCtrl && !fromView && !fromScreen) return;
      const sender = ev.source as Window;

      if (d.kind === "ready") {
        const { vars, colorScheme } = readThemeVars();
        sender.postMessage({ etudePlugin: pluginId, kind: "theme", vars, colorScheme }, "*");
        return;
      }
      if (d.kind === "error") {
        console.warn(`[plugin:${pluginId}]`, d.message);
        return;
      }
      if (d.kind === "exitFullscreen") {
        setFloating((prev) => (prev[pluginId]?.fullscreen ? { ...prev, [pluginId]: { ...prev[pluginId], fullscreen: false } } : prev));
        return;
      }
      if (d.kind !== "call") return;

      const reply = (ok: boolean, valOrErr: unknown) => {
        sender.postMessage(
          ok
            ? { etudePlugin: pluginId, kind: "reply", id: d.id, ok: true, value: valOrErr }
            : { etudePlugin: pluginId, kind: "reply", id: d.id, ok: false, error: String(valOrErr) },
          "*",
        );
      };

      const granted = new Set(plugin.granted);
      const requirePerm = (perm: string) => {
        if (!granted.has(perm)) throw new Error(`missing permission "${perm}"`);
      };

      try {
        const args = Array.isArray(d.args) ? d.args : [];
        switch (d.op) {
          case "commands.register": {
            requirePerm("ui.commands");
            if (!fromCtrl) throw new Error("commands can only be registered from the plugin controller");
            const spec = args[0] ?? {};
            const cmdId = String(spec.id ?? "").slice(0, 64);
            const label = String(spec.label ?? cmdId).slice(0, 80);
            if (!cmdId) throw new Error("command id required");
            addPluginCommand({
              pluginId,
              pluginName: plugin.manifest.name,
              id: cmdId,
              label,
              shortcut: typeof spec.shortcut === "string" ? spec.shortcut.slice(0, 32) : undefined,
              contextMenu: !!spec.contextMenu,
              run: () => {
                controllerFrames.current.get(pluginId)?.contentWindow?.postMessage(
                  { etudePlugin: pluginId, kind: "runCommand", commandId: cmdId },
                  "*",
                );
              },
            });
            return reply(true, true);
          }
          case "floating.open": {
            requirePerm("ui.floating");
            const opts = args[0] ?? {};
            const view = String(opts.view ?? "");
            if (!plugin.manifest.views || !(view in plugin.manifest.views)) throw new Error(`unknown view "${view}"`);
            const width = clamp(Math.round(Number(opts.width) || 280), 120, 640);
            const height = clamp(Math.round(Number(opts.height) || 240), 40, 640);
            const title = String(opts.title ?? plugin.manifest.name).slice(0, 64);
            setFloating((prev) => {
              const cur = prev[pluginId];
              const x = cur ? cur.x : Math.max(16, window.innerWidth - width - 24);
              const y = cur ? cur.y : Math.max(16, window.innerHeight - height - 116);
              return { ...prev, [pluginId]: { pluginId, view, title, width, height, x, y } };
            });
            return reply(true, true);
          }
          case "floating.close": {
            requirePerm("ui.floating");
            setFloating((prev) => {
              const { [pluginId]: _, ...rest } = prev;
              return rest;
            });
            return reply(true, true);
          }
          case "floating.isOpen": {
            requirePerm("ui.floating");
            return reply(true, !!floatingRef.current[pluginId]);
          }
          case "floating.resize": {
            requirePerm("ui.floating");
            const opts = args[0] ?? {};
            setFloating((prev) => {
              const cur = prev[pluginId];
              if (!cur) return prev;
              const width = typeof opts.width === "number" && Number.isFinite(opts.width) ? clamp(Math.round(opts.width), 120, 640) : cur.width;
              const height = typeof opts.height === "number" && Number.isFinite(opts.height) ? clamp(Math.round(opts.height), 40, 640) : cur.height;
              return { ...prev, [pluginId]: { ...cur, width, height } };
            });
            return reply(true, true);
          }
          case "floating.post": {
            requirePerm("ui.floating");
            if (fromCtrl) {
              viewWin?.postMessage({ etudePlugin: pluginId, kind: "message", payload: args[0] }, "*");
              for (const { pluginId: sid, frame } of allPluginScreenFrames()) {
                if (sid === pluginId) frame.contentWindow?.postMessage({ etudePlugin: pluginId, kind: "message", payload: args[0] }, "*");
              }
            } else {
              ctrlWin?.postMessage({ etudePlugin: pluginId, kind: "message", payload: args[0] }, "*");
            }
            return reply(true, true);
          }
          case "ui.setStyle": {
            requirePerm("ui.style");
            const res = setPluginRuntimeStyle(pluginId, String(args[0] ?? ""));
            if (granted.has("storage")) {
              void api.pluginKvSet(pluginId, UI_STYLE_KV_KEY, res.css || null).catch(() => {});
            }
            return reply(true, res);
          }
          case "ui.clearStyle": {
            requirePerm("ui.style");
            clearPluginRuntimeStyle(pluginId);
            if (granted.has("storage")) {
              void api.pluginKvSet(pluginId, UI_STYLE_KV_KEY, null).catch(() => {});
            }
            return reply(true, true);
          }
          case "ui.getStyle": {
            requirePerm("ui.style");
            return reply(true, getPluginRuntimeStyle(pluginId));
          }
          case "ui.setLayout": {
            requirePerm("ui.layout");
            const res = setPluginRuntimeLayout(pluginId, args[0] ?? {});
            if (granted.has("storage")) {
              const hasKeys = Object.keys(res.layout).length > 0;
              void api.pluginKvSet(pluginId, UI_LAYOUT_KV_KEY, hasKeys ? res.layout : null).catch(() => {});
            }
            return reply(true, res);
          }
          case "ui.clearLayout": {
            requirePerm("ui.layout");
            clearPluginRuntimeLayout(pluginId);
            if (granted.has("storage")) {
              void api.pluginKvSet(pluginId, UI_LAYOUT_KV_KEY, null).catch(() => {});
            }
            return reply(true, true);
          }
          case "ui.getLayout": {
            requirePerm("ui.layout");
            return reply(true, getPluginRuntimeLayout(pluginId));
          }
          case "ui.openScreen": {
            requirePerm("ui.screen");
            const screenId = String(args[0] ?? "").trim();
            const declared = plugin.manifest.screens?.find((s) => s.id === screenId);
            const homeView = screenId === "home" ? plugin.manifest.layout?.homeScreen?.view : undefined;
            const targetView = declared?.view ?? homeView;
            if (!targetView || !plugin.manifest.views || !(targetView in plugin.manifest.views)) {
              throw new Error(`unknown screen "${screenId}"`);
            }
            const route = `/plugin/${encodeURIComponent(pluginId)}/${encodeURIComponent(screenId)}`;
            navigate(route);
            return reply(true, route);
          }
          case "ui.navigate": {
            if (!UI_NAV_PERMS.some((p) => granted.has(p))) {
              throw new Error('missing UI permission for "ui.navigate"');
            }
            const raw = String(args[0] ?? "").trim();
            if (!isAllowedPluginRoute(raw)) throw new Error(`disallowed route "${raw}"`);
            navigate(raw);
            return reply(true, raw);
          }
          case "storage.get": {
            requirePerm("storage");
            const r = await api.pluginKvGet(pluginId, String(args[0] ?? ""));
            return reply(true, r.value);
          }
          case "storage.set": {
            requirePerm("storage");
            const r = await api.pluginKvSet(pluginId, String(args[0] ?? ""), args[1]);
            return reply(true, r.value);
          }
          case "storage.getAll": {
            requirePerm("storage");
            const r = await api.pluginKvGetAll(pluginId);
            return reply(true, r.kv);
          }
          case "storage.appendEvent": {
            requirePerm("storage");
            const r = await api.pluginAppendEvent(pluginId, String(args[0] ?? ""), args[1]);
            return reply(true, r);
          }
          case "storage.listEvents": {
            requirePerm("storage");
            const r = await api.pluginListEvents(pluginId, args[0] ?? {});
            return reply(true, r.events);
          }
          case "notify": {
            requirePerm("notify");
            const opts = args[0] ?? {};
            const title = String(opts.title ?? plugin.manifest.name).slice(0, 120);
            const description = typeof opts.description === "string" ? opts.description.slice(0, 240) : undefined;
            if (opts.chime) playPluginChime();
            const actionLabel = typeof opts.actionLabel === "string" ? opts.actionLabel.slice(0, 40) : undefined;
            const actionId = typeof opts.actionId === "string" ? opts.actionId.slice(0, 64) : undefined;
            toast(title, {
              description,
              ...(actionLabel && actionId
                ? {
                    action: {
                      label: actionLabel,
                      onClick: () => {
                        controllerFrames.current.get(pluginId)?.contentWindow?.postMessage(
                          { etudePlugin: pluginId, kind: "action", actionId },
                          "*",
                        );
                      },
                    },
                  }
                : {}),
            });
            return reply(true, true);
          }
          case "read.decks": {
            requirePerm("read.decks");
            const decks = await api.decks();
            return reply(
              true,
              decks.map((d) => ({ name: d.name, cards: d.cards, new: d.new, learning: d.learning, review: d.review })),
            );
          }
          case "read.cards": {
            requirePerm("read.cards");
            const q = typeof args[0]?.query === "string" ? args[0].query : "";
            const res = await api.search(q, { limit: Math.min(200, Number(args[0]?.limit) || 50) });
            return reply(true, res.rows);
          }
          case "read.reviews": {
            requirePerm("read.reviews");
            const days = clamp(Number(args[0]?.days) || 30, 1, 365);
            const stats = await api.stats({}, days);
            return reply(true, { today: stats.today, streak: stats.streak, days: stats.days });
          }
          case "read.notes": {
            requirePerm("read.notes");
            const notes = await api.notes();
            return reply(
              true,
              notes.map((n) => ({ id: n.id, title: n.title, kind: n.kind, updated: n.updated })),
            );
          }
          case "write.createCard": {
            requirePerm("write.cards");
            const spec = args[0] ?? {};
            const id = typeof spec.id === "string" && spec.id.trim() ? spec.id.trim() : `${pluginId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
            const res = await api.saveItem(id, {
              type: String(spec.type ?? "basic"),
              deck: String(spec.deck ?? "Default"),
              fields: typeof spec.fields === "object" && spec.fields ? spec.fields : {},
              tags: Array.isArray(spec.tags) ? spec.tags.map(String) : [],
            });
            return reply(true, res);
          }
          case "write.createNote": {
            requirePerm("write.notes");
            const spec = args[0] ?? {};
            const res = await api.createNote({
              title: String(spec.title ?? ""),
              parentId: typeof spec.parentId === "string" ? spec.parentId : undefined,
            });
            return reply(true, { id: res.id, title: res.title });
          }
          default:
            throw new Error(`unknown plugin operation "${String(d.op)}"`);
        }
      } catch (e) {
        reply(false, (e as Error).message || "plugin error");
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const closeFloating = (id: string) =>
    setFloating((prev) => {
      const { [id]: _, ...rest } = prev;
      return rest;
    });

  const moveFloating = (id: string, x: number, y: number) =>
    setFloating((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], x, y } } : prev));

  const toggleFullscreen = (id: string) =>
    setFloating((prev) => (prev[id] ? { ...prev, [id]: { ...prev[id], fullscreen: !prev[id].fullscreen } } : prev));

  return (
    <>
      {plugins.map((p) => (
        <PluginControllerIframe
          key={`${p.id}:${p.hash}:${p.granted.join(",")}`}
          plugin={p}
          onRef={(el) => {
            if (el) controllerFrames.current.set(p.id, el);
            else controllerFrames.current.delete(p.id);
          }}
        />
      ))}
      {Object.values(floating).map((f) => {
        const plugin = plugins.find((p) => p.id === f.pluginId);
        if (!plugin) return null;
        return (
          <FloatingPanel
            key={`${f.pluginId}:${f.view}:${plugin.hash}:${plugin.granted.join(",")}`}
            panel={f}
            plugin={plugin}
            onClose={() => closeFloating(f.pluginId)}
            onMove={(x, y) => moveFloating(f.pluginId, x, y)}
            onToggleFullscreen={() => toggleFullscreen(f.pluginId)}
            onFrameRef={(el) => {
              if (el) viewFrames.current.set(f.pluginId, el);
              else viewFrames.current.delete(f.pluginId);
            }}
          />
        );
      })}
      {uiState.safeMode &&
        createPortal(
          <div
            role="status"
            aria-live="polite"
            data-plugin-safe-mode="1"
            className="items-center gap-2 rounded-full border border-border bg-card/95 px-3.5 py-1.5 text-xs text-foreground shadow-[var(--et-glass-shadow)] ring-1 ring-amber-600/35 backdrop-blur-md dark:ring-amber-400/35"
          >
            <ShieldAlert className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden />
            <span className="font-medium text-foreground">Interface plugins paused</span>
            <span className="text-muted-foreground" aria-hidden>·</span>
            <button
              type="button"
              onClick={() => navigate("/settings#plugins")}
              className="font-medium text-foreground underline-offset-2 transition-colors hover:underline motion-reduce:transition-none"
            >
              Open Plugins
            </button>
            <span className="text-muted-foreground" aria-hidden>·</span>
            <button
              type="button"
              onClick={() => setPluginSafeMode(false)}
              className="rounded-full border border-border bg-background px-2.5 py-0.5 font-medium text-foreground transition-colors hover:bg-primary hover:text-primary-foreground motion-reduce:transition-none"
            >
              Exit Safe Mode
            </button>
          </div>,
          document.body,
        )}
    </>
  );
}

function PluginControllerIframe({ plugin, onRef }: { plugin: InstalledPluginInfo; onRef(el: HTMLIFrameElement | null): void }) {
  const { t } = useI18n();
  const frameProps = usePluginFrameSrc(`/frame-plugin/${encodeURIComponent(plugin.id)}/main`);
  if (!frameProps.src && !frameProps.srcDoc) return null;
  return (
    <iframe
      ref={onRef}
      title={t("shell.plugin.controllerTitle", { name: plugin.manifest.name })}
      sandbox="allow-scripts"
      aria-hidden="true"
      tabIndex={-1}
      style={{ display: "none" }}
      {...frameProps}
    />
  );
}

function FloatingPanel({
  panel,
  plugin,
  onClose,
  onMove,
  onToggleFullscreen,
  onFrameRef,
}: {
  panel: FloatingState;
  plugin: InstalledPluginInfo;
  onClose(): void;
  onMove(x: number, y: number): void;
  onToggleFullscreen(): void;
  onFrameRef(el: HTMLIFrameElement | null): void;
}) {
  const { t } = useI18n();
  const frameProps = usePluginFrameSrc(`/frame-plugin/${encodeURIComponent(panel.pluginId)}/view/${encodeURIComponent(panel.view)}`);
  const [dragging, setDragging] = useState(false);
  const dragCleanup = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanup.current?.(), []);
  const full = !!panel.fullscreen;

  const startDrag = (e: React.PointerEvent) => {
    if (full) return;
    if ((e.target as HTMLElement).closest("button")) return;
    e.preventDefault();
    dragCleanup.current?.();
    // The viewport may have shrunk since the last drag. Start at the displayed position.
    const rect = e.currentTarget.parentElement!.getBoundingClientRect();
    const zoom = parseFloat(document.documentElement.style.zoom) || 1;
    const ox = e.clientX - rect.left;
    const oy = e.clientY - rect.top;
    setDragging(true);
    const onMoveEvt = (ev: PointerEvent) => {
      const nx = clamp((ev.clientX - ox) / zoom, 8, (window.innerWidth - rect.width) / zoom - 8);
      const ny = clamp((ev.clientY - oy) / zoom, 8, (window.innerHeight - rect.height) / zoom - 8);
      onMove(nx, ny);
    };
    const cleanup = () => {
      window.removeEventListener("pointermove", onMoveEvt);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
      if (dragCleanup.current === cleanup) dragCleanup.current = null;
    };
    const onEnd = () => {
      cleanup();
      setDragging(false);
    };
    dragCleanup.current = cleanup;
    window.addEventListener("pointermove", onMoveEvt);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  return createPortal(
    <div
      role="region"
      aria-label={panel.title}
      data-plugin-floating={panel.pluginId}
      data-fullscreen={full ? "true" : undefined}
      className={
        full
          ? "fixed inset-0 z-50 flex flex-col overflow-hidden bg-background"
          : "fixed z-40 flex max-h-[calc(100%-16px)] max-w-[calc(100%-16px)] flex-col overflow-hidden rounded-2xl border border-border bg-card/95 shadow-[var(--et-glass-shadow-lg)] backdrop-blur-md"
      }
      style={full ? undefined : {
        left: `clamp(8px, ${panel.x}px, 100% - ${panel.width + 8}px)`,
        top: `clamp(8px, ${panel.y}px, 100% - 2rem - ${panel.height + 10}px)`,
        width: panel.width,
      }}
    >
      <div
        onPointerDown={startDrag}
        onDoubleClick={(e) => {
          if ((e.target as HTMLElement).closest("button")) return;
          onToggleFullscreen();
        }}
        className={
          full
            ? "flex h-9 shrink-0 items-center gap-1.5 border-b border-border/50 px-3 select-none"
            : "flex h-8 cursor-grab items-center gap-1.5 border-b border-border/70 px-2.5 select-none active:cursor-grabbing"
        }
      >
        {!full && <GripHorizontal className="size-3.5 text-muted-foreground/70" aria-hidden />}
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-foreground/90">{panel.title}</span>
        <button
          type="button"
          aria-label={t("desktop.menu.role.toggleFullScreen")}
          title={t("desktop.menu.role.toggleFullScreen")}
          onClick={onToggleFullscreen}
          className="grid size-5 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {full ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />}
        </button>
        <button
          type="button"
          aria-label={t("shell.plugin.closeFloatingAria", { title: panel.title })}
          onClick={onClose}
          className="grid size-5 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
      {(frameProps.src || frameProps.srcDoc) && (
        <iframe
          ref={onFrameRef}
          title={t("shell.plugin.viewTitle", { plugin: plugin.manifest.name, title: panel.title })}
          sandbox="allow-scripts"
          style={
            full
              ? { width: "100%", height: "100%", flex: 1, display: "block", border: 0 }
              : { width: "100%", height: panel.height, minHeight: 0, display: "block", border: 0, pointerEvents: dragging ? "none" : "auto" }
          }
          {...frameProps}
        />
      )}
    </div>,
    document.body,
  );
}
