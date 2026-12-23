"use client";

import { useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { auth, db } from "@/lib/firebase";
import { authedJson } from "@/lib/authedFetch";
import { browserTimeZone, formatLocalKickoff } from "@/lib/time";
import { listSeasons } from "@/lib/data";
import { collection, doc, getDocs, Timestamp, updateDoc } from "firebase/firestore";
import { roundState } from "@/lib/testClock";
import { getTestToolsEnabled } from "@/lib/features";

function toLocalInput(ms: number) {
  const date = new Date(ms);
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

export default function TestClockPage() {
  return <RequireAuth admin><TestClockInner /></RequireAuth>;
}

function TestClockInner() {
  const [featureEnabled, setFeatureEnabled] = useState<boolean | null>(null);
  const [seasons, setSeasons] = useState<any[]>([]);
  const [seasonId, setSeasonId] = useState("");
  const [rounds, setRounds] = useState<any[]>([]);
  const [games, setGames] = useState<any[]>([]);
  const [value, setValue] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    const [seasonRows, roundSnap, gameSnap] = await Promise.all([
      listSeasons(),
      getDocs(collection(db, "rounds")),
      getDocs(collection(db, "games")),
    ]);
    const tests = seasonRows.filter(s => s.mode === "test");
    setSeasons(tests);
    setRounds(roundSnap.docs.map(d => ({ id:d.id, ...d.data() } as any)));
    setGames(gameSnap.docs.map(d => ({ id:d.id, ...d.data() } as any)));
    const current = tests.find(s => s.id === seasonId) || tests[0];
    if (current) {
      setSeasonId(current.id);
      const ms = current.testNow?.toMillis?.() ?? Date.now();
      setValue(toLocalInput(ms));
    }
  }

  useEffect(() => {
    getTestToolsEnabled().then(setFeatureEnabled).catch(() => setFeatureEnabled(false));
  }, []);

  useEffect(() => {
    if (featureEnabled) load();
  }, [featureEnabled]);

  const season = seasons.find(s => s.id === seasonId);
  const seasonRounds = useMemo(() => rounds
    .filter(r => r.seasonId === seasonId)
    .sort((a,b) => a.number-b.number), [rounds, seasonId]);

  if (featureEnabled === null) return <div className="card">Loading…</div>;
  if (!featureEnabled) return <div className="card">Test tools are disabled. Enable them from Admin.</div>;

  async function apply() {
    if (!seasonId || !value) return;
    const timestamp = Timestamp.fromDate(new Date(value));
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    await authedJson(token, "/api/admin/test-clock", { body: { seasonId, testNowMs: timestamp.toMillis() } });
    setSeasons(rows => rows.map(s => s.id === seasonId ? { ...s, testNow: timestamp } : s));
    setMessage(`Test Clock set to ${formatLocalKickoff(timestamp.toMillis())}.`);
  }

  async function setActualNow() {
    const timestamp = Timestamp.now();
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    await authedJson(token, "/api/admin/test-clock", { body: { seasonId, testNowMs: timestamp.toMillis() } });
    setValue(toLocalInput(timestamp.toMillis()));
    setSeasons(rows => rows.map(s => s.id === seasonId ? { ...s, testNow: timestamp } : s));
    setMessage("Test Clock moved to the current real-world time.");
  }

  return <div className="stack">
    <div>
      <h1>Test Clock</h1>
      <p className="muted">Only TEST seasons use this clock. LIVE seasons always use real time.</p>
      <p className="muted">
        Kickoff times shown to players use their device/browser timezone. A game locks at the same real-world instant for everyone.
        TEST seasons can use the virtual time below so an Admin can verify week opening and game-lock behavior without changing live-season time.
      </p>
    </div>

    <div className="card stack">
      <div className="row">
        <div style={{minWidth:220}}>
          <label className="label">Test season</label>
          <select className="input" value={seasonId} onChange={e => {
            const id=e.target.value; setSeasonId(id);
            const next=seasons.find(s=>s.id===id); if(next) setValue(toLocalInput(next.testNow?.toMillis?.() ?? Date.now()));
          }}>
            {seasons.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        <div style={{minWidth:260}}>
          <label className="label">Virtual date/time ({browserTimeZone()})</label>
          <input className="input" type="datetime-local" value={value} onChange={e=>setValue(e.target.value)} />
        </div>
        <button className="btn" style={{alignSelf:"end"}} onClick={apply}>Apply Test Time</button>
        <button className="btn secondary" style={{alignSelf:"end"}} onClick={setActualNow}>Set to actual now</button>
      </div>
      {season?.testNow && <div><strong>Effective test time:</strong> {formatLocalKickoff(season.testNow.toMillis())}</div>}
      {message && <div className="muted">{message}</div>}
    </div>

    <div className="card">
      <h2>Week states</h2>
      <table className="table">
        <thead><tr><th>Week</th><th>State</th><th>Games</th><th>Opens</th></tr></thead>
        <tbody>
          {seasonRounds.map(round => {
            const rows=games.filter(g=>g.roundId===round.id);
            const state=season ? roundState(round, rows, season) : "UPCOMING";
            return <tr key={round.id}>
              <td>{round.name}</td>
              <td><span className={state==="COMPLETED"?"badge success":state==="IN PROGRESS"?"badge live":"badge"}>{state}</span></td>
              <td>{rows.length}</td>
              <td>{round.testOpenAt?.toMillis ? formatLocalKickoff(round.testOpenAt.toMillis()) : "Import schedule first"}</td>
            </tr>;
          })}
        </tbody>
      </table>
    </div>
  </div>;
}
