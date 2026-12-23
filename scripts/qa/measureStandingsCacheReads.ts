import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { seedSyntheticSeason, qaAdmin } from "./seedSynthetic";
import { LIVE_SEASON_ID, QA_PROJECT_ID, playerIds } from "./syntheticSeason";
import {
  readSeasonStandingsCache,
  rebuildSeasonStandingsCache,
} from "../../lib/standingsWeeklyCacheStore";

async function measure(playerCount: number) {
  await seedSyntheticSeason({ visiblePlayerCount: playerCount });
  const { db } = qaAdmin();
  const created = await rebuildSeasonStandingsCache(db, LIVE_SEASON_ID);
  const hit = await readSeasonStandingsCache(db, LIVE_SEASON_ID);
  return {
    visiblePlayers: playerIds(playerCount).visiblePlayerIds.length,
    cacheCreation: created.tally,
    cacheHit: hit.tally,
    weekDocuments: created.weeks.length,
    revision: created.meta.revision,
  };
}

async function main() {
  if (!process.env.FIRESTORE_EMULATOR_HOST) {
    throw new Error("Cache measurement requires the Firestore emulator.");
  }

  const fourteen = await measure(14);
  const forty = await measure(40);
  await seedSyntheticSeason({ visiblePlayerCount: 14 });

  const report = {
    generatedAt: new Date().toISOString(),
    projectId: QA_PROJECT_ID,
    productionDataAccessed: false,
    targetCacheHitReads: { min: 30, max: 80 },
    notes: [
      "Cache creation reads source seasons, rounds, games, picks and profiles once per rebuild.",
      "Cache-hit reads are season meta, weekly cache documents, and profiles.",
      "The current Standings UI is unchanged and still performs the Phase 1 pick scan.",
    ],
    fourteen,
    forty,
  };

  mkdirSync(resolve("qa-artifacts"), { recursive: true });
  writeFileSync(resolve("qa-artifacts/standings-cache-reads.json"), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exit(1);
});
