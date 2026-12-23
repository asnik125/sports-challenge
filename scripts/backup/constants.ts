export const QA_PROJECT_ID = "demo-sports-challenge-qa";
export const BACKUP_SOURCE_PROJECT_ID = "demo-sports-challenge-backup-src";
export const RESTORE_PROJECT_ID = "demo-sports-challenge-restore";

export const DEFAULT_FIRESTORE_PAGE_SIZE = 300;
export const DEFAULT_PRODUCTION_READ_BUDGET = 16000;
export const SPARK_DAILY_READ_QUOTA = 50000;
export const MIN_REMAINING_READS_TO_START = 40000;
export const MIN_POST_BACKUP_RESERVE_READS = 20000;
export const DEFAULT_PRODUCTION_TIMEOUT_MS = 50 * 60 * 1000;
export const PRODUCTION_APPROVAL_FLAG = "I_APPROVE_READ_ONLY_BACKUP";
export const PREFLIGHT_APPROVAL_FLAG = "I_APPROVE_READTIME_PREFLIGHT";
export const PREFLIGHT_MAX_BILLED_READS = 20;

export const BACKUP_SOURCE_FIRESTORE_HOST = "127.0.0.1:8081";
export const BACKUP_SOURCE_AUTH_HOST = "127.0.0.1:9097";
export const RESTORE_FIRESTORE_HOST = "127.0.0.1:8082";
export const RESTORE_AUTH_HOST = "127.0.0.1:9098";
export const QA_FIRESTORE_HOST = "127.0.0.1:8080";
export const QA_AUTH_HOST = "127.0.0.1:9099";
