import { useMemo } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { BigSwitch, Block } from "@/components/settings-ui";
import { AgendaIcon, AgentsIcon, CoursesIcon, GamesIcon, HomeIcon, LibraryIcon, MarketIcon, NotesIcon } from "@/components/nav-icons";
import {
  SIDEBAR_ITEMS,
  SIDEBAR_ITEM_BY_ROUTE,
  WORKSPACE_HOME_CHOICES,
  WORKSPACE_PRESETS,
  WORKSPACE_PRESETS_BY_ID,
  applyWorkspacePreset,
  isDefaultSidebarLayout,
  resetSidebarItems,
  setCompactNavigation,
  setShowAllTools,
  setSidebarItemVisible,
  setWorkspaceHome,
  useCompactNavigation,
  useShowAllTools,
  useSidebarLayout,
  useSidebarPrefs,
  type SidebarRoute,
} from "@/lib/sidebar-prefs";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SIDEBAR_ROUTE_ICON: Record<SidebarRoute, React.ComponentType<{ className?: string }>> = {
  "/start": HomeIcon,
  "/": LibraryIcon,
  "/courses": CoursesIcon,
  "/notes": NotesIcon,
  "/agents": AgentsIcon,
  "/agenda": AgendaIcon,
  "/games": GamesIcon,
  "/market": MarketIcon,
};

export function NavigationBlock() {
  const { t } = useI18n();
  const compact = useCompactNavigation();
  const showAll = useShowAllTools();
  return (
    <>
      <Block
        title={<label id="navigation" className="scroll-mt-24" htmlFor="compact-navigation">{t("settings.appearance.navigation.compact")}</label>}
        description={t("settings.appearance.navigation.compactHint")}
        aside={<BigSwitch id="compact-navigation" checked={compact} onCheckedChange={setCompactNavigation} />}
      />
      <Block
        title={<label htmlFor="show-all-tools">{t("settings.appearance.navigation.showAll")}</label>}
        description={t("settings.appearance.navigation.showAllHint")}
        aside={<BigSwitch id="show-all-tools" checked={showAll} onCheckedChange={setShowAllTools} />}
      />
    </>
  );
}

/** Desktop sidebar presets, per-item visibility toggles, and default start screen. */
export function WorkspaceSidebarBlock() {
  const { t } = useI18n();
  const prefs = useSidebarPrefs();
  const layout = useSidebarLayout();
  const hiddenSet = useMemo(() => new Set<SidebarRoute>(prefs.hidden), [prefs.hidden]);
  const visibleCount = SIDEBAR_ITEMS.length - hiddenSet.size;
  const layoutCustomized = !isDefaultSidebarLayout(layout);
  const isDefault = prefs.hidden.length === 0 && prefs.mode === "study" && prefs.home === "/start" && !layoutCustomized;
  const activePreset = prefs.mode === "custom" ? null : WORKSPACE_PRESETS_BY_ID[prefs.mode];
  const labelFor = (route: SidebarRoute) => {
    const meta = SIDEBAR_ITEM_BY_ROUTE[route];
    return meta.labelKey ? t(meta.labelKey) : meta.label;
  };
  const homeOptions: SidebarRoute[] = (WORKSPACE_HOME_CHOICES as readonly SidebarRoute[]).includes(prefs.home)
    ? [...WORKSPACE_HOME_CHOICES]
    : [...WORKSPACE_HOME_CHOICES, prefs.home];

  return (
    <Block
      title={
        <span className="inline-flex items-center gap-2">
          <span>{t("settings.appearance.workspace.title")}</span>
          {prefs.mode === "custom" && (
            <span className="inline-flex h-5 items-center rounded-full border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-2 text-[11px] font-medium text-muted-foreground">
              {t("settings.appearance.workspace.custom")}
            </span>
          )}
        </span>
      }
      description={t("settings.appearance.workspace.intro")}
      stackAside
      aside={
        <Button variant="outline" size="sm" className="phone:h-10 gap-1.5 h-8" disabled={isDefault} onClick={resetSidebarItems}>
          <RotateCcw className="size-3.5" />
          {layoutCustomized ? t("settings.appearance.workspace.reset") : t("settings.appearance.workspace.resetAll")}
        </Button>
      }
    >
      <div className="flex flex-col gap-4" data-workspace-sidebar-settings>
        <div className="flex flex-col gap-2">
          <div role="radiogroup" aria-label={t("settings.appearance.workspace.preset")} className="settings-seg self-start">
            {WORKSPACE_PRESETS.map((preset) => {
              const active = prefs.mode === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => applyWorkspacePreset(preset.id)}
                >
                  {t(`settings.appearance.workspace.${preset.id}.name`)}
                </button>
              );
            })}
          </div>
          <p className="text-[12.5px] text-muted-foreground">
            {activePreset ? t(`settings.appearance.workspace.${activePreset.id}.description`) : t("settings.appearance.workspace.count", { visible: fmtNumber(visibleCount), total: fmtNumber(SIDEBAR_ITEMS.length) })}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label={t("settings.appearance.workspace.items")}>
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = SIDEBAR_ROUTE_ICON[item.route];
            const visible = !hiddenSet.has(item.route);
            const locked = visible && visibleCount <= 1;
            const label = labelFor(item.route);
            return (
              <label
                key={item.route}
                title={locked ? t("settings.appearance.workspace.locked") : undefined}
                className={cn(
                  "flex items-center justify-between gap-2.5 rounded-[12px] px-3 py-2.5 text-[13.5px] transition-colors select-none",
                  visible ? "bg-foreground/[0.05] text-foreground" : "bg-foreground/[0.02] text-muted-foreground",
                  locked ? "cursor-not-allowed" : "cursor-pointer hover:bg-foreground/[0.08]",
                )}
              >
                <span className="flex min-w-0 items-center gap-2.5">
                  <Icon className={cn("size-4 shrink-0", visible ? "text-foreground opacity-85" : "text-muted-foreground opacity-70")} />
                  <span className="truncate font-medium">{label}</span>
                </span>
                <Switch
                  checked={visible}
                  disabled={locked}
                  aria-label={label}
                  onCheckedChange={(checked) => void setSidebarItemVisible(item.route, checked)}
                />
              </label>
            );
          })}
        </div>

        <div className="flex flex-col gap-2 border-t border-[var(--et-hairline)] pt-3.5 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <div className="text-[13.5px] font-medium text-foreground">{t("settings.appearance.workspace.home")}</div>
            <div className="text-[12.5px] text-muted-foreground">{t("settings.appearance.workspace.homeHint")}</div>
          </div>
          <Select value={prefs.home} onValueChange={(v) => void setWorkspaceHome(v as SidebarRoute)}>
            <SelectTrigger aria-label={t("settings.appearance.workspace.home")} className="w-[190px] max-w-full shrink-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {homeOptions.map((route) => {
                const isHidden = hiddenSet.has(route);
                const label = labelFor(route);
                return (
                  <SelectItem key={route} value={route} disabled={isHidden}>
                    {isHidden ? t("settings.appearance.workspace.hidden", { label }) : label}
                  </SelectItem>
                );
              })}
            </SelectContent>
          </Select>
        </div>

        <p className="text-[12.5px] text-muted-foreground">
          {t("settings.appearance.workspace.tip")}
        </p>
      </div>
    </Block>
  );
}
