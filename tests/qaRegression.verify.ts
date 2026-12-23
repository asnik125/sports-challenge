/**
 * Emulator-backed regression for standings, recaps, results, isolation and players.
 * Uses synthetic data only.
 */
import assert from "node:assert/strict";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  collection,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  query,
  updateDoc,
  where,
} from "firebase/firestore";
import { persistRecapDraft, publishRecapDraft } from "../lib/weeklyRecapPersist";
import {
  buildSeasonChartSeries,
  buildStandingsRows,
  pickMapFromRows,
  seasonVisibleGames,
  visibleStandingsProfiles,
  weekVisibleGames,
} from "../lib/standingsView";
import { computeStandingMetrics } from "../lib/standingsScope";
import { classifyNflResultSync, NFL_RESULT_SYNC_MIN_AGE_MS } from "../lib/nflResultSync";
import { seedSyntheticSeason, qaAdmin } from "../scripts/qa/seedSynthetic";
import {
  LIVE_SEASON_ID,
  MOCK_PUBLISHED_RECAP,
  QA_PROJECT_ID,
  TEST_SEASON_ID,
  WEEKS_COMPLETED,
  liveGameId,
  liveRoundId,
  playerIds,
  testGameId,
} from "../scripts/qa/syntheticSeason";

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("QA regression requires the Firestore emulator.");
  }

  const seeded = await seedSyntheticSeason();
  const { db: adminDb } = qaAdmin();
  const ids = playerIds();

  const app = initializeApp({
    apiKey: "demo-api-key",
    projectId: QA_PROJECT_ID,
    appId: "demo-app-id",
  });
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  await signInWithEmailAndPassword(auth, `${ids.visiblePlayerIds[0]}@qa.local`, seeded.password);

  const profileSnap = await adminDb.collection("profiles").get();
  const directory = profileSnap.docs.map(item => ({ id: item.id, ...item.data() } as any));
  const visible = visibleStandingsProfiles(directory.filter(row => row.role !== "admin" || true));
  const visiblePlayers = visible.filter(row => row.hidden !== true && row.role !== "admin");
  assert.equal(
    visiblePlayers.filter(row => String(row.id).startsWith("player-") && row.id !== ids.hiddenPlayerId).length >= 14,
    true
  );
  assert.equal(visible.some(row => row.id === ids.hiddenPlayerId), false);
  assert.equal(visible.some(row => row.id === ids.deletedPlayerId), true);

  const rounds = (await getDocs(collection(db, "rounds"))).docs.map(item => ({ id: item.id, ...item.data() } as any));
  const games = (await getDocs(collection(db, "games"))).docs.map(item => ({ id: item.id, ...item.data() } as any));
  const seasons = (await getDocs(collection(db, "seasons"))).docs.map(item => ({ id: item.id, ...item.data() } as any));
  const liveSeason = seasons.find(season => season.id === LIVE_SEASON_ID);
  const testSeason = seasons.find(season => season.id === TEST_SEASON_ID);
  assert.ok(liveSeason);
  assert.ok(testSeason);

  const readableGames = games.filter(game => game.startTime.toMillis() <= Date.now());
  const pickSnaps = await Promise.all(
    readableGames.map(game => getDocs(query(collection(db, "picks"), where("gameId", "==", game.id))))
  );
  const picks = pickSnaps.flatMap(snap => snap.docs.map(item => item.data() as any));
  const pickMap = pickMapFromRows(picks);

  const weekGames = weekVisibleGames({
    games,
    roundId: liveRoundId(WEEKS_COMPLETED),
    season: liveSeason,
    effectiveNow: Date.now(),
  });
  const weekRows = buildStandingsRows(
    visiblePlayers.filter(row => ids.visiblePlayerIds.includes(row.id)),
    weekGames,
    pickMap
  );
  assert.equal(weekRows.length, 14);
  assert.equal(weekRows[0].points >= weekRows[weekRows.length - 1].points, true);

  const seasonGames = seasonVisibleGames({
    games,
    rounds,
    seasonId: LIVE_SEASON_ID,
    season: liveSeason,
    effectiveNow: Date.now(),
  });
  assert.equal(seasonGames.every(game => game.seasonId === LIVE_SEASON_ID), true);
  const seasonRows = buildStandingsRows(
    visiblePlayers.filter(row => ids.visiblePlayerIds.includes(row.id)),
    seasonGames,
    pickMap
  );
  assert.equal(seasonRows.length, 14);
  assert.equal(seasonRows[0].points > 0, true);

  const chart = buildSeasonChartSeries({
    seasonId: LIVE_SEASON_ID,
    season: liveSeason,
    rounds,
    games,
    profiles: seasonRows,
    selectedChartPlayers: seasonRows.map(row => row.id),
    pickMap,
  });
  assert.equal(chart.length, 14);
  assert.equal(chart[0].points[15].future, false);
  assert.equal(chart[0].points[16].future, true);

  const published = await getDoc(doc(db, "weeklyRecaps", liveRoundId(WEEKS_COMPLETED)));
  assert.equal(published.exists(), true);
  assert.equal(published.data()?.status, "published");
  assert.equal(published.data()?.publishedText, MOCK_PUBLISHED_RECAP);

  let draftDenied = false;
  try {
    await getDoc(doc(db, "weeklyRecaps", liveRoundId(WEEKS_COMPLETED - 1)));
  } catch {
    draftDenied = true;
  }
  assert.equal(draftDenied, true);

  const testGame = games.find(game => game.id === testGameId(1, 0));
  assert.ok(testGame);
  const liveOnly = seasonGames.filter(game => game.id === testGameId(1, 0));
  assert.equal(liveOnly.length, 0);

  const correctionGameId = liveGameId(1, 1);
  const beforeCorrection = computeStandingMetrics(
    seasonGames.filter(game => game.id === correctionGameId),
    {
      [correctionGameId]: pickMap[`${ids.visiblePlayerIds[0]}_${correctionGameId}`]
        ? { selectedTeamId: pickMap[`${ids.visiblePlayerIds[0]}_${correctionGameId}`].selectedTeamId }
        : undefined,
    }
  );
  await adminDb.collection("games").doc(correctionGameId).update({
    awayScore: 30,
    homeScore: 10,
    status: "final",
  });
  const corrected = (await adminDb.collection("games").doc(correctionGameId).get()).data()!;
  const afterCorrection = computeStandingMetrics(
    [{ id: correctionGameId, ...corrected } as any],
    {
      [correctionGameId]: pickMap[`${ids.visiblePlayerIds[0]}_${correctionGameId}`]
        ? { selectedTeamId: pickMap[`${ids.visiblePlayerIds[0]}_${correctionGameId}`].selectedTeamId }
        : undefined,
    }
  );
  assert.notEqual(beforeCorrection.points, afterCorrection.points);

  const kickoff = Date.now() - NFL_RESULT_SYNC_MIN_AGE_MS - 1000;
  const sync = classifyNflResultSync(
    {
      id: "sync-1",
      status: "scheduled",
      awayScore: null,
      homeScore: null,
      sourceEventId: "2026_01_ARI_ATL",
      startTimeMs: kickoff,
    },
    {
      sourceEventId: "2026_01_ARI_ATL",
      historicalFinal: true,
      historicalAwayScore: 20,
      historicalHomeScore: 24,
    },
    Date.now()
  );
  assert.equal(sync.outcome, "willUpdate");

  await persistRecapDraft(adminDb, {
    roundId: liveRoundId(1),
    seasonId: LIVE_SEASON_ID,
    weekNumber: 1,
    draftText: "Generated draft for week 1",
    facts: { weekNumber: 1 } as any,
    tone: "balanced",
    model: "qa-mock",
    generatedBy: ids.adminId,
  });
  const draft = await adminDb.collection("weeklyRecaps").doc(liveRoundId(1)).get();
  assert.equal(draft.data()?.status, "draft");
  assert.equal(draft.data()?.draftText, "Generated draft for week 1");

  await publishRecapDraft(adminDb, {
    roundId: liveRoundId(1),
    draftText: "Published week 1 recap",
    publishedBy: ids.adminId,
  });
  const newlyPublished = await getDoc(doc(db, "weeklyRecaps", liveRoundId(1)));
  assert.equal(newlyPublished.data()?.publishedText, "Published week 1 recap");

  await adminDb.collection("profiles").doc(ids.visiblePlayerIds[1]).update({ hidden: true });
  const afterHide = visibleStandingsProfiles(
    (await adminDb.collection("profiles").get()).docs.map(item => ({ id: item.id, ...item.data() } as any))
  );
  assert.equal(afterHide.some(row => row.id === ids.visiblePlayerIds[1]), false);

  let clientRenameDenied = false;
  try {
    await updateDoc(doc(db, "profiles", ids.visiblePlayerIds[0]), { displayName: "Renamed QA" });
  } catch {
    clientRenameDenied = true;
  }
  assert.equal(clientRenameDenied, true);
  await adminDb.collection("profiles").doc(ids.visiblePlayerIds[0]).update({ displayName: "Renamed QA" });
  const renamed = await getDoc(doc(db, "profiles", ids.visiblePlayerIds[0]));
  assert.equal(renamed.data()?.displayName, "Renamed QA");

  await adminDb.collection("profiles").doc(ids.visiblePlayerIds[2]).delete();
  const afterDelete = await adminDb.collection("profiles").doc(ids.visiblePlayerIds[2]).get();
  assert.equal(afterDelete.exists, false);

  const liveSeasonSnap = await adminDb.collection("seasons").doc(LIVE_SEASON_ID).get();
  assert.equal(liveSeasonSnap.data()?.mode, "live");
  const testSeasonSnap = await adminDb.collection("seasons").doc(TEST_SEASON_ID).get();
  assert.equal(testSeasonSnap.data()?.mode, "test");

  console.log("qa emulator regression: ALL CHECKS PASSED");
  process.exit(0);
}

main().catch(error => {
  console.error("qa emulator regression FAILED:", error);
  process.exit(1);
});
