import { runReadTimePreflight } from "./preflightReadTime";

async function main() {
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) {
    throw new Error("Production readTime preflight cannot use emulator hosts.");
  }

  const projectId =
    process.env.BACKUP_PROJECT_ID ||
    process.env.FIREBASE_ADMIN_PROJECT_ID ||
    process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    "";

  const result = await runReadTimePreflight({
    projectId,
    maxBilledReads: process.env.BACKUP_PREFLIGHT_MAX_BILLED_READS
      ? Number(process.env.BACKUP_PREFLIGHT_MAX_BILLED_READS)
      : undefined,
    credentialsPath: process.env.GOOGLE_APPLICATION_CREDENTIALS,
    impersonateServiceAccount: process.env.BACKUP_IMPERSONATE_SERVICE_ACCOUNT,
    accessToken: process.env.BACKUP_ACCESS_TOKEN,
  });

  console.log(
    JSON.stringify(
      {
        ok: result.ok,
        readTimeAccepted: result.readTimeAccepted,
        billedReads: result.billedReads,
        restOperations: result.restOperations,
        collectionCount: result.collectionCount,
        estimatedReads: result.estimatedReads,
        rulesAccessible: result.rulesAccessible,
        rulesChecksum: result.rulesChecksum,
        rulesChars: result.rulesChars,
        indexesAccessible: result.indexesAccessible,
        indexesChecksum: result.indexesChecksum,
        indexCount: result.indexCount,
        authExportAccessible: result.authExportAccessible,
        authSampleCount: result.authSampleCount,
        passwordHashFieldPresent: result.passwordHashFieldPresent,
        hashConfigAccessible: result.hashConfigAccessible,
        hashConfigAlgorithm: result.hashConfigAlgorithm,
        hashSecretsPresent: result.hashSecretsPresent,
        readOnlyRequestsOnly: result.readOnlyRequestsOnly,
      },
      null,
      2
    )
  );

  if (!result.ok) process.exit(2);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "preflight failed");
  process.exit(1);
});
