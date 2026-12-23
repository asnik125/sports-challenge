import { mkdir } from "node:fs/promises";
import path from "node:path";
import { dumpFirestoreTree } from "./dump";
import { exportAuthUsers } from "./authExport";
import { verifyAuthConsistency } from "./authConsistency";
import {
  assertHashConfigConsistent,
  exportAuthHashConfig,
  summarizeHashConfig,
} from "./authHashConfig";
import { writeEncryptedArchive } from "./archive";
import { BackupBudget } from "./budget";
import {
  DEFAULT_PRODUCTION_READ_BUDGET,
  DEFAULT_PRODUCTION_TIMEOUT_MS,
} from "./constants";
import { ReadOnlyFirestoreRestClient, encodeReadTime } from "./firestoreRest";
import { assertBackupTarget } from "./guards";
import { exportLiveIndexes, exportLiveRules } from "./rulesIndexesExport";
import { planProductionBackupBudget } from "./quotaBudget";
import { resolveAccessToken } from "./tokens";

export type BackupRunResult = {
  outputDir: string;
  documentCount: number;
  missingParentCount: number;
  authUserCount: number;
  billedReads: number;
  restOperations: number;
  collectionCounts: Record<string, number>;
  emulatorReadTimeUnsupported: boolean;
  rulesSource: "live-api" | "emulator-live";
  indexesSource: "live-api" | "emulator-config-fallback";
  authConsistent: boolean;
  hashConfigConsistent: boolean;
  hashConfigAlgorithm: string;
};

