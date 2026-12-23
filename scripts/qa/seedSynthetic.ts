import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore, type Firestore, type WriteBatch } from "firebase-admin/firestore";
import {
  ACTIVE_WEEK,
  GAMES_PER_WEEK,
  LIVE_SEASON_ID,
  MOCK_PUBLISHED_RECAP,
  QA_PROJECT_ID,
  TEST_SEASON_ID,
  WEEKS_COMPLETED,
  activeWeekGameStartMs,
  liveGameId,
  liveRoundId,
  liveScores,
  liveWeekKickoff,
  pickForPlayer,
  playerIds,
  testGameId,
  testRoundId,
  ts,
} from "./syntheticSeason";

function assertEmulatorOnly() {
  const projectId =
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Refusing to seed: FIRESTORE_EMULATOR_HOST is not set.");
  }
  if (!projectId.startsWith("demo-")) {
    throw new Error("Refusing to seed: project id must start with demo-.");
  }
}

export function qaAdmin() {
  assertEmulatorOnly();
  if (!getApps().length) {
    initializeApp({ projectId: QA_PROJECT_ID });
  }
  return { auth: getAuth(), db: getFirestore() };
}

async function commitInChunks(db: Firestore, writes: Array<(batch: WriteBatch) => void>) {
  for (let i = 0; i < writes.length; i += 400) {
    const batch = db.batch();
    for (const write of writes.slice(i, i + 400)) write(batch);
    await batch.commit();
  }
}

async function clearEmulatorData() {
  const host = process.env.FIRESTORE_EMULATOR_HOST;
  const response = await fetch(
    `http://${host}/emulator/v1/projects/${QA_PROJECT_ID}/databases/(default)/documents`,
    { method: "DELETE" }
  );
  if (!response.ok) {
    throw new Error(`Could not clear emulator Firestore: ${response.status}`);
  }
}

