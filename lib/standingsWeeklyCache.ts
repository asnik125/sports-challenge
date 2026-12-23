import { compareStandings } from "./standingsRank";
import {
  computeStandingMetrics,
  countSubmittedPicks,
  countableRoundIdsForSeason,
  isRoundInStandings,
  type StandingMetrics,
} from "./standingsScope";
import { winnerTeamId } from "./scoring";
import {
  materializeGame,
  roundState,
  seasonNowMs,
} from "./testClock";
import type { SeasonChartPoint } from "./seasonChartTooltip";
import { serializeStandingsGame } from "./standingsCacheSession";
import {
  visibleStandingsProfiles,
  type StandingsGame,
  type StandingsPick,
  type StandingsProfile,
  type StandingsRound,
  type StandingsSeason,
} from "./standingsView";

export const STANDINGS_CACHE_SCHEMA_VERSION = 3;
export const STANDINGS_CACHE_COLLECTION = "standingsCache";

export type WeeklyCachePlayerMetrics = StandingMetrics & {
  submittedPicks: number;
};

export type WeeklyStandingsCacheDoc = {
  schemaVersion: number;
  seasonId: string;
  roundId: string;
  weekNumber: number;
  revision: number;
  mode: string;
  countable: boolean;
  roundState: "UPCOMING" | "OPEN" | "IN PROGRESS" | "COMPLETED";
  weekCompleted: boolean;
  gamesInWeek: number;
  players: Record<string, WeeklyCachePlayerMetrics>;
  sourceFingerprint: string;
  clockMs: number;
  nextKickoffMs: number | null;
  pickCount: number;
  games: Array<{
    id: string;
    seasonId: string;
    roundId: string;
    awayTeamId: string;
    homeTeamId: string;
    awayScore: number | null;
    homeScore: number | null;
    status?: string;
    startTimeMs: number;
    resultRevealAtMs: number | null;
    historicalFinal?: boolean;
    historicalAwayScore?: number | null;
    historicalHomeScore?: number | null;
    source?: string;
  }>;
};

export type SeasonStandingsCacheMeta = {
  schemaVersion: number;
  seasonId: string;
  revision: number;
  mode: string;
  weekRoundIds: string[];
  weekRevisions: Record<string, number>;
  staleRoundIds: string[];
  pendingCount: number;
  profileRevision: number;
  stale: boolean;
  invalidationReasons: string[];
  lockUntilMs: number | null;
  lockOwner: string | null;
  recapFingerprint?: string;
  session?: {
    testToolsEnabled: boolean;
    directory: Array<{
      id: string;
      displayName: string;
      role: "player" | "admin";
      hidden: boolean;
      deleted: boolean;
    }>;
    seasons: Array<{
      id: string;
      year: number;
      mode: string;
      leagueId?: string;
      name?: string;
      active?: boolean;
      testNowMs: number | null;
    }>;
    rounds: Array<{
      id: string;
      seasonId: string;
      number: number;
      name: string;
      published: boolean;
      testOpenAtMs: number | null;
    }>;
    teams: Array<{
      id: string;
      name: string;
      abbreviation: string;
      leagueId?: string;
    }>;
    publishedRecap: { text: string; weekLabel: string; roundId: string } | null;
  };
};

export type DerivedStandingRow = StandingsProfile &
  StandingMetrics & {
    rank: number;
    movement?: number;
    submittedPicks?: number;
  };

function emptyMetrics(): WeeklyCachePlayerMetrics {
  return {
    points: 0,
    correct: 0,
    wrong: 0,
    missed: 0,
    attempts: 0,
    gamesPlayed: 0,
    accuracy: 0,
    participation: 0,
    submittedPicks: 0,
  };
}

