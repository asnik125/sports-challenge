import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const roundId = String(body?.roundId || "").trim();
    const patch = body?.patch && typeof body.patch === "object" ? body.patch : null;
    if (!roundId || !patch) {
      return NextResponse.json({ error: "roundId and patch are required." }, { status: 400 });
    }

    const db = adminDb();
    const roundSnap = await db.collection("rounds").doc(roundId).get();
    if (!roundSnap.exists) {
      return NextResponse.json({ error: "Round not found." }, { status: 404 });
    }
    const seasonId = String(roundSnap.data()?.seasonId || "");
    const allowed: Record<string, unknown> = {};
    if (typeof patch.published === "boolean") allowed.published = patch.published;
    if (patch.testOpenAtMs != null) {
      const { Timestamp } = await import("firebase-admin/firestore");
      allowed.testOpenAt = Timestamp.fromMillis(Number(patch.testOpenAtMs));
    }
    if (patch.published === false && patch.testOpenAtMs == null && Object.keys(allowed).length === 1) {
      // keep published-only updates
    }
    if (!Object.keys(allowed).length) {
      return NextResponse.json({ error: "No supported round fields were provided." }, { status: 400 });
    }

    const tally = await writeThenUpdateCache(
      db,
      { type: "week", seasonId, roundId, reason: "round-publish" },
      async () => {
        await db.collection("rounds").doc(roundId).update(allowed);
      }
    );
    return NextResponse.json({ ok: true, cache: tally });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not update round." },
      { status: error?.status || 500 }
    );
  }
}
