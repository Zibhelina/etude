import { EtudeError } from "./errors.ts";
import { ACP_PRESETS, freeAgentId, type AcpAgentDef } from "./acp-agents.ts";
import {
  checkProfile,
  cleanCwd,
  clipFiles,
  clipProblem,
  HARNESS_PRESETS,
  harnessesOf,
  MINIMI_PROFILE_ID,
  pickToBrain,
  ProfileError,
  profileId,
  viaLabel,
  viaOf,
  type AgentClips,
  type AgentProfile,
  type HarnessPresetId,
} from "./agent-profiles.ts";
import type { Settings } from "./engine-settings.ts";
import type { ProfileCapabilities } from "./engine-contracts.ts";

export interface ProfileHost {
  engine: ProfileCapabilities;
  checkedProfile(p: unknown): ReturnType<typeof checkProfile>;
  checkClipMedia(clips: AgentClips | null | undefined): void;
  prunedAgents(before: AgentProfile[], after: AgentProfile[], agents: AcpAgentDef[]): AcpAgentDef[];
}

// ---------------------------------------------------------------- agent profiles

/** Who you can talk to in Ask, Minimi first, and the default one. */
export function agentProfiles(host: ProfileHost): { profiles: AgentProfile[]; default: string } {
  const s = host.engine.settings();
  return { profiles: s.agentProfiles, default: s.agentProfile };
}

export function agentProfile(host: ProfileHost, id: string): AgentProfile {
  const p = host.engine.settings().agentProfiles.find((x) => x.id === String(id ?? "").trim());
  if (!p) throw new EtudeError(`no agent "${id}" (see \`etude agents list\`)`, 404);
  return p;
}

/** Adds a profile. The id comes from the name unless given; `makeDefault` also makes it the default. */
export function addAgentProfile(host: ProfileHost, input: Partial<AgentProfile>, opts: { makeDefault?: boolean; clipsChecked?: boolean } = {}): AgentProfile {
  const s = host.engine.settings();
  const id = input.id ? String(input.id).trim() : profileId(String(input.name ?? ""), s.agentProfiles.map((p) => p.id));
  if (s.agentProfiles.some((p) => p.id === id)) throw new EtudeError(`an agent with the id "${id}" already exists`, 409);
  const p = { id, name: input.name ?? "", avatar: input.avatar ?? null, body: input.body ?? null, clips: input.clips ?? null, banner: input.banner ?? null, personality: input.personality ?? "", ...(input.tutor !== undefined ? { tutor: input.tutor } : {}), brain: input.brain ?? { kind: "model", model: null } };
  const checked = host.checkedProfile(p);
  if (!opts.clipsChecked) host.checkClipMedia(checked.clips);
  const next = host.engine.updateSettings({ agentProfiles: [...s.agentProfiles, p as AgentProfile], ...(opts.makeDefault ? { agentProfile: id } : {}) });
  return next.agentProfiles.find((x) => x.id === id)!;
}

/** Changes a profile's name, pictures, clips, banner, personality or brain. The id stays. `clipsChecked`: the caller already checked the clip files (a dry run, which stores none). */
export function editAgentProfile(host: ProfileHost, id: string, patch: Partial<Omit<AgentProfile, "id">>, opts: { clipsChecked?: boolean } = {}): AgentProfile {
  const cur = host.engine.agentProfile(id);
  const s = host.engine.settings();
  const known = ["name", "avatar", "body", "clips", "banner", "personality", "brain", "tutor"];
  const clean: Record<string, unknown> = Object.fromEntries(Object.entries(patch ?? {}).filter(([k, v]) => known.includes(k) && v !== undefined));
  // Clips play over a body picture: taking the picture away (or back to Minimi's) takes them too.
  if (clean.body !== undefined && clean.clips === undefined && !(typeof clean.body === "string" && /^(media:|\/media\/)?files\//.test(clean.body))) clean.clips = null;
  const edited = { ...cur, ...clean, id: cur.id };
  if (clean.clips) {
    const checked = host.checkedProfile(edited);
    if (!opts.clipsChecked) host.checkClipMedia(checked.clips);
  }
  const after = s.agentProfiles.map((p) => (p.id === cur.id ? (edited as AgentProfile) : p));
  // The card's own agent entry follows its name; one it stops using goes.
  const agents = host.prunedAgents(s.agentProfiles, after, s.ai.agents ?? []).map((a) => (a.id === cur.id && typeof clean.name === "string" ? { ...a, name: edited.name } : a));
  const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents } });
  return next.agentProfiles.find((x) => x.id === cur.id)!;
}

