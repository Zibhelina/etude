import { acpAvailable, type AcpAgentDef } from "./acp-agents.ts";
import type { AcpPool } from "./acp.ts";
import type { AgentStorage, SessionRow } from "./agent-storage.ts";
import type { BackgroundTask } from "./agent-types.ts";

type HermesSnapshot = ReturnType<typeof import("./hermes-tasks.ts").hermesBackgroundSessions>;

type AgySnapshot = ReturnType<typeof import("./agy-tasks.ts").agyBackgroundSnapshot>;

const TASK_POLL_MS = 2500;

interface TaskHost {
  store: Pick<AgentStorage, "session" | "sessionConversations" | "linkedSessions">;
  pool(): Pick<AcpPool, "sessionOpened" | "backgroundTasks"> | null;
  agentDefs(): AcpAgentDef[];
}

// Each store keeps its own successful import. A missing optional module should
// neither disable the other stores nor pin a rejected promise across retries.
function optionalStore<T>(load: () => Promise<T>, install: (module: T) => void) {
  let ready: Promise<void> | undefined;
  return () => ready ??= load().then(install, () => { ready = undefined; });
}

export class AgentTasks {
  private readonly host: TaskHost;
  hermesTasksMod: typeof import("./hermes-tasks.ts") | null = null;
  claudeTasksMod: typeof import("./claude-tasks.ts") | null = null;
  private agyTasksMod: typeof import("./agy-tasks.ts") | null = null;
  private loading?: Promise<void>;
  private readonly now: () => number;
  private retryAt?: number;
  private readonly loaders = [
    optionalStore(() => import("./hermes-tasks.ts"), mod => { this.hermesTasksMod = mod; }),
    optionalStore(() => import("./claude-tasks.ts"), mod => { this.claudeTasksMod = mod; }),
    optionalStore(() => import("./agy-tasks.ts"), mod => { this.agyTasksMod = mod; }),
  ];
  /** Subscribers watching background tasks for a conversation, keyed by convId. */
  private taskSubs = new Map<string, Set<(tasks: BackgroundTask[]) => void>>();
  /** Single shared poller for external agents whose background tasks live in their own store (Hermes, Claude Code, Antigravity). */
  private taskPollTimer: ReturnType<typeof setInterval> | null = null;
  private taskLastJson = new Map<string, string>();

  constructor(host: TaskHost, now: () => number = () => performance.now()) {
    this.now = now;
    this.host = host;
    void this.readyTasks();
  }

  private get storesReady() {
    return !!(this.hermesTasksMod && this.claudeTasksMod && this.agyTasksMod);
  }

  /** Waits for optional external task-store loaders (Hermes, Claude Code, Antigravity) to finish initializing. */
  async readyTasks(): Promise<void> {
    if (!acpAvailable() || this.storesReady) return;
    this.loading ??= Promise.all(this.loaders.map(load => load())).then(() => {
      this.retryAt = this.storesReady ? undefined : this.now() + TASK_POLL_MS;
      if (this.taskSubs.size) this.pollWatchedTasks();
    }).finally(() => { this.loading = undefined; });
    await this.loading;
  }

  // Synchronous reads can serve the available stores while a missing one retries.
  private retryMissingStores() {
    if (this.retryAt !== undefined && !this.loading && this.now() >= this.retryAt) void this.readyTasks();
  }

  close() {
    if (this.taskPollTimer) clearInterval(this.taskPollTimer);
    this.taskPollTimer = null;
    this.taskSubs.clear();
    this.taskLastJson.clear();
  }

  /** Background processes currently running for a conversation's external agent session. */
  backgroundTasks(convId: string): BackgroundTask[] {
    this.retryMissingStores();
    const row = this.host.store.session(convId);
    return this.externalTasks(row, new Map(this.host.agentDefs().map((d) => [d.id, d])), new Map(), new Map());
  }

  /** Batched background-task lookup across many conversations, reading each external store at most once. */
  backgroundTasksBatch(convIds: Iterable<string>): Map<string, BackgroundTask[]> {
    this.retryMissingStores();
    const out = new Map<string, BackgroundTask[]>();
    const defs = new Map(this.host.agentDefs().map((d) => [d.id, d]));
    const hermesCache = new Map<string, HermesSnapshot>();
    const agyCache = new Map<string, AgySnapshot>();
    for (const convId of convIds) {
      if (out.has(convId)) continue;
      try {
        const row = this.host.store.session(convId);
        out.set(convId, this.externalTasks(row, defs, hermesCache, agyCache));
      } catch {
        out.set(convId, []);
      }
    }
    return out;
  }

