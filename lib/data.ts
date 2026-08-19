import {
  collection, doc, getDoc, getDocs, orderBy, query, setDoc, updateDoc,
  where, serverTimestamp, Timestamp
} from "firebase/firestore";
import { db } from "./firebase";
import { NFL_TEAMS } from "./nflTeams";
import { seasonNowMs } from "./testClock";
import { getTestToolsEnabled } from "./features";

export async function ensureProfile(uid: string, email: string, displayName: string) {
  const ref = doc(db, "profiles", uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    await setDoc(ref, {
      displayName,
      email,
      role: "player",
      hidden: false,
      reminderTuesday: true,
      reminderThursday: true,
      reminderEmailEnabled: true,
      rulesShown: false,
    });
  } else {
    await setDoc(ref, { displayName, email }, { merge: true });
  }
}

export async function seedNFLTeams() {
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
  const [gameSnap, seasonSnap, roundSnap] = await Promise.all([
    getDoc(doc(db, "games", params.gameId)),
    getDoc(doc(db, "seasons", params.seasonId)),
    getDoc(doc(db, "rounds", params.roundId)),
  ]);

  if (!gameSnap.exists()) throw new Error("Game not found");
  if (!seasonSnap.exists()) throw new Error("Season not found");
  if (!roundSnap.exists()) throw new Error("Week not found");

  const game = gameSnap.data() as any;
  const season = seasonSnap.data() as any;
  const round = roundSnap.data() as any;
  const nowMs = seasonNowMs(season);
  const startMs = game.startTime?.toMillis?.() ?? 0;

  if (season.mode === "test") {
    const openMs = round.testOpenAt?.toMillis?.() ?? Number.POSITIVE_INFINITY;
    if (nowMs < openMs) throw new Error("This test week is not open yet.");
  }

  if (nowMs >= startMs) throw new Error("This game is already locked.");

  const pickId = `${params.userId}_${params.gameId}`;
  await setDoc(doc(db, "picks", pickId), {
    ...params,
    updatedAt: serverTimestamp(),
    createdAt: serverTimestamp()
  }, { merge: true });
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
