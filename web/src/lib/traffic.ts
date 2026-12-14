import { isAutomatedBrowser, isClientTrafficClass, resolveTrafficPrecedence, trafficHeaders, type ClientTrafficClass } from "../../../src/core/traffic-core.ts";

const KEY = "etude.traffic";
const PARAM = "etude_internal";

export function getBrowserTraffic(): ClientTrafficClass {
  let persisted: ClientTrafficClass | null = null;
  try {
    const stored = globalThis.window?.localStorage.getItem(KEY);
    if (isClientTrafficClass(stored)) persisted = stored;
  } catch {
    // Storage can be blocked even when the page itself is available.
  }
  return resolveTrafficPrecedence({ automated: isAutomatedBrowser(globalThis.window?.navigator), persisted }).traffic;
}

export function setBrowserTraffic(mode: ClientTrafficClass) {
  if (typeof window === "undefined" || !isClientTrafficClass(mode)) return;
  try {
    window.localStorage.setItem(KEY, mode);
  } catch {
    // Sandboxed or storage-disabled windows cannot keep a preference.
  }
}

export function browserTrafficHeaders() {
  return trafficHeaders(getBrowserTraffic());
}

export function syncBrowserTrafficFromUrl(loc = globalThis.window?.location, hist = globalThis.window?.history): Promise<void> {
  if (!loc?.href) return Promise.resolve();
  let url: URL;
  try {
    url = new URL(loc.href);
  } catch {
    return Promise.resolve();
  }
  const value = url.searchParams.get(PARAM)?.toLowerCase();
  if (!value) return Promise.resolve();
  const internal = ["1", "true", "on"].includes(value);
  if (!internal && !["0", "false", "off"].includes(value)) return Promise.resolve();
  setBrowserTraffic(internal ? "internal" : "production");
  url.searchParams.delete(PARAM);
  try {
    hist?.replaceState(hist.state, "", url.href);
  } catch {
    // Some embedded views disallow history updates.
  }

  // The PWA and native apps run a private worker without localStorage. Never change a shared server from a link.
  const local = (globalThis as { __etudeTransport?: typeof fetch }).__etudeTransport;
  if (!local) return Promise.resolve();
  return (async () => {
    try {
      const res = await local("/api/telemetry/mode", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ internal }) });
      if (!res.ok) throw new Error(String(res.status));
    } catch (error) {
      console.warn("Could not save the traffic mode in the local collection worker", error);
    }
  })();
}

export function decorateCloudUrl(url: string): string {
  const traffic = getBrowserTraffic();
  if (traffic === "production") return url;
  try {
    const target = new URL(url);
    if (target.protocol !== "https:" || target.host !== "sync.etude.study") return url;
    target.searchParams.set("traffic", traffic);
    return target.href;
  } catch {
    return url;
  }
}
