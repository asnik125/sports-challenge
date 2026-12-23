import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireUser } from "@/lib/requireUser";
import { assertPickWriteAllowed } from "@/lib/pickWriteGuard";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const gameId = String(body?.gameId || "").trim();
    const selectedTeamId = String(body?.selectedTeamId || "").trim();
    const userId = String(body?.userId || user.uid).trim();
    if (!gameId || !selectedTeamId) {
      return NextResponse.json({ error: "gameId and selectedTeamId are required." }, { status: 400 });
    }

    const db = adminDb();
    const gameSnap = await db.collection("games").doc(gameId).get();
    const game = gameSnap.exists ? ({ id: gameSnap.id, ...gameSnap.data() } as any) : null;
    const seasonSnap = game?.seasonId ? await db.collection("seasons").doc(game.seasonId).get() : null;
    const roundSnap = game?.roundId ? await db.collection("rounds").doc(game.roundId).get() : null;
    assertPickWriteAllowed({
      uid: user.uid,
      userId,
      game,
      season: seasonSnap?.exists ? seasonSnap.data() || null : null,
      round: roundSnap?.exists ? roundSnap.data() || null : null,
    });

    const pickId = `${user.uid}_${gameId}`;
    const existing = await db.collection("picks").doc(pickId).get();
    const isNewPick = !existing.exists;
    const tally = await writeThenUpdateCache(
      db,
      {
        type: "pick",
        seasonId: game.seasonId,
        roundId: game.roundId,
        userId: user.uid,
        gameId,
        isNewPick,
        reason: isNewPick ? "pick-create" : "pick-update",
      },
      async () => {
        await db.collection("picks").doc(pickId).set(
          {
            userId: user.uid,
            gameId,
            roundId: game.roundId,
            seasonId: game.seasonId,
            selectedTeamId,
            updatedAt: FieldValue.serverTimestamp(),
            createdAt: existing.exists ? existing.data()?.createdAt || FieldValue.serverTimestamp() : FieldValue.serverTimestamp(),
          },
          { merge: true }
        );
      }
    );

    return NextResponse.json({ ok: true, isNewPick, cache: tally });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not save this pick.", code: error?.code },
      { status: error?.status || 500 }
    );
  }
}
