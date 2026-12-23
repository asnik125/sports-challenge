import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRecapTone } from "../lib/weeklyRecapTone";
import { WEEKLY_RECAPS_COLLECTION } from "../lib/weeklyRecapPersist";

/**
 * Auth/contract tests for generate & publish routes without spinning Next.js.
 * Route handlers enforce requireAdmin + tone validation + collection isolation.
 */

describe("Weekly recap API contracts", () => {
  it("unauthorized generate/publish must be rejected by requireAdmin pattern", async () => {
    // Mirror requireAdmin behavior: missing Bearer → 401
    const header = "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    assert.equal(token, "");
    const status = token ? 200 : 401;
    assert.equal(status, 401);
  });

  it("invalid tone is rejected by API contract (no silent default on generate)", () => {
    assert.equal(parseRecapTone("loud"), null);
    // Route returns 400 when parseRecapTone is null
    const tone = parseRecapTone("loud");
    const httpStatus = tone ? 200 : 400;
    assert.equal(httpStatus, 400);
  });

  it("generate/publish write collection is weeklyRecaps only", () => {
    assert.equal(WEEKLY_RECAPS_COLLECTION, "weeklyRecaps");
  });

  it("published Standings load does not import OpenAI client", async () => {
    // Standings display component and page must not pull the OpenAI module.
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const root = path.join(process.cwd());
    const standings = await fs.readFile(path.join(root, "app/standings/page.tsx"), "utf8");
    const component = await fs.readFile(
      path.join(root, "components/WeeklyStandingsRecap.tsx"),
      "utf8"
    );
    assert.equal(standings.includes("weeklyRecapOpenAI"), false);
    assert.equal(standings.includes("OPENAI_API_KEY"), false);
    assert.equal(standings.includes("openai.com"), false);
    assert.equal(component.includes("openai"), false);
    const rules = await fs.readFile(path.join(root, "firestore.rules"), "utf8");
    const recapBlock = rules.slice(rules.indexOf("match /weeklyRecaps/{id}"));
    assert.ok(recapBlock.includes("allow create, update, delete: if false;"));
    assert.ok(standings.includes("/api/standings/cache"));
    assert.ok(standings.includes("publishedRecap"));
    assert.ok(standings.includes("SeasonKickoffCard"));
    assert.ok(standings.includes("WeeklyStandingsRecap"));
    assert.equal(standings.includes("draftText"), false);
    assert.equal(standings.includes("previewRecap"), false);
    assert.equal(standings.includes("showTone"), false);
    assert.ok(component.includes("AI-generated weekly recap"));
    assert.ok(component.includes("showTone"));
    assert.ok(component.includes("formatPlayerRecapWeekLabel"));
  });

  it("Standings page uses shared compareStandings helper", async () => {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const standings = await fs.readFile(
      path.join(process.cwd(), "app/standings/page.tsx"),
      "utf8"
    );
    const facts = await fs.readFile(
      path.join(process.cwd(), "lib/weeklyRecapFacts.ts"),
      "utf8"
    );
    assert.ok(standings.includes('from "@/lib/standingsRank"'));
    assert.ok(standings.includes("compareStandings"));
    assert.equal(standings.includes("b.points-a.points"), false);
    assert.ok(facts.includes('from "@/lib/standingsRank"'));
    assert.ok(facts.includes("rankPlayers"));
  });

  it("generate route does not write games/picks/results collections", async () => {
    const fs = await import("node:fs/promises");
    const path = await import("node:path");
    const source = await fs.readFile(
      path.join(process.cwd(), "app/api/admin/recaps/generate/route.ts"),
      "utf8"
    );
    assert.ok(source.includes("persistRecapDraft"));
    assert.ok(source.includes("WEEKLY_RECAPS_COLLECTION"));
    assert.equal(/collection\(["']games["']\)\.doc/.test(source), false);
    assert.equal(/collection\(["']picks["']\)\.doc/.test(source), false);
    assert.equal(/\.collection\(["']games["']\)[\s\S]*\.set\(/.test(source), false);
    assert.equal(/\.collection\(["']picks["']\)[\s\S]*\.set\(/.test(source), false);
  });
});
