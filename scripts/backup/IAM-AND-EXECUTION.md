# Read-only IAM setup and Production backup commands

Review only. Do not run these commands until final approval.
Replace `PRODUCTION_PROJECT_ID` with the Production Firebase project ID.
Do not paste service-account keys, password hashes, hash secrets, or player data into chat or logs.

## 1. Create the read-only backup service account

```bash
PROJECT_ID="PRODUCTION_PROJECT_ID"
SA_NAME="sports-challenge-backup-ro"
SA_EMAIL="${SA_NAME}@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud iam service-accounts create "${SA_NAME}" \
  --project="${PROJECT_ID}" \
  --display-name="Sports Challenge read-only backup"
```

## 2. Grant read-only roles

```bash
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/datastore.viewer"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/firebaseauth.viewer"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="roles/firebaserules.viewer"
```

`roles/datastore.viewer` is used for Firestore document reads and composite index listing.
`roles/firebaserules.viewer` is used for the live `cloud.firestore` rules release.

## 3. Grant hash-config read permission

`roles/firebaseauth.viewer` can list users but redacts password hashes.
Create a custom role with only the Auth config read permissions:

```bash
gcloud iam roles create sportsChallengeBackupHashReader \
  --project="${PROJECT_ID}" \
  --title="Sports Challenge backup hash reader" \
  --permissions="firebaseauth.configs.get,firebaseauth.configs.getHashConfig" \
  --stage="GA"

gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA_EMAIL}" \
  --role="projects/${PROJECT_ID}/roles/sportsChallengeBackupHashReader"
```

Do not grant Editor, Owner, `roles/datastore.user`, or the application Admin SDK service account.

## 4. Preferred credentials: temporary keyless impersonation

Do not create a JSON key unless impersonation is unavailable.

The operator identity needs `roles/iam.serviceAccountTokenCreator` on the backup service account, and the IAM Credentials API must be enabled:

```bash
OPERATOR_EMAIL="OPERATOR_EMAIL"

gcloud iam service-accounts add-iam-policy-binding "${SA_EMAIL}" \
  --project="${PROJECT_ID}" \
  --member="user:${OPERATOR_EMAIL}" \
  --role="roles/iam.serviceAccountTokenCreator"

gcloud auth application-default login
```

The backup utilities then request a short-lived impersonated access token. No service-account key file is written.

Optional fallback, only if impersonation cannot be used: create a key outside every Git repository and delete it after the backup.

```bash
KEY_DIR="${HOME}/Library/Application Support/SportsChallenge/backup-credentials"
mkdir -p "${KEY_DIR}"
chmod 700 "${KEY_DIR}"

gcloud iam service-accounts keys create "${KEY_DIR}/backup-ro.json" \
  --iam-account="${SA_EMAIL}" \
  --project="${PROJECT_ID}"
chmod 600 "${KEY_DIR}/backup-ro.json"
```

## 5. Minimal Production readTime preflight after approval

Do not run this until preflight approval. Estimated billed reads: 2. Hard budget: 20.

```bash
unset FIRESTORE_EMULATOR_HOST
unset FIREBASE_AUTH_EMULATOR_HOST
export BACKUP_EXECUTE_PREFLIGHT="I_APPROVE_READTIME_PREFLIGHT"
export BACKUP_PROJECT_ID="PRODUCTION_PROJECT_ID"
export BACKUP_IMPERSONATE_SERVICE_ACCOUNT="${SA_EMAIL}"
export BACKUP_PREFLIGHT_MAX_BILLED_READS=20

npx tsx scripts/backup/cliPreflight.ts
```

The preflight lists root collection IDs and at most one document page with a fixed `readTime`. It does not export documents, Auth users, rules, or indexes.

## 6. Production backup execution after final approval

```bash
unset FIRESTORE_EMULATOR_HOST
unset FIREBASE_AUTH_EMULATOR_HOST
export BACKUP_EXECUTE_PRODUCTION="I_APPROVE_READ_ONLY_BACKUP"
export BACKUP_PROJECT_ID="PRODUCTION_PROJECT_ID"
export BACKUP_IMPERSONATE_SERVICE_ACCOUNT="${SA_EMAIL}"
export BACKUP_ENCRYPTION_KEY="$(openssl rand -hex 32)"
export BACKUP_OUTPUT_DIR="${HOME}/Library/Application Support/SportsChallenge/production-backups/$(date -u +%Y%m%dT%H%M%SZ)"
export BACKUP_MAX_BILLED_READS=16000
export BACKUP_TIMEOUT_MS=3000000
export BACKUP_MONITORED_USED_READS="CURRENT_MONITORED_USED_READS"
export BACKUP_BASELINE_USED_READS="USED_READS_BEFORE_UNMONITORED_ATTEMPT"
export BACKUP_UNMONITORED_READS="UNMONITORED_READS_SINCE_BASELINE"
# Start gate: at least 40,000 remaining reads.
# Backup budget: at most 16,000 reads.
# Post-backup live-app reserve: at least 20,000 reads.

# Store BACKUP_ENCRYPTION_KEY in macOS Keychain before the dump starts.
# Do not echo the key, hashes, hash secrets, or document fields.

npx tsx scripts/backup/cliBackup.ts
```

The backup exports live rules and indexes, Auth users before and after the Firestore snapshot, and Auth hash configuration. Manifests record checksums and algorithm only.

## 7. Restore verification remains emulator-only

```bash
export RESTORE_PROJECT_ID="demo-sports-challenge-restore"
export FIRESTORE_EMULATOR_HOST="127.0.0.1:8082"
export FIREBASE_AUTH_EMULATOR_HOST="127.0.0.1:9098"
export BACKUP_INPUT_DIR="${BACKUP_OUTPUT_DIR}"
# BACKUP_ENCRYPTION_KEY must match the backup key.

npx tsx scripts/backup/cliRestore.ts
```

Restore writes archived rules onto the isolated restore emulator and verifies live rules plus rules/indexes checksums. Never restore onto `demo-sports-challenge-qa` or Production.
