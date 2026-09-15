import { FieldValue, type Firestore } from "firebase-admin/firestore";
import type { WeeklyRecapFacts } from "@/lib/weeklyRecapFacts";
import type { RecapTone } from "@/lib/weeklyRecapTone";

export const WEEKLY_RECAPS_COLLECTION = "weeklyRecaps";

/**
 * Persist a generated draft. Only writes weeklyRecaps/{roundId}.
 * Never touches games, picks, rounds, results, or standings documents.
 * Preserves existing publishedText when regenerating.
 */
export async function persistRecapDraft(
  db: Firestore,
  opts: {
    roundId: string;
    seasonId: string;
    weekNumber: number;
    draftText: string;
    facts: WeeklyRecapFacts;
    tone: RecapTone;
    model: string;
    generatedBy: string;
  }
): Promise<{ status: "draft" | "published"; publishedText: string | null }> {
  const recapRef = db.collection(WEEKLY_RECAPS_COLLECTION).doc(opts.roundId);
  const existing = await recapRef.get();
  const existingData = existing.exists ? existing.data() || {} : {};
  const publishedText =
    typeof existingData.publishedText === "string" ? existingData.publishedText : null;
  const status: "draft" | "published" =
    existingData.status === "published" && publishedText ? "published" : "draft";

  await recapRef.set(
    {
      seasonId: opts.seasonId,
      roundId: opts.roundId,
      weekNumber: opts.weekNumber,
      status,
      draftText: opts.draftText,
      publishedText,
      publishedTone:
        typeof existingData.publishedTone === "string" ? existingData.publishedTone : null,
      factsSnapshot: opts.facts,
      tone: opts.tone,
      model: opts.model,
      generatedAt: FieldValue.serverTimestamp(),
      generatedBy: opts.generatedBy,
      publishedAt: existingData.publishedAt ?? null,
      publishedBy: existingData.publishedBy ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { status, publishedText };
}

/**
 * Save Admin-edited draft text only. Does not call OpenAI.
 * Does not alter existing publishedText.
 */
export async function saveEditedRecapDraft(
  db: Firestore,
  opts: {
    roundId: string;
    draftText: string;
    updatedBy: string;
  }
): Promise<{ publishedText: string | null; draftText: string }> {
  const recapRef = db.collection(WEEKLY_RECAPS_COLLECTION).doc(opts.roundId);
  const existing = await recapRef.get();
  if (!existing.exists) {
    throw Object.assign(new Error("No draft recap found for this week."), { status: 404 });
  }

  const existingData = existing.data() || {};
  const publishedText =
    typeof existingData.publishedText === "string" ? existingData.publishedText : null;

  await recapRef.set(
    {
      draftText: opts.draftText,
      publishedText,
      updatedAt: FieldValue.serverTimestamp(),
      lastEditedBy: opts.updatedBy,
    },
    { merge: true }
  );

  return { publishedText, draftText: opts.draftText };
}

/**
 * Persist the Admin's current draft text, then publish exactly that text.
 * Rejects empty/whitespace-only drafts. Does not call OpenAI.
 * Until this runs, publishedText from prior publishes remains unchanged.
 */
export async function publishRecapDraft(
  db: Firestore,
  opts: {
    roundId: string;
    draftText: string;
    publishedBy: string;
  }
): Promise<{ publishedText: string; publishedTone: string | null }> {
  const trimmed = opts.draftText.trim();
  if (!trimmed) {
    throw Object.assign(
      new Error("Draft recap is empty. Edit or generate a recap before publishing."),
      { status: 400 }
    );
  }

  const recapRef = db.collection(WEEKLY_RECAPS_COLLECTION).doc(opts.roundId);
  const existing = await recapRef.get();
  if (!existing.exists) {
    throw Object.assign(new Error("No draft recap found for this week."), { status: 404 });
  }

  const existingData = existing.data() || {};
  const publishedTone = typeof existingData.tone === "string" ? existingData.tone : null;

  await recapRef.set(
    {
      draftText: trimmed,
      status: "published",
      publishedText: trimmed,
      publishedTone,
      publishedAt: FieldValue.serverTimestamp(),
      publishedBy: opts.publishedBy,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );

  return { publishedText: trimmed, publishedTone };
}
