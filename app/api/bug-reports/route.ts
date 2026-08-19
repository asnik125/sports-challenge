import { NextResponse } from "next/server";
import { adminAuth, adminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const header = request.headers.get("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice(7) : "";
    if (!token) return NextResponse.json({ error: "Not authenticated." }, { status: 401 });

    const decoded = await adminAuth().verifyIdToken(token);
    const body = await request.json();
    const summary = String(body?.summary || "").trim();
    const details = String(body?.details || "").trim();

    if (!summary) return NextResponse.json({ error: "Please describe what happened." }, { status: 400 });
    if (summary.length > 180 || details.length > 2000) {
      return NextResponse.json({ error: "Bug report is too long." }, { status: 400 });
    }

    const profile = await adminDb().collection("profiles").doc(decoded.uid).get();
    const profileData = profile.exists ? profile.data() : {};

    await adminDb().collection("bugReports").add({
      userId: decoded.uid,
      email: decoded.email || profileData?.email || "",
      displayName: profileData?.displayName || decoded.name || "",
      summary,
      details,
      sourceUrl: String(body?.sourceUrl || "").slice(0, 1000),
      appVersion: String(body?.appVersion || "").slice(0, 40),
      userAgent: String(body?.userAgent || "").slice(0, 1000),
      status: "open",
      createdAt: new Date(),
    });

    return NextResponse.json({ ok: true });
  } catch (error: any) {
    console.error("Bug report submission failed:", error);
    return NextResponse.json({ error: error?.message || "Could not submit the bug report." }, { status: 500 });
  }
}
