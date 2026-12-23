import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { isRoundInStandings } from "../lib/standingsScope";
import { materializeGame, roundState, seasonNowMs } from "../lib/testClock";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const NOW = Date.UTC(2026, 8, 20, 18);
function ts(ms: number) {
  return { toMillis: () => ms };
}

describe("LIVE and TEST isolation contracts", () => {
  it("LIVE uses real time and published rounds; TEST uses testNow and testOpenAt", () => {
    const live = { mode: "live" };
    const test = { mode: "test", testNow: ts(NOW) };
    assert.equal(seasonNowMs(live) > 0, true);
    assert.equal(seasonNowMs(test), NOW);

    assert.equal(isRoundInStandings({ published: true }, live), true);
    assert.equal(isRoundInStandings({ published: false }, live), false);
    assert.equal(
      isRoundInStandings({ published: false, testOpenAt: ts(NOW - 1) }, test),
      true
    );
    assert.equal(
      isRoundInStandings({ published: true, testOpenAt: ts(NOW + 1) }, test),
      false
    );
  });

  it("TEST materialization reveals historical scores only after the reveal clock", () => {
    const start = NOW - 5 * 60 * 60 * 1000;
    const game = {
      startTime: ts(start),
      resultRevealAt: ts(start + 4 * 60 * 60 * 1000),
      historicalFinal: true,
      historicalAwayScore: 21,
      historicalHomeScore: 17,
      status: "scheduled",
      awayScore: null,
      homeScore: null,
    };
    const before = materializeGame(game, { mode: "test", testNow: ts(start + 60 * 60 * 1000) });
    assert.equal(before.status, "scheduled");
    const after = materializeGame(game, { mode: "test", testNow: ts(NOW) });
    assert.equal(after.status, "final");
    assert.equal(after.awayScore, 21);
    assert.equal(after.homeScore, 17);

    const live = materializeGame(game, { mode: "live" });
    assert.equal(live.status, "scheduled");
  });

  it("TEST week is COMPLETED only after the last reveal time", () => {
    const start = NOW - 2 * 60 * 60 * 1000;
    const games = [{ startTime: ts(start), resultRevealAt: ts(start + 4 * 60 * 60 * 1000) }];
    const round = { testOpenAt: ts(start - 60 * 60 * 1000) };
    assert.equal(roundState(round, games, { mode: "test", testNow: ts(NOW) }), "IN PROGRESS");
    assert.equal(
      roundState(round, games, { mode: "test", testNow: ts(start + 5 * 60 * 60 * 1000) }),
      "COMPLETED"
    );
  });

  it("clean-test-data refuses LIVE seasons", () => {
    const source = readFileSync(resolve("app/api/admin/clean-test-data/route.ts"), "utf8");
    assert.ok(source.includes('season?.mode !== "test"'));
    assert.ok(source.includes("Only TEST seasons can be cleaned."));
  });

  it("listSeasons hides TEST seasons when test tools are disabled", () => {
    const source = readFileSync(resolve("lib/data.ts"), "utf8");
    assert.ok(source.includes('season.mode !== "test"'));
    assert.ok(source.includes("getTestToolsEnabled"));
  });
});
