import { DEFAULT_SETTINGS, type Etude, type Settings } from "../../core/engine.ts";
import { agentFor } from "../../core/agent.ts";
import { chatGptStatus, chatGptLogout, listChatGptModels, openInBrowser, beginChatGptLogin, readChatGptHostId, importChatGptCredentials, ChatGptError } from "../../core/chatgpt.ts";
import { chatProviderKeyEnv } from "../../core/ai.ts";
import { agentSettingRefusal } from "../../core/agent-guard.ts";
import { EnvKeyError, setEnvKey } from "../../core/env-file.ts";
import { AVATAR_CHARACTERS, AVATAR_EMOJI_BG } from "../../core/avatar.ts";
import { BANNER_PRESETS } from "../../core/banner.ts";
import { command, group, CliError } from "../registry.ts";
import { deepDelete, deepGet, deepSet, looseValue, splitPair } from "../input.ts";

group({ name: "settings", summary: "App settings: AI providers and models, day start, learn-ahead, default daily limits, ChatGPT sign-in", defaultVerb: "get" });

/** Settings with the API key status (never the keys themselves). Redacts external agent env values for Ask/MCP. */
function view(e: any, redactAgentEnv = false) {
  const s: Settings = e.settings();
  const envs = [s.ai.decision?.apiKeyEnv, chatProviderKeyEnv(s.ai.feedback), chatProviderKeyEnv(s.ai.vision)].filter(Boolean) as string[];
  const ai = redactAgentEnv && Array.isArray((s.ai as any)?.agents)
    ? {
        ...s.ai,
        agents: (s.ai as any).agents.map((a: any) =>
          a?.env && typeof a.env === "object" ? { ...a, env: Object.fromEntries(Object.keys(a.env).map((k) => [k, "[redacted]"])) } : a,
        ),
      }
    : s.ai;
  return { ...s, ai, keyStatus: Object.fromEntries(envs.map((k) => [k, !!process.env[k]])), dbPath: e.path, mediaDir: e.mediaDir };
}

command({
  name: "settings get",
  summary: "Current settings, or one dotted key. Key values are never printed: only whether each key's env var is set.",
  args: [{ name: "key", description: "Dotted key, e.g. ai.feedback.model." }],
  flags: [{ name: "defaults", type: "boolean", description: "Show the built-in defaults instead." }],
  examples: ["etude settings", "etude settings get ai.feedback.model"],
  run(ctx) {
    const s = ctx.flags.defaults ? ctx.e.settingsDefaults() : view(ctx.e, !!(ctx.agent || ctx.mcp));
    if (!ctx.args.key) return s;
    const v = deepGet(s, ctx.args.key);
    if (v === undefined) throw new CliError(`no setting "${ctx.args.key}"`, "not_found");
    return { key: ctx.args.key, value: v };
  },
});

