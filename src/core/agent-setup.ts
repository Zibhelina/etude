// Who can answer in Ask on this device: the profiles, the local agents installed here, the brain a chat uses, and
// whether it is ready.
import { existsSync, readdirSync, statSync } from "node:fs";
import { basename, delimiter, dirname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { acpAvailable, detectLocalAgents, type AcpAgentDef, type LocalAgentDiscovery } from "./acp-agents.ts";
import type { AcpConfigOption } from "./acp-types.ts";
import { harnessesOf, HERMES_PROFILE, viaOf, type AgentProfile, type ExternalVia } from "./agent-profiles.ts";
import { AgentError, type Conversation } from "./agent-types.ts";
import { isLocalUrl } from "./ai-providers.ts";
import { aiProviderId, aiProviderName, type ChatProvider } from "./ai.ts";
import type { Etude } from "./engine.ts";

/** Check PATH or an explicit path without launching the program. */
function hasBin(cmd: string, path = process.env.PATH ?? "", cwd = homedir()): boolean {
  const dirs = /[\\/]/.test(cmd) ? [cwd] : path.split(delimiter).filter(Boolean);
  const exe = process.platform === "win32" ? [`${cmd}.exe`, `${cmd}.cmd`, cmd] : [cmd];
  return dirs.some((dir) => exe.some((x) => {
    try {
      const file = resolve(cwd, dir, x);
      if (!statSync(file).isFile()) return false;
      if (process.platform !== "win32") {
        const fs = process.getBuiltinModule("node:fs");
        fs.accessSync(file, fs.constants.X_OK);
      }
      return true;
    } catch {
      return false;
    }
  }));
}

interface SetupHost {
  etude: Etude;
  conversationMeta(id: string): Conversation;
  agentName(def: AcpAgentDef): string;
  defaultChatModel(): string | null;
  resolveModel(ref: string | null | undefined): ChatProvider;
}

export class AgentSetup {
  private readonly host: SetupHost;
  private readonly etude: Etude;

  constructor(host: SetupHost) {
    this.host = host;
    this.etude = host.etude;
  }

  agentDefs(): AcpAgentDef[] {
    return this.etude.settings().ai.agents ?? [];
  }

  /** Expands `~` and checks that `raw` is an existing directory on this computer; returns the resolved path. */
  checkCwd(raw: string): string {
    if (!acpAvailable()) throw new AgentError("working folders are only available in the desktop app or with a local Etude server", 409);
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) throw new AgentError("folder path is empty");
    const expanded = trimmed === "~" ? homedir() : /^~[\\/]/.test(trimmed) ? join(homedir(), trimmed.slice(2)) : resolve(trimmed);
    let isDir = false;
    try {
      isDir = statSync(expanded).isDirectory();
    } catch {}
    if (!isDir) throw new AgentError(`"${trimmed}" is not an existing folder on this computer`);
    return expanded;
  }

  /** A chat's profile; one that was removed since, or none, is Minimi. Null asks for the default. */
  profileOf(id: string | null | undefined): AgentProfile {
    const { profiles, default: def } = this.etude.agentProfiles();
    return profiles.find((p) => p.id === (id ?? def)) ?? profiles[0];
  }

  /** The harnesses an external profile can run in that are set up on this device; empty when there's no choice. */
  harnessesHere(profile: AgentProfile): { agent: string; name: string }[] {
    const ids = new Set(this.agentDefs().map((a) => a.id));
    const hs = harnessesOf(profile.brain).filter((h) => ids.has(h.agent));
    return hs.length > 1 ? hs : [];
  }

  /**
   * The agent an external profile's chat runs in: the harness the chat picked (kept as its model, `agent:<id>`),
   * when the profile still lists it, else the profile's own. `pick` is a harness asked for with this message.
   */
  chatAgent(profile: AgentProfile, conv?: { model: string | null } | null, pick?: string | null): string {
    const brain = profile.brain;
    if (brain.kind !== "external") throw new AgentError(`${profile.name} has no external agent`, 400);
    const ok = (id: string | null | undefined) => !!id && (id === brain.agent || this.harnessesHere(profile).some((h) => h.agent === id));
    if (ok(pick)) return pick!;
    const held = conv?.model?.startsWith("agent:") ? conv.model.slice(6) : null;
    return ok(held) ? held! : brain.agent;
  }

  /** The harness picker a chat shows when its profile can run in more than one program. */
  harnessControl(profile: AgentProfile, current: string): AcpConfigOption | null {
    const hs = this.harnessesHere(profile);
    if (!hs.length) return null;
    return { id: "harness", name: "Harness", category: "harness", currentValue: current, options: hs.map((h) => ({ value: h.agent, name: h.name })) };
  }

  /**
   * Profiles with whether each can answer here: an external brain needs its agent set up on this device.
   * `ready` reports whether the profile's brain is actually ready to answer right now (e.g. model provider
   * configured or external agent binary present), so coin cycling wraps cleanly across ready agents.
   * `setup` is that agent's entry on this device (its command never syncs), for the agent's card in Settings.
   */
  profiles(): { default: string; profiles: (AgentProfile & { available: boolean; ready?: boolean; note?: string; agentName?: string; setup?: { command: string; args: string[]; env?: Record<string, string>; cwd?: string; via: ExternalVia } })[] } {
    const { profiles, default: def } = this.etude.agentProfiles();
    const defs = this.agentDefs();
    const here = acpAvailable();
    return {
      default: def,
      profiles: profiles.map((p) => {
        const ready = this.readiness(null, p.id).status === "ready";
        if (p.brain.kind !== "external") return { ...p, available: true, ready };
        const brainAgent = p.brain.agent;
        const d = here ? defs.find((a) => a.id === brainAgent) : undefined;
        if (!d) return { ...p, available: false, ready: false, note: "Runs on the computer where it's set up" };
        return { ...p, available: true, ready, agentName: this.host.agentName(d), setup: { command: d.command, args: d.args, ...(d.env ? { env: d.env } : {}), ...(d.cwd ? { cwd: d.cwd } : {}), via: viaOf(d) } };
      }),
    };
  }

  /** Whether Hermes and the other built-in ACP adapters are installed here (on PATH), plus Hermes profiles. */
  hermes(): LocalAgentDiscovery {
    const discovery = detectLocalAgents(hasBin);
    if (!discovery.available) return discovery;
    // HERMES_HOME can be one profile's own folder (…/.hermes/profiles/<name>): its profiles are two levels up.
    let home = process.env.HERMES_HOME || join(homedir(), ".hermes");
    if (basename(dirname(home)) === "profiles") home = dirname(dirname(home));
    let profiles: string[] = [];
    try {
      profiles = readdirSync(join(home, "profiles"), { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith(".") && HERMES_PROFILE.test(d.name))
        .map((d) => d.name)
        .sort();
    } catch {}
    if (existsSync(home) && !profiles.includes("default")) profiles.unshift("default");
    return { ...discovery, profiles };
  }

  /** Recheck the installation on click, including any device-specific PATH or working folder. */
  connectLocalAgent(id: string, preset: string) {
    const { detected, profiles } = this.hermes();
    const found = detected.find((d) => d.id === preset && d.ready);
    if (!found) throw new AgentError("Local agent is not installed", 409);
    const profile = profiles.includes("default") ? "default" : profiles[0] ?? "default";
    return this.etude.connectLocalAgent(id, found.id, profile, (def) => {
      const cwd = def.cwd ? this.checkCwd(def.cwd) : homedir();
      if (!hasBin(def.command, def.env?.PATH, cwd)) throw new AgentError("Configured agent is unavailable", 409);
    });
  }

  /** Who answers a message in this chat: its profile, the model ref, and the provider (null for an agent on this computer). */
  brainFor(conv: { profile?: string | null; model: string | null }, picked?: string | null) {
    // An external brain is its agent; a model brain the chat's model.
    const profile = this.profileOf(conv.profile);
    const external = profile.brain.kind === "external" ? this.chatAgent(profile, conv, picked?.startsWith("agent:") ? picked.slice(6) : null) : null;
    const pick = external ? null : picked && !picked.startsWith("agent:") ? picked : null;
    const model = external ? `agent:${external}` : (pick ?? conv.model ?? (profile.brain.kind === "model" ? profile.brain.model : null) ?? this.host.defaultChatModel());
    const agentId = model?.startsWith("agent:") ? model.slice(6) : null;
    const agentDef = agentId ? (this.agentDefs().find((a) => a.id === agentId) ?? null) : null;
    if (agentId && !agentDef) throw new AgentError(`${profile.name} runs on the computer where its agent "${agentId}" is set up; add that agent in Settings → AI → Agents to use it here`, 404);
    const provider = agentDef ? null : this.host.resolveModel(model);
    return { profile, pick, model, agentDef, provider };
  }

  /** The provider still to be agreed to, when the engine asks for that (the iPhone app: requireAiConsent). */
  consentFor(provider: ChatProvider | null): { provider: string; name: string; message: string } | null {
    if (!this.etude.requireAiConsent || !provider) return null;
    const id = aiProviderId(provider);
    const consent = this.etude.settings().aiConsent;
    if (!id || (Object.hasOwn(consent, id) && consent[id])) return null;
    const name = aiProviderName(id);
    return { provider: id, name, message: `Etude needs your OK before it sends your messages to ${name}. Agree when the app asks, or in Settings → AI grading.` };
  }

  /** Check the same selection as send(), without listing models, opening a session or exposing configuration. */
  readiness(convId?: string | null, profileId?: string | null, model?: string | null, harness?: string | null): {
    status: "off" | "unconfigured" | "ready" | "unavailable" | "error";
    reason?: string;
  } {
    try {
      if (this.etude.settings().ai.assistantEnabled === false) return { status: "off" };
      const conv = convId ? this.host.conversationMeta(convId) : null;
      const selected = conv?.profile ?? profileId;
      if (selected && !this.etude.agentProfiles().profiles.some((p) => p.id === selected)) {
        return { status: "unavailable", reason: "profile" };
      }
      const { agentDef, provider } = this.brainFor(conv ?? { profile: profileId, model: null }, harness ? `agent:${harness}` : model);
      if (agentDef) {
        if (!acpAvailable() || (harness && harness !== agentDef.id)) return { status: "unavailable", reason: "agent" };
        try {
          const cwd = agentDef.cwd ? this.checkCwd(agentDef.cwd) : homedir();
          if (conv?.cwd) this.checkCwd(conv.cwd);
          if (!hasBin(agentDef.command, agentDef.env?.PATH, cwd)) return { status: "unavailable", reason: "agent" };
        } catch {
          return { status: "unavailable", reason: "folder" };
        }
      } else {
        if (!this.etude.providerReady(provider)) return { status: "unconfigured", reason: "provider" };
        if (this.consentFor(provider)) return { status: "unavailable", reason: "ai_consent" };
      }
      return { status: "ready" };
    } catch (e) {
      if (e instanceof AgentError) {
        if (e.status === 404) return { status: "unavailable", reason: "not_found" };
        if (e.status === 409) return { status: "unconfigured", reason: "provider" };
      }
      return { status: "error", reason: "configuration" };
    }
  }

  configured(): boolean {
    // The model picker can also discover a local server before a model is selected.
    const ai = this.etude.settings().ai;
    const { status } = this.readiness();
    if (status !== "unconfigured" || ai.feedback || !isLocalUrl(ai.localUrl)) return status === "ready";
    const { brain } = this.profileOf(null);
    return brain.kind === "model" && !brain.model && !this.host.defaultChatModel();
  }
}
