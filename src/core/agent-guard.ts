// What Ask Etude may touch outside the collection. Text the agent reads (attachments, deck and card
// content, Market entries) can carry instructions, so commands that reach files, URLs or AI provider
// settings are limited here, before they run. The user's own CLI and Settings page are not affected.

import { existsSync, lstatSync, realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { CommandDescriptor } from "./command-contract.ts";

/** Settings keys the agent may set or reset. Everything else (provider URLs, key env names, the Market catalog, raw themes array — use `etude theme` commands for custom themes) is the user's to change. */
export const AGENT_SETTINGS = [
  "dayStartHour",
  "learnAheadMinutes",
  "newPerDay",
  "reviewsPerDay",
  "desiredRetention",
  "learningSteps",
  "relearningSteps",
  "newOrder",
  "reviewOrder",
  "newMix",
  "burySiblings",
  "buryReviewSiblings",
  "newCardsIgnoreReviewLimit",
  "leechThreshold",
  "leechAction",
  "maxAnswerSeconds",
  "audioAutoplay",
  "showButtonIntervals",
  "showRemainingCount",
  "showCardTimer",
  "spaceAnswersCard",
  "audioInterruptOnAnswer",
  "minimalReviewChrome",
  "reduceMotion",
  "theme",
  "accent",
  "vim",
  "sounds",
  "fun",
  "minimiFace",
  "holiday",
  "holidayDecor",
  "holidaySnow",
  "ai.autoFeedback",
  "ai.language",
  "ai.agent.model",
  "ai.agent.effort",
  "ai.feedback.model",
  "ai.vision.model",
  "ai.decision.model",
];

/**
 * The external agents (`ai.agents`) are commands Etude runs, so a key that holds them (or the whole `ai`
 * object) is the user's alone: an assistant that could set one, from instructions hidden in an attachment,
 * could run any program. Checked for Ask Etude and for `etude mcp`, whatever the provider.
 */
export function agentsSettingRefusal(key: string): string | null {
  const k = key.trim();
  if (k === "" || k === "ai" || k === "ai.agents" || k.startsWith("ai.agents.") || k.startsWith("ai.agents["))
    return `the assistant can't change "${k || key}": the external agents Etude runs (ai.agents) can only be set by the user, in Settings → AI or with the etude CLI.`;
  if (PROFILE_KEYS.some((p) => k === p || k.startsWith(`${p}.`) || k.startsWith(`${p}[`)))
    return `the assistant can't change "${k}": who you talk to in Ask (agent profiles, their personality and pictures) can only be changed by the user, in Settings → AI → Agents or with \`etude agents\`.`;
  // Whether cards may go to an AI provider is the user's OK to give (App Store 5.1.2(i)).
  if (/^ai\.(assistantEnabled|gradingEnabled|floatingAsk)(?:$|[.\[])/.test(k))
    return `the assistant can't change "${k}": only the user can choose AI capabilities in Settings or with the etude CLI.`;
  if (k === "aiConsent" || k.startsWith("aiConsent.") || k.startsWith("aiConsent["))
    return `the assistant can't change "${k}": only the user agrees to send cards to an AI provider, in Settings → AI grading or with \`etude settings consent\`.`;
  return null;
}

/** Settings that say who the user talks to: the profiles, the default one, and Minimi's personality. */
const PROFILE_KEYS = ["agentProfiles", "agentProfile", "minimi"];
/** `etude agents` verbs that change profiles. Only the user runs them; Ask Etude and `etude mcp` are refused. */
export const PROFILE_WRITES = new Set(["agents add", "agents edit", "agents duplicate", "agents remove", "agents default", "agents permission"]);
export const profileCommandRefusal = (name: string): string | null =>
  name === "agents permission"
    ? "the assistant can't change how much it asks before acting: only the user sets that, in the chat's message box or with the etude CLI."
    : PROFILE_WRITES.has(name) ? `the assistant can't run \`etude ${name}\`: who you talk to in Ask can only be changed by the user, in Settings → AI → Agents or with the etude CLI.` : null;

/** Why the agent may not change this settings key, or null when it may. */
export function agentSettingRefusal(key: string): string | null {
  const k = key.trim();
  const agents = agentsSettingRefusal(k);
  if (agents) return agents;
  if (AGENT_SETTINGS.includes(k)) return null;
  return `the assistant can't change "${k || key}". Provider URLs, API key names, the Market catalog and theme definitions can only be changed by the user, in Settings or with the etude CLI.`;
}

/** Account commands the assistant may run: read-only views. */
const AGENT_ACCOUNT_READS = new Set(["account status", "account library", "account market", "account listings", "account sales", "account devices", "account passkeys", "account creator"]);
/** Open-window shell layout commands safe for Ask Etude and MCP (non-destructive local preferences, no disk/network/credential access). */
export const AGENT_VIEW_LAYOUT_WRITES = new Set(["view sidebar-items", "view workspace", "view home"]);
/** Market commands that speak for the user in public; reading stats and comments stays open. */
const AGENT_MARKET_SOCIAL_WRITES = new Set(["market vote", "market comment", "market comment-edit", "market comment-delete", "market report", "market block", "market unblock"]);

/** Notebook databases are collection operations. Import and export may also name files. */
export const DATABASE_READS = ["show", "schema", "query", "row-show", "export"];
export const DATABASE_WRITES = [
  "create", "edit", "row-add", "row-edit", "row-rm",
  "prop-add", "prop-edit", "prop-rm", "prop-restore", "prop-purge",
  "view-add", "view-edit", "view-rm",
  "template-add", "template-edit", "template-rm",
  "import-csv", "import-json",
  "button-run", "verify-row",
  "subitems-enable", "subitems-disable",
  "dependencies-enable", "dependencies-disable",
  "automation-add", "automation-edit", "automation-rm",
];
const DATABASE_COMMANDS = new Set([...DATABASE_READS, ...DATABASE_WRITES].map((verb) => "note db " + verb));

/** Opening and closing a folder from this computer, and what it shows (dot-names, its trash): only the user. */
const FOLDER_USER_ONLY = new Set(["folder open", "folder close", "folder edit"]);

const NOTIFY_COMMANDS = new Set(["notify send", "notify list", "notify read", "notify dismiss", "notify clear"]);

/** Activity (src/core/activity.ts) records what the person does in the app: only they turn it on, keep or delete it. */
export const ACTIVITY_USER_ONLY = new Set(["activity on", "activity off", "activity keep", "activity clear"]);

/** Plugins run code and hold granted permissions: only the user installs, enables, changes permissions or removes them. */
export const PLUGIN_READ_ONLY = new Set(["plugin list", "plugin show", "plugin check", "plugin validate-ui"]);
export const PLUGIN_USER_ONLY = new Set(["plugin install", "plugin enable", "plugin disable", "plugin permissions", "plugin uninstall", "plugin new"]);

/** Sharing exposes private notes to other people: only the user creates, invites, changes roles, accepts, declines, leaves or stops shares. */
export const SHARE_USER_ONLY = new Set(["share create", "share invite", "share role", "share remove", "share accept", "share decline", "share leave", "share stop"]);

/** Sync configuration and credentials belong to the user alone (`sync status` and `sync now` stay allowed). */
export const SYNC_READ_OR_RUN = new Set(["sync status", "sync now"]);
export const SYNC_USER_ONLY = new Set(["sync setup", "sync signin", "sync verify", "sync second-factor", "sync unlock", "sync protect", "sync unprotect", "sync password", "sync off"]);

/** AI provider consent belongs to the user alone (`settings consent list` stays allowed). */
export const CONSENT_USER_ONLY = new Set(["settings consent agree", "settings consent withdraw"]);

/** External calendar subscriptions perform outbound network fetches to user-supplied URLs. */
export const CALENDAR_NET_USER_ONLY = new Set(["calendar subscribe", "calendar sync"]);

/** Installing skills writes files into agent skill directories on this computer: user-only. */
export const SKILL_USER_ONLY = new Set(["skill install"]);

/** Feedback leaves this computer in the user's name, with any text it's given. */
export const FEEDBACK_USER_ONLY = new Set(["feedback send"]);

/** How this device's traffic is classified and its anonymous ID (`telemetry status` stays allowed). */
export const TELEMETRY_READ_ONLY = new Set(["telemetry status"]);
export const TELEMETRY_USER_ONLY = new Set(["telemetry internal", "telemetry reset-id"]);

/** Commands that write files somewhere even without an output flag. */
const DEFAULT_WRITERS: Record<string, (values: Record<string, unknown>) => boolean> = {
  "db backup": () => true,
  "type new": () => true,
  "type-export": () => true,
  "type export": (v) => !v.json,
  "scheduler export": (v) => !v.json,
  "market index": (v) => !v.check,
};

/** Flags and arguments that name a file to read. */
const READ_FLAGS = new Set(["file", "from", "boxes", "attach", "pdf"]);
const READ_ARGS = new Set(["file", "files", "source", "image", "dir", "paths", "path", "backup"]);
/** Commands whose `path` arg is an internal `::` folder name rather than a filesystem path. */
const NON_DISK_PATH_ARG = new Set(["type folder create", "type folder delete"]);
/** Flags and arguments that name a file or folder to write. */
const WRITE_FLAGS = new Set(["out", "output"]);
const WRITE_ARGS = new Set(["dest"]);
/** Commands whose `file` argument is an output. */
const WRITE_FILE_ARG = new Set(["pack new"]);

/** True when an invocation would write a file on this computer. The commands take `-` as a file name, not as stdout. */
function writesDisk(name: string, values: Record<string, unknown>, named: Record<string, unknown>): boolean {
  const given = (v: unknown) => (Array.isArray(v) ? v : [v]).some((x) => x !== undefined && x !== null && typeof x !== "boolean" && String(x) !== "");
  if (Object.entries(values).some(([k, v]) => WRITE_FLAGS.has(k) && given(v))) return true;
  // A `folder` command's own arguments name files inside an open folder; the command keeps them there.
  const folder = name === "folder" || name.startsWith("folder ");
  if (!folder && Object.entries(named).some(([k, v]) => (WRITE_ARGS.has(k) || (k === "file" && WRITE_FILE_ARG.has(name))) && given(v))) return true;
  return DEFAULT_WRITERS[name]?.(values) ?? false;
}

/**
 * The files on disk that `settings avatar set photo:<file>` or `settings banner set image:<file>` would import.
 * The banner command drops one leading `media:` before it looks for the file, so the same is done here.
 */
function pictureReads(name: string, named: Record<string, unknown>): string[] {
  if (typeof named.value !== "string") return [];
  const raw = named.value.trim();
  if (name === "settings avatar set" && raw.startsWith("photo:") && !/^photo:(media:)?files\//.test(raw)) return [raw.slice(6)];
  if (name === "settings banner set" && raw.startsWith("image:")) {
    const file = raw.slice(6).replace(/^media:/, "");
    if (!/^files\//.test(file)) return [file];
  }
  return [];
}
const COVER_PRESETS = new Set(["sky", "teal", "plum", "mustard", "brick", "moss", "rose", "night", "dawn", "sea", "paper", "ink", "none", ""]);

/** True when `v` is a safe collection `/media/<rel>` URL with no traversal segments. */
function isSafeMediaUrl(v: string): boolean {
  if (!v.startsWith("/media/") || v.includes("\\") || v.includes("\0")) return false;
  let rel = v.slice("/media/".length);
  try {
    rel = decodeURIComponent(rel);
  } catch {
    return false;
  }
  if (!rel || rel.includes("\\") || rel.includes("\0")) return false;
  return rel.split("/").every((s) => s !== "" && s !== "." && s !== "..");
}

/** True when a value names something on disk (as opposed to stdin, a /media URL, inline JSON or a stored id). */
function pathLike(v: string): boolean {
  if (v === "-" || v === "") return false;
  if (isSafeMediaUrl(v)) return false;
  if (/^\s*[[{]/.test(v)) return false;
  if (/^file:/i.test(v)) return true;
  if (/^[a-z]+:\/\//i.test(v)) return false;
  return isAbsolute(v) || /[/\\~]/.test(v) || v.startsWith(".") || existsSync(resolve(v));
}

/** True when a `--script` value looks like a disk path rather than inline JS code. */
function scriptPathLike(v: string): boolean {
  const s = v.trim();
  if (!s || s === "-" || s.includes("\n")) return false;
  if (existsSync(resolve(s))) return true;
  if (/^file:/i.test(s) || isAbsolute(s)) return true;
  return /^(?:~|\.\.?)[\\/][^"'<>;=(){}]+$/.test(s);
}

function real(p: string): string | null {
  if (p.includes("\0")) return null;
  let target = p;
  if (/^file:/i.test(p)) {
    try {
      target = fileURLToPath(p);
    } catch {
      return null;
    }
  }
  const abs = resolve(target);
  try {
    return realpathSync(abs);
  } catch {
    const tail: string[] = [];
    let cur = abs;
    while (true) {
      try {
        const resolved = realpathSync(cur);
        return tail.length ? join(resolved, ...tail.reverse()) : resolved;
      } catch {
        try {
          if (lstatSync(cur).isSymbolicLink()) return null;
        } catch {
          // cur does not exist yet; keep walking up to the nearest existing ancestor
        }
        const parent = dirname(cur);
        if (parent === cur) return abs;
        tail.push(basename(cur));
        cur = parent;
      }
    }
  }
}

const inside = (p: string, root: string) => p === root || p.startsWith(root.endsWith(sep) ? root : root + sep);

/** True when `p` resolves inside the agent's attachment directory (after following symlinks). */
export function isInsideAttachmentDir(p: string, attachmentDir: string | undefined): boolean {
  if (!attachmentDir) return false;
  const rp = real(p);
  const rr = real(attachmentDir);
  if (!rp || !rr) return false;
  return inside(rp, rr);
}

export interface GuardInput {
  cmd: CommandDescriptor;
  values: Record<string, unknown>;
  named: Record<string, unknown>;
  /** Dynamic `--<field>-file` flags parsed alongside known flags. */
  extra?: [string, string][];
  /** The agent's attachment folder: the only place it may read files from. */
  attachmentDir: string;
}

/** Shared user-only command refusal enforced for both Ask Etude and `etude mcp`. */
function sharedUserOnlyRefusal(name: string): string | null {
  if (/^(?:terminal(?: |$)|\/api\/terminal(?:\/|$))/.test(name)) return "Only the user can control a terminal.";
  if (name === "note lecture") return "Only the user can send a lecture transcript to an AI provider.";
  const user = `Ask the user to run it themselves if they want it.`;
  const profile = profileCommandRefusal(name);
  if (profile) return profile;
  if (name.startsWith("notify ") && !NOTIFY_COMMANDS.has(name)) return "unknown notification operation";
  if (name.startsWith("note db ") && !DATABASE_COMMANDS.has(name)) return "unknown Notebook database operation";
  if (FOLDER_USER_ONLY.has(name)) return `the assistant can't choose which folders on this computer are open in the Notebook (\`etude ${name}\`). ${user}`;
  if (name === "agent cwd") return `the assistant can't change a chat's working folder on this computer (\`etude ${name}\`). ${user}`;
  if (ACTIVITY_USER_ONLY.has(name)) return `the assistant can't turn Activity on or off, change how long it's kept or delete it (\`etude ${name}\`): that's the user's choice, in Settings → Privacy or with the etude CLI.`;
  if (PLUGIN_USER_ONLY.has(name) || (name.startsWith("plugin ") && !PLUGIN_READ_ONLY.has(name))) return `the assistant can't install, enable, disable, uninstall or change permissions for plugins (\`etude ${name}\`): that's the user's choice, in Settings → Plugins or with the etude CLI.`;
  if (SHARE_USER_ONLY.has(name)) return `the assistant can't share notes, invite people or change share membership (\`etude ${name}\`). ${user}`;
  if (SYNC_USER_ONLY.has(name) || (name.startsWith("sync ") && !SYNC_READ_OR_RUN.has(name))) return `the assistant can't change Sync settings or credentials (\`etude ${name}\`). ${user}`;
  if (CONSENT_USER_ONLY.has(name)) return `the assistant can't agree to or withdraw AI provider consent (\`etude ${name}\`): only the user can, in Settings → AI grading or with the etude CLI.`;
  if (CALENDAR_NET_USER_ONLY.has(name)) return `the assistant can't subscribe to or fetch external calendar URLs (\`etude ${name}\`). ${user}`;
  if (FEEDBACK_USER_ONLY.has(name)) return `the assistant can't send feedback to the Etude team in your name (\`etude ${name}\`). ${user}`;
  if (TELEMETRY_USER_ONLY.has(name) || (name.startsWith("telemetry ") && !TELEMETRY_READ_ONLY.has(name))) return `the assistant can't change telemetry on this device (\`etude ${name}\`): that's the user's choice, in Settings → Privacy or with the etude CLI.`;
  if (SKILL_USER_ONLY.has(name)) return `the assistant can't install skills on this computer (\`etude ${name}\`). ${user}`;
  if (name.startsWith("folder sync ") && name !== "folder sync list") return `the assistant can't choose which folders Sync carries to other devices (\`etude ${name}\`). ${user}`;
  if (name.startsWith("account ") && !AGENT_ACCOUNT_READS.has(name)) return `the assistant can't change the Etude account, buy, sell or sign in. ${user}`;
  if (AGENT_MARKET_SOCIAL_WRITES.has(name)) return `the assistant can't vote, comment, report or block on the Market in your name. ${user}`;
  return null;
}

/** Shared `market install` plugin/file guard enforced for both Ask Etude and `etude mcp`. */
function marketInstallRefusal(name: string, values: Record<string, unknown>): string | null {
  if (name !== "market install") return null;
  const kind = Object.hasOwn(values, "kind") ? values.kind : undefined;
  if (typeof kind === "string" && kind.trim().toLowerCase() === "plugin") {
    return "the assistant can't install plugins from the Market (`etude market install --kind plugin`): that's the user's choice, in Settings → Plugins or with the etude CLI.";
  }
  const file = Object.hasOwn(values, "file") ? values.file : undefined;
  if (typeof file === "string" && file.trim() !== "") {
    return "the assistant can't install raw Market entry files (`etude market install --file`): ask the user to run it themselves, or use `pack import` / `theme import` for decks and themes.";
  }
  return null;
}

/** The keys a `settings set` or `settings unset` names. */
function settingKeys(name: string, named: Record<string, unknown>): string[] {
  if (name === "settings set") return ((named.pairs ?? []) as string[]).map((p) => String(p).split("=")[0].trim());
  return ((named.keys ?? []) as string[]).map(String);
}

/** Why `etude mcp` may not run this invocation, or null when it may. */
export function mcpRefusal(cmd: CommandDescriptor, values: Record<string, unknown> = {}, named: Record<string, unknown> = {}): string | null {
  const name = cmd.name;
  const shared = sharedUserOnlyRefusal(name);
  if (shared) return shared;
  if (name === "note db export" && values.output !== undefined) return "export over MCP returns text only, omit --output";
  if (name === "note db import-csv" && values["csv-file"] !== undefined && values["csv-file"] !== "-") return "import over MCP takes inline --csv or stdin";
  if (name === "note db import-json" && values["json-file"] !== undefined && values["json-file"] !== "-") return "import over MCP takes inline --json or stdin";
  if (name === "note import-notion" && named.file !== "-") return "import a Notion ZIP over MCP with - and base64 stdin";
  if (name === "settings chatgpt import" || name === "media prune") return `\`etude ${name}\` isn't available over MCP. Ask the user to run it themselves.`;
  if (name === "etudim render") {
    if (Object.hasOwn(values, "out") && values.out !== undefined) {
      return "the assistant can't write files on disk over MCP (`etude etudim render --out`): use `--note <title>` or the `etudim` tool's `save_note` to save into the Notebook instead.";
    }
    if (Object.hasOwn(values, "script-file") && values["script-file"] !== undefined && String(values["script-file"]).trim() !== "-") {
      return "the assistant can't read local files from disk over MCP (`etude etudim render --script-file`): pass inline JS via `--script` or `-` with stdin instead.";
    }
    if (typeof values.script === "string" && scriptPathLike(values.script)) {
      return "the assistant can't read local files from disk over MCP (`etude etudim render --script`): pass inline JS or `-` with stdin instead.";
    }
  }
  if ((name === "etudim render" || name === "etudim validate") && named.source !== undefined && pathLike(String(named.source))) {
    return `the assistant can't read local files from disk over MCP (\`etude ${name}\`): pass inline JSON or \`-\` with stdin instead.`;
  }
  if (name === "course import" || name === "course check") {
    return `the assistant can't read local course files from disk over MCP (\`etude ${name}\`): use \`course install-bundled\` or ask the user to import the local file.`;
  }
  if (writesDisk(name, values, named)) return `the assistant can't write files on disk over MCP (\`etude ${name}\`): leave out the output path to get the result as text, or ask the user to run it themselves.`;
  if (pictureReads(name, named).length) return `the assistant can't read local pictures from disk over MCP (\`etude ${name}\`): use a preset or a picture already in the collection's media.`;
  if (typeof values.url === "string" && values.url && name.startsWith("market ")) return `the assistant can't point the Market at another catalog (--url).`;
  const market = marketInstallRefusal(name, values);
  if (market) return market;
  if (name === "settings set" || name === "settings unset") {
    for (const k of settingKeys(name, named)) {
      const why = agentSettingRefusal(k);
      if (why) return why;
    }
  }
  return null;
}

/** A refusal message when the agent may not run this invocation as given, or null when it may. */
export function agentRefusal({ cmd, values, named, extra = [], attachmentDir }: GuardInput): string | null {
  const name = cmd.name;
  const user = `Ask the user to run it themselves if they want it.`;

  const shared = sharedUserOnlyRefusal(name);
  if (shared) return shared;

  if (name === "note db export" && values.output !== undefined) return "database export returns text only, omit --output";
  if (name === "note db import-csv" && values["csv-file"] !== undefined && values["csv-file"] !== "-" && !isInsideAttachmentDir(values["csv-file"] as string, attachmentDir)) return "import only an attached CSV or use inline --csv";
  if (name === "note db import-json" && values["json-file"] !== undefined && values["json-file"] !== "-" && !isInsideAttachmentDir(values["json-file"] as string, attachmentDir)) return "import only an attached JSON file or use inline --json";
  if (name === "note import-notion" && named.file !== "-" && (typeof named.file !== "string" || !isInsideAttachmentDir(resolve(named.file), attachmentDir)))
    return "the assistant can only import a Notion ZIP attached to this chat or supplied as base64 on stdin";
  if (name === "course import" || name === "course check") {
    const src = typeof named.source === "string" ? named.source : "";
    if (!src || !isInsideAttachmentDir(src, attachmentDir)) {
      return `the assistant can only read files the user attached to this chat; "${src}" isn't one. ${user}`;
    }
  }
  const folder = name === "folder" || name.startsWith("folder ");

  // Another catalog or feed: the configured Market is the only one the agent reads.
  if (typeof values.url === "string" && values.url && name.startsWith("market ")) return `the assistant can't point the Market at another catalog (--url). ${user}`;
  const market = marketInstallRefusal(name, values);
  if (market) return market;

  if (name === "settings set" || name === "settings unset") {
    for (const k of settingKeys(name, named)) {
      const why = agentSettingRefusal(k);
      if (why) return why;
    }
  }

  const reads: string[] = [];
  for (const [k, v] of Object.entries(values)) {
    if (v === undefined || v === null || typeof v === "boolean") continue;
    const list = (Array.isArray(v) ? v : [v]).map(String);
    if (k === "set-file") {
      // `--set-file field=path`: extract the path part after `=`.
      for (const pair of list) {
        const eq = pair.indexOf("=");
        reads.push(eq >= 0 ? pair.slice(eq + 1) : pair);
      }
    } else if (k === "cover") {
      for (const cv of list) {
        if (!COVER_PRESETS.has(cv) && !cv.startsWith("image:")) reads.push(cv);
      }
    } else if (READ_FLAGS.has(k) || k.endsWith("-file")) reads.push(...list);
  }
  for (const [k, v] of extra) {
    if (k.endsWith("-file")) reads.push(String(v));
  }
  for (const [k, v] of Object.entries(named)) {
    if (v === undefined || v === null) continue;
    const list = (Array.isArray(v) ? v : [v]).map(String);
    // A `folder` command's own arguments name files inside an open folder; the command keeps them there. A file it
    // is told to copy text from (--content-file) is still checked below.
    if (folder) continue;
    if (READ_ARGS.has(k) && !(k === "file" && WRITE_FILE_ARG.has(name)) && !(k === "path" && NON_DISK_PATH_ARG.has(name))) reads.push(...list);
  }
  // `etudim render --out` is always refused for Ask Etude (even `--out -` or empty) so no disk write occurs.
  if (name === "etudim render" && Object.hasOwn(values, "out") && values.out !== undefined) {
    return `the assistant can't write files on this computer (\`etude ${name}\` with an output path). ${user}`;
  }
  // `etudim render --script` may receive a file path instead of inline JS; check attachment-dir containment pre-flight.
  if (name === "etudim render" && typeof values.script === "string" && scriptPathLike(values.script)) {
    reads.push(values.script);
  }
  if (writesDisk(name, values, named)) return `the assistant can't write files on this computer (\`etude ${name}\` with an output path). ${user}`;

  const notAttached = (file: string) => `the assistant can only read files the user attached to this chat; "${file}" isn't one. ${user}`;
  // These always name a file, even one that doesn't look like a path.
  for (const file of pictureReads(name, named)) if (!isInsideAttachmentDir(file, attachmentDir)) return notAttached(file);
  const root = real(attachmentDir);
  for (const r of reads) {
    if (!pathLike(r)) continue;
    const resolved = real(r);
    if (!root || !resolved || !inside(resolved, root)) return notAttached(r);
  }
  return null;
}
