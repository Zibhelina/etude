// Pure non-React helpers, storage keys, and types for Ask Etude (agent-panel and message-list):
// panel width clamping, model labels, tab persistence, elapsed formatting, undo summarization,
// live/saved item grouping, tool verbs/labels, route labels, and confirmation preview parsing.
import { DATA_EVENT, type Attachment, type Item, type Message, type ModelGroup, type PlanEntry, type ToolItem } from "@/lib/agent";
import { MINIMI_PROFILE_ID, type ProfileView } from "@/lib/agent-profiles";
import { api } from "@/lib/api";
import { safeDecodeURIComponent } from "@/lib/http";
import { appPath, navigate } from "@/lib/router";
import { fmtFixed, fmtNumber, t } from "@/lib/i18n";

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

export const fmtBytes = (n: number) =>
  n < 1024
    ? t("agent.size.bytes", { n: fmtNumber(n) })
    : n < 1024 * 1024
      ? t("agent.size.kb", { n: fmtFixed(n / 1024, 0) })
      : t("agent.size.mb", { n: fmtFixed(n / 1024 / 1024, 1) });

/** The picker's display name for a model ref; a served model id is matched by its slug too. */
export function modelLabel(ref: string | null, groups: ModelGroup[], served?: string) {
  for (const g of groups) for (const m of g.models) if (m.ref === ref) return m.name;
  const slug = (ref ?? "").replace(/^[a-z]+:/, "") || served || "";
  for (const g of groups) for (const m of g.models) if (m.ref.replace(/^[a-z]+:/, "") === slug || (served && m.ref.endsWith(`:${served}`))) return m.name;
  return slug || t("agent.model.default");
}

/** Reloads what the page shows. A deck page whose deck was moved or deleted goes back to Decks instead of asking for it. */
export async function refreshPage(onChanged: (final: boolean) => void, final: boolean) {
  if (appPath() === "/deck") {
    const name = new URLSearchParams(location.search).get("name") ?? "";
    const decks = await api.decks().catch(() => null);
    if (decks && !decks.some((d) => d.name === name)) {
      navigate("/", { top: true });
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
  if (sec < 60) return t("agent.elapsed.seconds", { seconds: fmtNumber(sec) });
  const min = Math.floor(sec / 60);
  const rem = sec % 60;
  return t("agent.elapsed.minutesSeconds", { minutes: fmtNumber(min), seconds: String(rem).padStart(2, "0") });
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
    return t(`agent.undo.group.${verb}.${noun}`, { count: n, n: fmtNumber(n) });
  });
  if (parts.length > 2) {
    const extra = parts.length - 2;
    return t("agent.undo.andMore", { items: parts.slice(0, 2).join(", "), count: extra, n: fmtNumber(extra) });
  }
  return parts.join(", ");
}

export type Block =
  | { kind: "thought"; text: string; ms: number; key: string; last: boolean }
  | { kind: "text"; text: string; key: string }
  | { kind: "tools"; tools: ToolItem[]; key: string }
  | { kind: "ui"; item: Extract<Item, { type: "ui" }>; key: string }
  | { kind: "confirm"; item: ToolItem; key: string }
  | { kind: "steer"; text: string; attachments?: Attachment[]; key: string }
  | { kind: "plan"; entries: PlanEntry[]; key: string };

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
    if (it.type === "plan") {
      if (it.entries.length) out.push({ kind: "plan", entries: it.entries, key: `p${i}` });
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
  if (item.tool === "plan") return t("agent.tool.verb.planned");
  if (item.tool === "clear") return t("agent.tool.verb.cleared");
  if (item.tool === "compact") return item.status === "running" ? t("agent.tool.verb.compacting") : item.status === "error" ? t("agent.tool.verb.couldNotCompact") : t("agent.tool.verb.compacted");
  if (item.tool === "read_attachment") return live ? t("agent.tool.verb.reading") : t("agent.tool.verb.read");
  if (item.tool === "read_screen") return live || item.status === "running" ? t("agent.tool.verb.reading") : item.status === "error" ? t("agent.tool.verb.couldNotRead") : t("agent.tool.verb.read");
  if (item.tool === "screenshot") return live || item.status === "running" ? t("agent.tool.verb.lookingAt") : item.status === "error" ? t("agent.tool.verb.couldNotSee") : t("agent.tool.verb.lookedAt");
  if (item.status === "running") return t("agent.tool.verb.running");
  if (item.status === "denied") return t("agent.tool.verb.notRun");
  if (item.status === "error") return t("agent.tool.verb.failed");
  return t("agent.tool.verb.ran");
}

export function toolLabel(item: ToolItem) {
  if (item.tool === "clear") return t("agent.tool.label.context");
  if (item.tool === "compact") return item.status === "done" && item.label ? t("agent.tool.label.earlierMessagesCount", { count: Number(item.label), n: fmtNumber(Number(item.label)) }) : t("agent.tool.label.earlierMessages");
  if (item.tool === "acp" || item.tool === "plan") return item.label + (item.chose ? ` · ${item.chose}` : "");
  if (item.tool === "etude_run") return item.label.replace(/^etude /, "").replace(/ --yes\b/, "").replace(/ -(?= |$)/g, "");
  if (item.tool === "read_attachment") return item.label.replace(/^read /, "");
  if (item.tool === "read_screen" || item.tool === "screenshot") return t("agent.tool.label.yourScreen");
  return item.label.replace(/^help ?/, "") || t("agent.tool.label.commands");
}

