import { NextRequest, NextResponse } from "next/server";

type Competitor = {
  homeAway?: "home" | "away";
  score?: string;
  team?: { abbreviation?: string; displayName?: string };
};

type Competition = {
  date?: string;
  competitors?: Competitor[];
  status?: { type?: { completed?: boolean; name?: string; state?: string } };
};

type EspnEvent = {
  id?: string;
  date?: string;
  competitions?: Competition[];
};

function asInt(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

export async function GET(request: NextRequest) {
  const year = asInt(request.nextUrl.searchParams.get("year"), new Date().getFullYear());
  const week = asInt(request.nextUrl.searchParams.get("week"), 1);

  if (year < 2000 || year > 2100 || week < 1 || week > 18) {
    return NextResponse.json({ error: "Invalid NFL season year or week." }, { status: 400 });
  }

  const url = `https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard?dates=${year}&seasontype=2&week=${week}`;

  try {
    const response = await fetch(url, {
      headers: { Accept: "application/json", "User-Agent": "Sports-Challenge/0.3.1" },
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json({ error: `Schedule provider returned ${response.status}.` }, { status: 502 });
    }

    const payload = await response.json();
    const events: EspnEvent[] = Array.isArray(payload?.events) ? payload.events : [];

    const games = events.map((event) => {
      const competition = event.competitions?.[0];
      const away = competition?.competitors?.find(c => c.homeAway === "away");
      const home = competition?.competitors?.find(c => c.homeAway === "home");
      const startTime = competition?.date || event.date;
      if (!event.id || !startTime || !away?.team?.abbreviation || !home?.team?.abbreviation) return null;

      const completed = competition?.status?.type?.completed === true;
      const awayScore = completed && away.score !== undefined ? Number(away.score) : null;
      const homeScore = completed && home.score !== undefined ? Number(home.score) : null;

      return {
        source: "espn",
        sourceEventId: event.id,
        awayAbbreviation: away.team.abbreviation.toUpperCase(),
        awayName: away.team.displayName || away.team.abbreviation,
        homeAbbreviation: home.team.abbreviation.toUpperCase(),
        homeName: home.team.displayName || home.team.abbreviation,
        startTime,
        historicalFinal: completed,
        historicalAwayScore: Number.isFinite(awayScore) ? awayScore : null,
        historicalHomeScore: Number.isFinite(homeScore) ? homeScore : null,
      };
    }).filter(Boolean);

    return NextResponse.json({ league: "NFL", year, week, games });
  } catch (error) {
    console.error("NFL schedule provider failed:", error);
    return NextResponse.json({ error: "Could not load NFL schedule." }, { status: 502 });
  }
}
