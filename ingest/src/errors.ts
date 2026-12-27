/** The message of anything that was thrown. */
export function errMsg(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