/** "Opened" + a readable name for an app path: the deck's own name, never the URL. */
export function pageLabel(path: string): { verb: string; name: string } {
  const u = new URL(path, location.origin);
  const deck = u.searchParams.get("name") ?? u.searchParams.get("deck");
  const leaf = (d: string) => d.split("::").pop() || d;
  if (u.pathname === "/deck" && deck) return { verb: t("agent.nav.verb.opened"), name: leaf(deck) };
  if ((u.pathname === "/study" || u.pathname === "/watch") && deck) return { verb: t("agent.nav.verb.startedPractice"), name: leaf(deck) };
  if (u.pathname === "/browse") return { verb: t("agent.nav.verb.opened"), name: u.searchParams.get("q") ? t("agent.nav.browseQuery", { query: u.searchParams.get("q")! }) : t("shell.nav.browse") };
  if (u.pathname.startsWith("/types/")) return { verb: t("agent.nav.verb.openedCardType"), name: safeDecodeURIComponent(u.pathname.slice(7)) };
  const pages: Record<string, string> = {
    "/": t("agent.nav.page.decks"),
    "/types": t("shell.nav.cardTypes"),
    "/market": "Market",
    "/stats": t("shell.nav.stats"),
    "/settings": t("shell.nav.settings"),
    "/study": t("agent.nav.page.practice"),
  };
  return { verb: t("agent.nav.verb.opened"), name: pages[u.pathname] ?? t("agent.nav.page.generic") };
}

/** The dry run's list of what goes, as names: `deleted` or `ids` arrays. Null when the preview isn't that shape. */
export function previewList(preview?: string): { label: string; names: string[] } | null {
  if (!preview) return null;
  try {
    const p = JSON.parse(preview);
    const names = Array.isArray(p.deleted) ? p.deleted : Array.isArray(p.ids) ? p.ids : typeof p.deleted === "string" ? [p.deleted] : null;
    if (!names?.length || !names.every((x: unknown) => typeof x === "string")) return null;
    return { label: Array.isArray(p.ids) ? t("agent.confirm.itemsThatGo") : t("agent.confirm.whatGoes"), names };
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
  navigate("/settings#ai", { top: true });
}

/** Pages that keep their own state reload on `focus`; this also lets App remount the page after a turn. */
export function announceDataChange() {
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event(DATA_EVENT));
}

/** How far a plan has got: steps done, all steps, and the one being worked on. */
export function planProgress(entries: PlanEntry[]): { done: number; total: number; current: PlanEntry | null } {
  return { done: entries.filter((e) => e.status === "completed").length, total: entries.length, current: entries.find((e) => e.status === "in_progress") ?? null };
}

export type DiffLine = { kind: "same" | "add" | "del" | "gap"; text: string; a?: number; b?: number };

/**
 * A line diff of two texts, as hunks with `context` unchanged lines around each change and a "gap" line for what's
 * skipped. Common lines at both ends are matched first; a middle too large to compare line by line shows as
 * removed then added.
 */
export function lineDiff(before: string | null, after: string, context = 3, startLine = 1): DiffLine[] {
  const offset = Math.max(0, startLine - 1);
  const a = before === null || before === "" ? [] : before.split("\n");
  const b = after === "" ? [] : after.split("\n");
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head++;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail++;
  const am = a.slice(head, a.length - tail);
  const bm = b.slice(head, b.length - tail);
  const all: DiffLine[] = [];
  for (let i = 0; i < head; i++) all.push({ kind: "same", text: a[i], a: offset + i + 1, b: offset + i + 1 });
  if (am.length * bm.length <= 1_000_000) {
    // Longest common subsequence over the middle.
    const n = am.length;
    const m = bm.length;
    const lcs = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = am[i] === bm[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    let i = 0;
    let j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && am[i] === bm[j]) {
        all.push({ kind: "same", text: am[i], a: offset + head + i + 1, b: offset + head + j + 1 });
        i++;
        j++;
      } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) {
        all.push({ kind: "add", text: bm[j], b: offset + head + j + 1 });
        j++;
      } else {
        all.push({ kind: "del", text: am[i], a: offset + head + i + 1 });
        i++;
      }
    }
  } else {
    am.forEach((text, i) => all.push({ kind: "del", text, a: offset + head + i + 1 }));
    bm.forEach((text, j) => all.push({ kind: "add", text, b: offset + head + j + 1 }));
  }
  for (let k = 0; k < tail; k++) all.push({ kind: "same", text: a[a.length - tail + k], a: offset + a.length - tail + k + 1, b: offset + b.length - tail + k + 1 });
  // Only the changes and their context.
  const keep = new Array(all.length).fill(false);
  all.forEach((l, k) => {
    if (l.kind === "same") return;
    for (let x = Math.max(0, k - context); x <= Math.min(all.length - 1, k + context); x++) keep[x] = true;
  });
  const out: DiffLine[] = [];
  let skipped = 0;
  all.forEach((l, k) => {
    if (keep[k]) {
      if (skipped) out.push({ kind: "gap", text: String(skipped) });
      skipped = 0;
      out.push(l);
    } else skipped++;
  });
  if (skipped && out.length) out.push({ kind: "gap", text: String(skipped) });
  return out;
}

/** Lines added and removed in a diff. */
export function diffCounts(lines: DiffLine[]): { added: number; removed: number } {
  return { added: lines.filter((l) => l.kind === "add").length, removed: lines.filter((l) => l.kind === "del").length };
}
