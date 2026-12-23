import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isVisibleRecapProfile } from "../lib/weeklyRecapFacts";
import { visibleStandingsProfiles } from "../lib/standingsView";

describe("Player hiding, renaming and deletion contracts", () => {
  it("admin hide writes profiles.hidden and refuses hiding admins", () => {
    const source = readFileSync(resolve("app/admin/players/page.tsx"), "utf8");
    assert.ok(source.includes("hidden: nextHidden"));
    assert.ok(source.includes("Admin accounts cannot be hidden"));
  });

  it("profile rename updates Auth displayName and profiles.displayName", () => {
    const source = readFileSync(resolve("app/profile/page.tsx"), "utf8");
    assert.ok(source.includes("updateProfile(user, { displayName: nextName })"));
    assert.ok(source.includes('{ displayName: nextName }'));
  });

  it("admin delete removes Auth user and profile; self-delete anonymizes the profile", () => {
    const adminDelete = readFileSync(resolve("app/api/admin/players/[uid]/route.ts"), "utf8");
    const selfDelete = readFileSync(resolve("app/api/account/delete/route.ts"), "utf8");
    assert.ok(adminDelete.includes("adminAuth().deleteUser(uid)"));
    assert.ok(adminDelete.includes("targetRef.delete()"));
    assert.ok(selfDelete.includes('displayName: "Deleted player"'));
    assert.ok(selfDelete.includes("deleted: true"));
    assert.ok(selfDelete.includes("hidden: false"));
  });

  it("recap facts exclude hidden and deleted players; Standings currently excludes hidden only", () => {
    assert.equal(isVisibleRecapProfile({ id: "h", hidden: true }), false);
    assert.equal(isVisibleRecapProfile({ id: "d", deleted: true }), false);
    assert.equal(isVisibleRecapProfile({ id: "a" }), true);

    const standingsVisible = visibleStandingsProfiles([
      { id: "h", hidden: true },
      { id: "d", deleted: true, hidden: false },
      { id: "a" },
    ]);
    assert.deepEqual(
      standingsVisible.map(row => row.id),
      ["d", "a"]
    );
  });

  it("player directory never returns email", () => {
    const source = readFileSync(resolve("app/api/players/directory/route.ts"), "utf8");
    assert.equal(/displayName:[\s\S]*email:/.test(source), false);
    assert.equal(source.includes("data.email"), false);
    assert.ok(source.includes("displayName"));
    assert.ok(source.includes("hidden"));
    assert.ok(source.includes("deleted"));
  });
});
