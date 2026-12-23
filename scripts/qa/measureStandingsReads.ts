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
} from "firebase/firestore";
import { seedSyntheticSeason } from "./seedSynthetic";
import {
  GAMES_PER_WEEK,
  LIVE_SEASON_ID,
  QA_PROJECT_ID,
  WEEKS_COMPLETED,
  liveRoundId,
  playerIds,
} from "./syntheticSeason";

type ReadTally = {
  operations: number;
  documentsReturned: number;
  billedReadsEstimate: number;
  byOperation: Record<string, { operations: number; documentsReturned: number; billedReadsEstimate: number }>;
};

function emptyTally(): ReadTally {
  return { operations: 0, documentsReturned: 0, billedReadsEstimate: 0, byOperation: {} };
}

function addRead(tally: ReadTally, name: string, documentsReturned: number) {
  const billed = Math.max(1, documentsReturned);
  tally.operations += 1;
  tally.documentsReturned += documentsReturned;
  tally.billedReadsEstimate += billed;
  const bucket = tally.byOperation[name] ?? {
    operations: 0,
    documentsReturned: 0,
    billedReadsEstimate: 0,
  };
  bucket.operations += 1;
  bucket.documentsReturned += documentsReturned;
  bucket.billedReadsEstimate += billed;
  tally.byOperation[name] = bucket;
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Measurement requires the Firestore emulator.");
  }

  const seeded = await seedSyntheticSeason();
  const app = initializeApp({
    apiKey: "demo-api-key",
    projectId: QA_PROJECT_ID,
    appId: "demo-app-id",
  });
  const auth = getAuth(app);
  const db = getFirestore(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);

  const ids = playerIds();
  await signInWithEmailAndPassword(auth, `${ids.visiblePlayerIds[0]}@qa.local`, seeded.password);

  const initial = emptyTally();

  const roundsSnap = await getDocs(collection(db, "rounds"));
  addRead(initial, "client.rounds.collection", roundsSnap.size);

  const gamesSnap = await getDocs(collection(db, "games"));
  addRead(initial, "client.games.collection", gamesSnap.size);

  const teamsSnap = await getDocs(query(collection(db, "teams"), where("leagueId", "==", "nfl")));
  addRead(initial, "client.teams.leagueQuery", teamsSnap.size);

  const seasonsSnap = await getDocs(collection(db, "seasons"));
  addRead(initial, "client.seasons.collection", seasonsSnap.size);

  const settingsSnap = await getDoc(doc(db, "settings", "app"));
  addRead(initial, "client.settings.app", settingsSnap.exists() ? 1 : 0);

  const games = gamesSnap.docs.map(item => ({ id: item.id, ...item.data() } as any));
  const seasons = Object.fromEntries(
    seasonsSnap.docs.map(item => [item.id, { id: item.id, ...item.data() } as {
      id: string;
      mode?: string;
      testNow?: { toMillis: () => number };
    }])
  );
  const now = Date.now();
  const readableGames = games.filter(game => {
    const season = seasons[game.seasonId];
    const effectiveNow =
      season?.mode === "test" && season?.testNow?.toMillis ? season.testNow.toMillis() : now;
    return game.startTime?.toMillis && game.startTime.toMillis() <= effectiveNow;
  });

  const pickSnaps = await Promise.all(
    readableGames.map(game => getDocs(query(collection(db, "picks"), where("gameId", "==", game.id))))
  );
  for (const snap of pickSnaps) {
    addRead(initial, "client.picks.byGameId", snap.size);
  }

  const adminDb = (await import("firebase-admin/firestore")).getFirestore();
  const directorySnap = await adminDb.collection("profiles").get();
  addRead(initial, "admin.directory.profiles", directorySnap.size);

  const seasonSwitch = emptyTally();
  const liveRounds = roundsSnap.docs.filter(item => item.data().seasonId === LIVE_SEASON_ID);
  for (const round of liveRounds) {
    try {
      const recap = await getDoc(doc(db, "weeklyRecaps", round.id));
      addRead(seasonSwitch, "client.weeklyRecaps.get", recap.exists() ? 1 : 0);
    } catch {
      addRead(seasonSwitch, "client.weeklyRecaps.getDeniedOrMissing", 0);
    }
  }

  const unfinishedWeek = emptyTally();
  const week16Picks = await adminDb
    .collection("picks")
    .where("roundId", "==", liveRoundId(WEEKS_COMPLETED))
    .get();
  addRead(unfinishedWeek, "admin.weekPickCounts.roundQuery", week16Picks.size);

  const pickDocs = pickSnaps.reduce((sum, snap) => sum + snap.size, 0);
  const report = {
    generatedAt: new Date().toISOString(),
    projectId: QA_PROJECT_ID,
    emulatorHost: process.env.FIRESTORE_EMULATOR_HOST,
    productionDataAccessed: false,
    syntheticScale: {
      visiblePlayers: ids.visiblePlayerIds.length,
      hiddenPlayers: 1,
      deletedPlayers: 1,
      completedWeeks: WEEKS_COMPLETED,
      gamesPerWeek: GAMES_PER_WEEK,
      liveGames: WEEKS_COMPLETED * GAMES_PER_WEEK,
      readableGames: readableGames.length,
      pickDocumentsReturned: pickDocs,
    },
    seedWrites: seeded.counts.writes,
    notes: [
      "Client billedReadsEstimate uses Firestore's minimum 1 read per query/get, including empty results.",
      "Admin SDK reads are included because Standings directory and week pick counts run on the server.",
      "Production security-rule get() calls on games/seasons during pick reads are not included in billedReadsEstimate.",
      "If each returned pick also billed game+season rule reads, pick-path cost would be substantially higher than document counts.",
      "Season switch currently reuses the initial in-memory load and only adds weeklyRecap document gets.",
    ],
    initialStandingsLoad: initial,
    seasonSwitchAdditional: seasonSwitch,
    weekPickCountsIfUnfinished: unfinishedWeek,
    combinedWeekThenSeasonSession: {
      operations: initial.operations + seasonSwitch.operations,
      documentsReturned: initial.documentsReturned + seasonSwitch.documentsReturned,
      billedReadsEstimate: initial.billedReadsEstimate + seasonSwitch.billedReadsEstimate,
    },
  };

  mkdirSync(resolve("qa-artifacts"), { recursive: true });
  const outPath = resolve("qa-artifacts/standings-read-baseline.json");
  writeFileSync(outPath, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  process.exit(0);
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