function metricsFromTotals(totals: {
  correct: number;
  attempts: number;
  gamesPlayed: number;
}): StandingMetrics {
  const missed = Math.max(0, totals.gamesPlayed - totals.attempts);
  return {
    points: totals.correct,
    correct: totals.correct,
    wrong: totals.attempts - totals.correct,
    missed,
    attempts: totals.attempts,
    gamesPlayed: totals.gamesPlayed,
    accuracy: totals.attempts ? (totals.correct / totals.attempts) * 100 : 0,
    participation: totals.gamesPlayed ? (totals.attempts / totals.gamesPlayed) * 100 : 0,
  };
}

export function weeklyCacheDocId(seasonId: string, roundId: string): string {
  return `${seasonId}__${roundId}`;
}

export function computeWeeklyCacheDoc(opts: {
  season: StandingsSeason;
  round: StandingsRound;
  games: StandingsGame[];
  picks: StandingsPick[];
  profiles: StandingsProfile[];
  revision: number;
}): WeeklyStandingsCacheDoc {
  const { season, round, games, picks, profiles, revision } = opts;
  const seasonId = season.id;
  const roundGames = games.filter(game => game.roundId === round.id && game.seasonId === seasonId);
  const effectiveNow = seasonNowMs(season);
  const materialized = roundGames.map(game => materializeGame(game, season));
  const visibleGames = materialized.filter(game => game.startTime.toMillis() <= effectiveNow);
  const state = roundGames.length ? roundState(round, roundGames, season) : "UPCOMING";
  const countable = isRoundInStandings(round, season);

  const picksByUserGame = new Map<string, StandingsPick>();
  for (const pick of picks) {
    if (pick.gameId && pick.userId) picksByUserGame.set(`${pick.userId}_${pick.gameId}`, pick);
  }

  const players: Record<string, WeeklyCachePlayerMetrics> = {};
  for (const profile of profiles) {
    const picksByGameId = Object.fromEntries(
      visibleGames.map(game => {
        const pick = picksByUserGame.get(`${profile.id}_${game.id}`);
        return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
      })
    );
    const submittedByGameId = Object.fromEntries(
      roundGames.map(game => {
        const pick = picksByUserGame.get(`${profile.id}_${game.id}`);
        return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
      })
    );
    const metrics = computeStandingMetrics(visibleGames, picksByGameId);
    players[profile.id] = {
      ...metrics,
      submittedPicks: countSubmittedPicks(roundGames, submittedByGameId),
    };
  }

  return {
    schemaVersion: STANDINGS_CACHE_SCHEMA_VERSION,
    seasonId,
    roundId: round.id,
    weekNumber: Number(round.number) || 0,
    revision,
    mode: season.mode === "test" ? "test" : "live",
    countable,
    roundState: state,
    weekCompleted: state === "COMPLETED",
    gamesInWeek: roundGames.length,
    players,
    sourceFingerprint: weekSourceFingerprint({
      season,
      round,
      games: roundGames,
    }),
    clockMs: effectiveNow,
    nextKickoffMs: nextKickoffAfter(roundGames, effectiveNow),
    pickCount: picks.filter(pick => roundGames.some(game => game.id === pick.gameId)).length,
    games: roundGames.map(game => serializeStandingsGame(game as any)),
  };
}

export function nextKickoffAfter(games: StandingsGame[], clockMs: number): number | null {
  const upcoming = games
    .map(game => game.startTime.toMillis())
    .filter(start => start > clockMs)
    .sort((a, b) => a - b);
  return upcoming.length ? upcoming[0] : null;
}

export function weekSourceFingerprint(opts: {
  season: StandingsSeason;
  round: StandingsRound;
  games: StandingsGame[];
}): string {
  const games = [...opts.games]
    .sort((a, b) => a.id.localeCompare(b.id))
    .map(game => [
      game.id,
      game.startTime?.toMillis?.() ?? 0,
      game.status ?? "",
      game.awayScore ?? "",
      game.homeScore ?? "",
      game.resultRevealAt?.toMillis?.() ?? "",
      game.historicalFinal === true ? 1 : 0,
      game.historicalAwayScore ?? "",
      game.historicalHomeScore ?? "",
    ].join(":"));
  return [
    opts.season.mode === "test" ? "test" : "live",
    opts.season.testNow?.toMillis?.() ?? "",
    opts.round.published === true ? 1 : 0,
    opts.round.testOpenAt?.toMillis?.() ?? "",
    games.join("|"),
  ].join("/");
}

