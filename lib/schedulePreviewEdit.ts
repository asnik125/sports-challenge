import { TEST_GAME_RESULT_DELAY_MS } from "@/lib/testClock";
import {
  formatVancouverKickoff,
  toVancouverDateTimeLocal,
  vancouverDateTimeLocalToIso,
} from "@/lib/vancouverTime";

export type SchedulePreviewKickoff = {
  sourceEventId: string;
  startTime: string;
  /** ISO kickoff from the schedule provider when the preview was loaded. */
  originalStartTime: string;
  kickoffEdited?: boolean;
};

export function withOriginalKickoffs<T extends { startTime: string }>(
  games: T[]
): Array<T & { originalStartTime: string; kickoffEdited: boolean }> {
  return games.map(game => ({
    ...game,
    originalStartTime: game.startTime,
    kickoffEdited: false,
  }));
}

export function isPreviewKickoffEdited(
  startTime: string,
  originalStartTime: string
): boolean {
  return startTime !== originalStartTime;
}

export function buildKickoffRevealFields(startTimeIso: string): {
  startMs: number;
  resultRevealAtMs: number;
} | null {
  const startMs = new Date(startTimeIso).getTime();
  if (!Number.isFinite(startMs)) return null;
  return {
    startMs,
    resultRevealAtMs: startMs + TEST_GAME_RESULT_DELAY_MS,
  };
}

export type PreviewKickoffDrafts = Record<string, string>;

export type ApplyPreviewKickoffResult<T extends SchedulePreviewKickoff> =
  | { ok: true; games: T[] }
  | { ok: false; error: string };

/**
 * Apply Vancouver `datetime-local` drafts onto preview rows.
 * Unmentioned rows stay unchanged. Does not write Firestore.
 */
export function applyPreviewKickoffEdits<T extends SchedulePreviewKickoff>(
  games: T[],
  drafts: PreviewKickoffDrafts
): ApplyPreviewKickoffResult<T> {
  const next: T[] = [];

  for (const game of games) {
    if (!Object.prototype.hasOwnProperty.call(drafts, game.sourceEventId)) {
      next.push(game);
      continue;
    }

    const draft = drafts[game.sourceEventId];
    if (!String(draft || "").trim()) {
      return {
        ok: false,
        error: `Kickoff is required for ${game.sourceEventId}.`,
      };
    }

    const iso = vancouverDateTimeLocalToIso(draft);
    if (!iso) {
      return {
        ok: false,
        error: `Invalid kickoff for ${game.sourceEventId}. Use a valid Vancouver date and time.`,
      };
    }

    next.push({
      ...game,
      startTime: iso,
      kickoffEdited: isPreviewKickoffEdited(iso, game.originalStartTime),
    });
  }

  return { ok: true, games: next };
}

export function validatePreviewKickoffs(
  games: Array<{ sourceEventId: string; startTime: string; awayTeamId?: string; homeTeamId?: string; matchError?: string }>
): { ok: true } | { ok: false; error: string } {
  if (!games.length) return { ok: false, error: "Preview the selected week before importing." };

  for (const game of games) {
    if (!game.awayTeamId || !game.homeTeamId || game.matchError) {
      return { ok: false, error: "Fix team matching before importing." };
    }
    const fields = buildKickoffRevealFields(game.startTime);
    if (!fields) {
      return {
        ok: false,
        error: `Invalid kickoff for ${game.sourceEventId}. Edit the schedule before importing.`,
      };
    }
  }

  return { ok: true };
}

export function previewKickoffInputValue(startTimeIso: string): string {
  return toVancouverDateTimeLocal(startTimeIso) || "";
}

export function previewKickoffLabel(startTimeIso: string): string {
  return formatVancouverKickoff(startTimeIso);
}
