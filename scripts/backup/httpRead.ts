import { assertReadOnlyHttpMethod, safeUrl } from "./guards";

export async function readOnlyGetJson(opts: {
  url: string;
  accessToken: string;
  timeoutMs?: number;
}): Promise<any> {
  assertReadOnlyHttpMethod("GET", opts.url);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), opts.timeoutMs ?? 30000);
  try {
    const response = await fetch(opts.url, {
      method: "GET",
      headers: { Authorization: `Bearer ${opts.accessToken}` },
      signal: controller.signal,
    });
    const text = await response.text();
    let json: any = {};
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        const error = new Error(`Read failed (${safeUrl(opts.url)}): HTTP ${response.status}`);
        (error as Error & { status?: number }).status = response.status;
        throw error;
      }
    }
    if (!response.ok) {
      const error = new Error(`Read failed (${safeUrl(opts.url)}): HTTP ${response.status}`);
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }
    return json;
  } finally {
    clearTimeout(timeout);
  }
}
