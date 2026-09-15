/** Candidate shape for selecting which published recap Standings → Season shows. */
export type SeasonRecapCandidate = {
  roundId: string;
  weekNumber: number;
  weekLabel: string;
  /** Season year for cross-season ordering; optional. */
  year?: number;
  status?: string | null;
  publishedText?: string | null;
  publishedTone?: string | null;
};

export type LatestPublishedRecap = {
  roundId: string;
  weekNumber: number;
  weekLabel: string;
  text: string;
  tone: string | null;
};

/**
 * Pick the latest published weekly recap by year, then week number.
 * Independent of which week is selected in the Standings dropdown.
 */
export function selectLatestPublishedRecap(
  candidates: SeasonRecapCandidate[]
): LatestPublishedRecap | null {
  const published = candidates
    .filter(
      c =>
        c.status === "published" &&
        typeof c.publishedText === "string" &&
        c.publishedText.trim().length > 0
    )
    .sort(
      (a, b) =>
        (b.year ?? 0) - (a.year ?? 0) ||
        b.weekNumber - a.weekNumber ||
        a.roundId.localeCompare(b.roundId)
    );

  const top = published[0];
  if (!top || typeof top.publishedText !== "string") return null;

  return {
    roundId: top.roundId,
    weekNumber: top.weekNumber,
    weekLabel: top.weekLabel,
    text: top.publishedText.trim(),
    tone: typeof top.publishedTone === "string" ? top.publishedTone : null,
  };
}

/** Player-facing week label never includes generation tone. */
export function formatPlayerRecapWeekLabel(
  weekLabel: string,
  _tone?: string | null
): string {
  return weekLabel;
}

/** Admin surfaces may append tone for internal review. */
export function formatAdminRecapWeekLabel(
  weekLabel: string,
  tone?: string | null
): string {
  return tone ? `${weekLabel} · ${tone}` : weekLabel;
}

/** Deterministic Season kickoff copy when no published weekly recap exists yet. */
export function buildSeasonKickoffCopy(
  year: number | string,
  playerCount: number
): { title: string; body: string } {
  const count = Math.max(0, Math.floor(Number(playerCount) || 0));
  const playersPhrase =
    count === 1 ? "1 player is competing" : `${count} players are competing`;
  return {
    title: "Season kickoff",
    body: `The ${year} season is underway! ${playersPhrase}. Make your Week 1 picks and let the games begin.`,
  };
}
