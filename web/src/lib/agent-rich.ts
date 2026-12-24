// The reading side of what a reply in Ask can show (web/src/components/agent-rich.tsx draws it): the reply's
// text split into Markdown and the things between it, and a chart's JSON in its one form. No React here, so
// the tests read it as it is.

export type Seg =
  | { kind: "md"; text: string }
  | { kind: "widget"; body: string; bare?: boolean }
  | { kind: "chart"; body: string }
  | { kind: "note"; body: string }
  | { kind: "answer"; body: string }
  | { kind: "media"; src: string; alt: string }
  | { kind: "sticker"; src: string }
  | { kind: "cards"; attrs: Record<string, string> }
  | { kind: "pending"; what: string }
  | { kind: "open"; note: string; side: "left" | "right" | "top" | "bottom" }
  | { kind: "row"; cols: Seg[][]; widths: number[] }
  | { kind: "aside"; aside: Seg[]; body: Seg[]; side: "left" | "right"; width: string };

/** `:::row` opens columns side by side, `:::col` starts the next one, a bare `:::` closes the row. */
const ROW_OPEN = /^[ \t]*:::row(?:\{([^\n]*)\})?[ \t]*$/;
const ROW_COL = /^[ \t]*:::col[ \t]*$/;
const ROW_CLOSE = /^[ \t]*:::[ \t]*$/;
/** `:::aside` … `:::` floats a box (an infobox, a picture, a widget) and the text after it wraps around,
 *  until a `:::clear` line or the end of the reply. */
const ASIDE_OPEN = /^[ \t]*:::aside(?:\{([^\n]*)\})?[ \t]*$/;
const ASIDE_CLEAR = /^[ \t]*:::clear[ \t]*$/;

/** Lines from `from` up to the first one `stop` accepts outside a code fence and outside any nested
 *  :::row/:::aside (fences are taken whole and nested blocks up to their own `:::`, so neither can end this
 *  block). Returns where it stopped: lines.length if nothing did. */
