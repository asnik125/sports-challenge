import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

function normalize(value: string) {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const displayName = String(body?.displayName || "").trim();
    const excludeUid = String(body?.excludeUid || "").trim();
    if (!displayName) return NextResponse.json({ error: "Enter a display name." }, { status: 400 });

    const target = normalize(displayName);
    const snap = await adminDb().collection("profiles").get();
    const exists = snap.docs.some(doc => {
      if (excludeUid && doc.id === excludeUid) return false;
      return normalize(String(doc.data()?.displayName || "")) === target;
    });
    return NextResponse.json({ exists });
  } catch (error: any) {
    console.error("Display-name existence check failed:", error);
    return NextResponse.json({ error: error?.message || "Could not check this display name." }, { status: 500 });
  }
}
