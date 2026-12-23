import { writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { seedSyntheticSeason, qaAdmin } from "./seedSynthetic";
import {
  ACTIVE_WEEK,
  LIVE_SEASON_ID,
  WEEKS_COMPLETED,
  liveGameId,
  liveRoundId,
} from "./syntheticSeason";
import { ensureSeasonStandingsCache } from "../../lib/standingsWeeklyCacheStore";
import { classifyNflResultSync } from "../../lib/nflResultSync";

async function signIn(email: string, password: string) {
  const response = await fetch(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    }
  );
  const payload = await response.json();
  if (!response.ok || !payload.idToken) {
    throw new Error(`Could not sign in ${email}: ${payload?.error?.message || response.status}`);
  }
  return payload.idToken as string;
}

async function authed(token: string, path: string, init?: { method?: string; body?: unknown }) {
  const response = await fetch(`http://localhost:3001${path}`, {
    method: init?.method || (init?.body ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  return { status: response.status, payload };
}

async function measurePlayers(visiblePlayerCount: number) {
  await seedSyntheticSeason({ visiblePlayerCount });
  const playerToken = await signIn("player-01@qa.local", "qa-password-123");
  const week = await authed(
    playerToken,
    `/api/standings/cache?seasonId=${LIVE_SEASON_ID}&roundId=${liveRoundId(ACTIVE_WEEK)}`
  );
  if (week.status !== 200) throw new Error(`Week standings failed: ${JSON.stringify(week.payload)}`);
  const season = await authed(
    playerToken,
    `/api/standings/cache?seasonId=${LIVE_SEASON_ID}&roundId=${liveRoundId(WEEKS_COMPLETED)}`
  );
  if (season.status !== 200) throw new Error(`Season standings failed: ${JSON.stringify(season.payload)}`);
  const details = await authed(
    playerToken,
    `/api/standings/week-details?roundId=${liveRoundId(WEEKS_COMPLETED)}&playerId=player-01`
  );
  return {
    visiblePlayerCount,
    weekReads: week.payload.cache?.reads ?? null,
    weekWrites: week.payload.cache?.writes ?? null,
    seasonReads: season.payload.cache?.reads ?? null,
    seasonWrites: season.payload.cache?.writes ?? null,
    weekDetailsStatus: details.status,
    week16Top: (season.payload.weekStandings || week.payload.weekStandings || [])[0] || null,
    seasonTop: (season.payload.seasonStandings || [])[0] || null,
    publishedRecap: season.payload.publishedRecap?.text || null,
    hiddenPresent: (season.payload.directory || []).some((row: any) => row.id === "player-hidden"),
  };
}

async function verifyNflAndRecap() {
  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  const { db } = qaAdmin();
  await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  const adminToken = await signIn("admin@qa.local", "qa-password-123");
  const playerToken = await signIn("player-01@qa.local", "qa-password-123");

  const schedule = await fetch("http://localhost:3001/api/nfl/schedule?year=2026&week=17").then(r => r.json());
  if (schedule.provider !== "qa-mock") throw new Error("NFL schedule did not use the QA mock provider.");
  const gameId = liveGameId(ACTIVE_WEEK, 0);
  const gameSnap = await db.collection("games").doc(gameId).get();
  const game = gameSnap.data() || {};
  const nfl = (schedule.games || []).find((row: any) => row.sourceEventId === game.sourceEventId);
  const preview = classifyNflResultSync(
    {
      id: gameId,
      status: game.status,
      awayScore: game.awayScore ?? null,
      homeScore: game.homeScore ?? null,
      sourceEventId: game.sourceEventId ?? null,
      startTimeMs: game.startTime?.toMillis?.() ?? 0,
    },
    nfl,
    Date.now()
  );
  if (preview.outcome !== "willUpdate") {
    throw new Error(`Expected eligible NFL sync candidate, got ${preview.outcome}`);
  }
  const beforeCache = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  const beforeWeek = beforeCache.weeks.find(week => week.roundId === liveRoundId(ACTIVE_WEEK))!;
  const apply = await authed(adminToken, "/api/admin/games/sync-apply", {
    body: {
      candidates: [preview],
    },
  });
  if (apply.status !== 200 || apply.payload.applied !== 1) {
    throw new Error(`NFL apply failed: ${JSON.stringify(apply.payload)}`);
  }
  const afterGame = (await db.collection("games").doc(gameId).get()).data() || {};
  const afterCache = await ensureSeasonStandingsCache(db, LIVE_SEASON_ID);
  const afterWeek = afterCache.weeks.find(week => week.roundId === liveRoundId(ACTIVE_WEEK))!;
  const standings = await authed(
    playerToken,
    `/api/standings/cache?seasonId=${LIVE_SEASON_ID}&roundId=${liveRoundId(ACTIVE_WEEK)}`
  );

  const roundId = liveRoundId(WEEKS_COMPLETED);
  const generate1 = await authed(adminToken, "/api/admin/recaps/generate", {
    body: { roundId, tone: "balanced" },
  });
  const generate2 = await authed(adminToken, "/api/admin/recaps/generate", {
    body: { roundId, tone: "playful" },
  });
  const save = await authed(adminToken, "/api/admin/recaps/save-draft", {
    body: { roundId, draftText: "QA edited draft recap" },
  });
  const publish = await authed(adminToken, "/api/admin/recaps/publish", {
    body: { roundId, draftText: "QA published stabilization recap" },
  });
  const afterPublish = await authed(
    playerToken,
    `/api/standings/cache?seasonId=${LIVE_SEASON_ID}&roundId=${roundId}`
  );

  await db.collection("games").doc(liveGameId(WEEKS_COMPLETED, 1)).update({
    awayScore: 31,
    homeScore: 10,
    status: "final",
  });
  await db.collection("standingsCache").doc(LIVE_SEASON_ID).collection("pending").doc("force-week16").set({
    id: "force-week16",
    type: "week",
    seasonId: LIVE_SEASON_ID,
    roundId,
    reason: "result-correction",
    createdAtMs: Date.now(),
  });
  const generateAfterChange = await authed(adminToken, "/api/admin/recaps/generate", {
    body: { roundId, tone: "balanced" },
  });

  return {
    nfl: {
      previewOutcome: preview.outcome,
      applied: apply.payload.applied,
      gameStatus: afterGame.status,
      awayScore: afterGame.awayScore,
      homeScore: afterGame.homeScore,
      weekRevisionBefore: beforeWeek.revision,
      weekRevisionAfter: afterWeek.revision,
      standingsReads: standings.payload.cache?.reads ?? null,
    },
    recap: {
      generateStatus: generate1.status,
      generateModel: generate1.payload.model,
      generateText: generate1.payload.draftText,
      firstFactsReused: generate1.payload.factsReused,
      regenerateStatus: generate2.status,
      regenerateFactsReused: generate2.payload.factsReused,
      saveStatus: save.status,
      publishStatus: publish.status,
      publishedRecap: afterPublish.payload.publishedRecap?.text || null,
      factsReusedAfterSourceChange: generateAfterChange.payload.factsReused,
      generateAfterChangeStatus: generateAfterChange.status,
    },
  };
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Stabilization verification requires the Firestore emulator.");
  }
  const fourteen = await measurePlayers(14);
  const forty = await measurePlayers(40);
  const workflows = await verifyNflAndRecap();
  await seedSyntheticSeason({ visiblePlayerCount: 14 });
  const report = {
    generatedAt: new Date().toISOString(),
    productionDataAccessed: false,
    fourteen,
    forty,
    workflows,
  };
  writeFileSync(resolve("qa-artifacts/phase3-stabilization.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(error => {
  console.error(error instanceof Error ? error.stack || error.message : error);
  process.exit(1);
});
