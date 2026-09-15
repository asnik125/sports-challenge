import {
  computeStandingMetrics,
  countableRoundIdsForSeason,
  filterSeasonStandingsGames,
} from "@/lib/standingsScope";
import { materializeGame, roundState } from "@/lib/testClock";
import { rankPlayers } from "@/lib/standingsRank";

export type RecapProfile = {
  id: string;
  displayName?: string;
  hidden?: boolean;
  deleted?: boolean;
};

export type RecapPick = {
  userId: string;
  gameId: string;
  selectedTeamId: string;
};

export type RecapGame = {
  id: string;
  seasonId: string;
  roundId: string;
  status?: string;
  awayTeamId: string;
  homeTeamId: string;
  awayScore: number | null;
  homeScore: number | null;
  startTime: { toMillis: () => number };
  resultRevealAt?: { toMillis: () => number };
  historicalFinal?: boolean;
  historicalAwayScore?: number;
  historicalHomeScore?: number;
  source?: string;
};

export type RecapRound = {
  id: string;
  seasonId: string;
  number: number;
  name?: string;
  published?: boolean;
  testOpenAt?: { toMillis: () => number };
};

export type PlayerRecapRow = {
  playerId: string;
  displayName: string;
  /** Display/table order only — not an authoritative unique place when performance is tied. */
  displayRank: number;
  points: number;
  correct: number;
  wrong: number;
  missed: number;
  attempts: number;
  gamesPlayed: number;
  accuracy: number;
  participation: number;
};

export type TiedPlayerRef = {
  playerId: string;
  displayName: string;
};

export type PerformanceGroup = {
  tied: boolean;
  count: number;
  points: number;
  attempts: number;
  accuracy: number;
  /** True when every player in the group shares points/attempts/accuracy. */
  sharedExactPerformance: boolean;
  players: TiedPlayerRef[];
};

export type LeaderGroup = {
  tied: boolean;
  count: number;
  points: number;
  players: Array<TiedPlayerRef & { displayRank: number }>;
};

export type RankMovement = {
  playerId: string;
  displayName: string;
  previousDisplayRank: number;
  currentDisplayRank: number;
  delta: number;
};

export type WeeklyRecapFacts = {
  weekNumber: number;
  seasonId: string;
  roundId: string;
  roundName: string;
  gameCount: number;
  finalGameCount: number;
  tiedFinalGameCount: number;
  visiblePlayerCount: number;
  weeklyStandings: PlayerRecapRow[];
  weeklyWinners: LeaderGroup;
  bestActiveWeekly: PerformanceGroup | null;
  worstActiveWeekly: PerformanceGroup | null;
  missedWeekPlayers: TiedPlayerRef[];
  zeroCorrectWithPicks: Array<TiedPlayerRef & { attempts: number }>;
  unusuallyStrong: PlayerRecapRow[];
  unusuallyWeak: PlayerRecapRow[];
  seasonStandingsThroughWeek: PlayerRecapRow[];
  seasonLeaders: LeaderGroup;
  previousSeasonStandings: PlayerRecapRow[] | null;
  previousSeasonLeaders: LeaderGroup | null;
  seasonLeaderChanged: boolean | null;
  biggestClimb: RankMovement | null;
  biggestDrop: RankMovement | null;
  /**
   * Only when the top distinct point total is ahead of the next lower total by 1–2 points.
   * Null when leaders are tied on points (gap 0) — use seasonLeaders instead.
   */
  closeRaceAtTop: {
    gapPoints: number;
    leaders: LeaderGroup;
    chasing: LeaderGroup;
  } | null;
  participationStreaks: Array<{
    playerId: string;
    displayName: string;
    consecutiveWeeksWithPicks: number;
  }>;
  notableSignals: string[];
  narrativeGuards: {
    displayRankIsNotUniquePlaceWhenTied: true;
    treatZeroPointGapAsTie: true;
  };
};

