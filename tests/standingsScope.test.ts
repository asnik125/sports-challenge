import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  countableRoundIdsForSeason,
  computeStandingMetrics,
  filterSeasonStandingsGames,
  isRoundInStandings,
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
