import { planProductionBackupBudget } from "./quotaBudget";

function requiredNumber(name: string): number {
  const raw = process.env[name];
  if (raw == null || raw === "") throw new Error(`${name} is required.`);
  return Number(raw);
}

function optionalNumber(name: string): number | undefined {
  const raw = process.env[name];
  if (raw == null || raw === "") return undefined;
  return Number(raw);
}

const plan = planProductionBackupBudget({
  monitoredUsedReads: requiredNumber("BACKUP_MONITORED_USED_READS"),
  baselineUsedReads: optionalNumber("BACKUP_BASELINE_USED_READS"),
  unmonitoredReads: optionalNumber("BACKUP_UNMONITORED_READS"),
});

console.log(
  JSON.stringify(
    {
      ok: true,
      accountedUsedReads: plan.accountedUsedReads,
      remainingReads: plan.remainingReads,
      startGatePassed: plan.startGatePassed,
      effectiveBudget: plan.effectiveBudget,
      remainingAfterFullBudget: plan.remainingAfterFullBudget,
      minRemainingToStart: plan.minRemainingToStart,
      minPostBackupReserve: plan.minPostBackupReserve,
      maxBackupBudget: plan.maxBackupBudget,
    },
    null,
    2
  )
);
