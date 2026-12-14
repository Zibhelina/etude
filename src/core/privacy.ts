// Shared by settings and telemetry. Loading the reporting service here would also load Market and the engine.
export interface Privacy {
  /** Send anonymous error reports (on unless turned off). */
  errorReports: boolean;
  /** Share anonymous usage telemetry (on unless turned off). */
  usageStats: boolean;
}
export const DEFAULT_PRIVACY: Privacy = { errorReports: true, usageStats: true };