command({
  name: "settings set",
  summary: "Change settings with dotted key=value pairs (JSON values when they parse).",
  description:
    "Examples of keys: dayStartHour, learnAheadMinutes, newPerDay (default new cards per day for decks without their own limit; whole number, 0 or more), reviewsPerDay (default maximum reviews per day for decks without their own limit; whole number, 0 or more), desiredRetention (default FSRS target retention, 0.5–1), learningSteps (default learning steps, e.g. \"1m 10m\" or '[\"1m\",\"10m\"]'), relearningSteps (default relearning steps, e.g. \"10m\"), newOrder (added|added-desc|random|deck), reviewOrder (due|retrievability|retrievability-desc|random), newMix (mix|first|last), burySiblings (true|false), buryReviewSiblings (true|false), newCardsIgnoreReviewLimit (true|false), leechThreshold (whole number, 0 disables), leechAction (tag|suspend), maxAnswerSeconds (whole number, 0 uncapped), audioAutoplay (true|false), showButtonIntervals (true|false), showRemainingCount (true|false), showCardTimer (true|false), spaceAnswersCard (true|false), audioInterruptOnAnswer (true|false), minimalReviewChrome (true|false), reduceMotion (system|on|off), ai.assistantEnabled, ai.gradingEnabled and ai.floatingAsk (independent true|false switches; off on new collections, changing them preserves providers), ai.autoFeedback (ai-graded|wrong-or-partial|always|never), ai.language, ai.decision (null disables the decision model), ai.decision.model, ai.feedback.model, ai.feedback.url, ai.feedback.apiKeyEnv, ai.vision, onboarding.level (simple|standard|tinker), onboarding.done, fun (true shows Minimi, the mascot; false keeps the plain ε), minimi (Minimi's personality in your words, the same text as his profile's in `etude agents`; empty keeps his usual one), agentProfiles and agentProfile (who you talk to in Ask and the default one; easier with `etude agents`), minimiFace (the face he wears: deadpan, wink, proud, smug, hi, wand, close, curious, reading, sleepy, shocked or thinking), accent (the app's accent over any theme: green, teal, blue, violet, pink, red, orange, amber, graphite, a #rrggbb color, or null for the theme's own), avatar (your picture: {kind:\"char\",id}, {kind:\"emoji\",e,bg}, {kind:\"photo\",media}, or null for your initial; see `etude settings avatar`), banner (the cover behind your picture: a preset id like sky or night, image:files/<sha>.<ext>[:y], or null to match your picture; see `etude settings banner`), name (your name in the app, up to 40 characters; empty uses the account's), vim (true turns on Vim keys in Notes' file editor), sounds (false silences the pop when you tick a to-do and the chime when a list is done), holiday (auto puts Minimi in his Christmas outfit with the extras from Nov 15 to Jan 6; on or off forces it), holidayDecor (none, few for a garland and a holly sprig on today's session, or cozy for a warm glow too), holidaySnow (true lets a few slow flakes fall outside the study screen), ai.agents (the external agents Ask Etude can use over ACP: a JSON list of { id, name, command, args, env?, cwd? }; only you can set it, never the assistant or `etude mcp`). API keys themselves live in the environment or $ETUDE_HOME/.env (see `etude settings key set`), never in settings.",
  args: [{ name: "pairs", description: "key=value pairs.", required: true, variadic: true }],
  writes: true,
  dryRun: true,
  examples: ["etude settings set dayStartHour=4", "etude settings set ai.assistantEnabled=true ai.floatingAsk=true ai.gradingEnabled=false", "etude settings set newPerDay=30 reviewsPerDay=250 desiredRetention=0.88", "etude settings set showCardTimer=true minimalReviewChrome=true reduceMotion=on", "etude settings set leechThreshold=6 leechAction=suspend maxAnswerSeconds=90", "etude settings set ai.feedback.model=deepseek/deepseek-v4.1-flash-1017", "etude settings set ai.decision=null", "etude settings set accent=blue", "etude settings set banner=night", `etude settings set 'ai.agents=[{"id":"mine","name":"Mine","command":"my-agent","args":["--acp"]}]'`],
  output: "{ changed: { key: { from, to } }, settings }",
  run(ctx) {
    const e = ctx.e;
    const cur = e.settings() as any;
    const next = structuredClone(cur);
    const changed: Record<string, { from: unknown; to: unknown }> = {};
    for (const p of ctx.args.pairs) {
      const [k, raw] = splitPair(p, "key=value");
      const refused = ctx.agent || ctx.mcp ? agentSettingRefusal(k) : null;
      if (refused) throw new CliError(refused, "validation");
      if (/apiKey$|secret|token/i.test(k) && !/Env$/.test(k)) throw new CliError(`refusing to store a secret in settings; put it in the environment or ${ctx.home}/.env and set ${k}Env instead`, "validation");
      const top = k.split(".")[0];
      if (!Object.hasOwn(cur, top)) throw new CliError(`unknown setting "${top}" (settings: ${Object.keys(cur).join(", ")})`, "validation");
      const rawVal = looseValue(raw);
      const v = (k === "learningSteps" || k === "relearningSteps") && typeof rawVal === "string" ? rawVal.split(/[\s,]+/).filter(Boolean) : rawVal;
      const parent = k.split(".").slice(0, -1).join(".");
      if (parent && deepGet(next, parent) === null) {
        // Re-enabling a provider that was null: start from its default.
        const def = deepGet(DEFAULT_SETTINGS, parent);
        if (def && typeof def === "object") deepSet(next, parent, structuredClone(def));
      }
      changed[k] = { from: deepGet(cur, k) ?? null, to: v };
      deepSet(next, k, v);
    }
    const saved = e.updateSettings({ ...next, ai: next.ai });
    return { changed, settings: saved };
  },
});