export async function seedSyntheticSeason(opts?: { visiblePlayerCount?: number }) {
  await clearEmulatorData();
  const { auth, db } = qaAdmin();
  const ids = playerIds(opts?.visiblePlayerCount);
  const password = "qa-password-123";

  const users = [
    { uid: ids.adminId, email: "admin@qa.local", displayName: "QA Admin", role: "admin" as const },
    ...ids.visiblePlayerIds.map((uid, index) => ({
      uid,
      email: `${uid}@qa.local`,
      displayName: `Player ${String(index + 1).padStart(2, "0")}`,
      role: "player" as const,
    })),
    { uid: ids.hiddenPlayerId, email: "hidden@qa.local", displayName: "Hidden Player", role: "player" as const },
    { uid: ids.deletedPlayerId, email: "deleted@qa.local", displayName: "Deleted player", role: "player" as const },
  ];

  for (const user of users) {
    try {
      await auth.deleteUser(user.uid);
    } catch {
      // User may not exist yet.
    }
    await auth.createUser({
      uid: user.uid,
      email: user.email,
      password,
      displayName: user.displayName,
    });
  }

  const writes: Array<(batch: FirebaseFirestore.WriteBatch) => void> = [];

  writes.push(batch =>
    batch.set(db.collection("settings").doc("app"), { testToolsEnabled: true })
  );
  writes.push(batch =>
    batch.set(db.collection("leagues").doc("nfl"), { name: "NFL", code: "NFL", active: true })
  );
  writes.push(batch =>
    batch.set(db.collection("teams").doc("nfl-ari"), {
      id: "nfl-ari",
      leagueId: "nfl",
      name: "Arizona Cardinals",
      abbreviation: "ARI",
    })
  );
  writes.push(batch =>
    batch.set(db.collection("teams").doc("nfl-atl"), {
      id: "nfl-atl",
      leagueId: "nfl",
      name: "Atlanta Falcons",
      abbreviation: "ATL",
    })
  );

  for (const user of users) {
    writes.push(batch =>
      batch.set(db.collection("profiles").doc(user.uid), {
        displayName: user.displayName,
        email: user.email,
        role: user.role,
        hidden: user.uid === ids.hiddenPlayerId,
        deleted: user.uid === ids.deletedPlayerId,
        reminderEmailEnabled: true,
        rulesShown: true,
      })
    );
  }

  writes.push(batch =>
    batch.set(db.collection("seasons").doc(LIVE_SEASON_ID), {
      leagueId: "nfl",
      year: 2026,
      mode: "live",
    })
  );

  const liveNowAnchor = liveWeekKickoff(WEEKS_COMPLETED, GAMES_PER_WEEK - 1) + 8 * 60 * 60 * 1000;

  for (let week = 1; week <= WEEKS_COMPLETED; week++) {
    const roundId = liveRoundId(week);
    writes.push(batch =>
      batch.set(db.collection("rounds").doc(roundId), {
        seasonId: LIVE_SEASON_ID,
        number: week,
        name: `Week ${week}`,
        published: true,
      })
    );

    for (let gameIndex = 0; gameIndex < GAMES_PER_WEEK; gameIndex++) {
      const gameId = liveGameId(week, gameIndex);
      const startMs = liveWeekKickoff(week, gameIndex);
      const scores = liveScores(week, gameIndex);
      writes.push(batch =>
        batch.set(db.collection("games").doc(gameId), {
          seasonId: LIVE_SEASON_ID,
          roundId,
          leagueId: "nfl",
          awayTeamId: "nfl-ari",
          homeTeamId: "nfl-atl",
          startTime: ts(startMs),
          status: "final",
          awayScore: scores.awayScore,
          homeScore: scores.homeScore,
          sourceEventId: `2026_${String(week).padStart(2, "0")}_${gameIndex}`,
        })
      );

      ids.visiblePlayerIds.forEach((uid, playerIndex) => {
        const selectedTeamId = pickForPlayer(playerIndex, week, gameIndex);
        if (!selectedTeamId) return;
        writes.push(batch =>
          batch.set(db.collection("picks").doc(`${uid}_${gameId}`), {
            userId: uid,
            gameId,
            roundId,
            seasonId: LIVE_SEASON_ID,
            selectedTeamId,
          })
        );
      });

      writes.push(batch =>
        batch.set(db.collection("picks").doc(`${ids.hiddenPlayerId}_${gameId}`), {
          userId: ids.hiddenPlayerId,
          gameId,
          roundId,
          seasonId: LIVE_SEASON_ID,
          selectedTeamId: "nfl-ari",
        })
      );
    }
  }

  writes.push(batch =>
    batch.set(db.collection("weeklyRecaps").doc(liveRoundId(WEEKS_COMPLETED)), {
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(WEEKS_COMPLETED),
      weekNumber: WEEKS_COMPLETED,
      status: "published",
      draftText: MOCK_PUBLISHED_RECAP,
      publishedText: MOCK_PUBLISHED_RECAP,
      publishedTone: "balanced",
    })
  );
  writes.push(batch =>
    batch.set(db.collection("weeklyRecaps").doc(liveRoundId(WEEKS_COMPLETED - 1)), {
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(WEEKS_COMPLETED - 1),
      weekNumber: WEEKS_COMPLETED - 1,
      status: "draft",
      draftText: "Draft Week 15 recap",
      publishedText: null,
    })
  );

  const activeRoundId = liveRoundId(ACTIVE_WEEK);
  const activeNow = Date.now();
  writes.push(batch =>
    batch.set(db.collection("rounds").doc(activeRoundId), {
      seasonId: LIVE_SEASON_ID,
      number: ACTIVE_WEEK,
      name: `Week ${ACTIVE_WEEK}`,
      published: true,
    })
  );
  for (let gameIndex = 0; gameIndex < GAMES_PER_WEEK; gameIndex++) {
    const gameId = liveGameId(ACTIVE_WEEK, gameIndex);
    writes.push(batch =>
      batch.set(db.collection("games").doc(gameId), {
        seasonId: LIVE_SEASON_ID,
        roundId: activeRoundId,
        leagueId: "nfl",
        awayTeamId: "nfl-ari",
        homeTeamId: "nfl-atl",
        startTime: ts(activeWeekGameStartMs(gameIndex, activeNow)),
        status: "scheduled",
        awayScore: null,
        homeScore: null,
        sourceEventId: `2026_${String(ACTIVE_WEEK).padStart(2, "0")}_${gameIndex}`,
      })
    );
    ids.visiblePlayerIds.forEach((uid, playerIndex) => {
      const selectedTeamId = pickForPlayer(playerIndex, ACTIVE_WEEK, gameIndex);
      if (!selectedTeamId) return;
      writes.push(batch =>
        batch.set(db.collection("picks").doc(`${uid}_${gameId}`), {
          userId: uid,
          gameId,
          roundId: activeRoundId,
          seasonId: LIVE_SEASON_ID,
          selectedTeamId,
        })
      );
    });
  }

  const testNow = Date.UTC(2025, 8, 20, 18);
  writes.push(batch =>
    batch.set(db.collection("seasons").doc(TEST_SEASON_ID), {
      leagueId: "nfl",
      year: 2025,
      mode: "test",
      testNow: ts(testNow),
    })
  );
  writes.push(batch =>
    batch.set(db.collection("rounds").doc(testRoundId(1)), {
      seasonId: TEST_SEASON_ID,
      number: 1,
      name: "Week 1",
      published: false,
      testOpenAt: ts(testNow - 24 * 60 * 60 * 1000),
    })
  );
  writes.push(batch =>
    batch.set(db.collection("games").doc(testGameId(1, 0)), {
      seasonId: TEST_SEASON_ID,
      roundId: testRoundId(1),
      leagueId: "nfl",
      awayTeamId: "nfl-ari",
      homeTeamId: "nfl-atl",
      startTime: ts(testNow - 6 * 60 * 60 * 1000),
      resultRevealAt: ts(testNow - 2 * 60 * 60 * 1000),
      status: "scheduled",
      awayScore: null,
      homeScore: null,
      historicalFinal: true,
      historicalAwayScore: 27,
      historicalHomeScore: 20,
    })
  );
  writes.push(batch =>
    batch.set(db.collection("picks").doc(`${ids.visiblePlayerIds[0]}_${testGameId(1, 0)}`), {
      userId: ids.visiblePlayerIds[0],
      gameId: testGameId(1, 0),
      roundId: testRoundId(1),
      seasonId: TEST_SEASON_ID,
      selectedTeamId: "nfl-ari",
    })
  );

  await commitInChunks(db, writes);

  const { rebuildSeasonStandingsCache } = await import("../../lib/standingsWeeklyCacheStore");
  await rebuildSeasonStandingsCache(db, LIVE_SEASON_ID);
  await rebuildSeasonStandingsCache(db, TEST_SEASON_ID);

  return {
    ids,
    password,
    liveNowAnchor,
    counts: {
      profiles: users.length,
      liveRounds: WEEKS_COMPLETED + 1,
      liveGames: (WEEKS_COMPLETED + 1) * GAMES_PER_WEEK,
      writes: writes.length,
    },
  };
}

async function main() {
  const result = await seedSyntheticSeason();
  console.log(JSON.stringify({ ok: true, ...result.counts }, null, 2));
  process.exit(0);
}

const invokedDirectly = process.argv[1]?.includes("seedSynthetic");
if (invokedDirectly) {
  main().catch(error => {
    console.error(error);
    process.exit(1);
  });
}