/**
 * Sets a profile's brain from its card: a model (and effort), Hermes with one of its profiles, or another ACP
 * agent. Hermes and agents get the card's own entry in this device's `ai.agents` (id = the profile's id, never
 * synced); the profile keeps which kind it is, so another device can offer to set it up. An entry the card
 * stops using is removed.
 */
export function setAgentBrain(host: ProfileHost, id: string, pick: unknown): AgentProfile {
  const cur = host.engine.agentProfile(id);
  const s = host.engine.settings();
  // Keep the profile's current primary agent id when it has harnesses (setDefaultAgentHarness may have promoted one).
  const targetAgentId = cur.brain.kind === "external" && cur.brain.harnesses?.length ? cur.brain.agent : cur.id;
  let made: ReturnType<typeof pickToBrain>;
  try {
    made = pickToBrain(targetAgentId, cur.name, pick);
  } catch (e) {
    if (e instanceof ProfileError) throw new EtudeError(e.message);
    throw e;
  }
  // A new external brain keeps the profile's harnesses (the other programs it can run in) unless it names its own.
  const keep = cur.brain.kind === "external" && cur.brain.harnesses?.length && made.brain.kind === "external" && !made.brain.harnesses ? { harnesses: cur.brain.harnesses } : {};
  const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain: { ...made.brain, ...keep } as AgentProfile["brain"] } : p));
  const curAgents = s.ai.agents ?? [];
  const prevPrimary = curAgents.find((a) => a.id === targetAgentId);
  let agents = host.prunedAgents(s.agentProfiles, after, curAgents);
  if (made.agent) {
    const def = made.agent;
    agents = agents.some((a) => a.id === def.id) ? agents.map((a) => (a.id === def.id ? def : a)) : [...agents, def];
    // Propagate working folder changes (set or cleared) to sibling harnesses of the same profile.
    if (keep.harnesses && (prevPrimary?.cwd ?? "") !== (def.cwd ?? "")) {
      const siblings = new Set(keep.harnesses.map((h) => h.agent).filter((a) => a !== def.id));
      agents = agents.map((a) => {
        if (!siblings.has(a.id)) return a;
        const next = { ...a };
        if (def.cwd) next.cwd = def.cwd;
        else delete next.cwd;
        return next;
      });
    }
  }
  const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents } });
  return next.agentProfiles.find((x) => x.id === cur.id)!;
}

