// Pure, zero-dependency CSS sanitizer and static checker for Etude `ui.style` plugins.
// Shared by Node core (`src/core/plugins.ts`), server routes, browser worker, and web host.
//
// Security rationale:
//  - Plugins run inside sandboxed iframes, while `ui.style` injects a <style> tag into the host DOM.
//  - All `url(...)` values except local fragment hash refs (`url(#id)`) are blocked so a plugin
//    cannot load external resources, embed `data:` payloads, or exfiltrate text/attribute values
//    via CSS attribute-selector background-image beacons (e.g. `input[value^="a"] { background: url(...) }`).
//  - Any rule referencing `data-plugin-safe-mode` is dropped so a plugin can never hide the
//    Safe Mode recovery banner.

export const MAX_PLUGIN_CSS_BYTES = 128 * 1024;

export interface CssSanitizeResult {
  css: string;
  warnings: string[];
}

const HASH_URL_REF = /^#[A-Za-z_][A-Za-z0-9_:-]*$/;
const BLOCKED_AT_RULES = new Set(["import", "charset", "namespace"]);
const BLOCKED_PROPS = new Set(["-moz-binding", "behavior"]);
const SAFE_MODE_ATTR = "data-plugin-safe-mode";
const STYLE_TAG_RE = /<\s*\/?\s*style\b/gi;
const encoder = new TextEncoder();

function utf8Bytes(text: string): number {
  return encoder.encode(text).length;
}

/** Decode CSS backslash escapes (hex `\\1f600 ` or single char `\\r`) for security matching. */
function decodeCssEscapes(text: string): string {
  return text.replace(/\\([0-9A-Fa-f]{1,6})[ \t\r\n\f]?|\\([^\r\n\f])/g, (_m, hex?: string, ch?: string) => {
    if (hex) {
      const code = Number.parseInt(hex, 16);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return "\ufffd";
      return String.fromCodePoint(code);
    }
    return ch ?? "";
  });
}

/**
 * Advance past a quoted CSS string starting at `i` per CSS Syntax Level 3 §4.3.5.
 * Stops before an unescaped newline (`bad: true`, returning the index of `\n`),
 * treats `\\\n` as a line continuation, and returns `end` after the closing quote (or `src.length` at EOF).
 */
function scanString(src: string, i: number): { end: number; bad: boolean } {
  const quote = src[i];
  let p = i + 1;
  while (p < src.length) {
    const ch = src[p];
    if (ch === "\\") {
      p = Math.min(src.length, p + 2);
      continue;
    }
    if (ch === "\n") return { end: p, bad: true };
    if (ch === quote) return { end: p + 1, bad: false };
    p++;
  }
  return { end: src.length, bad: false };
}

/** Advance past balanced parentheses starting at `i` (`src[i] === "("`). */
function scanParens(src: string, i: number): number {
  let depth = 1;
  let p = i + 1;
  while (p < src.length && depth > 0) {
    const ch = src[p];
    if (ch === '"' || ch === "'") {
      p = scanString(src, p).end;
      continue;
    }
    if (ch === "\\") {
      p = Math.min(src.length, p + 2);
      continue;
    }
    if (ch === "(") depth++;
    else if (ch === ")") depth--;
    p++;
  }
  return p;
}

/** Advance past balanced braces starting at `i` (`src[i] === "{"`). */
function scanBraces(src: string, i: number): number {
  let depth = 1;
  let p = i + 1;
  while (p < src.length && depth > 0) {
    const ch = src[p];
    if (ch === '"' || ch === "'") {
      p = scanString(src, p).end;
      continue;
    }
    if (ch === "\\") {
      p = Math.min(src.length, p + 2);
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    p++;
  }
  return p;
}

/** Strip CSS comments outside quoted strings (handles unclosed trailing comments and bad-string newlines). */
function stripComments(src: string, warn: (msg: string) => void): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const s = scanString(src, i);
      if (s.bad) {
        warn("Blocked malformed unterminated CSS string containing newline");
        out += '""';
      } else {
        out += src.slice(i, s.end);
      }
      i = s.end;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2);
      if (close === -1) break;
      // Preserve token separation without introducing newlines.
      out += " ";
      i = close + 2;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function isIdentChar(ch: string): boolean {
  const c = ch.charCodeAt(0);
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    (c >= 48 && c <= 57) ||
    c === 45 || // -
    c === 95 || // _
    c >= 128
  );
}

