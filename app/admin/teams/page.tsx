"use client";

import { useEffect, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { listTeams, seedNFLTeams, updateTeam } from "@/lib/data";

export default function TeamsPage() {
  return (
    <RequireAuth admin>
      <TeamsInner />
    </RequireAuth>
  );
}

function TeamsInner() {
  const [teams, setTeams] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load() {
    setTeams(await listTeams("nfl"));
  }

  useEffect(() => {
    load();
  }, []);

  async function seed() {
    if (teams.length > 0) return;
    setBusy(true);
    setMessage("");

    try {
      await seedNFLTeams();
      await load();
      setMessage("NFL teams loaded successfully.");
    } catch (error) {
      console.error(error);
      setMessage("Could not load NFL teams.");
    } finally {
      setBusy(false);
    }
  }

  async function patch(team: any, field: string, value: any) {
    await updateTeam(team.id, { [field]: value });
    setTeams((ts) => ts.map((t) => (t.id === team.id ? { ...t, [field]: value } : t)));
  }

  const loaded = teams.length > 0;

  return (
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>NFL Teams</h1>
        <button
          className="btn"
          disabled={busy || loaded}
          onClick={seed}
          title={loaded ? "NFL teams are already loaded" : "Load all NFL teams into Firestore"}
        >
          {busy ? "Loading…" : loaded ? `NFL teams loaded (${teams.length})` : "Load NFL teams"}
        </button>
      </div>

      {message && <div className="card">{message}</div>}

      <div className="card">
        <table className="table">
          <thead>
            <tr>
              <th>Logo</th>
              <th>Team</th>
              <th>Abbr.</th>
              <th>Active</th>
            </tr>
          </thead>
          <tbody>
            {teams.map((team) => (
              <tr key={team.id}>
                <td><img src={team.logoUrl} className="logo" alt="" /></td>
                <td><input className="input" defaultValue={team.name} onBlur={(e) => patch(team, "name", e.target.value)} /></td>
                <td><input className="input" style={{ maxWidth: 90 }} defaultValue={team.abbreviation} onBlur={(e) => patch(team, "abbreviation", e.target.value)} /></td>
                <td><input type="checkbox" checked={team.active} onChange={(e) => patch(team, "active", e.target.checked)} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {!teams.length && <p className="muted">No teams yet. Click “Load NFL teams” once.</p>}
      </div>
    </div>
  );
}
