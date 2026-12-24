import type { ResetTelemetryIdResult } from "../../../../src/core/traffic-core.ts";
import type { FeedbackInput, FeedbackPayload, ActivityEntry, ActivityStatus, ActivitySummary } from "./types/telemetry";
import { call, qs, invalidateApiCache } from "./client";

export const telemetryApi = {
  telemetryReport: (r: { kind: string; message: string; stack?: string }) => call<{ queued: boolean }>("POST", "/api/telemetry/report", r),
  /** Reports to the Etude team: what would be sent, and sending it. */
  feedbackPreview: (input: FeedbackInput) => call<{ sent: FeedbackPayload }>("POST", "/api/feedback", { ...input, preview: true }),
  feedbackSend: (input: FeedbackInput) => call<{ id: string; sent: FeedbackPayload }>("POST", "/api/feedback", input),
  telemetryEvent: (name: string) => call<{ counted: boolean }>("POST", "/api/telemetry/event", { name }),
  telemetryTrack: (ev: { event: string; screen?: string; target?: string; deckName?: string; deckSource?: "" | "market" | "custom" | "anki"; deckId?: string; props?: Record<string, unknown>; ts?: number }) =>
    call<{ queued: number }>("POST", "/api/telemetry/track", ev),
  telemetryEndSession: (body: { reason?: string; screen?: string; props?: Record<string, unknown>; flush?: boolean }) =>
    call<{ ended: boolean }>("POST", "/api/telemetry/session/end", body),
  telemetryResetId: async () => {
    const result = await call<ResetTelemetryIdResult>("POST", "/api/telemetry/reset-id", {});
    invalidateApiCache("settings", "telemetry");
    return result;
  },
  /** Your own activity for Stats (Settings → Privacy → Activity): off unless turned on, kept on this device only. */
  activity: () => call<ActivityStatus>("GET", "/api/activity"),
  saveActivity: (p: { on?: boolean; keepDays?: number; deleteAll?: boolean }) => call<{ on: boolean; keepDays: number }>("PATCH", "/api/activity", p),
  recordActivity: (entries: ActivityEntry[]) => call<{ on: boolean; recorded: number }>("POST", "/api/activity", { entries }),
  clearActivity: () => call<{ deleted: number }>("DELETE", "/api/activity"),
  activitySummary: (days = 30) => call<ActivitySummary>("GET", `/api/activity/summary${qs({ days })}`),
};
