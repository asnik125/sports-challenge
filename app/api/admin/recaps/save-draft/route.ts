import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { saveEditedRecapDraft, WEEKLY_RECAPS_COLLECTION } from "@/lib/weeklyRecapPersist";

export const runtime = "nodejs";

/**
 * Persist Admin-edited draftText without publishing and without calling OpenAI.
 * Body: { roundId, draftText }
 * Does not alter existing publishedText.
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

    const saved = await saveEditedRecapDraft(adminDb(), {
      roundId,
      draftText,
      updatedBy: admin.uid,
    });

    return NextResponse.json({
      ok: true,
      roundId,
      draftText: saved.draftText,
      publishedText: saved.publishedText,
      writeCollection: WEEKLY_RECAPS_COLLECTION,
    });
  } catch (error: any) {
    console.error("Weekly recap draft save failed:", error);
    return NextResponse.json(
      { error: error?.message || "Weekly recap draft save failed." },
      { status: error?.status || 500 }
    );
  }
}
