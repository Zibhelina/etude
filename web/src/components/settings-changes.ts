import { draftOf, normalize, validate, type Errors, type SettingsDraft } from "./settings-model.ts";

/** Only submit fields this page changed. In particular, agent cards save independently,
 * and an unfinished provider must not prevent a student changing a daily limit. */
export function settingsChanges(saved: SettingsDraft, draft: SettingsDraft) {
  const baseline = normalize(draftOf(saved));
  const next = normalize(draft);
  const changed = (a: unknown, b: unknown) => JSON.stringify(a) !== JSON.stringify(b);
  const patch: Partial<SettingsDraft> = {};
  for (const key of Object.keys(next) as (keyof SettingsDraft)[]) {
    if (key !== "ai" && changed(next[key], baseline[key])) Object.assign(patch, { [key]: next[key] });
  }
  const studyChanged = Object.keys(patch).length > 0;
  const aiChanged = changed(next.ai, baseline.ai);
  const errors: Errors = {};
  let badStudy = false;
  let badAi = false;
  for (const [key, message] of Object.entries(validate(next))) {
    if (Object.hasOwn(next, key)) {
      if (!Object.hasOwn(patch, key)) continue;
      badStudy = true;
    } else {
      if (!aiChanged) continue;
      badAi = true;
    }
    errors[key] = message;
  }
  if (aiChanged && !badAi) patch.ai = next.ai;
  return {
    patch, errors,
    dirty: studyChanged || aiChanged,
    invalid: badStudy || (badAi && !studyChanged),
    studyOnly: badAi && studyChanged && !badStudy,
  };
}
