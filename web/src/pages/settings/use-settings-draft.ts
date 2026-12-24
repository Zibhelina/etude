import { draftOf, type SettingsDraft, type SettingsResponse } from "@/components/settings-model";

// Keep edits made while waiting for a read or save, but take untouched fields from the server.
export function mergeSettingsDraft(fresh: SettingsResponse, baseline: SettingsDraft | null, current: SettingsDraft | null) {
  const next = draftOf(fresh);
  if (!current || !baseline) return next;
  const keepEdits = <T extends object>(into: T, now: T, before: T) => {
    for (const key of new Set([...Object.keys(into), ...Object.keys(now)]) as Set<keyof T>) {
      if (JSON.stringify(now[key]) !== JSON.stringify(before[key])) into[key] = now[key];
    }
    return into;
  };
  // The AI address and the assistant switch save on their own, so its fields merge one by one.
  const ai = next.ai && current.ai && baseline.ai && keepEdits({ ...next.ai }, current.ai, baseline.ai);
  const merged = keepEdits(next, current, baseline);
  return ai ? { ...merged, ai } : merged;
}
