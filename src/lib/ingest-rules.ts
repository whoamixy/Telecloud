/**
 * Pure gating rules for the upload pipeline (unit-testable, no I/O).
 *
 * Batch limit: at most `limit` ingest jobs may be queued+processing at once.
 * Beyond that the bot replies with a clear message instead of silently
 * queueing an unbounded backlog that would stall for hours.
 */
export function canAcceptBatch(pending: number, limit: number): boolean {
  if (!Number.isFinite(limit) || limit < 1) return false;
  return pending < limit;
}
