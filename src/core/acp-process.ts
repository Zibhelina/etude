// The agent as a program on this computer: its folder and environment, the MCP server it is handed, deleting its
// sessions, and stopping every running agent when this process ends.
import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import type { AcpAgentDef } from "./acp-agents.ts";
import type { AcpMcpServer } from "./acp-types.ts";
import type { AcpConnection } from "./acp.ts";

/** The folder an agent works in: its `cwd` (a leading ~ is the home folder), else the home folder. */
export function agentCwd(def: Pick<AcpAgentDef, "cwd">): string {
  const c = def.cwd?.trim();
  if (!c) return homedir();
  if (c === "~") return homedir();
  if (/^~[\\/]/.test(c)) return join(homedir(), c.slice(2));
  return c;
}

/** The name Etude gives the MCP server it hands an agent. Not plain "etude": the agent may have an Etude server of its own, pointed at another collection. */
export const ACP_MCP_NAME = "etude_app";

/** The `etude mcp` server for an agent, run by this same program on this same collection. */
export function etudeMcpServer(dbPath: string, home: string): AcpMcpServer {
  const bin = fileURLToPath(new URL("../../bin/etude.js", import.meta.url));
  const env: AcpMcpServer["env"] = [
    { name: "ETUDE_DB", value: dbPath },
    { name: "ETUDE_HOME", value: home },
    { name: "ETUDE_MCP_PROFILE", value: "core" },
    { name: "NODE_NO_WARNINGS", value: "1" },
  ];
  // Inside the desktop app this program is Electron; it runs scripts as Node with this set.
  if (process.versions.electron) env.push({ name: "ELECTRON_RUN_AS_NODE", value: "1" });
  return { name: ACP_MCP_NAME, command: process.execPath, args: [bin, "mcp"], env };
}

/** The agent's environment: ours, without what only the Etude engine should hold (its API token). */
export function agentEnv(def: AcpAgentDef): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...(def.env ?? {}) };
  for (const k of ["ETUDE_TOKEN", "ETUDE_SUPERVISED", "ETUDE_APP", "ELECTRON_RUN_AS_NODE"]) if (!def.env?.[k]) delete env[k];
  return env;
}

/**
 * The command that deletes a session from the agent's own history, for agents that keep one Etude can reach:
 * Hermes (`hermes [-p <profile>] sessions delete --yes <id>`, the args before `acp` kept, so the profile and
 * any global flag stay). ACP itself has no way to delete a session, so other agents get null.
 */
export function sessionDeleteCommand(def: AcpAgentDef, sessionId: string): { command: string; args: string[] } | null {
  const at = def.args.indexOf("acp");
  const hermes = def.preset === "hermes" || /^hermes(\.exe|\.cmd)?$/i.test(basename(def.command));
  if (!hermes || at < 0 || !sessionId || sessionId.startsWith("-") || !/^[A-Za-z0-9._:@/-]{1,128}$/.test(sessionId)) return null;
  return { command: def.command, args: [...def.args.slice(0, at), "sessions", "delete", "--yes", sessionId] };
}

/** Deletes a chat's session from the agent's history (see sessionDeleteCommand). Never throws. */
export function deleteAgentSession(def: AcpAgentDef, sessionId: string, timeoutMs = 30_000): Promise<{ deleted: boolean; error?: string }> {
  const cmd = sessionDeleteCommand(def, sessionId);
  if (!cmd) return Promise.resolve({ deleted: false, error: "this agent can't delete its sessions" });
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const end = (r: { deleted: boolean; error?: string }) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(r);
    };
    let child: ChildProcess;
    try {
      child = spawn(cmd.command, cmd.args, { cwd: agentCwd(def), env: agentEnv(def), stdio: ["ignore", "pipe", "pipe"], windowsHide: true });
    } catch (e) {
      return end({ deleted: false, error: (e as Error).message });
    }
    timer = setTimeout(() => (child.kill(), end({ deleted: false, error: "the agent didn't answer in time" })), timeoutMs);
    child.stdout!.setEncoding("utf8");
    child.stderr!.setEncoding("utf8");
    child.stdout!.on("data", (s: string) => (out = (out + s).slice(-2000)));
    child.stderr!.on("data", (s: string) => (out = (out + s).slice(-2000)));
    child.once("error", (e) => end({ deleted: false, error: e.message }));
    child.once("close", (code) => {
      // A session the agent no longer has is as good as deleted.
      if (code === 0 || /^No session '|no such session|unknown session/im.test(out)) end({ deleted: true });
      else end({ deleted: false, error: out.trim().split("\n").pop() || `exit ${code}` });
    });
  });
}

export function killGroup(child: ChildProcess, signal: NodeJS.Signals) {
  try {
    if (process.platform !== "win32" && child.pid) process.kill(-child.pid, signal);
    else child.kill(signal);
  } catch {
    try {
      child.kill(signal);
    } catch {}
  }
}

// ------------------------------------------------------------- every running agent, for shutdown

const running = new Set<AcpConnection>();
let exitHooked = false;
const sigHandlers = new Map<NodeJS.Signals, { fn: () => void; hadOthers: boolean }>();

export function track(c: AcpConnection) {
  running.add(c);
  if (!exitHooked) {
    exitHooked = true;
    // On exit only synchronous work runs: signal each group once.
    process.on("exit", () => {
      for (const r of running) r.close();
    });
  }
  if (sigHandlers.size) return;
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    // Listening replaces Node's default (exit), so exit ourselves only if no other handler exists.
    const hadOthers = process.listenerCount(sig) > 0;
    const fn = () => {
      process.off(sig, fn);
      sigHandlers.delete(sig);
      for (const r of [...running]) {
        try {
          r.close();
        } catch {}
      }
      if (!hadOthers && process.listenerCount(sig) === 0) {
        process.exit(128 + ({ SIGHUP: 1, SIGINT: 2, SIGTERM: 15 } as const)[sig]);
      }
    };
    sigHandlers.set(sig, { fn, hadOthers });
    process.on(sig, fn);
  }
}

export function untrack(c: AcpConnection) {
  running.delete(c);
  if (running.size === 0 && sigHandlers.size) {
    for (const [sig, { fn }] of sigHandlers) process.off(sig, fn);
    sigHandlers.clear();
  }
}

/** Agents running now, for tests. */
export function runningAgents(): AcpConnection[] {
  return [...running];
}