export async function runBackup(opts: {
  projectId: string;
  outputDir: string;
  encryptionKeyHex: string;
  firestoreHost?: string;
  authHost?: string;
  maxBilledReads?: number;
  timeoutMs?: number;
  credentialsPath?: string;
  impersonateServiceAccount?: string;
  accessToken?: string;
  monitoredUsedReads?: number;
  baselineUsedReads?: number;
  unmonitoredReads?: number;
}): Promise<BackupRunResult> {
  const kind = assertBackupTarget({
    projectId: opts.projectId,
    emulatorHost: opts.firestoreHost,
    allowProduction: process.env.BACKUP_EXECUTE_PRODUCTION,
  });

  if (kind === "production" && opts.firestoreHost) {
    throw new Error("Production backup cannot use an emulator host.");
  }

  let maxBilledReads = opts.maxBilledReads ?? DEFAULT_PRODUCTION_READ_BUDGET;
  if (kind === "production") {
    if (opts.monitoredUsedReads == null) {
      throw new Error("Production backup requires monitored used-read accounting.");
    }
    const plan = planProductionBackupBudget({
      monitoredUsedReads: opts.monitoredUsedReads,
      baselineUsedReads: opts.baselineUsedReads,
      unmonitoredReads: opts.unmonitoredReads,
      maxBackupBudget: DEFAULT_PRODUCTION_READ_BUDGET,
    });
    if (opts.maxBilledReads != null && opts.maxBilledReads > plan.effectiveBudget) {
      throw new Error(
        `Requested backup budget ${opts.maxBilledReads} exceeds the allowed ${plan.effectiveBudget} reads.`
      );
    }
    maxBilledReads = opts.maxBilledReads ?? plan.effectiveBudget;
  }

  const budget = new BackupBudget(
    maxBilledReads,
    opts.timeoutMs ?? (kind === "emulator" ? 10 * 60 * 1000 : DEFAULT_PRODUCTION_TIMEOUT_MS)
  );
  const readTime = encodeReadTime();
  const accessToken = await resolveAccessToken({
    emulator: kind === "emulator",
    credentialsPath: opts.credentialsPath,
    impersonateServiceAccount: opts.impersonateServiceAccount,
    accessToken: opts.accessToken,
  });

  const client = new ReadOnlyFirestoreRestClient({
    projectId: opts.projectId,
    firestoreHost: opts.firestoreHost,
    accessToken,
    readTime,
    budget,
    allowEmulatorReadTimeFallback: kind === "emulator",
  });

  const hashConfigBefore = await exportAuthHashConfig({
    projectId: opts.projectId,
    accessToken,
    authHost: opts.authHost,
  });
  const authUsersBefore = await exportAuthUsers({
    projectId: opts.projectId,
    authHost: opts.authHost,
    accessToken,
    budget,
  });
  const rules = await exportLiveRules({
    projectId: opts.projectId,
    accessToken,
    firestoreHost: opts.firestoreHost,
  });
  const indexes = await exportLiveIndexes({
    projectId: opts.projectId,
    accessToken,
    firestoreHost: opts.firestoreHost,
  });

  const dump = await dumpFirestoreTree(client);

  const authUsersAfter = await exportAuthUsers({
    projectId: opts.projectId,
    authHost: opts.authHost,
    accessToken,
    budget,
  });
  const hashConfigAfter = await exportAuthHashConfig({
    projectId: opts.projectId,
    accessToken,
    authHost: opts.authHost,
  });
  const authConsistency = verifyAuthConsistency(authUsersBefore, authUsersAfter);
  assertHashConfigConsistent(hashConfigBefore, hashConfigAfter);
  const hashSummary = summarizeHashConfig(hashConfigAfter);

  await mkdir(opts.outputDir, { recursive: true, mode: 0o700 });

  const files: Record<string, string> = {
    "firestore-documents.json": JSON.stringify(dump.documents),
    "auth-users-before.json": JSON.stringify({ users: authUsersBefore }),
    "auth-users.json": JSON.stringify({ users: authUsersAfter }),
    "auth-hash-config.json": JSON.stringify(hashConfigAfter),
    "firestore.rules": rules.rulesText,
    "firestore.indexes.json": indexes.indexesJson,
  };
  if (indexes.liveIndexesJson) {
    files["firestore.indexes.live.json"] = indexes.liveIndexesJson;
  }

  const notes = [
    "Authentication was exported before and after the Firestore snapshot.",
    "Logs and manifests omit password hashes, hash secrets, emails, and document field values.",
  ];
  if (client.emulatorReadTimeUnsupported) {
    notes.push(
      "The Firestore emulator rejected listDocuments readTime; emulator dump used live reads."
    );
  }
  if (indexes.source === "emulator-config-fallback") {
    notes.push(
      "The Firestore emulator does not expose the live indexes admin API; indexes were taken from the emulator config file."
    );
  }

  await writeEncryptedArchive({
    outputDir: opts.outputDir,
    keyHex: opts.encryptionKeyHex,
    files,
    manifest: {
      backupId: path.basename(opts.outputDir),
      createdAt: new Date().toISOString(),
      readTime,
      sourceProjectId: opts.projectId,
      sourceKind: kind,
      billedReads: budget.billedReads,
      restOperations: budget.restOperations,
      documentCount: dump.documents.length,
      missingParentCount: dump.missingParentCount,
      authUserCount: authUsersAfter.length,
      collectionCounts: dump.collectionCounts,
      emulatorReadTimeUnsupported: client.emulatorReadTimeUnsupported,
      notes,
      rulesSource: rules.source,
      indexesSource: indexes.source,
      rulesChecksum: rules.checksum,
      indexesChecksum: indexes.checksum,
      authBeforeCount: authConsistency.beforeCount,
      authAfterCount: authConsistency.afterCount,
      authConsistent: authConsistency.consistent,
      hashConfigAlgorithm: hashSummary.algorithm,
      hashConfigSource: hashSummary.source,
      hashConfigChecksum: hashSummary.checksum,
      hashConfigConsistent: true,
    },
  });

  return {
    outputDir: opts.outputDir,
    documentCount: dump.documents.length,
    missingParentCount: dump.missingParentCount,
    authUserCount: authUsersAfter.length,
    billedReads: budget.billedReads,
    restOperations: budget.restOperations,
    collectionCounts: dump.collectionCounts,
    emulatorReadTimeUnsupported: client.emulatorReadTimeUnsupported,
    rulesSource: rules.source,
    indexesSource: indexes.source,
    authConsistent: authConsistency.consistent,
    hashConfigConsistent: true,
    hashConfigAlgorithm: hashSummary.algorithm,
  };
}