command({
  name: "settings unset",
  summary: "Reset dotted keys to their defaults.",
  args: [{ name: "keys", description: "Dotted keys.", required: true, variadic: true }],
  writes: true,
  dryRun: true,
  examples: ["etude settings unset ai.feedback.model dayStartHour"],
  run(ctx) {
    const e = ctx.e;
    const next = structuredClone(e.settings()) as any;
    for (const k of ctx.args.keys) {
      const refused = ctx.agent || ctx.mcp ? agentSettingRefusal(k) : null;
      if (refused) throw new CliError(refused, "validation");
      const def = deepGet(e.settingsDefaults(), k);
      if (def === undefined) {
        if (!deepDelete(next, k)) throw new CliError(`no setting "${k}"`, "not_found");
      } else deepSet(next, k, structuredClone(def));
    }
    return { reset: ctx.args.keys, settings: e.updateSettings(next) };
  },
});

// --------------------------------------------------------- your picture

command({
  name: "settings avatar get",
  summary: "Your picture, and the characters you can pick from.",
  description: "The picture shows next to your name in the sidebar and Settings. null means the first letter of your name.",
  examples: ["etude settings avatar get"],
  output: "{ avatar, characters: [{ id, name }] }",
  run: (ctx) => ({ avatar: ctx.e.settings().avatar, characters: AVATAR_CHARACTERS }),
});

command({
  name: "settings avatar set",
  summary: "Pick your picture: a character, an emoji on a colour, a photo, or your initial.",
  description:
    `The value is a character id (see \`etude settings avatar get\`), \`emoji:<emoji>\` (with --bg, default ${AVATAR_EMOJI_BG}), \`photo:<file>\` (a local image, copied into the collection's media so Sync carries it; the app crops photos to a 256 px circle, the CLI keeps the file as it is) or \`initial\`.`,
  args: [{ name: "value", description: "fox, emoji:🦊, photo:~/me.webp or initial.", required: true }],
  flags: [{ name: "bg", type: "string", description: "The emoji's background, #rrggbb.", placeholder: "COLOR" }],
  writes: true,
  dryRun: true,
  examples: ["etude settings avatar set fox", "etude settings avatar set emoji:🦊 --bg '#24726e'", "etude settings avatar set photo:./me.webp", "etude settings avatar set initial"],
  output: "{ from, to }",
  run(ctx) {
    const e = ctx.e;
    const from = e.settings().avatar;
    const raw = String(ctx.args.value).trim();
    let value: unknown = raw;
    if (raw.startsWith("emoji:")) value = { kind: "emoji", e: raw.slice(6), bg: ctx.flags.bg ?? AVATAR_EMOJI_BG };
    else if (raw.startsWith("photo:") && !/^photo:(media:)?files\//.test(raw)) {
      const m = e.importMedia(raw.slice(6), { dryRun: ctx.dry });
      if (m.kind !== "image") throw new CliError("a photo must be an image file", "validation");
      value = { kind: "photo", media: m.file };
    }
    const to = e.updateSettings({ avatar: value as any }).avatar;
    return { from, to };
  },
});

// --------------------------------------------------------- your banner

