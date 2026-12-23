import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { seedSyntheticSeason, qaAdmin } from "./seedSynthetic";
import {
  ACTIVE_WEEK,
  LIVE_SEASON_ID,
  WEEKS_COMPLETED,
  liveGameId,
  liveRoundId,
  playerIds,
} from "./syntheticSeason";
import {
  ensureSeasonStandingsCache,
  readCachedRecapFacts,
  writeCachedRecapFacts,
  writeThenUpdateCache,
} from "../../lib/standingsWeeklyCacheStore";
import {
  buildWeeklyRecapFactsFromCache,
  recapFactsSourceKey,
} from "../../lib/weeklyRecapFactsCache";

async function measureSession(seasonId: string) {
  const { db } = qaAdmin();
  return ensureSeasonStandingsCache(db, seasonId);
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Phase 3 measurement requires the Firestore emulator.");
  }

  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  const { db } = qaAdmin();
  const ids = playerIds(14);

  const weekSession = await measureSession(LIVE_SEASON_ID);
  const seasonSession = await measureSession(LIVE_SEASON_ID);

  const newPickGame = liveGameId(ACTIVE_WEEK, 14);
  const newPickRef = db.collection("picks").doc(`${ids.visiblePlayerIds[13]}_${newPickGame}`);
  const beforeNew = await newPickRef.get();
  const newPick = await writeThenUpdateCache(
    db,
    {
      type: "pick",
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(ACTIVE_WEEK),
      userId: ids.visiblePlayerIds[13],
      gameId: newPickGame,
      isNewPick: !beforeNew.exists,
      reason: "pick-create",
    },
    async () => {
      await newPickRef.set({
        userId: ids.visiblePlayerIds[13],
        gameId: newPickGame,
        roundId: liveRoundId(ACTIVE_WEEK),
        seasonId: LIVE_SEASON_ID,
        selectedTeamId: "nfl-ari",
      });
    }
  );

  const changedPickRef = db.collection("picks").doc(`${ids.visiblePlayerIds[0]}_${liveGameId(ACTIVE_WEEK, 15)}`);
  const changedPick = await writeThenUpdateCache(
    db,
    {
      type: "pick",
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(ACTIVE_WEEK),
      userId: ids.visiblePlayerIds[0],
      gameId: liveGameId(ACTIVE_WEEK, 15),
      isNewPick: false,
      reason: "pick-update",
    },
    async () => {
      await changedPickRef.set(
        {
          userId: ids.visiblePlayerIds[0],
          gameId: liveGameId(ACTIVE_WEEK, 15),
          roundId: liveRoundId(ACTIVE_WEEK),
          seasonId: LIVE_SEASON_ID,
          selectedTeamId: "nfl-atl",
        },
        { merge: true }
      );
    }
  );

  const correction = await writeThenUpdateCache(
    db,
    { type: "week", seasonId: LIVE_SEASON_ID, roundId: liveRoundId(1), reason: "result-correction" },
    async () => {
      await db.collection("games").doc(liveGameId(1, 1)).update({
        awayScore: 30,
        homeScore: 10,
        status: "final",
      });
    }
  );

  const nflSync = await writeThenUpdateCache(
    db,
    { type: "week", seasonId: LIVE_SEASON_ID, roundId: liveRoundId(2), reason: "nfl-sync" },
    async () => {
      await db.collection("games").doc(liveGameId(2, 0)).update({
        awayScore: 21,
        homeScore: 17,
        status: "final",
      });
    }
  );

  const ensured = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  const profiles = (await db.collection("profiles").get()).docs.map(item => ({
    id: item.id,
    displayName: String(item.data().displayName || ""),
    hidden: item.data().hidden === true,
    deleted: item.data().deleted === true,
  }));
  const games = (await db.collection("games").where("seasonId", "==", LIVE_SEASON_ID).get()).docs.map(item => ({
    id: item.id,
    ...item.data(),
  })) as any[];
  const rounds = (await db.collection("rounds").where("seasonId", "==", LIVE_SEASON_ID).get()).docs.map(item => ({
    id: item.id,
    ...item.data(),
  })) as any[];
  const season = { id: LIVE_SEASON_ID, ...(await db.collection("seasons").doc(LIVE_SEASON_ID).get()).data() };
  const facts = buildWeeklyRecapFactsFromCache({
    round: rounds.find(round => round.id === liveRoundId(WEEKS_COMPLETED)),
    season: season as any,
    seasonRounds: rounds,
    profiles,
    games,
    weeks: ensured.weeks,
  });
  const sourceKey = recapFactsSourceKey({
    weeks: ensured.weeks,
    weekNumber: WEEKS_COMPLETED,
    profileRevision: ensured.meta.profileRevision,
  });
  await writeCachedRecapFacts(db, LIVE_SEASON_ID, liveRoundId(WEEKS_COMPLETED), sourceKey, facts);
  const firstFacts = await readCachedRecapFacts(db, LIVE_SEASON_ID, liveRoundId(WEEKS_COMPLETED));
  const secondFacts = await readCachedRecapFacts(db, LIVE_SEASON_ID, liveRoundId(WEEKS_COMPLETED));

  await db.collection("standingsCache").doc(LIVE_SEASON_ID).delete();
  const miss = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);

  const concurrent = await Promise.all([
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
  ]);

  await seedSyntheticSeason({ visiblePlayerCount: 40 });
  const fortyHit = await measureSession(LIVE_SEASON_ID);

  await seedSyntheticSeason({ visiblePlayerCount: 14 });

  const report = {
    generatedAt: new Date().toISOString(),
    productionDataAccessed: false,
    weekSession: weekSession.tally,
    seasonSession: seasonSession.tally,
    newPick,
    changedPick,
    correction,
    nflSync,
    recapFacts: {
      firstRead: Boolean(firstFacts),
      secondReadReused: firstFacts?.sourceKey === secondFacts?.sourceKey,
    },
    cacheMiss: miss.tally,
    concurrent: concurrent.map(item => item.tally),
    fortyHit: fortyHit.tally,
  };

  mkdirSync(resolve("qa-artifacts"), { recursive: true });
  writeFileSync(resolve("qa-artifacts/phase3-cache-costs.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
