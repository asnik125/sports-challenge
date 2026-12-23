import { readFile } from "node:fs/promises";
import path from "node:path";
import { sha256Hex } from "./crypto";
import { readOnlyGetJson } from "./httpRead";

export type RulesExport = {
  source: "live-api" | "emulator-live";
  rulesText: string;
  checksum: string;
};

export type IndexesExport = {
  source: "live-api" | "emulator-config-fallback";
  indexesJson: string;
  liveIndexesJson?: string;
  checksum: string;
};

function firestoreAdminBase(projectId: string, firestoreHost?: string): string {
  if (firestoreHost) {
    return `http://${firestoreHost}/v1/projects/${projectId}/databases/(default)`;
  }
  return `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)`;
}

export async function exportLiveRules(opts: {
  projectId: string;
  accessToken: string;
  firestoreHost?: string;
}): Promise<RulesExport> {
  if (opts.firestoreHost) {
    const json = await readOnlyGetJson({
      url: `http://${opts.firestoreHost}/emulator/v1/projects/${opts.projectId}:securityRules`,
      accessToken: opts.accessToken,
    });
    const content = json?.rules?.files?.[0]?.content;
    if (typeof content !== "string" || !content.trim()) {
      throw new Error("Emulator security rules export returned no rules text.");
    }
    return { source: "emulator-live", rulesText: content, checksum: sha256Hex(content) };
  }

  const release = await readOnlyGetJson({
    url: `https://firebaserules.googleapis.com/v1/projects/${opts.projectId}/releases/cloud.firestore`,
    accessToken: opts.accessToken,
  });
  const rulesetName = String(release.rulesetName || "");
  if (!rulesetName) throw new Error("Live Firestore rules release was not found.");
  const ruleset = await readOnlyGetJson({
    url: `https://firebaserules.googleapis.com/v1/${rulesetName}`,
    accessToken: opts.accessToken,
  });
  const content = ruleset?.source?.files?.[0]?.content;
  if (typeof content !== "string" || !content.trim()) {
    throw new Error("Live Firestore ruleset contained no rules text.");
  }
  return { source: "live-api", rulesText: content, checksum: sha256Hex(content) };
}

function collectionGroupFromIndexName(name: string): string {
  const match = name.match(/collectionGroups\/([^/]+)/);
  return match?.[1] || "";
}

function toIndexesFile(indexes: any[]): string {
  const mapped = indexes
    .map(index => {
      const collectionGroup =
        index.collectionGroup || collectionGroupFromIndexName(String(index.name || ""));
      const fields = (index.fields || [])
        .filter((field: any) => field.fieldPath && field.fieldPath !== "__name__")
        .map((field: any) => {
          if (field.arrayConfig) {
            return { fieldPath: field.fieldPath, arrayConfig: field.arrayConfig };
          }
          return { fieldPath: field.fieldPath, order: field.order || "ASCENDING" };
        });
      return {
        collectionGroup,
        queryScope: index.queryScope || "COLLECTION",
        fields,
      };
    })
    .filter(index => index.collectionGroup && index.fields.length > 0);

  return JSON.stringify({ indexes: mapped, fieldOverrides: [] }, null, 2);
}

export async function exportLiveIndexes(opts: {
  projectId: string;
  accessToken: string;
  firestoreHost?: string;
  emulatorIndexesPath?: string;
}): Promise<IndexesExport> {
  const url = `${firestoreAdminBase(opts.projectId, opts.firestoreHost)}/collectionGroups/-/indexes`;
  try {
    const indexes: any[] = [];
    let pageToken = "";
    do {
      const pageUrl = pageToken ? `${url}?pageToken=${encodeURIComponent(pageToken)}` : url;
      const json = await readOnlyGetJson({ url: pageUrl, accessToken: opts.accessToken });
      indexes.push(...(json.indexes || []));
      pageToken = json.nextPageToken || "";
    } while (pageToken);

    const indexesJson = toIndexesFile(indexes);
    return {
      source: "live-api",
      indexesJson,
      liveIndexesJson: JSON.stringify({ indexes }, null, 2),
      checksum: sha256Hex(indexesJson),
    };
  } catch (error) {
    if (!opts.firestoreHost) throw error;
    const fallbackPath =
      opts.emulatorIndexesPath || path.join(process.cwd(), "firestore.indexes.json");
    const indexesJson = await readFile(fallbackPath, "utf8");
    JSON.parse(indexesJson);
    return {
      source: "emulator-config-fallback",
      indexesJson,
      checksum: sha256Hex(indexesJson),
    };
  }
}

export async function fetchEmulatorLiveRules(opts: {
  projectId: string;
  firestoreHost: string;
}): Promise<string> {
  const exported = await exportLiveRules({
    projectId: opts.projectId,
    accessToken: "owner",
    firestoreHost: opts.firestoreHost,
  });
  return exported.rulesText;
}
