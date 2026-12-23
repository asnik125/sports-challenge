import type { Firestore } from "firebase-admin/firestore";
import {
  STANDINGS_CACHE_COLLECTION,
  STANDINGS_CACHE_SCHEMA_VERSION,
  computeWeeklyCacheDoc,
  weekCacheHitIsCurrent,
  weekCacheIsCurrent,
  weekSourceFingerprint,
  type SeasonStandingsCacheMeta,
  type WeeklyStandingsCacheDoc,
} from "./standingsWeeklyCache";
import { isRoundInStandings } from "./standingsScope";
import { seasonNowMs } from "./testClock";
import {
  loadStandingsSessionSnapshot,
  publishedRecapFingerprint,
} from "./standingsCacheSession";
import type {
  StandingsGame,
  StandingsPick,
  StandingsProfile,
  StandingsRound,
  StandingsSeason,
} from "./standingsView";

export type CacheIoTally = {
  reads: number;
  writes: number;
  documentsRead: number;
};

export type CachePendingOp = {
  id: string;
  type: "week" | "pick" | "season" | "profile";
  seasonId: string;
  roundId?: string;
  userId?: string;
  gameId?: string;
  isNewPick?: boolean;
  reason: string;
  createdAtMs: number;
};

const LOCK_MS = 60_000;
const LOCK_WAIT_MS = 250;
const LOCK_WAIT_ATTEMPTS = 80;
const MAX_RECOVERY_WEEKS = 18;

function emptyTally(): CacheIoTally {
  return { reads: 0, writes: 0, documentsRead: 0 };
}

function addRead(tally: CacheIoTally, documentsReturned: number) {
  tally.reads += Math.max(1, documentsReturned);
  tally.documentsRead += documentsReturned;
}

function mergeTally(target: CacheIoTally, extra: CacheIoTally) {
  target.reads += extra.reads;
  target.writes += extra.writes;
  target.documentsRead += extra.documentsRead;
}

function seasonRef(db: Firestore, seasonId: string) {
  return db.collection(STANDINGS_CACHE_COLLECTION).doc(seasonId);
}

function weekRef(db: Firestore, seasonId: string, roundId: string) {
  return seasonRef(db, seasonId).collection("weeks").doc(roundId);
}

function pendingRef(db: Firestore, seasonId: string, pendingId: string) {
  return seasonRef(db, seasonId).collection("pending").doc(pendingId);
}

function lockRef(db: Firestore, seasonId: string) {
  return seasonRef(db, seasonId).collection("locks").doc("rebuild");
}

function emptyMeta(seasonId: string, mode: string): SeasonStandingsCacheMeta {
  return {
    schemaVersion: STANDINGS_CACHE_SCHEMA_VERSION,
    seasonId,
    revision: 0,
    mode,
    weekRoundIds: [],
    weekRevisions: {},
    staleRoundIds: [],
    pendingCount: 0,
    profileRevision: 1,
    stale: true,
    invalidationReasons: [],
    lockUntilMs: null,
    lockOwner: null,
    recapFingerprint: "",
  };
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function cacheLooksPresent(
  metaSnap: FirebaseFirestore.DocumentSnapshot,
  weeksEmpty: boolean
) {
  return (
    metaSnap.exists &&
    !weeksEmpty &&
    Number(metaSnap.data()?.schemaVersion) === STANDINGS_CACHE_SCHEMA_VERSION &&
    Boolean(metaSnap.data()?.session)
  );
}

export function seasonCacheCoversRounds(
  roundIds: string[],
  weeks: Array<{ roundId?: string; id?: string }>
) {
  const have = new Set(
    weeks.map(week => week.roundId || week.id).filter((id): id is string => Boolean(id))
  );
  return roundIds.every(roundId => have.has(roundId));
}

function weeksForCurrentRounds(
  weeks: WeeklyStandingsCacheDoc[],
  roundIds: string[]
) {
  const allowed = new Set(roundIds);
  return weeks
    .filter(week => allowed.has(week.roundId))
    .sort((a, b) => a.weekNumber - b.weekNumber);
}

function cacheCoversAuthoritativeRounds(
  rounds: StandingsRound[],
  weeks: WeeklyStandingsCacheDoc[],
  season: StandingsSeason
) {
  if (!seasonCacheCoversRounds(rounds.map(round => round.id), weeks)) return false;
  const weeksById = Object.fromEntries(weeks.map(week => [week.roundId, week]));
  return rounds.every(round => {
    const week = weeksById[round.id];
    return Boolean(week) && week.countable === isRoundInStandings(round, season);
  });
}

function incompleteCacheError() {
  return Object.assign(new Error("Standings cache is unavailable."), { status: 503 });
}

async function loadProfiles(db: Firestore, tally: CacheIoTally) {
  const profilesSnap = await db.collection("profiles").get();
  addRead(tally, profilesSnap.size);
  return profilesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })) as StandingsProfile[];
}

