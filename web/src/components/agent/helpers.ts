// Pure non-React helpers, storage keys, and types for Ask Etude (agent-panel and message-list):
// panel width clamping, model labels, tab persistence, elapsed formatting, undo summarization,
// live/saved item grouping, tool verbs/labels, route labels, and confirmation preview parsing.
import { DATA_EVENT, type Attachment, type Item, type Message, type ModelGroup, type ToolItem } from "@/lib/agent";
import { MINIMI_PROFILE_ID, type ProfileView } from "@/lib/agent-profiles";
import { api } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { appPath, navigate } from "@/lib/router";

export const OPEN_KEY = "etude.agent.open";
export const WIDTH_KEY = "etude.agent.width";
export const CONV_KEY = "etude.agent.conversation";
export const TABS_KEY = "etude.agent.tabs";
/** Who you last talked to: a new chat starts with them, and the corner keeps their body. */
export const WITH_KEY = "etude.agent.with";
export const AGENT_SHORTCUT = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘J" : "Ctrl+J";

export interface Live {
  turnId: string | null;
  user: Message | null;
  items: Item[];
  changed: boolean;
  error: string | null;
  /** The stream broke before the reply ended (the server went away): waiting to hear what became of it. */
  lost?: boolean;
  /** The chat the reply belongs to. */
  conv?: string;
  /** Another chat was opened while it ran: it goes on on the server, and this window stops showing it. */
  detached?: boolean;
}

export interface PanelTab {
  key: string;
  conv: string | null;
}

export interface TabMeta {
  title: string;
  profile: string;
  busy: boolean;
}

export const MAX_TABS = 12;
export const tabKey = () => Math.random().toString(36).slice(2, 9);

/** What the box says: "Ask Tutor", or "Ask Etude" for Minimi with Fun mode off. */
export const askName = (p: ProfileView, fun: boolean) => (p.id === MINIMI_PROFILE_ID && !fun ? "Etude" : p.name);

/** The side panel's width: at least 280px, and like the bar between two Notebook pages it can take up to 95%
 *  of the room it shares with the page (`room`: the window less the app's sidebar). */
export function panelWidth(w: number, room: number): number {
  return Math.round(Math.max(280, Math.min(w, Math.max(280, room * 0.95))));
}

export const fmtBytes = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);

/** The picker's display name for a model ref; a served model id is matched by its slug too. */
export function modelLabel(ref: string | null, groups: ModelGroup[], served?: string) {
  for (const g of groups) for (const m of g.models) if (m.ref === ref) return m.name;
  const slug = (ref ?? "").replace(/^[a-z]+:/, "") || served || "";
  for (const g of groups) for (const m of g.models) if (m.ref.replace(/^[a-z]+:/, "") === slug || (served && m.ref.endsWith(`:${served}`))) return m.name;
  return slug || "Default model";
}

/** Reloads what the page shows. A deck page whose deck was moved or deleted goes back to Decks instead of asking for it. */
export async function refreshPage(onChanged: (final: boolean) => void, final: boolean) {
  if (appPath() === "/deck") {
    const name = new URLSearchParams(location.search).get("name") ?? "";
    const decks = await api.decks().catch(() => null);
    if (decks && !decks.some((d) => d.name === name)) {
      navigate("/");
      return;
    }
  }
  onChanged(final);
}

/** The tabs as they were, with the chat the mini chat last had open among them. */
export function savedTabs(): { tabs: PanelTab[]; active: string } {
  let tabs: PanelTab[] = [];
  let active = "";
  try {
    const j = JSON.parse(localStorage.getItem(TABS_KEY) ?? "null");
    if (Array.isArray(j?.tabs)) tabs = j.tabs.filter((t: PanelTab) => t && typeof t.key === "string" && (t.conv === null || typeof t.conv === "string")).slice(0, MAX_TABS);
    if (typeof j?.active === "string") active = j.active;
  } catch {}
  const last = localStorage.getItem(CONV_KEY);
  if (last && tabs.find((t) => t.key === active)?.conv !== last) {
    const has = tabs.find((t) => t.conv === last);
    if (has) active = has.key;
    else {
      const blank = tabs.find((t) => t.key === active && !t.conv);
      if (blank) blank.conv = last;
      else {
        tabs.push({ key: tabKey(), conv: last });
        active = tabs[tabs.length - 1].key;
      }
    }
  }
  if (!tabs.length) tabs = [{ key: tabKey(), conv: null }];
  if (!tabs.some((t) => t.key === active)) active = tabs[tabs.length - 1].key;
  return { tabs, active };
}

