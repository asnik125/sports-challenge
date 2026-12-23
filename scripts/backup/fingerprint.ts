import { createHash } from "node:crypto";

export type EmulatorFingerprint = {
  collections: string[];
  documentPaths: string[];
  authUids: string[];
  digest: string;
};

async function getJson(url: string, method = "GET", body?: unknown): Promise<any> {
  const response = await fetch(url, {
    method,
    headers: {
      Authorization: "Bearer owner",
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = await response.json();
  if (!response.ok) {
    throw new Error(`Fingerprint read failed for ${url.split("?")[0]}`);
  }
  return json;
}

export async function fingerprintEmulator(opts: {
  projectId: string;
  firestoreHost: string;
  authHost: string;
}): Promise<EmulatorFingerprint> {
  const root = `http://${opts.firestoreHost}/v1/projects/${opts.projectId}/databases/(default)/documents`;
  const collectionsJson = await getJson(`${root}:listCollectionIds`, "POST", {});
  const collections = [...((collectionsJson.collectionIds as string[]) || [])].sort();
  const documentPaths: string[] = [];

  async function walk(parentPath: string | null): Promise<void> {
    const parentUrl = parentPath ? `${root}/${parentPath}` : root;
    const idsJson = await getJson(`${parentUrl}:listCollectionIds`, "POST", {});
    for (const collectionId of idsJson.collectionIds || []) {
      const collectionPath = parentPath ? `${parentPath}/${collectionId}` : collectionId;
      let pageToken = "";
      do {
        const params = new URLSearchParams({ pageSize: "300", showMissing: "true" });
        if (pageToken) params.set("pageToken", pageToken);
        const listed = await getJson(`${root}/${collectionPath}?${params.toString()}`);
        for (const doc of listed.documents || []) {
          const path = String(doc.name).split("/documents/")[1];
          documentPaths.push(path);
          await walk(path);
        }
        pageToken = listed.nextPageToken || "";
      } while (pageToken);
    }
  }

  await walk(null);
  documentPaths.sort();

  const authJson = await getJson(
    `http://${opts.authHost}/identitytoolkit.googleapis.com/v1/projects/${opts.projectId}/accounts:batchGet?maxResults=1000`
  );
  const authUids = ((authJson.users as Array<{ localId: string }>) || [])
    .map(user => user.localId)
    .sort();

  const digest = createHash("sha256")
    .update(JSON.stringify({ collections, documentPaths, authUids }))
    .digest("hex");

  return { collections, documentPaths, authUids, digest };
}