export type RecapGenerationGate =
  | { ok: true; state: "COMPLETED"; nonFinalCount: 0 }
  | { ok: false; reason: string; state: string; nonFinalCount: number };

/** Same visibility as Standings: exclude hidden (and deleted) profiles. */
export function isVisibleRecapProfile(profile: RecapProfile): boolean {
  return profile.hidden !== true && profile.deleted !== true;
}

function displayNameOf(profile: RecapProfile): string {
  return profile.displayName || "Player";
}

function performanceKey(row: Pick<PlayerRecapRow, "points" | "attempts" | "accuracy">): string {
  return `${row.points}|${row.attempts}|${row.accuracy}`;
}

function picksForPlayer(
  games: Array<{ id: string }>,
  pickMap: Record<string, RecapPick | undefined>,
  playerId: string
): Record<string, { selectedTeamId: string } | undefined> {
  return Object.fromEntries(
    games.map(game => {
      const pick = pickMap[`${playerId}_${game.id}`];
      return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
    })
  );
}

function toPlayerRows(
  profiles: RecapProfile[],
  games: RecapGame[],
  pickMap: Record<string, RecapPick | undefined>
): PlayerRecapRow[] {
  const rows = profiles.map(profile => {
    const metrics = computeStandingMetrics(games, picksForPlayer(games, pickMap, profile.id));
    return {
      id: profile.id,
      displayName: displayNameOf(profile),
      points: metrics.points,
      correct: metrics.correct,
      wrong: metrics.wrong,
      missed: metrics.missed,
      attempts: metrics.attempts,
      gamesPlayed: metrics.gamesPlayed,
      accuracy: metrics.accuracy,
      participation: metrics.participation,
    };
  });

  return rankPlayers(rows).map(row => ({
    playerId: row.id,
    displayName: row.displayName,
    displayRank: row.rank,
    points: row.points,
    correct: row.correct,
    wrong: row.wrong,
    missed: row.missed,
    attempts: row.attempts,
    gamesPlayed: row.gamesPlayed,
    accuracy: row.accuracy,
    participation: row.participation,
  }));
}

function leaderGroupFrom(rows: PlayerRecapRow[]): LeaderGroup {
  if (!rows.length) {
    return { tied: false, count: 0, points: 0, players: [] };
  }
  const topPoints = Math.max(...rows.map(row => row.points));
  const players = rows
    .filter(row => row.points === topPoints)
    .map(row => ({
      playerId: row.playerId,
      displayName: row.displayName,
      displayRank: row.displayRank,
    }));
  return {
    tied: players.length > 1,
    count: players.length,
    points: topPoints,
    players,
  };
}

function performanceGroupFrom(
  active: PlayerRecapRow[],
  mode: "best" | "worst"
): PerformanceGroup | null {
  if (!active.length) return null;

  const targetPoints =
    mode === "best"
      ? Math.max(...active.map(r => r.points))
      : Math.min(...active.map(r => r.points));
  const group = active.filter(r => r.points === targetPoints);
  const sample = group[0];
  const sharedExactPerformance = group.every(r => performanceKey(r) === performanceKey(sample));
  return {
    tied: group.length > 1,
    count: group.length,
    points: sample.points,
    attempts: sharedExactPerformance ? sample.attempts : sample.attempts,
    accuracy: sharedExactPerformance ? sample.accuracy : sample.accuracy,
    sharedExactPerformance,
    players: group.map(r => ({ playerId: r.playerId, displayName: r.displayName })),
  };
}

/**
 * Generation is allowed only when the week is COMPLETED and every game
 * (after materializeGame) has status === "final". Final ties count as final.
 */
