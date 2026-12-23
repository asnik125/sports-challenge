import {
  collection, doc, getDoc, getDocFromServer, getDocs, orderBy, query, updateDoc,
  where, Timestamp
} from "firebase/firestore";
import type { User } from "firebase/auth";
import { auth, db } from "./firebase";
import { authedJson } from "./authedFetch";
import { NFL_TEAMS } from "./nflTeams";
import { getTestToolsEnabled } from "./features";

let ensureProfileInflight: Promise<void> | null = null;

export async function ensureProfile(user: User, email: string, displayName: string) {
  if (ensureProfileInflight) return ensureProfileInflight;
  ensureProfileInflight = (async () => {
    await auth.authStateReady();
    const current = auth.currentUser;
    if (!current || current.uid !== user.uid) {
      throw Object.assign(new Error("Not authenticated."), { status: 401 });
    }

    const snap = await getDocFromServer(doc(db, "profiles", user.uid));
    if (snap.exists()) return;

    const token = await current.getIdToken();
    await authedJson(token, "/api/profile", {
      body: { displayName, email, created: true },
    });
  })();

  try {
    await ensureProfileInflight;
  } finally {
    ensureProfileInflight = null;
  }
}

export async function seedNFLTeams() {
  const { setDoc } = await import("firebase/firestore");
  await setDoc(doc(db, "leagues", "nfl"), {
    name: "NFL",
    code: "NFL",
    sport: "American Football",
    active: true
  }, { merge: true });

  for (const team of NFL_TEAMS) {
    await setDoc(doc(db, "teams", team.id), team, { merge: true });
  }
}

export async function listTeams(leagueId = "nfl") {
  const q = query(collection(db, "teams"), where("leagueId", "==", leagueId));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as any))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export async function listSeasons() {
  const [snap, testToolsEnabled] = await Promise.all([
    getDocs(collection(db, "seasons")),
    getTestToolsEnabled(),
  ]);
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() } as any))
    .filter(season => testToolsEnabled || season.mode !== "test")
    .sort((a, b) => b.year - a.year);
}

export async function getSeason(seasonId: string) {
  const snap = await getDoc(doc(db, "seasons", seasonId));
  return snap.exists() ? ({ id: snap.id, ...snap.data() } as any) : null;
}

export async function listPublishedRounds() {
  const [roundSnap, seasons] = await Promise.all([
    getDocs(collection(db, "rounds")),
    listSeasons(),
  ]);
  const seasonMap = Object.fromEntries(seasons.map(s => [s.id, s]));

  return roundSnap.docs
    .map(d => ({ id: d.id, ...d.data() } as any))
    .filter(round => {
      const season = seasonMap[round.seasonId];
      if (!season) return false;
      if (season.mode === "test") {
        if (!season.testNow?.toMillis || !round.testOpenAt?.toMillis) return false;
        return round.testOpenAt.toMillis() <= season.testNow.toMillis();
      }
      return round.published === true;
    })
    .sort((a, b) => {
      const sa = seasonMap[a.seasonId]?.year ?? 0;
      const sb = seasonMap[b.seasonId]?.year ?? 0;
      return sb - sa || b.number - a.number;
    });
}

export async function listGames(roundId: string) {
  const q = query(collection(db, "games"), where("roundId", "==", roundId), orderBy("startTime", "asc"));
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
}

export async function savePick(params: {
  userId: string; gameId: string; roundId: string; seasonId: string; selectedTeamId: string;
}) {
  // Firestore Security Rules are the source of truth for week-open and kickoff-lock
  // validation. Avoid extra game/season/round reads on every click so saving a pick
  // requires only the write itself.
  const token = await auth.currentUser?.getIdToken();
  if (!token) {
    throw Object.assign(new Error("Not authenticated."), { code: "permission-denied" });
  }
  await authedJson(token, "/api/picks", { body: params });
}

export async function getUserPicks(userId: string, roundId: string) {
  const q = query(collection(db, "picks"),
    where("userId", "==", userId),
    where("roundId", "==", roundId)
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() } as any));
}

export async function updateTeam(teamId: string, patch: Record<string, unknown>) {
  await updateDoc(doc(db, "teams", teamId), patch);
}

export function toTimestamp(localDateTime: string) {
  return Timestamp.fromDate(new Date(localDateTime));
}
