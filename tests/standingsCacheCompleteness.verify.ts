/**
 * Cache completeness regression: a single-week update must never make an
 * incomplete season cache look ready, and Standings must recover missing weeks
 * before returning season totals.
 */
import assert from "node:assert/strict";
import { seedSyntheticSeason, qaAdmin } from "../scripts/qa/seedSynthetic";
import {
  ACTIVE_WEEK,
  LIVE_SEASON_ID,
  WEEKS_COMPLETED,
  liveGameId,
  liveRoundId,
  playerIds,
} from "../scripts/qa/syntheticSeason";
import {
  ensureSeasonStandingsCache,
  rebuildSeasonStandingsCache,
  recomputeWeeklyStandingsCache,
  writeThenUpdateCache,
} from "../lib/standingsWeeklyCacheStore";
import { deriveSeasonStandingsFromCache } from "../lib/standingsWeeklyCache";
import { visibleStandingsProfiles } from "../lib/standingsView";

async function clearSeasonCache(db: FirebaseFirestore.Firestore, seasonId: string) {
  const root = db.collection("standingsCache").doc(seasonId);
  for (const sub of ["weeks", "pending", "recapFacts", "locks"]) {
    const snap = await root.collection(sub).get();
    await Promise.all(snap.docs.map(doc => doc.ref.delete()));
  }
  await root.delete();
}

async function weekDocIds(db: FirebaseFirestore.Firestore, seasonId: string) {
  const snap = await db.collection("standingsCache").doc(seasonId).collection("weeks").get();
  return snap.docs.map(doc => doc.id).sort();
}

async function seasonRoundIds(db: FirebaseFirestore.Firestore, seasonId: string) {
  const snap = await db.collection("rounds").where("seasonId", "==", seasonId).get();
  return snap.docs.map(doc => doc.id).sort();
}

async function visibleSeasonTotals(db: FirebaseFirestore.Firestore, weeks: Parameters<typeof deriveSeasonStandingsFromCache>[0]["weeks"]) {
  const profiles = visibleStandingsProfiles(
    (await db.collection("profiles").get()).docs.map(doc => ({ id: doc.id, ...doc.data() } as any))
  );
  return deriveSeasonStandingsFromCache({ weeks, profiles });
}