export function assertRecapGenerationAllowed(
  round: RecapRound,
  rawGames: RecapGame[],
  season: any
): RecapGenerationGate {
  const materialized = rawGames.map(game => materializeGame(game, season) as RecapGame);
  const state = roundState(round, rawGames, season);
  const nonFinal = materialized.filter(game => game.status !== "final");

  if (state !== "COMPLETED") {
    return {
      ok: false,
      reason: `Recap unavailable: week state is ${state}, not COMPLETED.`,
      state,
      nonFinalCount: nonFinal.length,
    };
  }

  if (!materialized.length) {
    return {
      ok: false,
      reason: "Recap unavailable: this week has no games.",
      state,
      nonFinalCount: 0,
    };
  }

  if (nonFinal.length > 0) {
    const n = nonFinal.length;
    return {
      ok: false,
      reason: `Recap unavailable: ${n} game${n === 1 ? "" : "s"} do${n === 1 ? "es" : ""} not have a final result yet.`,
      state,
      nonFinalCount: n,
    };
  }

  return { ok: true, state: "COMPLETED", nonFinalCount: 0 };
}

function buildParticipationStreaks(opts: {
  profiles: RecapProfile[];
  weekNumber: number;
  seasonRounds: RecapRound[];
  games: RecapGame[];
  season: any;
  pickMap: Record<string, RecapPick | undefined>;
  effectiveNow: number;
}): Array<{ playerId: string; displayName: string; consecutiveWeeksWithPicks: number }> {
  const { profiles, weekNumber, seasonRounds, games, season, pickMap, effectiveNow } = opts;
  if (weekNumber < 1) return [];

  const results: Array<{
    playerId: string;
    displayName: string;
    consecutiveWeeksWithPicks: number;
  }> = [];

  for (const profile of profiles) {
    let streak = 0;
    for (let week = weekNumber; week >= 1; week--) {
      const round = seasonRounds.find(r => Number(r.number) === week);
      if (!round) break;
      const weekGames = games
        .filter(g => g.roundId === round.id && g.startTime.toMillis() <= effectiveNow)
        .map(g => materializeGame(g, season) as RecapGame);
      if (!weekGames.length) break;
      if (roundState(round, games.filter(g => g.roundId === round.id), season) !== "COMPLETED") {
        break;
      }
      const metrics = computeStandingMetrics(
        weekGames,
        picksForPlayer(weekGames, pickMap, profile.id)
      );
      if (metrics.attempts <= 0) break;
      streak++;
    }
    if (streak >= 2) {
      results.push({
        playerId: profile.id,
        displayName: displayNameOf(profile),
        consecutiveWeeksWithPicks: streak,
      });
    }
  }

  return results.sort((a, b) => b.consecutiveWeeksWithPicks - a.consecutiveWeeksWithPicks);
}

/**
 * Build structured, precomputed facts for OpenAI. Does not invent narrative.
 * Reuses computeStandingMetrics and shared ranking — never a second scoring system.
 * Hidden/deleted players are excluded before any fact aggregation (same as Standings).
 */