/** Like setAgentBrain, but keep other harnesses and enable Ask in the same validated settings write. */
export function connectLocalAgent(host: ProfileHost, id: string, preset: HarnessPresetId, hermesProfile: string, validate: (def: AcpAgentDef) => void): Settings {
  const cur = host.engine.agentProfile(id);
  const s = host.engine.settings();
  const agents = s.ai.agents ?? [];
  const b = cur.brain;
  const current = b.kind === "external" ? agents.find((a) => a.id === b.agent) : undefined;
  const siblings = harnessesOf(b);
  const matches = (a: AcpAgentDef) => viaOf(a) === preset;
  // Prefer this card's setup, then an existing device entry (including its environment and folder).
  const existing = (current && matches(current) ? current : undefined)
    ?? agents.find((a) => matches(a) && siblings.some((h) => h.agent === a.id))
    ?? agents.find(matches);
  const profile = existing?.args[0] === "-p" ? existing.args[1] : hermesProfile;
  const agentId = existing?.id ?? freeAgentId(agents.some((a) => a.id === cur.id) ? preset : cur.id, agents.map((a) => a.id));
  const pick = preset === "hermes" ? { kind: "hermes", profile } : { kind: "agent", preset };
  let picked: ReturnType<typeof pickToBrain>;
  try {
    picked = pickToBrain(agentId, cur.name, pick);
  } catch (e) {
    if (e instanceof ProfileError) throw new EtudeError(e.message);
    throw e;
  }
  const { brain, agent } = picked;
  if (!agent || brain.kind !== "external") throw new EtudeError("Invalid local agent");
  validate(existing ?? agent);
  if (!siblings.length && current) siblings.push({ agent: current.id, name: viaLabel(viaOf(current), current.name) });
  const others = siblings.filter((h) => h.agent !== agentId);
  if (others.length) brain.harnesses = [{ agent: agentId, name: viaLabel(preset, agent.name) }, ...others];
  return host.engine.updateSettings({
    ai: { ...s.ai, assistantEnabled: true, agents: existing ? agents : [...agents, agent] },
    agentProfiles: s.agentProfiles.map((p) => p.id === cur.id ? { ...p, brain } : p),
  });
}

/** Sets or clears the working folder for an external profile's agent (and its harnesses) on this computer. */
export function setAgentCwd(host: ProfileHost, id: string, raw: string | null): AgentProfile {
  const cur = host.engine.agentProfile(id);
  if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; working folder is for an external agent`);
  let cwd: string | undefined;
  try {
    cwd = cleanCwd(raw);
  } catch (e) {
    if (e instanceof ProfileError) throw new EtudeError(e.message);
    throw e;
  }
  const s = host.engine.settings();
  const curAgents = s.ai.agents ?? [];
  const ids = new Set([cur.brain.agent, ...(cur.brain.harnesses ?? []).map((h) => h.agent)]);
  if (!curAgents.some((a) => ids.has(a.id))) throw new EtudeError(`${cur.name}'s agent isn't set up on this computer`, 404);
  const agents = curAgents.map((a) => {
    if (!ids.has(a.id)) return a;
    const next = { ...a };
    if (cwd) next.cwd = cwd;
    else delete next.cwd;
    return next;
  });
  const next = host.engine.updateSettings({ ai: { ...s.ai, agents } });
  return next.agentProfiles.find((x) => x.id === cur.id)!;
}

/**
 * Sets the harnesses an external profile can run in (Hermes, Antigravity…): each an entry in this device's
 * `ai.agents`, with the name its picker shows. An empty list leaves only the profile's own agent.
 */
export function setAgentHarnesses(host: ProfileHost, id: string, harnesses: { agent: string; name: string }[]): AgentProfile {
  const cur = host.engine.agentProfile(id);
  if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; harnesses are for an external agent (--hermes or --external)`);
  const s = host.engine.settings();
  const ids = new Set((s.ai.agents ?? []).map((a) => a.id));
  for (const h of harnesses) if (!ids.has(h.agent)) throw new EtudeError(`no agent "${h.agent}" in this computer's ai.agents (Settings → AI → Agents)`, 404);
  const brain = host.checkedProfile({ ...cur, brain: { ...cur.brain, harnesses } }).brain;
  const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
  const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: host.prunedAgents(s.agentProfiles, after, s.ai.agents ?? []) } });
  return next.agentProfiles.find((x) => x.id === cur.id)!;
}

/**
 * Turns a harness (Hermes, Antigravity, Claude Code, Codex, or Gemini CLI) on or off for an external
 * profile, creating or pruning its `ai.agents` entry on this device automatically so the chat's harness picker
 * works in one click. Turning off the current default harness promotes the next enabled harness to default.
 */
