import { runRestore } from "./runRestore";
import { RESTORE_PROJECT_ID } from "./constants";

async function main() {
  const inputDir = process.env.BACKUP_INPUT_DIR;
  const encryptionKeyHex = process.env.BACKUP_ENCRYPTION_KEY;
  const projectId = process.env.RESTORE_PROJECT_ID || RESTORE_PROJECT_ID;
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!inputDir) throw new Error("BACKUP_INPUT_DIR is required.");
  if (!encryptionKeyHex) throw new Error("BACKUP_ENCRYPTION_KEY is required.");
  if (!firestoreHost || !authHost) {
    throw new Error("Restore requires FIRESTORE_EMULATOR_HOST and FIREBASE_AUTH_EMULATOR_HOST.");
  }

  const result = await runRestore({
    inputDir,
    encryptionKeyHex,
    projectId,
    firestoreHost,
    authHost,
    restoreArtifactDir: process.env.BACKUP_RESTORE_ARTIFACT_DIR,
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        documentCount: result.documentCount,
        missingParentCount: result.missingParentCount,
        authUserCount: result.authUserCount,
        rulesChecksumVerified: result.rulesChecksumVerified,
        indexesChecksumVerified: result.indexesChecksumVerified,
        liveRulesVerified: result.liveRulesVerified,
        liveIndexesVerified: result.liveIndexesVerified,
        hashConfigVerified: result.hashConfigVerified,
      },
      null,
      2
    )
  );
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "restore failed");
  process.exit(1);
});