  /**
   * The ACP pool's in-flight tool calls plus the work an agent keeps in its own store (Hermes' state files, Claude
   * Code's transcript, Antigravity's transcript and database). Read each store once per batch.
   */
  private externalTasks(row: SessionRow, defs: Map<string, AcpAgentDef>, hermesCache: Map<string, HermesSnapshot>, agyCache: Map<string, AgySnapshot>): BackgroundTask[] {
    if (!row.acp_agent || !row.acp_session) return [];
    const fromAcp = this.host.pool()?.backgroundTasks(row.acp_agent, row.acp_session) ?? [];
    const def = defs.get(row.acp_agent);
    let extra: BackgroundTask[] = [];
    const hermes = this.hermesTasksMod;
    const claude = this.claudeTasksMod;
    const agy = this.agyTasksMod;
    if (def && hermes?.isHermesAgent(def)) {
      const dir = hermes.hermesProfileDir(def);
      let snap = hermesCache.get(dir);
      if (!snap) {
        snap = hermes.hermesBackgroundSessions(def);
        hermesCache.set(dir, snap);
      }
      if (hermes.hermesHasBackgroundTask(snap, row.acp_session)) extra = hermes.hermesBackgroundTasks(def, row.acp_session);
    } else if (def && claude?.isClaudeAgent(def)) {
      // A Claude Code task lives only as long as the agent process that opened the session.
      const since = this.host.pool()?.sessionOpened(row.acp_agent, row.acp_session);
      if (since != null) extra = claude.claudeBackgroundTasks(def, row.acp_session, row.cwd, since);
    } else if (def && agy?.isAntigravityAgent(def)) {
      // An Antigravity background command, timer or subagent lives only as long as the agent process that opened the session.
      const since = this.host.pool()?.sessionOpened(row.acp_agent, row.acp_session);
      if (since != null) {
        const dir = agy.agyAppDataDir(def);
        let snap = agyCache.get(dir);
        if (!snap) {
          snap = agy.agyBackgroundSnapshot(def);
          agyCache.set(dir, snap);
        }
        extra = agy.agyBackgroundTasks(def, row.acp_session, since, Date.now(), snap);
      }
    }
    if (!extra.length) return fromAcp;
    if (!fromAcp.length) return extra;
    const seen = new Set(fromAcp.map((t) => t.id));
    return [...fromAcp, ...extra.filter((t) => !seen.has(t.id))];
  }

  /** Conversation IDs currently running background tasks, queried in a single batched pass. */
  backgroundConversationIds(): string[] {
    this.retryMissingStores();
    const rows = this.host.store.linkedSessions();
    if (!rows.length) return [];
    const defs = new Map(this.host.agentDefs().map((d) => [d.id, d]));
    const hermesCache = new Map<string, HermesSnapshot>();
    const agyCache = new Map<string, AgySnapshot>();
    const out: string[] = [];
    for (const row of rows) {
      if (!row.acp_agent || !row.acp_session) continue;
      try {
        if (this.externalTasks(row, defs, hermesCache, agyCache).length > 0) out.push(row.id);
      } catch {
        continue;
      }
    }
    return out;
  }

  /** Subscribes to live updates of a conversation's background processes. Calls `on` immediately with the current list. */
  followTasks(convId: string, on: (tasks: BackgroundTask[]) => void): () => void {
    let set = this.taskSubs.get(convId);
    if (!set) {
      set = new Set();
      this.taskSubs.set(convId, set);
    }
    set.add(on);
    let lastJson = "";
    const send = (tasks: BackgroundTask[], force = false) => {
      const json = JSON.stringify(tasks);
      if (!force && json === lastJson) return;
      lastJson = json;
      try {
        on(tasks);
      } catch {
        // One closed subscriber must not block the others.
      }
    };
    const safeTasks = (): BackgroundTask[] => {
      try {
        return this.backgroundTasks(convId);
      } catch {
        return [];
      }
    };
    const initial = safeTasks();
    this.taskLastJson.set(convId, JSON.stringify(initial));
    send(initial, true);
    this.syncTaskPoller();
    return () => {
      set!.delete(on);
      if (set!.size === 0) {
        this.taskSubs.delete(convId);
        this.taskLastJson.delete(convId);
        this.syncTaskPoller();
      }
    };
  }

  /** Starts or stops the single shared background-task poller across all watched external conversations. */
  private syncTaskPoller() {
    if (this.taskSubs.size > 0 && acpAvailable()) {
      if (this.taskPollTimer) return;
      this.taskPollTimer = setInterval(() => this.pollWatchedTasks(), TASK_POLL_MS);
      this.taskPollTimer.unref?.();
    } else if (this.taskPollTimer) {
      clearInterval(this.taskPollTimer);
      this.taskPollTimer = null;
    }
  }

  /** Batched background-task check: reads each Hermes profile's state at most once per tick. */
  private pollWatchedTasks() {
    this.retryMissingStores();
    const ids = [...this.taskSubs.keys()];
    if (!ids.length) {
      this.syncTaskPoller();
      return;
    }
    const defs = new Map(this.host.agentDefs().map((d) => [d.id, d]));
    const hermesCache = new Map<string, HermesSnapshot>();
    const agyCache = new Map<string, AgySnapshot>();
    for (const convId of ids) {
      let cur: BackgroundTask[] = [];
      try {
        const row = this.host.store.session(convId);
        cur = this.externalTasks(row, defs, hermesCache, agyCache);
      } catch {
        cur = [];
      }
      const json = JSON.stringify(cur);
      if (this.taskLastJson.get(convId) === json) continue;
      this.taskLastJson.set(convId, json);
      this.pushTasksToSubs(convId, cur);
    }
  }

  private pushTasksToSubs(convId: string, tasks = this.backgroundTasks(convId)) {
    const subs = this.taskSubs.get(convId);
    if (!subs) return;
    this.taskLastJson.set(convId, JSON.stringify(tasks));
    for (const fn of subs) {
      try {
        fn(tasks);
      } catch {
        // One closed subscriber must not block the others.
      }
    }
  }

  emitBackgroundTasks(agentId: string, sessionId: string) {
    if (!this.taskSubs.size) return;
    const rows = this.host.store.sessionConversations(agentId, sessionId);
    for (const r of rows) this.pushTasksToSubs(r.id);
  }
}
