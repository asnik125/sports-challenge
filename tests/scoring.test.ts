import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pickOutcome, winnerTeamId } from "../lib/scoring";
import { computeStandingMetrics } from "../lib/standingsScope";

const scheduled = {
  status: "scheduled",
  awayTeamId: "away",
  homeTeamId: "home",
  awayScore: null,
  homeScore: null,
};

const awayWin = {
  status: "final",
  awayTeamId: "away",
  homeTeamId: "home",
  awayScore: 24,
  homeScore: 17,
};

const tie = {
  status: "final",
  awayTeamId: "away",
  homeTeamId: "home",
  awayScore: 17,
  homeScore: 17,
};

describe("Scoring, ties and pick outcomes", () => {
  it("pending games have no winner", () => {
    assert.equal(winnerTeamId(scheduled), undefined);
    assert.equal(pickOutcome(scheduled, "away"), "pending");
  });

  it("tied final games are excluded from winner and scoring totals", () => {
    assert.equal(winnerTeamId(tie), null);
    assert.equal(pickOutcome(tie, "away"), "tie");
    const metrics = computeStandingMetrics(
      [{ id: "g1", ...tie }],
      { g1: { selectedTeamId: "away" } }
    );
    assert.equal(metrics.points, 0);
    assert.equal(metrics.attempts, 0);
    assert.equal(metrics.gamesPlayed, 0);
    assert.equal(metrics.missed, 0);
  });

  it("correct, wrong and missed picks score as documented", () => {
    assert.equal(pickOutcome(awayWin, "away"), "correct");
    assert.equal(pickOutcome(awayWin, "home"), "wrong");
    assert.equal(pickOutcome(awayWin), "missing");

    const metrics = computeStandingMetrics(
      [
        { id: "g1", ...awayWin },
        { id: "g2", ...awayWin },
        { id: "g3", ...awayWin },
        { id: "g4", ...tie },
      ],
      {
        g1: { selectedTeamId: "away" },
        g2: { selectedTeamId: "home" },
        g4: { selectedTeamId: "away" },
      }
    );
    assert.equal(metrics.points, 1);
    assert.equal(metrics.correct, 1);
    assert.equal(metrics.wrong, 1);
    assert.equal(metrics.missed, 1);
    assert.equal(metrics.attempts, 2);
    assert.equal(metrics.gamesPlayed, 3);
  });
});

describe("Result corrections change scored standings", () => {
  it("correcting a final score from home win to away win flips correct/wrong", () => {
    const before = computeStandingMetrics(
      [{ id: "g1", ...awayWin, awayScore: 17, homeScore: 24 }],
      { g1: { selectedTeamId: "away" } }
    );
    assert.equal(before.points, 0);
    assert.equal(before.wrong, 1);

    const after = computeStandingMetrics(
      [{ id: "g1", ...awayWin }],
      { g1: { selectedTeamId: "away" } }
    );
    assert.equal(after.points, 1);
    assert.equal(after.correct, 1);
    assert.equal(after.wrong, 0);
  });

  it("correcting a game into a tie removes it from attempts and missed", () => {
    const afterTie = computeStandingMetrics(
      [{ id: "g1", ...tie }],
      {}
    );
    assert.equal(afterTie.gamesPlayed, 0);
    assert.equal(afterTie.missed, 0);
    assert.equal(afterTie.attempts, 0);
  });
});
