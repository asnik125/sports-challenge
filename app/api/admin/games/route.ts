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
    const action = String(body?.action || "");
    const db = adminDb();

    if (action === "delete") {
      const gameId = String(body?.gameId || "");
      const snap = await db.collection("games").doc(gameId).get();
      if (!snap.exists) return NextResponse.json({ error: "Game not found." }, { status: 404 });
      const game = snap.data() || {};
      const tally = await writeThenUpdateCache(
        db,
        { type: "week", seasonId: String(game.seasonId), roundId: String(game.roundId), reason: "game-delete" },
        async () => {
          await snap.ref.delete();
        }
      );
      return NextResponse.json({ ok: true, cache: tally });
    }

    const gameId = String(body?.gameId || "").trim();
    const data = body?.game && typeof body.game === "object" ? body.game : null;
    if (!gameId || !data?.seasonId || !data?.roundId) {
      return NextResponse.json({ error: "gameId and game payload are required." }, { status: 400 });
    }

    const payload = {
      ...data,
      startTime: data.startTimeMs != null ? Timestamp.fromMillis(Number(data.startTimeMs)) : data.startTime,
      resultRevealAt:
        data.resultRevealAtMs != null ? Timestamp.fromMillis(Number(data.resultRevealAtMs)) : data.resultRevealAt,
    };
    delete payload.startTimeMs;
    delete payload.resultRevealAtMs;

    const tally = await writeThenUpdateCache(
      db,
      {
        type: "week",
        seasonId: String(data.seasonId),
        roundId: String(data.roundId),
        reason: action === "create" ? "game-create" : "game-edit",
      },
      async () => {
        await db.collection("games").doc(gameId).set(payload, { merge: true });
      }
    );
    return NextResponse.json({ ok: true, cache: tally });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not update game." },
      { status: error?.status || 500 }
    );
  }
}
