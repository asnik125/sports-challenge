import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { toIsoKickoff } from "../lib/easternKickoff";

describe("Issue 5: Eastern kickoff DST handling", () => {
  it("converts an EDT kickoff to UTC (UTC-4)", () => {
    // Mid-season Sunday in October is Eastern Daylight Time.
    assert.equal(toIsoKickoff("2024-10-13", "13:00"), "2024-10-13T17:00:00.000Z");
  });

  it("converts an EST kickoff to UTC (UTC-5)", () => {
    // Mid-winter is Eastern Standard Time.
    assert.equal(toIsoKickoff("2025-01-05", "13:00"), "2025-01-05T18:00:00.000Z");
  });

  describe("spring forward 2025 (EDT begins 2025-03-09 02:00 local)", () => {
    it("uses EST immediately before the transition", () => {
      // 2025-03-08 still EST → 13:00 ET = 18:00Z
      assert.equal(toIsoKickoff("2025-03-08", "13:00"), "2025-03-08T18:00:00.000Z");
    });

    it("uses EDT immediately after the transition", () => {
      // 2025-03-09 is the transition day; afternoon is EDT → 13:00 ET = 17:00Z
      assert.equal(toIsoKickoff("2025-03-09", "13:00"), "2025-03-09T17:00:00.000Z");
    });
  });

  describe("fall back 2025 (EST begins 2025-11-02 02:00 local)", () => {
    it("uses EDT immediately before the transition", () => {
      // 2025-11-01 still EDT → 13:00 ET = 17:00Z
      // (month-based heuristic would wrongly use EST here)
      assert.equal(toIsoKickoff("2025-11-01", "13:00"), "2025-11-01T17:00:00.000Z");
    });

    it("uses EST immediately after the transition", () => {
      // 2025-11-02 afternoon is EST → 13:00 ET = 18:00Z
      assert.equal(toIsoKickoff("2025-11-02", "13:00"), "2025-11-02T18:00:00.000Z");
    });
  });
});
