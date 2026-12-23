import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  cacheContainsPickSelections,
  computeWeeklyCacheDoc,
  deriveSeasonChartFromCache,
  deriveSeasonStandingsFromCache,
  deriveWeekStandingsFromCache,
} from "../lib/standingsWeeklyCache";
import {
  buildSeasonChartSeries,
  buildStandingsRows,
  computeSeasonRankMovement,
  pickMapFromRows,
  seasonVisibleGames,
  visibleStandingsProfiles,
  weekVisibleGames,
} from "../lib/standingsView";
import { countableRoundIdsForSeason } from "../lib/standingsScope";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 23, 18);

function ts(ms: number) {
  return { toMillis: () => ms };
}

const liveSeason = { id: "live", year: 2026, mode: "live" as const };
const profiles = [
  { id: "p1", displayName: "Player 01" },
  { id: "p2", displayName: "Player 02" },
  { id: "hidden", displayName: "Hidden Player", hidden: true },
];

function round(id: string, number: number) {
  return { id, number, seasonId: "live", name: `Week ${number}`, published: true };
}

function game(id: string, roundId: string, startMs: number, awayScore: number | null, homeScore: number | null, status = "final") {
  return {
    id,
    seasonId: "live",
    roundId,
    awayTeamId: "away",
    homeTeamId: "home",
    startTime: ts(startMs),
    awayScore,
    homeScore,
    status,
  };
}

describe("weekly standings cache derivation", () => {
  const rounds = [round("w1", 1), round("w2", 2)];
  const games = [
    game("w1g1", "w1", NOW - 8 * DAY, 24, 17),
    game("w1g2", "w1", NOW - 8 * DAY + HOUR, 10, 20),
    game("w2g1", "w2", NOW - DAY, 24, 17),
    game("w2g2", "w2", NOW + DAY, null, null, "scheduled"),
  ];
  const picks = [
    { userId: "p1", gameId: "w1g1", selectedTeamId: "away" },
    { userId: "p1", gameId: "w1g2", selectedTeamId: "home" },
    { userId: "p2", gameId: "w1g1", selectedTeamId: "home" },
    { userId: "p1", gameId: "w2g1", selectedTeamId: "away" },
    { userId: "p2", gameId: "w2g1", selectedTeamId: "away" },
    { userId: "p1", gameId: "w2g2", selectedTeamId: "away" },
    { userId: "hidden", gameId: "w1g1", selectedTeamId: "away" },
  ];

  const weeks = rounds.map(item =>
    computeWeeklyCacheDoc({
      season: liveSeason,
      round: item,
      games,
      picks,
      profiles,
      revision: 1,
    })
  );

  it("matches current week, season, movement and chart calculations", () => {
    const pickMap = pickMapFromRows(picks);
    const visible = visibleStandingsProfiles(profiles);
    const weekGames = weekVisibleGames({
      games,
      roundId: "w1",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const oldWeek = buildStandingsRows(visible, weekGames, pickMap);
    const newWeek = deriveWeekStandingsFromCache({ cache: weeks[0], profiles });
    assert.deepEqual(
      newWeek.map(row => [row.id, row.points, row.attempts, row.missed, row.rank]),
      oldWeek.map((row, index) => [row.id, row.points, row.attempts, row.missed, index + 1])
    );

    const seasonGames = seasonVisibleGames({
      games,
      rounds,
      seasonId: "live",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const oldSeason = buildStandingsRows(visible, seasonGames, pickMap);
    const newSeason = deriveSeasonStandingsFromCache({ weeks, profiles });
    assert.deepEqual(
      newSeason.map(row => [row.id, row.points, row.attempts, row.missed, row.rank]),
      oldSeason.map((row, index) => [row.id, row.points, row.attempts, row.missed, index + 1])
    );

    const oldMovement = computeSeasonRankMovement({
      seasonId: "live",
      season: liveSeason,
      standings: oldSeason,
      rounds,
      games,
      profiles: visible,
      pickMap,
      effectiveNow: NOW,
      countableRoundIds: countableRoundIdsForSeason(rounds, "live", liveSeason),
    });
    assert.deepEqual(
      Object.fromEntries(newSeason.map(row => [row.id, row.movement])),
      oldMovement
    );

    const oldChart = buildSeasonChartSeries({
      seasonId: "live",
      season: liveSeason,
      rounds,
      games,
      profiles: visible,
      selectedChartPlayers: visible.map(row => row.id),
      pickMap,
    });
    const newChart = deriveSeasonChartFromCache({
      weeks,
      profiles,
      selectedChartPlayers: visible.map(row => row.id),
    });
    assert.equal(newChart[0].points[0].correct, oldChart[0].points[0].correct);
    assert.equal(newChart[0].points[1].future, oldChart[0].points[1].future);
  });

  it("keeps active-week submitted pick counts and does not store selections", () => {
    assert.equal(weeks[1].weekCompleted, false);
    assert.equal(weeks[1].players.p1.submittedPicks, 2);
    assert.equal(weeks[1].players.p2.submittedPicks, 1);
    assert.equal(cacheContainsPickSelections(weeks[0]), false);
    assert.equal(cacheContainsPickSelections(weeks[1]), false);
  });

  it("excludes hidden players from derived standings", () => {
    const rows = deriveSeasonStandingsFromCache({ weeks, profiles });
    assert.equal(rows.some(row => row.id === "hidden"), false);
  });
});
