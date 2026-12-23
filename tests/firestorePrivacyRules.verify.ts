/**
 * Firestore pick-privacy and profile rules.
 * Run through the emulator wrapper so production is never contacted.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  Timestamp,
} from "firebase/firestore";

const PROJECT_ID = "demo-sports-challenge-qa";
const RULES = readFileSync(resolve("firestore.rules"), "utf8");
const KICKOFF = Date.now() - 60 * 60 * 1000;
const FUTURE = Date.now() + 60 * 60 * 1000;

async function seed(env: RulesTestEnvironment) {
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore();
    await setDoc(doc(db, "profiles", "admin1"), { role: "admin", displayName: "Admin", hidden: false });
    await setDoc(doc(db, "profiles", "player1"), { role: "player", displayName: "Player One", hidden: false });
    await setDoc(doc(db, "profiles", "player2"), { role: "player", displayName: "Player Two", hidden: false });
    await setDoc(doc(db, "seasons", "live"), { mode: "live", year: 2026 });
    await setDoc(doc(db, "rounds", "week1"), { seasonId: "live", number: 1, published: true });
    await setDoc(doc(db, "games", "started"), {
      seasonId: "live",
      roundId: "week1",
      startTime: Timestamp.fromMillis(KICKOFF),
      status: "final",
      awayScore: 24,
      homeScore: 17,
      awayTeamId: "away",
      homeTeamId: "home",
    });
    await setDoc(doc(db, "games", "future"), {
      seasonId: "live",
      roundId: "week1",
      startTime: Timestamp.fromMillis(FUTURE),
      status: "scheduled",
      awayScore: null,
      homeScore: null,
      awayTeamId: "away",
      homeTeamId: "home",
    });
    await setDoc(doc(db, "picks", "player2_started"), {
      userId: "player2",
      gameId: "started",
      roundId: "week1",
      seasonId: "live",
      selectedTeamId: "away",
    });
    await setDoc(doc(db, "picks", "player2_future"), {
      userId: "player2",
      gameId: "future",
      roundId: "week1",
      seasonId: "live",
      selectedTeamId: "home",
    });
    await setDoc(doc(db, "picks", "player1_future"), {
      userId: "player1",
      gameId: "future",
      roundId: "week1",
      seasonId: "live",
      selectedTeamId: "away",
    });
  });
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST && !process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR) {
    // rules-unit-testing still needs the emulator host.
  }

  const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: { rules: RULES, host: "127.0.0.1", port: 8080 },
  });

  try {
    await env.clearFirestore();
    await seed(env);

    const playerDb = env.authenticatedContext("player1").firestore();
    const adminDb = env.authenticatedContext("admin1").firestore();

    await assertSucceeds(getDoc(doc(playerDb, "picks", "player1_future")));
    await assertSucceeds(getDoc(doc(playerDb, "picks", "player2_started")));
    await assertFails(getDoc(doc(playerDb, "picks", "player2_future")));
    await assertFails(getDocs(collection(playerDb, "picks")));
    await assertSucceeds(
      getDocs(query(collection(playerDb, "picks"), where("gameId", "==", "started")))
    );
    await assertFails(
      getDocs(query(collection(playerDb, "picks"), where("gameId", "==", "future")))
    );

    await assertFails(
      setDoc(doc(playerDb, "picks", "player1_started"), {
        userId: "player1",
        gameId: "started",
        roundId: "week1",
        seasonId: "live",
        selectedTeamId: "home",
      })
    );

    await assertFails(getDoc(doc(playerDb, "profiles", "player2")));
    await assertSucceeds(getDoc(doc(playerDb, "profiles", "player1")));
    await assertSucceeds(getDocs(collection(adminDb, "profiles")));

    await assertFails(updateDoc(doc(playerDb, "profiles", "player1"), { hidden: true }));
    await assertFails(updateDoc(doc(adminDb, "profiles", "player2"), { hidden: true }));
    await assertFails(updateDoc(doc(playerDb, "profiles", "player1"), { displayName: "Renamed" }));
    await assertSucceeds(updateDoc(doc(playerDb, "profiles", "player1"), { reminderEmailEnabled: false }));
    await assertFails(updateDoc(doc(playerDb, "profiles", "player1"), { role: "admin" }));
    await assertFails(
      setDoc(doc(playerDb, "picks", "player1_future"), {
        userId: "player1",
        gameId: "future",
        roundId: "week1",
        seasonId: "live",
        selectedTeamId: "home",
      })
    );
    await assertFails(updateDoc(doc(adminDb, "games", "future"), { status: "final", awayScore: 1, homeScore: 0 }));

    await env.withSecurityRulesDisabled(async context => {
      const setupDb = context.firestore();
      await setDoc(doc(setupDb, "standingsCache", "live"), { revision: 1, stale: false });
      await setDoc(doc(setupDb, "standingsCache", "live", "weeks", "week1"), {
        revision: 1,
        players: { player1: { points: 1 } },
      });
    });
    await assertFails(getDoc(doc(playerDb, "standingsCache", "live")));
    await assertFails(getDoc(doc(adminDb, "standingsCache", "live")));
    await assertFails(setDoc(doc(playerDb, "standingsCache", "live"), { revision: 2 }));
    await assertFails(getDoc(doc(playerDb, "standingsCache", "live", "weeks", "week1")));
    await env.withSecurityRulesDisabled(async context => {
      const setupDb = context.firestore();
      await setDoc(doc(setupDb, "standingsCache", "live", "pending", "p1"), { reason: "pick-create" });
      await setDoc(doc(setupDb, "standingsCache", "live", "recapFacts", "week1"), { sourceKey: "1" });
    });
    await assertFails(getDoc(doc(playerDb, "standingsCache", "live", "pending", "p1")));
    await assertFails(getDoc(doc(adminDb, "standingsCache", "live", "recapFacts", "week1")));

    console.log("firestore privacy rules verification: ALL CHECKS PASSED");
  } finally {
    await env.cleanup();
  }
}

main().catch(error => {
  console.error("firestore privacy rules verification FAILED:", error);
  process.exit(1);
});
