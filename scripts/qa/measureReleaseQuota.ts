import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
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
  where,
  orderBy,
} from "firebase/firestore";
import { seedSyntheticSeason, qaAdmin } from "./seedSynthetic";
import {
  ACTIVE_WEEK,
  LIVE_SEASON_ID,
  QA_PROJECT_ID,
  WEEKS_COMPLETED,
  liveRoundId,
  playerIds,
} from "./syntheticSeason";
import { ensureSeasonStandingsCache } from "../../lib/standingsWeeklyCacheStore";
import { readCachedRecapFacts } from "../../lib/standingsWeeklyCacheStore";

type ReadTally = {
  operations: number;
  documentsReturned: number;
  billedReadsEstimate: number;
};

function emptyTally(): ReadTally {
  return { operations: 0, documentsReturned: 0, billedReadsEstimate: 0 };
}

function addRead(tally: ReadTally, documentsReturned: number) {
  tally.operations += 1;
  tally.documentsReturned += documentsReturned;
  tally.billedReadsEstimate += Math.max(1, documentsReturned);
}

async function measurePicksPage(visiblePlayerCount: number) {
  const seeded = await seedSyntheticSeason({ visiblePlayerCount });
  const app = initializeApp(
    { apiKey: "demo-api-key", projectId: QA_PROJECT_ID, appId: "demo-app-id" },
    `quota-picks-${visiblePlayerCount}`
  );
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  const ids = playerIds(visiblePlayerCount);
  await signInWithEmailAndPassword(auth, `${ids.visiblePlayerIds[0]}@qa.local`, seeded.password);

  const tally = emptyTally();
  const profile = await getDoc(doc(db, "profiles", ids.visiblePlayerIds[0]));
  addRead(tally, profile.exists() ? 1 : 0);
  const rounds = await getDocs(collection(db, "rounds"));
  addRead(tally, rounds.size);
  const seasons = await getDocs(collection(db, "seasons"));
  addRead(tally, seasons.size);
  const settings = await getDoc(doc(db, "settings", "app"));
  addRead(tally, settings.exists() ? 1 : 0);
  const teams = await getDocs(query(collection(db, "teams"), where("leagueId", "==", "nfl")));
  addRead(tally, teams.size);
  const games = await getDocs(
    query(collection(db, "games"), where("roundId", "==", liveRoundId(ACTIVE_WEEK)), orderBy("startTime", "asc"))
  );
  addRead(tally, games.size);
  const picks = await getDocs(
    query(
      collection(db, "picks"),
      where("userId", "==", ids.visiblePlayerIds[0]),
      where("roundId", "==", liveRoundId(ACTIVE_WEEK))
    )
  );
  addRead(tally, picks.size);
  return tally;
}

async function measureAdminReads(visiblePlayerCount: number) {
  const app = initializeApp(
    { apiKey: "demo-api-key", projectId: QA_PROJECT_ID, appId: "demo-app-id" },
    `quota-admin-${visiblePlayerCount}`
  );
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
  await signInWithEmailAndPassword(auth, "admin@qa.local", "qa-password-123");

  const results = emptyTally();
  const rounds = await getDocs(collection(db, "rounds"));
  addRead(results, rounds.size);
  const teams = await getDocs(query(collection(db, "teams"), where("leagueId", "==", "nfl")));
  addRead(results, teams.size);
  const seasons = await getDocs(collection(db, "seasons"));
  addRead(results, seasons.size);
  const settings = await getDoc(doc(db, "settings", "app"));
  addRead(results, settings.exists() ? 1 : 0);
  const games = await getDocs(collection(db, "games"));
  addRead(results, games.size);

  const recapPage = emptyTally();
  const recap = await getDoc(doc(db, "weeklyRecaps", liveRoundId(WEEKS_COMPLETED)));
  addRead(recapPage, recap.exists() ? 1 : 0);

  const players = emptyTally();
  const profiles = await getDocs(collection(db, "profiles"));
  addRead(players, profiles.size);

  return { results, recapPage, players, profileCount: profiles.size, gameCount: games.size };
}

async function measureRecapGeneration(visiblePlayerCount: number) {
  const { db } = qaAdmin();
  const tally = emptyTally();
  const roundSnap = await db.collection("rounds").doc(liveRoundId(WEEKS_COMPLETED)).get();
  addRead(tally, roundSnap.exists ? 1 : 0);
  const seasonSnap = await db.collection("seasons").doc(LIVE_SEASON_ID).get();
  addRead(tally, seasonSnap.exists ? 1 : 0);
  const weekGames = await db.collection("games").where("roundId", "==", liveRoundId(WEEKS_COMPLETED)).get();
  addRead(tally, weekGames.size);
  const seasonGames = await db.collection("games").where("seasonId", "==", LIVE_SEASON_ID).get();
  addRead(tally, seasonGames.size);
  const rounds = await db.collection("rounds").where("seasonId", "==", LIVE_SEASON_ID).get();
  addRead(tally, rounds.size);
  const profiles = await db.collection("profiles").get();
  addRead(tally, profiles.size);
  const ensured = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  tally.operations += 1;
  tally.documentsReturned += ensured.tally.documentsRead;
  tally.billedReadsEstimate += ensured.tally.reads;
  const facts = await readCachedRecapFacts(db, LIVE_SEASON_ID, liveRoundId(WEEKS_COMPLETED));
  addRead(tally, facts ? 1 : 0);
  return { tally, cacheHitReads: ensured.tally.reads, factsPresent: Boolean(facts), visiblePlayerCount };
}

