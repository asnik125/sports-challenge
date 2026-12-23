import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { verifyAuthConsistency } from "../scripts/backup/authConsistency";
import {
  assertHashConfigConsistent,
  summarizeHashConfig,
} from "../scripts/backup/authHashConfig";
import { BackupBudget } from "../scripts/backup/budget";
import {
  decryptBuffer,
  encryptBuffer,
  generateEncryptionKeyHex,
  parseEncryptionKey,
  sha256Hex,
} from "../scripts/backup/crypto";
import { listDocumentsUrlForTest } from "../scripts/backup/firestoreRest";
import {
  assertBackupTarget,
  assertPreflightTarget,
  assertReadOnlyHttpMethod,
  assertRestoreTarget,
  redactForLog,
} from "../scripts/backup/guards";
import { estimatedPreflightReads } from "../scripts/backup/preflightReadTime";
import { PREFLIGHT_MAX_BILLED_READS } from "../scripts/backup/constants";
import {
  accountUsedReads,
  planProductionBackupBudget,
  resolveProductionBackupBudget,
} from "../scripts/backup/quotaBudget";

describe("backup guards and crypto", () => {
  it("refuses Production backup without the approval flag", () => {
    assert.throws(
      () => assertBackupTarget({ projectId: "prod-sports-challenge" }),
      /Refusing Production backup/
    );
  });

  it("allows emulator backup only for demo project IDs", () => {
    assert.equal(
      assertBackupTarget({
        projectId: "demo-sports-challenge-backup-src",
        emulatorHost: "127.0.0.1:8081",
      }),
      "emulator"
    );
    assert.throws(
      () =>
        assertBackupTarget({
          projectId: "prod-sports-challenge",
          emulatorHost: "127.0.0.1:8081",
        }),
      /demo-/
    );
  });

  it("refuses restore onto Production or the Phase 1 QA project", () => {
    assert.throws(
      () =>
        assertRestoreTarget({
          projectId: "prod-sports-challenge",
          firestoreEmulatorHost: "127.0.0.1:8082",
          authEmulatorHost: "127.0.0.1:9098",
        }),
      /demo-/
    );
    assert.throws(
      () =>
        assertRestoreTarget({
          projectId: "demo-sports-challenge-qa",
          firestoreEmulatorHost: "127.0.0.1:8080",
          authEmulatorHost: "127.0.0.1:9099",
        }),
      /Phase 1 QA/
    );
  });

  it("refuses backup writes", () => {
    assert.throws(
      () =>
        assertReadOnlyHttpMethod(
          "PATCH",
          "https://firestore.googleapis.com/v1/projects/x/databases/(default)/documents/profiles/a"
        ),
      /refused non-read/
    );
    assert.throws(
      () =>
        assertReadOnlyHttpMethod(
          "POST",
          "https://firestore.googleapis.com/v1/projects/x/databases/(default)/documents:commit"
        ),
      /refused non-read/
    );
  });

  it("builds listDocuments URLs with showMissing and encoded readTime", () => {
    const url = listDocumentsUrlForTest({
      projectId: "demo-sports-challenge-backup-src",
      collectionPath: "ghostParents",
      readTime: "2026-12-23T12:00:00.000000Z",
      firestoreHost: "127.0.0.1:8081",
    });
    assert.match(url, /showMissing=true/);
    assert.match(url, /readTime=2026-12-23T12%3A00%3A00.000000Z/);
    assert.match(url, /pageSize=300/);
  });

  it("enforces the billed-read budget", () => {
    const budget = new BackupBudget(2, 60_000);
    budget.charge(1);
    budget.charge(1);
    assert.throws(() => budget.charge(1), /budget/);
  });

  it("enforces the timeout", () => {
    const budget = new BackupBudget(100, 10, Date.now() - 50);
    assert.throws(() => budget.assertCanContinue(), /timed out/);
  });

  it("encrypts, decrypts, and detects tampering", () => {
    const key = parseEncryptionKey(generateEncryptionKeyHex());
    const plaintext = Buffer.from("backup-bytes", "utf8");
    const encrypted = encryptBuffer(plaintext, key);
    assert.equal(decryptBuffer(encrypted, key).toString("utf8"), "backup-bytes");
    encrypted[encrypted.length - 1] ^= 0xff;
    assert.throws(() => decryptBuffer(encrypted, key));
    assert.equal(sha256Hex(plaintext).length, 64);
  });

  it("refuses Production readTime preflight without approval or with emulator hosts", () => {
    assert.throws(
      () => assertPreflightTarget({ projectId: "prod-sports-challenge" }),
      /Refusing Production readTime preflight/
    );
    assert.throws(
      () =>
        assertPreflightTarget({
          projectId: "prod-sports-challenge",
          emulatorHost: "127.0.0.1:8081",
          allowProduction: "I_APPROVE_READTIME_PREFLIGHT",
        }),
      /emulator host/
    );
    assert.doesNotThrow(() =>
      assertPreflightTarget({
        projectId: "prod-sports-challenge",
        allowProduction: "I_APPROVE_READTIME_PREFLIGHT",
      })
    );
  });

  it("keeps the Production preflight estimate within 20 billed reads", () => {
    assert.ok(estimatedPreflightReads() <= PREFLIGHT_MAX_BILLED_READS);
    assert.equal(PREFLIGHT_MAX_BILLED_READS, 20);
  });

  it("fails Auth consistency when UIDs change", () => {
    assert.throws(
      () =>
        verifyAuthConsistency(
          [{ localId: "a", passwordHash: "x" }],
          [{ localId: "b", passwordHash: "x" }]
        ),
      /changed during the Firestore snapshot/
    );
    const result = verifyAuthConsistency(
      [{ localId: "a", passwordHash: "x" }],
      [{ localId: "a", passwordHash: "x" }]
    );
    assert.equal(result.consistent, true);
  });

  it("verifies Auth hash configuration by checksum without exposing secrets", () => {
    const before = {
      algorithm: "SCRYPT",
      signerKey: "secret-one",
      saltSeparator: "Bw==",
      rounds: 8,
      memoryCost: 14,
      source: "live-api" as const,
    };
    const after = { ...before };
    assertHashConfigConsistent(before, after);
    const summary = summarizeHashConfig(after);
    assert.equal(summary.algorithm, "SCRYPT");
    assert.equal(summary.checksum.length, 64);
    assert.equal(JSON.stringify(summary).includes("secret-one"), false);
    assert.throws(
      () => assertHashConfigConsistent(before, { ...after, signerKey: "secret-two" }),
      /changed during backup/
    );
    assert.match(redactForLog('{"signerKey":"secret-one"}'), /redacted/);
  });

  it("treats 40,000 remaining reads as a start gate, not a post-backup reserve", () => {
    const plan = resolveProductionBackupBudget({ remainingReads: 45397 });
    assert.equal(plan.startGatePassed, true);
    assert.equal(plan.effectiveBudget, 16000);
    assert.equal(plan.remainingAfterFullBudget, 29397);
    assert.ok(plan.remainingAfterFullBudget >= 20000);
  });

  it("refuses to start when remaining reads are below 40,000", () => {
    assert.throws(
      () => resolveProductionBackupBudget({ remainingReads: 39999 }),
      /start gate failed/
    );
  });

  it("accounts for unmonitored failed-attempt reads without double counting", () => {
    const lagged = accountUsedReads({
      monitoredUsedReads: 4603,
      baselineUsedReads: 4603,
      unmonitoredReads: 5397,
    });
    assert.equal(lagged.accountedUsedReads, 10000);
    assert.equal(lagged.remainingReads, 40000);

    const caughtUp = accountUsedReads({
      monitoredUsedReads: 10000,
      baselineUsedReads: 4603,
      unmonitoredReads: 5397,
    });
    assert.equal(caughtUp.accountedUsedReads, 10000);
    assert.equal(caughtUp.remainingReads, 40000);

    const laterLiveTraffic = accountUsedReads({
      monitoredUsedReads: 10120,
      baselineUsedReads: 4603,
      unmonitoredReads: 5397,
    });
    assert.equal(laterLiveTraffic.accountedUsedReads, 10120);
  });

  it("allows a 16,000-read budget after the failed attempt if the start gate still passes", () => {
    const plan = planProductionBackupBudget({
      monitoredUsedReads: 4603,
      baselineUsedReads: 4603,
      unmonitoredReads: 5397,
    });
    assert.equal(plan.remainingReads, 40000);
    assert.equal(plan.startGatePassed, true);
    assert.equal(plan.effectiveBudget, 16000);
    assert.equal(plan.remainingAfterFullBudget, 24000);
    assert.ok(plan.remainingAfterFullBudget >= plan.minPostBackupReserve);
  });
});
