import { roundState } from "@/lib/testClock";

type RoundLike = {
  id: string;
  seasonId?: string;
  number?: number;
};

type GameLike = {
  roundId: string;
};

/**
 * Highest round.number in this season whose existing roundState is COMPLETED.
 * Display only: does not score games or decide which games belong in totals.
 * Returns null when no week in the season is COMPLETED yet.
 */
export function highestCompletedWeekNumber(
  rounds: RoundLike[],
  games: GameLike[],
  season: any,
  seasonId: string
): number | null {
  let highest: number | null = null;

  for (const round of rounds) {
    if (round.seasonId !== seasonId) continue;
    const weekNumber = Number(round.number);
    if (!Number.isInteger(weekNumber)) continue;

    const roundGames = games.filter(game => game.roundId === round.id);
    if (roundState(round, roundGames, season) !== "COMPLETED") continue;
    if (highest === null || weekNumber > highest) highest = weekNumber;
  }

  return highest;
}

/** Season standings card title. Omits the week clause until a week is COMPLETED. */
export function formatSeasonTotalHeading(
  year: string | number | null | undefined,
  completedWeek: number | null
): string {
  const base = `${year || ""} Season total`;
  if (completedWeek === null) return base;
  return `${base} (through completed Week ${completedWeek})`;
}
