import {
  DEFAULT_PRODUCTION_READ_BUDGET,
  MIN_POST_BACKUP_RESERVE_READS,
  MIN_REMAINING_READS_TO_START,
  SPARK_DAILY_READ_QUOTA,
} from "./constants";

export type AccountedUsage = {
  monitoredUsedReads: number;
  baselineUsedReads: number | null;
  unmonitoredReads: number;
  accountedUsedReads: number;
  remainingReads: number;
  dailyQuota: number;
};

export type ProductionBudgetPlan = {
  dailyQuota: number;
  accountedUsedReads: number;
  remainingReads: number;
  startGatePassed: boolean;
  maxBackupBudget: number;
  minRemainingToStart: number;
  minPostBackupReserve: number;
  effectiveBudget: number;
  remainingAfterFullBudget: number;
};

function asNonNegativeInt(value: number, label: string): number {
  if (!Number.isFinite(value) || value < 0 || Math.floor(value) !== value) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  return value;
}

export function accountUsedReads(opts: {
  monitoredUsedReads: number;
  baselineUsedReads?: number;
  unmonitoredReads?: number;
  dailyQuota?: number;
}): AccountedUsage {
  const dailyQuota = asNonNegativeInt(opts.dailyQuota ?? SPARK_DAILY_READ_QUOTA, "dailyQuota");
  const monitoredUsedReads = asNonNegativeInt(opts.monitoredUsedReads, "monitoredUsedReads");
  const unmonitoredReads = asNonNegativeInt(opts.unmonitoredReads ?? 0, "unmonitoredReads");
  const baselineUsedReads =
    opts.baselineUsedReads == null
      ? null
      : asNonNegativeInt(opts.baselineUsedReads, "baselineUsedReads");

  // If monitoring has not caught up, keep the known baseline plus unmonitored reads.
  // If monitoring has caught up or live traffic increased usage, trust the higher value.
  const accountedUsedReads =
    baselineUsedReads == null
      ? monitoredUsedReads + unmonitoredReads
      : Math.max(monitoredUsedReads, baselineUsedReads + unmonitoredReads);

  return {
    monitoredUsedReads,
    baselineUsedReads,
    unmonitoredReads,
    accountedUsedReads,
    remainingReads: Math.max(0, dailyQuota - accountedUsedReads),
    dailyQuota,
  };
}

export function resolveProductionBackupBudget(opts: {
  remainingReads: number;
  dailyQuota?: number;
  accountedUsedReads?: number;
  maxBackupBudget?: number;
  minRemainingToStart?: number;
  minPostBackupReserve?: number;
}): ProductionBudgetPlan {
  const dailyQuota = asNonNegativeInt(opts.dailyQuota ?? SPARK_DAILY_READ_QUOTA, "dailyQuota");
  const remainingReads = asNonNegativeInt(opts.remainingReads, "remainingReads");
  const accountedUsedReads = asNonNegativeInt(
    opts.accountedUsedReads ?? Math.max(0, dailyQuota - remainingReads),
    "accountedUsedReads"
  );
  const maxBackupBudget = asNonNegativeInt(
    opts.maxBackupBudget ?? DEFAULT_PRODUCTION_READ_BUDGET,
    "maxBackupBudget"
  );
  const minRemainingToStart = asNonNegativeInt(
    opts.minRemainingToStart ?? MIN_REMAINING_READS_TO_START,
    "minRemainingToStart"
  );
  const minPostBackupReserve = asNonNegativeInt(
    opts.minPostBackupReserve ?? MIN_POST_BACKUP_RESERVE_READS,
    "minPostBackupReserve"
  );

  const startGatePassed = remainingReads >= minRemainingToStart;
  if (!startGatePassed) {
    throw new Error(
      `Production backup start gate failed: ${remainingReads} remaining reads is below ${minRemainingToStart}.`
    );
  }

  const reserveLimitedBudget = remainingReads - minPostBackupReserve;
  if (reserveLimitedBudget <= 0) {
    throw new Error(
      `Production backup cannot preserve the ${minPostBackupReserve}-read live-app reserve.`
    );
  }

  const effectiveBudget = Math.min(maxBackupBudget, reserveLimitedBudget);
  const remainingAfterFullBudget = remainingReads - effectiveBudget;
  if (remainingAfterFullBudget < minPostBackupReserve) {
    throw new Error(
      `Production backup would leave ${remainingAfterFullBudget} reads, below the ${minPostBackupReserve}-read reserve.`
    );
  }

  return {
    dailyQuota,
    accountedUsedReads,
    remainingReads,
    startGatePassed,
    maxBackupBudget,
    minRemainingToStart,
    minPostBackupReserve,
    effectiveBudget,
    remainingAfterFullBudget,
  };
}

export function planProductionBackupBudget(opts: {
  monitoredUsedReads: number;
  baselineUsedReads?: number;
  unmonitoredReads?: number;
  dailyQuota?: number;
  maxBackupBudget?: number;
}): ProductionBudgetPlan {
  const usage = accountUsedReads(opts);
  return resolveProductionBackupBudget({
    remainingReads: usage.remainingReads,
    dailyQuota: usage.dailyQuota,
    accountedUsedReads: usage.accountedUsedReads,
    maxBackupBudget: opts.maxBackupBudget,
  });
}
