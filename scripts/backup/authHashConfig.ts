import { sha256Hex } from "./crypto";
import { readOnlyGetJson } from "./httpRead";

export type AuthHashConfig = {
  algorithm: string;
  signerKey?: string;
  saltSeparator?: string;
  rounds?: number;
  memoryCost?: number;
  source: "live-api" | "emulator";
};

export type AuthHashConfigSummary = {
  algorithm: string;
  source: "live-api" | "emulator";
  checksum: string;
  present: boolean;
};

export async function exportAuthHashConfig(opts: {
  projectId: string;
  accessToken: string;
  authHost?: string;
}): Promise<AuthHashConfig> {
  if (opts.authHost) {
    const json = await readOnlyGetJson({
      url: `http://${opts.authHost}/emulator/v1/projects/${opts.projectId}/config`,
      accessToken: opts.accessToken,
    });
    const hash = json?.signIn?.hashConfig || {};
    return {
      algorithm: String(hash.algorithm || "EMULATOR"),
      signerKey: hash.signerKey,
      saltSeparator: hash.saltSeparator,
      rounds: hash.rounds,
      memoryCost: hash.memoryCost,
      source: "emulator",
    };
  }

  const json = await readOnlyGetJson({
    url: `https://identitytoolkit.googleapis.com/admin/v2/projects/${opts.projectId}/config`,
    accessToken: opts.accessToken,
  });
  const hash = json?.signIn?.hashConfig;
  if (!hash?.algorithm) {
    throw new Error("Auth hash configuration was not returned.");
  }
  if (!hash.signerKey) {
    throw new Error("Auth hash configuration is missing required secret fields.");
  }
  return {
    algorithm: String(hash.algorithm),
    signerKey: hash.signerKey,
    saltSeparator: hash.saltSeparator,
    rounds: hash.rounds,
    memoryCost: hash.memoryCost,
    source: "live-api",
  };
}

export function summarizeHashConfig(config: AuthHashConfig): AuthHashConfigSummary {
  const canonical = JSON.stringify({
    algorithm: config.algorithm,
    signerKey: config.signerKey || null,
    saltSeparator: config.saltSeparator || null,
    rounds: config.rounds ?? null,
    memoryCost: config.memoryCost ?? null,
    source: config.source,
  });
  return {
    algorithm: config.algorithm,
    source: config.source,
    checksum: sha256Hex(canonical),
    present: Boolean(config.algorithm),
  };
}

export function assertHashConfigConsistent(before: AuthHashConfig, after: AuthHashConfig): void {
  if (summarizeHashConfig(before).checksum !== summarizeHashConfig(after).checksum) {
    throw new Error("Auth hash configuration changed during backup.");
  }
}
