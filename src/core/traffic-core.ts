export const TRAFFIC_CLASSES = ["production", "internal", "test", "unknown"] as const;
export type TrafficClass = (typeof TRAFFIC_CLASSES)[number];
export const CLIENT_TRAFFIC_CLASSES = ["production", "internal", "test"] as const;
export type ClientTrafficClass = (typeof CLIENT_TRAFFIC_CLASSES)[number];
export const TRAFFIC_HEADER = "X-Etude-Traffic";

export type ResetTelemetryIdResult =
  | { ok: true; reset: true; installId: string }
  | { ok: true; reset: false; reason: "usage_stats_disabled" };

export function isAutomatedBrowser(nav?: { webdriver?: boolean; userAgent?: string }): boolean {
  return !!nav?.webdriver || /\bHeadlessChrome\b/i.test(nav?.userAgent ?? "");
}

export function isTrafficClass(raw: unknown): raw is TrafficClass {
  return typeof raw === "string" && (TRAFFIC_CLASSES as readonly string[]).includes(raw);
}

export function isClientTrafficClass(raw: unknown): raw is ClientTrafficClass {
  return typeof raw === "string" && (CLIENT_TRAFFIC_CLASSES as readonly string[]).includes(raw);
}

export function parseTrafficClass(raw: unknown): TrafficClass | null {
  const value = typeof raw === "string" ? raw.trim().toLowerCase() : raw;
  return isTrafficClass(value) ? value : null;
}

export function trafficHeaders(traffic: ClientTrafficClass) {
  return { [TRAFFIC_HEADER]: traffic };
}

export interface TrafficResolution {
  traffic: ClientTrafficClass;
  source: "override" | "env" | "automated" | "device" | "default";
  persisted: ClientTrafficClass | null;
}

export function resolveTrafficPrecedence({ override, env = {}, automated, persisted = null }: {
  override?: unknown;
  env?: Record<string, string | undefined>;
  automated?: boolean;
  persisted?: ClientTrafficClass | null;
}): TrafficResolution {
  if (isClientTrafficClass(override)) return { traffic: override, source: "override", persisted };
  for (const raw of [env.ETUDE_TRAFFIC, env.ETUDE_TELEMETRY_MODE]) {
    const traffic = parseTrafficClass(raw);
    if (isClientTrafficClass(traffic)) return { traffic, source: "env", persisted };
  }
  const automatedEnv = [env.NODE_TEST_CONTEXT, env.CI, env.VITEST, env.PLAYWRIGHT_TEST, env.ETUDE_TEST]
    .some((value) => value?.trim() && !/^(0|false|off|no)$/i.test(value.trim()));
  if (automated || automatedEnv) return { traffic: "test", source: "automated", persisted };
  if (persisted) return { traffic: persisted, source: "device", persisted };
  return { traffic: "production", source: "default", persisted };
}

// Apply the same redaction before the window sends a report to the core and before the core stores it.
const MODULE = /^(?:web\/src|src\/(?:core|server|cli|browser|shared)|desktop|runtime|assets|node_modules)\/(?:[@\w.-]+\/)*[\w.-]+\.[cm]?[jt]sx?$/;
const URL_LOCATION = /\b(?!file:)[a-z][\w+.-]*:\/\/[^\s"<>)]*/gi;
// Unquoted file paths can contain spaces. Stop at frame boundaries or the next location.
const FILE_LOCATION = /(?:\bfile:\/\/|(?:\b[a-z]:|~|\.\.?)?[\\/]+|\b(?:node:)?[\w.-]+[\\/])(?=\S)[^\n\r"<>]*?(?::\d+:\d+(?=\s|[),]|$)|(?=[\n\r"<>]|\)(?:\s|$)|\s+(?:[a-z]:[\\/]|~?[\\/])|$))/gi;
const POSITION = /:\d+:\d+$/;
// Also cover bare file names in exceptions and host names in DNS errors. Leave method calls intact.
const BARE_NAME = /(?<![\p{L}\p{N}_./-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[a-z]{2,24}(?![\w.-]|\s*\()/giu;

const NETWORK_HOST = /\b((?:(?:getaddrinfo|connect)[ \t]+)?(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH)|getaddrinfo|connect|hostname|host)([ \t:=]+)(?:<host>|[\p{L}\p{N}_.-]+(?::\d+)?)/giu;
const IPV6 = /(?<![\w.>:])\[?(?:[a-f\d]{0,4}:){2,8}(?:\d{1,3}(?:\.\d{1,3}){3}|[a-f\d]{0,4})(?:%[\w.-]+)?\]?(?::\d+)?(?![\w:])/gi;
// Scan each run once. Duplicate downloads and unquoted names often include punctuation.
const FILENAME = /(?<![\p{L}\p{M}\p{N}_.()&'’+,#\[\] \t-])[\p{L}\p{M}\p{N}_.()&'’+,#\[\] \t-]+\.(?:pdf|md|etude|docx?|xlsx?|pptx?|txt|csv|json|apkg|png|jpe?g|webp|mp3|wav|m4a|mp4|zip|db|sqlite)\b/giu;
const FILE_ACTION = /^[ \t]*(?:(?:(?:cannot|could not|failed to|unable to) )?(?:open|read|write|load|save|parse|import|export|find|remove|copy|rename|access|stat|unlink|delete|file|document|attachment|deck|note)\s+)?/i;

function scrubLocation(raw: string, root?: string): string {
  const pos = raw.match(POSITION)?.[0] ?? "";
  const path = raw.replace(POSITION, "").replace(/\\/g, "/").split(/[?#]/, 1)[0];
  const url = /^[a-z][\w+.-]*:\/\//i.test(path) && !/^file:/i.test(path);
  let module = path;
  if (root) {
    const prefix = root.replace(/\\/g, "/") + "/";
    const local = path.replace(/^file:\/\/\/?(?=[a-z]:\/)/i, "").replace(/^file:\/\//i, "");
    if (local.startsWith(prefix)) module = local.slice(prefix.length);
  }
  if ((MODULE.test(module) || /^node:[\w./-]+$/.test(module)) && !module.split("/").some((part) => part === "." || part === "..")) return module + pos;
  return (url ? "<url>" : "<path>") + pos;
}

export function scrub(text: string, root?: string): string {
  return String(text ?? "")
    .replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|`[^`\n]*`/g, (m) => m[0] + "…" + m[m.length - 1])
    .replace(/(^|[\s(:=,[])'[^'\n]*'/g, (_m, pre) => `${pre}'…'`)
    .replace(/‘[^’\n]*’/g, "‘…’")
    .replace(URL_LOCATION, (location) => scrubLocation(location))
    .replace(FILE_LOCATION, (location) => scrubLocation(location, root))
    .replace(IPV6, "<host>")
    .replace(NETWORK_HOST, "$1$2<host>")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<host>")
    .replace(/(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "<email>")
    .replace(FILENAME, (name) => (FILE_ACTION.exec(name)?.[0] ?? "") + "<path>")
    .replace(BARE_NAME, "<path>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
    .replace(/\d{6,}/g, "<n>");
}