command({
  name: "settings banner get",
  summary: "Your banner (the cover behind your picture) and the colours and patterns it can be. null matches your picture.",
  examples: ["etude settings banner get"],
  output: "{ banner, presets: [{ id, bg, pattern }] }",
  run: (ctx) => ({ banner: ctx.e.settings().banner, presets: BANNER_PRESETS.map(({ id, bg, pattern }) => ({ id, bg, pattern })) }),
});

command({
  name: "settings banner set",
  summary: "Set your banner: a preset, an image of your own, or match (follow your picture).",
  description:
    "The value is a preset id (see `etude settings banner get`), `image:<file>` (a local image, copied into the collection's media so Sync carries it; --y sets where it sits, 0 top to 100 bottom, default 50) or `match`. The app downscales uploaded images to 1600 px wide; the CLI keeps the file as it is.",
  args: [{ name: "value", description: "Preset id, image:<file> or match.", required: true }],
  flags: [{ name: "y", type: "string", description: "For an image: vertical position, 0 (top) to 100 (bottom)." }],
  writes: true,
  dryRun: true,
  examples: ["etude settings banner set night", "etude settings banner set image:./cover.jpg --y 30", "etude settings banner set match"],
  output: "{ from, to }",
  run(ctx) {
    const e = ctx.e;
    const from = e.settings().banner;
    const raw = String(ctx.args.value).trim();
    let value: unknown = raw;
    const y = ctx.flags.y === undefined ? undefined : Number(ctx.flags.y);
    if (raw.startsWith("image:")) {
      let media = raw.slice(6).replace(/^media:/, "");
      if (!/^files\//.test(media)) {
        const m = e.importMedia(media, { dryRun: ctx.dry });
        if (m.kind !== "image") throw new CliError("a banner image must be an image file", "validation");
        media = m.file;
      }
      value = { kind: "image", media, y: y ?? 50 };
    }
    const to = e.updateSettings({ banner: value as any }).banner;
    return { from, to };
  },
});

command({
  name: "settings test-ai",
  summary: "Grade a fixed sample answer with the configured providers, to check keys and models. Costs a fraction of a cent.",
  output: "{ verdict?, verdictError?, feedback?, feedbackError? }",
  run: (ctx) => ctx.e.testAi(),
});

command({
  name: "settings onboarding",
  summary: "Read legacy setup status for older clients.",
  description:
    "The current app opens the workspace directly. For compatibility, show reports whether legacy setup would appear (not done and no decks); reading this status with existing decks marks it done. The stored level is simple, standard or tinker. These fields never grant consent or select a workspace layout.",
  examples: ["etude settings onboarding", "etude settings set onboarding.level=tinker", "etude settings set onboarding.done=false"],
  output: "{ done, level, show, decks }",
  run: (ctx) => ctx.e.onboardingStatus(),
});

// --------------------------------------------------------- your OK for AI providers

const PROVIDER_ARG = { name: "provider", description: "chatgpt, or the provider's host: openrouter.ai, api.openai.com…", required: true };
/** Grading's providers and Ask's (its default profile), each with what it's for. */
const consentView = (e: Etude) => e.aiConsentStatus([agentFor(e).askProvider()]);

command({
  name: "settings consent list",
  summary: "Who AI grading and Ask send to with the current settings, and whether you agreed to each. Only the iPhone app asks.",
  description:
    "The consent is only asked for in the iPhone app: there, nothing goes to a provider until the person agrees to it, once per provider and for everything Etude sends it: grading, feedback, the AI test and AI card edits (cards and answers), and Ask (messages, and what the assistant reads in Etude). Everywhere else, the CLI included, grading and Ask send as before whatever this says (`required` is false), and these commands only edit the setting. `for` says what uses each provider (grading, assistant: Ask's default profile), and `ready` whether it can send now (its key is set, or ChatGPT is signed in). The iPhone app asks during first-run setup, and once at launch for a provider that's ready but not agreed to. A model on this machine (127.0.0.1, localhost) never needs an OK. The agreements stay on this device; Sync doesn't carry them.",
  examples: ["etude settings consent list"],
  output: "{ required, providers: [{ id, name, for: (grading|assistant)[], ready, agreed: date|null }], agreed: { [provider]: date } }",
  run: (ctx) => consentView(ctx.e),
});

