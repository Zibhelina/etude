// Installation metadata only. Keep it out of the collection, settings and Sync.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { isClientTrafficClass, resolveTrafficPrecedence, type ClientTrafficClass, type TrafficResolution } from "./traffic-core.ts";

export { CLIENT_TRAFFIC_CLASSES, TRAFFIC_CLASSES, TRAFFIC_HEADER, isClientTrafficClass, isTrafficClass, parseTrafficClass, trafficHeaders, type ClientTrafficClass, type TrafficClass } from "./traffic-core.ts";
export const TRAFFIC_FILE = "telemetry-mode.json";

interface TrafficConfig {
  mode: ClientTrafficClass;
  updatedAt: string;
}

export function readTrafficConfig(home: string): TrafficConfig | null {
  const file = join(home, TRAFFIC_FILE);
  if (!existsSync(file)) return null;
  try {
    const config = JSON.parse(readFileSync(file, "utf8"));
    if (!isClientTrafficClass(config?.mode)) return null;
    return { mode: config.mode, updatedAt: typeof config.updatedAt === "string" ? config.updatedAt : "" };
  } catch {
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
    throw error;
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
