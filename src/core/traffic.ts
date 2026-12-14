// Installation metadata only. Keep it out of the collection, settings and Sync.
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isClientTrafficClass, resolveTrafficPrecedence, type ClientTrafficClass, type TrafficResolution } from "./traffic-core.ts";

export { CLIENT_TRAFFIC_CLASSES, TRAFFIC_CLASSES, TRAFFIC_HEADER, isClientTrafficClass, isTrafficClass, parseTrafficClass, trafficHeaders, type ClientTrafficClass, type TrafficClass } from "./traffic-core.ts";
export const TRAFFIC_FILE = "telemetry-mode.json";

interface TrafficConfig {
  mode: ClientTrafficClass;
  updatedAt: string;
}

const TRAFFIC_CACHE_MAX = 64;
const trafficCache = new Map<string, { mtimeMs: number; size: number; ino: number; value: TrafficConfig | null }>();

function cacheTrafficConfig(file: string, mtimeMs: number, size: number, ino: number, value: TrafficConfig | null) {
  if (trafficCache.has(file)) trafficCache.delete(file);
  else if (trafficCache.size >= TRAFFIC_CACHE_MAX) trafficCache.delete(trafficCache.keys().next().value!);
  trafficCache.set(file, { mtimeMs, size, ino, value: value ? { ...value } : null });
}

export function readTrafficConfig(home: string): TrafficConfig | null {
  const file = join(home, TRAFFIC_FILE);
  let st: { mtimeMs: number; size: number; ino?: number };
  try {
    st = statSync(file);
  } catch {
    trafficCache.delete(file);
    return null;
  }
  const ino = typeof st.ino === "number" ? st.ino : 0;
  const cached = trafficCache.get(file);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size && cached.ino === ino) {
    return cached.value ? { ...cached.value } : null;
  }
  try {
    const config = JSON.parse(readFileSync(file, "utf8"));
    const parsed = isClientTrafficClass(config?.mode)
      ? { mode: config.mode, updatedAt: typeof config.updatedAt === "string" ? config.updatedAt : "" }
      : null;
    cacheTrafficConfig(file, st.mtimeMs, st.size, ino, parsed);
    return parsed ? { ...parsed } : null;
  } catch {
    cacheTrafficConfig(file, st.mtimeMs, st.size, ino, null);
    return null;
  }
}

export function writeTrafficConfig(home: string, mode: ClientTrafficClass): TrafficConfig {
  if (!isClientTrafficClass(mode)) throw new TypeError("invalid client traffic mode");
  const config = { mode, updatedAt: new Date().toISOString() };
  const file = join(home, TRAFFIC_FILE);
  const tmp = `${file}.${randomUUID()}.tmp`;
  mkdirSync(home, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(tmp, JSON.stringify(config) + "\n", { mode: 0o600 });
    renameSync(tmp, file);
  } catch (error) {
    rmSync(tmp, { force: true });
    trafficCache.delete(file);
    throw error;
  }
  try {
    const st = statSync(file);
    cacheTrafficConfig(file, st.mtimeMs, st.size, typeof st.ino === "number" ? st.ino : 0, config);
  } catch {
    trafficCache.delete(file);
  }
  return config;
}

interface TrafficOptions {
  traffic?: unknown;
  automated?: boolean;
  env?: Record<string, string | undefined>;
}

export function resolveDeviceTraffic(persisted: ClientTrafficClass | null, opts: TrafficOptions = {}): TrafficResolution {
  return resolveTrafficPrecedence({ override: opts.traffic, env: opts.env ?? process.env, automated: opts.automated, persisted });
}

export function resolveTraffic(home: string, opts: TrafficOptions = {}): TrafficResolution {
  return resolveDeviceTraffic(readTrafficConfig(home)?.mode ?? null, opts);
}

export function resolveTrafficMode(home: string, opts: TrafficOptions = {}): ClientTrafficClass {
  return resolveTraffic(home, opts).traffic;
}
