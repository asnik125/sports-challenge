import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { decryptBuffer, encryptBuffer, parseEncryptionKey, sha256Hex } from "./crypto";

export type ArchiveFiles = Record<string, string>;

export type BackupManifest = {
  backupId: string;
  createdAt: string;
  readTime: string;
  sourceProjectId: string;
  sourceKind: "emulator" | "production";
  billedReads: number;
  restOperations: number;
  documentCount: number;
  missingParentCount: number;
  authUserCount: number;
  collectionCounts: Record<string, number>;
  fileChecksums: Record<string, string>;
  archiveChecksum: string;
  emulatorReadTimeUnsupported: boolean;
  notes: string[];
  rulesSource?: "live-api" | "emulator-live";
  indexesSource?: "live-api" | "emulator-config-fallback";
  rulesChecksum?: string;
  indexesChecksum?: string;
  authBeforeCount?: number;
  authAfterCount?: number;
  authConsistent?: boolean;
  hashConfigAlgorithm?: string;
  hashConfigSource?: "live-api" | "emulator";
  hashConfigChecksum?: string;
  hashConfigConsistent?: boolean;
};

export async function writeEncryptedArchive(opts: {
  outputDir: string;
  keyHex: string;
  files: ArchiveFiles;
  manifest: Omit<BackupManifest, "fileChecksums" | "archiveChecksum">;
}): Promise<BackupManifest> {
  await mkdir(opts.outputDir, { recursive: true, mode: 0o700 });
  const key = parseEncryptionKey(opts.keyHex);
  const fileChecksums: Record<string, string> = {};
  const encryptedFiles: Record<string, string> = {};

  for (const [name, contents] of Object.entries(opts.files)) {
    const plaintext = Buffer.from(contents, "utf8");
    fileChecksums[name] = sha256Hex(plaintext);
    encryptedFiles[name] = encryptBuffer(plaintext, key).toString("base64");
  }

  const payload = Buffer.from(JSON.stringify({ files: encryptedFiles }), "utf8");
  const encryptedPayload = encryptBuffer(payload, key);
  const archiveChecksum = sha256Hex(encryptedPayload);
  const manifest: BackupManifest = {
    ...opts.manifest,
    fileChecksums,
    archiveChecksum,
  };

  await writeFile(path.join(opts.outputDir, "archive.bin"), encryptedPayload, { mode: 0o600 });
  await writeFile(
    path.join(opts.outputDir, "manifest.json"),
    JSON.stringify(manifest, null, 2),
    { mode: 0o600 }
  );
  return manifest;
}

export async function readEncryptedArchive(opts: {
  inputDir: string;
  keyHex: string;
}): Promise<{ manifest: BackupManifest; files: ArchiveFiles }> {
  const key = parseEncryptionKey(opts.keyHex);
  const manifest = JSON.parse(
    await readFile(path.join(opts.inputDir, "manifest.json"), "utf8")
  ) as BackupManifest;
  const encryptedPayload = await readFile(path.join(opts.inputDir, "archive.bin"));
  if (sha256Hex(encryptedPayload) !== manifest.archiveChecksum) {
    throw new Error("Archive checksum mismatch.");
  }

  const decrypted = decryptBuffer(encryptedPayload, key);
  const envelope = JSON.parse(decrypted.toString("utf8")) as { files: Record<string, string> };
  const files: ArchiveFiles = {};
  for (const [name, encoded] of Object.entries(envelope.files || {})) {
    const plaintext = decryptBuffer(Buffer.from(encoded, "base64"), key);
    if (sha256Hex(plaintext) !== manifest.fileChecksums[name]) {
      throw new Error(`Checksum mismatch for ${name}.`);
    }
    files[name] = plaintext.toString("utf8");
  }
  return { manifest, files };
}