command({
  name: "settings consent agree",
  summary: "Agree to send to an AI provider: cards and answers for grading, messages for Ask. Only the iPhone app asks for it.",
  description: "It matters where the iPhone app opens this collection; elsewhere grading and Ask don't wait for it. Only you can give it: Ask Etude and `etude mcp` are refused.",
  args: [PROVIDER_ARG],
  writes: true,
  examples: ["etude settings consent agree openrouter.ai", "etude settings consent agree chatgpt"],
  output: "{ required, providers: [{ id, name, for, ready, agreed }], agreed }",
  run(ctx) {
    if (ctx.agent || ctx.mcp) throw new CliError("the assistant can't agree to send your cards to an AI provider: only the user can, in Settings → AI grading or with the etude CLI.", "validation");
    ctx.e.agreeToAi(ctx.args.provider);
    return consentView(ctx.e);
  },
});

command({
  name: "settings consent withdraw",
  summary: "Take back your OK for an AI provider: in the iPhone app nothing more goes to it until you agree again.",
  args: [PROVIDER_ARG],
  writes: true,
  examples: ["etude settings consent withdraw openrouter.ai"],
  output: "{ required, providers: [{ id, name, for, ready, agreed }], agreed }",
  run(ctx) {
    if (ctx.agent || ctx.mcp) throw new CliError("the assistant can't withdraw your AI provider consent: only the user can, in Settings → AI grading or with the etude CLI.", "validation");
    ctx.e.withdrawAiConsent(ctx.args.provider);
    return consentView(ctx.e);
  },
});

// --------------------------------------------------------- API keys

command({
  name: "settings key set",
  summary: "Save one API key to $ETUDE_HOME/.env (owner-only), read from stdin so it never appears in the shell history.",
  description:
    "The name is the environment variable the settings point at (ai.feedback.apiKeyEnv, ai.decision.apiKeyEnv), e.g. OPENROUTER_API_KEY or OPENAI_API_KEY. Other lines in the file are kept. A running server picks the key up when it is set through Settings; one started earlier needs a restart to see a key set here.",
  args: [{ name: "name", description: "Variable name: capital letters, digits and _, at most 64.", required: true }],
  writes: true,
  noDb: true,
  examples: ["printf %s \"$KEY\" | etude settings key set OPENROUTER_API_KEY", "etude settings key set OPENAI_API_KEY < key.txt"],
  output: "{ name, set: true, path }",
  run(ctx) {
    const value = ctx.stdin().trim();
    if (!value) throw new CliError("pipe the key on stdin (it is never taken as an argument); use `etude settings key unset` to remove one", "usage");
    return keyResult(() => setEnvKey(ctx.home, ctx.args.name, value, ctx.env));
  },
});

command({
  name: "settings key unset",
  summary: "Remove one API key from $ETUDE_HOME/.env.",
  args: [{ name: "name", description: "Variable name.", required: true }],
  writes: true,
  noDb: true,
  examples: ["etude settings key unset OPENAI_API_KEY"],
  output: "{ name, set: false, path }",
  run: (ctx) => keyResult(() => setEnvKey(ctx.home, ctx.args.name, null, ctx.env)),
});

function keyResult(fn: () => { name: string; set: boolean; path: string }) {
  try {
    return fn();
  } catch (e) {
    if (e instanceof EnvKeyError) throw new CliError(e.message, "validation");
    throw e;
  }
}

// --------------------------------------------------------- ChatGPT plan