export function formatElapsed(startedAt: number, now: number): string {
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  if (sec < 60) return `${sec}s`;
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${min}m ${String(rem).padStart(2, "0")}s`;
}

/** "created deck A", "created deck B", "created deck C" reads as "created 3 decks". */
export function undoSummary(changes: string[]): string {
  const merged: string[] = [];
  const groups = new Map<string, number>();
  for (const ch of changes) {
    const m = /^(created|deleted|moved|renamed|archived|installed) (deck|type) /.exec(ch);
    const key = m ? `${m[1]} ${m[2]}` : ch;
    if (!groups.has(key)) merged.push(key);
    groups.set(key, (groups.get(key) ?? 0) + 1);
  }
  const parts = merged.map((k) => {
    const n = groups.get(k)!;
    if (n === 1) return changes.find((ch) => ch === k || ch.startsWith(`${k} `))!;
    const [verb, noun] = k.split(" ");
    return `${verb} ${n} ${noun}s`;
  });
  return parts.length > 2 ? `${parts.slice(0, 2).join(", ")} and ${parts.length - 2} more` : parts.join(", ");
}

export type Block =
  | { kind: "thought"; text: string; ms: number; key: string; last: boolean }
  | { kind: "text"; text: string; key: string }
  | { kind: "tools"; tools: ToolItem[]; key: string }
  | { kind: "ui"; item: Extract<Item, { type: "ui" }>; key: string }
  | { kind: "confirm"; item: ToolItem; key: string }
  | { kind: "steer"; text: string; attachments?: Attachment[]; key: string };

/** Consecutive tool calls form one group; look-ups are left out; a waiting call stands on its own. */
export function blocks(items: Item[], live: boolean): Block[] {
  const out: Block[] = [];
  items.forEach((it, i) => {
    if (it.type === "text") {
      if (it.text.trim()) out.push({ kind: "text", text: it.text, key: `t${i}` });
      return;
    }
    if (it.type === "thought") {
      if (it.text.trim()) out.push({ kind: "thought", text: it.text, ms: it.ms, key: `h${i}`, last: i === items.length - 1 });
      return;
    }
    if (it.type === "ui") {
      if (it.action === "navigate" && it.path) out.push({ kind: "ui", item: it, key: `u${i}` });
      return;
    }
    if (it.type === "steer") {
      out.push({ kind: "steer", text: it.text, attachments: it.attachments, key: `s${i}` });
      return;
    }
    if (it.lookup) return;
    if (it.status === "waiting" && live) {
      out.push({ kind: "confirm", item: it, key: it.id });
      return;
    }
    const prev = out[out.length - 1];
    if (prev?.kind === "tools") prev.tools.push(it);
    else out.push({ kind: "tools", tools: [it], key: `g${it.id}` });
  });
  return out;
}

export function toolVerb(item: ToolItem, live = false) {
  if (item.tool === "plan") return "Planned";
  if (item.tool === "read_attachment") return live ? "Reading" : "Read";
  if (item.tool === "read_screen") return live || item.status === "running" ? "Reading" : item.status === "error" ? "Couldn't read" : "Read";
  if (item.tool === "screenshot") return live || item.status === "running" ? "Looking at" : item.status === "error" ? "Couldn't see" : "Looked at";
  if (item.status === "running") return "Running";
  if (item.status === "denied") return "Not run:";
  if (item.status === "error") return "Failed:";
  return "Ran";
}

export function toolLabel(item: ToolItem) {
  if (item.tool === "acp" || item.tool === "plan") return item.label + (item.chose ? ` · ${item.chose}` : "");
  if (item.tool === "etude_run") return item.label.replace(/^etude /, "").replace(/ --yes\b/, "").replace(/ -(?= |$)/g, "");
  if (item.tool === "read_attachment") return item.label.replace(/^read /, "");
  if (item.tool === "read_screen" || item.tool === "screenshot") return "your screen";
  return item.label.replace(/^help ?/, "") || "commands";
}

/** "Opened" + a readable name for an app path: the deck's own name, never the URL. */
export function pageLabel(path: string): { verb: string; name: string } {
  const u = new URL(path, location.origin);
  const deck = u.searchParams.get("name") ?? u.searchParams.get("deck");
  const leaf = (d: string) => d.split("::").pop() || d;
  if (u.pathname === "/deck" && deck) return { verb: "Opened", name: leaf(deck) };
  if ((u.pathname === "/study" || u.pathname === "/watch") && deck) return { verb: "Started practice:", name: leaf(deck) };
  if (u.pathname === "/browse") return { verb: "Opened", name: u.searchParams.get("q") ? `Browse: ${u.searchParams.get("q")}` : "Browse" };
  if (u.pathname.startsWith("/types/")) return { verb: "Opened card type", name: safeDecodeURIComponent(u.pathname.slice(7)) };
  const pages: Record<string, string> = { "/": "Decks", "/types": "Card types", "/market": "Market", "/stats": "Stats", "/settings": "Settings", "/study": "Practice" };
  return { verb: "Opened", name: pages[u.pathname] ?? "a page" };
}

/** The dry run's list of what goes, as names: `deleted` or `ids` arrays. Null when the preview isn't that shape. */
export function previewList(preview?: string): { label: string; names: string[] } | null {
  if (!preview) return null;
  try {
    const p = JSON.parse(preview);
    const names = Array.isArray(p.deleted) ? p.deleted : Array.isArray(p.ids) ? p.ids : typeof p.deleted === "string" ? [p.deleted] : null;
    if (!names?.length || !names.every((x: unknown) => typeof x === "string")) return null;
    return { label: Array.isArray(p.ids) ? "Items that go:" : "What goes:", names };
  } catch {
    return null;
  }
}

/** Split `text` around the first occurrence of `target` so the caller can highlight `target`. */
export function splitEmphasis(text: string, target?: string): [string, string, string] | null {
  const i = target ? text.indexOf(target) : -1;
  if (!target || i < 0) return null;
  return [text.slice(0, i), target, text.slice(i + target.length)];
}

export function openAiSettings() {
  navigate("/settings#ai");
}

/** Pages that keep their own state reload on `focus`; this also lets App remount the page after a turn. */
export function announceDataChange() {
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event(DATA_EVENT));
}
