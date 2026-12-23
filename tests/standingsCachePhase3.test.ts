import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeWeeklyCacheDoc,
  deriveSeasonStandingsFromCache,
  weekCacheHitIsCurrent,
} from "../lib/standingsWeeklyCache";
import { seasonCacheCoversRounds } from "../lib/standingsWeeklyCacheStore";
import { recapFactsSourceKey } from "../lib/weeklyRecapFactsCache";
import { publishedRecapFingerprint } from "../lib/standingsCacheSession";
import { assertPickWriteAllowed } from "../lib/pickWriteGuard";

const NOW = Date.now();

function ts(ms: number) {
  return { toMillis: () => ms };
}

describe("phase 3 cache revision and privacy guards", () => {
  const season = { id: "live", year: 2026, mode: "live" as const };
  const round1 = { id: "w1", number: 1, seasonId: "live", published: true, testOpenAt: ts(NOW - 20_000) };
  const round2 = { id: "w2", number: 2, seasonId: "live", published: true, testOpenAt: ts(NOW - 20_000) };
  const games = [
    {
      id: "w1g1",
      seasonId: "live",
      roundId: "w1",
      awayTeamId: "away",
      homeTeamId: "home",
      startTime: ts(NOW - 10_000),
      awayScore: 24,
      homeScore: 17,
      status: "final",
    },
    {
      id: "w2g1",
      seasonId: "live",
      roundId: "w2",
      awayTeamId: "away",
      homeTeamId: "home",
      startTime: ts(NOW + 10_000),
      awayScore: null,
      homeScore: null,
      status: "scheduled",
    },
  ];
  const profiles = [{ id: "p1", displayName: "Player 01" }];
  const picks = [
    { userId: "p1", gameId: "w1g1", selectedTeamId: "away" },
    { userId: "p1", gameId: "w2g1", selectedTeamId: "home" },
  ];

  it("updating one week revision does not require other weeks to change", () => {
    const week1 = computeWeeklyCacheDoc({ season, round: round1, games, picks, profiles, revision: 2 });
    const week2 = computeWeeklyCacheDoc({ season, round: round2, games, picks, profiles, revision: 1 });
    const meta = {
      schemaVersion: 3,
      seasonId: "live",
      revision: 3,
      mode: "live",
      weekRoundIds: ["w1", "w2"],
      weekRevisions: { w1: 2, w2: 1 },
      staleRoundIds: [],
      pendingCount: 0,
      profileRevision: 1,
      stale: false,
      invalidationReasons: [],
      lockUntilMs: null,
      lockOwner: null,
    };
    assert.equal(weekCacheHitIsCurrent({ week: week1, meta, season, profileIds: ["p1"] }), true);
    assert.equal(weekCacheHitIsCurrent({ week: week2, meta, season, profileIds: ["p1"] }), true);
    const seasonRows = deriveSeasonStandingsFromCache({ weeks: [week1, week2], profiles });
    assert.equal(seasonRows[0].points, 1);
  });

  it("rejects locked or foreign pick writes", () => {
    assert.throws(() =>
      assertPickWriteAllowed({
        uid: "p1",
        userId: "p2",
        game: games[1],
        season,
        round: round2,
      })
    );
    assert.throws(() =>
      assertPickWriteAllowed({
        uid: "p1",
        userId: "p1",
        game: games[0],
        season,
        round: round1,
      })
    );
  });

  it("changes published recap fingerprint when published text changes", () => {
    const before = publishedRecapFingerprint([
      { id: "w16", status: "published", publishedText: "old recap", publishedTone: "balanced" },
    ]);
    const after = publishedRecapFingerprint([
      { id: "w16", status: "published", publishedText: "new recap", publishedTone: "balanced" },
    ]);
    const draftOnly = publishedRecapFingerprint([
      { id: "w16", status: "published", publishedText: "old recap", publishedTone: "balanced" },
    ]);
    assert.notEqual(before, after);
    assert.equal(before, draftOnly);
  });

  it("does not treat a one-week cache as covering the season rounds", () => {
    assert.equal(
      seasonCacheCoversRounds(["w1", "w2"], [{ roundId: "w2" }]),
      false
    );
    assert.equal(
      seasonCacheCoversRounds(["w1", "w2"], [{ roundId: "w1" }, { roundId: "w2" }]),
      true
    );
  });

  it("changes recap source key when a week revision changes", () => {
    const week1 = computeWeeklyCacheDoc({ season, round: round1, games, picks, profiles, revision: 1 });
    const week1b = { ...week1, revision: 2 };
    assert.notEqual(
      recapFactsSourceKey({ weeks: [week1], weekNumber: 1, profileRevision: 1 }),
      recapFactsSourceKey({ weeks: [week1b], weekNumber: 1, profileRevision: 1 })
    );
  });
});
