import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";
import { writeThenUpdateCache } from "@/lib/standingsWeeklyCacheStore";

export const runtime = "nodejs";

async function requireUser(request: Request) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw Object.assign(new Error("Not authenticated."), { status: 401 });
  return adminAuth().verifyIdToken(token);
}

export async function POST(request: Request) {
  try {
    const decoded = await requireUser(request);
    const body = await request.json();
    if (String(body?.action || "") !== "delete") {
      return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
    }

    const profileRef = adminDb().collection("profiles").doc(decoded.uid);
    const profileSnap = await profileRef.get();
    if (!profileSnap.exists) {
      return NextResponse.json({ error: "Player profile not found." }, { status: 404 });
    }

    const originalProfile = profileSnap.data() || {};
    if (originalProfile.role === "admin") {
      return NextResponse.json(
        { error: "Admin accounts cannot self-delete. Remove Admin access first." },
        { status: 400 }
      );
    }

    const seasons = await adminDb().collection("seasons").get();
    const anonymize = async () => {
      await profileRef.set({
        displayName: "Deleted player",
        email: FieldValue.delete(),
        timeZone: FieldValue.delete(),
        reminderEmailEnabled: false,
        hidden: false,
        role: "player",
        deleted: true,
        deletedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    };
    if (seasons.empty) {
      await anonymize();
    } else {
      const [first, ...rest] = seasons.docs;
      await writeThenUpdateCache(
        adminDb(),
        { type: "profile", seasonId: first.id, reason: "account-delete" },
        anonymize
      );
      for (const season of rest) {
        await writeThenUpdateCache(
          adminDb(),
          { type: "profile", seasonId: season.id, reason: "account-delete" },
          async () => undefined
        );
      }
    }

    try {
      await adminAuth().deleteUser(decoded.uid);
    } catch (authError) {
      // Avoid leaving an active account anonymized if Authentication deletion fails.
      await profileRef.set(originalProfile, { merge: false });
      throw authError;
    }

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error("Self-delete account failed:", error);
    return NextResponse.json(
      { error: error?.message || "Could not delete account." },
      { status: error?.status || 500 }
    );
  }
}