async function loadSeason(db: Firestore, seasonId: string, tally: CacheIoTally) {
  const seasonSnap = await db.collection("seasons").doc(seasonId).get();
  addRead(tally, seasonSnap.exists ? 1 : 0);
  if (!seasonSnap.exists) throw new Error("Season was not found for standings cache.");
  return { id: seasonSnap.id, ...seasonSnap.data() } as StandingsSeason;
}

async function loadSeasonRounds(db: Firestore, seasonId: string, tally: CacheIoTally) {
  const roundsSnap = await db.collection("rounds").where("seasonId", "==", seasonId).get();
  addRead(tally, roundsSnap.size);
  return roundsSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })) as StandingsRound[];
}

async function loadWeekSource(
  db: Firestore,
  seasonId: string,
  roundId: string,
  tally: CacheIoTally
) {
  const season = await loadSeason(db, seasonId, tally);
  const roundSnap = await db.collection("rounds").doc(roundId).get();
  addRead(tally, roundSnap.exists ? 1 : 0);
  if (!roundSnap.exists) throw new Error("Round was not found for weekly standings cache.");
  const round = { id: roundSnap.id, ...roundSnap.data() } as StandingsRound;

  const gamesSnap = await db.collection("games").where("roundId", "==", roundId).get();
  addRead(tally, gamesSnap.size);
  const games = gamesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })) as StandingsGame[];

  const picksSnap = await db.collection("picks").where("roundId", "==", roundId).get();
  addRead(tally, picksSnap.size);
  const picks = picksSnap.docs.map(doc => doc.data()) as StandingsPick[];

  const profiles = await loadProfiles(db, tally);
  return { season, round, games, picks, profiles };
}

async function loadSeasonBundle(db: Firestore, seasonId: string, tally: CacheIoTally) {
  const season = await loadSeason(db, seasonId, tally);
  const rounds = await loadSeasonRounds(db, seasonId, tally);

  const gamesSnap = await db.collection("games").where("seasonId", "==", seasonId).get();
  addRead(tally, gamesSnap.size);
  const games = gamesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })) as StandingsGame[];

  const picksSnap = await db.collection("picks").where("seasonId", "==", seasonId).get();
  addRead(tally, picksSnap.size);
  const picks = picksSnap.docs.map(doc => doc.data()) as StandingsPick[];

  const profiles = await loadProfiles(db, tally);
  return { season, rounds, games, picks, profiles };
}

function normalizeMeta(
  seasonId: string,
  data: FirebaseFirestore.DocumentData | undefined,
  mode: string
): SeasonStandingsCacheMeta {
  if (!data) return emptyMeta(seasonId, mode);
  return {
    schemaVersion: Number(data.schemaVersion || 0),
    seasonId,
    revision: Number(data.revision || 0),
    mode: data.mode === "test" ? "test" : mode,
    weekRoundIds: Array.isArray(data.weekRoundIds) ? data.weekRoundIds : [],
    weekRevisions: data.weekRevisions && typeof data.weekRevisions === "object" ? data.weekRevisions : {},
    staleRoundIds: Array.isArray(data.staleRoundIds) ? data.staleRoundIds : [],
    pendingCount: Number(data.pendingCount || 0),
    profileRevision: Number(data.profileRevision || 1),
    stale: data.stale === true,
    invalidationReasons: Array.isArray(data.invalidationReasons) ? data.invalidationReasons : [],
    lockUntilMs: typeof data.lockUntilMs === "number" ? data.lockUntilMs : null,
    lockOwner: typeof data.lockOwner === "string" ? data.lockOwner : null,
    recapFingerprint: typeof data.recapFingerprint === "string" ? data.recapFingerprint : "",
    session: data.session && typeof data.session === "object" ? data.session : undefined,
  };
}

