// Settings -> Plugins: install bundled free plugins (Pomodoro), enable/disable, review permissions, uninstall.
import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Download, ExternalLink, Loader2, Puzzle, RotateCcw, ShieldAlert, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Group, RowsSkeleton, rich } from "@/components/settings-ui";
import { api, type BundledPluginInfo, type InstalledPluginInfo } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import { notifyPluginsChanged } from "@/lib/plugins";
import {
  resetAllPluginUi,
  setPluginHomeScreen,
  setPluginSafeMode,
  usePluginUiState,
} from "@/lib/plugin-ui";
import { bundledPluginDescription, pluginPermissionLabel } from "@/lib/plugin-labels";
import { usePhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

const UI_CUSTOM_PERMS = ["ui.style", "ui.layout", "ui.screen"];

export function PluginsSection() {
  const { t } = useI18n();
  const phone = usePhone();
  const uiState = usePluginUiState();
  const [plugins, setPlugins] = useState<InstalledPluginInfo[]>([]);
  const [bundled, setBundled] = useState<BundledPluginInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.plugins();
      setPlugins(res.plugins);
      setBundled(res.bundled);
    } catch (e) {
      toast.error(t("settings.plugins.loadFailed"), { description: (e as Error).message });
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void load();
  }, [load]);

  const installBundled = async (b: BundledPluginInfo) => {
    setBusy(b.id);
    try {
      await api.installBundledPlugin(b.id);
      toast.success(t("settings.plugins.installedToast", { name: b.manifest.name }), { description: t("settings.plugins.installedToastDetail", { shortcut: "Ctrl/⌘K" }) });
      await load();
      notifyPluginsChanged();
    } catch (e) {
      toast.error(t("settings.plugins.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const toggleEnabled = async (p: InstalledPluginInfo, enabled: boolean) => {
    setBusy(p.id);
    try {
      await api.updatePlugin(p.id, { enabled });
      await load();
      notifyPluginsChanged();
    } catch (e) {
      toast.error(t("settings.plugins.updateFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const togglePermission = async (p: InstalledPluginInfo, perm: string, on: boolean) => {
    setBusy(`${p.id}:${perm}`);
    try {
      const next = on ? [...new Set([...p.granted, perm])] : p.granted.filter((x) => x !== perm);
      await api.updatePlugin(p.id, { granted: next });
      await load();
      notifyPluginsChanged();
    } catch (e) {
      toast.error(t("settings.plugins.permissionsFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const approvePending = async (p: InstalledPluginInfo) => {
    setBusy(p.id);
    try {
      await api.updatePlugin(p.id, { granted: p.manifest.permissions, enabled: true });
      toast.success(t("settings.plugins.resumedToast", { name: p.manifest.name }));
      await load();
      notifyPluginsChanged();
    } catch (e) {
      toast.error(t("settings.plugins.resumeFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const uninstall = async (p: InstalledPluginInfo) => {
    setBusy(p.id);
    try {
      await api.uninstallPlugin(p.id);
      toast.success(t("settings.plugins.removedToast", { name: p.manifest.name }));
      await load();
      notifyPluginsChanged();
    } catch (e) {
      toast.error(t("settings.plugins.removeFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const availableBundled = bundled.filter((b) => !b.installed);
  const uiPlugins = plugins.filter((p) => p.enabled && UI_CUSTOM_PERMS.some((perm) => p.granted.includes(perm)));
  const summaryById = new Map(uiState.summaries.map((s) => [s.pluginId, s]));
  const homeCandidates = uiPlugins.flatMap((p) => {
    if (!p.granted.includes("ui.screen")) return [];
    const screens = (p.manifest.screens ?? []).filter((s) => s.replaceHome);
    const out = screens.map((s) => ({ pluginId: p.id, pluginName: p.manifest.name, screenId: s.id, title: s.title }));
    if (p.manifest.layout?.homeScreen && !out.some((x) => x.screenId === "home")) {
      out.push({
        pluginId: p.id,
        pluginName: p.manifest.name,
        screenId: "home",
        title: p.manifest.layout.homeScreen.title ?? p.manifest.name,
      });
    }
    return out;
  });

  const handleResetStyles = () => {
    resetAllPluginUi();
    toast.success("Reset all runtime interface overrides");
  };

  return (
    <>
      {(uiPlugins.length > 0 || uiState.safeMode) && (
        <Group title="Interface customization">
          <div className="flex flex-col gap-3 px-[18px] py-4">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-[14px] font-medium text-foreground">
                  {uiState.safeMode && <ShieldAlert className="size-3.5 shrink-0 text-amber-700 dark:text-amber-400" />}
                  <span>Pause overrides (Safe Mode)</span>
                </div>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Temporarily suspends all plugin CSS, layout rules, and custom home screens. Shortcut:{" "}
                  <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10.5px]">Ctrl+Shift+Alt+0</kbd>{" "}
                  or <code className="text-[11px]">?safe-ui=1</code>.
                </p>
              </div>
              <Switch
                checked={uiState.safeMode}
                aria-label="Pause interface plugin overrides (Safe Mode)"
                onCheckedChange={(on) => setPluginSafeMode(on)}
              />
            </div>

            {uiPlugins.length > 0 && (
              <div className="flex flex-col divide-y divide-[var(--et-hairline)] rounded-[12px] bg-foreground/[0.04]">
                {uiPlugins.map((p) => {
                  const sum = summaryById.get(p.id);
                  const screens = p.granted.includes("ui.screen") ? (p.manifest.screens ?? []) : [];
                  const badges: string[] = [];
                  if (sum?.hasStyle) badges.push("CSS active");
                  if (sum?.hasLayout) badges.push("Layout active");
                  if (screens.length > 0) badges.push(`${screens.length} screen${screens.length === 1 ? "" : "s"}`);
                  return (
                    <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-xs">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <span className="font-medium text-foreground">{p.manifest.name}</span>
                        {badges.length > 0 ? (
                          badges.map((b) => (
                            <span key={b} className="rounded-full bg-foreground/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-muted-foreground tabular-nums">
                              {b}
                            </span>
                          ))
                        ) : (
                          <span className="text-muted-foreground">Default (no active overrides)</span>
                        )}
                        {sum && sum.warningCount > 0 && (
                          <span
                            className="rounded-full border border-amber-600/30 bg-amber-500/12 px-1.5 py-0.5 font-mono text-[10.5px] font-medium text-amber-800 tabular-nums dark:border-amber-400/30 dark:text-amber-300"
                            title={sum.warnings.join("\n")}
                          >
                            {sum.warningCount} blocked
                          </span>
                        )}
                      </div>
                      {screens.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {screens.map((sc) => (
                            <Button
                              key={sc.id}
                              size="sm"
                              variant="outline"
                              className="h-7 gap-1 px-2 text-xs"
                              onClick={() => navigate(`/plugin/${encodeURIComponent(p.id)}/${encodeURIComponent(sc.id)}`)}
                            >
                              <ExternalLink className="size-3" />
                              {sc.title}
                            </Button>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {homeCandidates.map((hc) => {
              const active = uiState.homeScreen?.pluginId === hc.pluginId && uiState.homeScreen?.screenId === hc.screenId;
              return (
                <label key={`${hc.pluginId}:${hc.screenId}`} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="text-foreground/90">
                    Use <span className="font-medium text-foreground">{hc.title}</span> as Home screen{" "}
                    <span className="text-xs text-muted-foreground">({hc.pluginName})</span>
                  </span>
                  <Switch
                    checked={active}
                    aria-label={`Use ${hc.title} as Home screen`}
                    onCheckedChange={(on) => setPluginHomeScreen(on ? { pluginId: hc.pluginId, screenId: hc.screenId } : null)}
                  />
                </label>
              );
            })}

            <div className="flex items-center justify-end border-t border-[var(--et-hairline)] pt-2.5">
              <Button
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 text-xs"
                disabled={!uiState.hasAnyRuntimeOverride && !uiState.homeScreen}
                onClick={handleResetStyles}
              >
                <RotateCcw className="size-3" />
                Reset all interface styles
              </Button>
            </div>
          </div>
        </Group>
      )}

      <Group title={t("settings.plugins.installedTitle")}>
        <div className={loading ? undefined : "px-[18px] py-4"}>
          {loading ? (
            <div role="status" aria-label={t("settings.plugins.loading")}><RowsSkeleton rows={2} className="border-0" /></div>
          ) : plugins.length === 0 ? (
            <div className="flex items-center gap-3 py-2 text-sm text-muted-foreground">
              <Puzzle className="size-4 shrink-0" />
              <span>
                {rich(t("settings.plugins.empty"), {
                  code: (c) => <code>{c}</code>,
                })}
              </span>
            </div>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--et-hairline)]">
              {plugins.map((p) => (
                <div key={p.id} className="flex flex-col gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-[540] text-foreground">{p.manifest.name}</span>
                        <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 font-mono text-[11px] text-muted-foreground">v{p.manifest.version}</span>
                        <span className="text-xs text-muted-foreground">{t("settings.plugins.byAuthor", { author: p.manifest.author })}</span>
                      </div>
                      {p.manifest.description && <p className="mt-0.5 text-[12.5px] leading-[1.4] text-muted-foreground">{bundledPluginDescription(p.manifest, p.source === "bundled", t)}</p>}
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Switch
                        checked={p.enabled}
                        disabled={busy === p.id}
                        aria-label={t("settings.plugins.enableAria", { name: p.manifest.name })}
                        onCheckedChange={(on) => void toggleEnabled(p, on)}
                      />
                      <Button
                        variant="ghost"
                        size="icon"
                        className="size-8 text-muted-foreground hover:text-destructive"
                        aria-label={t("settings.plugins.removeAria", { name: p.manifest.name })}
                        disabled={busy === p.id}
                        onClick={() => void uninstall(p)}
                      >
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </div>
                  {!p.enabled && p.pendingPermissions.length > 0 && (
                    <div className="flex items-center justify-between gap-3 rounded-[12px] border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-foreground">
                      <span className="flex items-center gap-2">
                        <AlertTriangle className="size-3.5 shrink-0 text-amber-500" />
                        {t("settings.plugins.pausedPermissions", { permissions: p.pendingPermissions.join(", ") })}
                      </span>
                      <Button size="sm" variant="secondary" className="h-7 text-xs" onClick={() => void approvePending(p)}>
                        {t("settings.plugins.approveResume")}
                      </Button>
                    </div>
                  )}
                  {p.manifest.permissions.length > 0 && (
                    <div
                      className={cn(
                        phone
                          ? "mt-1 border-t border-border/50 pt-3 flex flex-col gap-2.5"
                          : "flex flex-col gap-1.5 rounded-[12px] bg-foreground/[0.04] px-3 py-2.5",
                      )}
                    >
                      <div className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">{t("settings.plugins.permissionsTitle")}</div>
                      <div className={cn("flex flex-col", phone ? "divide-y divide-border/40" : "gap-1.5")}>
                      {p.manifest.permissions.map((perm) => {
                        const on = p.granted.includes(perm);
                        return (
                          <label key={perm} className={cn("flex items-center justify-between gap-3 text-[13.5px]", phone && "py-2.5 first:pt-0.5 last:pb-0")}>
                            <span className="min-w-0 leading-snug text-foreground/90">
                              {pluginPermissionLabel(perm, p.permissionLabels?.[perm], t)}
                              <code className={cn("text-[11px] text-muted-foreground", phone ? "mt-0.5 block font-mono opacity-75" : "ml-1.5")}>{perm}</code>
                            </span>
                            <Switch
                              checked={on}
                              disabled={busy === `${p.id}:${perm}`}
                              aria-label={t("settings.plugins.permissionAria", { permission: perm, name: p.manifest.name })}
                              onCheckedChange={(v) => void togglePermission(p, perm, v)}
                            />
                          </label>
                        );
                      })}
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Group>

      {availableBundled.length > 0 && (
        <Group title={t("settings.plugins.starterTitle")}>
          <div className="flex flex-col divide-y divide-[var(--et-hairline)] px-[18px] py-4">
            {availableBundled.map((b) => (
              <div key={b.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-[14px] font-[540] text-foreground">{b.manifest.name}</span>
                      <span className="rounded-full bg-foreground/[0.06] px-2 py-0.5 text-[11px] text-muted-foreground">{t("settings.plugins.free")}</span>
                    </div>
                    <p className="mt-0.5 text-[12.5px] leading-[1.4] text-muted-foreground">{bundledPluginDescription(b.manifest, true, t)}</p>
                  </div>
                  <Button size="sm" className="shrink-0 gap-1.5" disabled={busy === b.id} onClick={() => void installBundled(b)}>
                    {busy === b.id ? <Loader2 className="size-3.5 animate-spin" /> : <Download className="size-3.5" />}
                    {t("settings.plugins.install")}
                  </Button>
                </div>
                <div className="text-xs text-muted-foreground">
                  {t("settings.plugins.needs", { permissions: b.manifest.permissions.map((p) => pluginPermissionLabel(p, b.permissionLabels?.[p], t)).join(" · ") })}
                </div>
              </div>
            ))}
          </div>
        </Group>
      )}
    </>
  );
}
