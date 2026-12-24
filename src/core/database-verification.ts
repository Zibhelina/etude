import type { CellValue } from "./database-types.ts";
import { parseIsoMs } from "./database-validate-values.ts";

export type VerificationStatus = "verified" | "expired" | "unverified";

export function verificationStatus(v: CellValue | undefined, nowIso?: string): VerificationStatus {
  if (!v || typeof v !== "object" || Array.isArray(v) || !("state" in v)) return "unverified";
  if (v.state !== "verified") return "unverified";
  if (v.end) {
    const nowMs = nowIso ? parseIsoMs(nowIso) : Date.now();
    const endIso = /^\d{4}-\d{2}-\d{2}$/.test(v.end) ? `${v.end}T23:59:59.999Z` : v.end;
    if (Number.isFinite(nowMs) && parseIsoMs(endIso) < nowMs) return "expired";
  }
  return "verified";
}
