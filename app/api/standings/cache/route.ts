import { NextResponse } from "next/server";
import { adminDb } from "@/lib/firebaseAdmin";
import { requireUser } from "@/lib/requireUser";
import {
  cacheContainsPickSelections,
  deriveSeasonChartFromCache,
  deriveSeasonStandingsFromCache,
  deriveWeekStandingsFromCache,
} from "@/lib/standingsWeeklyCache";
import { ensureSeasonStandingsCache } from "@/lib/standingsWeeklyCacheStore";
import { visibleSessionDirectory } from "@/lib/standingsCacheSession";
import { isRoundInStandings } from "@/lib/standingsScope";
import { reviveSessionRound, reviveSessionSeason } from "@/lib/standingsCacheSession";

export const runtime = "nodejs";

async function defaultSeasonId(db: FirebaseFirestore.Firestore, requested: string) {
  if (requested) return requested;
  const live = await db.collection("seasons").doc("nfl-2026").get();
  if (live.exists) return live.id;
  const seasons = await db.collection("seasons").limit(1).get();
  return seasons.docs[0]?.id || "";
}

export async function GET(request: Request) {
  try {
    await requireUser(request);
    const url = new URL(request.url);
    const requestedSeasonId = url.searchParams.get("seasonId")?.trim() || "";
    const requestedRoundId = url.searchParams.get("roundId")?.trim() || "";

    const db = adminDb();
    const seasonId = await defaultSeasonId(db, requestedSeasonId);
    if (!seasonId) {
      return NextResponse.json({ error: "seasonId is required." }, { status: 400 });
    }

    const ensured = await ensureSeasonStandingsCache(db, seasonId);
    if (ensured.weeks.some(week => cacheContainsPickSelections(week))) {
      return NextResponse.json({ error: "Standings cache failed a privacy check." }, { status: 500 });
    }

    const session = ensured.meta.session;
    if (!session) {
      return NextResponse.json({ error: "Standings cache is unavailable." }, { status: 503 });
    }

    const profiles = visibleSessionDirectory(session.directory);
    const seasonMap = Object.fromEntries(
      session.seasons.map(season => [season.id, reviveSessionSeason(season)])
    );
    const availableRounds = session.rounds
      .filter(round => {
        const season = seasonMap[round.seasonId];
        if (!season) return false;
        const week = ensured.weeks.find(item => item.roundId === round.id);
        if (round.seasonId === seasonId && (!week || !week.gamesInWeek)) return false;
        return isRoundInStandings(reviveSessionRound(round), season);
      })
      .sort((a, b) => {
        const ay = seasonMap[a.seasonId]?.year ?? 0;
        const by = seasonMap[b.seasonId]?.year ?? 0;
        return by - ay || b.number - a.number;
      });

    const roundId =
      requestedRoundId && availableRounds.some(round => round.id === requestedRoundId)
        ? requestedRoundId
        : availableRounds.find(round => round.seasonId === seasonId)?.id || availableRounds[0]?.id || "";
    const week = roundId ? ensured.weeks.find(item => item.roundId === roundId) : null;
    const weekStandings = week
      ? deriveWeekStandingsFromCache({ cache: week, profiles })
      : [];
    const seasonStandings = deriveSeasonStandingsFromCache({
      weeks: ensured.weeks,
      profiles,
    });
    const chart = deriveSeasonChartFromCache({
      weeks: ensured.weeks,
      profiles,
      selectedChartPlayers: profiles.map(profile => profile.id),
    });
    const weekPickCounts = Object.fromEntries(
      (week ? weekStandings : []).map(row => [row.id, row.submittedPicks || 0])
    );
    const weeks = ensured.weeks.map(item => ({
      roundId: item.roundId,
      weekNumber: item.weekNumber,
      roundState: item.roundState,
      weekCompleted: item.weekCompleted,
      gamesInWeek: item.gamesInWeek,
      games: item.games || [],
      weekStandings: deriveWeekStandingsFromCache({ cache: item, profiles }),
      weekPickCounts: Object.fromEntries(
        deriveWeekStandingsFromCache({ cache: item, profiles }).map(row => [row.id, row.submittedPicks || 0])
      ),
    }));

    return NextResponse.json({
      meta: {
        schemaVersion: ensured.meta.schemaVersion,
        seasonId: ensured.meta.seasonId,
        revision: ensured.meta.revision,
        pendingCount: ensured.meta.pendingCount,
      },
      recovered: ensured.recovered,
      seasonId,
      roundId,
      directory: profiles,
      seasons: session.seasons,
      rounds: session.rounds,
      teams: session.teams,
      publishedRecap: session.publishedRecap,
      weeks,
      weekStandings,
      seasonStandings,
      chart,
      weekPickCounts,
      weekCompleted: week?.weekCompleted === true,
      cache: ensured.tally,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error?.message || "Could not load standings cache." },
      { status: error?.status || 500 }
    );
  }
}
