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

    const snap = await adminDb().collection("picks").where("roundId", "==", roundId).get();
    // Pass only userId into the aggregator so selection fields never enter the payload path.
    const pickUserIds = snap.docs.map(doc => ({ userId: doc.data()?.userId }));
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
