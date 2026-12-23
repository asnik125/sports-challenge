import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { publishRecapDraft, WEEKLY_RECAPS_COLLECTION } from "@/lib/weeklyRecapPersist";
import { refreshStandingsCacheSession } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

/**
 * Publish the Admin's current (possibly manually edited) draft.
 * Body: { roundId, draftText } — draftText is required and becomes publishedText.
 * Does not call OpenAI. Empty/whitespace drafts are rejected.
 */
export async function POST(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const roundId = String(body?.roundId || "").trim();
    const draftText = typeof body?.draftText === "string" ? body.draftText : "";

    if (!roundId) {
      return NextResponse.json({ error: "roundId is required." }, { status: 400 });
    }

    const db = adminDb();
    const result = await publishRecapDraft(db, {
      roundId,
      draftText,
      publishedBy: admin.uid,
    });
    const roundSnap = await db.collection("rounds").doc(roundId).get();
    const seasonId = String(roundSnap.data()?.seasonId || "");
    if (seasonId) await refreshStandingsCacheSession(db, seasonId);

    return NextResponse.json({
      ok: true,
      roundId,
      status: "published",
      publishedText: result.publishedText,
      publishedTone: result.publishedTone,
      writeCollection: WEEKLY_RECAPS_COLLECTION,
    });
  } catch (error: any) {
    console.error("Weekly recap publish failed:", error);
    return NextResponse.json(
      { error: error?.message || "Weekly recap publish failed." },
      { status: error?.status || 500 }
    );
  }
}