async function attachSession(
  db: Firestore,
  meta: SeasonStandingsCacheMeta,
  tally: CacheIoTally
) {
  const session = await loadStandingsSessionSnapshot(db, meta.seasonId);
  // settings + profiles + seasons + rounds + teams + recaps
  addRead(tally, 1);
  addRead(tally, session.directory.length);
  addRead(tally, session.seasons.length);
  addRead(tally, session.rounds.length);
  addRead(tally, session.teams.length);
  addRead(tally, 1);
  meta.session = session;
  meta.recapFingerprint = session.recapFingerprint;
  return session;
}

async function writeMeta(
  db: Firestore,
  meta: SeasonStandingsCacheMeta,
  tally: CacheIoTally
) {
  await seasonRef(db, meta.seasonId).set(meta);
  tally.writes += 1;
}

export async function enqueueCachePending(
  db: Firestore,
  op: Omit<CachePendingOp, "id" | "createdAtMs"> & { id?: string }
): Promise<CachePendingOp> {
  const id = op.id || `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const pending: CachePendingOp = {
    id,
    type: op.type,
    seasonId: op.seasonId,
    roundId: op.roundId,
    userId: op.userId,
    gameId: op.gameId,
    isNewPick: op.isNewPick,
    reason: op.reason,
    createdAtMs: Date.now(),
  };
  await pendingRef(db, op.seasonId, id).set(
    Object.fromEntries(Object.entries(pending).filter(([, value]) => value !== undefined))
  );
  const metaSnap = await seasonRef(db, op.seasonId).get();
  const meta = normalizeMeta(op.seasonId, metaSnap.data(), "live");
  meta.pendingCount = Number(meta.pendingCount || 0) + 1;
  meta.stale = true;
  if (op.roundId && !meta.staleRoundIds.includes(op.roundId) && op.type !== "pick") {
    meta.staleRoundIds = [...meta.staleRoundIds, op.roundId];
  }
  if (!meta.invalidationReasons.includes(op.reason)) {
    meta.invalidationReasons = [...meta.invalidationReasons, op.reason];
  }
  await seasonRef(db, op.seasonId).set(meta, { merge: true });
  return pending;
}

async function clearPending(db: Firestore, seasonId: string, pendingId: string, tally: CacheIoTally) {
  await pendingRef(db, seasonId, pendingId).delete();
  tally.writes += 1;
  const remaining = await seasonRef(db, seasonId).collection("pending").get();
  addRead(tally, remaining.size);
  const metaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, metaSnap.exists ? 1 : 0);
  const meta = normalizeMeta(seasonId, metaSnap.data(), "live");
  const season = await loadSeason(db, seasonId, tally);
  const rounds = await loadSeasonRounds(db, seasonId, tally);
  const weeksSnap = await seasonRef(db, seasonId).collection("weeks").get();
  addRead(tally, weeksSnap.size);
  const complete = cacheCoversAuthoritativeRounds(
    rounds,
    weeksSnap.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc),
    season
  );
  meta.pendingCount = remaining.size;
  meta.stale = !complete || meta.staleRoundIds.length > 0 || remaining.size > 0;
  if (!meta.stale) meta.invalidationReasons = [];
  await writeMeta(db, meta, tally);
}

export async function rebuildSeasonStandingsCache(
  db: Firestore,
  seasonId: string
): Promise<{ meta: SeasonStandingsCacheMeta; weeks: WeeklyStandingsCacheDoc[]; tally: CacheIoTally }> {
  const tally = emptyTally();
  const { season, rounds, games, picks, profiles } = await loadSeasonBundle(db, seasonId, tally);

  const metaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, metaSnap.exists ? 1 : 0);
  const previous = normalizeMeta(seasonId, metaSnap.data(), season.mode === "test" ? "test" : "live");
  const revision = previous.revision + 1;
  const weekRevisions: Record<string, number> = {};

  const weeks: WeeklyStandingsCacheDoc[] = [];
  for (const round of rounds.sort((a, b) => a.number - b.number)) {
    const weekRevision = Number(previous.weekRevisions[round.id] || 0) + 1;
    const week = computeWeeklyCacheDoc({
      season,
      round,
      games,
      picks,
      profiles,
      revision: weekRevision,
    });
    weeks.push(week);
    weekRevisions[round.id] = weekRevision;
    await weekRef(db, seasonId, round.id).set(week);
    tally.writes += 1;
  }

  const meta: SeasonStandingsCacheMeta = {
    schemaVersion: STANDINGS_CACHE_SCHEMA_VERSION,
    seasonId,
    revision,
    mode: season.mode === "test" ? "test" : "live",
    weekRoundIds: weeks.map(week => week.roundId),
    weekRevisions,
    staleRoundIds: [],
    pendingCount: 0,
    profileRevision: previous.profileRevision || 1,
    stale: false,
    invalidationReasons: [],
    lockUntilMs: null,
    lockOwner: null,
    recapFingerprint: "",
  };
  await attachSession(db, meta, tally);
  await writeMeta(db, meta, tally);

  return { meta, weeks, tally };
}

export async function recomputeWeeklyStandingsCache(
  db: Firestore,
  seasonId: string,
  roundId: string
): Promise<{ week: WeeklyStandingsCacheDoc; meta: SeasonStandingsCacheMeta; tally: CacheIoTally }> {
  const tally = emptyTally();
  const { season, round, games, picks, profiles } = await loadWeekSource(db, seasonId, roundId, tally);
  const metaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, metaSnap.exists ? 1 : 0);
  const meta = normalizeMeta(seasonId, metaSnap.data(), season.mode === "test" ? "test" : "live");
  const weekRevision = Number(meta.weekRevisions[roundId] || 0) + 1;
  const week = computeWeeklyCacheDoc({
    season,
    round,
    games,
    picks,
    profiles,
    revision: weekRevision,
  });
  await weekRef(db, seasonId, roundId).set(week);
  tally.writes += 1;

  meta.schemaVersion = STANDINGS_CACHE_SCHEMA_VERSION;
  meta.revision += 1;
  meta.mode = season.mode === "test" ? "test" : "live";
  meta.weekRevisions = { ...meta.weekRevisions, [roundId]: weekRevision };
  if (!meta.weekRoundIds.includes(roundId)) meta.weekRoundIds = [...meta.weekRoundIds, roundId];
  meta.staleRoundIds = meta.staleRoundIds.filter(id => id !== roundId);
  const seasonRounds = await loadSeasonRounds(db, seasonId, tally);
  const weeksSnap = await seasonRef(db, seasonId).collection("weeks").get();
  addRead(tally, weeksSnap.size);
  const cachedWeeks = weeksSnap.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc);
  const complete = cacheCoversAuthoritativeRounds(seasonRounds, cachedWeeks, season);
  meta.stale = !complete || meta.staleRoundIds.length > 0 || meta.pendingCount > 0;
  if (!meta.stale) meta.invalidationReasons = [];
  await attachSession(db, meta, tally);
  await writeMeta(db, meta, tally);
  return { week, meta, tally };
}

export async function applyPickCountCacheUpdate(
  db: Firestore,
  opts: {
    seasonId: string;
    roundId: string;
    userId: string;
    isNewPick: boolean;
  }
): Promise<{ week: WeeklyStandingsCacheDoc; tally: CacheIoTally }> {
  const tally = emptyTally();
  const weekSnap = await weekRef(db, opts.seasonId, opts.roundId).get();
  addRead(tally, weekSnap.exists ? 1 : 0);
  if (!weekSnap.exists) {
    const recomputed = await recomputeWeeklyStandingsCache(db, opts.seasonId, opts.roundId);
    mergeTally(tally, recomputed.tally);
    return { week: recomputed.week, tally };
  }

  let updatedWeek: WeeklyStandingsCacheDoc | null = null;
  await db.runTransaction(async tx => {
    const liveWeekSnap = await tx.get(weekRef(db, opts.seasonId, opts.roundId));
    const metaSnap = await tx.get(seasonRef(db, opts.seasonId));
    addRead(tally, liveWeekSnap.exists ? 1 : 0);
    addRead(tally, metaSnap.exists ? 1 : 0);
    if (!liveWeekSnap.exists) {
      throw new Error("Weekly cache disappeared during pick update.");
    }
    const week = liveWeekSnap.data() as WeeklyStandingsCacheDoc;
    const current = week.players[opts.userId] || {
      points: 0,
      correct: 0,
      wrong: 0,
      missed: 0,
      attempts: 0,
      gamesPlayed: 0,
      accuracy: 0,
      participation: 0,
      submittedPicks: 0,
    };
    if (opts.isNewPick) {
      current.submittedPicks = Number(current.submittedPicks || 0) + 1;
      week.pickCount = Number(week.pickCount || 0) + 1;
    }
    week.players = { ...week.players, [opts.userId]: current };
    const meta = normalizeMeta(opts.seasonId, metaSnap.data(), week.mode);
    const weekRevision = Number(meta.weekRevisions[opts.roundId] || week.revision || 0) + 1;
    week.revision = weekRevision;
    meta.revision += 1;
    meta.weekRevisions = { ...meta.weekRevisions, [opts.roundId]: weekRevision };
    tx.set(weekRef(db, opts.seasonId, opts.roundId), week);
    tx.set(seasonRef(db, opts.seasonId), meta, { merge: true });
    updatedWeek = week;
  });
  tally.writes += 2;
  if (!updatedWeek) throw new Error("Pick cache update failed.");
  return { week: updatedWeek, tally };
}

async function acquireLock(db: Firestore, seasonId: string, owner: string, tally: CacheIoTally) {
  const ref = lockRef(db, seasonId);
  const now = Date.now();
  try {
    await ref.create({ lockUntilMs: now + LOCK_MS, lockOwner: owner });
    tally.writes += 1;
    return true;
  } catch {
    const snap = await ref.get();
    addRead(tally, snap.exists ? 1 : 0);
    const until = Number(snap.data()?.lockUntilMs || 0);
    const currentOwner = snap.data()?.lockOwner;
    if (snap.exists && until > now && currentOwner && currentOwner !== owner) {
      return false;
    }
    await ref.set({ lockUntilMs: now + LOCK_MS, lockOwner: owner });
    tally.writes += 1;
    return true;
  }
}

async function waitForCacheOrLock(
  db: Firestore,
  seasonId: string,
  owner: string,
  tally: CacheIoTally
): Promise<"ready" | "rebuild"> {
  for (let attempt = 0; attempt < LOCK_WAIT_ATTEMPTS; attempt++) {
    const metaSnap = await seasonRef(db, seasonId).get();
    addRead(tally, metaSnap.exists ? 1 : 0);
    const weeksSnap = await seasonRef(db, seasonId).collection("weeks").get();
    addRead(tally, weeksSnap.size);
    if (cacheLooksPresent(metaSnap, weeksSnap.empty)) {
      const rounds = await loadSeasonRounds(db, seasonId, tally);
      const season = await loadSeason(db, seasonId, tally);
      const weeks = weeksSnap.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc);
      if (cacheCoversAuthoritativeRounds(rounds, weeks, season) && metaSnap.data()?.stale !== true) {
        return "ready";
      }
    }
    const acquired = await acquireLock(db, seasonId, owner, tally);
    if (acquired) return "rebuild";
    await sleep(LOCK_WAIT_MS);
  }
  throw Object.assign(new Error("Standings cache is unavailable."), { status: 503 });
}

async function releaseLock(db: Firestore, seasonId: string, owner: string, tally: CacheIoTally) {
  const ref = lockRef(db, seasonId);
  const snap = await ref.get();
  addRead(tally, snap.exists ? 1 : 0);
  if (snap.data()?.lockOwner === owner) {
    await ref.delete();
    tally.writes += 1;
  }
}

async function processPending(db: Firestore, seasonId: string, tally: CacheIoTally) {
  const pendingSnap = await seasonRef(db, seasonId).collection("pending").get();
  addRead(tally, pendingSnap.size);
  for (const doc of pendingSnap.docs) {
    const op = doc.data() as CachePendingOp;
    if (op.type === "pick" && op.roundId && op.userId) {
      const applied = await applyPickCountCacheUpdate(db, {
        seasonId,
        roundId: op.roundId,
        userId: op.userId,
        isNewPick: op.isNewPick === true,
      });
      mergeTally(tally, applied.tally);
    } else if (op.type === "week" && op.roundId) {
      const recomputed = await recomputeWeeklyStandingsCache(db, seasonId, op.roundId);
      mergeTally(tally, recomputed.tally);
    } else if (op.type === "profile") {
      const metaSnap = await seasonRef(db, seasonId).get();
      addRead(tally, metaSnap.exists ? 1 : 0);
      const meta = normalizeMeta(seasonId, metaSnap.data(), "live");
      meta.profileRevision += 1;
      meta.staleRoundIds = [...meta.weekRoundIds];
      meta.stale = true;
      await writeMeta(db, meta, tally);
      for (const roundId of meta.weekRoundIds.slice(0, MAX_RECOVERY_WEEKS)) {
        const recomputed = await recomputeWeeklyStandingsCache(db, seasonId, roundId);
        mergeTally(tally, recomputed.tally);
      }
    } else {
      const rebuilt = await rebuildSeasonStandingsCache(db, seasonId);
      mergeTally(tally, rebuilt.tally);
    }
    await clearPending(db, seasonId, doc.id, tally);
  }
}

export async function ensureSeasonStandingsCache(
  db: Firestore,
  seasonId: string
): Promise<{ meta: SeasonStandingsCacheMeta; weeks: WeeklyStandingsCacheDoc[]; tally: CacheIoTally; recovered: boolean }> {
  const tally = emptyTally();
  const owner = `recover-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  let recovered = false;

  const metaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, metaSnap.exists ? 1 : 0);
  const weeksSnap = await seasonRef(db, seasonId).collection("weeks").get();
  addRead(tally, weeksSnap.size);
  const pendingSnap = await seasonRef(db, seasonId).collection("pending").limit(1).get();
  addRead(tally, pendingSnap.size);

  const season = await loadSeason(db, seasonId, tally);
  const rounds = await loadSeasonRounds(db, seasonId, tally);
  const roundIds = rounds.map(round => round.id);
  const existingWeeks = weeksSnap.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc);
  const cacheComplete =
    cacheLooksPresent(metaSnap, weeksSnap.empty) &&
    cacheCoversAuthoritativeRounds(rounds, existingWeeks, season);

  if (!cacheComplete) {
    const wait = await waitForCacheOrLock(db, seasonId, owner, tally);
    if (wait === "ready") {
      const readyMeta = await seasonRef(db, seasonId).get();
      addRead(tally, readyMeta.exists ? 1 : 0);
      const readyWeeks = await seasonRef(db, seasonId).collection("weeks").get();
      addRead(tally, readyWeeks.size);
      const readyRoundWeeks = readyWeeks.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc);
      if (
        cacheLooksPresent(readyMeta, readyWeeks.empty) &&
        cacheCoversAuthoritativeRounds(rounds, readyRoundWeeks, season)
      ) {
        return {
          meta: normalizeMeta(seasonId, readyMeta.data(), "live"),
          weeks: weeksForCurrentRounds(readyRoundWeeks, roundIds),
          tally,
          recovered: false,
        };
      }
    }
    try {
      if (!cacheLooksPresent(metaSnap, weeksSnap.empty)) {
        const rebuilt = await rebuildSeasonStandingsCache(db, seasonId);
        mergeTally(tally, rebuilt.tally);
        recovered = true;
        if (!cacheCoversAuthoritativeRounds(rounds, rebuilt.weeks, season)) {
          throw incompleteCacheError();
        }
        return {
          meta: rebuilt.meta,
          weeks: weeksForCurrentRounds(rebuilt.weeks, roundIds),
          tally,
          recovered,
        };
      }
    } finally {
      if (!cacheLooksPresent(metaSnap, weeksSnap.empty)) {
        await releaseLock(db, seasonId, owner, tally);
      }
    }
  }

  const profiles = await loadProfiles(db, tally);
  const profileIds = profiles.map(profile => profile.id);
  let meta = normalizeMeta(seasonId, metaSnap.data(), season.mode === "test" ? "test" : "live");
  const weeks = existingWeeks;
  const cheapHit =
    cacheComplete &&
    meta.stale !== true &&
    pendingSnap.empty &&
    meta.pendingCount === 0 &&
    meta.staleRoundIds.length === 0 &&
    weeks.every(week => weekCacheHitIsCurrent({ week, meta, season, profileIds }));
  if (cheapHit && meta.session) {
    const recapsSnap = await db.collection("weeklyRecaps").get();
    addRead(tally, recapsSnap.size);
    const fingerprint = publishedRecapFingerprint(
      recapsSnap.docs.map(doc => ({ id: doc.id, ...(doc.data() || {}) }))
    );
    if (meta.recapFingerprint === fingerprint) {
      return { meta, weeks: weeksForCurrentRounds(weeks, roundIds), tally, recovered: false };
    }
    recovered = true;
    await attachSession(db, meta, tally);
    await writeMeta(db, meta, tally);
    return { meta, weeks: weeksForCurrentRounds(weeks, roundIds), tally, recovered };
  }

  recovered = true;
  await releaseLock(db, seasonId, owner, tally);
  await processPending(db, seasonId, tally);

  const gamesSnap = await db.collection("games").where("seasonId", "==", seasonId).get();
  addRead(tally, gamesSnap.size);
  const games = gamesSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })) as StandingsGame[];

  const latestWeeksSnap = await seasonRef(db, seasonId).collection("weeks").get();
  addRead(tally, latestWeeksSnap.size);
  const latestMetaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, latestMetaSnap.exists ? 1 : 0);
  meta = normalizeMeta(seasonId, latestMetaSnap.data(), season.mode === "test" ? "test" : "live");
  const weeksById = Object.fromEntries(
    latestWeeksSnap.docs.map(doc => [doc.id, doc.data() as WeeklyStandingsCacheDoc])
  );

  const staleRoundIds: string[] = [];
  for (const round of rounds) {
    const week = weeksById[round.id];
    const roundGames = games.filter(game => game.roundId === round.id);
    if (
      !week ||
      !weekCacheIsCurrent({
        week,
        meta,
        season,
        round,
        games: roundGames,
        profileIds,
      })
    ) {
      staleRoundIds.push(round.id);
    }
  }

  if (staleRoundIds.length) {
    recovered = true;
    const acquired = await acquireLock(db, seasonId, owner, tally);
    if (!acquired) {
      const wait = await waitForCacheOrLock(db, seasonId, owner, tally);
      if (wait === "ready") {
        const readyMeta = await seasonRef(db, seasonId).get();
        addRead(tally, readyMeta.exists ? 1 : 0);
        const readyWeeks = await seasonRef(db, seasonId).collection("weeks").get();
        addRead(tally, readyWeeks.size);
        const readyRoundWeeks = readyWeeks.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc);
        if (cacheCoversAuthoritativeRounds(rounds, readyRoundWeeks, season)) {
          return {
            meta: normalizeMeta(seasonId, readyMeta.data(), "live"),
            weeks: weeksForCurrentRounds(readyRoundWeeks, roundIds),
            tally,
            recovered: false,
          };
        }
      }
    }
    try {
      for (const roundId of staleRoundIds.slice(0, MAX_RECOVERY_WEEKS)) {
        const recomputed = await recomputeWeeklyStandingsCache(db, seasonId, roundId);
        mergeTally(tally, recomputed.tally);
        weeksById[roundId] = recomputed.week;
        meta = recomputed.meta;
      }
    } finally {
      await releaseLock(db, seasonId, owner, tally);
    }
  }

  const recoveredWeeks = weeksForCurrentRounds(Object.values(weeksById), roundIds);
  if (!cacheCoversAuthoritativeRounds(rounds, recoveredWeeks, season)) {
    throw incompleteCacheError();
  }
  return { meta, weeks: recoveredWeeks, tally, recovered };
}

