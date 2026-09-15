import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  assertRecapGenerationAllowed,
  buildWeeklyRecapFacts,
  type RecapGame,
  type RecapRound,
} from "../lib/weeklyRecapFacts";
import { buildWeeklyRecapPrompt } from "../lib/weeklyRecapOpenAI";

const seasonId = "season-recap-test";
const liveSeason = { mode: "live" as const };

function ts(ms: number) {
  return { toMillis: () => ms };
}

function makeRound(partial: Partial<RecapRound> & { id: string; number: number }): RecapRound {
  return {
    seasonId,
    published: true,
    name: `Week ${partial.number}`,
    ...partial,
  };
}

function makeGame(partial: {
  id: string;
  roundId: string;
  status: string;
  awayScore: number | null;
  homeScore: number | null;
  startMs?: number;
  revealMs?: number;
}): RecapGame {
  const startMs = partial.startMs ?? Date.UTC(2025, 8, 7, 17);
  return {
    id: partial.id,
    seasonId,
    roundId: partial.roundId,
    awayTeamId: "away",
    homeTeamId: "home",
    status: partial.status,
    awayScore: partial.awayScore,
    homeScore: partial.homeScore,
    startTime: ts(startMs),
    resultRevealAt: ts(partial.revealMs ?? startMs + 4 * 60 * 60 * 1000),
  };
}

describe("Weekly recap generation gate", () => {
  const round = makeRound({ id: "r1", number: 1 });
  const pastStart = Date.now() - 48 * 60 * 60 * 1000;
  const pastReveal = Date.now() - 24 * 60 * 60 * 1000;
  const futureReveal = Date.now() + 24 * 60 * 60 * 1000;

  it("COMPLETED + all games final → generation allowed", () => {
    const games = [
      makeGame({
        id: "g1",
        roundId: "r1",
        status: "final",
        awayScore: 21,
        homeScore: 14,
        startMs: pastStart,
        revealMs: pastReveal,
      }),
      makeGame({
        id: "g2",
        roundId: "r1",
        status: "final",
        awayScore: 10,
        homeScore: 17,
        startMs: pastStart + 1000,
        revealMs: pastReveal,
      }),
    ];
    assert.equal(assertRecapGenerationAllowed(round, games, liveSeason).ok, true);
  });

  it("COMPLETED + one non-final game → generation rejected", () => {
    const games = [
      makeGame({
        id: "g1",
        roundId: "r1",
        status: "final",
        awayScore: 21,
        homeScore: 14,
        startMs: pastStart,
        revealMs: pastReveal,
      }),
      makeGame({
        id: "g2",
        roundId: "r1",
        status: "scheduled",
        awayScore: null,
        homeScore: null,
        startMs: pastStart + 1000,
        revealMs: pastReveal,
      }),
    ];
    const gate = assertRecapGenerationAllowed(round, games, liveSeason);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.match(gate.reason, /1 game does not have a final result yet/);
  });

  it("COMPLETED + final tied game → generation allowed", () => {
    const games = [
      makeGame({
        id: "g1",
        roundId: "r1",
        status: "final",
        awayScore: 17,
        homeScore: 17,
        startMs: pastStart,
        revealMs: pastReveal,
      }),
    ];
    assert.equal(assertRecapGenerationAllowed(round, games, liveSeason).ok, true);
  });

  it("not COMPLETED + all games final → generation rejected", () => {
    const games = [
      makeGame({
        id: "g1",
        roundId: "r1",
        status: "final",
        awayScore: 21,
        homeScore: 14,
        startMs: pastStart,
        revealMs: futureReveal,
      }),
    ];
    const gate = assertRecapGenerationAllowed(round, games, liveSeason);
    assert.equal(gate.ok, false);
    if (!gate.ok) assert.match(gate.reason, /not COMPLETED/);
  });
});

