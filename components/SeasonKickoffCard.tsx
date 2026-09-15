"use client";

import { buildSeasonKickoffCopy } from "@/lib/seasonStandingsRecap";

type Props = {
  year: number | string;
  playerCount: number;
};

/** Deterministic non-AI card shown before any weekly recap is published. */
export function SeasonKickoffCard({ year, playerCount }: Props) {
  const { title, body } = buildSeasonKickoffCopy(year, playerCount);
  return (
    <div className="card weekly-standings-recap season-kickoff-card stack">
      <div>
        <h2 style={{ marginBottom: 4 }}>{title}</h2>
      </div>
      <div className="weekly-standings-recap-body">{body}</div>
    </div>
  );
}
