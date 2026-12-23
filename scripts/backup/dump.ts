import {
  DumpedDocument,
  ReadOnlyFirestoreRestClient,
  toDumpedDocument,
} from "./firestoreRest";

export type FirestoreDump = {
  documents: DumpedDocument[];
  collectionCounts: Record<string, number>;
  missingParentCount: number;
};

export async function dumpFirestoreTree(
  client: ReadOnlyFirestoreRestClient
): Promise<FirestoreDump> {
  const documents: DumpedDocument[] = [];
  const collectionCounts: Record<string, number> = {};
  let missingParentCount = 0;

  async function walk(parentPath: string | null): Promise<void> {
    const collectionIds = await client.listCollectionIds(parentPath);
    for (const collectionId of collectionIds) {
      const collectionPath = parentPath ? `${parentPath}/${collectionId}` : collectionId;
      const listed = await client.listDocuments(collectionPath);
      collectionCounts[collectionPath] = listed.length;
      for (const raw of listed) {
        const dumped = toDumpedDocument(raw);
        documents.push(dumped);
        if (dumped.missing) missingParentCount += 1;
        await walk(dumped.path);
      }
    }
  }

  await walk(null);
  documents.sort((a, b) => a.path.localeCompare(b.path));
  return { documents, collectionCounts, missingParentCount };
}

export function rewriteProjectId(value: unknown, fromProjectId: string, toProjectId: string): unknown {
  if (typeof value === "string") {
    return value.split(`projects/${fromProjectId}/`).join(`projects/${toProjectId}/`);
  }
  if (Array.isArray(value)) {
    return value.map(item => rewriteProjectId(item, fromProjectId, toProjectId));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      out[key] = rewriteProjectId(nested, fromProjectId, toProjectId);
    }
    return out;
  }
  return value;
}
