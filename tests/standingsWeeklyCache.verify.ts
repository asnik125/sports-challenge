/**
 * Emulator comparison of weekly cache derivation against current standings
 * helpers, Phase 1 expected-values.json, and 14/40 player fixtures.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { initializeApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signInWithEmailAndPassword } from "firebase/auth";
import {
  connectFirestoreEmulator,
  doc,
  getDoc,
  getFirestore,
  setDoc,
} from "firebase/firestore";
import {
  cacheContainsPickSelections,
  deriveSeasonChartFromCache,
  deriveSeasonStandingsFromCache,
  deriveWeekStandingsFromCache,
} from "../lib/standingsWeeklyCache";
import {
  readSeasonStandingsCacheHit,
  rebuildSeasonStandingsCache,
} from "../lib/standingsWeeklyCacheStore";
import {
  buildSeasonChartSeries,
  buildStandingsRows,
  computeSeasonRankMovement,
  pickMapFromRows,
  seasonVisibleGames,
  visibleStandingsProfiles,
  weekVisibleGames,
} from "../lib/standingsView";
import { countableRoundIdsForSeason } from "../lib/standingsScope";
import { seedSyntheticSeason, qaAdmin } from "../scripts/qa/seedSynthetic";
import {
  ACTIVE_WEEK,
  LIVE_SEASON_ID,
  QA_PROJECT_ID,
  TEST_SEASON_ID,
  WEEKS_COMPLETED,
  liveRoundId,
  playerIds,
} from "../scripts/qa/syntheticSeason";

function comparable(rows: Array<{ id: string; points: number; attempts: number; missed: number; accuracy: number; rank?: number; movement?: number }>) {
  return rows.map(row => ({
    id: row.id,
    points: row.points,
    attempts: row.attempts,
    missed: row.missed,
    accuracy: Number(row.accuracy.toFixed(10)),
    rank: row.rank,
    movement: row.movement ?? 0,
  }));
}

async function loadSource(adminDb: FirebaseFirestore.Firestore) {
  const profiles = (await adminDb.collection("profiles").get()).docs.map(item => ({ id: item.id, ...item.data() } as any));
  const rounds = (await adminDb.collection("rounds").get()).docs.map(item => ({ id: item.id, ...item.data() } as any));
  const games = (await adminDb.collection("games").get()).docs.map(item => ({ id: item.id, ...item.data() } as any));
  const picks = (await adminDb.collection("picks").get()).docs.map(item => item.data() as any);
  const seasons = (await adminDb.collection("seasons").get()).docs.map(item => ({ id: item.id, ...item.data() } as any));
  return { profiles, rounds, games, picks, seasons };
}

async function compareSeason(opts: {
  visiblePlayerCount: number;
  expected?: any;
}) {
  const seeded = await seedSyntheticSeason({ visiblePlayerCount: opts.visiblePlayerCount });
  const { db: adminDb } = qaAdmin();
  const ids = playerIds(opts.visiblePlayerCount);
  const source = await loadSource(adminDb);
  const liveSeason = source.seasons.find(season => season.id === LIVE_SEASON_ID);
  const testSeason = source.seasons.find(season => season.id === TEST_SEASON_ID);
  assert.ok(liveSeason);
  assert.ok(testSeason);

  const visible = visibleStandingsProfiles(source.profiles);
  const pickMap = pickMapFromRows(source.picks);
  const now = Date.now();

  const rebuiltLive = await rebuildSeasonStandingsCache(adminDb, LIVE_SEASON_ID);
  const rebuiltTest = await rebuildSeasonStandingsCache(adminDb, TEST_SEASON_ID);
  assert.equal(rebuiltLive.meta.seasonId, LIVE_SEASON_ID);
  assert.equal(rebuiltTest.meta.seasonId, TEST_SEASON_ID);
  assert.equal(rebuiltLive.weeks.every(week => week.seasonId === LIVE_SEASON_ID), true);
  assert.equal(rebuiltTest.weeks.every(week => week.seasonId === TEST_SEASON_ID), true);
  assert.equal(rebuiltLive.weeks.some(week => cacheContainsPickSelections(week)), false);

  const week16Cache = rebuiltLive.weeks.find(week => week.roundId === liveRoundId(WEEKS_COMPLETED));
  const week17Cache = rebuiltLive.weeks.find(week => week.roundId === liveRoundId(ACTIVE_WEEK));
  assert.ok(week16Cache);
  assert.ok(week17Cache);
  assert.equal(week16Cache.weekCompleted, true);
  assert.equal(week17Cache.weekCompleted, false);

  const week16Games = weekVisibleGames({
    games: source.games,
    roundId: liveRoundId(WEEKS_COMPLETED),
    season: liveSeason,
    effectiveNow: now,
  });
  const week16Profiles = visible.filter(row => ids.visiblePlayerIds.includes(row.id));
  const oldWeek16 = buildStandingsRows(week16Profiles, week16Games, pickMap);
  const newWeek16 = deriveWeekStandingsFromCache({
    cache: week16Cache,
    profiles: week16Profiles,
  });
  assert.deepEqual(
    comparable(newWeek16),
    comparable(oldWeek16.map((row, index) => ({ ...row, rank: index + 1 })))
  );

  const newWeek17 = deriveWeekStandingsFromCache({
    cache: week17Cache,
    profiles: week16Profiles,
  });
  for (const row of newWeek17) {
    const expectedSubmitted = source.picks.filter(
      pick => pick.userId === row.id && pick.roundId === liveRoundId(ACTIVE_WEEK)
    ).length;
    assert.equal(row.submittedPicks, expectedSubmitted);
  }

  const seasonGames = seasonVisibleGames({
    games: source.games,
    rounds: source.rounds,
    seasonId: LIVE_SEASON_ID,
    season: liveSeason,
    effectiveNow: now,
  });
  const oldSeason = buildStandingsRows(visible, seasonGames, pickMap);
  const newSeason = deriveSeasonStandingsFromCache({
    weeks: rebuiltLive.weeks,
    profiles: source.profiles,
  });
  const oldMovement = computeSeasonRankMovement({
    seasonId: LIVE_SEASON_ID,
    season: liveSeason,
    standings: oldSeason,
    rounds: source.rounds,
    games: source.games,
    profiles: visible,
    pickMap,
    effectiveNow: now,
    countableRoundIds: countableRoundIdsForSeason(source.rounds, LIVE_SEASON_ID, liveSeason),
  });
  assert.deepEqual(
    comparable(newSeason),
    comparable(oldSeason.map((row, index) => ({ ...row, rank: index + 1, movement: oldMovement[row.id] || 0 })))
  );

  const oldChart = buildSeasonChartSeries({
    seasonId: LIVE_SEASON_ID,
    season: liveSeason,
    rounds: source.rounds,
    games: source.games,
    profiles: visible,
    selectedChartPlayers: ids.visiblePlayerIds,
    pickMap,
  });
  const newChart = deriveSeasonChartFromCache({
    weeks: rebuiltLive.weeks,
    profiles: source.profiles,
    selectedChartPlayers: ids.visiblePlayerIds,
  });
  assert.equal(newChart.length, oldChart.length);
  for (let i = 0; i < oldChart.length; i++) {
    assert.equal(newChart[i].id, oldChart[i].id);
    assert.deepEqual(
      newChart[i].points.map(point => [point.week, point.correct, point.future, point.missed]),
      oldChart[i].points.map(point => [point.week, point.correct, point.future, point.missed])
    );
  }

  if (opts.expected) {
    const expectedWeek = opts.expected.week16Completed.rows;
    assert.deepEqual(
      newWeek16.map(row => ({
        id: row.id,
        displayName: row.displayName,
        points: row.points,
        attempts: row.attempts,
        missed: row.missed,
        accuracy: row.accuracy,
        rank: row.rank,
      })),
      expectedWeek
    );
    for (const expected of opts.expected.week17Active.picksMade) {
      const row = newWeek17.find(item => item.id === expected.id);
      assert.ok(row);
      assert.equal(row.submittedPicks, expected.submitted);
    }
    assert.deepEqual(
      newSeason.map(row => ({
        id: row.id,
        displayName: row.displayName,
        points: row.points,
        attempts: row.attempts,
        missed: row.missed,
        accuracy: row.accuracy,
        rank: row.rank,
        movement: row.movement,
      })),
      opts.expected.seasonThroughWeek16.rows
    );
  }

  const sourceGamesBefore = (await adminDb.collection("games").doc("live-w1-g0").get()).data();
  await rebuildSeasonStandingsCache(adminDb, LIVE_SEASON_ID);
  const sourceGamesAfter = (await adminDb.collection("games").doc("live-w1-g0").get()).data();
  assert.deepEqual(sourceGamesAfter, sourceGamesBefore);

  const app = initializeApp(
    {
      apiKey: "demo-api-key",
      projectId: QA_PROJECT_ID,
      appId: "demo-app-id",
    },
    `cache-client-${opts.visiblePlayerCount}`
  );
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  await signInWithEmailAndPassword(auth, `${ids.visiblePlayerIds[0]}@qa.local`, seeded.password);

  let clientReadDenied = false;
  try {
    await getDoc(doc(db, "standingsCache", LIVE_SEASON_ID));
  } catch {
    clientReadDenied = true;
  }
  assert.equal(clientReadDenied, true);

  let clientWriteDenied = false;
  try {
    await setDoc(doc(db, "standingsCache", LIVE_SEASON_ID), { revision: 99 });
  } catch {
    clientWriteDenied = true;
  }
  assert.equal(clientWriteDenied, true);

  const cached = await readSeasonStandingsCacheHit(adminDb, LIVE_SEASON_ID);
  assert.equal(cached.meta?.stale, false);
  assert.equal(cached.weeks.length, rebuiltLive.weeks.length);

  return {
    visiblePlayerCount: opts.visiblePlayerCount,
    week16Rows: newWeek16.length,
    seasonRows: newSeason.length,
    liveRevision: rebuiltLive.meta.revision,
    cacheHitReads: cached.tally.reads,
  };
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Weekly cache verification requires the Firestore emulator.");
  }

  const expected = JSON.parse(
    readFileSync(resolve("qa-artifacts/browser-baseline/expected-values.json"), "utf8")
  );
  const fourteen = await compareSeason({ visiblePlayerCount: 14, expected });
  const forty = await compareSeason({ visiblePlayerCount: 40 });
  await seedSyntheticSeason({ visiblePlayerCount: 14 });

  console.log(
    JSON.stringify(
      {
        ok: true,
        fourteen,
        forty,
        expectedValuesCompared: true,
        qaReseededPlayers: 14,
      },
      null,
      2
    )
  );
  process.exit(0);
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : "cache verify failed");
  process.exit(1);
});
