import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countableRoundIdsForSeason,
  computeStandingMetrics,
  countSubmittedPicks,
  filterSeasonStandingsGames,
  isRoundInStandings,
  weekStandingsPicksMadeDisplay,
} from "../lib/standingsScope";

const liveSeason = { mode: "live" };
const seasonId = "season-2025";
const effectiveNow = Date.UTC(2025, 8, 20); // after both sample kickoffs

function ts(ms: number) {
  return { toMillis: () => ms };
}

function finalGame(partial: {
  id: string;
  roundId: string;
  awayScore: number;
  homeScore: number;
  startMs?: number;
}) {
  return {
    id: partial.id,
    seasonId,
    roundId: partial.roundId,
    awayTeamId: "away",
    homeTeamId: "home",
    awayScore: partial.awayScore,
    homeScore: partial.homeScore,
    status: "final" as const,
    startTime: ts(partial.startMs ?? Date.UTC(2025, 8, 10)),
  };
}

describe("Issue 4: season standings exclude unpublished rounds", () => {
  it("counts games from a published past round", () => {
    const rounds = [
      { id: "r1", seasonId, published: true },
      { id: "r2", seasonId, published: false },
    ];
    const ids = countableRoundIdsForSeason(rounds, seasonId, liveSeason);
    assert.equal(isRoundInStandings(rounds[0], liveSeason), true);
    assert.ok(ids.has("r1"));

    const games = [
      finalGame({ id: "g1", roundId: "r1", awayScore: 21, homeScore: 14 }),
    ];
    const visible = filterSeasonStandingsGames(games, {
      seasonId,
      effectiveNow,
      countableRoundIds: ids,
    });
    assert.equal(visible.length, 1);
    assert.equal(visible[0].id, "g1");
  });

  it("does not count games from an unpublished past round", () => {
    const rounds = [
      { id: "r1", seasonId, published: true },
      { id: "r2", seasonId, published: false },
    ];
    const ids = countableRoundIdsForSeason(rounds, seasonId, liveSeason);
    assert.equal(isRoundInStandings(rounds[1], liveSeason), false);
    assert.equal(ids.has("r2"), false);

    const games = [
      finalGame({ id: "g1", roundId: "r1", awayScore: 21, homeScore: 14 }),
      finalGame({
        id: "g2",
        roundId: "r2",
        awayScore: 10,
        homeScore: 7,
        startMs: Date.UTC(2025, 8, 12),
      }),
    ];
    const visible = filterSeasonStandingsGames(games, {
      seasonId,
      effectiveNow,
      countableRoundIds: ids,
    });
    assert.deepEqual(visible.map(g => g.id), ["g1"]);
  });

  it("unpublished past round does not create Missed or Participation impact", () => {
    const rounds = [
      { id: "published", seasonId, published: true },
      { id: "unpublished", seasonId, published: false },
    ];
    const ids = countableRoundIdsForSeason(rounds, seasonId, liveSeason);

    const publishedGame = finalGame({
      id: "pub-game",
      roundId: "published",
      awayScore: 24,
      homeScore: 17,
    });
    const unpublishedGame = finalGame({
      id: "unpub-game",
      roundId: "unpublished",
      awayScore: 13,
      homeScore: 10,
      startMs: Date.UTC(2025, 8, 14),
    });

    // Player picked only the published game correctly; no pick on unpublished.
    const picksByGameId = {
      "pub-game": { selectedTeamId: "away" },
    };

    const withoutFilter = computeStandingMetrics(
      [publishedGame, unpublishedGame],
      picksByGameId
    );
    // Sanity: if unpublished were included, Missed would be 1 and participation 50%.
    assert.equal(withoutFilter.missed, 1);
    assert.equal(withoutFilter.participation, 50);
    assert.equal(withoutFilter.gamesPlayed, 2);

    const visible = filterSeasonStandingsGames(
      [publishedGame, unpublishedGame],
      { seasonId, effectiveNow, countableRoundIds: ids }
    );
    const withFilter = computeStandingMetrics(visible, picksByGameId);

    assert.equal(visible.length, 1);
    assert.equal(withFilter.gamesPlayed, 1);
    assert.equal(withFilter.missed, 0);
    assert.equal(withFilter.participation, 100);
    assert.equal(withFilter.points, 1);
    assert.equal(withFilter.correct, 1);
  });
});

