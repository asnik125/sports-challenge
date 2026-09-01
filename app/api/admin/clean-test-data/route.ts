import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

async function requireAdmin(request: Request) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) {
    throw Object.assign(new Error("Not authenticated."), { status: 401 });
  }

  const decoded = await adminAuth().verifyIdToken(token);

  const profile = await adminDb()
    .collection("profiles")
    .doc(decoded.uid)
    .get();

  if (!profile.exists || profile.data()?.role !== "admin") {
    throw Object.assign(new Error("Admin access required."), { status: 403 });
  }

  return decoded;
}

async function deleteBySeasonId(
  collectionName: string,
  seasonId: string
): Promise<number> {
  const db = adminDb();
  let deleted = 0;

  while (true) {
    const snapshot = await db
      .collection(collectionName)
      .where("seasonId", "==", seasonId)
      .limit(400)
      .get();

    if (snapshot.empty) {
      break;
    }

    const batch = db.batch();

    snapshot.docs.forEach((doc) => {
      batch.delete(doc.ref);
    });

    await batch.commit();
    deleted += snapshot.size;
  }

  return deleted;
}

export async function POST(request: Request) {
  try {
    await requireAdmin(request);

    const body = await request.json();
    const seasonId = String(body?.seasonId || "").trim();

    if (!seasonId) {
      return NextResponse.json(
        { error: "Season id is required." },
        { status: 400 }
      );
    }

    const db = adminDb();
    const seasonRef = db.collection("seasons").doc(seasonId);
    const seasonSnap = await seasonRef.get();

    if (!seasonSnap.exists) {
      return NextResponse.json(
        { error: "Season not found." },
        { status: 404 }
      );
    }

    const season = seasonSnap.data();

    // CRITICAL SAFETY CHECK:
    // Production seasons cannot be deleted by this endpoint.
    if (season?.mode !== "test") {
      return NextResponse.json(
        { error: "Only TEST seasons can be cleaned." },
        { status: 400 }
      );
    }

    const deletedPicks = await deleteBySeasonId("picks", seasonId);
    const deletedGames = await deleteBySeasonId("games", seasonId);
    const deletedRounds = await deleteBySeasonId("rounds", seasonId);

    await seasonRef.delete();

    return NextResponse.json({
      ok: true,
      seasonId,
      deleted: {
        picks: deletedPicks,
        games: deletedGames,
        rounds: deletedRounds,
        seasons: 1,
      },
    });
  } catch (error: any) {
    console.error("Clean TEST data failed:", error);

    return NextResponse.json(
      { error: error?.message || "Clean TEST data failed." },
      { status: error?.status || 500 }
    );
  }
}