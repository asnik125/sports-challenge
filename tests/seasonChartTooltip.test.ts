import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { SeasonChartPoint, SeasonChartSeries } from "../lib/seasonChartTooltip";
import {
  buildPlottedCoordinateGroups,
  isPlottedSeasonPoint,
  playersAtCoordinate,
  plottedCorrectValue,
  resolveSeasonChartHover,
} from "../lib/seasonChartTooltip";

function point(
  overrides: Partial<SeasonChartPoint> & { week: number }
): SeasonChartPoint {
  return {
    correct: 0,
    wrong: 0,
    missedCount: 0,
    picksMade: 0,
    gamesPlayed: 16,
    accuracy: 0,
    participation: 0,
    missed: false,
    future: false,
    ...overrides,
  };
}

function player(
  name: string,
  points: SeasonChartPoint[]
): SeasonChartSeries {
  return { name, points };
}

/** Mirrors standings page seasonSeries output for Week 1 with 12 correct. */
function week1TwelveCorrectSeries(): SeasonChartSeries[] {
  const week1 = point({
    week: 1,
    correct: 12,
    wrong: 4,
    missedCount: 0,
    picksMade: 16,
    gamesPlayed: 16,
    accuracy: 75,
    participation: 100,
  });

  return [
    player("Joan", [week1]),
    player("Michael H.", [
      point({ ...week1, wrong: 3, accuracy: 81.25 }),
    ]),
    player("Sunny S", [week1]),
    player("Tomas", [week1]),
    player("yasmin.campbell", [week1]),
    player("Other", [
      point({ ...week1, correct: 10, wrong: 6, accuracy: 62.5 }),
    ]),
  ];
}

describe("season chart overlapping tooltip grouping", () => {
  it("isPlottedSeasonPoint matches chart visibility rules", () => {
    assert.equal(isPlottedSeasonPoint(point({ week: 1, correct: 5 })), true);
    assert.equal(
      isPlottedSeasonPoint(point({ week: 1, correct: null, missed: true })),
      true
    );
    assert.equal(
      isPlottedSeasonPoint(point({ week: 1, correct: null, missed: false })),
      false
    );
    assert.equal(
      isPlottedSeasonPoint(point({ week: 1, correct: 5, future: true })),
      false
    );
  });

  it("plottedCorrectValue uses 0 for missed / null correct", () => {
    assert.equal(plottedCorrectValue(point({ week: 1, correct: 12 })), 12);
    assert.equal(
      plottedCorrectValue(point({ week: 1, correct: null, missed: true })),
      0
    );
  });

  it("buildPlottedCoordinateGroups indexes from the full series, not one hover payload", () => {
    const series = week1TwelveCorrectSeries();
    const groups = buildPlottedCoordinateGroups(series);
    assert.equal(groups.size, 2);
    assert.deepEqual(groups.get("1:12")?.map(entry => entry.name), [
      "Joan",
      "Michael H.",
      "Sunny S",
      "Tomas",
      "yasmin.campbell",
    ]);
    assert.deepEqual(groups.get("1:10")?.map(entry => entry.name), ["Other"]);
  });

  it("resolveSeasonChartHover returns grouped tooltip for overlapping Week 1 · 12 Correct", () => {
    const hover = resolveSeasonChartHover(
      week1TwelveCorrectSeries(),
      1,
      12,
      { left: 120, top: 80 }
    );

    assert.equal(hover?.kind, "group");
    if (hover?.kind !== "group") return;
    assert.equal(hover.week, 1);
    assert.equal(hover.correct, 12);
    assert.deepEqual(hover.names, [
      "Joan",
      "Michael H.",
      "Sunny S",
      "Tomas",
      "yasmin.campbell",
    ]);
    assert.equal(hover.left, 120);
    assert.equal(hover.top, 80);
  });

  it("resolveSeasonChartHover keeps detailed single-player tooltip when alone at a coordinate", () => {
    const hover = resolveSeasonChartHover(
      week1TwelveCorrectSeries(),
      1,
      10,
      { left: 40, top: 60 }
    );

    assert.equal(hover?.kind, "single");
    if (hover?.kind !== "single") return;
    assert.equal(hover.player, "Other");
    assert.equal(hover.week, 1);
    assert.equal(hover.correct, 10);
    assert.equal(hover.wrong, 6);
    assert.equal(hover.picksMade, 16);
    assert.equal(hover.accuracy, 62.5);
    assert.equal(hover.participation, 100);
  });

  it("resolveSeasonChartHover ignores the hovered series identity and uses full plotted data", () => {
    const series = week1TwelveCorrectSeries();
    const onlyMichaelVisible = [series[1]];
    const fromSinglePayload = resolveSeasonChartHover(
      onlyMichaelVisible,
      1,
      12,
      { left: 0, top: 0 }
    );

    assert.equal(fromSinglePayload?.kind, "single");
    if (fromSinglePayload?.kind !== "single") return;
    assert.equal(fromSinglePayload.player, "Michael H.");

    const fromFullSeries = resolveSeasonChartHover(series, 1, 12, {
      left: 0,
      top: 0,
    });
    assert.equal(fromFullSeries?.kind, "group");
  });

  it("playersAtCoordinate returns one name for a unique coordinate", () => {
    const series = week1TwelveCorrectSeries();
    assert.deepEqual(playersAtCoordinate(series, 1, 10), ["Other"]);
  });

  it("excludes future and non-plotted points from the group", () => {
    const series = [
      player("Alice", [point({ week: 3, correct: 7 })]),
      player("Bob", [point({ week: 3, correct: 7, future: true })]),
      player("Cara", [point({ week: 3, correct: null, missed: false })]),
      player("Dana", [point({ week: 3, correct: 7 })]),
    ];
    assert.deepEqual(playersAtCoordinate(series, 3, 7), ["Alice", "Dana"]);
  });

  it("groups missed weeks with other points plotted at correct 0", () => {
    const series = [
      player("Alice", [point({ week: 4, correct: null, missed: true })]),
      player("Bob", [point({ week: 4, correct: 0 })]),
      player("Cara", [point({ week: 4, correct: 1 })]),
    ];
    assert.deepEqual(playersAtCoordinate(series, 4, 0), ["Alice", "Bob"]);
  });
});