describe("Weekly recap facts", () => {
  const pastStart = Date.UTC(2025, 8, 7, 17);
  const pastReveal = Date.UTC(2025, 8, 7, 21);
  const effectiveNow = Date.UTC(2025, 8, 14, 12);

  const round1 = makeRound({ id: "r1", number: 1 });
  const round2 = makeRound({ id: "r2", number: 2 });

  const week1Games = [
    makeGame({
      id: "w1g1",
      roundId: "r1",
      status: "final",
      awayScore: 20,
      homeScore: 10,
      startMs: pastStart,
      revealMs: pastReveal,
    }),
    makeGame({
      id: "w1g2",
      roundId: "r1",
      status: "final",
      awayScore: 7,
      homeScore: 14,
      startMs: pastStart + 1000,
      revealMs: pastReveal,
    }),
  ];

  const week2Games = [
    makeGame({
      id: "w2g1",
      roundId: "r2",
      status: "final",
      awayScore: 24,
      homeScore: 17,
      startMs: Date.UTC(2025, 8, 14, 17),
      revealMs: Date.UTC(2025, 8, 14, 21),
    }),
    makeGame({
      id: "w2g2",
      roundId: "r2",
      status: "final",
      awayScore: 3,
      homeScore: 27,
      startMs: Date.UTC(2025, 8, 14, 17) + 1000,
      revealMs: Date.UTC(2025, 8, 14, 21),
    }),
  ];

  const profiles = [
    { id: "alice", displayName: "Alice" },
    { id: "bob", displayName: "Bob" },
    { id: "cara", displayName: "Cara" },
  ];

  it("Week 1 facts have no previous-week movement", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1, round2],
      profiles,
      games: [...week1Games, ...week2Games],
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "alice", gameId: "w1g2", selectedTeamId: "home" },
        { userId: "bob", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "bob", gameId: "w1g2", selectedTeamId: "away" },
      ],
      effectiveNow: pastReveal + 1000,
    });

    assert.equal(facts.weekNumber, 1);
    assert.equal(facts.previousSeasonStandings, null);
    assert.equal(facts.seasonLeaderChanged, null);
    assert.equal(facts.biggestClimb, null);
    assert.ok(facts.notableSignals.includes("week_one_no_prior_movement"));
    assert.deepEqual(
      facts.weeklyWinners.players.map(w => w.displayName).sort(),
      ["Alice"]
    );
    assert.equal(facts.weeklyWinners.tied, false);
  });

  it("Week 2+ includes ranking movement", () => {
    const facts = buildWeeklyRecapFacts({
      round: round2,
      season: liveSeason,
      seasonRounds: [round1, round2],
      profiles,
      games: [...week1Games, ...week2Games],
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "alice", gameId: "w1g2", selectedTeamId: "away" },
        { userId: "bob", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "bob", gameId: "w1g2", selectedTeamId: "away" },
        { userId: "alice", gameId: "w2g1", selectedTeamId: "home" },
        { userId: "alice", gameId: "w2g2", selectedTeamId: "away" },
        { userId: "bob", gameId: "w2g1", selectedTeamId: "away" },
        { userId: "bob", gameId: "w2g2", selectedTeamId: "home" },
      ],
      effectiveNow: Date.UTC(2025, 8, 15, 12),
    });

    assert.equal(facts.weekNumber, 2);
    assert.ok(facts.previousSeasonStandings);
    assert.equal(facts.seasonLeaderChanged, true);
    assert.ok(facts.biggestClimb);
    assert.equal(facts.biggestClimb?.displayName, "Bob");
    assert.ok((facts.biggestClimb?.delta || 0) > 0);
    assert.ok(facts.seasonLeaders.players.some(l => l.displayName === "Bob"));
  });

  it("tied weekly winners share equal points", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles,
      games: week1Games,
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "alice", gameId: "w1g2", selectedTeamId: "away" },
        { userId: "bob", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "bob", gameId: "w1g2", selectedTeamId: "home" },
      ],
      effectiveNow,
    });
    assert.equal(facts.weeklyWinners.tied, true);
    assert.equal(facts.weeklyWinners.count, 2);
    assert.deepEqual(
      facts.weeklyWinners.players.map(w => w.displayName).sort(),
      ["Alice", "Bob"]
    );
  });

  it("five identical leaders remain five tied/co-leaders; display order is not unique leadership", () => {
    const five = [
      { id: "joan", displayName: "Joan" },
      { id: "p2", displayName: "Zed" },
      { id: "p3", displayName: "Amy" },
      { id: "p4", displayName: "Bea" },
      { id: "p5", displayName: "Cal" },
    ];
    // Both games: away wins first, home wins second. Each player picks both correctly → 2 pts.
    const picks = five.flatMap(p => [
      { userId: p.id, gameId: "w1g1", selectedTeamId: "away" },
      { userId: p.id, gameId: "w1g2", selectedTeamId: "home" },
    ]);
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles: five,
      games: week1Games,
      picks,
      effectiveNow,
    });

    assert.equal(facts.seasonLeaders.tied, true);
    assert.equal(facts.seasonLeaders.count, 5);
    assert.equal(facts.seasonLeaders.points, 2);
    assert.equal(facts.closeRaceAtTop, null);
    assert.ok(facts.notableSignals.includes("tied_season_leaders"));
    // First display-sorted name must not be presented as sole leader in facts.
    assert.ok(facts.seasonLeaders.players.length === 5);
    const prompt = buildWeeklyRecapPrompt(facts, "balanced");
    assert.match(prompt.instructions, /tied:true/);
    assert.match(prompt.instructions, /zero points separate/i);
    assert.ok(prompt.input.includes('"tied":true'));
    assert.ok(prompt.input.includes('"count":5'));
  });

  it("two identical lowest active performances remain joint-low", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles: [
        { id: "alice", displayName: "Alice" },
        { id: "marco", displayName: "Marco" },
        { id: "packer", displayName: "Packer Love Squadron" },
      ],
      games: week1Games,
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "alice", gameId: "w1g2", selectedTeamId: "home" },
        { userId: "marco", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "marco", gameId: "w1g2", selectedTeamId: "away" },
        { userId: "packer", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "packer", gameId: "w1g2", selectedTeamId: "away" },
      ],
      effectiveNow,
    });

    assert.ok(facts.worstActiveWeekly);
    assert.equal(facts.worstActiveWeekly?.tied, true);
    assert.equal(facts.worstActiveWeekly?.count, 2);
    assert.deepEqual(
      facts.worstActiveWeekly?.players.map(p => p.displayName).sort(),
      ["Marco", "Packer Love Squadron"]
    );
    assert.ok(facts.notableSignals.includes("tied_worst_active_weekly"));
  });

  it("0 correct with picks made is not a missed week", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles,
      games: week1Games,
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "alice", gameId: "w1g2", selectedTeamId: "away" },
        { userId: "bob", gameId: "w1g1", selectedTeamId: "away" },
      ],
      effectiveNow,
    });

    assert.ok(facts.zeroCorrectWithPicks.some(p => p.displayName === "Alice"));
    assert.ok(!facts.missedWeekPlayers.some(p => p.displayName === "Alice"));
    assert.ok(facts.missedWeekPlayers.some(p => p.displayName === "Cara"));
  });

  it("missed week players have attempts === 0", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles,
      games: week1Games,
      picks: [{ userId: "alice", gameId: "w1g1", selectedTeamId: "away" }],
      effectiveNow,
    });
    assert.ok(facts.missedWeekPlayers.some(p => p.displayName === "Bob"));
    assert.ok(facts.missedWeekPlayers.some(p => p.displayName === "Cara"));
  });
});

