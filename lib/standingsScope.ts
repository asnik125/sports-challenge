import { seasonNowMs } from "./testClock";
import { winnerTeamId, type GameLike } from "./scoring";

/** Rounds that may affect week/season standings (same rules as the week dropdown). */
export function isRoundInStandings(round: any, season: any): boolean {
  if (!season) return false;
  if (season.mode === "test") {
    const now = seasonNowMs(season);
    return !!round.testOpenAt?.toMillis && round.testOpenAt.toMillis() <= now;
  }
  return round.published === true;
}

export function countableRoundIdsForSeason(
  rounds: Array<{ id: string; seasonId: string; published?: boolean; testOpenAt?: { toMillis: () => number } }>,
  seasonId: string,
  season: any
): Set<string> {
  return new Set(
    rounds
      .filter(r => r.seasonId === seasonId && isRoundInStandings(r, season))
      .map(r => r.id)
  );
}

export type SeasonGameLike = {
  id: string;
  seasonId: string;
  roundId: string;
  startTime: { toMillis: () => number };
} & GameLike;

/** Season-mode games that may affect standings (kickoff passed + round countable). */
export function filterSeasonStandingsGames<T extends SeasonGameLike>(
  games: T[],
  opts: {
    seasonId: string;
    effectiveNow: number;
    countableRoundIds: Set<string>;
  }
): T[] {
  return games.filter(
    g =>
      g.seasonId === opts.seasonId &&
      opts.countableRoundIds.has(g.roundId) &&
      g.startTime.toMillis() <= opts.effectiveNow
  );
}

export type StandingMetrics = {
  points: number;
  correct: number;
  wrong: number;
  missed: number;
  attempts: number;
  gamesPlayed: number;
  accuracy: number;
  participation: number;
};

/**
 * Same scoring math as standings page: only final non-tie games count toward
 * Missed / Participation / points.
 */
export function computeStandingMetrics(
  games: Array<GameLike & { id: string }>,
  picksByGameId: Record<string, { selectedTeamId: string } | undefined>
): StandingMetrics {
  const finalNonTie = games.filter(g => {
    const w = winnerTeamId(g);
    return w !== undefined && w !== null;
  });

  let correct = 0;
  let attempts = 0;
  for (const game of finalNonTie) {
    const pick = picksByGameId[game.id];
    if (!pick) continue;
    attempts++;
    if (pick.selectedTeamId === winnerTeamId(game)) correct++;
  }

  const gamesPlayed = finalNonTie.length;
  const wrong = attempts - correct;
  const missed = Math.max(0, gamesPlayed - attempts);
  const accuracy = attempts ? (correct / attempts) * 100 : 0;
  const participation = gamesPlayed ? (attempts / gamesPlayed) * 100 : 0;

  return {
    points: correct,
    correct,
    wrong,
    missed,
    attempts,
    gamesPlayed,
    accuracy,
    participation,
  };
}

/**
 * Count picks submitted for the given games (any status). Does not score
 * correctness — used for Week "Picks Made" before the round is COMPLETED.
 */
export function countSubmittedPicks(
  games: Array<{ id: string }>,
  picksByGameId: Record<string, { selectedTeamId: string } | undefined>
): number {
  let count = 0;
  for (const game of games) {
    if (picksByGameId[game.id]) count++;
  }
  return count;
}

/**
 * Week standings "Picks Made" cell: before COMPLETED show submitted pick count
 * (green when every game in the week has a pick). After COMPLETED keep scored
 * attempts from computeStandingMetrics — no green highlight.
 */
export function weekStandingsPicksMadeDisplay(opts: {
  weekCompleted: boolean;
  gamesInWeek: number;
  submittedPicks: number;
  scoredAttempts: number;
}): { value: number; showComplete: boolean } {
  if (opts.weekCompleted) {
    return { value: opts.scoredAttempts, showComplete: false };
  }
  const gamesInWeek = opts.gamesInWeek;
  const value = opts.submittedPicks;
  return {
    value,
    showComplete: gamesInWeek > 0 && value === gamesInWeek,
  };
}
