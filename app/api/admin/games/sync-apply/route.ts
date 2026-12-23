import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import {
  revalidateApplyCandidate,
  type LocalGameForSync,
} from "@/lib/nflResultSync";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const candidates = Array.isArray(body?.candidates) ? body.candidates : [];
    const db = adminDb();
    let applied = 0;
    let skippedFinal = 0;
    let skippedOther = 0;
    const touched = new Map<string, { seasonId: string; roundId: string }>();

    for (const row of candidates) {
      const gameId = String(row?.localGameId || "");
      if (!gameId) {
        skippedOther++;
        continue;
      }
      const liveSnap = await db.collection("games").doc(gameId).get();
      if (!liveSnap.exists) {
        skippedOther++;
        continue;
      }
      const data = liveSnap.data() as any;
      const liveLocal: LocalGameForSync = {
        id: liveSnap.id,
        status: data.status,
        awayScore: data.awayScore ?? null,
        homeScore: data.homeScore ?? null,
        sourceEventId: data.sourceEventId ?? null,
        startTimeMs: data.startTime?.toMillis?.() ?? 0,
      };
      const gate = revalidateApplyCandidate(liveLocal, row, Date.now());
      if (!gate.ok) {
        if (gate.reason === "became_final") skippedFinal++;
        else skippedOther++;
        continue;
      }

      await writeThenUpdateCache(
        db,
        {
          type: "week",
          seasonId: String(data.seasonId),
          roundId: String(data.roundId),
          reason: "nfl-sync",
        },
        async () => {
          await liveSnap.ref.update({
            awayScore: gate.awayScore,
            homeScore: gate.homeScore,
            status: "final",
            finalizedAt: FieldValue.serverTimestamp(),
          });
        }
      );
      touched.set(String(data.roundId), { seasonId: String(data.seasonId), roundId: String(data.roundId) });
      applied++;
    }

    return NextResponse.json({ ok: true, applied, skippedFinal, skippedOther, weeks: [...touched.values()] });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not apply NFL results." },
      { status: error?.status || 500 }
    );
  }
}
