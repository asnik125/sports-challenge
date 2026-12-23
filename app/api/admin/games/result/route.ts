import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const gameId = String(body?.gameId || "").trim();
    const awayScore = Number(body?.awayScore);
    const homeScore = Number(body?.homeScore);
    if (!gameId || !Number.isInteger(awayScore) || !Number.isInteger(homeScore) || awayScore < 0 || homeScore < 0) {
      return NextResponse.json({ error: "Valid gameId and scores are required." }, { status: 400 });
    }

    const db = adminDb();
    const gameSnap = await db.collection("games").doc(gameId).get();
    if (!gameSnap.exists) {
      return NextResponse.json({ error: "Game not found." }, { status: 404 });
    }
    const game = gameSnap.data() || {};
    const tally = await writeThenUpdateCache(
      db,
      {
        type: "week",
        seasonId: String(game.seasonId),
        roundId: String(game.roundId),
        reason: "result-correction",
      },
      async () => {
        await db.collection("games").doc(gameId).update({
          awayScore,
          homeScore,
          status: "final",
          finalizedAt: FieldValue.serverTimestamp(),
        });
      }
    );
    return NextResponse.json({ ok: true, cache: tally });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not save result." },
      { status: error?.status || 500 }
    );
  }
}
