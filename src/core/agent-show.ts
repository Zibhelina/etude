// What a reply in Ask can show besides text: widgets, charts, cards, note blocks, stickers and files from
// this computer (pictures, audio, video, PDFs). The reply stays plain text; the app reads these marks out of
// it (web/src/components/agent-rich.tsx). This side tells the agent what it can write, and keeps the local
// files a reply pointed at, so the chat still shows them after the original moved or was overwritten.
import { copyFileSync, existsSync, mkdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname, join } from "node:path";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";
import { AgentError, type AgentItem, type AssistantContent } from "./agent-types.ts";

/** File types a reply may show from this computer, with the type they're served as. */
export const SHOW_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".mov": "video/quicktime",
  ".pdf": "application/pdf",
  ".html": "text/plain; charset=utf-8",
  ".htm": "text/plain; charset=utf-8",
};

/** The biggest file kept with the chat; a bigger one shows only while the original is where it was. */
export const SHOW_MAX_KEEP = 100 * 1024 * 1024;

const OWN = /^\/(api|media|type-assets|embed|runtime)\//;

/** A path as written in a reply ("~/x.png", "file:///x.png", "/x.png") as a path on this computer, or null. */
export function localPath(raw: string): string | null {
  const s = raw.trim();
  if (!s || s.includes("\0")) return null;
  if (s.startsWith("file://")) {
    try {
      return fileURLToPath(s);
    } catch {
      return null;
    }
  }
  if (s === "~" || s.startsWith("~/")) return join(homedir(), s.slice(1));
  if (/^[A-Za-z]:[\\/]/.test(s)) return s;
  if (s.startsWith("/") && !s.startsWith("//") && !OWN.test(s)) return s;
  return null;
}

