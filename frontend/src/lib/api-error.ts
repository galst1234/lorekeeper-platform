/** Adds the HTTP status to a failed response's body, which the generated client otherwise throws on its own. */
export function withErrorStatus(error: unknown, response: Response | undefined): unknown {
  if (!response || response.ok) return error;
  const body = error && typeof error === "object" ? error : {};
  return { ...body, status: response.status };
}

export function getErrorStatus(error: unknown): number | undefined {
  if (error && typeof error === "object" && "status" in error && typeof error.status === "number") {
    return error.status;
  }
  return undefined;
}
