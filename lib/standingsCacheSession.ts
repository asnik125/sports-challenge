import type { Firestore } from "firebase-admin/firestore";
import { selectLatestPublishedRecap, type SeasonRecapCandidate } from "./seasonStandingsRecap";
import { visibleStandingsProfiles } from "./standingsView";

export type CachedMillis = { toMillis: () => number };

export type StandingsSessionDirectoryPlayer = {
  id: string;
  displayName: string;
  role: "player" | "admin";
  hidden: boolean;
  deleted: boolean;
};

export type StandingsSessionSeason = {
  id: string;
  year: number;
  mode: string;
  leagueId?: string;
  name?: string;
  active?: boolean;
  testNowMs: number | null;
};

export type StandingsSessionRound = {
  id: string;
  seasonId: string;
  number: number;
  name: string;
  published: boolean;
  testOpenAtMs: number | null;
};

export type StandingsSessionTeam = {
  id: string;
  name: string;
  abbreviation: string;
  leagueId?: string;
};

export type StandingsSessionGame = {
  id: string;
  seasonId: string;
  roundId: string;
  awayTeamId: string;
  homeTeamId: string;
  awayScore: number | null;
  homeScore: number | null;
  status?: string;
  startTimeMs: number;
  resultRevealAtMs: number | null;
  historicalFinal?: boolean;
  historicalAwayScore?: number | null;
  historicalHomeScore?: number | null;
  source?: string;
};

export type StandingsSessionSnapshot = {
  testToolsEnabled: boolean;
  directory: StandingsSessionDirectoryPlayer[];
  seasons: StandingsSessionSeason[];
  rounds: StandingsSessionRound[];
  teams: StandingsSessionTeam[];
  publishedRecap: { text: string; weekLabel: string; roundId: string } | null;
  recapFingerprint: string;
};

export function publishedRecapFingerprint(
  recaps: Array<{
    id: string;
    status?: unknown;
    publishedText?: unknown;
    publishedTone?: unknown;
  }>
) {
  return recaps
    .map(recap =>
      [
        recap.id,
        typeof recap.status === "string" ? recap.status : "",
        typeof recap.publishedText === "string" ? recap.publishedText : "",
        typeof recap.publishedTone === "string" ? recap.publishedTone : "",
      ].join("\u0001")
    )
    .sort()
    .join("\u0002");
}

function millis(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (value && typeof (value as { toMillis?: () => number }).toMillis === "function") {
    return (value as { toMillis: () => number }).toMillis();
  }
  return null;
}

export function serializeStandingsGame(game: Record<string, unknown> & { id: string }): StandingsSessionGame {
  const serialized: StandingsSessionGame = {
    id: game.id,
    seasonId: String(game.seasonId || ""),
    roundId: String(game.roundId || ""),
    awayTeamId: String(game.awayTeamId || ""),
    homeTeamId: String(game.homeTeamId || ""),
    awayScore: game.awayScore == null ? null : Number(game.awayScore),
    homeScore: game.homeScore == null ? null : Number(game.homeScore),
    startTimeMs: millis(game.startTime) ?? Number(game.startTimeMs || 0),
    resultRevealAtMs: millis(game.resultRevealAt) ?? (game.resultRevealAtMs == null ? null : Number(game.resultRevealAtMs)),
    historicalFinal: game.historicalFinal === true,
    historicalAwayScore: game.historicalAwayScore == null ? null : Number(game.historicalAwayScore),
    historicalHomeScore: game.historicalHomeScore == null ? null : Number(game.historicalHomeScore),
  };
  if (typeof game.status === "string") serialized.status = game.status;
  if (typeof game.source === "string") serialized.source = game.source;
  return serialized;
}

export function reviveMillis(ms: number | null | undefined): CachedMillis | null {
  if (typeof ms !== "number" || !Number.isFinite(ms)) return null;
  return { toMillis: () => ms };
}

export function reviveSessionSeason(season: StandingsSessionSeason) {
  return {
    ...season,
    testNow: reviveMillis(season.testNowMs),
  };
}

