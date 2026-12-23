import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    await requireAdmin(request);
    const body = await request.json().catch(() => ({}));
    const year = Number(body?.year);
    const weeks = Number(body?.weeks);
    const testMode = body?.testMode === true;
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      return NextResponse.json({ error: "A valid season year is required." }, { status: 400 });
    }
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 18) {
      return NextResponse.json({ error: "Weeks must be between 1 and 18." }, { status: 400 });
    }

    const db = adminDb();
    const seasonId = `nfl-${year}`;
    await db.collection("leagues").doc("nfl").set(
      { name: "NFL", code: "NFL", sport: "American Football", active: true },
      { merge: true }
    );
    await writeThenUpdateCache(
      db,
      { type: "season", seasonId, reason: "season-setup" },
      async () => {
        await db.collection("seasons").doc(seasonId).set({
          leagueId: "nfl",
          name: `NFL ${year}`,
          year,
          active: true,
          mode: testMode ? "test" : "live",
          ...(testMode ? { testNow: null } : {}),
        }, { merge: true });
        for (let i = 1; i <= weeks; i++) {
          await db.collection("rounds").doc(`${seasonId}-week-${i}`).set({
            leagueId: "nfl",
            seasonId,
            name: `Week ${i}`,
            number: i,
            published: false,
          }, { merge: true });
        }
      }
    );
    return NextResponse.json({ ok: true, seasonId });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not create season." },
      { status: error?.status || 500 }
    );
  }
}
