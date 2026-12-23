import { winnerTeamId } from "./scoring";
import { compareStandings } from "./standingsRank";
import {
  computeStandingMetrics,
  countableRoundIdsForSeason,
  filterSeasonStandingsGames,
  isRoundInStandings,
  type StandingMetrics,
} from "./standingsScope";
import { materializeGame, roundState } from "./testClock";
import type { SeasonChartPoint } from "./seasonChartTooltip";

export type StandingsProfile = {
  id: string;
  displayName?: string;
  hidden?: boolean;
  deleted?: boolean;
};

export type StandingsPick = {
  userId: string;
  gameId: string;
  selectedTeamId: string;
};

export type StandingsGame = {
  id: string;
  seasonId: string;
  roundId: string;
  awayTeamId: string;
  homeTeamId: string;
  awayScore: number | null;
  homeScore: number | null;
  status?: string;
  startTime: { toMillis: () => number };
  resultRevealAt?: { toMillis: () => number };
  historicalFinal?: boolean;
  historicalAwayScore?: number;
  historicalHomeScore?: number;
  source?: string;
};

export type StandingsRound = {
  id: string;
  seasonId: string;
  number: number;
  name?: string;
  published?: boolean;
  testOpenAt?: { toMillis: () => number };
};

export type StandingsSeason = {
  id: string;
  year?: number;
  mode?: string;
  testNow?: { toMillis: () => number };
};

/** Current Standings directory filter: hide hidden players; deleted players are not excluded here. */
export function visibleStandingsProfiles<T extends StandingsProfile>(profiles: T[]): T[] {
  return profiles.filter(profile => profile.hidden !== true);
}

export function pickMapFromRows(picks: StandingsPick[]) {
  return Object.fromEntries(
    picks.map(pick => [`${pick.userId}_${pick.gameId}`, pick])
  ) as Record<string, StandingsPick>;
}

export function buildStandingsRows<T extends StandingsProfile>(
  profiles: T[],
  visibleGames: Array<StandingsGame>,
  pickMap: Record<string, { selectedTeamId: string } | undefined>
): Array<T & StandingMetrics> {
  return profiles
    .map(profile => {
      const picksByGameId = Object.fromEntries(
        visibleGames.map(game => {
          const pick = pickMap[`${profile.id}_${game.id}`];
          return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
        })
      );
      return { ...profile, ...computeStandingMetrics(visibleGames, picksByGameId) };
    })
    .sort(compareStandings);
}

export function computeSeasonRankMovement(opts: {
  seasonId: string;
  season: StandingsSeason;
  standings: Array<StandingsProfile & { points: number; attempts: number; accuracy: number }>;
  rounds: StandingsRound[];
  games: StandingsGame[];
  profiles: StandingsProfile[];
  pickMap: Record<string, { selectedTeamId: string } | undefined>;
  effectiveNow: number;
  countableRoundIds: Set<string>;
}): Record<string, number> {
  const {
    seasonId,
    season,
    standings,
    rounds,
    games,
    profiles,
    pickMap,
    effectiveNow,
    countableRoundIds,
  } = opts;

  if (!seasonId || !season || !standings.length) return {};

  const roundNumberById = Object.fromEntries(
    rounds.filter(round => round.seasonId === seasonId).map(round => [round.id, Number(round.number) || 0])
  );
  const finalSeasonGames = filterSeasonStandingsGames(games, {
    seasonId,
    effectiveNow,
    countableRoundIds,
  })
    .map(game => materializeGame(game, season))
    .filter(game => {
      const winner = winnerTeamId(game);
      return winner !== undefined && winner !== null;
    });

  const latestWeek = Math.max(0, ...finalSeasonGames.map(game => roundNumberById[game.roundId] || 0));
  if (latestWeek <= 1) return Object.fromEntries(standings.map(row => [row.id, 0]));

  const previousGames = finalSeasonGames.filter(
    game => (roundNumberById[game.roundId] || 0) < latestWeek
  );
  const previousRows = profiles
    .map(profile => {
      const picksByGameId = Object.fromEntries(
        previousGames.map(game => {
          const pick = pickMap[`${profile.id}_${game.id}`];
          return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
        })
      );
      const metrics = computeStandingMetrics(previousGames, picksByGameId);
      return {
        ...profile,
        points: metrics.points,
        attempts: metrics.attempts,
        accuracy: metrics.accuracy,
      };
    })
    .sort(compareStandings);

  const previousRank = Object.fromEntries(previousRows.map((row, index) => [row.id, index + 1]));
  return Object.fromEntries(
    standings.map((row, index) => {
      const current = index + 1;
      const previous = previousRank[row.id] ?? current;
      return [row.id, previous - current];
    })
  );
}

