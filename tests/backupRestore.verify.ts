/**
 * Emulator verification for backup discovery, encryption, restore isolation,
 * budget/timeout enforcement, and Phase 1 QA fixture preservation.
 * Logs counts and checksums only.
 */
import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fingerprintEmulator } from "../scripts/backup/fingerprint";
import { seedBackupSource } from "../scripts/backup/seedBackupSource";
import { runBackup } from "../scripts/backup/runBackup";
import { runRestore } from "../scripts/backup/runRestore";
import { generateEncryptionKeyHex } from "../scripts/backup/crypto";
import { readEncryptedArchive } from "../scripts/backup/archive";
import {
  BACKUP_SOURCE_AUTH_HOST,
  BACKUP_SOURCE_FIRESTORE_HOST,
  BACKUP_SOURCE_PROJECT_ID,
  QA_AUTH_HOST,
  QA_FIRESTORE_HOST,
  QA_PROJECT_ID,
  RESTORE_AUTH_HOST,
  RESTORE_FIRESTORE_HOST,
  RESTORE_PROJECT_ID,
} from "../scripts/backup/constants";
import { DumpedDocument } from "../scripts/backup/firestoreRest";

function fieldType(doc: DumpedDocument, field: string): string {
  const value = doc.fields?.[field];
  if (!value) return "missing";
  return Object.keys(value)[0] || "missing";
}

