/**
 * Synthetic backup-source data. Uses emulator REST writes only.
 * Does not print emails, password hashes, or field values.
 */
import { BACKUP_SOURCE_PROJECT_ID } from "./constants";

const PROJECT = BACKUP_SOURCE_PROJECT_ID;

type Json = Record<string, unknown>;

async function patchDoc(host: string, docPath: string, fields: Json): Promise<void> {
  const response = await fetch(
    `http://${host}/v1/projects/${PROJECT}/databases/(default)/documents/${docPath}`,
    {
      method: "PATCH",
      headers: {
        Authorization: "Bearer owner",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ fields }),
    }
  );
  if (!response.ok) {
    throw new Error(`Could not seed document path ${docPath.split("/")[0]}`);
  }
}

async function createAuthUsers(authHost: string): Promise<void> {
  process.env.FIREBASE_AUTH_EMULATOR_HOST = authHost;
  const { getApps, initializeApp } = await import("firebase-admin/app");
  const { getAuth } = await import("firebase-admin/auth");
  const app =
    getApps().find(existing => existing.name === "backup-src") ||
    initializeApp({ projectId: PROJECT }, "backup-src");
  const auth = getAuth(app);
  for (const uid of ["backup-user-1", "backup-user-2"]) {
    try {
      await auth.deleteUser(uid);
    } catch {
      // User may not exist yet.
    }
    await auth.createUser({
      uid,
      email: `${uid}@qa.local`,
      password: "backup-src-password",
      displayName: uid,
    });
  }
}

export async function seedBackupSource(opts: {
  firestoreHost: string;
  authHost: string;
}): Promise<{ documentWrites: number; authUsers: number }> {
  const host = opts.firestoreHost;

  await createAuthUsers(opts.authHost);

  await patchDoc(host, "profiles/backup-user-1", {
    displayName: { stringValue: "Backup Player" },
    role: { stringValue: "player" },
  });
  await patchDoc(host, "settings/app", {
    testToolsEnabled: { booleanValue: false },
    nested: {
      mapValue: {
        fields: {
          count: { integerValue: "7" },
          ratio: { doubleValue: 1.5 },
          flag: { booleanValue: true },
          empty: { nullValue: null },
        },
      },
    },
    tags: {
      arrayValue: {
        values: [{ stringValue: "alpha" }, { integerValue: "2" }],
      },
    },
    kickoff: { timestampValue: "2026-12-20T18:00:00.000Z" },
    location: {
      geoPointValue: { latitude: 49.28, longitude: -123.12 },
    },
    blob: { bytesValue: Buffer.from("qa-bytes").toString("base64") },
    seasonRef: {
      referenceValue: `projects/${PROJECT}/databases/(default)/documents/seasons/live-2026`,
    },
  });
  await patchDoc(host, "seasons/live-2026", {
    year: { integerValue: "2026" },
    mode: { stringValue: "live" },
  });
  await patchDoc(host, "weeklyRecaps/week-15", {
    status: { stringValue: "published" },
    publishedText: { stringValue: "Synthetic published recap" },
    draftText: { stringValue: "Synthetic draft recap" },
  });

  // Nested subcollection under an existing parent.
  await patchDoc(host, "profiles/backup-user-1/notes/n1", {
    body: { stringValue: "nested-note" },
  });

  // Nested subcollection under a missing parent document.
  await patchDoc(host, "ghostParents/missing-parent/children/c1", {
    label: { stringValue: "orphan-child" },
  });

  return { documentWrites: 7, authUsers: 2 };
}

async function main() {
  const firestoreHost = process.env.FIRESTORE_EMULATOR_HOST;
  const authHost = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  if (!firestoreHost || !authHost) {
    throw new Error("Backup source seed requires emulator hosts.");
  }
  const result = await seedBackupSource({ firestoreHost, authHost });
  console.log(JSON.stringify({ ok: true, ...result }));
}

const invokedDirectly = process.argv[1]?.includes("seedBackupSource");
if (invokedDirectly) {
  main().catch(error => {
    console.error(error instanceof Error ? error.message : "seed failed");
    process.exit(1);
  });
}
