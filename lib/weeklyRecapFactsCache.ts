import { rankPlayers } from "@/lib/standingsRank";
import { materializeGame, roundState, seasonNowMs } from "@/lib/testClock";
import {
  isVisibleRecapProfile,
  type PlayerRecapRow,
  type RecapGame,
  type RecapProfile,
  type RecapRound,
  type WeeklyRecapFacts,
  type LeaderGroup,
  type PerformanceGroup,
} from "@/lib/weeklyRecapFacts";
import type { WeeklyStandingsCacheDoc } from "@/lib/standingsWeeklyCache";

function displayNameOf(profile: RecapProfile): string {
  return profile.displayName || "Player";
}

function rowsFromWeek(
  profiles: RecapProfile[],
  week: WeeklyStandingsCacheDoc | undefined
): PlayerRecapRow[] {
  const rows = profiles.map(profile => {
    const metrics = week?.players[profile.id];
    return {
      id: profile.id,
      displayName: displayNameOf(profile),
      points: metrics?.points || 0,
      correct: metrics?.correct || 0,
      wrong: metrics?.wrong || 0,
      missed: metrics?.missed || 0,
      attempts: metrics?.attempts || 0,
      gamesPlayed: metrics?.gamesPlayed || 0,
      accuracy: metrics?.accuracy || 0,
      participation: metrics?.participation || 0,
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

function seasonRowsThroughWeek(
  profiles: RecapProfile[],
  weeks: WeeklyStandingsCacheDoc[],
  throughWeek: number
): PlayerRecapRow[] {
  const rows = profiles.map(profile => {
    let correct = 0;
    let attempts = 0;
    let gamesPlayed = 0;
    for (const week of weeks) {
      if (!week.countable || week.weekNumber > throughWeek) continue;
      const metrics = week.players[profile.id];
      correct += metrics?.correct || 0;
      attempts += metrics?.attempts || 0;
      gamesPlayed += metrics?.gamesPlayed || 0;
    }
    const missed = Math.max(0, gamesPlayed - attempts);
    return {
      id: profile.id,
      displayName: displayNameOf(profile),
      points: correct,
      correct,
      wrong: attempts - correct,
      missed,
      attempts,
      gamesPlayed,
      accuracy: attempts ? (correct / attempts) * 100 : 0,
      participation: gamesPlayed ? (attempts / gamesPlayed) * 100 : 0,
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
  if (!rows.length) return { tied: false, count: 0, points: 0, players: [] };
  const topPoints = Math.max(...rows.map(row => row.points));
  const players = rows
    .filter(row => row.points === topPoints)
    .map(row => ({
      playerId: row.playerId,
      displayName: row.displayName,
      displayRank: row.displayRank,
    }));
  return { tied: players.length > 1, count: players.length, points: topPoints, players };
}

function performanceKey(row: Pick<PlayerRecapRow, "points" | "attempts" | "accuracy">): string {
  return `${row.points}|${row.attempts}|${row.accuracy}`;
}

function performanceGroupFrom(
  rows: PlayerRecapRow[],
  mode: "best" | "worst"
): PerformanceGroup | null {
  if (!rows.length) return null;
  const sorted = [...rows].sort((a, b) =>
    mode === "best"
      ? b.points - a.points || b.accuracy - a.accuracy || b.attempts - a.attempts
      : a.points - b.points || a.accuracy - b.accuracy || a.attempts - b.attempts
  );
  const best = sorted[0];
  const key = performanceKey(best);
  const players = sorted
    .filter(row => performanceKey(row) === key)
    .map(row => ({ playerId: row.playerId, displayName: row.displayName }));
  return {
    tied: players.length > 1,
    count: players.length,
    points: best.points,
    attempts: best.attempts,
    accuracy: best.accuracy,
    sharedExactPerformance: true,
    players,
  };
}

export function recapFactsSourceKey(opts: {
  weeks: WeeklyStandingsCacheDoc[];
  weekNumber: number;
  profileRevision: number;
}): string {
  const revisions = opts.weeks
    .filter(week => week.weekNumber <= opts.weekNumber)
    .sort((a, b) => a.weekNumber - b.weekNumber)
    .map(week => `${week.roundId}:${week.revision}:${week.sourceFingerprint}`)
    .join("|");
  return `${opts.profileRevision}/${revisions}`;
}

export function buildWeeklyRecapFactsFromCache(opts: {
  round: RecapRound;
  season: { id: string; mode?: string; testNow?: { toMillis: () => number } };
  seasonRounds: RecapRound[];
  profiles: RecapProfile[];
  games: RecapGame[];
  weeks: WeeklyStandingsCacheDoc[];
}): WeeklyRecapFacts {
  const profiles = opts.profiles.filter(isVisibleRecapProfile);
  const weekNumber = Number(opts.round.number) || 0;
  const week = opts.weeks.find(item => item.roundId === opts.round.id);
  const rawWeekGames = opts.games.filter(game => game.roundId === opts.round.id);
  const effectiveNow = seasonNowMs(opts.season);
  const weekGames = rawWeekGames
    .filter(game => game.startTime.toMillis() <= effectiveNow)
    .map(game => materializeGame(game, opts.season) as RecapGame);

  const weeklyStandings = rowsFromWeek(profiles, week);
  const activeWeekly = weeklyStandings.filter(row => row.attempts > 0);
  const weeklyWinners =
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
  const scorableCount = weekGames.filter(
    game =>
      game.status === "final" &&
      game.awayScore !== null &&
      game.homeScore !== null &&
      game.awayScore !== game.homeScore
  ).length;
  const strongThreshold = scorableCount > 0 ? Math.ceil(scorableCount * 0.75) : Infinity;
  const weakThreshold = scorableCount > 0 ? Math.floor(scorableCount * 0.25) : -1;
  const unusuallyStrong = activeWeekly.filter(row => row.correct >= strongThreshold);
  const unusuallyWeak = activeWeekly.filter(row => row.correct <= weakThreshold && row.attempts > 0);

  const seasonStandingsThroughWeek = seasonRowsThroughWeek(profiles, opts.weeks, weekNumber);
  const seasonLeaders = leaderGroupFrom(seasonStandingsThroughWeek);

  let previousSeasonStandings: PlayerRecapRow[] | null = null;
  let previousSeasonLeaders: LeaderGroup | null = null;
  let seasonLeaderChanged: boolean | null = null;
  let biggestClimb: WeeklyRecapFacts["biggestClimb"] = null;
  let biggestDrop: WeeklyRecapFacts["biggestDrop"] = null;

  if (weekNumber > 1) {
    previousSeasonStandings = seasonRowsThroughWeek(profiles, opts.weeks, weekNumber - 1);
    previousSeasonLeaders = leaderGroupFrom(previousSeasonStandings);
    const prevLeaderIds = new Set((previousSeasonLeaders?.players || []).map(leader => leader.playerId));
    const currLeaderIds = new Set(seasonLeaders.players.map(leader => leader.playerId));
    seasonLeaderChanged =
      prevLeaderIds.size !== currLeaderIds.size ||
      [...prevLeaderIds].some(id => !currLeaderIds.has(id));
    const previousRank = Object.fromEntries(
      previousSeasonStandings.map(row => [row.playerId, row.displayRank])
    );
    const movements = seasonStandingsThroughWeek.map(row => {
      const prev = previousRank[row.playerId] ?? row.displayRank;
      return {
        playerId: row.playerId,
        displayName: row.displayName,
        previousDisplayRank: prev,
        currentDisplayRank: row.displayRank,
        delta: prev - row.displayRank,
      };
    });
    const climbs = movements.filter(item => item.delta > 0).sort((a, b) => b.delta - a.delta);
    const drops = movements.filter(item => item.delta < 0).sort((a, b) => a.delta - b.delta);
    biggestClimb = climbs[0] || null;
    biggestDrop = drops[0] || null;
  }

  let closeRaceAtTop: WeeklyRecapFacts["closeRaceAtTop"] = null;
  if (seasonStandingsThroughWeek.length >= 2) {
    const topPoints = seasonLeaders.points;
    const lowerTier = seasonStandingsThroughWeek.filter(row => row.points < topPoints);
    if (lowerTier.length > 0) {
      const nextPoints = Math.max(...lowerTier.map(row => row.points));
      const gapPoints = topPoints - nextPoints;
      if (gapPoints >= 1 && gapPoints <= 2) {
        closeRaceAtTop = {
          gapPoints,
          leaders: seasonLeaders,
          chasing: {
            tied: lowerTier.filter(row => row.points === nextPoints).length > 1,
            count: lowerTier.filter(row => row.points === nextPoints).length,
            points: nextPoints,
            players: lowerTier
              .filter(row => row.points === nextPoints)
              .map(row => ({
                playerId: row.playerId,
                displayName: row.displayName,
                displayRank: row.displayRank,
              })),
          },
        };
      }
    }
  }

  const participationStreaks = profiles
    .map(profile => {
      let streak = 0;
      for (let weekNo = weekNumber; weekNo >= 1; weekNo--) {
        const round = opts.seasonRounds.find(item => Number(item.number) === weekNo);
        if (!round) break;
        const cached = opts.weeks.find(item => item.roundId === round.id);
        if (!cached || !cached.weekCompleted) break;
        if ((cached.players[profile.id]?.attempts || 0) <= 0) break;
        streak++;
      }
      return {
        playerId: profile.id,
        displayName: displayNameOf(profile),
        consecutiveWeeksWithPicks: streak,
      };
    })
    .filter(row => row.consecutiveWeeksWithPicks >= 2)
    .sort((a, b) => b.consecutiveWeeksWithPicks - a.consecutiveWeeksWithPicks);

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
    seasonId: opts.round.seasonId,
    roundId: opts.round.id,
    roundName: opts.round.name || `Week ${weekNumber}`,
    gameCount: weekGames.length,
    finalGameCount: weekGames.filter(game => game.status === "final").length,
    tiedFinalGameCount: weekGames.filter(
      game =>
        game.status === "final" &&
        game.awayScore !== null &&
        game.homeScore !== null &&
        game.awayScore === game.homeScore
    ).length,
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

export function recapRoundState(round: RecapRound, games: RecapGame[], season: unknown) {
  return roundState(round, games, season);
}
