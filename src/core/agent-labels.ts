// Pure display, formatting, sanitization, and confirmation/undo label helpers for the in-app agent.
import type { AcpPermissionRequest } from "./acp.ts";
import type { LlmMessage } from "./agent-llm.ts";
import type { ScreenView } from "./agent-types.ts";
import type { Etude } from "./engine.ts";

export const OUTPUT_LIMIT = 6000;
const VIEW_LINES = 24;
const VIEW_LINE_CHARS = 400;
const SELECTION_CHARS = 2000;

/** Kinds of step an external agent may ask about that don't count as dangerous: looking, and editing files. */
const ACP_SAFE_KINDS = new Set(["read", "search", "fetch", "think", "edit", "move", "switch_mode"]);
/** Files worth a question even when edits go through: keys, secrets, a repository's insides. */
const SENSITIVE_PATH = /(^|[\\/])(\.git|\.ssh|\.gnupg|\.aws)([\\/]|$)|(^|[\\/])(\.env(\.[\w.-]+)?|id_rsa|id_ed25519|credentials(\.json)?|\.netrc)$/i;

/** A view from the app, cut to size: it goes into the prompt on every turn. */
export function cleanView(v: unknown): ScreenView | undefined {
  if (!v || typeof v !== "object") return undefined;
  const o = v as Record<string, unknown>;
  const out: ScreenView = {};
  if (typeof o.path === "string") out.path = o.path.slice(0, 500);
  if (Array.isArray(o.lines)) out.lines = o.lines.filter((l) => typeof l === "string" && l.trim()).slice(0, VIEW_LINES).map((l) => (l as string).replace(/\s+/g, " ").trim().slice(0, VIEW_LINE_CHARS));
  if (typeof o.selection === "string" && o.selection.trim()) out.selection = o.selection.trim().slice(0, SELECTION_CHARS);
  return out;
}

function quote(a: string) {
  return /^[\w@%+=:,./-]+$/.test(a) ? a : `"${a.replace(/(["\\$`])/g, "\\$1")}"`;
}

export const commandLine = (argv: string[]) => ["etude", ...argv.map(quote)].join(" ");

