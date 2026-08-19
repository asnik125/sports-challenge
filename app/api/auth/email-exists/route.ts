import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebaseAdmin";

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const email = String(body?.email || "").trim().toLowerCase();

    if (!email || !email.includes("@")) {
      return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
    }

    try {
      await adminAuth().getUserByEmail(email);
      return NextResponse.json({ exists: true });
    } catch (error: any) {
      if (error?.code === "auth/user-not-found") {
        return NextResponse.json({ exists: false });
      }
      throw error;
    }
  } catch (error: any) {
    console.error("Email existence check failed:", error);
    return NextResponse.json(
      { error: error?.message || "Could not check this email address." },
      { status: 500 }
    );
  }
}
