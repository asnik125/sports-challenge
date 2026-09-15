/** Full point shape used by SeasonPerformanceChart hover resolution. */
export type SeasonChartPoint = {
  week: number;
  correct: number | null;
  wrong: number;
  missedCount: number;
  picksMade: number;
  gamesPlayed: number;
  accuracy: number;
  participation: number;
  missed: boolean;
  future: boolean;
};

export type SeasonChartSeries = {
  name: string;
  points: SeasonChartPoint[];
};

export type SeasonChartHoverSingle = {
  kind: "single";
  player: string;
  week: number;
  points: number;
  correct: number;
  wrong: number;
  missed: number;
  picksMade: number;
  accuracy: number | null;
  participation: number | null;
  left: number;
  top: number;
};

export type SeasonChartHoverGroup = {
  kind: "group";
  week: number;
  correct: number;
  names: string[];
  left: number;
  top: number;
};

export type SeasonChartHover = SeasonChartHoverSingle | SeasonChartHoverGroup;

export type PlottedCoordinateEntry = {
  name: string;
  point: SeasonChartPoint;
};

/** Matches the chart's rule for which points are drawn (and hoverable). */
export function isPlottedSeasonPoint(point: SeasonChartPoint): boolean {
  if (point.future) return false;
  if (point.correct === null && !point.missed) return false;
  return true;
}

/** Y-axis value used when plotting a point (missed weeks sit at 0). */
export function plottedCorrectValue(point: SeasonChartPoint): number {
  return point.correct ?? 0;
}

export function coordinateKey(week: number, correct: number): string {
  return `${week}:${correct}`;
}

/**
 * Index every plotted (week, correct) coordinate to the players occupying it.
 * Built from the chart's complete visible series — not from a single hover payload.
 */
export function buildPlottedCoordinateGroups(
  series: SeasonChartSeries[]
): Map<string, PlottedCoordinateEntry[]> {
  const groups = new Map<string, PlottedCoordinateEntry[]>();

  for (const player of series) {
    for (const point of player.points) {
      if (!isPlottedSeasonPoint(point)) continue;
      const correct = plottedCorrectValue(point);
      const key = coordinateKey(point.week, correct);
      const list = groups.get(key);
      const entry = { name: player.name, point };
      if (list) list.push(entry);
      else groups.set(key, [entry]);
    }
  }

  return groups;
}

/**
 * Names of players in `series` whose plotted point sits at week + correct.
 * Only includes points that are actually drawn on the chart.
 * Order follows series order (legend / draw order).
 */
export function playersAtCoordinate(
  series: SeasonChartSeries[],
  week: number,
  correct: number
): string[] {
  return (
    buildPlottedCoordinateGroups(series).get(coordinateKey(week, correct)) ?? []
  ).map(entry => entry.name);
}

/** Runtime hover decision used by SeasonPerformanceChart. */
export function resolveSeasonChartHover(
  series: SeasonChartSeries[],
  week: number,
  correct: number,
  position: { left: number; top: number }
): SeasonChartHover | null {
  const entries =
    buildPlottedCoordinateGroups(series).get(coordinateKey(week, correct)) ?? [];

  if (entries.length >= 2) {
    return {
      kind: "group",
      week,
      correct,
      names: entries.map(entry => entry.name),
      left: position.left,
      top: position.top,
    };
  }

  if (entries.length === 1) {
    const { name, point } = entries[0];
    return {
      kind: "single",
      player: name,
      week,
      points: correct,
      correct,
      wrong: point.wrong,
      missed: point.missedCount,
      picksMade: point.picksMade,
      accuracy: point.picksMade ? point.accuracy : null,
      participation: point.gamesPlayed ? point.participation : null,
      left: position.left,
      top: position.top,
    };
  }

  return null;
}
