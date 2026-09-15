import { adminAuth, adminDb } from "@/lib/firebaseAdmin";

export type AdminToken = {
  uid: string;
};

/**
 * Shared Admin gate for server routes: Bearer ID token + profiles.role === "admin".
 * Does not trust client Admin Mode toggle.
 */
export async function requireAdmin(request: Request): Promise<AdminToken> {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";

  if (!token) {
    throw Object.assign(new Error("Not authenticated."), { status: 401 });
  }

  const decoded = await adminAuth().verifyIdToken(token);
  const profile = await adminDb().collection("profiles").doc(decoded.uid).get();

  if (!profile.exists || profile.data()?.role !== "admin") {
    throw Object.assign(new Error("Admin access required."), { status: 403 });
  }

  return { uid: decoded.uid };
}
