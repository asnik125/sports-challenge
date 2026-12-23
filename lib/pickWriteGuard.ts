import { seasonNowMs } from "@/lib/testClock";

export function assertPickWriteAllowed(opts: {
  uid: string;
  userId: string;
  game: {
    startTime?: { toMillis: () => number };
    seasonId?: string;
    roundId?: string;
  } | null;
  season: { mode?: string; testNow?: { toMillis: () => number } } | null;
  round: { testOpenAt?: { toMillis: () => number } } | null;
}) {
  if (opts.userId !== opts.uid) {
    throw Object.assign(new Error("You can only save your own picks."), { status: 403 });
  }
  if (!opts.game || !opts.season || !opts.round) {
    throw Object.assign(new Error("Game was not found."), { status: 404 });
  }
  const now = seasonNowMs(opts.season);
  if (!opts.game.startTime?.toMillis || now >= opts.game.startTime.toMillis()) {
    throw Object.assign(new Error("This game is already locked or this week is not open."), {
      status: 403,
      code: "permission-denied",
    });
  }
  if (opts.season.mode === "test") {
    const openAt = opts.round.testOpenAt?.toMillis?.();
    if (opts.season.testNow == null || openAt == null || now < openAt) {
      throw Object.assign(new Error("This game is already locked or this week is not open."), {
        status: 403,
        code: "permission-denied",
      });
    }
  }
}
