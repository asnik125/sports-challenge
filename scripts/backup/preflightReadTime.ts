import { BackupBudget } from "./budget";
import {
  PREFLIGHT_APPROVAL_FLAG,
  PREFLIGHT_MAX_BILLED_READS,
} from "./constants";
import { encodeReadTime, ReadOnlyFirestoreRestClient } from "./firestoreRest";
import { assertPreflightTarget, assertReadOnlyHttpMethod } from "./guards";
import { exportLiveIndexes, exportLiveRules } from "./rulesIndexesExport";
import { resolveAccessToken } from "./tokens";
import { readOnlyGetJson } from "./httpRead";

export type PreflightResult = {
  ok: boolean;
  readTime: string;
  readTimeAccepted: boolean;
  billedReads: number;
  restOperations: number;
  collectionCount: number;
  estimatedReads: number;
  rulesAccessible: boolean;
  rulesChecksum: string | null;
  rulesChars: number;
  indexesAccessible: boolean;
  indexesChecksum: string | null;
  indexCount: number;
  authExportAccessible: boolean;
  authSampleCount: number;
  passwordHashFieldPresent: boolean;
  hashConfigAccessible: boolean;
  hashConfigAlgorithm: string | null;
  hashSecretsPresent: boolean;
  readOnlyRequestsOnly: true;
};

export function estimatedPreflightReads(): number {
  return 2;
}

async function probeAuthExport(opts: {
  projectId: string;
  accessToken: string;
}): Promise<{
  accessible: boolean;
  sampleCount: number;
  passwordHashFieldPresent: boolean;
}> {
  const url = `https://identitytoolkit.googleapis.com/v1/projects/${opts.projectId}/accounts:batchGet?maxResults=1`;
  assertReadOnlyHttpMethod("GET", url);
  try {
    const json = await readOnlyGetJson({ url, accessToken: opts.accessToken });
    const users = Array.isArray(json.users) ? json.users : [];
    return {
      accessible: true,
      sampleCount: users.length,
      passwordHashFieldPresent: users.some((user: { passwordHash?: string }) => Boolean(user.passwordHash)),
    };
  } catch {
    return { accessible: false, sampleCount: 0, passwordHashFieldPresent: false };
  }
}

async function probeHashConfig(opts: {
  projectId: string;
  accessToken: string;
}): Promise<{
  accessible: boolean;
  algorithm: string | null;
  secretsPresent: boolean;
}> {
  const url = `https://identitytoolkit.googleapis.com/admin/v2/projects/${opts.projectId}/config`;
  try {
    const json = await readOnlyGetJson({ url, accessToken: opts.accessToken });
    const hash = json?.signIn?.hashConfig || {};
    return {
      accessible: Boolean(hash.algorithm),
      algorithm: hash.algorithm ? String(hash.algorithm) : null,
      secretsPresent: Boolean(hash.signerKey),
    };
  } catch {
    return { accessible: false, algorithm: null, secretsPresent: false };
  }
}

export async function runReadTimePreflight(opts: {
  projectId: string;
  firestoreHost?: string;
  maxBilledReads?: number;
  timeoutMs?: number;
  credentialsPath?: string;
  impersonateServiceAccount?: string;
  accessToken?: string;
  allowProduction?: string;
}): Promise<PreflightResult> {
  assertPreflightTarget({
    projectId: opts.projectId,
    emulatorHost: opts.firestoreHost,
    allowProduction: opts.allowProduction ?? process.env.BACKUP_EXECUTE_PREFLIGHT,
  });

  const maxBilledReads = opts.maxBilledReads ?? PREFLIGHT_MAX_BILLED_READS;
  if (maxBilledReads > PREFLIGHT_MAX_BILLED_READS) {
    throw new Error(`Preflight billed-read budget cannot exceed ${PREFLIGHT_MAX_BILLED_READS}.`);
  }
  if (estimatedPreflightReads() > PREFLIGHT_MAX_BILLED_READS) {
    throw new Error("Preflight estimate exceeds the billed-read budget.");
  }

  const budget = new BackupBudget(maxBilledReads, opts.timeoutMs ?? 60_000);
  const readTime = encodeReadTime();
  const accessToken = await resolveAccessToken({
    emulator: false,
    credentialsPath: opts.credentialsPath,
    impersonateServiceAccount: opts.impersonateServiceAccount,
    accessToken: opts.accessToken,
  });

  const client = new ReadOnlyFirestoreRestClient({
    projectId: opts.projectId,
    accessToken,
    readTime,
    budget,
    allowEmulatorReadTimeFallback: false,
  });

  let readTimeAccepted = false;
  let collectionCount = 0;
  try {
    const collectionIds = await client.listCollectionIds(null, { maxPages: 1 });
    collectionCount = collectionIds.length;
    if (collectionIds.length > 0) {
      await client.listDocuments(collectionIds[0], { pageSize: 1, maxPages: 1 });
    }
    readTimeAccepted = !client.emulatorReadTimeUnsupported;
  } catch {
    readTimeAccepted = false;
  }

  let rulesAccessible = false;
  let rulesChecksum: string | null = null;
  let rulesChars = 0;
  try {
    const rules = await exportLiveRules({
      projectId: opts.projectId,
      accessToken,
    });
    rulesAccessible = true;
    rulesChecksum = rules.checksum;
    rulesChars = rules.rulesText.length;
  } catch {
    rulesAccessible = false;
  }

  let indexesAccessible = false;
  let indexesChecksum: string | null = null;
  let indexCount = 0;
  try {
    const indexes = await exportLiveIndexes({
      projectId: opts.projectId,
      accessToken,
    });
    indexesAccessible = indexes.source === "live-api";
    indexesChecksum = indexes.checksum;
    indexCount = (JSON.parse(indexes.indexesJson).indexes || []).length;
  } catch {
    indexesAccessible = false;
  }

  const authExport = await probeAuthExport({
    projectId: opts.projectId,
    accessToken,
  });
  const hashConfig = await probeHashConfig({
    projectId: opts.projectId,
    accessToken,
  });

  const ok =
    readTimeAccepted &&
    rulesAccessible &&
    indexesAccessible &&
    authExport.accessible &&
    hashConfig.accessible &&
    hashConfig.secretsPresent &&
    budget.billedReads <= maxBilledReads;

  return {
    ok,
    readTime,
    readTimeAccepted,
    billedReads: budget.billedReads,
    restOperations: budget.restOperations,
    collectionCount,
    estimatedReads: estimatedPreflightReads(),
    rulesAccessible,
    rulesChecksum,
    rulesChars,
    indexesAccessible,
    indexesChecksum,
    indexCount,
    authExportAccessible: authExport.accessible,
    authSampleCount: authExport.sampleCount,
    passwordHashFieldPresent: authExport.passwordHashFieldPresent,
    hashConfigAccessible: hashConfig.accessible,
    hashConfigAlgorithm: hashConfig.algorithm,
    hashSecretsPresent: hashConfig.secretsPresent,
    readOnlyRequestsOnly: true,
  };
}

export { PREFLIGHT_APPROVAL_FLAG, PREFLIGHT_MAX_BILLED_READS };
