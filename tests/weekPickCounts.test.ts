import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildWeekPickCountsPayload } from "../lib/weekPickCounts";
import { GET } from "../app/api/standings/week-pick-counts/route";

describe("Week pick counts API security/contracts", () => {
  it("requires authentication (missing Bearer → 401)", async () => {
    const response = await GET(
      new Request("http://localhost/api/standings/week-pick-counts?roundId=nfl-2026-week-2")
    );
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error, "Not authenticated.");
  });

  it("requires authentication (empty Bearer token → 401)", async () => {
    const response = await GET(
      new Request("http://localhost/api/standings/week-pick-counts?roundId=nfl-2026-week-2", {
        headers: { Authorization: "Bearer " },
      })
    );
    assert.equal(response.status, 401);
  });

  it("invalid/expired Bearer token → 401 (not 500)", async () => {
    const response = await GET(
      new Request("http://localhost/api/standings/week-pick-counts?roundId=nfl-2026-week-2", {
        headers: { Authorization: "Bearer eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.invalid.token" },
      })
    );
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error, "Not authenticated.");
  });

  it("payload from full pick docs exposes only counts — never selectedTeamId or pick details", () => {
    const fullPickDocs = [
      {
        userId: "alice",
        gameId: "espn-2026_02_DET_BUF",
        roundId: "nfl-2026-week-2",
        seasonId: "nfl-2026",
        selectedTeamId: "team-buf",
        createdAt: { seconds: 1 },
        updatedAt: { seconds: 2 },
      },
      {
        userId: "alice",
        gameId: "espn-2026_02_CAR_ATL",
        roundId: "nfl-2026-week-2",
        seasonId: "nfl-2026",
        selectedTeamId: "team-atl",
        createdAt: { seconds: 3 },
        updatedAt: { seconds: 4 },
      },
      {
        userId: "bob",
        gameId: "espn-2026_02_DET_BUF",
        roundId: "nfl-2026-week-2",
        seasonId: "nfl-2026",
        selectedTeamId: "team-det",
        createdAt: { seconds: 5 },
        updatedAt: { seconds: 6 },
      },
    ];

    const payload = buildWeekPickCountsPayload(fullPickDocs);
    assert.deepEqual(payload, { counts: { alice: 2, bob: 1 } });

    const json = JSON.stringify(payload);
    assert.equal(json.includes("selectedTeamId"), false);
    assert.equal(json.includes("gameId"), false);
    assert.equal(json.includes("roundId"), false);
    assert.equal(json.includes("seasonId"), false);
    assert.equal(json.includes("createdAt"), false);
    assert.equal(json.includes("updatedAt"), false);
    assert.equal(json.includes("team-buf"), false);
    assert.equal(json.includes("team-atl"), false);
    assert.equal(json.includes("team-det"), false);
    assert.deepEqual(Object.keys(payload).sort(), ["counts"]);
  });

  it("route source only returns count payload fields and never selectedTeamId", async () => {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const source = await fs.readFile(
      path.join(process.cwd(), "app/api/standings/week-pick-counts/route.ts"),
      "utf8"
    );

    assert.ok(source.includes("verifyIdToken"));
    assert.ok(source.includes("buildWeekPickCountsPayload"));
    assert.ok(source.includes("ensureSeasonStandingsCache"));
    assert.ok(source.includes("Not authenticated."));
    // Must not serialize pick selection fields into the response.
    assert.equal(source.includes("selectedTeamId"), false);
    assert.equal(/NextResponse\.json\(\s*\{[^}]*gameId/.test(source), false);
    assert.ok(source.includes("submittedPicks"));
  });

  it("Standings page uses counts endpoint only for unfinished weeks", async () => {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const standings = await fs.readFile(
      path.join(process.cwd(), "app/standings/page.tsx"),
      "utf8"
    );

    assert.ok(standings.includes("/api/standings/cache"));
    assert.ok(standings.includes('selectedRoundState!=="COMPLETED"') || standings.includes('selectedRoundState==="COMPLETED"'));
    assert.ok(standings.includes("weekPickCounts"));
    assert.ok(standings.includes("weekStandingsPicksMadeDisplay"));
    // Completed weeks still use scored attempts, not the counts map alone.
    assert.ok(standings.includes("scoredAttempts: row.attempts"));
  });
});
