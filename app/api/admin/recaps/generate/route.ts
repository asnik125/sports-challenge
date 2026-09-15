import type { Firestore } from "firebase-admin/firestore";
import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { seasonNowMs } from "@/lib/testClock";
import {
  assertRecapGenerationAllowed,
  buildWeeklyRecapFacts,
  isVisibleRecapProfile,
  type RecapGame,
  type RecapPick,
  type RecapProfile,
  type RecapRound,
} from "@/lib/weeklyRecapFacts";
import { generateWeeklyRecapText } from "@/lib/weeklyRecapOpenAI";
import { persistRecapDraft, WEEKLY_RECAPS_COLLECTION } from "@/lib/weeklyRecapPersist";
import { parseRecapTone } from "@/lib/weeklyRecapTone";

export const runtime = "nodejs";

export { WEEKLY_RECAPS_COLLECTION };

async function loadPicksForGames(db: Firestore, games: RecapGame[]): Promise<RecapPick[]> {
  const gameIds = games.map(g => g.id);
  const pickDocs: RecapPick[] = [];

  for (let i = 0; i < gameIds.length; i += 30) {
    const chunk = gameIds.slice(i, i + 30);
    if (!chunk.length) continue;
    const snap = await db.collection("picks").where("gameId", "in", chunk).get();
    snap.docs.forEach(doc => {
      const data = doc.data();
      pickDocs.push({
        userId: String(data.userId),
        gameId: String(data.gameId),
        selectedTeamId: String(data.selectedTeamId),
      });
    });
  }

  return pickDocs;
}

export async function POST(request: Request) {
  try {
    const admin = await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const roundId = String(body?.roundId || "").trim();
    const tone = parseRecapTone(body?.tone);

    if (!roundId) {
      return NextResponse.json({ error: "roundId is required." }, { status: 400 });
    }
    if (!tone) {
      return NextResponse.json(
        { error: "tone must be one of: serious, balanced, playful, savage." },
        { status: 400 }
      );
    }

    const db = adminDb();
    const roundSnap = await db.collection("rounds").doc(roundId).get();
    if (!roundSnap.exists) {
      return NextResponse.json({ error: "Round not found." }, { status: 404 });
    }

    const round = { id: roundSnap.id, ...roundSnap.data() } as RecapRound;
    const seasonSnap = await db.collection("seasons").doc(round.seasonId).get();
    if (!seasonSnap.exists) {
      return NextResponse.json({ error: "Season not found." }, { status: 404 });
    }
    const season = { id: seasonSnap.id, ...seasonSnap.data() };

    const weekGamesSnap = await db.collection("games").where("roundId", "==", roundId).get();
    const weekGames = weekGamesSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    })) as RecapGame[];

    const gate = assertRecapGenerationAllowed(round, weekGames, season);
    if (!gate.ok) {
      return NextResponse.json({ error: gate.reason, gate }, { status: 400 });
    }

    const [allSeasonGamesSnap, roundsSnap, profilesSnap] = await Promise.all([
      db.collection("games").where("seasonId", "==", round.seasonId).get(),
      db.collection("rounds").where("seasonId", "==", round.seasonId).get(),
      db.collection("profiles").get(),
    ]);

    const games = allSeasonGamesSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    })) as RecapGame[];

    const picks = await loadPicksForGames(db, games);

    const seasonRounds = roundsSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data(),
    })) as RecapRound[];

    const profiles = profilesSnap.docs
      .map(doc => {
        const data = doc.data();
        return {
          id: doc.id,
          displayName: String(data.displayName || ""),
          hidden: data.hidden === true,
          deleted: data.deleted === true,
        } as RecapProfile;
      })
      .filter(isVisibleRecapProfile);

    const facts = buildWeeklyRecapFacts({
      round,
      season,
      seasonRounds,
      profiles,
      games,
      picks,
      effectiveNow: seasonNowMs(season),
    });

    let generated: { text: string; model: string };
    try {
      generated = await generateWeeklyRecapText({ facts, tone });
    } catch (error: any) {
      // Do not write/replace draft on OpenAI failure.
      return NextResponse.json(
        { error: error?.message || "OpenAI request failed." },
        { status: error?.status || 502 }
      );
    }

    const saved = await persistRecapDraft(db, {
      roundId,
      seasonId: round.seasonId,
      weekNumber: Number(round.number) || facts.weekNumber,
      draftText: generated.text,
      facts,
      tone,
      model: generated.model,
      generatedBy: admin.uid,
    });

    return NextResponse.json({
      ok: true,
      roundId,
      tone,
      model: generated.model,
      draftText: generated.text,
      status: saved.status,
      publishedText: saved.publishedText,
      factsSnapshot: facts,
      writeCollection: WEEKLY_RECAPS_COLLECTION,
    });
  } catch (error: any) {
    console.error("Weekly recap generate failed:", error);
    return NextResponse.json(
      { error: error?.message || "Weekly recap generation failed." },
      { status: error?.status || 500 }
    );
  }
}