/** Read a CSS identifier token (including backslash escapes) starting at `i`. */
function readIdent(src: string, i: number): { raw: string; decoded: string; end: number } {
  let p = i;
  while (p < src.length) {
    const ch = src[p];
    if (ch === "\\") {
      if (src[p + 1] === "\n") {
        // An invalid escape ends the identifier. Consume a lone backslash so the caller advances.
        if (p === i) p++;
        break;
      }
      p++;
      let hex = 0;
      while (p < src.length && hex < 6 && /[0-9A-Fa-f]/.test(src[p])) {
        p++;
        hex++;
      }
      if (hex > 0) {
        if (p < src.length && /[ \t\r\n\f]/.test(src[p])) p++;
      } else if (p < src.length && !/[\r\n\f]/.test(src[p])) {
        p++;
      }
      continue;
    }
    if (isIdentChar(ch)) {
      p++;
      continue;
    }
    break;
  }
  const raw = src.slice(i, p);
  return { raw, decoded: decodeCssEscapes(raw).toLowerCase(), end: p };
}

function skipWs(src: string, i: number): number {
  let p = i;
  while (p < src.length && /[ \t\r\n\f]/.test(src[p])) p++;
  return p;
}

function unquoteCssArg(inner: string): string {
  const t = inner.trim();
  if (t.length >= 2 && ((t.startsWith('"') && t.endsWith('"')) || (t.startsWith("'") && t.endsWith("'")))) {
    return decodeCssEscapes(t.slice(1, -1)).trim();
  }
  return decodeCssEscapes(t).trim();
}

function isSafeHashRef(inner: string): string | null {
  const ref = unquoteCssArg(inner);
  return HASH_URL_REF.test(ref) ? ref : null;
}

function hasUnsafeImageSetArg(inner: string): boolean {
  let i = 0;
  while (i < inner.length) {
    const ch = inner[i];
    // Raw string literals in image-set("https://..." 1x) act as URLs without url().
    if (ch === '"' || ch === "'") return true;
    if (isIdentChar(ch) || ch === "\\") {
      const ident = readIdent(inner, i);
      const after = skipWs(inner, ident.end);
      if (after < inner.length && inner[after] === "(") {
        const end = scanParens(inner, after);
        const body = inner.slice(after + 1, end - (inner[end - 1] === ")" ? 1 : 0));
        if (ident.decoded === "url" || ident.decoded === "src") {
          if (!isSafeHashRef(body)) return true;
        } else if (ident.decoded === "image-set" || ident.decoded === "-webkit-image-set") {
          if (hasUnsafeImageSetArg(body)) return true;
        }
        i = end;
        continue;
      }
      i = ident.end;
      continue;
    }
    i++;
  }
  return false;
}

function preludeTargetsSafeMode(prelude: string): boolean {
  return decodeCssEscapes(prelude).toLowerCase().includes(SAFE_MODE_ATTR);
}

function atRuleName(prelude: string): string | null {
  const start = skipWs(prelude, 0);
  if (start >= prelude.length || prelude[start] !== "@") return null;
  const ident = readIdent(prelude, skipWs(prelude, start + 1));
  return ident.decoded || null;
}