export function truncate(s: string, n = OUTPUT_LIMIT) {
  return s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters cut)` : s;
}

/** The words a permission request carries: its text content, else its title. */
export function permissionText(req: AcpPermissionRequest): string {
  const parts = ((req.toolCall?.content ?? []) as ({ type?: string; text?: unknown; content?: { text?: unknown } } | null)[]).map((c) => (c?.type === "content" ? c.content?.text : c?.text)).filter((t): t is string => typeof t === "string" && !!t.trim());
  return (parts.join("\n\n") || String(req.toolCall?.title ?? "")).trim();
}

/** True when an external agent's request is for something that could do harm: a command, a delete, an unknown step, or an edit to a sensitive file. */
export function acpDangerous(toolCall: AcpPermissionRequest["toolCall"] | undefined): boolean {
  const kind = String(toolCall?.kind ?? "");
  if (!ACP_SAFE_KINDS.has(kind)) return true;
  const tc = (toolCall ?? {}) as { rawInput?: unknown; locations?: unknown; content?: unknown };
  const raw = (tc.rawInput && typeof tc.rawInput === "object" ? tc.rawInput : {}) as Record<string, unknown>;
  const pathOf = (x: { path?: unknown } | null) => x?.path;
  const paths: string[] = [
    ...(Array.isArray(tc.locations) ? tc.locations.map(pathOf) : []),
    ...(Array.isArray(tc.content) ? tc.content.map(pathOf) : []),
    raw.path,
    raw.file_path,
    raw.destination,
  ].filter((x): x is string => typeof x === "string");
  return paths.some((x) => SENSITIVE_PATH.test(x));
}

/** How words sent mid-reply reach a model that Etude runs itself. */
export const steerNote = (words: string[]) => `(The user sent this while you were working. It has the same weight as their request: adjust what you're doing.)${words.length ? `\n${words.join("\n")}` : ""}`;

export function splitArgs(s: string): string[] {
  const out: string[] = [];
  const re = /"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) out.push(m[1] !== undefined ? m[1].replace(/\\(.)/g, "$1") : (m[2] ?? m[3]));
  return out;
}

/** The chat so far as text for an agent that starts a new session in it: the newest messages, up to about 60k characters. */
/** The user and assistant messages as text, oldest first: the newest ones, up to about `max` characters. */
export function transcriptLines(earlier: LlmMessage[], who: string, max = 60_000): string[] {
  const lines: string[] = [];
  let size = 0;
  for (let i = earlier.length - 1; i >= 0; i--) {
    const m = earlier[i];
    if ((m.role !== "user" && m.role !== "assistant") || typeof m.content !== "string" || !m.content.trim()) continue;
    const line = `${m.role === "user" ? "User" : who}: ${m.content.trim()}`;
    if (size + line.length > max && lines.length) break;
    lines.unshift(line.length > max ? line.slice(0, max) + " …" : line);
    size += line.length;
  }
  return lines;
}

export function formatTranscript(earlier: LlmMessage[], who: string): string {
  const lines = transcriptLines(earlier, who);
  if (!lines.length) return "";
  return `<earlier-in-this-chat>\nThis chat already has messages from before this session (with you as ${who}, possibly in another harness or model). Here they are, oldest first, so you can continue from them:\n\n${lines.join("\n\n")}\n</earlier-in-this-chat>`;
}

/** What a side chat's brain hears with its first message: why it's there, and the main chat as it was. */
export function sideNote(origin: { title: string; context?: string }): string {
  return `<side-chat>\nThe user opened this chat with /btw from their main chat${origin.title ? ` ("${origin.title}")` : ""} to ask something on the side. The main chat goes on by itself; nothing said here reaches it. Answer from the main chat's context below, short and direct. Don't take over or continue the main chat's task, and don't change the collection or any files unless the user asks for it here.\n\n${origin.context || "(The main chat had no messages yet.)"}\n</side-chat>`;
}

// ------------------------------------------------------------ plain words

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const positional = (argv: string[], words: number, i = 0) => argv.slice(words).filter((a) => !a.startsWith("-"))[i];
export const lastPart = (deck: string) => deck.split("::").pop() ?? deck;
const short = (s: string, n = 40) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** Items, cards and reviews in a set of items (`where` filters `items i`). */
function itemCounts(e: Etude, where: string, ...params: (string | number)[]) {
  const ids = (e.db.all(`SELECT i.id FROM items i WHERE ${where}`, ...params) as { id: string }[]).map((r) => r.id);
  if (!ids.length) return { items: 0, cards: 0, reviews: 0 };
  const ph = ids.map(() => "?").join(",");
  const cards = (e.db.get(`SELECT COUNT(*) AS n FROM cards WHERE item_id IN (${ph})`, ...ids) as { n: number }).n;
  const reviews = (e.db.get(`SELECT COUNT(*) AS n FROM reviews r JOIN cards c ON c.id = r.card_id WHERE c.item_id IN (${ph})`, ...ids) as { n: number }).n;
  return { items: ids.length, cards, reviews };
}

/** The consequence of a destructive command in plain words, and a name for its button. */
export function consequence(e: Etude, name: string, argv: string[], preview: unknown, failure: string | null): { summary: string; action: string; target?: string } {
  const dry = preview as { deleted?: unknown; ids?: unknown; moved?: unknown; cards?: unknown; reviews?: unknown } | null | undefined;
  const words = name.split(" ").length;
  const arg = positional(argv, words) ?? "";
  try {
    if (failure) {
      let msg = failure;
      try {
        msg = JSON.parse(failure).error ?? failure;
      } catch {}
      return { summary: `This will fail: ${String(msg).replace(/^error:\s*/i, "")}`, action: "Run anyway" };
    }
    switch (name) {
      case "deck delete": {
        const deleted: string[] = Array.isArray(dry?.deleted) ? dry.deleted : [arg];
        const deck = deleted[0] ?? arg;
        const like = deck.replace(/[\\%_]/g, "\\$&") + "::%";
        const c = itemCounts(e, "i.deck_id IN (SELECT id FROM decks WHERE name = ? OR name LIKE ? ESCAPE '\\')", deck, like);
        const subs = Math.max(0, deleted.length - 1);
        return { summary: `Deletes deck ${deck}: ${plural(c.cards, "card")}, ${plural(subs, "subdeck")}, ${plural(c.reviews, "review")}.`, action: "Delete deck", target: deck };
      }
      case "item delete": {
        const ids: string[] = Array.isArray(dry?.ids) ? dry.ids : [];
        if (!ids.length) return { summary: "Deletes nothing: no item matches.", action: "Delete items" };
        const c = itemCounts(e, `i.id IN (${ids.map(() => "?").join(",")})`, ...ids);
        return {
          summary: `Deletes ${plural(ids.length, "item")} for good, with ${plural(c.cards, "card")} and ${plural(c.reviews, "review")} of history.`,
          action: ids.length === 1 ? "Delete item" : `Delete ${ids.length} items`,
        };
      }
      case "theme delete": {
        const t = e.listThemes().find((x) => x.id === arg);
        return { summary: `Deletes the custom theme ${t?.name ?? arg}${t?.selected ? ". It's in use, so the app goes back to System" : ""}.`, action: "Delete theme", target: t?.name ?? arg };
      }
      case "type delete": {
        let n = arg;
        try {
          n = e.type(arg).name;
        } catch {}
        if (argv.includes("--items")) {
          const u = e.typeUsage(arg);
          if (u.items)
            return {
              summary: `Deletes the card type ${n} and its ${plural(u.items, "item")}${u.archived ? ` (${u.archived} archived)` : ""}, with ${plural(u.cards, "card")} and ${plural(u.reviews, "review")} of history.`,
              action: "Delete type and items",
              target: n,
            };
        }
        return { summary: `Deletes the card type ${n}. No items use it.`, action: "Delete type", target: n };
      }
      case "type reset":
        return { summary: `Puts the built-in type ${arg} back to the shipped version; your edits to it are lost.`, action: "Reset type" };
      case "type folder delete": {
        const moved = Array.isArray(dry?.moved) ? dry.moved.length : 0;
        return { summary: `Deletes the folder ${arg}${moved ? `; its ${plural(moved, "type")} move up a level` : ""}. Types aren't deleted.`, action: "Delete folder" };
      }
      case "preset delete":
        return { summary: `Deletes the preset ${arg}. No deck uses it.`, action: "Delete preset" };
      case "scheduler delete":
        return { summary: `Deletes the scheduler ${arg}. No deck or preset uses it.`, action: "Delete scheduler" };
      case "scheduler reset":
        return { summary: `Puts the built-in scheduler ${arg} back to the shipped version; your edits to it are lost.`, action: "Reset scheduler" };
      case "card prune": {
        const n = Number(dry?.cards ?? 0);
        if (!n) return { summary: "Deletes nothing: no card is on a face its type no longer makes.", action: "Delete cards" };
        return { summary: `Deletes ${plural(n, "card")} on faces their types no longer make, with ${plural(Number(dry?.reviews ?? 0), "review")} of history.`, action: n === 1 ? "Delete card" : `Delete ${n} cards` };
      }
    }
  } catch {}
  const verb = name.split(" ").pop() ?? "run";
  return { summary: `Runs etude ${name}${arg ? ` on ${arg}` : ""}.`, action: verb[0].toUpperCase() + verb.slice(1) };
}

/** A few words on what a successful write changed, for "Undo: …". */
export function changeLabel(name: string, argv: string[], result: unknown, stdin = ""): string | null {
  const out = result as { entry?: { kind?: string; name?: string }; count?: number } | null | undefined;
  const words = name.split(" ").length;
  const a0 = positional(argv, words, 0) ?? "";
  const flag = (f: string) => {
    const i = argv.indexOf(`--${f}`);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  switch (name) {
    case "theme set":
    case "theme create":
    case "theme edit":
    case "theme import":
      return "theme change";
    case "market install": {
      const kind = out?.entry?.kind;
      const n = short(out?.entry?.name ?? a0);
      return kind === "theme" ? "theme change" : kind === "deck" ? `installed deck ${n}` : kind === "type" ? `installed type ${n}` : `installed ${n}`;
    }
    case "deck create":
      return `created deck ${short(lastPart(a0))}`;
    case "deck rename":
      return `renamed ${short(lastPart(a0))}`;
    case "deck move":
      return `moved ${short(lastPart(a0))}`;
    case "deck delete":
      return `deleted deck ${short(lastPart(a0))}`;
    case "deck archive":
      return `archived ${short(lastPart(a0))}`;
    case "deck unarchive":
      return `unarchived ${short(lastPart(a0))}`;
    case "pack import":
    case "anki import": {
      const reports: ({ items?: { created?: number; updated?: number } } | null)[] = Array.isArray(result) ? result : result ? [result] : [];
      const created = reports.reduce((n, r) => n + (r?.items?.created ?? 0), 0);
      const updated = reports.reduce((n, r) => n + (r?.items?.updated ?? 0), 0);
      const deck = packDeck(stdin);
      if (deck && created && !updated) return `added ${plural(created, "card")} to ${short(lastPart(deck))}`;
      if (created && !updated) return `created ${plural(created, "card")}`;
      if (updated && !created) return `updated ${plural(updated, "card")}`;
      return created || updated ? `added ${created}, updated ${updated} cards` : "imported a pack";
    }
    case "item add":
      return `added a card${flag("deck") ? ` to ${short(lastPart(flag("deck")!))}` : ""}`;
    case "item edit":
      return `edited a card`;
    case "item move":
      return `moved ${plural(out?.count ?? 0, "item")}`;
    case "item delete":
      return `deleted ${plural(out?.count ?? 0, "item")}`;
    case "item tag":
      return `tagged ${plural(out?.count ?? 0, "item")}`;
    case "item untag":
      return `untagged ${plural(out?.count ?? 0, "item")}`;
    case "tag rename":
      return `renamed tag ${short(a0, 24)}`;
    case "media add":
      return "added media";
  }
  const [g, v] = name.split(" ");
  return v ? `${v} ${g}` : name;
}

/** The deck a pack's items go to: the one deck, or the deepest deck they share. Empty when none. */
export function packDeck(stdin: string): string {
  try {
    const pack = (stdin ? JSON.parse(stdin) : null) as { items?: ({ deck?: unknown } | null)[] } | null;
    const names: string[] = [...new Set<string>((pack?.items ?? []).map((i) => String(i?.deck ?? "")).filter(Boolean))];
    if (names.length === 1) return names[0];
    if (!names.length) return "";
    const parts = names.map((n) => n.split("::"));
    const common: string[] = [];
    for (let k = 0; parts.every((p) => p[k] !== undefined && p[k] === parts[0][k]); k++) common.push(parts[0][k]);
    return common.join("::");
  } catch {
    return "";
  }
}