function dailyModel(opts: {
  players: number;
  picksPageReads: number;
  standingsHitReads: number;
  pickWritesReads: number;
  recapGenerateReads: number;
  recapPublishReads: number;
  adminResultsReads: number;
  adminRecapPageReads: number;
  adminPlayersReads: number;
  correctionReads: number;
}) {
  const sessions = opts.players;
  const listenerReads = sessions * 2; // AuthProvider + Nav profile snapshots
  const picksTraffic = sessions * 2 * opts.picksPageReads;
  const standingsTraffic = sessions * 2 * opts.standingsHitReads;
  const pickSaves = sessions * 8 * opts.pickWritesReads;
  const recap = opts.recapGenerateReads + opts.recapPublishReads;
  const admin =
    2 + // settings + bugReports listeners on Admin dashboard
    opts.adminResultsReads +
    opts.adminRecapPageReads +
    opts.adminPlayersReads +
    4 * opts.correctionReads;
  const total = listenerReads + picksTraffic + standingsTraffic + pickSaves + recap + admin;
  return {
    listenerReads,
    picksTraffic,
    standingsTraffic,
    pickSaves,
    recap,
    admin,
    total,
    sparkLimit: 50000,
    remaining: 50000 - total,
  };
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Quota measurement requires the Firestore emulator.");
  }

  const fourteenPicks = await measurePicksPage(14);
  const fourteenAdmin = await measureAdminReads(14);
  const fourteenCache = await ensureSeasonStandingsCache(qaAdmin().db, LIVE_SEASON_ID);
  const fourteenRecap = await measureRecapGeneration(14);

  const fortyPicks = await measurePicksPage(40);
  const fortyAdmin = await measureAdminReads(40);
  const fortyCache = await ensureSeasonStandingsCache(qaAdmin().db, LIVE_SEASON_ID);
  const fortyRecap = await measureRecapGeneration(40);

  const report = {
    generatedAt: new Date().toISOString(),
    productionDataAccessed: false,
    assumptions: {
      sessionsPerPlayer: 1,
      picksPageLoadsPerPlayer: 2,
      standingsLoadsPerPlayer: 2,
      pickSavesPerPlayer: 8,
      recapGenerations: 1,
      recapPublishes: 1,
      adminResultCorrections: 4,
      listeners: "AuthProvider profile + Nav profile per signed-in session; Admin settings + bugReports",
    },
    fourteen: {
      picksPage: fourteenPicks,
      standingsHit: fourteenCache.tally,
      recapGeneration: fourteenRecap,
      admin: fourteenAdmin,
      daily: dailyModel({
        players: 14,
        picksPageReads: fourteenPicks.billedReadsEstimate,
        standingsHitReads: fourteenCache.tally.reads,
        pickWritesReads: 5,
        recapGenerateReads: fourteenRecap.tally.billedReadsEstimate,
        recapPublishReads: 70,
        adminResultsReads: fourteenAdmin.results.billedReadsEstimate,
        adminRecapPageReads: fourteenAdmin.recapPage.billedReadsEstimate,
        adminPlayersReads: fourteenAdmin.players.billedReadsEstimate,
        correctionReads: 315,
      }),
    },
    forty: {
      picksPage: fortyPicks,
      standingsHit: fortyCache.tally,
      recapGeneration: fortyRecap,
      admin: fortyAdmin,
      daily: dailyModel({
        players: 40,
        picksPageReads: fortyPicks.billedReadsEstimate,
        standingsHitReads: fortyCache.tally.reads,
        pickWritesReads: 5,
        recapGenerateReads: fortyRecap.tally.billedReadsEstimate,
        recapPublishReads: 96,
        adminResultsReads: fortyAdmin.results.billedReadsEstimate,
        adminRecapPageReads: fortyAdmin.recapPage.billedReadsEstimate,
        adminPlayersReads: fortyAdmin.players.billedReadsEstimate,
        correctionReads: 783,
      }),
    },
  };

  mkdirSync(resolve("qa-artifacts"), { recursive: true });
  writeFileSync(resolve("qa-artifacts/final-release-quota.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
