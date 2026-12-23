import { NextResponse } from "next/server";
import { Timestamp } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const seasonId = String(body?.seasonId || "").trim();
    const testNowMs = Number(body?.testNowMs);
    if (!seasonId || !Number.isFinite(testNowMs)) {
      return NextResponse.json({ error: "seasonId and testNowMs are required." }, { status: 400 });
    }

    const db = adminDb();
    const seasonSnap = await db.collection("seasons").doc(seasonId).get();
    if (!seasonSnap.exists) {
      return NextResponse.json({ error: "Season not found." }, { status: 404 });
    }
    if (seasonSnap.data()?.mode !== "test") {
      return NextResponse.json({ error: "Test clock applies only to TEST seasons." }, { status: 400 });
    }

    const tally = await writeThenUpdateCache(
      db,
      { type: "season", seasonId, reason: "test-clock" },
      async () => {
        await db.collection("seasons").doc(seasonId).update({
          testNow: Timestamp.fromMillis(testNowMs),
        });
      }
    );
    return NextResponse.json({ ok: true, cache: tally });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not update test clock." },
      { status: error?.status || 500 }
    );
  }
}
