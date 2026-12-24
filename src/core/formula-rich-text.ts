import { STYLE_COLORS, SUPPORTED_CURRENCIES } from "./formula-catalog.ts";
import {
  type Budget, Diagnostic, type FormulaRichSegment, type FormulaRichText, isFormulaRichText, MAX_OUTPUT, MAX_SEGMENTS,
  type RuntimeValue,
} from "./formula-types.ts";
import { text } from "./formula-values.ts";

// ---------------------------------------------------------------- Safe Rich Text & URLs

export function isSafeFormulaUrl(raw: string): string | null {
  if (/[\x00-\x1f\x7f]/.test(raw)) return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  const compact = trimmed.replace(/\s+/g, "");
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(compact)) return null;
  if (/^\/[\\/]/.test(trimmed) || trimmed.startsWith("\\")) return null;
  if (trimmed.startsWith("/")) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" || parsed.protocol === "http:" ? trimmed : null;
    } catch {
      return null;
    }
  }
  if (/^mailto:/i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol !== "mailto:") return null;
      const addr = trimmed.slice(7).trim();
      return addr.length > 0 && !/[<>]/.test(addr) ? trimmed : null;
    } catch {
      return null;
    }
  }
  return null;
}

export function toRichSegments(v: RuntimeValue, budget: Budget, pos: number): FormulaRichSegment[] {
  if (isFormulaRichText(v)) return v.segments.map(s => ({ ...s }));
  return [{ text: text(v, budget, pos) }];
}

export function applyStyleToken(seg: FormulaRichSegment, rawToken: string, pos: number) {
  const token = rawToken.trim().toLowerCase();
  if (token === "b") { seg.bold = true; return; }
  if (token === "i") { seg.italic = true; return; }
  if (token === "u") { seg.underline = true; return; }
  if (token === "s") { seg.strikethrough = true; return; }
  if (token === "c") { seg.code = true; return; }
  if (token.endsWith("_background")) {
    const base = token.slice(0, -11) === "gray" ? "grey" : token.slice(0, -11);
    if (!STYLE_COLORS.has(base)) throw new Diagnostic("Unknown background style " + rawToken, pos);
    seg.background = base;
    return;
  }
  const normalized = token === "gray" ? "grey" : token;
  if (STYLE_COLORS.has(normalized)) { seg.color = normalized; return; }
  throw new Diagnostic("Unknown style " + rawToken, pos);
}

export function removeStyleToken(seg: FormulaRichSegment, rawToken: string, pos: number) {
  const token = rawToken.trim().toLowerCase();
  if (token === "b") { delete seg.bold; return; }
  if (token === "i") { delete seg.italic; return; }
  if (token === "u") { delete seg.underline; return; }
  if (token === "s") { delete seg.strikethrough; return; }
  if (token === "c") { delete seg.code; return; }
  if (token.endsWith("_background")) {
    const base = token.slice(0, -11) === "gray" ? "grey" : token.slice(0, -11);
    if (!STYLE_COLORS.has(base)) throw new Diagnostic("Unknown background style " + rawToken, pos);
    if (seg.background === base) delete seg.background;
    return;
  }
  const normalized = token === "gray" ? "grey" : token;
  if (STYLE_COLORS.has(normalized)) {
    if (seg.color === normalized) delete seg.color;
    return;
  }
  throw new Diagnostic("Unknown style " + rawToken, pos);
}

export function hasAnySegmentStyle(seg: FormulaRichSegment): boolean {
  return !!(seg.bold || seg.italic || seg.underline || seg.strikethrough || seg.code || seg.color || seg.background || seg.href);
}

export function concatRich(parts: RuntimeValue[], pos: number, budget: Budget): FormulaRichText {
  const segments: FormulaRichSegment[] = [];
  let totalLen = 0;
  for (const part of parts) {
    for (const seg of toRichSegments(part, budget, pos)) {
      totalLen += seg.text.length;
      if (totalLen > MAX_OUTPUT) throw new Diagnostic("Result is too long", pos);
      segments.push(seg);
      if (segments.length > MAX_SEGMENTS) throw new Diagnostic("Too many styled segments", pos);
    }
  }
  return { __rich: true, segments };
}

export function formatNumberValue(n: number, fmtArg: RuntimeValue | undefined, decArg: RuntimeValue | undefined, pos: number): string {
  const fmt = fmtArg === undefined || fmtArg === null ? "number_with_commas" : typeof fmtArg === "string" ? fmtArg.trim() : (() => { throw new Diagnostic("Expected a number format string", pos); })();
  let decimals: number | undefined;
  if (decArg !== undefined && decArg !== null) {
    if (typeof decArg !== "number" || !Number.isInteger(decArg) || decArg < 0 || decArg > 15) {
      throw new Diagnostic("Expected decimals between 0 and 15", pos);
    }
    decimals = decArg;
  }
  if (fmt === "number") {
    return new Intl.NumberFormat("en-US", {
      useGrouping: false,
      ...(decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : { maximumFractionDigits: 8 }),
    }).format(n);
  }
  if (fmt === "number_with_commas" || fmt === "comma" || fmt === "commas") {
    return new Intl.NumberFormat("en-US", {
      useGrouping: true,
      ...(decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : { maximumFractionDigits: 8 }),
    }).format(n);
  }
  if (fmt === "integer") {
    return new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 }).format(n);
  }
  if (fmt === "percent") {
    const opts: Intl.NumberFormatOptions = decimals !== undefined
      ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals }
      : { maximumFractionDigits: 8 };
    return new Intl.NumberFormat("en-US", opts).format(n) + "%";
  }
  const upper = fmt.toUpperCase();
  if (SUPPORTED_CURRENCIES.has(upper)) {
    const opts: Intl.NumberFormatOptions = {
      style: "currency",
      currency: upper,
      ...(decimals !== undefined ? { minimumFractionDigits: decimals, maximumFractionDigits: decimals } : {}),
    };
    return new Intl.NumberFormat("en-US", opts).format(n);
  }
  throw new Diagnostic("Unknown number format " + fmt, pos);
}
