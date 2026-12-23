#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

if [[ -x /opt/homebrew/opt/openjdk@26/bin/java ]]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@26"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

if ! curl -sf -m 3 -X POST "http://127.0.0.1:8080/v1/projects/demo-sports-challenge-qa/databases/(default)/documents:listCollectionIds" \
  -H "Authorization: Bearer owner" -H "Content-Type: application/json" -d '{}' >/dev/null; then
  echo "Phase 1 QA emulator is not reachable on 8080/9099." >&2
  exit 1
fi

SRC_LOG="$(mktemp)"
RESTORE_LOG="$(mktemp)"
SRC_PID=""
RESTORE_PID=""

cleanup() {
  if [[ -n "${SRC_PID}" ]] && kill -0 "${SRC_PID}" 2>/dev/null; then
    kill "${SRC_PID}" 2>/dev/null || true
  fi
  if [[ -n "${RESTORE_PID}" ]] && kill -0 "${RESTORE_PID}" 2>/dev/null; then
    kill "${RESTORE_PID}" 2>/dev/null || true
  fi
}
trap cleanup EXIT

npx firebase emulators:start --config firebase.backup-src.json --only auth,firestore --project demo-sports-challenge-backup-src >"${SRC_LOG}" 2>&1 &
SRC_PID=$!
npx firebase emulators:start --config firebase.restore.json --only auth,firestore --project demo-sports-challenge-restore >"${RESTORE_LOG}" 2>&1 &
RESTORE_PID=$!

for i in $(seq 1 60); do
  if curl -sf -m 2 -X POST "http://127.0.0.1:8081/v1/projects/demo-sports-challenge-backup-src/databases/(default)/documents:listCollectionIds" \
      -H "Authorization: Bearer owner" -H "Content-Type: application/json" -d '{}' >/dev/null \
    && curl -sf -m 2 -X POST "http://127.0.0.1:8082/v1/projects/demo-sports-challenge-restore/databases/(default)/documents:listCollectionIds" \
      -H "Authorization: Bearer owner" -H "Content-Type: application/json" -d '{}' >/dev/null; then
    break
  fi
  if [[ "$i" -eq 60 ]]; then
    echo "Backup source or restore emulator failed to start." >&2
    echo "--- source log ---" >&2
    tail -n 40 "${SRC_LOG}" >&2 || true
    echo "--- restore log ---" >&2
    tail -n 40 "${RESTORE_LOG}" >&2 || true
    exit 1
  fi
  sleep 1
done

npx tsx tests/backupRestore.verify.ts
