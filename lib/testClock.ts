export const TEST_GAME_RESULT_DELAY_MS = 4 * 60 * 60 * 1000;

export function seasonNowMs(season: any): number {
  if (season?.mode === "test" && season?.testNow?.toMillis) {
    return season.testNow.toMillis();
  }
  return Date.now();
}

export function materializeGame(game: any, season: any) {
  if (season?.mode !== "test") return game;

  const now = seasonNowMs(season);
  const revealAt = game.resultRevealAt?.toMillis?.()
    ?? (game.startTime?.toMillis?.() ?? 0) + TEST_GAME_RESULT_DELAY_MS;

  if (
    now >= revealAt &&
    game.historicalFinal === true &&
    Number.isInteger(game.historicalAwayScore) &&
    Number.isInteger(game.historicalHomeScore)
  ) {
    return {
      ...game,
      status: "final",
      awayScore: game.historicalAwayScore,
      homeScore: game.historicalHomeScore,
    };
  }

  return {
    ...game,
    status: game.status === "final" && game.source !== "espn" ? "final" : "scheduled",
    awayScore: game.status === "final" && game.source !== "espn" ? game.awayScore : null,
    homeScore: game.status === "final" && game.source !== "espn" ? game.homeScore : null,
  };
}

export function roundState(round: any, games: any[], season: any): "UPCOMING" | "OPEN" | "IN PROGRESS" | "COMPLETED" {
  if (!games.length) return "UPCOMING";
  const now = seasonNowMs(season);
  const starts = games.map(g => g.startTime.toMillis());
  const ends = games.map(g => g.resultRevealAt?.toMillis?.() ?? g.startTime.toMillis() + TEST_GAME_RESULT_DELAY_MS);
  const first = Math.min(...starts);
  const last = Math.max(...ends);
  const openAt = round.testOpenAt?.toMillis?.() ?? first;
  if (now < openAt) return "UPCOMING";
  if (now < first) return "OPEN";
  if (now < last) return "IN PROGRESS";
  return "COMPLETED";
}