export async function readSeasonStandingsCache(
  db: Firestore,
  seasonId: string
): Promise<{ meta: SeasonStandingsCacheMeta | null; weeks: WeeklyStandingsCacheDoc[]; tally: CacheIoTally }> {
  const ensured = await ensureSeasonStandingsCache(db, seasonId);
  return { meta: ensured.meta, weeks: ensured.weeks, tally: ensured.tally };
}

export async function readSeasonStandingsCacheHit(
  db: Firestore,
  seasonId: string
): Promise<{ meta: SeasonStandingsCacheMeta | null; weeks: WeeklyStandingsCacheDoc[]; tally: CacheIoTally }> {
  const tally = emptyTally();
  const metaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, metaSnap.exists ? 1 : 0);
  const weeksSnap = await seasonRef(db, seasonId).collection("weeks").get();
  addRead(tally, weeksSnap.size);
  const profilesSnap = await db.collection("profiles").get();
  addRead(tally, profilesSnap.size);

  return {
    meta: metaSnap.exists ? normalizeMeta(seasonId, metaSnap.data(), "live") : null,
    weeks: weeksSnap.docs.map(doc => doc.data() as WeeklyStandingsCacheDoc),
    tally,
  };
}

export async function markSeasonCacheStale(
  db: Firestore,
  seasonId: string,
  reason: string,
  roundId?: string
) {
  await enqueueCachePending(db, {
    type: roundId ? "week" : "season",
    seasonId,
    roundId,
    reason,
  });
}

