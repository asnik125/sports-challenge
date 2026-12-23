import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireUser } from "@/lib/requireUser";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const user = await requireUser(request);
    const body = await request.json().catch(() => ({}));
    const displayName = String(body?.displayName || "").trim();
    const email = String(body?.email || user.email || "").trim();
    const created = body?.created === true;
    if (!displayName && !created) {
      return NextResponse.json({ error: "displayName is required." }, { status: 400 });
    }

    const db = adminDb();
    const profileRef = db.collection("profiles").doc(user.uid);
    const seasons = await db.collection("seasons").get();
    const writeSource = async () => {
      if (created) {
        const existing = await profileRef.get();
        if (!existing.exists) {
          await profileRef.set({
            displayName: displayName || user.name || email.split("@")[0] || "Player",
            email,
            role: "player",
            hidden: false,
            reminderTuesday: true,
            reminderThursday: true,
            reminderEmailEnabled: true,
            rulesShown: false,
          });
        }
        return;
      }
      await profileRef.set({ displayName }, { merge: true });
    };
    if (seasons.empty) {
      await writeSource();
    } else {
      const [first, ...rest] = seasons.docs;
      await writeThenUpdateCache(
        db,
        { type: "profile", seasonId: first.id, reason: created ? "profile-create" : "profile-rename" },
        writeSource
      );
      for (const season of rest) {
        await writeThenUpdateCache(
          db,
          { type: "profile", seasonId: season.id, reason: created ? "profile-create" : "profile-rename" },
          async () => undefined
        );
      }
    }
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not update profile." },
      { status: error?.status || 500 }
    );
  }
}
