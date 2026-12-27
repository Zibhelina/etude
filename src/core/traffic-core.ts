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
const URL_LOCATION = /((?<![\w+.-])(?!file:)[a-z][\w+.-]*:\/\/[^\s"<>)]*)/gi;
// Unquoted file paths can contain spaces. Stop at frame boundaries or the next location.
const FILE_LOCATION = /(?:\bfile:\/\/|(?:\b[a-z]:|~|\.\.?)?[\\/]+|(?<![\w.-])(?:node:)?[\w.-]+[\\/])(?=\S)[^\n\r"<>]*?(?::\d+:\d+(?=\s|[),]|$)|(?=[\n\r"<>]|\)(?:\s|$)|(?<!\s)\s+(?:[a-z]:[\\/]|~?[\\/])|$))/gi;
const POSITION = /:\d+:\d+$/;
// Also cover bare file names in exceptions and host names in DNS errors. Leave method calls intact.
const BARE_NAME = /(?<![\p{L}\p{N}_./-])[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.[a-z]{2,24}(?![\w.-]|\s*\()/giu;

const NETWORK_HOST = /\b((?:(?:getaddrinfo|connect)[ \t]+)?(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH)|getaddrinfo|connect|hostname|host)([ \t:=]+)(?:<host>|[\p{L}\p{N}_.-]+(?::\d+)?)/giu;
const IPV4 = /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g;
const NETWORK_ADDRESS = new RegExp("^(?:connect |getaddrinfo )?(?:E[A-Z_]+ |host(?:name)? )?" + IPV4.source + "$", "i");
const IPV6 = /(?<![\w.>:])\[?(?:[a-f\d]{0,4}:){2,8}(?:\d{1,3}(?:\.\d{1,3}){3}|[a-f\d]{0,4})(?:%[\w.-]+)?\]?(?::\d+)?(?![\w:])/gi;
// A dotted token is evidence of a filename, never a delimiter. Only separate
// known diagnostic suffixes and the frame or URL delimiters left by scrub().
const FILE_DOT = /\.[^\s/\\:;,()[\]{}"'<>]/u;
const FILE_SUFFIX = /[ \t](?:\(too large\)|(?:is|was) (?:missing|interrupted|not found)|could not be loaded|— permission denied|failed|via|at|\()$/i;
const DIAGNOSTIC = /^[ \t]*(?:\w*Error:?[ \t]+)?(?:(?:cannot|could not|failed to|unable to)[ \t]+)?$/i;
const FILE_ACTION = /(?<!\bat |[./\\])\b(?:open(?:ing)?|read(?:ing)?|writ(?:e|ing)|(?:up|down)?load(?:ing)?|sav(?:e|ing)|pars(?:e|ing)|import(?:ing)?|export(?:ing)?|find(?:ing)?|remov(?:e|ing)|copy(?:ing)?|renam(?:e|ing)|access(?:ing)?|stat|unlink(?:ing)?|delet(?:e|ing)|file|document|attachment|ENOENT|EACCES|EPERM|EISDIR|ENOTDIR|EEXIST|ENOSPC|EROFS|EBUSY|EMFILE)(?::(?!\/\/)[ \t]*|[ \t]+)/i;
// A comma can be part of a name or introduce another diagnostic, as in "ENOENT: ..., open ...".
const NEXT_ACTION = new RegExp(`,(?=[ \\t]*${FILE_ACTION.source})`, "i");
const EMAIL = /(?<![\w.+-])[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g;

function scrubOperand(line: string, root?: string, completeOnly = false) {
  const frame = line.match(/^\s*at\s+(?:[\w.$]+\s+\()?/)?.[0];
  const action = frame ? null : FILE_ACTION.exec(line);
  const anchored = action && DIAGNOSTIC.test(line.slice(0, action.index));
  const start = anchored ? action.index + action[0].length : (frame ?? line.match(/^\w*Error:[ \t]+/)?.[0] ?? "").length;
  const rest = line.slice(start);
  let file = rest.trimEnd();
  if (frame?.endsWith("(") && file.endsWith(")")) file = file.slice(0, -1);
  file = file.replace(FILE_SUFFIX, "").trimEnd();
  // A positioned stack location can be followed by a second absolute path.
  const next = file.search(/[ \t](?=[\\/])/);
  if (next >= 0 && POSITION.test(file.slice(0, next))) file = file.slice(0, next);
  if (FILE_DOT.test(file) || /[/\\]\S/.test(file)) {
    if (!anchored && NETWORK_ADDRESS.test(file.trimStart())) return line;
    if (!anchored && !/[/\\]/.test(file) && /\b(?:for|from|to|by) [^\s@]+@[^\s@]+(?: at)?$/i.test(file)) return line;
    return line.slice(0, start) + scrubLocation(file, root) + rest.slice(file.length);
  }
  if (completeOnly || !action) return line;
  const offset = action.index + action[0].length;
  const operand = line.slice(offset);
  if (/^(?:<(?:path|url|host|email)>|["'‘“`])/.test(operand)) return line;
  const title = anchored ? file : operand.trimEnd().replace(FILE_SUFFIX, "").trimEnd();
  return title ? line.slice(0, offset) + scrubLocation(title, root) + operand.slice(title.length) : line;
}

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
  const modules: string[] = [];
  const protectedText = String(text ?? "")
    .replaceAll("\0", "")
    .replace(/"[^"\n]*"|“[^”\n]*”|«[^»\n]*»|`[^`\n]*`/g, (m) => m[0] + "…" + m[m.length - 1])
    .replace(/(^|[\s(:=,[])'[^'\n]*'/g, (_m, pre) => `${pre}'…'`)
    .replace(/‘[^’\n]*’/g, "‘…’")
    // Protect whole, recognized locations, never a module-looking suffix of a private path.
    .replace(/(?<![^\s(@=])[^\s(),;"<>]+/g, (token) => {
      if (!/[\\/]/.test(token) && !token.startsWith("node:")) return token;
      const location = scrubLocation(token, root);
      if (location.startsWith("<")) return token;
      modules.push(location);
      return "\0";
    });

  return protectedText.split("\0").map((part, i) => {
    const at = modules[i] ? part.match(/(?:^|[ \t])at[ \t]+(?:[\w.$]+[ \t]+\()?$/)?.[0] ?? "" : "";
    return part.slice(0, part.length - at.length)
      // Separate URLs without introducing placeholders into a filename.
      .split(URL_LOCATION).map((span, index) => index % 2 ? scrubLocation(span) : span
        .replace(/[^\r\n]+/g, (line) => scrubOperand(line, root, true))
        .replace(/[^\r\n;]+/g, (line) => line.split(NEXT_ACTION).map((segment) => scrubOperand(segment, root)).join(","))
      ).join("")
      .replace(IPV4, "<host>")
      .replace(FILE_LOCATION, (location) => scrubLocation(location, root))
      .replace(IPV6, "<host>")
      .replace(NETWORK_HOST, "$1$2<host>")
      .replace(EMAIL, "<email>")
      .replace(BARE_NAME, "<path>")
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<id>")
      .replace(/\d{6,}/g, "<n>") + at + (modules[i] ?? "");
  }).join("");
}