/** The places a reply can name a file: MEDIA: lines, Markdown targets, file="…"/src="…" and "file": "…". */
const REFS = [/^[ \t]*MEDIA:[ \t]*(.+?)[ \t]*$/gm, /\]\(<?([^)\s>]+)>?\)/g, /\b(?:file|src)\s*=\s*"([^"]+)"/g, /"(?:file|src)"\s*:\s*"((?:[^"\\]|\\.)+)"/g];

/** Every local file a reply points at, as written (each once). */
export function shownRefs(text: string): string[] {
  const out = new Set<string>();
  for (const re of REFS) {
    for (const m of text.matchAll(re)) {
      const raw = m[1].trim();
      const p = localPath(raw);
      if (p && SHOW_MIME[extname(p).toLowerCase()]) out.add(raw);
    }
  }
  return [...out];
}

/** Copies the files a reply points at into `dir` and returns written path → kept file name. */
export function keepShown(text: string, dir: string): Record<string, string> {
  const kept: Record<string, string> = {};
  for (const raw of shownRefs(text)) {
    const p = localPath(raw)!;
    try {
      const st = statSync(p);
      if (!st.isFile() || st.size > SHOW_MAX_KEEP) continue;
      const name = `${createHash("sha1").update(`${p}\n${st.mtimeMs}\n${st.size}`).digest("hex").slice(0, 16)}${extname(p).toLowerCase()}`;
      mkdirSync(dir, { recursive: true });
      if (!existsSync(join(dir, name))) copyFileSync(p, join(dir, name));
      kept[raw] = name;
    } catch {}
  }
  return kept;
}

/** What the agent is told it can put in a reply. `files`: it runs on this computer and can name local files. */
export function showGuide(files: boolean): string {
  return [
    "What this chat shows besides Markdown, tables, code, $math$ and pictures (![alt](URL)). Each goes on its own line, outside any other fence:",
    ...(files ? ["- A file on this computer: MEDIA:/absolute/path alone on a line. Pictures show, audio becomes a voice player, video plays, a PDF opens in place, an .html file runs as a widget."] : []),
    '- A widget: a plain ```widget fence (never ```widget card for built-in widgets). **Default (zero setup, preferred for all trees, graphs, 2D/3D math scenes, surfaces, equation morphs, code traces, and data plots):** emit a declarative JSON spec `{"kind": "tree" | "graph" | "plane" | "trace" | "plot" | "surface3d" | "equation" | "manim", ...}` — Etude renders it natively with automatic collision-free layout, Manim-TS WebGL2 math rendering, Notion × 3Blue1Brown frameless framing, Computer Modern math typography, and live dark/light theme sync (zero raw HTML/CSS/SVG coordinate bugs!). Call `widget_ui` (or `etude_help("widget")`) for exact schemas and optional `validate` checking. For custom interactive HTML, Etude injects live theme tokens, Computer Modern fonts, flat controls, and the frameless `.ew-*` kit (`.ew-frame`, `.ew-frame-head`, `.ew-tabs`, `.ew-props`, `.ew-stage`, `.ew-controls`, `.ew-slider-row`, `.ew-caption`, `.ew-split`, `.ew-stepper`, `.ew-code`, `.ew-math`, `.ew-var`, `.ew-tuple` — never nest cards or hardcode hex colors in inline `style=""`). The UI kit is the foundation, not the ceiling: compose `.ew-frame-stage` freely with real maps, web/generated images (`https:`, `data:`, `blob:`), procedural `<canvas>`/WebGL/video, and exact vector overlays instead of hand-drawing fake maps or physical scenes in SVG. In HTML widgets, `etude.send("text")` or `data-etude-send="text"` sends a user reply. Instead of HTML or a `kind` spec, the fence can hold `{"url": "https://…", "height": 360}`' + (files ? ' or `{"file": "/path/page.html"}`' : "") + '. A widget sits frameless on the chat (`{"url"}` keeps a card; ` ```widget card ` or `"frame": "card"` is only for external pages). For anything heavily laid out, write a page and embed it instead of stacking rows and asides.',
    '- A chart: a ```chart fence with JSON {"type": "line" | "bar" | "hbar" | "area" | "pie" | "donut" | "scatter", "title"?, "subtitle"?, "x": [labels], "series": [{"name", "data": [numbers], "color"?, "type"?: "bar"|"line"|"area"}], "unit"?, "stacked"?, "smooth"?, "values"?, "annotations"?: [{"x", "label"}], "target"?: {"value", "label"?}, "frame"?: "card"}.',
    '- An editable Markdown + $LaTeX$ answer card with live preview and a Submit button (great when asking the user questions with math, symbols, code, or multi-part answers): an ```answer fence holding either plain starter Markdown (e.g. "1. \\n2. ") or JSON {"title"?, "prompt"?, "placeholder"?, "initial"?, "submit"?, "minLines"?}, or ::answer{title="…" placeholder="…"}. Clicking Submit (or Cmd/Ctrl+Enter) sends the user\'s Markdown back as their next message.',
    '- Flashcards answered right in the chat (real reviews): ::card{id=<card id>} or ::cards{deck="A::B" n=5} (q="a search" instead of deck).',
    "- Anything a note page holds (columns, callouts, toggles, video, PDF, a canvas or board): a ```note fence with a JSON array of note blocks, the shapes `note block` prints.",
    '- A sticker, a picture with no bubble: ::sticker{file="' + (files ? "/path or URL" : "URL") + '"}.',
    '- A note opened in a pane beside this chat: ::open{note="<note id>" side="right"} (left, right, top or bottom) on its own line; it opens once, when the reply first shows. Make the note first (a PDF note for a PDF) if it doesn\'t exist.',
    '- Your own typography on any words: <span lang="TOKENS">text</span>, tokens combinable. Fonts hand marker serif cm goth type script loud mono; sizes xs s l xl xxl huge; b thin i u strike caps smallcaps wide; colours pink red blue green gold purple dim glow; motion shake wobble pulse tilt. For anything else, style="" with colour, background-color, font-family, font-size (up to 4em), weight, style, decoration, letter-spacing, line-height. Headings # ## ### get real sizes.',
    "- Side by side: a line :::row (or :::row{widths=\"2 3\"}), the first column, a line :::col, the next column, a line ::: to close. A column holds anything a reply does (text, pictures, a widget or chart fence); they stack when the chat is narrow. Use it when a picture or widget reads better beside its text.",
    "- An infobox the text wraps around, like an encyclopedia: a line :::aside (or :::aside{width=\"35%\" side=\"left\"}), the box (picture, key-value table, widget), a line :::, then the text; it wraps until a line :::clear or the end. Better than :::row when the box is taller than the text beside it. Rows and asides nest (an aside in a column, a row in an aside); each ::: closes the innermost one.",
    'Sources: when an answer rests on web pages or documents, cite them inline right after the claim as [1](https://… "Page title"), numbered from 1 in order of first use and reusing a number for the same page. The chat turns each into a small numbered link and lists them under the reply as Sources. Ordinary [text](url) links stay links.',
  ].join("\n");
}

interface ShownLookup {
  /** The path as the reply wrote it. */
  raw: string;
  /** Where this chat keeps copies of what its replies showed. */
  dir: string;
  /** Saved replies' stored content, newest first. */
  saved(): string[];
  /** What the reply being written has so far. */
  live(): AgentItem[];
  /** True when the chat's agent runs on this computer. */
  local(): boolean;
}

/**
 * A file on this computer that a reply in this chat pointed at (MEDIA:/path, a picture, a sticker). The copy
 * kept with the reply when there is one; otherwise the file itself, and only for a chat with an agent that
 * runs here and only a path that agent wrote in this chat. A model's reply never opens a local file.
 */
export function findShownFile({ raw, dir, saved, live, local }: ShownLookup): { path: string; mime: string } {
  const none = () => new AgentError("that file isn't part of this chat", 404);
  const p = localPath(raw);
  const mime = p ? SHOW_MIME[extname(p).toLowerCase()] : undefined;
  if (!p || !mime) throw none();
  let matchedSaved = false;
  for (const content of saved()) {
    let parsed: AssistantContent;
    try {
      parsed = JSON.parse(content) as AssistantContent;
    } catch {
      continue;
    }
    const name = parsed.shown?.[raw];
    if (name && /^[\w.-]+$/.test(name) && existsSync(join(dir, name))) return { path: join(dir, name), mime };
    const texts = [
      ...(typeof parsed.text === "string" ? [parsed.text] : []),
      ...(Array.isArray(parsed.items) ? parsed.items.filter((i): i is { type: "text"; text: string } => i?.type === "text" && typeof i.text === "string").map((i) => i.text) : []),
    ];
    if (texts.some((t) => shownRefs(t).some((ref) => ref === raw || localPath(ref) === p))) matchedSaved = true;
  }
  if (!local()) throw none();
  const writing = live().some((i) => i.type === "text" && shownRefs(i.text).some((ref) => ref === raw || localPath(ref) === p));
  if (!writing && !matchedSaved) throw none();
  if (!existsSync(p) || !statSync(p).isFile()) throw new AgentError("that file isn't there anymore", 404);
  return { path: p, mime };
}
