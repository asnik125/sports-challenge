"use client";

import { formatAdminRecapWeekLabel, formatPlayerRecapWeekLabel } from "@/lib/seasonStandingsRecap";

type Props = {
  weekLabel: string;
  text: string;
  tone?: string | null;
  /** When true, append generation tone (Admin-only). Players never see tone. */
  showTone?: boolean;
};

export function WeeklyStandingsRecap({
  weekLabel,
  text,
  tone,
  showTone = false,
}: Props) {
  const label = showTone
    ? formatAdminRecapWeekLabel(weekLabel, tone)
    : formatPlayerRecapWeekLabel(weekLabel, tone);

  return (
    <div className="card weekly-standings-recap stack">
      <div>
        <h2 style={{ marginBottom: 4 }}>Weekly recap</h2>
        <div className="muted">{label}</div>
      </div>
      <div className="weekly-standings-recap-body">{text}</div>
      <div className="weekly-standings-recap-disclosure muted">AI-generated weekly recap</div>
    </div>
  );
}
