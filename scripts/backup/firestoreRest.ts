import { BackupBudget, billedReadsForListCollectionIds, billedReadsForListDocuments } from "./budget";
import { DEFAULT_FIRESTORE_PAGE_SIZE } from "./constants";
import { assertReadOnlyHttpMethod, safeUrl } from "./guards";

export type FirestoreValue = Record<string, unknown>;

export type RestDocument = {
  name: string;
  fields?: Record<string, FirestoreValue>;
  createTime?: string;
  updateTime?: string;
};

export type DumpedDocument = {
  path: string;
  missing: boolean;
  createTime: string | null;
  updateTime: string | null;
  fields: Record<string, FirestoreValue> | null;
};

export type RestClientOptions = {
  projectId: string;
  firestoreHost?: string;
  accessToken: string;
  readTime: string;
  budget: BackupBudget;
  requestTimeoutMs?: number;
  allowEmulatorReadTimeFallback?: boolean;
};

export class ReadOnlyFirestoreRestClient {
  emulatorReadTimeUnsupported = false;

  constructor(private readonly opts: RestClientOptions) {}

  private baseUrl(): string {
    if (this.opts.firestoreHost) {
      return `http://${this.opts.firestoreHost}/v1/projects/${this.opts.projectId}/databases/(default)/documents`;
    }
    return `https://firestore.googleapis.com/v1/projects/${this.opts.projectId}/databases/(default)/documents`;
  }

  private async request(method: string, url: string, body?: unknown): Promise<any> {
    this.opts.budget.assertCanContinue();
    assertReadOnlyHttpMethod(method, url);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.opts.requestTimeoutMs ?? 30000);
    try {
      const response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.opts.accessToken}`,
          "Content-Type": "application/json",
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      const text = await response.text();
      const json = text ? JSON.parse(text) : {};
      if (!response.ok) {
        const message = json?.error?.message || `HTTP ${response.status}`;
        const error = new Error(`Firestore read failed (${safeUrl(url)}): ${message}`);
        (error as Error & { status?: number; firestoreMessage?: string }).status = response.status;
        (error as Error & { firestoreMessage?: string }).firestoreMessage = message;
        throw error;
      }
      return json;
    } finally {
      clearTimeout(timeout);
    }
  }

  async listCollectionIds(
    parentPath: string | null,
    options?: { maxPages?: number }
  ): Promise<string[]> {
    const ids: string[] = [];
    let pageToken: string | undefined;
    let pages = 0;
    do {
      const parent = parentPath
        ? `${this.baseUrl()}/${parentPath}`
        : this.baseUrl();
      const url = `${parent}:listCollectionIds`;
      const payload: Record<string, unknown> = { pageSize: 300 };
      if (!this.emulatorReadTimeUnsupported) payload.readTime = this.opts.readTime;
      if (pageToken) payload.pageToken = pageToken;

      let json: any;
      try {
        json = await this.request("POST", url, payload);
      } catch (error) {
        if (this.shouldFallbackReadTime(error)) {
          this.emulatorReadTimeUnsupported = true;
          delete payload.readTime;
          json = await this.request("POST", url, payload);
        } else {
          throw error;
        }
      }

      this.opts.budget.charge(billedReadsForListCollectionIds());
      ids.push(...((json.collectionIds as string[]) || []));
      pageToken = json.nextPageToken;
      pages += 1;
      if (options?.maxPages && pages >= options.maxPages) break;
    } while (pageToken);
    return ids;
  }

  async listDocuments(
    collectionPath: string,
    options?: { pageSize?: number; maxPages?: number }
  ): Promise<RestDocument[]> {
    const documents: RestDocument[] = [];
    let pageToken: string | undefined;
    const pageSize = options?.pageSize ?? DEFAULT_FIRESTORE_PAGE_SIZE;
    let pages = 0;
    do {
      const params = new URLSearchParams({
        pageSize: String(pageSize),
        showMissing: "true",
      });
      if (!this.emulatorReadTimeUnsupported) params.set("readTime", this.opts.readTime);
      if (pageToken) params.set("pageToken", pageToken);
      const url = `${this.baseUrl()}/${collectionPath}?${params.toString()}`;

      let json: any;
      try {
        json = await this.request("GET", url);
      } catch (error) {
        if (this.shouldFallbackReadTime(error)) {
          this.emulatorReadTimeUnsupported = true;
          params.delete("readTime");
          json = await this.request(
            "GET",
            `${this.baseUrl()}/${collectionPath}?${params.toString()}`
          );
        } else {
          throw error;
        }
      }

      const pageDocs = (json.documents as RestDocument[]) || [];
      this.opts.budget.charge(billedReadsForListDocuments(pageDocs.length));
      documents.push(...pageDocs);
      pageToken = json.nextPageToken;
      pages += 1;
      if (options?.maxPages && pages >= options.maxPages) break;
    } while (pageToken);
    return documents;
  }

  private shouldFallbackReadTime(error: unknown): boolean {
    if (!this.opts.allowEmulatorReadTimeFallback || !this.opts.firestoreHost) return false;
    const message = String((error as { firestoreMessage?: string; message?: string })?.firestoreMessage || (error as Error)?.message || "");
    return /timestamps past epoch|readTime|read_time/i.test(message);
  }
}

export function documentPathFromName(name: string): string {
  const marker = "/documents/";
  const index = name.indexOf(marker);
  if (index < 0) throw new Error("Document name is missing a documents path.");
  return name.slice(index + marker.length);
}

export function isMissingDocument(doc: RestDocument): boolean {
  return !doc.fields && !doc.createTime && !doc.updateTime;
}

export function toDumpedDocument(doc: RestDocument): DumpedDocument {
  return {
    path: documentPathFromName(doc.name),
    missing: isMissingDocument(doc),
    createTime: doc.createTime || null,
    updateTime: doc.updateTime || null,
    fields: doc.fields || null,
  };
}

export function encodeReadTime(date = new Date()): string {
  return date.toISOString().replace(/Z$/, "000Z");
}

export function listDocumentsUrlForTest(opts: {
  projectId: string;
  collectionPath: string;
  readTime: string;
  firestoreHost?: string;
}): string {
  const base = opts.firestoreHost
    ? `http://${opts.firestoreHost}/v1/projects/${opts.projectId}/databases/(default)/documents`
    : `https://firestore.googleapis.com/v1/projects/${opts.projectId}/databases/(default)/documents`;
  const params = new URLSearchParams({
    pageSize: String(DEFAULT_FIRESTORE_PAGE_SIZE),
    showMissing: "true",
    readTime: opts.readTime,
  });
  return `${base}/${opts.collectionPath}?${params.toString()}`;
}
