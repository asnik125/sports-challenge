import { adminAuth } from "@/lib/firebaseAdmin";

export async function requireUser(request: Request) {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
  if (!token) {
    throw Object.assign(new Error("Not authenticated."), { status: 401 });
  }
  try {
    return await adminAuth().verifyIdToken(token);
  } catch {
    console.error("ID token verification failed.");
    throw Object.assign(new Error("Not authenticated."), { status: 401 });
  }
}
