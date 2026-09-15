/**
 * Shared standings ranking — same order as the Standings page:
 * points DESC → attempts DESC → accuracy DESC → displayName ASC.
 */
export type RankableStanding = {
  id: string;
  displayName?: string;
  points: number;
  attempts: number;
  accuracy: number;
};

export function compareStandings(a: RankableStanding, b: RankableStanding): number {
  return (
    b.points - a.points ||
    b.attempts - a.attempts ||
    b.accuracy - a.accuracy ||
    String(a.displayName || "").localeCompare(String(b.displayName || ""))
  );
}

export function rankPlayers<T extends RankableStanding>(
  rows: T[]
): Array<T & { rank: number }> {
  return [...rows].sort(compareStandings).map((row, index) => ({
    ...row,
    rank: index + 1,
  }));
}
