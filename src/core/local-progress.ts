// Passive, read-only progress probe for local llama.cpp servers (and optional local GPU arbiters).
// Strictly loopback-only and returns only sanitized numeric/phase telemetry — never prompts, args, or paths.
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { promisify } from "node:util";
import { isLocalUrl } from "./ai-providers.ts";

const execFileAsync = promisify(execFile);

export type LocalProgressPhase = "idle" | "queued" | "loading" | "prefill" | "generating";

export interface LocalProgress {
  phase: LocalProgressPhase;
  model: string | null;
  /** 0..1 fraction when known (exact during prefill; estimated from prior load duration when loading). */
  progress: number | null;
  /** Remaining seconds when known or estimated. */
  etaSec: number | null;
  /** Elapsed seconds in the current phase. */
  elapsedSec: number | null;
  /** Newly evaluated prompt tokens so far. */
  processedTokens: number | null;
  /** Prompt tokens reused from KV cache. */
  cachedTokens: number | null;
  /** Estimated total prompt tokens (cached + new). */
  totalTokens: number | null;
  /** Prompt evaluation rate in tokens/sec. */
  tokensPerSec: number | null;
  /** True when progress/ETA is estimated from prior load time rather than exact server telemetry. */
  estimated?: boolean;
}

export interface ParsedPrefillLog {
  taskId: number | null;
  processed: number;
  progress: number;
  elapsed: number;
  rate: number;
}

export interface ProbeLocalProgressOptions {
  /** Selected model ref or raw id (e.g. "local:Qwen4-35B-A3B-Q4-256k" or "custom:my-local:Qwen4-35B-A3B-Q4-256k"). */
  model?: string | null;
  /** Optional configured local OpenAI-compatible URL (must be loopback). */
  localUrl?: string | null;
  /** Optional loopback GPU arbiter status URL (defaults to http://127.0.0.1:8770/status). */
  arbiterUrl?: string | null;
  /** Override fetch for unit tests. */
  fetchFn?: typeof fetch;
  /** Override journal reader for unit tests. */
  readJournal?: (port: number | null) => Promise<string | null>;
  /** Override clock for unit tests. */
  now?: () => number;
}

const DEFAULT_LLAMA_ORIGIN = "http://127.0.0.1:8080";
const DEFAULT_ARBITER_URL = "http://127.0.0.1:8770/status";

const PREFILL_TASK_RE = /task\s+(\d+)\s*\|\s*processing task/;
const PREFILL_PROGRESS_RE = /prompt processing,\s*n_tokens\s*=\s*(\d+),\s*progress\s*=\s*([0-9.]+),\s*t\s*=\s*([0-9.]+)\s*s\s*\/\s*([0-9.]+)\s*tokens per second/;

interface TaskSample {
  startedAt: number;
  prevProcessed: number;
  prevAt: number;
  measuredRate: number | null;
}

// Lightweight in-memory tracking across polls so loading/prefill elapsed time and prior load duration stay smooth.
const loadStartByModel = new Map<string, number>();
const lastLoadDurationByModel = new Map<string, number>();
const prefillTasks = new Map<string, TaskSample>();
let cachedLlamaUnit: { unit: string | null; checkedAt: number } = { unit: null, checkedAt: 0 };

export function resetLocalProgressState(): void {
  loadStartByModel.clear();
  lastLoadDurationByModel.clear();
  prefillTasks.clear();
  cachedLlamaUnit = { unit: null, checkedAt: 0 };
}

/** Strips provider prefixes (`local:`, `custom:<provider>:`, `ollama:`) to get the raw model id a local server knows. */
export function extractLocalModelId(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s) return null;
  if (s.startsWith("local:")) return s.slice("local:".length).trim() || null;
  if (s.startsWith("ollama:")) return s.slice("ollama:".length).trim() || null;
  if (s.startsWith("custom:")) {
    const rest = s.slice("custom:".length);
    const colon = rest.indexOf(":");
    return (colon >= 0 ? rest.slice(colon + 1) : rest).trim() || null;
  }
  return s;
}