const statusView = (home: string) => ({ ...chatGptStatus(home), hostId: readChatGptHostId(home) });
const CLI_REAUTH_CODES = new Set(["reauth_required", "not_signed_in", "http_401", "subscription_sharing_invalid_user"]);
const chatgptError = (e: unknown) => {
  if (!(e instanceof ChatGptError)) return e;
  const hint = CLI_REAUTH_CODES.has(e.code) ? " (run `etude settings chatgpt login`)" : "";
  return new CliError(`${e.message}${hint}`, "external");
};

command({
  name: "settings chatgpt login",
  summary: "Sign in with ChatGPT, so grading uses the user's ChatGPT Plus or Pro plan instead of an API key.",
  description:
    "Opens OpenAI's sign-in page in the system browser and waits for the loopback callback on 127.0.0.1. The browser must run on this machine: a 127.0.0.1 callback never reaches a server on another host. Tokens are saved to $ETUDE_HOME/chatgpt.json with owner-only permissions.",
  flags: [
    { name: "no-open", type: "boolean", description: "Don't launch a browser; the URL is printed instead." },
    { name: "timeout", type: "number", description: "Seconds to wait for the callback. Default 600." },
  ],
  noDb: true,
  writes: true,
  examples: ["etude settings chatgpt login", "etude settings chatgpt login --no-open"],
  output: "{ signedIn, email, plan, clientId, hostId, credentialsPath, opened }",
  async run(ctx) {
    try {
      const session = await beginChatGptLogin({ home: ctx.home, timeoutMs: (Number(ctx.flags.timeout) || 600) * 1000 });
      ctx.note(`Open this URL to finish signing in:\n${session.url}`);
      const opened = ctx.flags["no-open"] ? false : openInBrowser(session.url);
      if (!opened) ctx.note("Couldn't open a browser; open the URL above on this machine.");
      await session.wait;
      return { ...statusView(ctx.home), opened };
    } catch (e) {
      throw chatgptError(e);
    }
  },
});

command({
  name: "settings chatgpt status",
  summary: "Whether this install is signed in with ChatGPT, for which account, and whether plan usage is granted.",
  noDb: true,
  examples: ["etude settings chatgpt status"],
  output: "{ signedIn, email, plan, planType, expiresAt, needsReauth, usageUrl, credentialsPath, hostId }",
  run: (ctx) => statusView(ctx.home),
});

command({
  name: "settings chatgpt logout",
  summary: "End the ChatGPT session and delete the saved tokens. The app registration is kept for a later sign-in.",
  writes: true,
  noDb: true,
  examples: ["etude settings chatgpt logout"],
  output: "{ signedIn: false, revoked, warning?, email, clientId, hostId, credentialsPath }",
  async run(ctx) {
    const out = await chatGptLogout(ctx.home).catch((e) => {
      throw chatgptError(e);
    });
    return { ...out, ...statusView(ctx.home) };
  },
});

command({
  name: "settings chatgpt models",
  summary: "The models the signed-in ChatGPT account offers for plan usage (slug and display name).",
  noDb: true,
  examples: ["etude settings chatgpt models"],
  output: "{ models: [{ slug, displayName }] }",
  async run(ctx) {
    const models = await listChatGptModels(ctx.home).catch((e) => {
      throw chatgptError(e);
    });
    return { models };
  },
});

command({
  name: "settings chatgpt import",
  summary: "Adopt a chatgpt.json signed in on another machine (the self-hosted-VM path). This host gets its own host id.",
  args: [{ name: "file", description: "The credential file copied from the other machine.", required: true }],
  writes: true,
  noDb: true,
  examples: ["scp laptop:~/.etude/chatgpt.json /tmp/ && etude settings chatgpt import /tmp/chatgpt.json"],
  output: "{ signedIn, email, hostId, credentialsPath, plan }",
  run(ctx) {
    try {
      const imported = importChatGptCredentials(ctx.home, ctx.args.file);
      return { ...imported, ...statusView(ctx.home) };
    } catch (e) {
      if (e instanceof ChatGptError) throw new CliError(e.message, "validation");
      throw e;
    }
  },
});