async function main() {
  const qaBefore = await fingerprintEmulator({
    projectId: QA_PROJECT_ID,
    firestoreHost: QA_FIRESTORE_HOST,
    authHost: QA_AUTH_HOST,
  });

  await seedBackupSource({
    firestoreHost: BACKUP_SOURCE_FIRESTORE_HOST,
    authHost: BACKUP_SOURCE_AUTH_HOST,
  });

  const key = generateEncryptionKeyHex();
  const outputDir = await mkdtemp(path.join(os.tmpdir(), "sc-backup-"));
  const restoreArtifactDir = await mkdtemp(path.join(os.tmpdir(), "sc-restore-artifacts-"));

  const backup = await runBackup({
    projectId: BACKUP_SOURCE_PROJECT_ID,
    outputDir,
    encryptionKeyHex: key,
    firestoreHost: BACKUP_SOURCE_FIRESTORE_HOST,
    authHost: BACKUP_SOURCE_AUTH_HOST,
    maxBilledReads: 500,
    timeoutMs: 60_000,
  });

  const archive = await readEncryptedArchive({ inputDir: outputDir, keyHex: key });
  const documents = JSON.parse(archive.files["firestore-documents.json"]) as DumpedDocument[];
  const paths = documents.map(doc => doc.path);
  const manifestText = await readFile(path.join(outputDir, "manifest.json"), "utf8");

  assert.ok(archive.files["firestore.rules"]?.includes("rules_version"));
  assert.ok(archive.files["firestore.indexes.json"]);
  assert.ok(archive.files["auth-users-before.json"]);
  assert.ok(archive.files["auth-users.json"]);
  assert.ok(archive.files["auth-hash-config.json"]);
  assert.equal(archive.manifest.authConsistent, true);
  assert.equal(archive.manifest.hashConfigConsistent, true);
  assert.equal(archive.manifest.rulesSource, "emulator-live");
  assert.ok(
    archive.manifest.indexesSource === "live-api" ||
      archive.manifest.indexesSource === "emulator-config-fallback"
  );
  assert.equal(manifestText.includes("passwordHash"), false);
  assert.equal(manifestText.includes("signerKey"), false);
  assert.equal(manifestText.includes("@qa.local"), false);

  assert.ok(paths.includes("profiles/backup-user-1"));
  assert.ok(paths.includes("profiles/backup-user-1/notes/n1"));
  assert.ok(paths.includes("ghostParents/missing-parent"));
  assert.ok(paths.includes("ghostParents/missing-parent/children/c1"));
  assert.equal(
    documents.find(doc => doc.path === "ghostParents/missing-parent")?.missing,
    true
  );

  const settings = documents.find(doc => doc.path === "settings/app");
  assert.ok(settings);
  assert.equal(fieldType(settings, "kickoff"), "timestampValue");
  assert.equal(fieldType(settings, "location"), "geoPointValue");
  assert.equal(fieldType(settings, "blob"), "bytesValue");
  assert.equal(fieldType(settings, "seasonRef"), "referenceValue");
  assert.equal(fieldType(settings, "nested"), "mapValue");
  assert.equal(fieldType(settings, "tags"), "arrayValue");
  assert.equal(settings.fields?.nested && "mapValue", "mapValue");
  const nested = settings.fields?.nested as { mapValue: { fields: Record<string, unknown> } };
  assert.equal(Object.keys(nested.mapValue.fields.count as object)[0], "integerValue");

  const tamperedDir = await mkdtemp(path.join(os.tmpdir(), "sc-backup-tamper-"));
  await writeFile(path.join(tamperedDir, "manifest.json"), await readFile(path.join(outputDir, "manifest.json")));
  const archiveBytes = await readFile(path.join(outputDir, "archive.bin"));
  archiveBytes[archiveBytes.length - 1] ^= 0xff;
  await writeFile(path.join(tamperedDir, "archive.bin"), archiveBytes);
  await assert.rejects(
    () => readEncryptedArchive({ inputDir: tamperedDir, keyHex: key }),
    /checksum mismatch|Unsupported state|unable to authenticate|auth/i
  );

  await assert.rejects(
    () =>
      runBackup({
        projectId: BACKUP_SOURCE_PROJECT_ID,
        outputDir: path.join(outputDir, "budget"),
        encryptionKeyHex: key,
        firestoreHost: BACKUP_SOURCE_FIRESTORE_HOST,
        authHost: BACKUP_SOURCE_AUTH_HOST,
        maxBilledReads: 1,
        timeoutMs: 60_000,
      }),
    /budget/
  );

  await assert.rejects(
    () =>
      runBackup({
        projectId: BACKUP_SOURCE_PROJECT_ID,
        outputDir: path.join(outputDir, "timeout"),
        encryptionKeyHex: key,
        firestoreHost: BACKUP_SOURCE_FIRESTORE_HOST,
        authHost: BACKUP_SOURCE_AUTH_HOST,
        maxBilledReads: 500,
        timeoutMs: 0,
      }),
    /timed out/
  );

  await assert.rejects(
    () =>
      runRestore({
        inputDir: outputDir,
        encryptionKeyHex: key,
        projectId: QA_PROJECT_ID,
        firestoreHost: QA_FIRESTORE_HOST,
        authHost: QA_AUTH_HOST,
      }),
    /Phase 1 QA/
  );

  const restored = await runRestore({
    inputDir: outputDir,
    encryptionKeyHex: key,
    projectId: RESTORE_PROJECT_ID,
    firestoreHost: RESTORE_FIRESTORE_HOST,
    authHost: RESTORE_AUTH_HOST,
    restoreArtifactDir,
  });
  assert.equal(restored.rulesChecksumVerified, true);
  assert.equal(restored.indexesChecksumVerified, true);
  assert.equal(restored.liveRulesVerified, true);
  assert.equal(restored.hashConfigVerified, true);
  const restoredRules = await readFile(path.join(restoreArtifactDir, "firestore.rules"), "utf8");
  const restoredIndexes = await readFile(
    path.join(restoreArtifactDir, "firestore.indexes.json"),
    "utf8"
  );
  assert.equal(restoredRules, archive.files["firestore.rules"]);
  assert.equal(restoredIndexes, archive.files["firestore.indexes.json"]);

  const restoreFingerprint = await fingerprintEmulator({
    projectId: RESTORE_PROJECT_ID,
    firestoreHost: RESTORE_FIRESTORE_HOST,
    authHost: RESTORE_AUTH_HOST,
  });
  assert.ok(restoreFingerprint.documentPaths.includes("profiles/backup-user-1"));
  assert.ok(restoreFingerprint.documentPaths.includes("profiles/backup-user-1/notes/n1"));
  assert.ok(restoreFingerprint.documentPaths.includes("ghostParents/missing-parent/children/c1"));
  assert.ok(restoreFingerprint.authUids.includes("backup-user-1"));
  assert.ok(restoreFingerprint.authUids.includes("backup-user-2"));

  const restoredSettings = await fetch(
    `http://${RESTORE_FIRESTORE_HOST}/v1/projects/${RESTORE_PROJECT_ID}/databases/(default)/documents/settings/app`,
    { headers: { Authorization: "Bearer owner" } }
  ).then(response => response.json());
  assert.equal(Object.keys(restoredSettings.fields.kickoff)[0], "timestampValue");
  assert.equal(Object.keys(restoredSettings.fields.location)[0], "geoPointValue");
  assert.equal(Object.keys(restoredSettings.fields.blob)[0], "bytesValue");
  assert.equal(Object.keys(restoredSettings.fields.seasonRef)[0], "referenceValue");
  assert.match(
    restoredSettings.fields.seasonRef.referenceValue,
    new RegExp(`projects/${RESTORE_PROJECT_ID}/`)
  );

  const qaAfter = await fingerprintEmulator({
    projectId: QA_PROJECT_ID,
    firestoreHost: QA_FIRESTORE_HOST,
    authHost: QA_AUTH_HOST,
  });
  assert.equal(qaAfter.digest, qaBefore.digest);
  assert.equal(qaAfter.documentPaths.length, qaBefore.documentPaths.length);
  assert.equal(qaAfter.authUids.length, qaBefore.authUids.length);

  console.log(
    JSON.stringify(
      {
        ok: true,
        backupDocuments: backup.documentCount,
        missingParents: backup.missingParentCount,
        authUsers: backup.authUserCount,
        billedReads: backup.billedReads,
        restOperations: backup.restOperations,
        restoredDocuments: restored.documentCount,
        qaDocuments: qaAfter.documentPaths.length,
        qaAuthUsers: qaAfter.authUids.length,
        emulatorReadTimeUnsupported: backup.emulatorReadTimeUnsupported,
        rulesSource: backup.rulesSource,
        indexesSource: backup.indexesSource,
        authConsistent: backup.authConsistent,
        hashConfigConsistent: backup.hashConfigConsistent,
        hashConfigAlgorithm: backup.hashConfigAlgorithm,
        liveRulesVerified: restored.liveRulesVerified,
        indexesChecksumVerified: restored.indexesChecksumVerified,
        liveIndexesVerified: restored.liveIndexesVerified,
      },
      null,
      2
    )
  );
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : "backup verify failed");
  process.exit(1);
});