function loopbackOrigin(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s || !isLocalUrl(s)) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    return u.origin;
  } catch {
    return null;
  }
}

function idleProgress(model: string | null = null): LocalProgress {
  return {
    phase: "idle",
    model,
    progress: null,
    etaSec: null,
    elapsedSec: null,
    processedTokens: null,
    cachedTokens: null,
    totalTokens: null,
    tokensPerSec: null,
  };
}

/**
 * Parses llama-server prompt processing journal lines for the active task only.
 * Enforces the authority rule: if `taskId` is known from `/slots`, any journal lines
 * belonging to another task id are discarded so stale progress never leaks.
 */
export function parseLlamaPrefillLog(text: string, opts?: { port?: number | null; taskId?: number | null }): ParsedPrefillLog | null {
  if (!text) return null;
  const tag = opts?.port ? `[${opts.port}]` : null;
  const lines = text.split(/\r?\n/).filter((l) => !tag || l.includes(tag));
  if (!lines.length) return null;

  let launchIdx = -1;
  let logTaskId: number | null = null;
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = PREFILL_TASK_RE.exec(lines[i]!);
    if (m) {
      launchIdx = i;
      logTaskId = Number(m[1]);
      break;
    }
  }
  if (launchIdx < 0) return null;
  if (opts?.taskId != null && logTaskId !== opts.taskId) return null;

  for (let i = lines.length - 1; i > launchIdx; i--) {
    const m = PREFILL_PROGRESS_RE.exec(lines[i]!);
    if (!m) continue;
    const processed = Number(m[1]);
    const progress = Number(m[2]);
    const elapsed = Number(m[3]);
    const rate = Number(m[4]);
    if (!Number.isFinite(processed) || !Number.isFinite(progress) || !Number.isFinite(elapsed) || !Number.isFinite(rate)) continue;
    return { taskId: logTaskId, processed, progress, elapsed, rate };
  }
  return null;
}

/** Discovers the Linux systemd user service running llama-server via /proc/<pid>/cgroup (cached 10s). */
function discoverLlamaSystemdUnit(nowMs: number): string | null {
  if (process.platform !== "linux") return null;
  if (nowMs - cachedLlamaUnit.checkedAt < 10_000) return cachedLlamaUnit.unit;
  let found: string | null = null;
  try {
    for (const entry of readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      let cmd = "";
      try {
        cmd = readFileSync(`/proc/${entry}/cmdline`, "utf8");
      } catch {
        continue;
      }
      if (!cmd.includes("llama-server")) continue;
      let cgroup = "";
      try {
        cgroup = readFileSync(`/proc/${entry}/cgroup`, "utf8");
      } catch {
        continue;
      }
      const parts = cgroup.trim().split("/");
      for (let i = parts.length - 1; i >= 0; i--) {
        const part = parts[i]!.trim();
        if (part.endsWith(".service") && !part.startsWith("user@")) {
          found = part;
          break;
        }
      }
      if (found) break;
    }
  } catch {
    found = null;
  }
  cachedLlamaUnit = { unit: found, checkedAt: nowMs };
  return found;
}

async function readLlamaJournal(nowMs: number): Promise<string | null> {
  const unit = discoverLlamaSystemdUnit(nowMs);
  if (!unit) return null;
  try {
    const { stdout } = await execFileAsync(
      "journalctl",
      ["--user", "-u", unit, "-n", "80", "--no-pager", "-o", "cat"],
      { timeout: 800, maxBuffer: 256 * 1024 },
    );
    return stdout || null;
  } catch {
    return null;
  }
}

interface RouterModelRow {
  id?: string;
  status?: { value?: string; args?: string[] };
}

interface LlamaSlotRow {
  id?: number;
  is_processing?: boolean;
  id_task?: number;
  n_prompt_tokens?: number;
  n_prompt_tokens_processed?: number;
  n_prompt_tokens_cache?: number;
  next_token?: Array<{ n_decoded?: number }>;
}