function sanitizeValue(src: string, warn: (msg: string) => void): string {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      const s = scanString(src, i);
      if (s.bad) {
        warn("Blocked malformed unterminated CSS string containing newline");
        out += '""';
      } else {
        out += src.slice(i, s.end);
      }
      i = s.end;
      continue;
    }
    if (isIdentChar(ch) || ch === "\\") {
      const prev = i > 0 ? src[i - 1] : "";
      const ident = readIdent(src, i);
      const after = skipWs(src, ident.end);
      const isFn = after < src.length && src[after] === "(" && !isIdentChar(prev) && prev !== "#";
      if (isFn) {
        const name = ident.decoded;
        if (name === "url" || name === "src") {
          const end = scanParens(src, after);
          const inner = src.slice(after + 1, end - (src[end - 1] === ")" ? 1 : 0));
          const safeHash = isSafeHashRef(inner);
          if (safeHash && name === "url") {
            out += `url(${safeHash})`;
          } else {
            warn(`Blocked ${name}(...) reference; only local url(#id) fragments are allowed`);
            out += "none";
          }
          i = end;
          continue;
        }
        if (name === "image-set" || name === "-webkit-image-set") {
          const end = scanParens(src, after);
          const inner = src.slice(after + 1, end - (src[end - 1] === ")" ? 1 : 0));
          if (hasUnsafeImageSetArg(inner)) {
            warn(`Blocked ${name}(...) with external or string image URL`);
            out += "none";
          } else {
            out += `${name}(${sanitizeValue(inner, warn)})`;
          }
          i = end;
          continue;
        }
        if (name === "expression") {
          const end = scanParens(src, after);
          warn("Blocked legacy expression(...) CSS function");
          out += "none";
          i = end;
          continue;
        }
      }
      out += ident.raw;
      i = ident.end;
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

function sanitizeDeclaration(decl: string, warn: (msg: string) => void): string | null {
  const trimmed = decl.trim();
  if (!trimmed) return null;
  const colon = trimmed.indexOf(":");
  if (colon === -1) return sanitizeValue(decl, warn);
  const propRaw = trimmed.slice(0, colon).trim();
  const prop = decodeCssEscapes(propRaw).toLowerCase();
  if (BLOCKED_PROPS.has(prop)) {
    warn(`Blocked unsafe CSS property "${prop}"`);
    return null;
  }
  const val = sanitizeValue(trimmed.slice(colon + 1), warn);
  return `${propRaw}:${val}`;
}

/** Recursively sanitize a stylesheet or rule block (handles nested @media and CSS nesting). */
function sanitizeBlock(src: string, warn: (msg: string) => void): string {
  let out = "";
  let i = 0;
  let segStart = 0;

  while (i < src.length) {
    const ch = src[i];
    if (ch === '"' || ch === "'") {
      i = scanString(src, i).end;
      continue;
    }
    if (ch === "\\") {
      i = Math.min(src.length, i + 2);
      continue;
    }
    if (ch === "(") {
      i = scanParens(src, i);
      continue;
    }
    if (ch === ";") {
      const stmt = src.slice(segStart, i);
      const at = atRuleName(stmt);
      if (at && BLOCKED_AT_RULES.has(at)) {
        warn(`Blocked @${at} rule`);
      } else {
        const clean = sanitizeDeclaration(stmt, warn);
        if (clean !== null) out += `${clean};`;
      }
      i++;
      segStart = i;
      continue;
    }
    if (ch === "{") {
      const prelude = src.slice(segStart, i);
      const blockEnd = scanBraces(src, i);
      const hasClose = src[blockEnd - 1] === "}";
      const body = src.slice(i + 1, blockEnd - (hasClose ? 1 : 0));
      const at = atRuleName(prelude);
      if (at && BLOCKED_AT_RULES.has(at)) {
        warn(`Blocked @${at} rule`);
      } else if (preludeTargetsSafeMode(prelude)) {
        warn("Blocked selector targeting [data-plugin-safe-mode]");
      } else {
        const cleanPrelude = sanitizeValue(prelude, warn);
        const cleanBody = sanitizeBlock(body, warn);
        out += `${cleanPrelude}{${cleanBody}}`;
      }
      i = blockEnd;
      segStart = i;
      continue;
    }
    if (ch === "}") {
      // Unmatched closing brace: drop safely.
      i++;
      segStart = i;
      continue;
    }
    i++;
  }

  const tail = src.slice(segStart);
  if (tail.trim()) {
    const at = atRuleName(tail);
    if (at && BLOCKED_AT_RULES.has(at)) {
      warn(`Blocked @${at} rule`);
    } else if (preludeTargetsSafeMode(tail)) {
      warn("Blocked selector targeting [data-plugin-safe-mode]");
    } else {
      const clean = sanitizeDeclaration(tail, warn);
      if (clean !== null) out += clean;
    }
  }

  return out;
}

function stripStyleTags(src: string, warn: (msg: string) => void): string {
  let cur = src;
  for (;;) {
    STYLE_TAG_RE.lastIndex = 0;
    const next = cur.replace(STYLE_TAG_RE, "");
    if (next === cur) break;
    warn("Blocked <style> / </style> tag inside CSS");
    cur = next;
  }
  STYLE_TAG_RE.lastIndex = 0;
  return cur;
}

/**
 * Sanitizes untrusted plugin CSS before injecting it into `<style>` in the host document.
 * Always returns valid, bounded text plus deduplicated warnings for every stripped construct.
 */
export function sanitizePluginCss(raw: string): CssSanitizeResult {
  if (typeof raw !== "string") {
    return { css: "", warnings: ["CSS must be a string"] };
  }
  const bytes = utf8Bytes(raw);
  if (bytes > MAX_PLUGIN_CSS_BYTES) {
    return {
      css: "",
      warnings: [`CSS exceeds max size of ${MAX_PLUGIN_CSS_BYTES} bytes (got ${bytes})`],
    };
  }

  const warningSet = new Set<string>();
  const warn = (msg: string) => warningSet.add(msg);

  // Preprocess input stream per CSS Syntax Level 3 §3.3: normalize CRLF, CR, and FF to LF.
  let text = raw.replace(/\0/g, "").replace(/\r\n?/g, "\n").replace(/\f/g, "\n");
  // Strip comments first so split tokens like `</st/*x*/yle>` or `u/*x*/rl(...)` cannot evade checks.
  text = stripComments(text, warn);

  text = stripStyleTags(text, warn);

  let cleaned = sanitizeBlock(text, warn);

  // Final loop guaranteeing nested/overlapping tag fragments can never reassemble `</style>`.
  cleaned = stripStyleTags(cleaned, warn);

  return {
    css: cleaned.trim(),
    warnings: [...warningSet],
  };
}

/** Static validation helper for `etude plugin check` and package installation. */
export function checkPluginCss(raw: string): string[] {
  return sanitizePluginCss(raw).warnings;
}
