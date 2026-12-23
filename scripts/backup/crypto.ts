import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

export function sha256Hex(data: Buffer | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function parseEncryptionKey(raw: string | undefined): Buffer {
  const value = String(raw || "").trim();
  if (!/^[0-9a-fA-F]{64}$/.test(value)) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters.");
  }
  return Buffer.from(value, "hex");
}

export function generateEncryptionKeyHex(): string {
  return randomBytes(32).toString("hex");
}

export function encryptBuffer(plaintext: Buffer, key: Buffer): Buffer {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, ciphertext]);
}

export function decryptBuffer(payload: Buffer, key: Buffer): Buffer {
  if (payload.length < IV_LENGTH + TAG_LENGTH) {
    throw new Error("Encrypted backup payload is truncated.");
  }
  const iv = payload.subarray(0, IV_LENGTH);
  const tag = payload.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = payload.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