export function buildWeeklyRecapFacts(input: {
  round: RecapRound;
  season: any;
  seasonRounds: RecapRound[];
  profiles: RecapProfile[];
  games: RecapGame[];
  picks: RecapPick[];
  effectiveNow: number;
}): WeeklyRecapFacts {
  const { round, season, seasonRounds, games, picks, effectiveNow } = input;
  const profiles = input.profiles.filter(isVisibleRecapProfile);
  const weekNumber = Number(round.number) || 0;
  const pickMap = Object.fromEntries(picks.map(p => [`${p.userId}_${p.gameId}`, p]));

  const rawWeekGames = games.filter(g => g.roundId === round.id);
  const weekGames = rawWeekGames
    .filter(g => g.startTime.toMillis() <= effectiveNow)
    .map(g => materializeGame(g, season) as RecapGame);

  const tiedFinalGameCount = weekGames.filter(
    g =>
      g.status === "final" &&
      g.awayScore !== null &&
      g.homeScore !== null &&
      g.awayScore === g.homeScore
  ).length;

  const weeklyStandings = toPlayerRows(profiles, weekGames, pickMap);
  const activeWeekly = weeklyStandings.filter(row => row.attempts > 0);

  const weeklyWinners: LeaderGroup =
    activeWeekly.length > 0
      ? leaderGroupFrom(activeWeekly)
      : { tied: false, count: 0, points: 0, players: [] };

  const bestActiveWeekly = performanceGroupFrom(activeWeekly, "best");
  const worstActiveWeekly = performanceGroupFrom(activeWeekly, "worst");

  const missedWeekPlayers = weeklyStandings
    .filter(row => row.attempts === 0)
    .map(row => ({ playerId: row.playerId, displayName: row.displayName }));

  const zeroCorrectWithPicks = weeklyStandings
    .filter(row => row.attempts > 0 && row.correct === 0)
    .map(row => ({
      playerId: row.playerId,
      displayName: row.displayName,
      attempts: row.attempts,
    }));

  const scorableCount = weekGames.filter(g => {
    return (
      g.status === "final" &&
      g.awayScore !== null &&
      g.homeScore !== null &&
      g.awayScore !== g.homeScore
    );
  }).length;
  const strongThreshold = scorableCount > 0 ? Math.ceil(scorableCount * 0.75) : Infinity;
  const weakThreshold = scorableCount > 0 ? Math.floor(scorableCount * 0.25) : -1;
  const unusuallyStrong = activeWeekly.filter(row => row.correct >= strongThreshold);
  const unusuallyWeak = activeWeekly.filter(
    row => row.correct <= weakThreshold && row.attempts > 0
  );

  const roundNumberById = Object.fromEntries(
    seasonRounds.map(r => [r.id, Number(r.number) || 0])
  );
  const standingsRoundIds = countableRoundIdsForSeason(seasonRounds, round.seasonId, season);
  const countableRoundIds = new Set(
    [...standingsRoundIds].filter(id => (roundNumberById[id] || 0) <= weekNumber)
  );

  const seasonGamesThroughWeek = filterSeasonStandingsGames(games, {
    seasonId: round.seasonId,
    effectiveNow,
    countableRoundIds,
  }).map(g => materializeGame(g, season) as RecapGame);

  const seasonStandingsThroughWeek = toPlayerRows(profiles, seasonGamesThroughWeek, pickMap);
  const seasonLeaders = leaderGroupFrom(seasonStandingsThroughWeek);

  let previousSeasonStandings: PlayerRecapRow[] | null = null;
  let previousSeasonLeaders: LeaderGroup | null = null;
  let seasonLeaderChanged: boolean | null = null;
  let biggestClimb: RankMovement | null = null;
  let biggestDrop: RankMovement | null = null;

  if (weekNumber > 1) {
    const previousGames = seasonGamesThroughWeek.filter(
      g => (roundNumberById[g.roundId] || 0) < weekNumber
    );
    previousSeasonStandings = toPlayerRows(profiles, previousGames, pickMap);
    previousSeasonLeaders = leaderGroupFrom(previousSeasonStandings);

    const prevLeaderIds = new Set((previousSeasonLeaders?.players || []).map(l => l.playerId));
    const currLeaderIds = new Set(seasonLeaders.players.map(l => l.playerId));
    seasonLeaderChanged =
      prevLeaderIds.size !== currLeaderIds.size ||
      [...prevLeaderIds].some(id => !currLeaderIds.has(id));

    const previousRank = Object.fromEntries(
      previousSeasonStandings.map(row => [row.playerId, row.displayRank])
    );

    const movements: RankMovement[] = seasonStandingsThroughWeek.map(row => {
      const prev = previousRank[row.playerId] ?? row.displayRank;
      return {
        playerId: row.playerId,
        displayName: row.displayName,
        previousDisplayRank: prev,
        currentDisplayRank: row.displayRank,
        delta: prev - row.displayRank,
      };
    });

    const climbs = movements.filter(m => m.delta > 0).sort((a, b) => b.delta - a.delta);
    const drops = movements.filter(m => m.delta < 0).sort((a, b) => a.delta - b.delta);
    biggestClimb = climbs[0] || null;
    biggestDrop = drops[0] || null;
  }

  let closeRaceAtTop: WeeklyRecapFacts["closeRaceAtTop"] = null;
  if (seasonStandingsThroughWeek.length >= 2) {
    const topPoints = seasonLeaders.points;
    const lowerTier = seasonStandingsThroughWeek.filter(row => row.points < topPoints);
    if (lowerTier.length > 0) {
      const nextPoints = Math.max(...lowerTier.map(r => r.points));
      const gapPoints = topPoints - nextPoints;
      // gap 0 cannot happen here (filtered < topPoints). Close race only when 1–2.
      if (gapPoints >= 1 && gapPoints <= 2) {
        closeRaceAtTop = {
          gapPoints,
          leaders: seasonLeaders,
          chasing: {
            tied: lowerTier.filter(r => r.points === nextPoints).length > 1,
            count: lowerTier.filter(r => r.points === nextPoints).length,
            points: nextPoints,
            players: lowerTier
              .filter(r => r.points === nextPoints)
              .map(r => ({
                playerId: r.playerId,
                displayName: r.displayName,
                displayRank: r.displayRank,
              })),
          },
        };
      }
    }
    // When everyone is tied at the top (no lower tier), closeRaceAtTop stays null —
    // seasonLeaders.tied carries the narrative.
  }

  const participationStreaks = buildParticipationStreaks({
    profiles,
    weekNumber,
    seasonRounds,
    games,
    season,
    pickMap,
    effectiveNow,
  });

  const notableSignals: string[] = [];
  if (weeklyWinners.count > 1) notableSignals.push("tied_weekly_winners");
  else if (weeklyWinners.count === 1) notableSignals.push("weekly_winner");
  if (bestActiveWeekly?.tied) notableSignals.push("tied_best_active_weekly");
  if (worstActiveWeekly?.tied) notableSignals.push("tied_worst_active_weekly");
  if (missedWeekPlayers.length) notableSignals.push("missed_week");
  if (zeroCorrectWithPicks.length) notableSignals.push("zero_correct_with_picks");
  if (unusuallyStrong.length) notableSignals.push("unusually_strong_week");
  if (unusuallyWeak.length) notableSignals.push("unusually_weak_week");
  if (seasonLeaders.tied) notableSignals.push("tied_season_leaders");
  if (seasonLeaderChanged === true) notableSignals.push("season_leader_changed");
  if (biggestClimb && biggestClimb.delta >= 2) notableSignals.push("big_rank_climb");
  if (biggestDrop && biggestDrop.delta <= -2) notableSignals.push("big_rank_drop");
  if (closeRaceAtTop) notableSignals.push("close_race_at_top");
  if (participationStreaks.length) notableSignals.push("participation_streaks");
  if (weekNumber === 1) notableSignals.push("week_one_no_prior_movement");

  return {
    weekNumber,
    seasonId: round.seasonId,
    roundId: round.id,
    roundName: round.name || `Week ${weekNumber}`,
    gameCount: weekGames.length,
    finalGameCount: weekGames.filter(g => g.status === "final").length,
    tiedFinalGameCount,
    visiblePlayerCount: profiles.length,
    weeklyStandings,
    weeklyWinners,
    bestActiveWeekly,
    worstActiveWeekly,
    missedWeekPlayers,
    zeroCorrectWithPicks,
    unusuallyStrong,
    unusuallyWeak,
    seasonStandingsThroughWeek,
    seasonLeaders,
    previousSeasonStandings,
    previousSeasonLeaders,
    seasonLeaderChanged,
    biggestClimb,
    biggestDrop,
    closeRaceAtTop,
    participationStreaks,
    notableSignals,
    narrativeGuards: {
      displayRankIsNotUniquePlaceWhenTied: true,
      treatZeroPointGapAsTie: true,
    },
  };
}