function childPortFromArgs(args: string[] | undefined): number | null {
  if (!Array.isArray(args)) return null;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--port" && i + 1 < args.length) {
      const p = Number(args[i + 1]);
      if (Number.isInteger(p) && p > 0) return p;
    }
    if (args[i]?.startsWith("--port=")) {
      const p = Number(args[i]!.slice("--port=".length));
      if (Number.isInteger(p) && p > 0) return p;
    }
  }
  return null;
}

async function fetchJson(fetchFn: typeof fetch, url: string, timeoutMs: number): Promise<{ status: number; data: unknown } | null> {
  try {
    const res = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
    const text = await res.text();
    let data: unknown = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
    return { status: res.status, data };
  } catch {
    return null;
  }
}

function buildLoadingProgress(model: string | null, nowMs: number): LocalProgress {
  const key = model || "__default__";
  let startedAt = loadStartByModel.get(key);
  if (startedAt == null) {
    startedAt = nowMs;
    loadStartByModel.set(key, startedAt);
  }
  const elapsedSec = Math.max(0, (nowMs - startedAt) / 1000);
  const lastDur = lastLoadDurationByModel.get(key);
  if (lastDur != null && lastDur >= 2) {
    const progress = Math.min(0.95, Math.max(0.02, elapsedSec / lastDur));
    const etaSec = Math.max(1, lastDur - elapsedSec);
    return {
      phase: "loading",
      model,
      progress,
      etaSec,
      elapsedSec,
      processedTokens: null,
      cachedTokens: null,
      totalTokens: null,
      tokensPerSec: null,
      estimated: true,
    };
  }
  return {
    phase: "loading",
    model,
    progress: null,
    etaSec: null,
    elapsedSec,
    processedTokens: null,
    cachedTokens: null,
    totalTokens: null,
    tokensPerSec: null,
  };
}

function recordLoadedModel(model: string | null, nowMs: number): void {
  const key = model || "__default__";
  const startedAt = loadStartByModel.get(key);
  if (startedAt == null) return;
  const dur = (nowMs - startedAt) / 1000;
  loadStartByModel.delete(key);
  if (dur >= 1.5 && dur <= 300) {
    const prev = lastLoadDurationByModel.get(key);
    lastLoadDurationByModel.set(key, prev != null ? prev * 0.4 + dur * 0.6 : dur);
  }
}

async function probeArbiter(fetchFn: typeof fetch, arbiterUrl: string, targetModel: string | null, nowMs: number): Promise<LocalProgress | null> {
  if (!isLocalUrl(arbiterUrl)) return null;
  const res = await fetchJson(fetchFn, arbiterUrl, 300);
  if (!res || res.status !== 200 || !res.data || typeof res.data !== "object") return null;
  const body = res.data as {
    workloads?: Record<string, { active?: number; queued?: number; parked?: boolean }>;
    resource_status?: { workloads?: Array<{ workload?: string; state?: string; model?: string | null; requested_selector?: string | null }> };
  };
  const llmLease = body.workloads?.llm;
  const llmRes = body.resource_status?.workloads?.find((w) => w.workload === "llm");
  const active = Number(llmLease?.active || 0);
  const queued = Number(llmLease?.queued || 0);
  const state = llmRes?.state ?? null;
  const reqModel = (typeof llmRes?.requested_selector === "string" && llmRes.requested_selector) || (typeof llmRes?.model === "string" && llmRes.model) || targetModel;

  if (queued > 0 && active === 0) {
    return { ...idleProgress(reqModel), phase: "queued" };
  }
  if (state === "transitioning") {
    return buildLoadingProgress(reqModel, nowMs);
  }
  if (active > 0 && state && state !== "gpu-resident") {
    return buildLoadingProgress(reqModel, nowMs);
  }
  if (active > 0 && targetModel && llmRes?.model && llmRes.model !== targetModel && llmRes.requested_selector === targetModel) {
    return buildLoadingProgress(targetModel, nowMs);
  }
  return null;
}

