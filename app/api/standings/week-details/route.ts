import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireUser } from "@/lib/requireUser";
import { ensureSeasonStandingsCache } from "@/lib/standingsWeeklyCacheStore";
import { serializeStandingsGame } from "@/lib/standingsCacheSession";

export const runtime = "nodejs";

export async function GET(request: Request) {
  try {
    await requireUser(request);
    const url = new URL(request.url);
    const roundId = url.searchParams.get("roundId")?.trim() || "";
    const playerId = url.searchParams.get("playerId")?.trim() || "";
    if (!roundId || !playerId) {
      return NextResponse.json({ error: "roundId and playerId are required." }, { status: 400 });
    }

    const db = adminDb();
    const roundSnap = await db.collection("rounds").doc(roundId).get();
    if (!roundSnap.exists) {
      return NextResponse.json({ error: "Round not found." }, { status: 404 });
    }
    const seasonId = String(roundSnap.data()?.seasonId || "");
    const ensured = await ensureSeasonStandingsCache(db, seasonId);
    const week = ensured.weeks.find(item => item.roundId === roundId);
    if (!week?.weekCompleted) {
      return NextResponse.json(
        { error: "Player picks are unavailable while this week is active.", picks: [] },
        { status: 403 }
      );
    }

    const picksSnap = await db.collection("picks")
      .where("userId", "==", playerId)
      .where("roundId", "==", roundId)
      .get();
    const picks = picksSnap.docs.map(doc => {
      const pick = doc.data();
      return {
        userId: pick.userId,
        gameId: pick.gameId,
        selectedTeamId: pick.selectedTeamId,
      };
    });

    const games = (week.games || []).map(game => serializeStandingsGame(game as any));
    return NextResponse.json({ picks, games, weekCompleted: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not load week details." },
      { status: error?.status || 500 }
    );
  }
}
