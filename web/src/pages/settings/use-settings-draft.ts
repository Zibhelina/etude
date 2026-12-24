import { draftOf, type AiSettings, type SettingsDraft, type SettingsResponse } from "../../components/settings-model.ts";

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

/**
 * Atomically folds a server-committed Quick AI Connect update into the active Settings draft.
 * Fields changed by Quick Connect apply to both saved and draft so the dirty bar never flashes or sticks,
 * while unrelated unsaved Study edits or untouched AI draft fields are preserved.
 */
export function mergeCommittedAiIntoDraft(
  prevSavedAi: AiSettings,
  committedAi: AiSettings,
  currentDraft: SettingsDraft,
): SettingsDraft {
  const nextAi = structuredClone(committedAi) as unknown as Record<string, unknown>;
  const prevAi = prevSavedAi as unknown as Record<string, unknown>;
  const curAi = currentDraft.ai as unknown as Record<string, unknown>;
  for (const key of new Set([...Object.keys(nextAi), ...Object.keys(prevAi), ...Object.keys(curAi)])) {
    const quickChanged = JSON.stringify(nextAi[key]) !== JSON.stringify(prevAi[key]);
    const userEdited = JSON.stringify(curAi[key]) !== JSON.stringify(prevAi[key]);
    if (!quickChanged && userEdited) nextAi[key] = structuredClone(curAi[key]);
  }
  return { ...currentDraft, ai: nextAi as unknown as AiSettings };
}
