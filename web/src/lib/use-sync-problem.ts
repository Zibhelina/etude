import { syncProblem } from "@/lib/shell-navigation";
import { useSyncStatus } from "@/lib/sync-status-store";

/** Only read local status. A compact shell doesn't need a profile or a remote account lookup. */
export function useSyncProblem() {
  return useSyncStatus(syncProblem);
}
