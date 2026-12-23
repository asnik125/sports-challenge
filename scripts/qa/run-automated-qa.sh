#!/usr/bin/env bash
# Complete local automated QA suite for the isolated QA worktree.
# Does not access Production. Requires ports 8080, 9099, 8081, 8082, 9097 and 9098 to be free.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

unset OPENAI_API_KEY || true
unset GOOGLE_APPLICATION_CREDENTIALS || true
unset FIREBASE_TOKEN || true

export NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true
export NEXT_PUBLIC_FIREBASE_PROJECT_ID=demo-sports-challenge-qa
export FIREBASE_ADMIN_PROJECT_ID=demo-sports-challenge-qa
export GCLOUD_PROJECT=demo-sports-challenge-qa
export GOOGLE_CLOUD_PROJECT=demo-sports-challenge-qa

if [[ -x /opt/homebrew/opt/openjdk@26/bin/java ]]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@26"
  export PATH="$JAVA_HOME/bin:$PATH"
elif [[ -x /opt/homebrew/opt/openjdk/bin/java ]]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

if [[ "${NEXT_PUBLIC_FIREBASE_PROJECT_ID}" != demo-* ]]; then
  echo "Refusing to run QA against a non-demo Firebase project id." >&2
  exit 1
fi

for port in 8080 9099 8081 8082 9097 9098; do
  if lsof -nP -iTCP:"$port" -sTCP:LISTEN >/dev/null 2>&1; then
    echo "Port $port is in use. Stop local emulators before rerunning the automated QA suite." >&2
    exit 1
  fi
done

# Unit tests, including backupGuards.test.ts via tests/*.test.ts.
npm test
# Explicit backup unit tests, in case the glob above is later narrowed.
npm run test:backup

env -u OPENAI_API_KEY npm run build

bash scripts/qa/with-emulator.sh "npx tsx tests/qaRegression.verify.ts && npx tsx tests/firestorePrivacyRules.verify.ts && npx tsx tests/weeklyRecapRules.verify.ts && npx tsx tests/standingsWeeklyCache.verify.ts && npx tsx tests/standingsCachePhase3.verify.ts && npx tsx tests/standingsCacheCompleteness.verify.ts && npx tsx scripts/qa/seedSynthetic.ts"

npx firebase emulators:start --only auth,firestore --project demo-sports-challenge-qa >/tmp/sc-qa-suite-emulator.log 2>&1 &
EMU_PID=$!
cleanup() {
  if kill -0 "$EMU_PID" 2>/dev/null; then
    kill "$EMU_PID" 2>/dev/null || true
  fi
}
trap cleanup EXIT

for i in $(seq 1 60); do
  if curl -sf -m 2 -X POST "http://127.0.0.1:8080/v1/projects/demo-sports-challenge-qa/databases/(default)/documents:listCollectionIds" \
    -H "Authorization: Bearer owner" -H "Content-Type: application/json" -d "{}" >/dev/null; then
    break
  fi
  if [[ "$i" -eq 60 ]]; then
    echo "QA emulator failed to start for backup restore verify." >&2
    tail -n 40 /tmp/sc-qa-suite-emulator.log >&2 || true
    exit 1
  fi
  sleep 1
done

npm run test:backup:emulator
