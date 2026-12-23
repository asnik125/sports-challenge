import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { sha256Hex } from "./crypto";
import { fetchEmulatorLiveRules } from "./rulesIndexesExport";

export type RulesIndexesRestoreResult = {
  rulesChecksumVerified: boolean;
  indexesChecksumVerified: boolean;
  liveRulesVerified: boolean;
  liveIndexesVerified: boolean;
};

async function putEmulatorRules(opts: {
  firestoreHost: string;
  projectId: string;
  rulesText: string;
}): Promise<void> {
  const response = await fetch(
    `http://${opts.firestoreHost}/emulator/v1/projects/${opts.projectId}:securityRules`,
    {
      method: "PUT",
      headers: {
        Authorization: "Bearer owner",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        ignore_errors: false,
        rules: {
          files: [{ name: "firestore.rules", content: opts.rulesText }],
        },
      }),
    }
  );
  if (!response.ok) {
    throw new Error("Restore emulator rejected the archived security rules.");
  }
}

export async function restoreAndVerifyRulesIndexes(opts: {
  projectId: string;
  firestoreHost: string;
  restoreArtifactDir: string;
  rulesText: string;
  indexesJson: string;
  expectedRulesChecksum: string;
  expectedIndexesChecksum: string;
}): Promise<RulesIndexesRestoreResult> {
  if (sha256Hex(opts.rulesText) !== opts.expectedRulesChecksum) {
    throw new Error("Archived security rules checksum mismatch.");
  }
  if (sha256Hex(opts.indexesJson) !== opts.expectedIndexesChecksum) {
    throw new Error("Archived indexes checksum mismatch.");
  }

  await mkdir(opts.restoreArtifactDir, { recursive: true, mode: 0o700 });
  const rulesPath = path.join(opts.restoreArtifactDir, "firestore.rules");
  const indexesPath = path.join(opts.restoreArtifactDir, "firestore.indexes.json");
  await writeFile(rulesPath, opts.rulesText, { mode: 0o600 });
  await writeFile(indexesPath, opts.indexesJson, { mode: 0o600 });

  await putEmulatorRules({
    firestoreHost: opts.firestoreHost,
    projectId: opts.projectId,
    rulesText: opts.rulesText,
  });

  const liveRules = await fetchEmulatorLiveRules({
    projectId: opts.projectId,
    firestoreHost: opts.firestoreHost,
  });
  if (sha256Hex(liveRules) !== opts.expectedRulesChecksum) {
    throw new Error("Restored emulator security rules do not match the archive.");
  }

  let liveIndexesVerified = false;
  try {
    const response = await fetch(
      `http://${opts.firestoreHost}/v1/projects/${opts.projectId}/databases/(default)/collectionGroups/-/indexes`,
      { headers: { Authorization: "Bearer owner" } }
    );
    liveIndexesVerified = response.ok;
  } catch {
    liveIndexesVerified = false;
  }

  return {
    rulesChecksumVerified: true,
    indexesChecksumVerified: true,
    liveRulesVerified: true,
    liveIndexesVerified,
  };
}
