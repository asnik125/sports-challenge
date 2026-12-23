import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";
import { requireAdmin } from "@/lib/requireAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

type Action = "delete";

export async function POST(
  request: Request,
  context: { params: Promise<{ uid: string }> }
) {
  try {
    const requester = await requireAdmin(request);
    const { uid } = await context.params;
    const body = await request.json();
    const action = String(body?.action || "") as Action;

    if (action !== "delete") {
      return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
    }
    if (!uid) {
      return NextResponse.json({ error: "Player id is required." }, { status: 400 });
    }
    if (uid === requester.uid) {
      return NextResponse.json({ error: "You cannot delete your own account here." }, { status: 400 });
    }

    const targetRef = adminDb().collection("profiles").doc(uid);
    const target = await targetRef.get();
    if (!target.exists) {
      return NextResponse.json({ error: "Player profile not found." }, { status: 404 });
    }
    if (target.data()?.role === "admin") {
      return NextResponse.json(
        { error: "Remove Admin access before deleting this player." },
        { status: 400 }
      );
    }

    await adminAuth().deleteUser(uid);
    const seasons = await adminDb().collection("seasons").get();
    const removeProfile = async () => {
      await targetRef.delete();
    };
    if (seasons.empty) {
      await removeProfile();
    } else {
      const [first, ...rest] = seasons.docs;
      await writeThenUpdateCache(
        adminDb(),
        { type: "profile", seasonId: first.id, reason: "admin-player-delete" },
        removeProfile
      );
      for (const season of rest) {
        await writeThenUpdateCache(
          adminDb(),
          { type: "profile", seasonId: season.id, reason: "admin-player-delete" },
          async () => undefined
        );
      }
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error("Admin player operation failed:", error);
    return NextResponse.json(
      { error: error?.message || "Player operation failed." },
      { status: error?.status || 500 }
    );
  }
}