/**
 * Probes local llama.cpp (and optional local GPU arbiter) for active model loading or prompt prefill progress.
 * Safe to poll every ~500-1000ms while a local chat turn is running.
 */
export async function probeLocalProgress(opts: ProbeLocalProgressOptions = {}): Promise<LocalProgress> {
  const fetchFn = opts.fetchFn ?? fetch;
  const nowMs = (opts.now ?? Date.now)();
  const targetModel = extractLocalModelId(opts.model);

  const origins: string[] = [];
  const configured = loopbackOrigin(opts.localUrl);
  if (configured) origins.push(configured);
  if (!origins.includes(DEFAULT_LLAMA_ORIGIN)) origins.push(DEFAULT_LLAMA_ORIGIN);

  const arbiterUrl = opts.arbiterUrl === null ? null : (opts.arbiterUrl ?? process.env.ETUDE_LOCAL_ARBITER_URL ?? DEFAULT_ARBITER_URL);

  for (const origin of origins) {
    const modelsRes = await fetchJson(fetchFn, `${origin}/v1/models`, 500);
    if (!modelsRes) continue;

    // Classic single-model llama-server responds 503 {"error":{"message":"Loading model"}} while loading weights.
    if (modelsRes.status === 503) {
      const msg = String((modelsRes.data as { error?: { message?: string } } | null)?.error?.message ?? "");
      if (/loading/i.test(msg)) return buildLoadingProgress(targetModel, nowMs);
      continue;
    }
    if (modelsRes.status !== 200 || !modelsRes.data || typeof modelsRes.data !== "object") continue;

    const rows = Array.isArray((modelsRes.data as { data?: unknown }).data)
      ? ((modelsRes.data as { data: RouterModelRow[] }).data)
      : [];
    const isRouter = rows.some((r) => r.status && typeof r.status.value === "string");

    let activeRow: RouterModelRow | undefined;
    if (isRouter) {
      // Check loading rows first (prefer matching targetModel, otherwise any loading model).
      const loadingTarget = targetModel ? rows.find((r) => r.id === targetModel && r.status?.value === "loading") : undefined;
      const loadingAny = loadingTarget ?? rows.find((r) => r.status?.value === "loading");
      if (loadingAny) {
        return buildLoadingProgress(loadingAny.id ?? targetModel, nowMs);
      }
      activeRow = (targetModel ? rows.find((r) => r.id === targetModel && r.status?.value === "loaded") : undefined)
        ?? rows.find((r) => r.status?.value === "loaded");
      if (!activeRow) {
        // Router is up with no loaded model yet; check arbiter for transitioning/queued state.
        if (arbiterUrl) {
          const arb = await probeArbiter(fetchFn, arbiterUrl, targetModel, nowMs);
          if (arb) return arb;
        }
        return idleProgress(targetModel);
      }
      // If user asked for a different model than what's loaded, arbiter may be mid-swap.
      if (targetModel && activeRow.id && activeRow.id !== targetModel && arbiterUrl) {
        const arb = await probeArbiter(fetchFn, arbiterUrl, targetModel, nowMs);
        if (arb) return arb;
      }
    } else {
      activeRow = (targetModel ? rows.find((r) => r.id === targetModel) : undefined) ?? rows[0];
    }

    const loadedId = activeRow?.id ?? targetModel;
    recordLoadedModel(loadedId, nowMs);

    const childPort = childPortFromArgs(activeRow?.status?.args);
    const slotUrl = isRouter && loadedId
      ? `${origin}/slots?model=${encodeURIComponent(loadedId)}`
      : `${origin}/slots`;
    let slotsRes = await fetchJson(fetchFn, slotUrl, 500);
    if ((!slotsRes || slotsRes.status !== 200) && isRouter) {
      slotsRes = await fetchJson(fetchFn, `${origin}/slots`, 500);
    }
    if (!slotsRes || slotsRes.status !== 200 || !Array.isArray(slotsRes.data)) {
      return idleProgress(loadedId);
    }

    const slots = slotsRes.data as LlamaSlotRow[];
    const slot = slots.find((s) => s && s.is_processing === true);
    if (!slot) {
      return idleProgress(loadedId);
    }

    const decoded = (slot.next_token ?? []).reduce((sum, item) => sum + Math.max(0, Number(item?.n_decoded || 0)), 0);
    if (decoded > 0) {
      return { ...idleProgress(loadedId), phase: "generating" };
    }

    // Slot is actively prefilling the prompt!
    const taskId = typeof slot.id_task === "number" ? slot.id_task : null;
    const cachedTokens = Math.max(0, Number(slot.n_prompt_tokens_cache || 0));
    const slotProcessed = Math.max(0, Number(slot.n_prompt_tokens_processed || 0));
    const taskKey = `${loadedId ?? ""}:${taskId ?? "none"}`;

    let sample = prefillTasks.get(taskKey);
    if (!sample) {
      // Prune stale task entries to keep the map bounded.
      if (prefillTasks.size > 16) prefillTasks.clear();
      sample = { startedAt: nowMs, prevProcessed: slotProcessed, prevAt: nowMs, measuredRate: null };
      prefillTasks.set(taskKey, sample);
    } else {
      const dt = (nowMs - sample.prevAt) / 1000;
      const dp = slotProcessed - sample.prevProcessed;
      if (dt >= 0.35 && dp > 0) {
        sample.measuredRate = dp / dt;
        sample.prevProcessed = slotProcessed;
        sample.prevAt = nowMs;
      }
    }
    const wallElapsed = Math.max(0, (nowMs - sample.startedAt) / 1000);

    // Enrich with exact progress/ETA from llama-server journal output when available on Linux/systemd.
    const journalText = opts.readJournal ? await opts.readJournal(childPort) : await readLlamaJournal(nowMs);
    const parsed = journalText ? parseLlamaPrefillLog(journalText, { port: childPort, taskId }) : null;

    if (parsed && parsed.progress > 0) {
      const doneAtLog = parsed.processed + cachedTokens;
      const totalTokens = Math.round(doneAtLog / parsed.progress);
      const processedTokens = Math.max(parsed.processed, slotProcessed);
      const doneLive = processedTokens + cachedTokens;
      const progress = totalTokens > 0
        ? Math.min(0.995, Math.max(parsed.progress, doneLive / totalTokens))
        : Math.min(0.995, parsed.progress);
      const rate = parsed.rate > 0 ? parsed.rate : sample.measuredRate;
      const remaining = totalTokens > 0 ? Math.max(0, totalTokens - doneLive) : null;
      const etaSec = remaining != null && rate && rate > 0
        ? remaining / rate
        : (parsed.progress < 1 ? Math.max(0, parsed.elapsed / parsed.progress - parsed.elapsed) : 0);
      return {
        phase: "prefill",
        model: loadedId,
        progress,
        etaSec,
        elapsedSec: Math.max(parsed.elapsed, wallElapsed),
        processedTokens,
        cachedTokens,
        totalTokens: totalTokens > 0 ? totalTokens : null,
        tokensPerSec: rate,
      };
    }

    return {
      phase: "prefill",
      model: loadedId,
      progress: null,
      etaSec: null,
      elapsedSec: wallElapsed,
      processedTokens: slotProcessed > 0 ? slotProcessed : null,
      cachedTokens: cachedTokens > 0 ? cachedTokens : null,
      totalTokens: null,
      tokensPerSec: sample.measuredRate,
    };
  }

  // No llama-server answered yet; check optional arbiter in case the server unit is booting.
  if (arbiterUrl) {
    const arb = await probeArbiter(fetchFn, arbiterUrl, targetModel, nowMs);
    if (arb) return arb;
  }
  return idleProgress(targetModel);
}
