export class BackupBudget {
  billedReads = 0;
  restOperations = 0;
  readonly startedAtMs: number;

  constructor(
    readonly maxBilledReads: number,
    readonly timeoutMs: number,
    startedAtMs = Date.now()
  ) {
    this.startedAtMs = startedAtMs;
  }

  remainingMs(now = Date.now()): number {
    return this.timeoutMs - (now - this.startedAtMs);
  }

  assertCanContinue(now = Date.now()): void {
    if (this.remainingMs(now) <= 0) {
      throw new Error(
        `Backup timed out after ${this.timeoutMs}ms with ${this.billedReads} billed reads.`
      );
    }
    if (this.billedReads >= this.maxBilledReads) {
      throw new Error(
        `Backup read budget exhausted: ${this.billedReads}/${this.maxBilledReads} billed reads.`
      );
    }
  }

  charge(billedReads: number, now = Date.now()): void {
    this.assertCanContinue(now);
    const next = this.billedReads + Math.max(0, billedReads);
    if (next > this.maxBilledReads) {
      throw new Error(
        `Backup read budget would be exceeded: ${next}/${this.maxBilledReads} billed reads.`
      );
    }
    this.billedReads = next;
    this.restOperations += 1;
  }
}

export function billedReadsForListDocuments(returnedCount: number): number {
  return Math.max(1, returnedCount);
}

export function billedReadsForListCollectionIds(): number {
  return 1;
}
