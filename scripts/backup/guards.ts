import {
  PREFLIGHT_APPROVAL_FLAG,
  PRODUCTION_APPROVAL_FLAG,
  QA_PROJECT_ID,
  RESTORE_PROJECT_ID,
} from "./constants";

export type TargetKind = "emulator" | "production";

export function isDemoProject(projectId: string): boolean {
  return projectId.startsWith("demo-");
}

export function resolveTargetKind(projectId: string, emulatorHost: string | undefined): TargetKind {
  if (emulatorHost) return "emulator";
  if (isDemoProject(projectId)) {
    throw new Error("Demo project IDs may only be used with a Firestore emulator host.");
  }
  return "production";
}

export function assertBackupTarget(opts: {
  projectId: string;
  emulatorHost?: string;
  allowProduction?: string;
}): TargetKind {
  const projectId = opts.projectId.trim();
  if (!projectId) throw new Error("Backup project ID is required.");

  const kind = resolveTargetKind(projectId, opts.emulatorHost);
  if (kind === "emulator") {
    if (!isDemoProject(projectId)) {
      throw new Error("Emulator backups require a demo- project ID.");
    }
    return kind;
  }

  if (opts.allowProduction !== PRODUCTION_APPROVAL_FLAG) {
    throw new Error(
      "Refusing Production backup: set BACKUP_EXECUTE_PRODUCTION only after final approval."
    );
  }
  return kind;
}

export function assertPreflightTarget(opts: {
  projectId: string;
  emulatorHost?: string;
  allowProduction?: string;
}): void {
  const projectId = opts.projectId.trim();
  if (!projectId) throw new Error("Preflight project ID is required.");
  if (opts.emulatorHost) {
    throw new Error("Production readTime preflight cannot use an emulator host.");
  }
  if (isDemoProject(projectId)) {
    throw new Error("Production readTime preflight requires a non-demo project ID.");
  }
  if (opts.allowProduction !== PREFLIGHT_APPROVAL_FLAG) {
    throw new Error(
      "Refusing Production readTime preflight: set BACKUP_EXECUTE_PREFLIGHT only after approval."
    );
  }
}

export function assertRestoreTarget(opts: {
  projectId: string;
  firestoreEmulatorHost?: string;
  authEmulatorHost?: string;
}): void {
  const projectId = opts.projectId.trim();
  if (!opts.firestoreEmulatorHost || !opts.authEmulatorHost) {
    throw new Error("Restore is allowed only against Firebase emulators.");
  }
  if (!isDemoProject(projectId)) {
    throw new Error("Restore project ID must start with demo-.");
  }
  if (projectId === QA_PROJECT_ID) {
    throw new Error("Refusing to restore onto the Phase 1 QA emulator project.");
  }
  if (projectId !== RESTORE_PROJECT_ID && !projectId.startsWith("demo-sports-challenge-restore")) {
    throw new Error("Restore project must be the isolated restore emulator project.");
  }
}

export function assertReadOnlyHttpMethod(method: string, url: string): void {
  const upper = method.toUpperCase();
  if (upper === "GET") return;
  if (upper === "POST" && url.includes(":listCollectionIds")) return;
  if (upper === "POST" && url.includes(":beginTransaction")) return;
  if (upper === "POST" && url.includes(":batchGet")) return;
  if (upper === "POST" && url.includes("/accounts:batchGet")) return;
  if (upper === "POST" && url.includes("/accounts:query")) return;
  throw new Error(`Backup client refused non-read request: ${upper} ${safeUrl(url)}`);
}

export function safeUrl(url: string): string {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return url.split("?")[0] || url;
  }
}

export function redactForLog(value: unknown): string {
  if (value == null) return "";
  return String(value)
    .replace(/passwordHash[^,}]*/gi, "passwordHash:[redacted]")
    .replace(/"salt"\s*:\s*"[^"]*"/gi, '"salt":"[redacted]"')
    .replace(/"signerKey"\s*:\s*"[^"]*"/gi, '"signerKey":"[redacted]"')
    .replace(/"saltSeparator"\s*:\s*"[^"]*"/gi, '"saltSeparator":"[redacted]"')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted-email]");
}