export function weekCacheIsCurrent(opts: {
  week: WeeklyStandingsCacheDoc;
  meta: SeasonStandingsCacheMeta;
  season: StandingsSeason;
  round: StandingsRound;
  games: StandingsGame[];
  profileIds: string[];
}): boolean {
  const { week, meta, season, round, games, profileIds } = opts;
  if (meta.schemaVersion !== STANDINGS_CACHE_SCHEMA_VERSION) return false;
  if (meta.staleRoundIds.includes(week.roundId)) return false;
  if (meta.weekRevisions[week.roundId] !== week.revision) return false;
  const roundGames = games.filter(game => game.roundId === round.id);
  if (week.sourceFingerprint !== weekSourceFingerprint({ season, round, games: roundGames })) {
    return false;
  }
  const now = seasonNowMs(season);
  if (week.nextKickoffMs != null && now >= week.nextKickoffMs) return false;
  if (now > week.clockMs) {
    const newlyVisible = roundGames.some(game => {
      const start = game.startTime.toMillis();
      return start > week.clockMs && start <= now;
    });
    if (newlyVisible) return false;
  }
  return profileIds.every(id => week.players[id]);
}

export function weekCacheHitIsCurrent(opts: {
  week: WeeklyStandingsCacheDoc;
  meta: SeasonStandingsCacheMeta;
  season: StandingsSeason;
  profileIds: string[];
}): boolean {
  const { week, meta, season, profileIds } = opts;
  if (meta.schemaVersion !== STANDINGS_CACHE_SCHEMA_VERSION) return false;
  if (meta.pendingCount > 0) return false;
  if (meta.staleRoundIds.includes(week.roundId)) return false;
  if (meta.weekRevisions[week.roundId] !== week.revision) return false;
  const now = seasonNowMs(season);
  if (week.nextKickoffMs != null && now >= week.nextKickoffMs) return false;
  return profileIds.every(id => week.players[id]);
}

export function deriveWeekStandingsFromCache(opts: {
  cache: WeeklyStandingsCacheDoc;
  profiles: StandingsProfile[];
}): DerivedStandingRow[] {
  const profiles = visibleStandingsProfiles(opts.profiles);
  return profiles
    .map(profile => {
      const metrics = opts.cache.players[profile.id] || emptyMetrics();
      return {
        ...profile,
        ...metrics,
        submittedPicks: metrics.submittedPicks,
        rank: 0,
      };
    })
    .sort(compareStandings)
    .map((row, index) => ({ ...row, rank: index + 1 }));
}

function seasonTotalsFromWeeks(
  weeks: WeeklyStandingsCacheDoc[],
  playerId: string,
  throughWeek?: number
): StandingMetrics {
  let correct = 0;
  let attempts = 0;
  let gamesPlayed = 0;
  for (const week of weeks) {
    if (!week.countable) continue;
    if (throughWeek != null && week.weekNumber > throughWeek) continue;
    const metrics = week.players[playerId] || emptyMetrics();
    correct += metrics.correct;
    attempts += metrics.attempts;
    gamesPlayed += metrics.gamesPlayed;
  }
  return metricsFromTotals({ correct, attempts, gamesPlayed });
}

export function latestCompletedCacheWeek(weeks: WeeklyStandingsCacheDoc[]): number {
  return Math.max(
    0,
    ...weeks.filter(week => week.countable && week.weekCompleted).map(week => week.weekNumber)
  );
}

export function latestScoredCacheWeek(weeks: WeeklyStandingsCacheDoc[]): number {
  return Math.max(
    0,
    ...weeks
      .filter(week => week.countable && Object.values(week.players).some(player => player.gamesPlayed > 0))
      .map(week => week.weekNumber)
  );
}