export async function applyPendingCacheOp(
  db: Firestore,
  pending: CachePendingOp
): Promise<CacheIoTally> {
  const tally = emptyTally();
  if (pending.type === "pick" && pending.roundId && pending.userId) {
    const applied = await applyPickCountCacheUpdate(db, {
      seasonId: pending.seasonId,
      roundId: pending.roundId,
      userId: pending.userId,
      isNewPick: pending.isNewPick === true,
    });
    mergeTally(tally, applied.tally);
  } else if (pending.type === "week" && pending.roundId) {
    const recomputed = await recomputeWeeklyStandingsCache(db, pending.seasonId, pending.roundId);
    mergeTally(tally, recomputed.tally);
  } else if (pending.type === "profile") {
    const rebuilt = await rebuildSeasonStandingsCache(db, pending.seasonId);
    mergeTally(tally, rebuilt.tally);
  } else {
    const rebuilt = await rebuildSeasonStandingsCache(db, pending.seasonId);
    mergeTally(tally, rebuilt.tally);
  }
  await clearPending(db, pending.seasonId, pending.id, tally);
  return tally;
}

export async function writeThenUpdateCache(
  db: Firestore,
  pendingInput: Omit<CachePendingOp, "id" | "createdAtMs">,
  writeSource: () => Promise<void>
): Promise<CacheIoTally> {
  const pending = await enqueueCachePending(db, pendingInput);
  await writeSource();
  return applyPendingCacheOp(db, pending);
}

