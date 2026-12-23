import { NextRequest, NextResponse } from "next/server";
import { toIsoKickoff } from "@/lib/easternKickoff";

type NflverseRow = {
  game_id: string;
  season: string;
  game_type: string;
  week: string;
  gameday: string;
  gametime: string;
  away_team: string;
  home_team: string;
  away_score: string;
  home_score: string;
};

function normalizeTeamAbbreviation(abbreviation: string) {
  const value = abbreviation.toUpperCase();

  if (value === "LA") return "LAR";
  if (value === "WAS") return "WSH";

  return value;
}

function asInt(value: string | null, fallback: number) {
  const parsed = Number(value);
  return Number.isInteger(parsed) ? parsed : fallback;
}

function parseCsvLine(line: string) {
  const result: string[] = [];
  let current = "";
  let quoted = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];

    if (char === '"') {
      if (quoted && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        quoted = !quoted;
      }
    } else if (char === "," && !quoted) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }

  result.push(current);
  return result;
}

function parseCsv(text: string): NflverseRow[] {
  const lines = text.trim().split(/\r?\n/);
  if (lines.length < 2) return [];

  const headers = parseCsvLine(lines[0]);

  return lines.slice(1).map(line => {
    const values = parseCsvLine(line);
    const row: Record<string, string> = {};

    headers.forEach((header, index) => {
      row[header] = values[index] ?? "";
    });

    return row as NflverseRow;
  });
}

export async function GET(request: NextRequest) {
  const year = asInt(
    request.nextUrl.searchParams.get("year"),
    new Date().getFullYear()
  );
  const week = asInt(request.nextUrl.searchParams.get("week"), 1);

  if (year < 2000 || year > 2100 || week < 1 || week > 18) {
    return NextResponse.json(
      { error: "Invalid NFL season year or week." },
      { status: 400 }
    );
  }

  const qaMock =
    process.env.NEXT_PUBLIC_USE_FIREBASE_EMULATOR === "true" &&
    String(process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || process.env.FIREBASE_ADMIN_PROJECT_ID || "").startsWith("demo-");
  if (qaMock) {
    const games = Array.from({ length: 16 }, (_, gameIndex) => {
      const completed = week < 17 || gameIndex === 0;
      return {
        source: "nflverse",
        sourceEventId: `${year}_${String(week).padStart(2, "0")}_${gameIndex}`,
        awayAbbreviation: "ARI",
        awayName: "ARI",
        homeAbbreviation: "ATL",
        homeName: "ATL",
        startTime: new Date(Date.now() - (week < 17 ? 24 : 12) * 60 * 60 * 1000).toISOString(),
        historicalFinal: completed,
        historicalAwayScore: completed ? 24 : null,
        historicalHomeScore: completed ? 17 : null,
      };
    });
    return NextResponse.json({
      league: "NFL",
      provider: "qa-mock",
      year,
      week,
      games,
    });
  }

  const url =
    "https://raw.githubusercontent.com/nflverse/nfldata/master/data/games.csv";

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "text/csv",
      },
      cache: "no-store",
    });

    if (!response.ok) {
      return NextResponse.json(
        { error: `Schedule provider returned ${response.status}.` },
        { status: 502 }
      );
    }

    const csv = await response.text();
    const rows = parseCsv(csv);

    const games = rows
      .filter(
        row =>
          Number(row.season) === year &&
          row.game_type === "REG" &&
          Number(row.week) === week
      )
      .map(row => {
        const startTime = toIsoKickoff(row.gameday, row.gametime);
        if (!startTime || !row.game_id || !row.away_team || !row.home_team) {
          return null;
        }

        const awayScore =
          row.away_score !== "" ? Number(row.away_score) : null;

        const homeScore =
          row.home_score !== "" ? Number(row.home_score) : null;

        const completed =
          Number.isFinite(awayScore) && Number.isFinite(homeScore);

        return {
          source: "nflverse",
          sourceEventId: row.game_id,
          awayAbbreviation: normalizeTeamAbbreviation(row.away_team),
          awayName: normalizeTeamAbbreviation(row.away_team),
          homeAbbreviation: normalizeTeamAbbreviation(row.home_team),
          homeName: normalizeTeamAbbreviation(row.home_team),
          startTime,
          historicalFinal: completed,
          historicalAwayScore: completed ? awayScore : null,
          historicalHomeScore: completed ? homeScore : null,
        };
      })
      .filter(Boolean);

    return NextResponse.json({
      league: "NFL",
      provider: "nflverse",
      year,
      week,
      games,
    });
  } catch (error) {
    console.error("NFL schedule provider failed:", error);

    return NextResponse.json(
      { error: "Could not load NFL schedule." },
      { status: 502 }
    );
  }
}