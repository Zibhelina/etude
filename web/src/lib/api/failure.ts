/** The message and code in a refused request's body: `{ error, code }` or `{ error: { message, code } }`. */
export function failureOf(data: unknown): { message?: string; code?: string } {
  const body = (data && typeof data === "object" ? data : {}) as { error?: unknown; code?: unknown };
  const nested = (body.error && typeof body.error === "object" ? body.error : {}) as { message?: unknown; code?: unknown };
  const message = typeof body.error === "string" ? body.error : nested.message;
  const code = typeof body.code === "string" ? body.code : nested.code;
  return { message: typeof message === "string" ? message : undefined, code: typeof code === "string" ? code : undefined };
}
