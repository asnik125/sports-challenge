import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { compareStandings } from "../../lib/standingsRank";
import {
  ACTIVE_WEEK,
  GAMES_PER_WEEK,
  MOCK_PUBLISHED_RECAP,
  WEEKS_COMPLETED,
  liveWinnerTeamId,
  pickForPlayer,
  playerIds,
} from "./syntheticSeason";

type Row = {
  id: string;
  displayName: string;
  points: number;
  attempts: number;
  missed: number;
  accuracy: number;
};

function scoreWeeks(fromWeek: number, toWeek: number, playerIndex: number | null, missedAll = false) {
  let points = 0;
  let attempts = 0;
  let gamesPlayed = 0;
  for (let week = fromWeek; week <= toWeek; week++) {
    for (let gameIndex = 0; gameIndex < GAMES_PER_WEEK; gameIndex++) {
      const winner = liveWinnerTeamId(week, gameIndex);
      if (!winner) continue;
      gamesPlayed++;
      if (playerIndex === null || missedAll) continue;
      const pick = pickForPlayer(playerIndex, week, gameIndex);
      if (!pick) continue;
      attempts++;
      if (pick === winner) points++;
    }
  }
  const missed = Math.max(0, gamesPlayed - attempts);
  const accuracy = attempts ? (points / attempts) * 100 : 0;
  return { points, attempts, missed, gamesPlayed, accuracy, correct: points, wrong: attempts - points };
}

function rank(rows: Row[]) {
  return [...rows].sort(compareStandings).map((row, index) => ({ ...row, rank: index + 1 }));
}

function submittedPicks(playerIndex: number, week: number) {
  let count = 0;
  for (let gameIndex = 0; gameIndex < GAMES_PER_WEEK; gameIndex++) {
    if (pickForPlayer(playerIndex, week, gameIndex)) count++;
  }
  return count;
}

const ids = playerIds();
const extraProfiles = [
  { id: ids.deletedPlayerId, displayName: "Deleted player", playerIndex: null as number | null },
  { id: ids.adminId, displayName: "QA Admin", playerIndex: null as number | null },
];

function seasonRows(throughWeek: number) {
  const rows: Row[] = ids.visiblePlayerIds.map((id, playerIndex) => {
    const metrics = scoreWeeks(1, throughWeek, playerIndex);
    return {
      id,
      displayName: `Player ${String(playerIndex + 1).padStart(2, "0")}`,
      points: metrics.points,
      attempts: metrics.attempts,
      missed: metrics.missed,
      accuracy: metrics.accuracy,
    };
  });
  for (const extra of extraProfiles) {
    const metrics = scoreWeeks(1, throughWeek, extra.playerIndex, true);
    rows.push({
      id: extra.id,
      displayName: extra.displayName,
      points: 0,
      attempts: 0,
      missed: metrics.gamesPlayed,
      accuracy: 0,
    });
  }
  return rank(rows);
}

const week16 = ids.visiblePlayerIds.map((id, playerIndex) => {
  const metrics = scoreWeeks(16, 16, playerIndex);
  return {
    id,
    displayName: `Player ${String(playerIndex + 1).padStart(2, "0")}`,
    ...metrics,
    picksMade: metrics.attempts,
  };
});

const previous = seasonRows(15);
const current = seasonRows(16);
const previousRank = Object.fromEntries(previous.map(row => [row.id, row.rank]));
const seasonWithMovement = current.map(row => ({
  ...row,
  movement: (previousRank[row.id] ?? row.rank) - row.rank,
}));

const expected = {
  login: { email: "player-01@qa.local", password: "qa-password-123" },
  hiddenPlayerExcluded: "Hidden Player",
  documentedExistingIssues: [
    "Deleted player remains visible on Standings because the page filters hidden !== true only.",
    "QA Admin also appears on Standings because admin profiles are not hidden.",
  ],
  week16Completed: {
    heading: "2026 Week 16",
    picksMadeUsesScoredAttempts: true,
    playerDetailsAvailable: true,
    rows: rank(
      week16.map(row => ({
        id: row.id,
        displayName: row.displayName,
        points: row.points,
        attempts: row.attempts,
        missed: row.missed,
        accuracy: row.accuracy,
      }))
    ),
  },
  week17Active: {
    heading: "2026 Week 17",
    playerDetailsMessage:
      "Player picks are unavailable while this week is active. They become available after the week is completed.",
    picksMade: ids.visiblePlayerIds.map((id, playerIndex) => ({
      id,
      displayName: `Player ${String(playerIndex + 1).padStart(2, "0")}`,
      submitted: submittedPicks(playerIndex, ACTIVE_WEEK),
      complete: submittedPicks(playerIndex, ACTIVE_WEEK) === GAMES_PER_WEEK,
    })),
  },
  seasonThroughWeek16: {
    heading: "2026 Season total (through completed Week 16)",
    rows: seasonWithMovement,
  },
  publishedRecap: {
    weekLabel: "Week 16",
    text: MOCK_PUBLISHED_RECAP,
    disclosure: "AI-generated weekly recap",
  },
};

mkdirSync(resolve("qa-artifacts/browser-baseline"), { recursive: true });
writeFileSync(
  resolve("qa-artifacts/browser-baseline/expected-values.json"),
  JSON.stringify(expected, null, 2)
);
console.log(JSON.stringify(expected, null, 2));