function recapFactsRef(db: Firestore, seasonId: string, roundId: string) {
  return seasonRef(db, seasonId).collection("recapFacts").doc(roundId);
}

export async function refreshStandingsCacheSession(
  db: Firestore,
  seasonId: string
) {
  const tally = emptyTally();
  const metaSnap = await seasonRef(db, seasonId).get();
  addRead(tally, metaSnap.exists ? 1 : 0);
  if (!metaSnap.exists) return tally;
  const meta = normalizeMeta(seasonId, metaSnap.data(), "live");
  await attachSession(db, meta, tally);
  await writeMeta(db, meta, tally);
  return tally;
}

export async function readCachedRecapFacts(
  db: Firestore,
  seasonId: string,
  roundId: string
): Promise<{ sourceKey: string; facts: unknown } | null> {
  const snap = await recapFactsRef(db, seasonId, roundId).get();
  if (!snap.exists) return null;
  const data = snap.data() || {};
  if (typeof data.sourceKey !== "string" || !data.facts) return null;
  return { sourceKey: data.sourceKey, facts: data.facts };
}

export async function writeCachedRecapFacts(
  db: Firestore,
  seasonId: string,
  roundId: string,
  sourceKey: string,
  facts: unknown
) {
  await recapFactsRef(db, seasonId, roundId).set({
    sourceKey,
    facts,
    updatedAtMs: Date.now(),
  });
}

export { weekSourceFingerprint, seasonNowMs };
