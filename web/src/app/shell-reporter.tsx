import { memo, useEffect, useRef } from "react";
import { navigate } from "@/lib/router";
import {
  applySidebarItemsPatch,
  applyWorkspacePreset,
  getCompactNavigation,
  getShowAllTools,
  getSidebarPrefs,
  getWorkspaceHome,
  setWorkspaceHome,
  useCompactNavigation,
  useShowAllTools,
  useSidebarPrefs,
  WORKSPACE_HOME_CHOICES,
  WORKSPACE_PRESETS_BY_ID,
  type WorkspaceHomeChoice,
} from "@/lib/sidebar-prefs";
import { setNotesPagesOpen, useNotesPagesOpen } from "@/lib/sidebar-slot";
import { reportShell, setShellHandler } from "@/lib/view-remote";
import type { SidebarMode } from "./use-sidebar-mode";

/** Isolated remote shell reporter so sidebarPrefs/pagesOpen updates never re-render App root. */
export const ShellReporter = memo(function ShellReporter({
  disabled,
  route,
  sidebar,
  panel,
  setSbMode,
  setPanelOpen,
}: {
  disabled: boolean;
  route: string;
  sidebar: SidebarMode;
  panel: boolean;
  setSbMode(m: SidebarMode): void;
  setPanelOpen(o: boolean): void;
}) {
  const pagesOpen = useNotesPagesOpen();
  const sidebarPrefs = useSidebarPrefs();
  const compactNavigation = useCompactNavigation();
  const showAllTools = useShowAllTools();
  const shellRef = useRef({ setSbMode, setPanelOpen, route, sidebar, pages: pagesOpen, panel });
  shellRef.current = { setSbMode, setPanelOpen, route, sidebar, pages: pagesOpen, panel };
  useEffect(() => {
    const pushPrefs = (nextRoute?: string) => {
      const p = getSidebarPrefs();
      const s = shellRef.current;
      reportShell(nextRoute ?? s.route, {
        sidebar: s.sidebar,
        pages: s.pages,
        panel: s.panel,
        sidebarHidden: [...p.hidden],
        compactNavigation: getCompactNavigation(),
        showAllTools: getShowAllTools(),
        workspaceMode: p.mode,
        workspaceHome: p.home,
      });
    };
    setShellHandler((c) => {
      if (c.action === "sidebar") shellRef.current.setSbMode(c.mode);
      else if (c.action === "pages") setNotesPagesOpen(c.open);
      else if (c.action === "panel") shellRef.current.setPanelOpen(c.open);
      else if (c.action === "go") navigate(c.route, { top: true });
      else if (c.action === "sidebar-items") {
        applySidebarItemsPatch(c);
        pushPrefs();
      } else if (c.action === "workspace") {
        if (!(c.preset in WORKSPACE_PRESETS_BY_ID)) throw new Error(`unknown workspace preset "${String(c.preset)}"`);
        applyWorkspacePreset(c.preset);
        const home = getWorkspaceHome();
        if (c.go) navigate(home, { top: true });
        pushPrefs(c.go ? home : undefined);
      } else if (c.action === "workspace-home") {
        if (!(WORKSPACE_HOME_CHOICES as readonly string[]).includes(c.home)) {
          throw new Error(`unknown startup home "${String(c.home)}"`);
        }
        const home = c.home as WorkspaceHomeChoice;
        if (getSidebarPrefs().hidden.includes(home)) {
          throw new Error(`cannot set startup home to hidden sidebar item "${home}" (show it first)`);
        }
        setWorkspaceHome(home);
        if (c.go) navigate(home, { top: true });
        pushPrefs(c.go ? home : undefined);
      }
    });
    return () => setShellHandler(null);
  }, []);
  useEffect(() => {
    if (!disabled) {
      reportShell(route, {
        sidebar,
        pages: pagesOpen,
        panel,
        sidebarHidden: [...sidebarPrefs.hidden],
        compactNavigation,
        showAllTools,
        workspaceMode: sidebarPrefs.mode,
        workspaceHome: sidebarPrefs.home,
      });
    }
  }, [disabled, route, sidebar, pagesOpen, panel, sidebarPrefs, compactNavigation, showAllTools]);
  return null;
});
