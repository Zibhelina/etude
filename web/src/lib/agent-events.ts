// Lightweight Ask Etude event/storage bridge so App, Home, Library, DeckFinder, and Onboarding
// never eagerly pull the full agent-panel + CodeMirror + KaTeX bundle on startup.
import { DATA_EVENT } from "@/lib/agent";
import { panelSide, type DockedChat } from "@/lib/agent-dock";

export const OPEN_KEY = "etude.agent.open";
export const WIDTH_KEY = "etude.agent.width";
export const SIDE_KEY = "etude.agent.side";
export type AgentPanelSide = "right" | "left";
export const CONV_KEY = "etude.agent.conversation";
export const TABS_KEY = "etude.agent.tabs";
/** Who you last talked to: a new chat starts with them, and the corner keeps their body. */
export const WITH_KEY = "etude.agent.with";
export const AGENT_SHORTCUT = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘J" : "Ctrl+J";

export const MAX_TABS = 12;
export const tabKey = () => Math.random().toString(36).slice(2, 9);

export interface PanelTab {
  key: string;
  conv: string | null;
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

/** Pages that keep their own state reload on `focus`; this also lets App remount the page after a turn. */
export function announceDataChange() {
  window.dispatchEvent(new Event("focus"));
  window.dispatchEvent(new Event(DATA_EVENT));
}

// Other screens can hand Ask Etude a request (e.g. "make a card type that..."): it opens a new conversation and sends it.
export const ASK_EVENT = "etude:ask";
// Home and starter actions open Ask and prefill the composer (or focus a conversation) without ever auto-sending.
export const ASK_PREFILL_EVENT = "etude:ask-prefill";
export const TAB_PREFILL_EVENT = "etude:tab-prefill";
export const OPEN_EVENT = "etude:agent-open";

export interface PendingAskPrefill {
  text: string;
  convId?: string | null;
}

let asked: string | null = null;
let askedPrefill: PendingAskPrefill | null = null;

export function peekAsked(): string | null {
  return asked;
}

export function takeAsked(): string | null {
  const v = asked;
  asked = null;
  return v;
}

export function clearAsked(): void {
  asked = null;
}

export function peekAskedPrefill(): PendingAskPrefill | null {
  return askedPrefill;
}

export function takeAskedPrefill(): PendingAskPrefill | null {
  const v = askedPrefill;
  askedPrefill = null;
  return v;
}

export function clearAskedPrefill(): void {
  askedPrefill = null;
}

export function askEtude(text: string) {
  asked = text;
  window.dispatchEvent(new Event(ASK_EVENT));
}

export function prefillAskEtude(text: string, opts?: { convId?: string | null }) {
  askedPrefill = { text, convId: opts?.convId ?? null };
  window.dispatchEvent(new Event(ASK_PREFILL_EVENT));
}

/** A chat that was open in the Notebook goes back to the side panel as a tab; the panel opens if it was closed. */
export function chatToPanel(chat: DockedChat, targetPath?: string) {
  const p = panelSide();
  if (p) return p.take(chat);
  const s = savedTabs();
  const tabs = s.tabs.filter((t) => t.conv && t.conv !== chat.conv).slice(0, MAX_TABS - 1);
  localStorage.setItem(TABS_KEY, JSON.stringify({ tabs: [...tabs, chat], active: chat.key }));
  if (chat.conv) localStorage.setItem(CONV_KEY, chat.conv);
  else localStorage.removeItem(CONV_KEY);
  window.dispatchEvent(new CustomEvent(OPEN_EVENT, { detail: targetPath ? { path: targetPath } : undefined }));
}
