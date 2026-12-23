import { runBackup } from "./runBackup";

async function main() {
  const projectId =
    process.env.BACKUP_PROJECT_ID ||
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";
  const outputDir = process.env.BACKUP_OUTPUT_DIR;
  const encryptionKeyHex = process.env.BACKUP_ENCRYPTION_KEY;
  if (!outputDir) throw new Error("BACKUP_OUTPUT_DIR is required.");
  if (!encryptionKeyHex) throw new Error("BACKUP_ENCRYPTION_KEY is required.");

  const result = await runBackup({
    projectId,
    outputDir,
    encryptionKeyHex,
    firestoreHost: process.env.FIRESTORE_EMULATOR_HOST,
    authHost: process.env.FIREBASE_AUTH_EMULATOR_HOST,
    maxBilledReads: process.env.BACKUP_MAX_BILLED_READS
      ? Number(process.env.BACKUP_MAX_BILLED_READS)
      : undefined,
    timeoutMs: process.env.BACKUP_TIMEOUT_MS ? Number(process.env.BACKUP_TIMEOUT_MS) : undefined,
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    impersonateServiceAccount: process.env.BACKUP_IMPERSONATE_SERVICE_ACCOUNT,
    accessToken: process.env.BACKUP_ACCESS_TOKEN,
    monitoredUsedReads: process.env.BACKUP_MONITORED_USED_READS
      ? Number(process.env.BACKUP_MONITORED_USED_READS)
      : undefined,
    baselineUsedReads: process.env.BACKUP_BASELINE_USED_READS
      ? Number(process.env.BACKUP_BASELINE_USED_READS)
      : undefined,
    unmonitoredReads: process.env.BACKUP_UNMONITORED_READS
      ? Number(process.env.BACKUP_UNMONITORED_READS)
      : undefined,
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        documentCount: result.documentCount,
        missingParentCount: result.missingParentCount,
        authUserCount: result.authUserCount,
        billedReads: result.billedReads,
        restOperations: result.restOperations,
        emulatorReadTimeUnsupported: result.emulatorReadTimeUnsupported,
        rulesSource: result.rulesSource,
        indexesSource: result.indexesSource,
        authConsistent: result.authConsistent,
        hashConfigConsistent: result.hashConfigConsistent,
        hashConfigAlgorithm: result.hashConfigAlgorithm,
      },
      null,
      2
    )
  );
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "backup failed");
  process.exit(1);
});
