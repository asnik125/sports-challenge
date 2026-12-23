import { Timestamp } from "firebase-admin/firestore";

export const QA_PROJECT_ID = "demo-sports-challenge-qa";
export const LIVE_SEASON_ID = "nfl-2026";
export const TEST_SEASON_ID = "nfl-2025-test";
export const VISIBLE_PLAYER_COUNT = 14;
export const WEEKS_COMPLETED = 16;
export const ACTIVE_WEEK = 17;
export const GAMES_PER_WEEK = 16;
export const MOCK_PUBLISHED_RECAP =
  "QA MOCK RECAP: Week 16 is complete. Player 01 leads the season standings.";

export type SyntheticIds = {
  visiblePlayerIds: string[];
  hiddenPlayerId: string;
  deletedPlayerId: string;
  adminId: string;
};

export function playerIds(visiblePlayerCount = VISIBLE_PLAYER_COUNT): SyntheticIds {
  return {
    visiblePlayerIds: Array.from({ length: visiblePlayerCount }, (_, i) => `player-${String(i + 1).padStart(2, "0")}`),
    hiddenPlayerId: "player-hidden",
    deletedPlayerId: "player-deleted",
    adminId: "admin-qa",
  };
}

export function ts(ms: number) {
  return Timestamp.fromMillis(ms);
}

// Week 16 must already be complete on the Phase 1 date (2026-12-23).
const WEEK1_KICKOFF = Date.UTC(2026, 8, 3, 17, 0, 0);
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const GAME_GAP_MS = 3 * 60 * 60 * 1000;

export function liveWeekKickoff(week: number, gameIndex: number) {
  return WEEK1_KICKOFF + (week - 1) * WEEK_MS + gameIndex * GAME_GAP_MS;
}

export function liveRoundId(week: number) {
  return `nfl-2026-week-${week}`;
}

export function liveGameId(week: number, gameIndex: number) {
  return `live-w${week}-g${gameIndex}`;
}

export function testRoundId(week: number) {
  return `nfl-2025-test-week-${week}`;
}

export function testGameId(week: number, gameIndex: number) {
  return `test-w${week}-g${gameIndex}`;
}

/** Deterministic winner: even games → away, odd → home. Week 4 game 0 is a tie. */
export function liveScores(week: number, gameIndex: number) {
  if (week === 4 && gameIndex === 0) {
    return { awayScore: 17, homeScore: 17 };
  }
  if (gameIndex % 2 === 0) {
    return { awayScore: 24, homeScore: 17 };
  }
  return { awayScore: 13, homeScore: 20 };
}

export function liveWinnerTeamId(week: number, gameIndex: number) {
  const scores = liveScores(week, gameIndex);
  if (scores.awayScore === scores.homeScore) return null;
  return scores.awayScore > scores.homeScore ? "nfl-ari" : "nfl-atl";
}

export function pickForPlayer(playerIndex: number, week: number, gameIndex: number) {
  // Player 14 misses every 5th game. Others pick the winner except player 13,
  // who always picks the away team. Player 02 misses Week 16 so rank movement
  // is visible after that week.
  if (week === 16 && playerIndex === 1) return null;
  if (playerIndex === 13 && gameIndex % 5 === 0) return null;
  if (playerIndex === 12) return "nfl-ari";
  const winner = liveWinnerTeamId(week, gameIndex);
  if (playerIndex >= 14) return winner || (gameIndex % 2 === 0 ? "nfl-ari" : "nfl-atl");
  if (!winner) return gameIndex % 2 === 0 ? "nfl-ari" : "nfl-atl";
  return winner;
}

export function activeWeekGameStartMs(gameIndex: number, nowMs = Date.now()) {
  // First four games have kicked off; the rest remain in the future.
  if (gameIndex < 4) return nowMs - (12 - gameIndex) * 60 * 60 * 1000;
  return nowMs + (gameIndex - 3) * 3 * 60 * 60 * 1000;
}