export function toggleAgentHarness(host: ProfileHost, id: string, harness: HarnessPresetId, opts: { enabled: boolean; hermesProfile?: string }): AgentProfile {
  if (!HARNESS_PRESETS.includes(harness)) throw new EtudeError(`unknown harness "${String(harness)}"`);
  const cur = host.engine.agentProfile(id);
  if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; harnesses are for an external agent`);
  const curBrain = cur.brain;
  const s = host.engine.settings();
  const curAgents = s.ai.agents ?? [];
  const ownDef = curAgents.find((a) => a.id === curBrain.agent);
  const ownVia = ownDef ? viaOf(ownDef) : curBrain.via;
  const preset = ACP_PRESETS.find((p) => p.id === harness)!;
  const targetLabel = preset.label;
  const ownLabel = viaLabel(ownVia, ownDef?.name || curBrain.agent);
  const baseHarnesses = curBrain.harnesses?.length ? [...curBrain.harnesses] : [{ agent: curBrain.agent, name: ownLabel }];

  if (ownVia === harness) {
    if (opts.enabled) {
      if (harness === "hermes" && opts.hermesProfile) {
        const hp = opts.hermesProfile.trim() || cur.id;
        const made = preset.make({ profile: hp });
        const def: AcpAgentDef = { ...made, id: curBrain.agent, name: cur.name, ...(ownDef?.env ? { env: ownDef.env } : {}), ...(ownDef?.cwd ? { cwd: ownDef.cwd } : {}) };
        const nextAgents = curAgents.some((a) => a.id === def.id) ? curAgents.map((a) => (a.id === def.id ? def : a)) : [...curAgents, def];
        const brain = host.checkedProfile({ ...cur, brain: { ...curBrain, hermes: hp } }).brain;
        const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
        const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: host.prunedAgents(s.agentProfiles, after, nextAgents) } });
        return next.agentProfiles.find((x) => x.id === cur.id)!;
      }
      throw new EtudeError(`${cur.name} already runs in ${targetLabel} as its main harness`);
    }
    // Turning off the current default harness: promote the next enabled harness if one exists.
    const remaining = baseHarnesses.filter((h) => h.agent !== curBrain.agent);
    if (!remaining.length) throw new EtudeError(`${cur.name} needs at least one harness (or switch Brain to a model)`);
    const nextPrimary = remaining[0];
    const nextPrimaryDef = curAgents.find((a) => a.id === nextPrimary.agent);
    const nextVia = nextPrimaryDef ? viaOf(nextPrimaryDef) : undefined;
    const nextHermes = remaining.some((h) => {
      const d = curAgents.find((a) => a.id === h.agent);
      return (d ? viaOf(d) : null) === "hermes";
    })
      ? curBrain.hermes
      : undefined;
    const nextBrainRaw = {
      kind: "external" as const,
      agent: nextPrimary.agent,
      ...(nextVia ? { via: nextVia } : {}),
      ...(nextHermes ? { hermes: nextHermes } : {}),
      ...(remaining.length > 1 ? { harnesses: remaining } : {}),
    };
    const brain = host.checkedProfile({ ...cur, brain: nextBrainRaw }).brain;
    const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
    const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: host.prunedAgents(s.agentProfiles, after, curAgents) } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  const suffix: Record<HarnessPresetId, string> = { hermes: "hermes", antigravity: "agy", claude: "claude", codex: "codex", gemini: "gemini" };
  const suf = suffix[harness];
  const desiredId = `${cur.id.slice(0, 32 - suf.length - 1)}-${suf}`;
  const existing = baseHarnesses.find((h) => {
    if (h.agent === curBrain.agent) return false;
    const d = curAgents.find((a) => a.id === h.agent);
    return (d ? viaOf(d) : null) === harness || h.name.toLowerCase() === targetLabel.toLowerCase();
  });
  let nextAgents = [...curAgents];
  let nextHarnesses = baseHarnesses.filter((h) => h.agent !== existing?.agent);
  let nextHermes = curBrain.hermes;
  if (opts.enabled) {
    const agentId = existing?.agent ?? desiredId;
    const hp = harness === "hermes" ? (opts.hermesProfile ?? "").trim() || curBrain.hermes || cur.id : undefined;
    if (hp) nextHermes = hp;
    const made = preset.make(hp ? { profile: hp } : undefined);
    const prevDef = nextAgents.find((a) => a.id === agentId);
    const inheritedCwd = prevDef?.cwd ?? ownDef?.cwd;
    const def: AcpAgentDef = { ...made, id: agentId, name: cur.name, ...(prevDef?.env ? { env: prevDef.env } : {}), ...(inheritedCwd ? { cwd: inheritedCwd } : {}) };
    nextAgents = nextAgents.some((a) => a.id === agentId) ? nextAgents.map((a) => (a.id === agentId ? def : a)) : [...nextAgents, def];
    if (!nextHarnesses.some((h) => h.agent === curBrain.agent)) nextHarnesses.unshift({ agent: curBrain.agent, name: ownLabel });
    nextHarnesses.push({ agent: agentId, name: targetLabel });
  } else if (harness === "hermes") {
    nextHermes = undefined;
  }
  // If only the primary harness remains, clear harnesses so no single-option picker appears.
  if (nextHarnesses.length <= 1) nextHarnesses = [];
  const nextBrainRaw = {
    ...curBrain,
    ...(nextHermes ? { hermes: nextHermes } : { hermes: undefined }),
    harnesses: nextHarnesses,
  };
  const brain = host.checkedProfile({ ...cur, brain: nextBrainRaw }).brain;
  const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
  const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: host.prunedAgents(s.agentProfiles, after, nextAgents) } });
  return next.agentProfiles.find((x) => x.id === cur.id)!;
}

/** Makes one of an external profile's harnesses its default (the one new chats start in), keeping the rest enabled. */
export function setDefaultAgentHarness(host: ProfileHost, id: string, harness: HarnessPresetId, opts: { hermesProfile?: string } = {}): AgentProfile {
  if (!HARNESS_PRESETS.includes(harness)) throw new EtudeError(`unknown harness "${String(harness)}"`);
  let cur = host.engine.agentProfile(id);
  if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; harnesses are for an external agent`);
  const b0 = cur.brain;
  const s0 = host.engine.settings();
  const agents0 = s0.ai.agents ?? [];
  const ownDef0 = agents0.find((a) => a.id === b0.agent);
  const ownVia0 = ownDef0 ? viaOf(ownDef0) : b0.via;
  if (ownVia0 === harness) return cur;
  const preset = ACP_PRESETS.find((p) => p.id === harness)!;
  const targetLabel = preset.label;
  const alreadyEnabled = (b0.harnesses ?? []).some((h) => {
    const d = agents0.find((a) => a.id === h.agent);
    return (d ? viaOf(d) : null) === harness || h.name.toLowerCase() === targetLabel.toLowerCase();
  });
  if (!alreadyEnabled) cur = host.engine.toggleAgentHarness(id, harness, { enabled: true, hermesProfile: opts.hermesProfile });
  if (cur.brain.kind !== "external") return cur;
  const b = cur.brain;
  const s = host.engine.settings();
  const curAgents = s.ai.agents ?? [];
  const ownDef = curAgents.find((a) => a.id === b.agent);
  const ownVia = ownDef ? viaOf(ownDef) : b.via;
  const ownLabel = viaLabel(ownVia, ownDef?.name || b.agent);
  const hs = b.harnesses?.length ? [...b.harnesses] : [{ agent: b.agent, name: ownLabel }];
  const target = hs.find((h) => {
    const d = curAgents.find((a) => a.id === h.agent);
    return (d ? viaOf(d) : null) === harness || h.name.toLowerCase() === targetLabel.toLowerCase();
  });
  if (!target) throw new EtudeError(`couldn't find ${targetLabel} harness on ${cur.name}`);
  const reordered = [target, ...hs.filter((h) => h.agent !== target.agent)];
  const brain = host.checkedProfile({
    ...cur,
    brain: {
      ...b,
      agent: target.agent,
      via: harness,
      harnesses: reordered.length > 1 ? reordered : undefined,
    },
  }).brain;
  const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
  const next = host.engine.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: host.prunedAgents(s.agentProfiles, after, curAgents) } });
  return next.agentProfiles.find((x) => x.id === cur.id)!;
}

