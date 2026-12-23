/**
 * Firestore rules verification for weeklyRecaps.
 * Run via: npx firebase-tools emulators:exec --only firestore "npx tsx tests/weeklyRecapRules.test.ts"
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
import { doc, getDoc, setDoc, updateDoc, deleteDoc } from "firebase/firestore";

const PROJECT_ID = "sports-challenge-rules-test";
const RULES = readFileSync(resolve("firestore.rules"), "utf8");

async function seedAdminProfile(env: RulesTestEnvironment, uid: string) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "profiles", uid), {
      role: "admin",
      displayName: "Admin",
    });
  });
}

async function seedPlayerProfile(env: RulesTestEnvironment, uid: string) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "profiles", uid), {
      role: "player",
      displayName: "Player",
    });
  });
}

async function seedRecap(
  env: RulesTestEnvironment,
  id: string,
  status: "draft" | "published"
) {
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore(), "weeklyRecaps", id), {
      seasonId: "s1",
      roundId: id,
      weekNumber: 1,
      status,
      draftText: "draft body",
      publishedText: status === "published" ? "published body" : null,
    });
  });
}

async function main() {
  const env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: RULES,
      host: "127.0.0.1",
      port: 8080,
    },
  });

  try {
    await env.clearFirestore();
    await seedAdminProfile(env, "admin1");
    await seedPlayerProfile(env, "player1");

    const adminDb = env.authenticatedContext("admin1").firestore();
    const playerDb = env.authenticatedContext("player1").firestore();
    const signedOutDb = env.unauthenticatedContext().firestore();

    // Admin GET — document does not exist → allowed (client gets not-found, not permission error)
    await assertSucceeds(getDoc(doc(adminDb, "weeklyRecaps", "missing-week")));

    await seedRecap(env, "week-draft", "draft");
    await seedRecap(env, "week-published", "published");

    // Admin GET — draft exists → allowed
    await assertSucceeds(getDoc(doc(adminDb, "weeklyRecaps", "week-draft")));

    // Admin GET — published exists → allowed
    await assertSucceeds(getDoc(doc(adminDb, "weeklyRecaps", "week-published")));

    // Player GET — draft exists → denied
    await assertFails(getDoc(doc(playerDb, "weeklyRecaps", "week-draft")));

    // Player GET — published exists → allowed
    await assertSucceeds(getDoc(doc(playerDb, "weeklyRecaps", "week-published")));

    // Signed-out GET — published exists → denied
    await assertFails(getDoc(doc(signedOutDb, "weeklyRecaps", "week-published")));

    // Player create/update/delete → denied
    await assertFails(
      setDoc(doc(playerDb, "weeklyRecaps", "player-create"), {
        status: "published",
        draftText: "nope",
      })
    );
    await assertFails(
      updateDoc(doc(playerDb, "weeklyRecaps", "week-published"), {
        draftText: "hacked",
      })
    );
    await assertFails(deleteDoc(doc(playerDb, "weeklyRecaps", "week-published")));

    // Admin client create/update/delete → denied. Recap writes use Admin APIs.
    await assertFails(
      setDoc(doc(adminDb, "weeklyRecaps", "admin-create"), {
        seasonId: "s1",
        roundId: "admin-create",
        status: "draft",
        draftText: "created by admin",
      })
    );
    await assertFails(
      updateDoc(doc(adminDb, "weeklyRecaps", "week-published"), {
        publishedText: "stale bypass",
      })
    );
    await assertFails(deleteDoc(doc(adminDb, "weeklyRecaps", "week-published")));

    // Extra: player cannot read missing doc (no broaden)
    await assertFails(getDoc(doc(playerDb, "weeklyRecaps", "still-missing")));

    console.log("weeklyRecaps rules verification: ALL CHECKS PASSED");
  } finally {
    await env.cleanup();
  }
}

main().catch(error => {
  console.error("weeklyRecaps rules verification FAILED:", error);
  process.exit(1);
});
