/**
 * Aggregate submitted pick counts for Week standings (pre-completion).
 * Input may be full pick documents; output is count-only — never selections.
 */

export type WeekPickCountsPayload = {
  counts: Record<string, number>;
};

/**
 * Build the public API payload from pick docs.
 * Only `userId` is read; every other field is ignored and never returned.
 */
export function buildWeekPickCountsPayload(
  pickDocs: Array<Record<string, unknown> | { userId?: unknown }>
): WeekPickCountsPayload {
  const counts: Record<string, number> = {};
  for (const doc of pickDocs) {
    const userId = typeof doc.userId === "string" ? doc.userId : "";
    if (!userId) continue;
    counts[userId] = (counts[userId] || 0) + 1;
  }
  return { counts };
}
