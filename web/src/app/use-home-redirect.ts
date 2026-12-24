import { useLayoutEffect, useRef } from "react";
import { navigate } from "@/lib/router";
import { getWorkspaceHome, migrateExistingDesktopHome, needsAsyncDesktopHomeMigration } from "@/lib/sidebar-prefs";
import { isEtudexPath } from "@/lib/workbench-nav";

// Redirect bare "/" to the configured workspace home at most once per app startup.
let initialHomeDone = false;
// Check pre-existing desktop preferences once, before any startup migration.
let syncHomeMigrationChecked = false;

/** Where a launch on "/" goes, and the old addresses that moved. While `pendingHome` or the migration is open, nothing should render. */
export function useHomeRedirect({ path, params, hash, phone, collectionReady }: { path: string; params: URLSearchParams; hash: string; phone: boolean; collectionReady: boolean }) {
  if (path !== "/embed" && !syncHomeMigrationChecked) {
    syncHomeMigrationChecked = true;
    migrateExistingDesktopHome({ phone });
  }
  const bareRoot = path === "/" && params.size === 0 && !hash;
  const pluginLaunch = useRef(bareRoot);
  if (!bareRoot) pluginLaunch.current = false;
  const awaitingDesktopMigration =
    !initialHomeDone && bareRoot && !collectionReady && needsAsyncDesktopHomeMigration({ phone });
  const workspaceHome = getWorkspaceHome();
  const resolvedHome = phone && isEtudexPath(workspaceHome) ? "/ask" : workspaceHome;
  const pendingHome =
    !initialHomeDone &&
    !awaitingDesktopMigration &&
    bareRoot &&
    resolvedHome !== "/"
      ? resolvedHome
      : null;
  useLayoutEffect(() => {
    if (path === "/archive") navigate("/?library=1&archive=1", { replace: true, top: true });
    if (!phone && path === "/ask") navigate("/agents" + location.search + location.hash, { replace: true, top: true });
  }, [path, phone]);
  useLayoutEffect(() => {
    if (initialHomeDone || awaitingDesktopMigration) return;
    initialHomeDone = true;
    if (pendingHome) navigate(pendingHome, { replace: true, top: true });
  }, [awaitingDesktopMigration, pendingHome]);
  return { bareRoot, pluginLaunch, awaitingDesktopMigration, pendingHome };
}
