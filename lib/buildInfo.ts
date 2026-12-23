import { execSync } from "node:child_process";

const SHORT_SHA_LENGTH = 7;

export function shortenGitSha(value: string | undefined | null): string {
  const sha = String(value || "").trim();
  if (!sha) return "";
  return sha.slice(0, SHORT_SHA_LENGTH);
}

export function resolveBuildSha(
  env: Record<string, string | undefined> = process.env,
  readGitSha: () => string = readLocalGitSha
): string {
  const fromEnv =
    shortenGitSha(env.NEXT_PUBLIC_BUILD_SHA) ||
    shortenGitSha(env.VERCEL_GIT_COMMIT_SHA) ||
    shortenGitSha(env.GIT_COMMIT);

  if (fromEnv) return fromEnv;

  try {
    return shortenGitSha(readGitSha()) || "unknown";
  } catch {
    return "unknown";
  }
}

function readLocalGitSha(): string {
  return execSync("git rev-parse --short=7 HEAD", {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
}
