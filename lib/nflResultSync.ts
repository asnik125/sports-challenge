export type NflSyncOutcome =
  | "willUpdate"
  | "alreadyMatches"
  | "conflict"
  | "noScoreYet"
  | "tooRecent"
  | "invalidKickoff"
  | "unmatched";

export type LocalGameForSync = {
  id: string;
  status?: string;
  awayScore?: number | null;
  homeScore?: number | null;
  sourceEventId?: string | null;
  /** Absolute kickoff instant in epoch milliseconds. */
  startTimeMs: number;
};

export type NflverseGameForSync = {
  sourceEventId: string;
  historicalFinal?: boolean;
  historicalAwayScore?: number | null;
  historicalHomeScore?: number | null;
};

export type NflSyncPreviewRow = {
  localGameId: string;
  sourceEventId: string | null;
  outcome: NflSyncOutcome;
  localStatus: string;
  localAwayScore: number | null;
  localHomeScore: number | null;
  nflAwayScore: number | null;
  nflHomeScore: number | null;
  /** Scores that Apply would write when outcome is willUpdate. */
  applyAwayScore?: number;
  applyHomeScore?: number;
};

export const NFL_RESULT_SYNC_MIN_AGE_MS = 8 * 60 * 60 * 1000;

export function isNonNegativeIntegerScore(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

function normalizeSourceEventId(value: string | null | undefined): string | null {
  return value ? String(value) : null;
}

/** nflverse row is treated as a completed result payload. */
export function isCompletedNflverseResult(game: NflverseGameForSync): boolean {
  return (
    game.historicalFinal === true &&
    isNonNegativeIntegerScore(game.historicalAwayScore) &&
    isNonNegativeIntegerScore(game.historicalHomeScore)
  );
}

export function classifyNflResultSync(
  local: LocalGameForSync,
  nflverse: NflverseGameForSync | null | undefined,
  nowMs: number
): NflSyncPreviewRow {
  const localStatus = String(local.status || "scheduled");
  const localAway =
    local.awayScore === null || local.awayScore === undefined
      ? null
      : Number(local.awayScore);
  const localHome =
    local.homeScore === null || local.homeScore === undefined
      ? null
      : Number(local.homeScore);

  const sourceEventId = normalizeSourceEventId(local.sourceEventId);

  if (!sourceEventId || !nflverse) {
    return {
      localGameId: local.id,
      sourceEventId,
      outcome: "unmatched",
      localStatus,
      localAwayScore: Number.isFinite(localAway) ? localAway : null,
      localHomeScore: Number.isFinite(localHome) ? localHome : null,
      nflAwayScore: null,
      nflHomeScore: null,
    };
  }

  const nflAway = nflverse.historicalAwayScore ?? null;
  const nflHome = nflverse.historicalHomeScore ?? null;
  const completed = isCompletedNflverseResult(nflverse);

  if (!completed) {
    return {
      localGameId: local.id,
      sourceEventId,
      outcome: "noScoreYet",
      localStatus,
      localAwayScore: Number.isFinite(localAway) ? localAway : null,
      localHomeScore: Number.isFinite(localHome) ? localHome : null,
      nflAwayScore: isNonNegativeIntegerScore(nflAway) ? nflAway : null,
      nflHomeScore: isNonNegativeIntegerScore(nflHome) ? nflHome : null,
    };
  }

  // completed ⇒ scores are non-negative integers
  const applyAway = nflverse.historicalAwayScore as number;
  const applyHome = nflverse.historicalHomeScore as number;

  if (localStatus === "final") {
    const matches = localAway === applyAway && localHome === applyHome;
    return {
      localGameId: local.id,
      sourceEventId,
      outcome: matches ? "alreadyMatches" : "conflict",
      localStatus,
      localAwayScore: Number.isFinite(localAway) ? localAway : null,
      localHomeScore: Number.isFinite(localHome) ? localHome : null,
      nflAwayScore: applyAway,
      nflHomeScore: applyHome,
    };
  }

  // Invalid kickoff / clock must never produce willUpdate.
  if (!Number.isFinite(local.startTimeMs) || !Number.isFinite(nowMs)) {
    return {
      localGameId: local.id,
      sourceEventId,
      outcome: "invalidKickoff",
      localStatus,
      localAwayScore: Number.isFinite(localAway) ? localAway : null,
      localHomeScore: Number.isFinite(localHome) ? localHome : null,
      nflAwayScore: applyAway,
      nflHomeScore: applyHome,
    };
  }

  const ageMs = nowMs - local.startTimeMs;
  if (ageMs < NFL_RESULT_SYNC_MIN_AGE_MS) {
    return {
      localGameId: local.id,
      sourceEventId,
      outcome: "tooRecent",
      localStatus,
      localAwayScore: Number.isFinite(localAway) ? localAway : null,
      localHomeScore: Number.isFinite(localHome) ? localHome : null,
      nflAwayScore: applyAway,
      nflHomeScore: applyHome,
    };
  }

  return {
    localGameId: local.id,
    sourceEventId,
    outcome: "willUpdate",
    localStatus,
    localAwayScore: Number.isFinite(localAway) ? localAway : null,
    localHomeScore: Number.isFinite(localHome) ? localHome : null,
    nflAwayScore: applyAway,
    nflHomeScore: applyHome,
    applyAwayScore: applyAway,
    applyHomeScore: applyHome,
  };
}

export function classifyWeekNflResultSync(
  localGames: LocalGameForSync[],
  nflverseGames: NflverseGameForSync[],
  nowMs: number
): NflSyncPreviewRow[] {
  const bySource = new Map(
    nflverseGames
      .filter(g => g.sourceEventId)
      .map(g => [String(g.sourceEventId), g] as const)
  );

  return localGames.map(local => {
    const sourceId = normalizeSourceEventId(local.sourceEventId);
    const nfl = sourceId ? bySource.get(sourceId) : undefined;
    return classifyNflResultSync(local, nfl, nowMs);
  });
}

export function applyCandidatesFromPreview(rows: NflSyncPreviewRow[]): NflSyncPreviewRow[] {
  return rows.filter(row => row.outcome === "willUpdate");
}

export type RevalidateApplyResult =
  | { ok: true; awayScore: number; homeScore: number }
  | {
      ok: false;
      reason:
        | "became_final"
        | "too_recent"
        | "incomplete_preview"
        | "missing_game"
        | "invalid_kickoff"
        | "invalid_now"
        | "identity_mismatch";
    };

/**
 * Pure gate used immediately before updateDoc.
 * Skips if the live Firestore game became final after Check, identity drifted,
 * timing is invalid, or the 8h gate fails.
 */
export function revalidateApplyCandidate(
  liveLocal: LocalGameForSync | null | undefined,
  previewRow: NflSyncPreviewRow,
  nowMs: number
): RevalidateApplyResult {
  if (!liveLocal) return { ok: false, reason: "missing_game" };

  const liveSource = normalizeSourceEventId(liveLocal.sourceEventId);
  const previewSource = normalizeSourceEventId(previewRow.sourceEventId);
  if (liveLocal.id !== previewRow.localGameId || liveSource !== previewSource) {
    return { ok: false, reason: "identity_mismatch" };
  }

  if (liveLocal.status === "final") return { ok: false, reason: "became_final" };

  if (
    previewRow.outcome !== "willUpdate" ||
    !isNonNegativeIntegerScore(previewRow.applyAwayScore) ||
    !isNonNegativeIntegerScore(previewRow.applyHomeScore)
  ) {
    return { ok: false, reason: "incomplete_preview" };
  }

  if (!Number.isFinite(liveLocal.startTimeMs)) {
    return { ok: false, reason: "invalid_kickoff" };
  }
  if (!Number.isFinite(nowMs)) {
    return { ok: false, reason: "invalid_now" };
  }

  const ageMs = nowMs - liveLocal.startTimeMs;
  if (ageMs < NFL_RESULT_SYNC_MIN_AGE_MS) {
    return { ok: false, reason: "too_recent" };
  }

  return {
    ok: true,
    awayScore: previewRow.applyAwayScore,
    homeScore: previewRow.applyHomeScore,
  };
}

export function summarizeNflSyncPreview(rows: NflSyncPreviewRow[]) {
  const counts: Record<NflSyncOutcome, number> = {
    willUpdate: 0,
    alreadyMatches: 0,
    conflict: 0,
    noScoreYet: 0,
    tooRecent: 0,
    invalidKickoff: 0,
    unmatched: 0,
  };
  for (const row of rows) counts[row.outcome]++;
  return counts;
}