describe("Hidden players excluded from Weekly Recap facts", () => {
  const pastStart = Date.UTC(2025, 8, 7, 17);
  const pastReveal = Date.UTC(2025, 8, 7, 21);
  const effectiveNow = Date.UTC(2025, 8, 14, 12);
  const round1 = makeRound({ id: "r1", number: 1 });
  const week1Games = [
    makeGame({
      id: "w1g1",
      roundId: "r1",
      status: "final",
      awayScore: 20,
      homeScore: 10,
      startMs: pastStart,
      revealMs: pastReveal,
    }),
    makeGame({
      id: "w1g2",
      roundId: "r1",
      status: "final",
      awayScore: 7,
      homeScore: 14,
      startMs: pastStart + 1000,
      revealMs: pastReveal,
    }),
  ];

  it("hidden player with no picks → not included as missed", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles: [
        { id: "alice", displayName: "Alice" },
        { id: "hidden", displayName: "Drew G", hidden: true },
      ],
      games: week1Games,
      picks: [{ userId: "alice", gameId: "w1g1", selectedTeamId: "away" }],
      effectiveNow,
    });
    assert.ok(!facts.missedWeekPlayers.some(p => p.displayName === "Drew G"));
    assert.ok(!JSON.stringify(facts).includes("Drew G"));
  });

  it("hidden player with best score → not included as winner/leader", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles: [
        { id: "alice", displayName: "Alice" },
        { id: "hidden", displayName: "Secret Ace", hidden: true },
      ],
      games: week1Games,
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "hidden", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "hidden", gameId: "w1g2", selectedTeamId: "home" },
      ],
      effectiveNow,
    });
    assert.ok(!facts.weeklyWinners.players.some(p => p.displayName === "Secret Ace"));
    assert.ok(!facts.seasonLeaders.players.some(p => p.displayName === "Secret Ace"));
    assert.ok(!facts.bestActiveWeekly?.players.some(p => p.displayName === "Secret Ace"));
    assert.ok(!JSON.stringify(facts).includes("Secret Ace"));
  });

  it("hidden player with worst score → not included as worst performance", () => {
    const facts = buildWeeklyRecapFacts({
      round: round1,
      season: liveSeason,
      seasonRounds: [round1],
      profiles: [
        { id: "alice", displayName: "Alice" },
        { id: "hidden", displayName: "Hidden Low", hidden: true },
      ],
      games: week1Games,
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "alice", gameId: "w1g2", selectedTeamId: "home" },
        { userId: "hidden", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "hidden", gameId: "w1g2", selectedTeamId: "away" },
      ],
      effectiveNow,
    });
    assert.ok(!facts.worstActiveWeekly?.players.some(p => p.displayName === "Hidden Low"));
    assert.ok(!JSON.stringify(facts).includes("Hidden Low"));
  });

  it("hidden player → excluded from rank movement and OpenAI-serialized facts", () => {
    const round2 = makeRound({ id: "r2", number: 2 });
    const week2Games = [
      makeGame({
        id: "w2g1",
        roundId: "r2",
        status: "final",
        awayScore: 24,
        homeScore: 17,
        startMs: Date.UTC(2025, 8, 14, 17),
        revealMs: Date.UTC(2025, 8, 14, 21),
      }),
      makeGame({
        id: "w2g2",
        roundId: "r2",
        status: "final",
        awayScore: 3,
        homeScore: 27,
        startMs: Date.UTC(2025, 8, 14, 17) + 1000,
        revealMs: Date.UTC(2025, 8, 14, 21),
      }),
    ];
    const facts = buildWeeklyRecapFacts({
      round: round2,
      season: liveSeason,
      seasonRounds: [round1, round2],
      profiles: [
        { id: "alice", displayName: "Alice" },
        { id: "bob", displayName: "Bob" },
        { id: "ghost", displayName: "Ghost Climber", hidden: true },
      ],
      games: [...week1Games, ...week2Games],
      picks: [
        { userId: "alice", gameId: "w1g1", selectedTeamId: "away" },
        { userId: "bob", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "ghost", gameId: "w1g1", selectedTeamId: "home" },
        { userId: "ghost", gameId: "w2g1", selectedTeamId: "away" },
        { userId: "ghost", gameId: "w2g2", selectedTeamId: "home" },
        { userId: "bob", gameId: "w2g1", selectedTeamId: "away" },
        { userId: "bob", gameId: "w2g2", selectedTeamId: "home" },
      ],
      effectiveNow: Date.UTC(2025, 8, 15, 12),
    });

    const serialized = JSON.stringify(facts);
    assert.ok(!serialized.includes("Ghost Climber"));
    assert.ok(!serialized.includes('"ghost"'));
    assert.ok(facts.biggestClimb?.displayName !== "Ghost Climber");
    assert.equal(facts.visiblePlayerCount, 2);
  });
});
