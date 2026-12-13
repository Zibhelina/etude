import { isLocal } from "./transport";

// A local save runs in this tab's worker. Closing the tab stops it even if
// keepalive was requested, so warn while edits are queued or still being written.
export function guardLocalSave(busy: () => boolean, flush: () => void) {
  if (!isLocal()) return () => {};
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!busy()) return;
    flush();
    event.preventDefault();
    event.returnValue = true;
  };
  window.addEventListener("beforeunload", beforeUnload);
  return () => window.removeEventListener("beforeunload", beforeUnload);
}
