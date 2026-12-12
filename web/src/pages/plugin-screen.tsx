// Custom full-screen plugin view (`/plugin/:id/:screen`): hosts an enabled plugin's view inside
// a sandboxed iframe edge-to-edge inside Etude's shell, connected to PluginHost's RPC bridge.
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, Settings, ShieldAlert } from "lucide-react";
import { api, type InstalledPluginInfo } from "@/lib/api";
import { navigate } from "@/lib/router";
import { PLUGINS_EVENT } from "@/lib/plugins";
import { registerPluginScreenFrame, setPluginSafeMode, usePluginUiState } from "@/lib/plugin-ui";
import { usePluginFrameSrc } from "@/components/plugin-host";
import { Button } from "@/components/ui/button";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { useI18n } from "@/lib/i18n";

export function parsePluginScreenRoute(pathname: string): { pluginId: string; screenId: string } | null {
  if (!pathname.startsWith("/plugin/")) return null;
  const parts = pathname.slice("/plugin/".length).split("/");
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  try {
    return {
      pluginId: decodeURIComponent(parts[0]),
      screenId: decodeURIComponent(parts[1]),
    };
  } catch {
    return null;
  }
}

export function PluginScreenPage({ pluginId, screenId }: { pluginId: string; screenId: string }) {
  const { t } = useI18n();
  const ui = usePluginUiState();
  const [plugin, setPlugin] = useState<InstalledPluginInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [frameEl, setFrameEl] = useState<HTMLIFrameElement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.plugins();
      setPlugin(res.plugins.find((p) => p.id === pluginId) ?? null);
    } catch {
      setPlugin(null);
    } finally {
      setLoading(false);
    }
  }, [pluginId]);

  useEffect(() => {
    void load();
    const h = () => void load();
    window.addEventListener(PLUGINS_EVENT, h);
    return () => window.removeEventListener(PLUGINS_EVENT, h);
  }, [load]);

  useEffect(() => {
    if (!frameEl) return;
    return registerPluginScreenFrame(pluginId, frameEl);
  }, [pluginId, frameEl]);

  const canRender = !!plugin && plugin.enabled && plugin.granted.includes("ui.screen");
  const screenDef = plugin?.manifest.screens?.find((s) => s.id === screenId);
  const homeDef = screenId === "home" ? plugin?.manifest.layout?.homeScreen : undefined;
  const viewId = screenDef?.view ?? homeDef?.view ?? null;
  const viewExists = !!(viewId && plugin?.manifest.views && viewId in plugin.manifest.views);
  const title = screenDef?.title ?? homeDef?.title ?? plugin?.manifest.name ?? screenId;

  const framePath =
    canRender && viewExists && viewId
      ? `/frame-plugin/${encodeURIComponent(pluginId)}/view/${encodeURIComponent(viewId)}`
      : null;
  const frameProps = usePluginFrameSrc(framePath);

  return (
    <div className="flex h-full min-h-[calc(100dvh-48px)] w-full flex-col bg-background" data-plugin-screen={`${pluginId}:${screenId}`}>
      <header className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background/90 px-3 text-xs backdrop-blur-md">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            onClick={() => navigate("/?library=1")}
            className="inline-flex h-6 items-center gap-1 rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <ArrowLeft className="size-3.5" />
            <span>{t("shell.nav.library")}</span>
          </button>
          <span className="text-border">/</span>
          <span className="truncate font-medium text-foreground">{title}</span>
          {plugin && (
            <span className="hidden truncate text-[11px] text-muted-foreground sm:inline">
              {plugin.manifest.name}
            </span>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {ui.safeMode && (
            <button
              type="button"
              onClick={() => setPluginSafeMode(false)}
              className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-600/35 bg-amber-500/12 px-2 text-[11px] font-medium text-amber-800 transition-colors hover:bg-amber-500/20 motion-reduce:transition-none dark:border-amber-400/35 dark:text-amber-300"
            >
              <ShieldAlert className="size-3" />
              Safe Mode
            </button>
          )}
          <button
            type="button"
            onClick={() => navigate("/settings#plugins")}
            title={t("shell.nav.settings")}
            aria-label={t("shell.nav.settings")}
            className="grid size-6 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          >
            <Settings className="size-3.5" />
          </button>
        </div>
      </header>

      {loading ? (
        <EtudeLoadingScreen size={96} label={t("settings.plugins.loading")} className="flex-1 pb-10" />
      ) : !plugin ? (
        <div className="grid flex-1 place-items-center p-6">
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
            <p className="text-sm font-medium text-foreground">Plugin not installed</p>
            <p className="text-xs text-muted-foreground">
              <code>{pluginId}</code> is not installed in this collection.
            </p>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => navigate("/?library=1")}>
                {t("shell.nav.library")}
              </Button>
              <Button size="sm" onClick={() => navigate("/settings#plugins")}>
                Open Plugins
              </Button>
            </div>
          </div>
        </div>
      ) : !plugin.enabled ? (
        <div className="grid flex-1 place-items-center p-6">
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
            <p className="text-sm font-medium text-foreground">{plugin.manifest.name} is disabled</p>
            <p className="text-xs text-muted-foreground">Enable this plugin in Settings → Plugins to view its screen.</p>
            <Button size="sm" onClick={() => navigate("/settings#plugins")}>
              Open Plugins
            </Button>
          </div>
        </div>
      ) : !plugin.granted.includes("ui.screen") ? (
        <div className="grid flex-1 place-items-center p-6">
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
            <p className="text-sm font-medium text-foreground">Permission required</p>
            <p className="text-xs text-muted-foreground">
              Grant <code>ui.screen</code> to {plugin.manifest.name} in Settings → Plugins to open this screen.
            </p>
            <Button size="sm" onClick={() => navigate("/settings#plugins")}>
              Open Plugins
            </Button>
          </div>
        </div>
      ) : !viewExists ? (
        <div className="grid flex-1 place-items-center p-6">
          <div className="flex max-w-sm flex-col items-center gap-3 rounded-xl border border-border bg-card p-6 text-center">
            <p className="text-sm font-medium text-foreground">Screen not found</p>
            <p className="text-xs text-muted-foreground">
              {plugin.manifest.name} does not declare screen <code>{screenId}</code>.
            </p>
            <Button size="sm" variant="secondary" onClick={() => navigate("/?library=1")}>
              {t("shell.nav.library")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          {(frameProps.src || frameProps.srcDoc) && (
            <iframe
              key={`${plugin.id}:${screenId}:${plugin.hash}:${plugin.granted.join(",")}`}
              ref={setFrameEl}
              title={t("shell.plugin.viewTitle", { plugin: plugin.manifest.name, title })}
              sandbox="allow-scripts"
              className="block size-full border-0 bg-background"
              {...frameProps}
            />
          )}
        </div>
      )}
    </div>
  );
}