export function reviveSessionRound(round: StandingsSessionRound) {
  return {
    ...round,
    testOpenAt: reviveMillis(round.testOpenAtMs),
  };
}

export function reviveSessionGame(game: StandingsSessionGame) {
  return {
    ...game,
    startTime: reviveMillis(game.startTimeMs) || { toMillis: () => 0 },
    resultRevealAt: reviveMillis(game.resultRevealAtMs),
  };
}

export async function loadStandingsSessionSnapshot(
  db: Firestore,
  seasonId: string
): Promise<StandingsSessionSnapshot> {
  const [settingsSnap, profilesSnap, seasonsSnap, roundsSnap, teamsSnap, recapsSnap] = await Promise.all([
    db.collection("settings").doc("app").get(),
    db.collection("profiles").get(),
    db.collection("seasons").get(),
    db.collection("rounds").get(),
    db.collection("teams").get(),
    db.collection("weeklyRecaps").get(),
  ]);

  const testToolsEnabled = settingsSnap.exists
    ? settingsSnap.data()?.testToolsEnabled === true
    : true;
  const directory = profilesSnap.docs.map(doc => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      displayName: String(data.displayName || ""),
      role: data.role === "admin" ? "admin" as const : "player" as const,
      hidden: data.hidden === true,
      deleted: data.deleted === true,
    };
  });
  const seasons = seasonsSnap.docs
    .map(doc => {
      const data = doc.data() || {};
      const season: StandingsSessionSeason = {
        id: doc.id,
        year: Number(data.year) || 0,
        mode: data.mode === "test" ? "test" : "live",
        active: data.active === true,
        testNowMs: millis(data.testNow),
      };
      if (typeof data.leagueId === "string") season.leagueId = data.leagueId;
      if (typeof data.name === "string") season.name = data.name;
      return season;
    })
    .filter(season => testToolsEnabled || season.mode !== "test")
    .sort((a, b) => b.year - a.year);
  const rounds = roundsSnap.docs.map(doc => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      seasonId: String(data.seasonId || ""),
      number: Number(data.number) || 0,
      name: String(data.name || ""),
      published: data.published === true,
      testOpenAtMs: millis(data.testOpenAt),
    };
  });
  const teams = teamsSnap.docs.map(doc => {
    const data = doc.data() || {};
    const team: StandingsSessionTeam = {
      id: doc.id,
      name: String(data.name || doc.id),
      abbreviation: String(data.abbreviation || ""),
    };
    if (typeof data.leagueId === "string") team.leagueId = data.leagueId;
    return team;
  });

  const seasonRounds = rounds.filter(round => round.seasonId === seasonId);
  const recapById = Object.fromEntries(recapsSnap.docs.map(doc => [doc.id, doc.data() || {}]));
  const season = seasons.find(item => item.id === seasonId);
  const candidates: SeasonRecapCandidate[] = seasonRounds.map(round => {
    const data = recapById[round.id] || {};
    return {
      roundId: round.id,
      weekNumber: Number(round.number) || 0,
      year: Number(season?.year) || 0,
      weekLabel: round.name || `Week ${round.number}`,
      status: typeof data.status === "string" ? data.status : null,
      publishedText: typeof data.publishedText === "string" ? data.publishedText : null,
      publishedTone: typeof data.publishedTone === "string" ? data.publishedTone : null,
    };
  });
  const latest = selectLatestPublishedRecap(candidates);

  return {
    testToolsEnabled,
    directory,
    seasons,
    rounds,
    teams,
    publishedRecap: latest
      ? { text: latest.text, weekLabel: latest.weekLabel, roundId: latest.roundId }
      : null,
    recapFingerprint: publishedRecapFingerprint(
      recapsSnap.docs.map(doc => ({ id: doc.id, ...(doc.data() || {}) }))
    ),
  };
}

export function visibleSessionDirectory(directory: StandingsSessionDirectoryPlayer[]) {
  return visibleStandingsProfiles(directory);
}
