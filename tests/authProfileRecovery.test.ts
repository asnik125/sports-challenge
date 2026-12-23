import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("Authentication profile recovery", () => {
  it("ensureProfile waits for auth and uses the signed-in user token", () => {
    const source = readFileSync(resolve("lib/data.ts"), "utf8");
    const ensureProfile = source.slice(
      source.indexOf("export async function ensureProfile"),
      source.indexOf("export async function seedNFLTeams")
    );
    assert.ok(ensureProfile.includes("auth.authStateReady()"));
    assert.ok(ensureProfile.includes("getDocFromServer"));
    assert.ok(ensureProfile.includes("current.getIdToken()"));
    assert.ok(ensureProfile.includes("created: true"));
    assert.equal(ensureProfile.includes("auth.currentUser?.getIdToken()"), false);
    assert.equal(ensureProfile.includes("setDoc("), false);
  });

  it("AuthProvider ignores cache-only missing profile snapshots", () => {
    const source = readFileSync(resolve("components/AuthProvider.tsx"), "utf8");
    assert.ok(source.includes("snap.metadata.fromCache"));
    assert.ok(source.includes("ensureProfile("));
    assert.ok(source.includes("user,"));
  });

  it("profile API still rejects missing authentication", () => {
    const source = readFileSync(resolve("app/api/profile/route.ts"), "utf8");
    const requireUser = readFileSync(resolve("lib/requireUser.ts"), "utf8");
    assert.ok(source.includes("requireUser"));
    assert.ok(requireUser.includes("Not authenticated."));
    assert.ok(requireUser.includes("status: 401"));
  });

  it("login recovery uses the credential user rather than a stale uid lookup", () => {
    const source = readFileSync(resolve("app/login/page.tsx"), "utf8");
    assert.ok(source.includes("ensureProfile("));
    assert.ok(source.includes("user,"));
    assert.ok(source.includes("credential.user,"));
    assert.equal(source.includes("ensureProfile(\n      user.uid"), false);
  });
});
