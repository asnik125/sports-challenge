#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
cd "$ROOT"

if [[ -x /opt/homebrew/opt/openjdk@26/bin/java ]]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk@26"
  export PATH="$JAVA_HOME/bin:$PATH"
elif [[ -x /opt/homebrew/opt/openjdk/bin/java ]]; then
  export JAVA_HOME="/opt/homebrew/opt/openjdk"
  export PATH="$JAVA_HOME/bin:$PATH"
fi

export NEXT_PUBLIC_USE_FIREBASE_EMULATOR=true
export NEXT_PUBLIC_FIREBASE_PROJECT_ID="${NEXT_PUBLIC_FIREBASE_PROJECT_ID:-demo-sports-challenge-qa}"
export FIREBASE_ADMIN_PROJECT_ID="${FIREBASE_ADMIN_PROJECT_ID:-demo-sports-challenge-qa}"
export FIRESTORE_EMULATOR_HOST="${FIRESTORE_EMULATOR_HOST:-127.0.0.1:8080}"
export FIREBASE_AUTH_EMULATOR_HOST="${FIREBASE_AUTH_EMULATOR_HOST:-127.0.0.1:9099}"
export GCLOUD_PROJECT="demo-sports-challenge-qa"
export GOOGLE_CLOUD_PROJECT="demo-sports-challenge-qa"

if [[ "${NEXT_PUBLIC_FIREBASE_PROJECT_ID}" != demo-* ]]; then
  echo "Refusing to run QA against a non-demo Firebase project id." >&2
  exit 1
fi

if [[ $# -eq 0 ]]; then
  exec npx firebase emulators:start --only auth,firestore --project demo-sports-challenge-qa
fi

exec npx firebase emulators:exec --only auth,firestore --project demo-sports-challenge-qa "$*"
