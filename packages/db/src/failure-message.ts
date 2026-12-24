/**
 * What a failure says, in words. Node tries each address of a host (::1 and 127.0.0.1 for
 * localhost) and, when all fail, reports them together in an error without a message: the
 * first one's says why.
 */
export function failureMessage(error: unknown): string {
  if (error instanceof AggregateError && error.errors.length > 0) {
    return failureMessage(error.errors[0]);
  }
  return error instanceof Error ? error.message : String(error);
}