describe("Week standings Picks Made before completion", () => {
  function scheduledGame(id: string) {
    return {
      id,
      seasonId,
      roundId: "week-2",
      awayTeamId: "away",
      homeTeamId: "home",
      awayScore: null as number | null,
      homeScore: null as number | null,
      status: "scheduled" as const,
      startTime: ts(Date.UTC(2025, 8, 10)),
    };
  }

  it("unfinished week: player with partial picks shows the actual count", () => {
    const weekGames = [scheduledGame("g1"), scheduledGame("g2"), scheduledGame("g3")];
    // Counts come from the signed-in API aggregate (same numeric contract).
    const submitted = 2;

    const display = weekStandingsPicksMadeDisplay({
      weekCompleted: false,
      gamesInWeek: weekGames.length,
      submittedPicks: submitted,
      scoredAttempts: 0,
    });
    assert.equal(display.value, 2);
    assert.equal(display.showComplete, false);
  });

  it("unfinished week: player with all available games picked is complete for green display", () => {
    const weekGames = [scheduledGame("g1"), scheduledGame("g2"), scheduledGame("g3")];
    const submitted = countSubmittedPicks(weekGames, {
      g1: { selectedTeamId: "away" },
      g2: { selectedTeamId: "home" },
      g3: { selectedTeamId: "away" },
    });
    const display = weekStandingsPicksMadeDisplay({
      weekCompleted: false,
      gamesInWeek: weekGames.length,
      submittedPicks: submitted,
      scoredAttempts: 0,
    });
    assert.equal(display.value, 3);
    assert.equal(display.showComplete, true);
  });

  it("completion uses the actual game count, not hardcoded 16", () => {
    const fiveGames = Array.from({ length: 5 }, (_, i) => scheduledGame(`g${i + 1}`));
    const picksAllFive = Object.fromEntries(
      fiveGames.map(g => [g.id, { selectedTeamId: "away" }])
    );
    assert.equal(countSubmittedPicks(fiveGames, picksAllFive), 5);
    assert.equal(
      weekStandingsPicksMadeDisplay({
        weekCompleted: false,
        gamesInWeek: fiveGames.length,
        submittedPicks: 5,
        scoredAttempts: 0,
      }).showComplete,
      true
    );

    // 16 of 16 would be complete, but 16 of a different week size is not assumed.
    assert.equal(
      weekStandingsPicksMadeDisplay({
        weekCompleted: false,
        gamesInWeek: 5,
        submittedPicks: 16,
        scoredAttempts: 0,
      }).showComplete,
      false
    );
    assert.equal(
      weekStandingsPicksMadeDisplay({
        weekCompleted: false,
        gamesInWeek: 16,
        submittedPicks: 16,
        scoredAttempts: 0,
      }).showComplete,
      true
    );
  });

  it("no other pre-completion statistics are exposed", () => {
    const weekGames = [scheduledGame("g1"), scheduledGame("g2"), scheduledGame("g3")];
    const picksByGameId = {
      g1: { selectedTeamId: "away" },
      g2: { selectedTeamId: "home" },
      g3: { selectedTeamId: "away" },
    };

    // Scoring still only counts final non-tie games — scheduled games yield zeros.
    const metrics = computeStandingMetrics(weekGames, picksByGameId);
    assert.equal(metrics.points, 0);
    assert.equal(metrics.correct, 0);
    assert.equal(metrics.wrong, 0);
    assert.equal(metrics.missed, 0);
    assert.equal(metrics.attempts, 0);
    assert.equal(metrics.gamesPlayed, 0);
    assert.equal(metrics.accuracy, 0);
    assert.equal(metrics.participation, 0);

    // Picks Made display can still show the submitted count.
    const display = weekStandingsPicksMadeDisplay({
      weekCompleted: false,
      gamesInWeek: weekGames.length,
      submittedPicks: countSubmittedPicks(weekGames, picksByGameId),
      scoredAttempts: metrics.attempts,
    });
    assert.equal(display.value, 3);
    assert.equal(display.showComplete, true);
  });

  it("completed-week behavior is unchanged", () => {
    const finals = [
      finalGame({ id: "g1", roundId: "week-2", awayScore: 21, homeScore: 14 }),
      finalGame({ id: "g2", roundId: "week-2", awayScore: 10, homeScore: 17 }),
      finalGame({ id: "g3", roundId: "week-2", awayScore: 28, homeScore: 7 }),
    ];
    const picksByGameId = {
      g1: { selectedTeamId: "away" }, // correct
      g2: { selectedTeamId: "away" }, // wrong
      // g3 missed
    };

    const metrics = computeStandingMetrics(finals, picksByGameId);
    assert.equal(metrics.attempts, 2);
    assert.equal(metrics.correct, 1);
    assert.equal(metrics.wrong, 1);
    assert.equal(metrics.missed, 1);
    assert.equal(metrics.points, 1);

    // After COMPLETED, Picks Made shows scored attempts (not raw submitted count),
    // and never uses the green "complete" highlight.
    const display = weekStandingsPicksMadeDisplay({
      weekCompleted: true,
      gamesInWeek: finals.length,
      submittedPicks: countSubmittedPicks(finals, picksByGameId),
      scoredAttempts: metrics.attempts,
    });
    assert.equal(display.value, metrics.attempts);
    assert.equal(display.value, 2);
    assert.equal(display.showComplete, false);
  });
});
