// The collection lives in the browser's private storage (OPFS). Some windows don't get any: Firefox's
// private windows, and any browser where the site's data is blocked. Opening it there throws
// (Firefox: "SecurityError: Security error when calling GetDirectory") and every screen would show that,
// so the page checks first and explains instead of starting the app.

export type StorageProblem = "unsupported" | "blocked" | "unavailable";
type StorageLike = { getDirectory?: () => Promise<unknown> } | undefined;

/** Why this window can't keep the collection, or null when it can (other failures are left to the app to show). */
export async function storageProblem(storage: StorageLike = globalThis.navigator?.storage as StorageLike): Promise<StorageProblem | null> {
  if (typeof storage?.getDirectory !== "function") return "unsupported";
  try {
    await storage.getDirectory();
    return null;
  } catch (e) {
    const name = (e as { name?: string } | null)?.name;
    if (name === "SecurityError" || name === "NotAllowedError") return "blocked";
    if (name === "QuotaExceededError") return "unavailable";
    if (name !== "UnknownError") return null;
    // WebKit can report UnknownError in a private context. Give a transient failure
    // one more chance before showing a retry screen instead of starting a broken worker.
    try {
      await storage.getDirectory();
      return null;
    } catch {
      return "unavailable";
    }
  }
}
