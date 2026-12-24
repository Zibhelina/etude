import type { InstalledPluginInfo } from "./types/plugins";
import { call, read, qs, invalidateApiCache } from "./client";

export const pluginsApi = {
  plugins: () => read("plugins", 1500, "/api/plugins"),
  installBundledPlugin: (id: string, grant?: string[]) =>
    call<{ plugin: InstalledPluginInfo; status: string; pausedForPermissions: boolean }>("POST", "/api/plugins/install-bundled", { id, ...(grant ? { grant } : {}) }).then((r) => {
      invalidateApiCache("plugins");
      return r;
    }),
  updatePlugin: (id: string, patch: { enabled?: boolean; granted?: string[] }) =>
    call<InstalledPluginInfo>("PATCH", `/api/plugins/${encodeURIComponent(id)}`, patch).then((r) => {
      invalidateApiCache("plugins");
      return r;
    }),
  uninstallPlugin: (id: string) =>
    call<{ removed: string }>("DELETE", `/api/plugins/${encodeURIComponent(id)}`).then((r) => {
      invalidateApiCache("plugins");
      return r;
    }),
  pluginStyles: (id: string) => call<{ css: string; warnings: string[] }>("GET", `/api/plugins/${encodeURIComponent(id)}/styles`),
  pluginKvGetAll: (id: string) => call<{ kv: Record<string, unknown> }>("GET", `/api/plugins/${encodeURIComponent(id)}/kv`),
  pluginKvGet: (id: string, key: string) => call<{ key: string; value: unknown }>("GET", `/api/plugins/${encodeURIComponent(id)}/kv/${encodeURIComponent(key)}`),
  pluginKvSet: (id: string, key: string, value: unknown) => call<{ key: string; value: unknown }>("PUT", `/api/plugins/${encodeURIComponent(id)}/kv/${encodeURIComponent(key)}`, { value }),
  pluginListEvents: (id: string, opts: { kind?: string; after?: number; limit?: number } = {}) =>
    call<{ events: { id: number; pluginId: string; ts: string; kind: string; payload: unknown }[] }>("GET", `/api/plugins/${encodeURIComponent(id)}/events${qs(opts)}`),
  pluginAppendEvent: (id: string, kind: string, payload: unknown) =>
    call<{ id: number; pluginId: string; ts: string; kind: string; payload: unknown }>("POST", `/api/plugins/${encodeURIComponent(id)}/events`, { kind, payload }),
};
