import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

async function updateAllSeasonCaches(
  db: FirebaseFirestore.Firestore,
  writeSource: () => Promise<void>
) {
  const seasons = await db.collection("seasons").get();
  if (seasons.empty) {
    await writeSource();
    return;
  }
  const [first, ...rest] = seasons.docs;
  await writeThenUpdateCache(
    db,
    { type: "profile", seasonId: first.id, reason: "roster-change" },
    writeSource
  );
  for (const season of rest) {
    await writeThenUpdateCache(
      db,
      { type: "profile", seasonId: season.id, reason: "roster-change" },
      async () => undefined
    );
  }
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const uid = String(body?.uid || "").trim();
    const patch = body?.patch && typeof body.patch === "object" ? body.patch : null;
    if (!uid || !patch) {
      return NextResponse.json({ error: "uid and patch are required." }, { status: 400 });
    }
    const allowed: Record<string, unknown> = {};
    if (typeof patch.hidden === "boolean") allowed.hidden = patch.hidden;
    if (patch.role === "admin" || patch.role === "player") allowed.role = patch.role;
    if (typeof patch.displayName === "string") allowed.displayName = patch.displayName;
    if (!Object.keys(allowed).length) {
      return NextResponse.json({ error: "No supported roster fields were provided." }, { status: 400 });
    }

    const db = adminDb();
    await updateAllSeasonCaches(db, async () => {
      await db.collection("profiles").doc(uid).update(allowed);
    });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not update roster." },
      { status: error?.status || 500 }
    );
  }
}