export function buildSeasonChartSeries(opts: {
  seasonId: string;
  season: StandingsSeason;
  rounds: StandingsRound[];
  games: StandingsGame[];
  profiles: StandingsProfile[];
  selectedChartPlayers: string[];
  pickMap: Record<string, { selectedTeamId: string } | undefined>;
}): Array<{ id: string; name: string; points: SeasonChartPoint[] }> {
  const { seasonId, season, rounds, games, profiles, selectedChartPlayers, pickMap } = opts;
  if (!seasonId || !season) return [];

  const seasonRounds = rounds
    .filter(round => round.seasonId === seasonId)
    .sort((a, b) => a.number - b.number);

  return profiles
    .filter(profile => selectedChartPlayers.includes(profile.id))
    .map(profile => {
      const points = Array.from({ length: 18 }, (_, index) => {
        const week = index + 1;
        const round = seasonRounds.find(item => item.number === week);
        if (!round) {
          return {
            week,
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

        if (!isRoundInStandings(round, season)) {
          return {
            week,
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

        const rawRoundGames = games.filter(game => game.roundId === round.id);
        if (!rawRoundGames.length) {
          return {
            week,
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

        const state = roundState(round, rawRoundGames, season);
        if (state !== "COMPLETED") {
          return {
            week,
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

        const materialized = rawRoundGames.map(game => materializeGame(game, season));
        const scorable = materialized.filter(game => {
          const winner = winnerTeamId(game);
          return winner !== undefined && winner !== null;
        });

        let correct = 0;
        let attempts = 0;
        for (const game of scorable) {
          const pick = pickMap[`${profile.id}_${game.id}`];
          if (!pick) continue;
          attempts++;
          if (pick.selectedTeamId === winnerTeamId(game)) correct++;
        }

        const gamesPlayed = scorable.length;
        const wrong = attempts - correct;
        const missedCount = Math.max(0, gamesPlayed - attempts);
        const accuracy = attempts ? (correct / attempts) * 100 : 0;
        const participation = gamesPlayed ? (attempts / gamesPlayed) * 100 : 0;

        if (attempts === 0) {
          return {
            week,
            correct: null,
            wrong,
            missedCount,
            picksMade: attempts,
            gamesPlayed,
            accuracy,
            participation,
            missed: true,
            future: false,
          };
        }
        return {
          week,
          correct,
          wrong,
          missedCount,
          picksMade: attempts,
          gamesPlayed,
          accuracy,
          participation,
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

export function seasonVisibleGames(opts: {
  games: StandingsGame[];
  rounds: StandingsRound[];
  seasonId: string;
  season: StandingsSeason;
  effectiveNow: number;
}) {
  const countableRoundIds = countableRoundIdsForSeason(opts.rounds, opts.seasonId, opts.season);
  return filterSeasonStandingsGames(opts.games, {
    seasonId: opts.seasonId,
    effectiveNow: opts.effectiveNow,
    countableRoundIds,
  }).map(game => materializeGame(game, opts.season));
}

export function weekVisibleGames(opts: {
  games: StandingsGame[];
  roundId: string;
  season: StandingsSeason;
  effectiveNow: number;
}) {
  return opts.games
    .filter(game => game.roundId === opts.roundId && game.startTime.toMillis() <= opts.effectiveNow)
    .map(game => materializeGame(game, opts.season));
}
