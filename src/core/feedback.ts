// Reports the person writes and sends to the Etude team (POST /v1/feedback on sync.etude.study): a content or
// translation error on a card from a Market deck, an app bug, or an idea. Sent only when the person presses Send,
// whatever the telemetry switches say, and never to a self-hosted Sync server.
// What goes: kind, their message, an optional reply address, app version, platform, OS, interface language, the
// screen. For a card from a Market deck also the deck's slug and version, the item id, the card type, the side shown
// and the item's fields (public content). Cards from the person's own or imported decks never send their content.
import type { Etude } from "./engine.ts";
import { EtudeError } from "./errors.ts";
import { installedEntries } from "./market.ts";
import { stripHtml } from "./query.ts";
import { trafficHeaders } from "./traffic.ts";
import { TELEMETRY_SERVER, telemetryFor, version, type Platform } from "./telemetry.ts";

export const FEEDBACK_KINDS = ["content", "translation", "bug", "idea"] as const;
export type FeedbackKind = (typeof FEEDBACK_KINDS)[number];

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  contact?: string;
  /** The card the report is about; its content goes only when it comes from a Market deck. */
  cardId?: number;
  side?: "front" | "back";
  screen?: string;
  locale?: string;
}

export interface FeedbackCard {
  deckId: string;
  deckVersion: string;
  deck: string;
  item: string;
  type: string;
  side?: "front" | "back";
  fields: Record<string, string>;
}

export interface FeedbackPayload {
  kind: FeedbackKind;
  message: string;
  contact?: string;
  version: string;
  platform: Platform;
  os: string;
  locale?: string;
  screen?: string;
  card?: FeedbackCard;
}

type FetchLike = (url: string, init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal }) => Promise<{ status: number; json(): Promise<unknown> }>;

const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,180}\.[a-z]{2,24}$/i;
const MAX_FIELDS = 12;
const MAX_VALUE = 1000;

/** The Market entry (slug and version) a deck came from, or null for the person's own and imported decks. */
export function marketDeckFor(e: Etude, deckName: string): { slug: string; version: string } | null {
  const name = deckName.trim();
  if (!name) return null;
  for (const [key, rec] of Object.entries(installedEntries(e))) {
    if (rec.kind !== "deck" && rec.kind !== "course") continue;
    const slug = key.startsWith(`${rec.kind}/`) ? key.slice(rec.kind.length + 1) : key;
    if ((rec.ids ?? []).some((top) => name === top || name.startsWith(top + "::"))) return /^[a-z0-9][a-z0-9-]{0,63}$/.test(slug) ? { slug, version: rec.version ?? "" } : null;
  }
  return null;
}

const plain = (v: unknown): string => {
  const s = typeof v === "string" ? stripHtml(v) : typeof v === "number" || typeof v === "boolean" ? String(v) : JSON.stringify(v ?? null);
  const t = s.replace(/\s+\n/g, "\n").trim();
  return t.length > MAX_VALUE ? t.slice(0, MAX_VALUE - 1) + "…" : t;
};

function nodePlatform(): Platform {
  const p = typeof process !== "undefined" ? process.platform : "";
  return p === "darwin" ? "mac" : p === "win32" ? "win" : p === "linux" ? "linux" : "web";
}

/** The report exactly as it would be sent. */
export function buildFeedback(e: Etude, input: FeedbackInput): FeedbackPayload {
  if (!(FEEDBACK_KINDS as readonly string[]).includes(input.kind)) throw new EtudeError(`kind must be one of ${FEEDBACK_KINDS.join(", ")}`, 400);
  const message = String(input.message ?? "").trim();
  if (message.length < 3) throw new EtudeError("say what is wrong (at least 3 characters)", 400);
  if (message.length > 2000) throw new EtudeError("the message is longer than 2000 characters", 400);
  const contact = String(input.contact ?? "").trim();
  if (contact && !EMAIL_RE.test(contact)) throw new EtudeError("the reply address must be an email address", 400);
  const host = telemetryFor(e).host;
  const out: FeedbackPayload = { kind: input.kind, message, version: version(), platform: host?.platform ?? nodePlatform(), os: (host?.os ?? "").slice(0, 60) };
  if (contact) out.contact = contact;
  if (input.locale && /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})?$/.test(input.locale)) out.locale = input.locale;
  if (input.screen && /^[a-z0-9][a-z0-9_.:/-]{0,63}$/i.test(input.screen)) out.screen = input.screen.toLowerCase();
  if (input.cardId != null) {
    const row = e.db.get<{ item_id: string; type: string; deck: string; fields: string }>(
      "SELECT c.item_id, i.type, i.fields, d.name AS deck FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE c.id = ?",
      input.cardId,
    );
    if (!row) throw new EtudeError(`unknown card ${input.cardId}`, 404);
    const market = marketDeckFor(e, row.deck);
    if (market) {
      let raw: Record<string, unknown> = {};
      try {
        raw = JSON.parse(row.fields) ?? {};
      } catch {}
      const fields: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw)) {
        if (Object.keys(fields).length >= MAX_FIELDS) break;
        if (v == null || v === "") continue;
        fields[k.slice(0, 64)] = plain(v);
      }
      out.card = {
        deckId: market.slug,
        deckVersion: /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:[-+][\w.-]{1,20})?$/.test(market.version) ? market.version : "",
        deck: row.deck.slice(0, 200),
        item: /^[\w.:/-]{1,128}$/.test(row.item_id) ? row.item_id : "",
        type: /^[a-z0-9][a-z0-9_.:/-]{0,63}$/i.test(row.type) ? row.type : "",
        ...(input.side === "front" || input.side === "back" ? { side: input.side } : {}),
        fields,
      };
    } else if (input.kind === "content" || input.kind === "translation") {
      throw new EtudeError("content reports are for cards from Market decks; this card is from your own deck", 400);
    }
  }
  return out;
}

/** Sends the report; answers with the reference the server gave it. */
export async function sendFeedback(e: Etude, input: FeedbackInput, opts: { fetch?: FetchLike; server?: string } = {}): Promise<{ id: string; sent: FeedbackPayload }> {
  const payload = buildFeedback(e, input);
  const t = telemetryFor(e);
  const fetchImpl: FetchLike = opts.fetch ?? (t.host?.fetch as FetchLike | undefined) ?? ((url, init) => fetch(url, init));
  const base = (opts.server ?? t.host?.server ?? process.env.ETUDE_TELEMETRY_URL ?? TELEMETRY_SERVER).replace(/\/+$/, "");
  let res: { status: number; json(): Promise<unknown> };
  try {
    res = await fetchImpl(base + "/v1/feedback", { method: "POST", headers: { "content-type": "application/json", ...trafficHeaders(t.traffic) }, body: JSON.stringify(payload), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new EtudeError("couldn't reach Etude's server; check the connection and try again", 502);
  }
  const body = (await res.json().catch(() => ({}))) as { id?: unknown; error?: { message?: unknown } } | null;
  if (res.status === 429) throw new EtudeError("too many reports from this network; try again in an hour", 429);
  if (res.status !== 201 || typeof body?.id !== "string") throw new EtudeError(String(body?.error?.message ?? `Etude's server answered ${res.status}`), res.status >= 400 && res.status < 500 ? 400 : 502);
  return { id: body.id, sent: payload };
}
