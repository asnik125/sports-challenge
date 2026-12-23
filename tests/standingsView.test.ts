import assert from "node:assert/strict";
import { describe, it } from "node:test";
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
const NOW = Date.UTC(2026, 8, 28, 18);

function ts(ms: number) {
  return { toMillis: () => ms };
}

const liveSeason = { id: "live", year: 2026, mode: "live" as const };
const testSeason = { id: "test", year: 2025, mode: "test" as const, testNow: ts(NOW) };

function round(id: string, number: number, seasonId: string, extra: Record<string, unknown> = {}) {
  return { id, number, seasonId, name: `Week ${number}`, published: true, ...extra };
}

function game(partial: {
  id: string;
  seasonId: string;
  roundId: string;
  startMs: number;
  awayScore: number;
  homeScore: number;
  status?: string;
}) {
  return {
    id: partial.id,
    seasonId: partial.seasonId,
    roundId: partial.roundId,
    awayTeamId: "away",
    homeTeamId: "home",
    awayScore: partial.awayScore,
    homeScore: partial.homeScore,
    status: partial.status ?? "final",
    startTime: ts(partial.startMs),
    resultRevealAt: ts(partial.startMs + 4 * HOUR),
  };
}

describe("Weekly and season standings", () => {
  const rounds = [round("w1", 1, "live"), round("w2", 2, "live")];
  const games = [
    game({ id: "w1g1", seasonId: "live", roundId: "w1", startMs: NOW - 14 * DAY, awayScore: 24, homeScore: 17 }),
    game({ id: "w1g2", seasonId: "live", roundId: "w1", startMs: NOW - 14 * DAY + HOUR, awayScore: 10, homeScore: 20 }),
    game({ id: "w2g1", seasonId: "live", roundId: "w2", startMs: NOW - 7 * DAY, awayScore: 21, homeScore: 14 }),
    game({ id: "w2g2", seasonId: "live", roundId: "w2", startMs: NOW - 7 * DAY + HOUR, awayScore: 17, homeScore: 17 }),
  ];
  const profiles = [
    { id: "alice", displayName: "Alice" },
    { id: "bob", displayName: "Bob" },
    { id: "cara", displayName: "Cara" },
  ];
  const picks = pickMapFromRows([
    { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
    { userId: "alice", gameId: "w1g2", selectedTeamId: "home" },
    { userId: "alice", gameId: "w2g1", selectedTeamId: "away" },
    { userId: "bob", gameId: "w1g1", selectedTeamId: "away" },
    { userId: "bob", gameId: "w2g1", selectedTeamId: "home" },
    { userId: "cara", gameId: "w1g1", selectedTeamId: "home" },
    { userId: "cara", gameId: "w1g2", selectedTeamId: "away" },
    { userId: "cara", gameId: "w2g1", selectedTeamId: "away" },
  ]);

  it("week standings score only started games in the selected round", () => {
    const visible = weekVisibleGames({
      games,
      roundId: "w2",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const rows = buildStandingsRows(profiles, visible, picks);
    assert.deepEqual(
      rows.map(row => [row.displayName, row.points, row.attempts, row.missed]),
      [
        ["Alice", 1, 1, 0],
        ["Cara", 1, 1, 0],
        ["Bob", 0, 1, 0],
      ]
    );
  });

  it("season standings accumulate completed non-tie games and apply ranking", () => {
    const visible = seasonVisibleGames({
      games,
      rounds,
      seasonId: "live",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const rows = buildStandingsRows(profiles, visible, picks);
    assert.equal(visible.length, 4);
    assert.deepEqual(
      rows.map(row => [row.displayName, row.points, row.attempts]),
      [
        ["Alice", 3, 3],
        ["Cara", 1, 3],
        ["Bob", 1, 2],
      ]
    );
  });

  it("tied games do not change season points or missed counts", () => {
    const visible = seasonVisibleGames({
      games,
      rounds,
      seasonId: "live",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const alice = buildStandingsRows(profiles, visible, picks).find(row => row.id === "alice")!;
    assert.equal(alice.gamesPlayed, 3);
    assert.equal(alice.missed, 0);
  });
});

describe("Season charts and rank movement", () => {
  const chartSeason = { id: "live", year: 2026, mode: "test" as const, testNow: ts(NOW) };
  const rounds = [
    round("w1", 1, "live", { testOpenAt: ts(NOW - 22 * DAY) }),
    round("w2", 2, "live", { testOpenAt: ts(NOW - 15 * DAY) }),
    round("w3", 3, "live", { testOpenAt: ts(NOW - 4 * HOUR) }),
  ];
  const games = [
    game({ id: "w1g1", seasonId: "live", roundId: "w1", startMs: NOW - 21 * DAY, awayScore: 24, homeScore: 17 }),
    game({ id: "w2g1", seasonId: "live", roundId: "w2", startMs: NOW - 14 * DAY, awayScore: 20, homeScore: 10 }),
    game({ id: "w3g1", seasonId: "live", roundId: "w3", startMs: NOW - 3 * HOUR, awayScore: 0, homeScore: 0, status: "scheduled" }),
  ];
  const profiles = [
    { id: "alice", displayName: "Alice" },
    { id: "bob", displayName: "Bob" },
  ];
  const picks = pickMapFromRows([
    { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
    { userId: "bob", gameId: "w1g1", selectedTeamId: "home" },
    { userId: "alice", gameId: "w2g1", selectedTeamId: "home" },
    { userId: "bob", gameId: "w2g1", selectedTeamId: "away" },
  ]);

  it("chart marks incomplete and future weeks as future, and records weekly correct counts", () => {
    const series = buildSeasonChartSeries({
      seasonId: "live",
      season: chartSeason,
      rounds,
      games,
      profiles,
      selectedChartPlayers: ["alice", "bob"],
      pickMap: picks,
    });
    const alice = series.find(row => row.id === "alice")!;
    assert.equal(alice.points[0].correct, 1);
    assert.equal(alice.points[0].future, false);
    assert.equal(alice.points[1].correct, 0);
    assert.equal(alice.points[2].future, true);
    assert.equal(alice.points[17].future, true);
    const bob = series.find(row => row.id === "bob")!;
    assert.equal(bob.points[0].correct, 0);
    assert.equal(bob.points[1].correct, 1);
  });

  it("completed week with no picks is marked Missed on the chart", () => {
    const series = buildSeasonChartSeries({
      seasonId: "live",
      season: chartSeason,
      rounds,
      games,
      profiles: [...profiles, { id: "dana", displayName: "Dana" }],
      selectedChartPlayers: ["dana"],
      pickMap: picks,
    });
    assert.equal(series[0].points[0].missed, true);
    assert.equal(series[0].points[0].correct, null);
  });

  it("rank movement compares current season rank with rank before the latest completed week", () => {
    const countableRoundIds = countableRoundIdsForSeason(rounds, "live", liveSeason);
    const visible = seasonVisibleGames({
      games,
      rounds,
      seasonId: "live",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const standings = buildStandingsRows(profiles, visible, picks);
    const movement = computeSeasonRankMovement({
      seasonId: "live",
      season: liveSeason,
      standings,
      rounds,
      games,
      profiles,
      pickMap: picks,
      effectiveNow: NOW,
      countableRoundIds,
    });
    // After week 1 Alice led. After week 2 Bob caught up on points but Alice still leads on attempts? 
    // Alice: week1 correct + week2 wrong = 1 point, 2 attempts
    // Bob: week1 wrong + week2 correct = 1 point, 2 attempts
    // Tie broken by accuracy then name: Alice before Bob.
    assert.equal(standings[0].id, "alice");
    assert.equal(movement.alice, 0);
    assert.equal(movement.bob, 0);
  });

  it("a player who takes the lead in the latest week shows upward movement", () => {
    const twoGames = [
      ...games,
      game({ id: "w2g2", seasonId: "live", roundId: "w2", startMs: NOW - 14 * DAY + HOUR, awayScore: 27, homeScore: 20 }),
    ];
    const latePickMap = pickMapFromRows([
      { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
      { userId: "bob", gameId: "w1g1", selectedTeamId: "home" },
      { userId: "alice", gameId: "w2g1", selectedTeamId: "home" },
      { userId: "bob", gameId: "w2g1", selectedTeamId: "away" },
      { userId: "bob", gameId: "w2g2", selectedTeamId: "away" },
    ]);
    const countableRoundIds = countableRoundIdsForSeason(rounds, "live", liveSeason);
    const visible = seasonVisibleGames({
      games: twoGames,
      rounds,
      seasonId: "live",
      season: liveSeason,
      effectiveNow: NOW,
    });
    const standings = buildStandingsRows(profiles, visible, latePickMap);
    const movement = computeSeasonRankMovement({
      seasonId: "live",
      season: liveSeason,
      standings,
      rounds,
      games: twoGames,
      profiles,
      pickMap: latePickMap,
      effectiveNow: NOW,
      countableRoundIds,
    });
    assert.equal(standings[0].id, "bob");
    assert.equal(movement.bob, 1);
    assert.equal(movement.alice, -1);
  });
});

describe("Player hiding, renaming and deletion visibility", () => {
  it("hidden players are excluded from the current Standings directory filter", () => {
    const visible = visibleStandingsProfiles([
      { id: "alice", displayName: "Alice", hidden: false },
      { id: "hidden", displayName: "Hidden", hidden: true },
      { id: "deleted", displayName: "Deleted player", hidden: false, deleted: true },
    ]);
    assert.deepEqual(visible.map(row => row.id), ["alice", "deleted"]);
  });

  it("renamed display names participate in alphabetical tie-breaks", () => {
    const games = [
      game({ id: "g1", seasonId: "live", roundId: "w1", startMs: NOW - DAY, awayScore: 24, homeScore: 17 }),
    ];
    const picks = pickMapFromRows([
      { userId: "a", gameId: "g1", selectedTeamId: "away" },
      { userId: "b", gameId: "g1", selectedTeamId: "away" },
    ]);
    const before = buildStandingsRows(
      [
        { id: "a", displayName: "Zed" },
        { id: "b", displayName: "Amy" },
      ],
      games,
      picks
    );
    assert.deepEqual(before.map(row => row.displayName), ["Amy", "Zed"]);

    const after = buildStandingsRows(
      [
        { id: "a", displayName: "Abe" },
        { id: "b", displayName: "Amy" },
      ],
      games,
      picks
    );
    assert.deepEqual(after.map(row => row.displayName), ["Abe", "Amy"]);
  });
});

describe("LIVE and TEST standings isolation", () => {
  it("TEST rounds stay out of standings until the Test Clock opens them", () => {
    const rounds = [
      round("t1", 1, "test", { published: false, testOpenAt: ts(NOW - DAY) }),
      round("t2", 2, "test", { published: false, testOpenAt: ts(NOW + DAY) }),
    ];
    const ids = countableRoundIdsForSeason(rounds, "test", testSeason);
    assert.equal(ids.has("t1"), true);
    assert.equal(ids.has("t2"), false);
  });

  it("season filters ignore games from the other season", () => {
    const rounds = [round("w1", 1, "live"), round("t1", 1, "test", { testOpenAt: ts(NOW - DAY) })];
    const games = [
      game({ id: "live-g", seasonId: "live", roundId: "w1", startMs: NOW - DAY, awayScore: 24, homeScore: 17 }),
      game({ id: "test-g", seasonId: "test", roundId: "t1", startMs: NOW - DAY, awayScore: 30, homeScore: 10 }),
    ];
    const visible = seasonVisibleGames({
      games,
      rounds,
      seasonId: "live",
      season: liveSeason,
      effectiveNow: NOW,
    });
    assert.deepEqual(visible.map(row => row.id), ["live-g"]);
  });
});