/** This device's agents after a profile change: an entry the profiles used before and don't now goes with them. */
export function prunedAgents(before: AgentProfile[], after: AgentProfile[], agents: AcpAgentDef[]): AcpAgentDef[] {
  const used = (ps: AgentProfile[]) => new Set(ps.flatMap((p) => (p.brain.kind === "external" ? [p.brain.agent, ...(p.brain.harnesses ?? []).map((h) => h.agent)] : [])));
  const was = used(before);
  const now = used(after);
  return agents.filter((a) => !(was.has(a.id) && !now.has(a.id)));
}

/** Removes a profile; Minimi stays. Its chats stay too and continue with Minimi. Its agent entry on this device goes too. */
export function removeAgentProfile(host: ProfileHost, id: string): { removed: string; default: string } {
  const cur = host.engine.agentProfile(id);
  if (cur.id === MINIMI_PROFILE_ID) throw new EtudeError("Minimi is built in: he can be changed, not removed");
  const s = host.engine.settings();
  const after = s.agentProfiles.filter((p) => p.id !== cur.id);
  const next = host.engine.updateSettings({ agentProfiles: after, agentProfile: s.agentProfile === cur.id ? MINIMI_PROFILE_ID : s.agentProfile, ai: { ...s.ai, agents: host.prunedAgents(s.agentProfiles, after, s.ai.agents ?? []) } });
  return { removed: cur.id, default: next.agentProfile };
}