function collect(lines: string[], from: number, stop: (l: string) => boolean, take: (l: string) => void): number {
  let fence: string | null = null;
  let depth = 0;
  let j = from;
  for (; j < lines.length; j++) {
    const l = lines[j];
    const ff = FENCE.exec(l);
    if (fence) {
      if (l.trimEnd() === fence || (l.startsWith(fence) && /^[`~]+\s*$/.test(l))) fence = null;
    } else if (ff) fence = ff[1];
    else if (ROW_OPEN.test(l) || ASIDE_OPEN.test(l)) depth++;
    else if (depth > 0 && ROW_CLOSE.test(l)) depth--;
    else if (depth === 0 && stop(l)) break;
    take(l);
  }
  return j;
}

const FENCE = /^(`{3,}|~{3,})[ \t]*([\w-]*)[^\n]*$/;
const RICH_FENCE = new Set(["widget", "chart", "note", "answer"]);
const DIRECTIVE = /^[ \t]*::([a-z]+)\{([^\n]*)\}[ \t]*$/;
const MEDIA_LINE = /^[ \t]*MEDIA:[ \t]*(.+?)[ \t]*$/;
const IMAGE_LINE = /^[ \t]*!\[([^\]]*)\]\(<?([^)\s>]+)>?(?:\s+"[^"]*")?\)[ \t]*$/;

function attrsOf(s: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of s.matchAll(/([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"']+))/g)) out[m[1]] = m[2] ?? m[3] ?? m[4] ?? "";
  return out;
}

/** A reply's text as runs of Markdown and the things to show between them. `live`: it's still being written. */
export function richSegments(text: string, live = false): Seg[] {
  const out: Seg[] = [];
  let md: string[] = [];
  const flush = () => {
    if (md.join("\n").trim()) out.push({ kind: "md", text: md.join("\n") });
    md = [];
  };
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const row = ROW_OPEN.exec(line);
    if (row) {
      // Columns: each one is a reply of its own; one still being written shows as it grows.
      const cols: string[][] = [[]];
      let marker = false;
      const j = collect(lines, i + 1, (l) => {
        if (ROW_CLOSE.test(l)) return true;
        if (ROW_COL.test(l)) (cols.push([]), (marker = true));
        return false;
      }, (l) => {
        if (marker) marker = false;
        else cols[cols.length - 1].push(l);
      });
      const segs = cols.map((c) => richSegments(c.join("\n"), live && j >= lines.length)).filter((s) => s.length);
      const want = (attrsOf(row[1] ?? "").widths ?? "").split(/[\s,:]+/).map(Number).filter((n) => n > 0);
      if (segs.length) {
        flush();
        out.push({ kind: "row", cols: segs, widths: segs.map((_, k) => want[k] ?? 1) });
      }
      i = j;
      continue;
    }
    const aside = ASIDE_OPEN.exec(line);
    if (aside) {
      const box: string[] = [];
      const j = collect(lines, i + 1, (l) => ROW_CLOSE.test(l), (l) => box.push(l));
      const body: string[] = [];
      const k = j >= lines.length ? j : collect(lines, j + 1, (l) => ASIDE_CLEAR.test(l), (l) => body.push(l));
      const a = attrsOf(aside[1] ?? "");
      const width = /^\d{1,3}(?:\.\d+)?(?:%|px|em)$/.test(a.width ?? "") ? a.width : "40%";
      const boxSegs = richSegments(box.join("\n"), live && j >= lines.length);
      if (boxSegs.length) {
        flush();
        out.push({ kind: "aside", aside: boxSegs, body: richSegments(body.join("\n"), live && k >= lines.length), side: a.side === "left" ? "left" : "right", width });
      } else if (body.length) {
        flush();
        out.push(...richSegments(body.join("\n"), live && k >= lines.length));
      }
      i = k;
      continue;
    }
    const f = FENCE.exec(line);
    if (f) {
      const rich = RICH_FENCE.has(f[2]);
      let end = i + 1;
      while (end < lines.length && !(lines[end].trimEnd() === f[1] || (lines[end].startsWith(f[1]) && /^[`~]+\s*$/.test(lines[end])))) end++;
      const closed = end < lines.length;
      if (!rich) {
        // Any other code block stays Markdown, marks inside it included.
        md.push(...lines.slice(i, end + 1));
      } else {
        flush();
        const body = lines.slice(i + 1, end).join("\n");
        if (!closed && live) out.push({ kind: "pending", what: f[2] });
        // A widget sits on the chat itself; ```widget card (or frame=card) puts it in a card.
        else if (f[2] === "widget") out.push({ kind: "widget", body, bare: !/\b(?:card|frame=card)\b/.test(line) });
        else out.push({ kind: f[2] as "widget" | "chart" | "note" | "answer", body });
      }
      i = end;
      continue;
    }
    // The last line of a reply still being written may be half a path: wait for the rest.
    if (live && i === lines.length - 1 && (/^[ \t]*(MEDIA:|::[a-z]+\{)/.test(line) || /^[ \t]*!\[[^\]]*\]\(/.test(line))) {
      flush();
      out.push({ kind: "pending", what: "file" });
      continue;
    }
    const d = DIRECTIVE.exec(line);
    if (d) {
      const a = attrsOf(d[2]);
      const src = a.file ?? a.src ?? a.url ?? "";
      let seg: Seg | null = null;
      if (d[1] === "sticker" && src) seg = { kind: "sticker", src };
      // ::open{note="id" side="right"}: the note opens in a pane beside the chat.
      else if (d[1] === "open" && a.note) seg = { kind: "open", note: a.note, side: (["left", "right", "top", "bottom"] as const).find((x) => x === (a.side === "below" ? "bottom" : a.side === "above" ? "top" : a.side)) ?? "right" };
      else if ((d[1] === "card" && a.id) || (d[1] === "cards" && (a.deck || a.q))) seg = { kind: "cards", attrs: a };
      else if (d[1] === "preview" && src) seg = { kind: "widget", body: JSON.stringify({ file: src, height: a.height ? Number(a.height) : undefined }) };
      else if (d[1] === "widget" && src) seg = { kind: "widget", body: JSON.stringify(a.url ? { url: a.url, height: a.height ? Number(a.height) : undefined } : { file: src }) };
      else if (d[1] === "answer") seg = { kind: "answer", body: JSON.stringify(a) };
      else if (["image", "audio", "voice", "video", "pdf", "file", "media"].includes(d[1]) && src) seg = { kind: "media", src, alt: a.alt ?? a.title ?? "" };
      if (seg) {
        flush();
        out.push(seg);
        continue;
      }
    }
    const m = MEDIA_LINE.exec(line);
    if (m) {
      flush();
      out.push({ kind: "media", src: m[1].replace(/^<|>$/g, ""), alt: "" });
      continue;
    }
    const img = IMAGE_LINE.exec(line);
    if (img) {
      flush();
      out.push({ kind: "media", src: img[2], alt: img[1] });
      continue;
    }
    md.push(line);
  }
  flush();
  return out;
}

// ------------------------------------------------------------------ files

const OWN = /^\/(api|media|type-assets|embed|runtime)\//;

/** Written as a file on the agent's computer ("~/a.png", "file:///a.png", "/tmp/a.png"), not a web or app address. */
export function isLocalPath(src: string): boolean {
  return src.startsWith("~/") || src.startsWith("file://") || /^[A-Za-z]:[\\/]/.test(src) || (src.startsWith("/") && !src.startsWith("//") && !OWN.test(src));
}

export interface FolderRoot {
  id: string;
  path: string;
}

function normPath(p: string): string {
  return p.replace(/\\/g, "/").replace(/\/+$/, "");
}

/** Decodes a `file://` URL to a normalized filesystem path (without #fragment or ?query), or null if invalid. */
function fileUrlToPath(raw: string): string | null {
  if (!/^file:\/\//i.test(raw)) return null;
  let rest = raw.replace(/^file:\/\//i, "").split(/[?#]/)[0];
  if (/^localhost\//i.test(rest)) rest = rest.slice("localhost".length);
  if (/^\/[A-Za-z]:\//.test(rest)) rest = rest.slice(1);
  try {
    rest = decodeURIComponent(rest);
  } catch {
    return null;
  }
  const normalized = normPath(rest);
  if (!normalized || normalized.split("/").includes("..")) return null;
  return normalized;
}

/** Resolves a `file://` URL against opened local folders into a Notebook `fs:<folder>/<rel>` note id, or null. */
export function localFileNoteId(raw: string, folders: readonly FolderRoot[]): string | null {
  const target = fileUrlToPath(raw);
  if (!target || !folders.length) return null;
  const win = /^[A-Za-z]:\//.test(target);
  const cmpTarget = win ? target.toLowerCase() : target;
  const ordered = [...folders]
    .filter((f) => f.id && f.path)
    .map((f) => ({ id: f.id, root: normPath(f.path) }))
    .sort((a, b) => b.root.length - a.root.length);
  for (const f of ordered) {
    const cmpRoot = win ? f.root.toLowerCase() : f.root;
    if (cmpTarget.startsWith(cmpRoot + "/")) {
      const rel = target.slice(f.root.length + 1);
      if (rel) return `fs:${f.id}/${rel}`;
    }
  }
  return null;
}

const CODE_SPAN = /(^|\n)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(\n\2[ \t]*(?=\n|$)|$)|(?<!`)(`+)(?!`)[^\n]*?(?<!`)\4(?!`)/g;
const FILE_LINK = /(!?\[[^\]]*\]\()<?(file:\/\/[^)\s>]+)>?((?:\s+"[^"]*")?\))/gi;

/** Rewrites Markdown `[label](file://...)` links pointing inside an opened local folder to `/notes?id=fs:...` links.
 *  Code spans/fences, image links (`![...](...)`), and paths outside opened folders are left untouched. */
export function localFileLinks(text: string, folders: readonly FolderRoot[]): string {
  if (!folders.length || !/file:\/\//i.test(text)) return text;
  const rewrite = (chunk: string) =>
    chunk.replace(FILE_LINK, (all, open: string, href: string, close: string) => {
      if (open.startsWith("!")) return all;
      const id = localFileNoteId(href, folders);
      return id ? `${open}/notes?id=${encodeURIComponent(id)}${close}` : all;
    });
  let out = "";
  let last = 0;
  for (const m of text.matchAll(CODE_SPAN)) {
    const idx = m.index ?? 0;
    out += rewrite(text.slice(last, idx)) + m[0];
    last = idx + m[0].length;
  }
  return out + rewrite(text.slice(last));
}

/** File name to display for a local path, URL, or `/api/agent/conversations/:id/shown?path=...` URL. */
export function shownFileName(src: string): string {
  const decode = (s: string) => {
    try {
      return decodeURIComponent(s);
    } catch {
      return s;
    }
  };
  const q = src.indexOf("?");
  if (q >= 0 && /\/shown$/.test(src.slice(0, q))) {
    const p = new URLSearchParams(src.slice(q + 1).split("#")[0]).get("path");
    if (p) return decode(p.split(/[?#]/)[0].split(/[\\/]/).pop() || p);
  }
  return decode(src.split(/[?#]/)[0].split(/[\\/]/).pop() || src);
}

// ------------------------------------------------------------------ charts

export type Series = {
  name: string;
  data: number[];
  color?: string;
  type?: "bar" | "line" | "area";
};
export interface ChartAnnotation {
  x: number | string;
  label: string;
  series?: number;
}
export interface ChartTarget {
  value: number;
  label?: string;
}
export interface ChartSpec {
  type: "line" | "bar" | "hbar" | "area" | "pie" | "donut" | "scatter";
  title?: string;
  subtitle?: string;
  /** "card" puts it in a card; by default it sits on the chat. */
  frame?: "card" | "none";
  x: string[];
  series: Series[];
  points?: { name: string; color?: string; data: [number, number][] }[];
  unit: string;
  stacked: boolean;
  smooth: boolean;
  values: boolean;
  annotations?: ChartAnnotation[];
  target?: ChartTarget;
}

export const PALETTE = ["var(--highlight)", "var(--nc-blue)", "var(--nc-orange)", "var(--nc-purple)", "var(--nc-green)", "var(--nc-pink)", "var(--nc-yellow)", "var(--nc-red)", "var(--nc-brown)", "var(--nc-gray)"];
const NAMED_COLORS: Record<string, string> = {
  green: "var(--highlight)",
  primary: "var(--highlight)",
  blue: "var(--nc-blue)",
  amber: "var(--nc-orange)",
  orange: "var(--nc-orange)",
  purple: "var(--nc-purple)",
  pink: "var(--nc-pink)",
  yellow: "var(--nc-yellow)",
  red: "var(--nc-red)",
  brown: "var(--nc-brown)",
  gray: "var(--nc-gray)",
  teal: "#14b8a6",
  cyan: "#06b6d4",
};
function chartColor(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim();
  if (!s) return undefined;
  const named = NAMED_COLORS[s.toLowerCase()];
  if (named) return named;
  if (/^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch)\([^;{}]+\)|var\(--[a-z0-9-]+\))$/i.test(s)) return s;
  return undefined;
}
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : Number.isFinite(Number(v)) && v !== null && v !== "" ? Number(v) : NaN);

/** Enclose both extrema. Counting indices avoids stalled additions at large offsets. */
export function chartTicks(lo: number, hi: number, want = 4): number[] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) {
    const span = Math.max(1, Math.abs(lo) * 0.01);
    if (Number.isFinite(hi + span)) hi += span;
    else lo -= span;
  }
  const raw = (hi - lo) / want;
  if (!Number.isFinite(raw) || raw <= 0) return [lo, hi];
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) ?? raw;
  const first = Math.floor(lo / step);
  const last = Math.ceil(hi / step);
  if (!Number.isSafeInteger(first) || !Number.isSafeInteger(last) || last <= first) return [lo, hi];
  const out = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  if (!out.every(Number.isFinite) || out.some((v, i) => i > 0 && v <= out[i - 1])) return [lo, hi];
  out[0] = Math.min(lo, out[0]);
  out[out.length - 1] = Math.max(hi, out[out.length - 1]);
  return out;
}

type Json = Record<string, unknown>;
const record = (v: unknown): Json | null => (v && typeof v === "object" ? v as Json : null);
const CHART_TYPES = ["line", "bar", "hbar", "area", "pie", "donut", "scatter"] as const;

/** The forms a chart can be written in, as one. Null when there's nothing to draw. */
export function chartSpec(body: string): ChartSpec | null {
  let j: Json | null;
  try {
    j = record(JSON.parse(body));
  } catch {
    return null;
  }
  if (!j) return null;
  const type = CHART_TYPES.find((name) => name === j.type) ?? "bar";
  const labels = j.x ?? j.labels ?? j.categories ?? [];
  if (!Array.isArray(labels)) return null;
  let x: string[] = labels.map(String);
  let series: Series[] = [];
  const points: NonNullable<ChartSpec["points"]> = [];
  const raw = Array.isArray(j.series) ? j.series : j.data !== undefined ? [{ name: j.name ?? "", data: j.data, color: j.color }] : j.y !== undefined ? [{ name: j.name ?? "", data: j.y, color: j.color }] : j.values !== undefined ? [{ name: j.name ?? "", data: j.values, color: j.color }] : [];
  for (const item of raw as unknown[]) {
    const s = record(item);
    const name = String(s?.name ?? "");
    const color = chartColor(s?.color);
    const sType = s?.type === "bar" || s?.type === "line" || s?.type === "area" ? s.type : undefined;
    let d: unknown = s?.data ?? s?.values ?? item;
    const named = Array.isArray(d) ? null : record(d);
    if (named) {
      // {"A": 1, "B": 2}
      const keys = new Set(x);
      for (const key of Object.keys(named)) if (!keys.has(key)) x.push(key);
      d = x.map((key) => Object.hasOwn(named, key) ? named[key] : NaN);
    }
    if (!Array.isArray(d)) continue;
    const mk = (vals: number[]): Series => ({ name, data: vals, ...(color ? { color } : {}), ...(sType ? { type: sType } : {}) });
    if (d.length && d.every((p: unknown) => Array.isArray(p) && p.length >= 2)) {
      if (type === "scatter") points.push({ name, ...(color ? { color } : {}), data: d.map((p: unknown[]) => [num(p[0]), num(p[1])] as [number, number]).filter((p: number[]) => !Number.isNaN(p[0]) && !Number.isNaN(p[1])) });
      else {
        if (!x.length) x = d.map((p: unknown[]) => String(p[0]));
        series.push(mk(d.map((p: unknown[]) => num(p[1]))));
      }
    } else if (d.length && d.every((p: unknown) => p && typeof p === "object" && !Array.isArray(p))) {
      // [{label, value}] or [{x, y}]
      if (type === "scatter") points.push({ name, ...(color ? { color } : {}), data: d.map((p: Json) => [num(p.x), num(p.y)] as [number, number]).filter((p: number[]) => !Number.isNaN(p[0]) && !Number.isNaN(p[1])) });
      else {
        if (!x.length) x = d.map((p: Json) => String(p.label ?? p.name ?? p.x ?? ""));
        series.push(mk(d.map((p: Json) => num(p.value ?? p.y))));
      }
    } else series.push(mk(d.map(num)));
  }
  series = series.filter((s) => s.data.some((v) => !Number.isNaN(v)));
  if (type === "scatter" ? !points.some((p) => p.data.length) : !series.length) return null;
  const n = Math.max(0, ...series.map((s) => s.data.length));
  if (x.length < n) x = [...x, ...Array.from({ length: n - x.length }, (_, i) => String(x.length + i + 1))];
  const frame = j.frame === "card" || j.frame === "none" ? j.frame : undefined;
  const rawAnn = Array.isArray(j.annotations) ? j.annotations : [];
  const annotations: ChartAnnotation[] = (rawAnn as unknown[])
    .map(record)
    .filter((a): a is Json & { x: number | string; label: string } => !!a && (typeof a.x === "number" || typeof a.x === "string") && typeof a.label === "string" && !!a.label.trim())
    .map((a) => ({ x: a.x, label: a.label.trim(), ...(typeof a.series === "number" ? { series: a.series } : {}) }));
  const rawTarget = j.target ?? j.reference;
  const targetSpec = record(rawTarget);
  const tv = typeof rawTarget === "number" ? rawTarget : targetSpec ? num(targetSpec.value) : NaN;
  const target: ChartTarget | undefined = Number.isFinite(tv) ? { value: tv, ...(typeof targetSpec?.label === "string" && targetSpec.label.trim() ? { label: targetSpec.label.trim() } : {}) } : undefined;
  return {
    frame,
    type,
    title: typeof j.title === "string" ? j.title : undefined,
    subtitle: typeof j.subtitle === "string" && j.subtitle.trim() ? j.subtitle.trim() : undefined,
    x,
    series,
    points,
    unit: typeof j.unit === "string" ? j.unit : "",
    stacked: !!j.stacked,
    smooth: j.smooth !== false,
    values: !!j.values,
    ...(annotations.length ? { annotations } : {}),
    ...(target ? { target } : {}),
  };
}

// ------------------------------------------------------------------ answer cards

export interface AnswerSpec {
  title?: string;
  prompt?: string;
  placeholder?: string;
  initial: string;
  submit?: string;
  minLines: number;
}

const clampLines = (n: number) => Math.max(2, Math.min(12, Math.round(n)));

/** Parses an ```answer fence or ::answer{...} directive into an editable Markdown answer card spec.
 *  Accepts either JSON options ({ title, prompt, placeholder, initial, submit, minLines }) or plain Markdown starter text. */
export function answerSpec(body: string): AnswerSpec {
  const trimmed = body.trim();
  if (trimmed.startsWith("{")) {
    try {
      const j = JSON.parse(trimmed);
      if (j && typeof j === "object" && !Array.isArray(j)) {
        const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
        const initial =
          typeof j.initial === "string"
            ? j.initial
            : typeof j.value === "string"
              ? j.value
              : typeof j.template === "string"
                ? j.template
                : "";
        const autoLines = Math.max(3, Math.min(8, initial ? initial.split("\n").length + 1 : 3));
        const rawLines = j.minLines ?? j.lines;
        const parsedLines = typeof rawLines === "number" ? rawLines : typeof rawLines === "string" && rawLines.trim() ? Number(rawLines) : NaN;
        return {
          title: str(j.title),
          prompt: str(j.prompt),
          placeholder: str(j.placeholder),
          initial,
          submit: str(j.submit ?? j.button),
          minLines: Number.isFinite(parsedLines) ? clampLines(parsedLines) : autoLines,
        };
      }
    } catch {}
  }
  const initial = body.replace(/^\n+|\n+$/g, "");
  return {
    initial,
    minLines: Math.max(3, Math.min(8, initial ? initial.split("\n").length + 1 : 3)),
  };
}
