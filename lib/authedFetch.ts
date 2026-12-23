import { auth } from "./firebase";

async function requestJson(
  token: string,
  url: string,
  init?: { method?: string; body?: unknown }
) {
  const response = await fetch(url, {
    method: init?.method || (init?.body ? "POST" : "GET"),
    headers: {
      Authorization: `Bearer ${token}`,
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
    },
    cache: "no-store",
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = Object.assign(new Error(payload?.error || "Request failed."), {
      status: response.status,
      code: payload?.code,
    });
    throw error;
  }
  return payload;
}

export async function authedJson(
  token: string,
  url: string,
  init?: { method?: string; body?: unknown }
) {
  try {
    return await requestJson(token, url, init);
  } catch (error: any) {
    // Refresh once for an expired ID token. Invalid tokens still fail closed.
    if (error?.status === 401 && auth.currentUser) {
      const fresh = await auth.currentUser.getIdToken(true);
      return await requestJson(fresh, url, init);
    }
    throw error;
  }
}