export function checkedProfile(p: unknown) {
  try {
    return checkProfile(p);
  } catch (e) {
    if (e instanceof ProfileError) throw new EtudeError(e.message);
    throw e;
  }
}

/** Each clip is in the media, a VP9 WebM with alpha, at most 4 MiB. Checked when a profile's clips are set, not when a synced list arrives. */
export function checkClipMedia(host: ProfileHost, clips: AgentClips | null | undefined) {
  for (const f of clipFiles(clips)) {
    const data = host.engine.readMediaFile(f);
    if (!data) throw new EtudeError(`clip ${f} isn't in the media`, 404);
    const why = clipProblem(data);
    if (why) throw new EtudeError(`clip ${f}: ${why}`);
  }
}

export function setDefaultAgentProfile(host: ProfileHost, id: string): { default: string } {
  const p = host.engine.agentProfile(id);
  return { default: host.engine.updateSettings({ agentProfile: p.id }).agentProfile };
}

/** A copy of a profile under a new name ("<name> copy" unless given), with a new id. An external brain gets its own copy of the agent entry here. */
export function duplicateAgentProfile(host: ProfileHost, id: string, name?: string): AgentProfile {
  const p = host.engine.agentProfile(id);
  const n = (name ?? "").trim() || `${p.name} copy`.slice(0, 40);
  if (p.brain.kind !== "external") return host.engine.addAgentProfile({ ...p, id: undefined, name: n });
  const s = host.engine.settings();
  const nid = profileId(n, s.agentProfiles.map((x) => x.id));
  const def = (s.ai.agents ?? []).find((a) => a.id === (p.brain as { agent: string }).agent);
  const copy = def && !(s.ai.agents ?? []).some((a) => a.id === nid);
  if (copy) host.engine.updateSettings({ ai: { ...s.ai, agents: [...(s.ai.agents ?? []), { ...def, id: nid, name: n }] } });
  try {
    return host.engine.addAgentProfile({ ...p, id: nid, name: n, brain: { ...p.brain, agent: copy ? nid : p.brain.agent } });
  } catch (e) {
    if (copy) {
      const cur = host.engine.settings();
      host.engine.updateSettings({ ai: { ...cur.ai, agents: (cur.ai.agents ?? []).filter((a) => a.id !== nid) } });
    }
    throw e;
  }
}
