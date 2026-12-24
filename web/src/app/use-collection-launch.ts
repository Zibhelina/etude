import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { markDesktopHomeMigrationDone, migrateExistingDesktopHome, needsAsyncDesktopHomeMigration, seedCompactNavigation } from "@/lib/sidebar-prefs";
import { isLocal } from "@/lib/transport";

/** Startup migration is independent of what Home displays and whether this device has AI consent. */
export function useCollectionLaunch(skip: boolean, phone: boolean) {
  const [state, setState] = useState({ ready: false, isFreshInstall: false });
  useEffect(() => {
    if (skip) return;
    let live = true;
    async function launch() {
      // Preserve the historical desktop landing page, even after a browser storage reset.
      const migration = needsAsyncDesktopHomeMigration({ phone }) ? api.onboarding() : null;
      const [settings, legacy] = await Promise.allSettled([api.settings(), migration]);
      if (!live) return;
      if (legacy.status === "fulfilled" && legacy.value) {
        if (legacy.value.done && !legacy.value.show) migrateExistingDesktopHome({ hasExistingData: true });
        else markDesktopHomeMigrationDone();
      }
      const isFreshInstall = settings.status === "fulfilled" && settings.value.isFreshInstall === true;
      setState({ ready: true, isFreshInstall });
      if (phone || !isFreshInstall || settings.status !== "fulfilled" || settings.value.navigationPending !== true) return;
      if (!isLocal() && !/^(localhost|127\.\d+\.\d+\.\d+|\[::1\])$/i.test(location.hostname)) return;
      // One atomic claim across windows. Recheck local customization *after* the server answers.
      const claim = await api.claimNavigationDefaults().catch(() => null);
      if (claim?.claimed) seedCompactNavigation(true);
    }
    void launch();
    return () => { live = false; };
  }, [skip, phone]);
  return state;
}
