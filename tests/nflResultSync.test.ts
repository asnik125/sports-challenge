import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  NFL_RESULT_SYNC_MIN_AGE_MS,
  applyCandidatesFromPreview,
  classifyNflResultSync,
  classifyWeekNflResultSync,
  revalidateApplyCandidate,
} from "../lib/nflResultSync";

const kickoff = Date.UTC(2026, 8, 7, 17, 0, 0); // absolute ms

function local(partial: Partial<Parameters<typeof classifyNflResultSync>[0]> & { id: string }) {
  return {
    status: "scheduled",
    awayScore: null,
    homeScore: null,
    sourceEventId: "2026_01_DAL_PHI",
    startTimeMs: kickoff,
    ...partial,
  };
}

function nfl(partial: Partial<Parameters<typeof classifyNflResultSync>[1]> = {}) {
  return {
    sourceEventId: "2026_01_DAL_PHI",
    historicalFinal: true,
    historicalAwayScore: 20,
    historicalHomeScore: 24,
    ...partial,
  };
}

describe("Issue: Manual NFL Results Sync classification", () => {
  it("7h59m after kickoff + scores → tooRecent", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS - 60_000;
    const row = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    assert.equal(row.outcome, "tooRecent");
    assert.equal(row.nflAwayScore, 20);
    assert.equal(row.nflHomeScore, 24);
  });

  it("exactly 8h + scores → willUpdate", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    assert.equal(row.outcome, "willUpdate");
    assert.equal(row.applyAwayScore, 20);
    assert.equal(row.applyHomeScore, 24);
  });

  it("more than 8h + scores → willUpdate", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS + 60_000;
    const row = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    assert.equal(row.outcome, "willUpdate");
  });

  it("8h but incomplete score → noScoreYet", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "g1" }),
      nfl({ historicalFinal: true, historicalAwayScore: 20, historicalHomeScore: null }),
      now
    );
    assert.equal(row.outcome, "noScoreYet");
  });

  it("scores present but historicalFinal=false → noScoreYet (even after 8h)", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "g1" }),
      nfl({ historicalFinal: false, historicalAwayScore: 14, historicalHomeScore: 7 }),
      now
    );
    assert.equal(row.outcome, "noScoreYet");
  });

  it("8h + matching existing final → alreadyMatches", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "g1", status: "final", awayScore: 20, homeScore: 24 }),
      nfl(),
      now
    );
    assert.equal(row.outcome, "alreadyMatches");
  });

  it("8h + differing existing final → conflict", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "g1", status: "final", awayScore: 21, homeScore: 24 }),
      nfl(),
      now
    );
    assert.equal(row.outcome, "conflict");
  });

  it("tie after 8h → willUpdate", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "g1" }),
      nfl({ historicalAwayScore: 17, historicalHomeScore: 17 }),
      now
    );
    assert.equal(row.outcome, "willUpdate");
    assert.equal(row.applyAwayScore, 17);
    assert.equal(row.applyHomeScore, 17);
  });

  it("unmatched game → unmatched", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "manual-1", sourceEventId: null }),
      undefined,
      now
    );
    assert.equal(row.outcome, "unmatched");
  });

  it("repeat sync after successful result → no new write candidates", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const afterApply = local({ id: "g1", status: "final", awayScore: 20, homeScore: 24 });
    const rows = classifyWeekNflResultSync([afterApply], [nfl()], now);
    assert.deepEqual(applyCandidatesFromPreview(rows), []);
    assert.equal(rows[0].outcome, "alreadyMatches");
  });

  it("startTimeMs = NaN + valid nflverse scores → no write", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const row = classifyNflResultSync(
      local({ id: "g1", startTimeMs: Number.NaN }),
      nfl(),
      now
    );
    assert.equal(row.outcome, "invalidKickoff");
    assert.deepEqual(applyCandidatesFromPreview([row]), []);
  });

  it("invalid nowMs + valid scores → no write", () => {
    const row = classifyNflResultSync(local({ id: "g1" }), nfl(), Number.NaN);
    assert.equal(row.outcome, "invalidKickoff");
    assert.deepEqual(applyCandidatesFromPreview([row]), []);
  });
});

describe("Apply re-validation / stale preview", () => {
  it("after Check game became final manually → Apply skips it", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const preview = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    assert.equal(preview.outcome, "willUpdate");

    const liveAfterManualFinal = local({
      id: "g1",
      status: "final",
      awayScore: 99,
      homeScore: 0,
    });
    const gate = revalidateApplyCandidate(liveAfterManualFinal, preview, now);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.equal(gate.reason, "became_final");
  });

  it("revalidate still allows write when still scheduled and 8h passed", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const preview = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    const gate = revalidateApplyCandidate(local({ id: "g1" }), preview, now);
    assert.equal(gate.ok, true);
    if (gate.ok) {
      assert.equal(gate.awayScore, 20);
      assert.equal(gate.homeScore, 24);
    }
  });

  it("revalidate skips when age dropped below 8h (clock / stale)", () => {
    const nowAtCheck = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const preview = classifyNflResultSync(local({ id: "g1" }), nfl(), nowAtCheck);
    const nowTooSoon = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS - 1;
    const gate = revalidateApplyCandidate(local({ id: "g1" }), preview, nowTooSoon);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.equal(gate.reason, "too_recent");
  });

  it("changed/mismatched sourceEventId after Check → skip", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const preview = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    assert.equal(preview.outcome, "willUpdate");

    const live = local({ id: "g1", sourceEventId: "2026_01_OTHER_GAME" });
    const gate = revalidateApplyCandidate(live, preview, now);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.equal(gate.reason, "identity_mismatch");
  });

  it("mismatched game id → skip", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const preview = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    const gate = revalidateApplyCandidate(local({ id: "g2" }), preview, now);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.equal(gate.reason, "identity_mismatch");
  });

  it("invalid startTimeMs → skip", () => {
    const now = kickoff + NFL_RESULT_SYNC_MIN_AGE_MS;
    const preview = classifyNflResultSync(local({ id: "g1" }), nfl(), now);
    assert.equal(preview.outcome, "willUpdate");

    const live = local({ id: "g1", startTimeMs: Number.NaN });
    const gate = revalidateApplyCandidate(live, preview, now);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.equal(gate.reason, "invalid_kickoff");
  });
});
