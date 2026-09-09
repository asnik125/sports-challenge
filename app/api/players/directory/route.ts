import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

/**
 * Public (signed-in) player directory for standings UI.
 * Returns only non-PII fields — never email or reminder prefs.
 */
export async function GET(request: Request) {
  try {
    const header = request.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) {
      return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
    }

    await adminAuth().verifyIdToken(token);

    const snap = await adminDb().collection("profiles").get();
    const players = snap.docs.map(doc => {
      const data = doc.data() || {};
      return {
        id: doc.id,
        displayName: String(data.displayName || ""),
        role: data.role === "admin" ? "admin" : "player",
        hidden: data.hidden === true,
        deleted: data.deleted === true,
      };
    });

    return NextResponse.json({ players });
  } catch (error: any) {
    console.error("Player directory failed:", error);
    return NextResponse.json(
      { error: error?.message || "Could not load players." },
      { status: 500 }
    );
  }
}
