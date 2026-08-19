export type GameLike = {
  status?: string;
  awayTeamId: string;
  homeTeamId: string;
  awayScore: number | null;
  homeScore: number | null;
};

export function winnerTeamId(game: GameLike): string | null | undefined {
  if (
    game.status !== "final" ||
    game.awayScore === null ||
    game.homeScore === null
  ) {
    return undefined;
  }

  if (game.awayScore === game.homeScore) return null;
  return game.awayScore > game.homeScore ? game.awayTeamId : game.homeTeamId;
}

export function pickOutcome(
  game: GameLike,
  selectedTeamId?: string
): "pending" | "missing" | "tie" | "correct" | "wrong" {
  if (!selectedTeamId) return "missing";
  const winner = winnerTeamId(game);
  if (winner === undefined) return "pending";
  if (winner === null) return "tie";
  return selectedTeamId === winner ? "correct" : "wrong";
}
