import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatSeasonTotalHeading,
  highestCompletedWeekNumber,
} from "../lib/seasonTotalHeading";

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 8, 28, 18);

function ts(ms: number) {
  return { toMillis: () => ms };
}

function testSeason(nowMs: number) {
  return { mode: "test" as const, testNow: ts(nowMs) };
}

function round(id: string, number: number, seasonId = "2026") {
  return { id, number, seasonId, name: `Week ${number}` };
}

function game(roundId: string, startMs: number) {
  return {
    id: `${roundId}-game`,
    roundId,
    startTime: ts(startMs),
    resultRevealAt: ts(startMs + 4 * HOUR),
  };
}

describe("Season total heading", () => {
  const rounds = [1, 2, 3, 4].map(number => round(`w${number}`, number));
  // Weeks 1–3 are fully revealed before NOW. Week 4 has kicked off but not revealed.
  const games = [
    game("w1", NOW - 21 * DAY),
    game("w2", NOW - 14 * DAY),
    game("w3", NOW - 7 * DAY),
    game("w4", NOW - HOUR),
  ];

  it("uses the highest COMPLETED week, not an in-progress later week", () => {
    const week = highestCompletedWeekNumber(rounds, games, testSeason(NOW), "2026");
    assert.equal(week, 3);
    assert.equal(
      formatSeasonTotalHeading(2026, week),
      "2026 Season total (through completed Week 3)"
    );
  });

  it("advances the label when a later week becomes COMPLETED via test clock", () => {
    const afterWeek4 = games[3].resultRevealAt.toMillis();
    const week = highestCompletedWeekNumber(rounds, games, testSeason(afterWeek4), "2026");
    assert.equal(week, 4);
    assert.equal(
      formatSeasonTotalHeading(2026, week),
      "2026 Season total (through completed Week 4)"
    );
  });

  it("omits the week clause when no week is COMPLETED yet", () => {
    const beforeSeason = games[0].startTime.toMillis() - DAY;
    const week = highestCompletedWeekNumber(rounds, games, testSeason(beforeSeason), "2026");
    assert.equal(week, null);
    assert.equal(formatSeasonTotalHeading(2026, week), "2026 Season total");
  });

  it("ignores a higher COMPLETED week from another season and rounds with no games", () => {
    const mixedRounds = [
      ...rounds,
      round("other-18", 18, "other-season"),
      round("empty-5", 5),
    ];
    const mixedGames = [
      ...games,
      game("other-18", NOW - 30 * DAY),
    ];
    const week = highestCompletedWeekNumber(mixedRounds, mixedGames, testSeason(NOW), "2026");
    assert.equal(week, 3);
  });
});
