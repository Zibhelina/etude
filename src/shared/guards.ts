export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

/** The `code` of whatever was thrown, if it has one. */
export const errorCode = (err: unknown): unknown => (err as { code?: unknown } | null | undefined)?.code;
