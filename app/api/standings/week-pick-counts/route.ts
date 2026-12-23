import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";
import { buildWeekPickCountsPayload } from "@/lib/weekPickCounts";

export const runtime = "nodejs";

/**
 * Signed-in Week standings helper: submitted pick counts for a round.
 * Returns only { counts: { [userId]: number } } — never pick selections.
 * Does not change Firestore rules or client pre-kickoff pick privacy.
 */
export async function GET(request: Request) {
  try {
    const header = request.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    }

    try {
      await adminAuth().verifyIdToken(token);
    } catch {
      return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    }

    const roundId = new URL(request.url).searchParams.get("roundId")?.trim() || "";
    if (!roundId) {
      return NextResponse.json({ error: "roundId is required." }, { status: 400 });
    }

    const roundSnap = await adminDb().collection("rounds").doc(roundId).get();
    if (!roundSnap.exists) {
      return NextResponse.json({ error: "Round not found." }, { status: 404 });
    }
    const seasonId = String(roundSnap.data()?.seasonId || "");
    const { ensureSeasonStandingsCache } = await import("@/lib/standingsWeeklyCacheStore");
    const ensured = await ensureSeasonStandingsCache(adminDb(), seasonId);
    const week = ensured.weeks.find(item => item.roundId === roundId);
    const pickUserIds = Object.entries(week?.players || {}).flatMap(([userId, metrics]) =>
      Array.from({ length: Number(metrics.submittedPicks || 0) }, () => ({ userId }))
    );
    const payload = buildWeekPickCountsPayload(pickUserIds);

    return NextResponse.json(payload);
  } catch (error: any) {
    console.error("Week pick counts failed:", error);
    return NextResponse.json(
      { error: error?.message || "Could not load pick counts." },
      { status: 500 }
    );
  }
}
