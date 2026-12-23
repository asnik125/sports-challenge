/**
 * Emulator verification for Phase 3 cache updates, privacy, recovery and recap facts.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import { connectFirestoreEmulator, doc, getDoc, getFirestore } from "firebase/firestore";
import { seedSyntheticSeason, qaAdmin } from "../scripts/qa/seedSynthetic";
import {
  ACTIVE_WEEK,
  LIVE_SEASON_ID,
  MOCK_PUBLISHED_RECAP,
  QA_PROJECT_ID,
  WEEKS_COMPLETED,
  liveGameId,
  liveRoundId,
  playerIds,
} from "../scripts/qa/syntheticSeason";
import {
  applyPickCountCacheUpdate,
  enqueueCachePending,
  ensureSeasonStandingsCache,
  readCachedRecapFacts,
  recomputeWeeklyStandingsCache,
  writeCachedRecapFacts,
  writeThenUpdateCache,
} from "../lib/standingsWeeklyCacheStore";
import {
  cacheContainsPickSelections,
  deriveSeasonStandingsFromCache,
  deriveWeekStandingsFromCache,
} from "../lib/standingsWeeklyCache";
import {
  buildWeeklyRecapFactsFromCache,
  recapFactsSourceKey,
} from "../lib/weeklyRecapFactsCache";
import { visibleStandingsProfiles } from "../lib/standingsView";

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Phase 3 cache verification requires the Firestore emulator.");
  }

  const seeded = await seedSyntheticSeason({ visiblePlayerCount: 14 });
  const { db } = qaAdmin();
  const ids = playerIds(14);
  const expected = JSON.parse(readFileSync(resolve("qa-artifacts/browser-baseline/expected-values.json"), "utf8"));

  const first = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(first.weeks.some(week => cacheContainsPickSelections(week)), false);
  const week16 = first.weeks.find(week => week.roundId === liveRoundId(WEEKS_COMPLETED))!;
  const week17 = first.weeks.find(week => week.roundId === liveRoundId(ACTIVE_WEEK))!;
  const week1Revision = first.weeks.find(week => week.roundId === liveRoundId(1))!.revision;
  const profiles = visibleStandingsProfiles(
    (await db.collection("profiles").get()).docs.map(item => ({ id: item.id, ...item.data() } as any))
  );
  const week16Profiles = profiles.filter(row => ids.visiblePlayerIds.includes(row.id));
  const derivedWeek16 = deriveWeekStandingsFromCache({ cache: week16, profiles: week16Profiles });
  assert.deepEqual(
    derivedWeek16.map(row => ({
      id: row.id,
      displayName: row.displayName,
      points: row.points,
      attempts: row.attempts,
      missed: row.missed,
      accuracy: row.accuracy,
      rank: row.rank,
    })),
    expected.week16Completed.rows
  );

  const pickGame = liveGameId(ACTIVE_WEEK, 15);
  const pickRef = db.collection("picks").doc(`${ids.visiblePlayerIds[0]}_${pickGame}`);
  const beforePick = await pickRef.get();
  await writeThenUpdateCache(
    db,
    {
      type: "pick",
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(ACTIVE_WEEK),
      userId: ids.visiblePlayerIds[0],
      gameId: pickGame,
      isNewPick: !beforePick.exists,
      reason: beforePick.exists ? "pick-update" : "pick-create",
    },
    async () => {
      await pickRef.set({
        userId: ids.visiblePlayerIds[0],
        gameId: pickGame,
        roundId: liveRoundId(ACTIVE_WEEK),
        seasonId: LIVE_SEASON_ID,
        selectedTeamId: beforePick.exists ? "nfl-atl" : "nfl-ari",
      });
    }
  );
  const afterPick = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(
    afterPick.weeks.find(week => week.roundId === liveRoundId(1))!.revision,
    week1Revision
  );
  const updatedWeek17 = afterPick.weeks.find(week => week.roundId === liveRoundId(ACTIVE_WEEK))!;
  assert.notEqual(updatedWeek17.revision, week17.revision);

  const correctionGame = liveGameId(1, 1);
  await writeThenUpdateCache(
    db,
    { type: "week", seasonId: LIVE_SEASON_ID, roundId: liveRoundId(1), reason: "result-correction" },
    async () => {
      await db.collection("games").doc(correctionGame).update({
        awayScore: 30,
        homeScore: 10,
        status: "final",
      });
    }
  );
  const afterCorrection = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(
    afterCorrection.weeks.find(week => week.roundId === liveRoundId(2))!.revision,
    first.weeks.find(week => week.roundId === liveRoundId(2))!.revision
  );

  await enqueueCachePending(db, {
    type: "week",
    seasonId: LIVE_SEASON_ID,
    roundId: liveRoundId(3),
    reason: "forced-pending",
  });
  const recovered = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(recovered.meta.pendingCount, 0);

  const recapProfiles = (await db.collection("profiles").get()).docs.map(item => ({
    id: item.id,
    displayName: String(item.data().displayName || ""),
    hidden: item.data().hidden === true,
    deleted: item.data().deleted === true,
  }));
  const recapGames = (await db.collection("games").where("seasonId", "==", LIVE_SEASON_ID).get()).docs.map(item => ({
    id: item.id,
    ...item.data(),
  })) as any[];
  const recapRounds = (await db.collection("rounds").where("seasonId", "==", LIVE_SEASON_ID).get()).docs.map(item => ({
    id: item.id,
    ...item.data(),
  })) as any[];
  const liveSeason = { id: LIVE_SEASON_ID, ...(await db.collection("seasons").doc(LIVE_SEASON_ID).get()).data() };
  const facts = buildWeeklyRecapFactsFromCache({
    round: recapRounds.find(round => round.id === liveRoundId(WEEKS_COMPLETED)),
    season: liveSeason as any,
    seasonRounds: recapRounds,
    profiles: recapProfiles,
    games: recapGames,
    weeks: recovered.weeks,
  });
  const sourceKey = recapFactsSourceKey({
    weeks: recovered.weeks,
    weekNumber: WEEKS_COMPLETED,
    profileRevision: recovered.meta.profileRevision,
  });
  await writeCachedRecapFacts(db, LIVE_SEASON_ID, liveRoundId(WEEKS_COMPLETED), sourceKey, facts);
  const reused = await readCachedRecapFacts(db, LIVE_SEASON_ID, liveRoundId(WEEKS_COMPLETED));
  assert.equal(reused?.sourceKey, sourceKey);

  const published = await db.collection("weeklyRecaps").doc(liveRoundId(WEEKS_COMPLETED)).get();
  assert.equal(published.data()?.publishedText, MOCK_PUBLISHED_RECAP);
  const recapHit = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(recapHit.meta.session?.publishedRecap?.text, MOCK_PUBLISHED_RECAP);
  await db.collection("weeklyRecaps").doc(liveRoundId(WEEKS_COMPLETED)).update({
    publishedText: "QA UPDATED RECAP: published text changed outside the cache session.",
  });
  const recapRefresh = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(
    recapRefresh.meta.session?.publishedRecap?.text,
    "QA UPDATED RECAP: published text changed outside the cache session."
  );
  await db.collection("weeklyRecaps").doc(liveRoundId(WEEKS_COMPLETED)).update({
    publishedText: MOCK_PUBLISHED_RECAP,
  });

  const app = initializeApp(
    { apiKey: "demo-api-key", projectId: QA_PROJECT_ID, appId: "demo-app-id" },
    "phase3-cache-client"
  );
  const auth = getAuth(app);
  const clientDb = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(clientDb, "127.0.0.1", 8080);
  await signInWithEmailAndPassword(auth, `${ids.visiblePlayerIds[0]}@qa.local`, seeded.password);
  let denied = false;
  try {
    await getDoc(doc(clientDb, "standingsCache", LIVE_SEASON_ID));
  } catch {
    denied = true;
  }
  assert.equal(denied, true);

  const seasonRows = deriveSeasonStandingsFromCache({ weeks: recovered.weeks, profiles });
  assert.equal(seasonRows.some(row => row.id === ids.hiddenPlayerId), false);

  await applyPickCountCacheUpdate(db, {
    seasonId: LIVE_SEASON_ID,
    roundId: liveRoundId(ACTIVE_WEEK),
    userId: ids.visiblePlayerIds[1],
    isNewPick: false,
  });
  await recomputeWeeklyStandingsCache(db, LIVE_SEASON_ID, liveRoundId(ACTIVE_WEEK));

  await db.collection("standingsCache").doc(LIVE_SEASON_ID).delete();
  const concurrentMisses = await Promise.all([
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
  ]);
  for (const miss of concurrentMisses) {
    assert.equal(miss.weeks.length > 0, true);
    assert.equal(miss.meta.schemaVersion, 3);
    assert.equal(Boolean(miss.meta.session), true);
  }
  const recoveredMisses = concurrentMisses.filter(miss => miss.recovered).length;
  assert.equal(recoveredMisses <= 1, true);

  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  console.log(JSON.stringify({ ok: true, expectedValuesCompared: true, recapFactsReused: true }, null, 2));
  process.exit(0);
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : "phase 3 verify failed");
  process.exit(1);
});
