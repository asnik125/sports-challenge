import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildSeasonKickoffCopy,
  formatAdminRecapWeekLabel,
  formatPlayerRecapWeekLabel,
  selectLatestPublishedRecap,
} from "../lib/seasonStandingsRecap";

describe("Season standings weekly recap selection", () => {
  it("Week 1 / no published recap → kickoff copy with year and visible player count", () => {
    assert.equal(selectLatestPublishedRecap([]), null);
    assert.equal(
      selectLatestPublishedRecap([
        {
          roundId: "w1",
          weekNumber: 1,
          weekLabel: "Week 1",
          status: "draft",
          publishedText: null,
        },
      ]),
      null
    );

    const copy = buildSeasonKickoffCopy(2026, 16);
    assert.equal(copy.title, "Season kickoff");
    assert.equal(
      copy.body,
      "The 2026 season is underway! 16 players are competing. Make your Week 1 picks and let the games begin."
    );
  });

  it("same latest published recap whether dropdown would be Week 1 or Week 2", () => {
    const candidates = [
      {
        roundId: "w2",
        weekNumber: 2,
        year: 2026,
        weekLabel: "Week 2",
        status: "draft",
        publishedText: "",
      },
      {
        roundId: "w1",
        weekNumber: 1,
        year: 2026,
        weekLabel: "Week 1",
        status: "published",
        publishedText: "Week 1 savage wrap",
        publishedTone: "savage",
      },
    ];

    // Dropdown selection is not an input — same candidates ⇒ same recap.
    const asIfWeek1Selected = selectLatestPublishedRecap(candidates);
    const asIfWeek2Selected = selectLatestPublishedRecap(candidates);
    assert.deepEqual(asIfWeek1Selected, asIfWeek2Selected);
    assert.equal(asIfWeek1Selected?.weekLabel, "Week 1");
    assert.equal(asIfWeek1Selected?.text, "Week 1 savage wrap");
  });

  it("when multiple weeks are published, prefers the highest week number", () => {
    const latest = selectLatestPublishedRecap([
      {
        roundId: "w1",
        weekNumber: 1,
        year: 2026,
        weekLabel: "Week 1",
        status: "published",
        publishedText: "older",
        publishedTone: "balanced",
      },
      {
        roundId: "w3",
        weekNumber: 3,
        year: 2026,
        weekLabel: "Week 3",
        status: "draft",
        publishedText: "not ready",
      },
      {
        roundId: "w2",
        weekNumber: 2,
        year: 2026,
        weekLabel: "Week 2",
        status: "published",
        publishedText: "  Week 2 wrap  ",
        publishedTone: "playful",
      },
    ]);

    assert.equal(latest?.roundId, "w2");
    assert.equal(latest?.weekNumber, 2);
    assert.equal(latest?.text, "Week 2 wrap");
  });

  it("player-facing label never includes generation tone", () => {
    assert.equal(formatPlayerRecapWeekLabel("Week 1", "savage"), "Week 1");
    assert.equal(formatPlayerRecapWeekLabel("Week 1", "balanced"), "Week 1");
    assert.equal(formatPlayerRecapWeekLabel("Week 2", null), "Week 2");
    assert.equal(formatAdminRecapWeekLabel("Week 1", "savage"), "Week 1 · savage");
    assert.equal(formatAdminRecapWeekLabel("Week 1", null), "Week 1");
  });
});