async function saveActivePick(db: FirebaseFirestore.Firestore, userId: string) {
  const gameId = liveGameId(ACTIVE_WEEK, 0);
  const game = await db.collection("games").doc(gameId).get();
  const selectedTeamId = String(game.data()?.homeTeamId || "");
  const pickRef = db.collection("picks").doc(`${userId}_${gameId}`);
  const existing = await pickRef.get();
  await writeThenUpdateCache(
    db,
    {
      type: "pick",
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(ACTIVE_WEEK),
      userId,
      gameId,
      isNewPick: !existing.exists,
      reason: existing.exists ? "pick-update" : "pick-create",
    },
    async () => {
      await pickRef.set(
        {
          userId,
          gameId,
          roundId: liveRoundId(ACTIVE_WEEK),
          seasonId: LIVE_SEASON_ID,
          selectedTeamId,
        },
        { merge: true }
      );
    }
  );
  return { gameId, selectedTeamId };
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Cache completeness verification requires the Firestore emulator.");
  }

  const ids = playerIds(14);
  const { db } = qaAdmin();

  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  await clearSeasonCache(db, LIVE_SEASON_ID);
  const baseline = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  const baselineTotals = await visibleSeasonTotals(db, baseline.weeks);
  const expectedTop = baselineTotals[0]?.points || 0;
  assert.ok(expectedTop > 0, "Synthetic season must have non-zero totals after a full rebuild.");
  const roundIds = await seasonRoundIds(db, LIVE_SEASON_ID);

  // Standings opened first with an empty cache.
  await clearSeasonCache(db, LIVE_SEASON_ID);
  const emptyFirst = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.deepEqual((await weekDocIds(db, LIVE_SEASON_ID)), roundIds);
  assert.equal((await visibleSeasonTotals(db, emptyFirst.weeks))[0]?.points, expectedTop);

  // Exact Production defect: pick saved before the first Standings load.
  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  await clearSeasonCache(db, LIVE_SEASON_ID);
  const saved = await saveActivePick(db, ids.visiblePlayerIds[0]);
  const afterPickWeeks = await weekDocIds(db, LIVE_SEASON_ID);
  const recoveredAfterPick = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  const recoveredTotals = await visibleSeasonTotals(db, recoveredAfterPick.weeks);
  const persistedPick = await db.collection("picks").doc(`${ids.visiblePlayerIds[0]}_${saved.gameId}`).get();
  assert.equal(persistedPick.data()?.selectedTeamId, saved.selectedTeamId);
  assert.deepEqual(
    (await weekDocIds(db, LIVE_SEASON_ID)),
    roundIds,
    `Pick-before-Standings left an incomplete cache: ${afterPickWeeks.join(",")}`
  );
  assert.equal(recoveredAfterPick.weeks.length, roundIds.length);
  assert.equal(recoveredTotals[0]?.points, expectedTop);
  assert.equal(recoveredTotals.every(row => row.points === 0), false);
  assert.equal(
    recoveredAfterPick.weeks.filter(week => week.weekCompleted).map(week => week.weekNumber).includes(WEEKS_COMPLETED),
    true
  );

  // Result saved before the first Standings load.
  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  await clearSeasonCache(db, LIVE_SEASON_ID);
  const resultGameId = liveGameId(WEEKS_COMPLETED, 0);
  await writeThenUpdateCache(
    db,
    {
      type: "week",
      seasonId: LIVE_SEASON_ID,
      roundId: liveRoundId(WEEKS_COMPLETED),
      reason: "result-correction",
    },
    async () => {
      await db.collection("games").doc(resultGameId).update({ status: "final" });
    }
  );
  const afterResult = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.deepEqual(await weekDocIds(db, LIVE_SEASON_ID), roundIds);
  assert.equal((await visibleSeasonTotals(db, afterResult.weeks))[0]?.points, expectedTop);

  // Existing partial cache containing only the active week.
  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  await clearSeasonCache(db, LIVE_SEASON_ID);
  await recomputeWeeklyStandingsCache(db, LIVE_SEASON_ID, liveRoundId(ACTIVE_WEEK));
  assert.deepEqual(await weekDocIds(db, LIVE_SEASON_ID), [liveRoundId(ACTIVE_WEEK)]);
  const fromPartial = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.deepEqual(await weekDocIds(db, LIVE_SEASON_ID), roundIds);
  assert.equal((await visibleSeasonTotals(db, fromPartial.weeks))[0]?.points, expectedTop);

  // One historical week missing from an otherwise complete cache.
  await rebuildSeasonStandingsCache(db, LIVE_SEASON_ID);
  await db.collection("standingsCache").doc(LIVE_SEASON_ID).collection("weeks").doc(liveRoundId(1)).delete();
  const missingHistorical = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.deepEqual(await weekDocIds(db, LIVE_SEASON_ID), roundIds);
  assert.equal((await visibleSeasonTotals(db, missingHistorical.weeks))[0]?.points, expectedTop);

  // Concurrent first loads by multiple players.
  await clearSeasonCache(db, LIVE_SEASON_ID);
  const concurrent = await Promise.all([
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
  ]);
  for (const result of concurrent) {
    assert.equal(result.weeks.length, roundIds.length);
    assert.equal((await visibleSeasonTotals(db, result.weeks))[0]?.points, expectedTop);
  }

  // Concurrent pick save during cache initialization.
  await clearSeasonCache(db, LIVE_SEASON_ID);
  const [initialized] = await Promise.all([
    ensureSeasonStandingsCache(db, LIVE_SEASON_ID),
    saveActivePick(db, ids.visiblePlayerIds[1]),
  ]);
  const afterConcurrentPick = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(initialized.weeks.length, roundIds.length);
  assert.deepEqual(await weekDocIds(db, LIVE_SEASON_ID), roundIds);
  assert.equal((await visibleSeasonTotals(db, afterConcurrentPick.weeks))[0]?.points, expectedTop);

  // Interrupted rebuild followed by recovery: meta/session exist, weeks incomplete.
  await rebuildSeasonStandingsCache(db, LIVE_SEASON_ID);
  const weekSnap = await db.collection("standingsCache").doc(LIVE_SEASON_ID).collection("weeks").get();
  await Promise.all(
    weekSnap.docs
      .filter(doc => doc.id !== liveRoundId(ACTIVE_WEEK))
      .map(doc => doc.ref.delete())
  );
  const interrupted = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.deepEqual(await weekDocIds(db, LIVE_SEASON_ID), roundIds);
  assert.equal((await visibleSeasonTotals(db, interrupted.weeks))[0]?.points, expectedTop);

  // New, removed or changed season rounds.
  await rebuildSeasonStandingsCache(db, LIVE_SEASON_ID);
  await db.collection("rounds").doc("nfl-2026-week-19").set({
    seasonId: LIVE_SEASON_ID,
    number: 19,
    name: "Week 19",
    published: false,
  });
  const withNewRound = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(withNewRound.weeks.some(week => week.roundId === "nfl-2026-week-19"), true);
  await db.collection("rounds").doc("nfl-2026-week-19").delete();
  const afterRemovedRound = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(afterRemovedRound.weeks.some(week => week.roundId === "nfl-2026-week-19"), false);
  assert.deepEqual(
    afterRemovedRound.weeks.map(week => week.roundId).sort(),
    await seasonRoundIds(db, LIVE_SEASON_ID)
  );
  await db.collection("standingsCache").doc(LIVE_SEASON_ID).collection("weeks").doc("nfl-2026-week-19").delete();
  await db.collection("rounds").doc(liveRoundId(ACTIVE_WEEK)).update({ published: true });
  const changedRound = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  assert.equal(changedRound.weeks.find(week => week.roundId === liveRoundId(ACTIVE_WEEK))?.countable, true);

  console.log("standings cache completeness verification: ALL CHECKS PASSED");
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