export function deriveSeasonStandingsFromCache(opts: {
  weeks: WeeklyStandingsCacheDoc[];
  profiles: StandingsProfile[];
}): DerivedStandingRow[] {
  const profiles = visibleStandingsProfiles(opts.profiles);
  const latestWeek = latestScoredCacheWeek(opts.weeks);
  const previousWeek = latestWeek > 1 ? latestWeek - 1 : 0;

  const currentRows = profiles
    .map(profile => ({
      ...profile,
      ...seasonTotalsFromWeeks(opts.weeks, profile.id),
    }))
    .sort(compareStandings);

  const previousRows =
    previousWeek <= 0
      ? []
      : profiles
          .map(profile => ({
            ...profile,
            ...seasonTotalsFromWeeks(opts.weeks, profile.id, previousWeek),
          }))
          .sort(compareStandings);
  const previousRank = Object.fromEntries(previousRows.map((row, index) => [row.id, index + 1]));

  return currentRows.map((row, index) => {
    const rank = index + 1;
    const previous = previousRank[row.id] ?? rank;
    return {
      ...row,
      rank,
      movement: latestWeek <= 1 ? 0 : previous - rank,
    };
  });
}

export function deriveSeasonChartFromCache(opts: {
  weeks: WeeklyStandingsCacheDoc[];
  profiles: StandingsProfile[];
  selectedChartPlayers: string[];
  totalWeeks?: number;
}): Array<{ id: string; name: string; points: SeasonChartPoint[] }> {
  const totalWeeks = opts.totalWeeks ?? 18;
  const weekByNumber = Object.fromEntries(opts.weeks.map(week => [week.weekNumber, week]));
  const profiles = visibleStandingsProfiles(opts.profiles).filter(profile =>
    opts.selectedChartPlayers.includes(profile.id)
  );

  return profiles.map(profile => {
    const points = Array.from({ length: totalWeeks }, (_, index) => {
      const weekNumber = index + 1;
      const week = weekByNumber[weekNumber];
      if (!week || !week.countable || !week.weekCompleted) {
        return {
          week: weekNumber,
          correct: null,
          wrong: 0,
          missedCount: 0,
          picksMade: 0,
          gamesPlayed: 0,
          accuracy: 0,
          participation: 0,
          missed: false,
          future: true,
        };
      }
      const metrics = week.players[profile.id] || emptyMetrics();
      if (metrics.attempts === 0) {
        return {
          week: weekNumber,
          correct: null,
          wrong: metrics.wrong,
          missedCount: metrics.missed,
          picksMade: metrics.attempts,
          gamesPlayed: metrics.gamesPlayed,
          accuracy: metrics.accuracy,
          participation: metrics.participation,
          missed: true,
          future: false,
        };
      }
      return {
        week: weekNumber,
        correct: metrics.correct,
        wrong: metrics.wrong,
        missedCount: metrics.missed,
        picksMade: metrics.attempts,
        gamesPlayed: metrics.gamesPlayed,
        accuracy: metrics.accuracy,
        participation: metrics.participation,
        missed: false,
        future: false,
      };
    });
    return {
      id: profile.id,
      name: profile.displayName || "Player",
      points,
    };
  });
}

export function cacheContainsPickSelections(cache: WeeklyStandingsCacheDoc): boolean {
  const serialized = JSON.stringify(cache);
  return /selectedTeamId/.test(serialized);
}

export function countableCacheWeeks(
  weeks: WeeklyStandingsCacheDoc[],
  rounds: StandingsRound[],
  season: StandingsSeason
): WeeklyStandingsCacheDoc[] {
  const countable = countableRoundIdsForSeason(rounds, season.id, season);
  return weeks.filter(week => countable.has(week.roundId));
}

export function weekHasFinalNonTie(games: StandingsGame[], season: StandingsSeason): boolean {
  return games.some(game => {
    const winner = winnerTeamId(materializeGame(game, season));
    return winner !== undefined && winner !== null;
  });
}
