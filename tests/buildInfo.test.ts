import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { resolveBuildSha, shortenGitSha } from "../lib/buildInfo";

describe("Build identifier", () => {
  it("shortens a full Git SHA to 7 characters", () => {
    assert.equal(shortenGitSha("86397aa057c7563f052f06bb991e882d38db5874"), "86397aa");
  });

  it("prefers the baked public build SHA", () => {
    assert.equal(
      resolveBuildSha(
        {
          NEXT_PUBLIC_BUILD_SHA: "abcdef123456",
          VERCEL_GIT_COMMIT_SHA: "fffffff000000",
        },
        () => "1111111"
      ),
      "abcdef1"
    );
  });

  it("uses the Vercel commit SHA when no public build SHA is set", () => {
    assert.equal(
      resolveBuildSha(
        { VERCEL_GIT_COMMIT_SHA: "86397aa057c7563f052f06bb991e882d38db5874" },
        () => "1111111"
      ),
      "86397aa"
    );
  });

  it("falls back to the local Git SHA", () => {
    assert.equal(resolveBuildSha({}, () => "86397aa"), "86397aa");
  });
});
