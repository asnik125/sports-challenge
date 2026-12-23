import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

describe("Pick privacy contracts", () => {
  it("Standings never queries the whole picks collection", () => {
    const source = readFileSync(resolve("app/standings/page.tsx"), "utf8");
    assert.equal(source.includes('getDocs(collection(db,"picks"))'), false);
    assert.equal(source.includes('where("gameId","==",game.id)'), false);
    assert.ok(source.includes("/api/standings/cache"));
    assert.ok(source.includes("/api/standings/week-details"));
    assert.ok(source.includes('selectedRoundState!=="COMPLETED"'));
  });

  it("Firestore rules keep future picks private and lock writes at kickoff", () => {
    const rules = readFileSync(resolve("firestore.rules"), "utf8");
    assert.ok(rules.includes("resource.data.userId == request.auth.uid"));
    assert.ok(rules.includes("gameHasStarted(resource.data.gameId)"));
    assert.ok(rules.includes("allow create, update: if false;"));
    assert.ok(rules.includes("allow delete: if false;"));
  });

  it("week pick-count API returns counts only", () => {
    const source = readFileSync(resolve("app/api/standings/week-pick-counts/route.ts"), "utf8");
    assert.ok(source.includes("buildWeekPickCountsPayload"));
    assert.equal(source.includes("selectedTeamId"), false);
  });
});
