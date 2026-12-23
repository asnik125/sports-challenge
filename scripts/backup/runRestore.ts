import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { readEncryptedArchive } from "./archive";
import { DumpedDocument } from "./firestoreRest";
import { rewriteProjectId } from "./dump";
import { assertRestoreTarget } from "./guards";
import { ExportedAuthUser } from "./authExport";
import { AuthHashConfig, summarizeHashConfig } from "./authHashConfig";
import { sha256Hex } from "./crypto";
import { restoreAndVerifyRulesIndexes } from "./restoreRulesIndexes";

export type RestoreResult = {
  documentCount: number;
  missingParentCount: number;
  authUserCount: number;
  rulesChecksumVerified: boolean;
  indexesChecksumVerified: boolean;
  liveRulesVerified: boolean;
  liveIndexesVerified: boolean;
  hashConfigVerified: boolean;
};

async function emulatorWriteDocument(opts: {
  firestoreHost: string;
  projectId: string;
  document: DumpedDocument;
  sourceProjectId: string;
}): Promise<void> {
  if (opts.document.missing || !opts.document.fields) return;

  const fields = rewriteProjectId(
    opts.document.fields,
    opts.sourceProjectId,
    opts.projectId
  ) as Record<string, unknown>;

  const url = `http://${opts.firestoreHost}/v1/projects/${opts.projectId}/databases/(default)/documents/${opts.document.path}`;
  const response = await fetch(url, {
    method: "PATCH",
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ fields }),
  });
  if (!response.ok) {
    throw new Error(`Restore write failed for a document path.`);
  }
}

function hashImportOptions(hashConfig: AuthHashConfig | null): {
  algorithm: "SCRYPT";
  key: Buffer;
  saltSeparator: Buffer;
  rounds: number;
  memoryCost: number;
} {
  if (hashConfig?.signerKey && hashConfig.algorithm.toUpperCase() === "SCRYPT") {
    return {
      algorithm: "SCRYPT",
      key: Buffer.from(hashConfig.signerKey, "base64"),
      saltSeparator: Buffer.from(hashConfig.saltSeparator || "Bw==", "base64"),
      rounds: hashConfig.rounds ?? 8,
      memoryCost: hashConfig.memoryCost ?? 14,
    };
  }
  return {
    algorithm: "SCRYPT",
    key: Buffer.from("U0FMRV9LRVk=", "base64"),
    saltSeparator: Buffer.from("Bw==", "base64"),
    rounds: 8,
    memoryCost: 14,
  };
}

async function emulatorImportAuthUsers(opts: {
  authHost: string;
  projectId: string;
  users: ExportedAuthUser[];
  hashConfig: AuthHashConfig | null;
}): Promise<void> {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = opts.authHost;
  const { getApps, initializeApp } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const app =
    getApps().find(existing => existing.name === "restore") ||
    initializeApp({ projectId: opts.projectId }, "restore");
  const auth = getAuth(app);

  const importUsers = opts.users.map(user => ({
    uid: user.localId,
    email: user.email,
    emailVerified: user.emailVerified,
    displayName: user.displayName,
    passwordHash: user.passwordHash ? Buffer.from(user.passwordHash, "base64") : undefined,
    passwordSalt: user.salt ? Buffer.from(user.salt, "base64") : undefined,
  }));

  if (importUsers.length === 0) return;

  const result = await auth.importUsers(importUsers, {
    hash: hashImportOptions(opts.hashConfig),
  });
  if (result.failureCount > 0) {
    throw new Error("Restore Auth import failed for one or more UIDs.");
  }
}

export async function runRestore(opts: {
  inputDir: string;
  encryptionKeyHex: string;
  projectId: string;
  firestoreHost: string;
  authHost: string;
  restoreArtifactDir?: string;
}): Promise<RestoreResult> {
  assertRestoreTarget({
    projectId: opts.projectId,
    firestoreEmulatorHost: opts.firestoreHost,
    authEmulatorHost: opts.authHost,
  });

  const archive = await readEncryptedArchive({
    inputDir: opts.inputDir,
    keyHex: opts.encryptionKeyHex,
  });

  const documents = JSON.parse(archive.files["firestore-documents.json"] || "[]") as DumpedDocument[];
  const authPayload = JSON.parse(archive.files["auth-users.json"] || '{"users":[]}') as {
    users: ExportedAuthUser[];
  };
  const rulesText = archive.files["firestore.rules"];
  const indexesJson = archive.files["firestore.indexes.json"];
  const hashConfigText = archive.files["auth-hash-config.json"];
  if (!rulesText) throw new Error("Archive is missing security rules.");
  if (!indexesJson) throw new Error("Archive is missing indexes.");
  if (!hashConfigText) throw new Error("Archive is missing Auth hash configuration.");

  const hashConfig = JSON.parse(hashConfigText) as AuthHashConfig;
  const hashSummary = summarizeHashConfig(hashConfig);
  if (
    archive.manifest.hashConfigChecksum &&
    hashSummary.checksum !== archive.manifest.hashConfigChecksum
  ) {
    throw new Error("Auth hash configuration checksum mismatch.");
  }

  const existing = documents.filter(doc => !doc.missing);
  for (const document of existing) {
    await emulatorWriteDocument({
      firestoreHost: opts.firestoreHost,
      projectId: opts.projectId,
      document,
      sourceProjectId: archive.manifest.sourceProjectId,
    });
  }

  await emulatorImportAuthUsers({
    authHost: opts.authHost,
    projectId: opts.projectId,
    users: authPayload.users || [],
    hashConfig,
  });

  const restoreArtifactDir =
    opts.restoreArtifactDir || (await mkdtemp(path.join(os.tmpdir(), "sc-restore-")));
  await mkdir(restoreArtifactDir, { recursive: true, mode: 0o700 });
  await writeFile(path.join(restoreArtifactDir, "auth-hash-config.json"), hashConfigText, {
    mode: 0o600,
  });
  if (sha256Hex(hashConfigText) !== archive.manifest.fileChecksums["auth-hash-config.json"]) {
    throw new Error("Restored Auth hash configuration checksum mismatch.");
  }

  const rulesIndexes = await restoreAndVerifyRulesIndexes({
    projectId: opts.projectId,
    firestoreHost: opts.firestoreHost,
    restoreArtifactDir,
    rulesText,
    indexesJson,
    expectedRulesChecksum: archive.manifest.fileChecksums["firestore.rules"],
    expectedIndexesChecksum: archive.manifest.fileChecksums["firestore.indexes.json"],
  });

  return {
    documentCount: existing.length,
    missingParentCount: documents.filter(doc => doc.missing).length,
    authUserCount: (authPayload.users || []).length,
    rulesChecksumVerified: rulesIndexes.rulesChecksumVerified,
    indexesChecksumVerified: rulesIndexes.indexesChecksumVerified,
    liveRulesVerified: rulesIndexes.liveRulesVerified,
    liveIndexesVerified: rulesIndexes.liveIndexesVerified,
    hashConfigVerified: true,
  };
}
