"use client";

import { useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { db } from "@/lib/firebase";
import { browserTimeZone, formatLocalKickoff } from "@/lib/time";
import { winnerTeamId } from "@/lib/scoring";
import { materializeGame, seasonNowMs } from "@/lib/testClock";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import { listSeasons, listTeams } from "@/lib/data";
import {
  applyCandidatesFromPreview,
  classifyWeekNflResultSync,
  revalidateApplyCandidate,
  summarizeNflSyncPreview,
  type LocalGameForSync,
  type NflSyncPreviewRow,
  type NflverseGameForSync,
} from "@/lib/nflResultSync";

export default function ResultsPage() {
  return (
    <RequireAuth admin>
      <ResultsInner />
    </RequireAuth>
  );
}

function scoreLabel(away: number | null, home: number | null) {
  if (away === null || home === null) return "—";
  return `${away}–${home}`;
}

function outcomeLabel(outcome: NflSyncPreviewRow["outcome"]) {
  switch (outcome) {
    case "willUpdate":
      return "Will update";
    case "alreadyMatches":
      return "Already matches";
    case "conflict":
      return "Conflict";
    case "noScoreYet":
      return "No final score yet";
    case "tooRecent":
      return "Too recent (< 8h)";
    case "invalidKickoff":
      return "Invalid kickoff time";
    case "unmatched":
      return "Unmatched";
    default:
      return outcome;
  }
}

function ResultsInner() {
  const [rounds, setRounds] = useState<any[]>([]);
  const [games, setGames] = useState<any[]>([]);
  const [teams, setTeams] = useState<any[]>([]);
  const [seasons, setSeasons] = useState<any[]>([]);
  const [roundId, setRoundId] = useState("");
  const [scores, setScores] = useState<Record<string, { away: string; home: string }>>({});
  const [message, setMessage] = useState("");
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncPreview, setSyncPreview] = useState<NflSyncPreviewRow[] | null>(null);

  useEffect(() => {
    (async () => {
      const [roundSnap, teamRows, seasonRows] = await Promise.all([
        getDocs(collection(db, "rounds")),
        listTeams("nfl"),
        listSeasons(),
      ]);
      const rows = roundSnap.docs
        .map(d => ({ id: d.id, ...d.data() } as any))
        .sort((a, b) => b.seasonId.localeCompare(a.seasonId) || a.number - b.number);
      setRounds(rows);
      setTeams(teamRows);
      setSeasons(seasonRows);
      if (rows[0]) setRoundId(rows[0].id);
    })();
  }, []);

  const seasonMap = useMemo(
    () => Object.fromEntries(seasons.map(s => [s.id, s])),
    [seasons]
  );
  const selectedRound = rounds.find(r => r.id === roundId);
  const selectedSeason = selectedRound ? seasonMap[selectedRound.seasonId] : null;
  const contextYear = selectedSeason?.year ? Number(selectedSeason.year) : null;
  const contextWeek = selectedRound?.number ? Number(selectedRound.number) : null;

  async function loadGames() {
    const snap = await getDocs(collection(db, "games"));
    const raw = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as any))
      .filter(g => g.roundId === roundId)
      .sort((a, b) => a.startTime.toMillis() - b.startTime.toMillis());
    const rows = raw.map(g => materializeGame(g, selectedSeason));
    setGames(rows);
    setScores(
      Object.fromEntries(
        rows.map(g => [
          g.id,
          {
            away: g.awayScore === null ? "" : String(g.awayScore),
            home: g.homeScore === null ? "" : String(g.homeScore),
          },
        ])
      )
    );
  }

  useEffect(() => {
    if (roundId) {
      setSyncPreview(null);
      loadGames();
    }
  }, [roundId, seasons]);

  const teamMap = useMemo(
    () => Object.fromEntries(teams.map(t => [t.id, t])),
    [teams]
  );

  const syncCounts = useMemo(
    () => (syncPreview ? summarizeNflSyncPreview(syncPreview) : null),
    [syncPreview]
  );
  const willUpdateCount = syncCounts?.willUpdate ?? 0;

  async function setFinal(game: any) {
    const values = scores[game.id];
    const awayScore = Number(values?.away);
    const homeScore = Number(values?.home);
    if (
      values?.away === "" ||
      values?.home === "" ||
      !Number.isInteger(awayScore) ||
      !Number.isInteger(homeScore) ||
      awayScore < 0 ||
      homeScore < 0
    ) {
      setMessage("Enter valid non-negative whole-number scores for both teams.");
      return;
    }
    if (game.status === "final" && !game.historicalFinal) {
      const ok = window.confirm("This game is already final. Update the final score?");
      if (!ok) return;
    }
    await updateDoc(doc(db, "games", game.id), {
      awayScore,
      homeScore,
      status: "final",
      finalizedAt: serverTimestamp(),
    });
    setMessage("Final score saved.");
    await loadGames();
  }

  async function checkNflResults() {
    if (!selectedRound || !contextYear || !contextWeek) {
      setMessage("Select a season/week first.");
      return;
    }

    setSyncBusy(true);
    setMessage("");
    try {
      const response = await fetch(
        `/api/nfl/schedule?year=${contextYear}&week=${contextWeek}`,
        { cache: "no-store" }
      );
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload?.error || "Could not load NFL results.");
      }
      if (
        Number(payload.year) !== Number(contextYear) ||
        Number(payload.week) !== Number(contextWeek)
      ) {
        throw new Error("Schedule provider returned a different season/week.");
      }

      const nflverseGames: NflverseGameForSync[] = (payload.games || []).map(
        (game: any) => ({
          sourceEventId: String(game.sourceEventId || ""),
          historicalFinal: game.historicalFinal === true,
          historicalAwayScore: game.historicalAwayScore ?? null,
          historicalHomeScore: game.historicalHomeScore ?? null,
        })
      );

      // Re-read current Firestore games for this round (not materialized TEST overlay).
      const snap = await getDocs(collection(db, "games"));
      const localGames: LocalGameForSync[] = snap.docs
        .map(d => ({ id: d.id, ...d.data() } as any))
        .filter(g => g.roundId === roundId)
        .map(g => ({
          id: g.id,
          status: g.status,
          awayScore: g.awayScore ?? null,
          homeScore: g.homeScore ?? null,
          sourceEventId: g.sourceEventId ?? null,
          startTimeMs: g.startTime?.toMillis?.() ?? 0,
        }));

      const preview = classifyWeekNflResultSync(
        localGames,
        nflverseGames,
        Date.now()
      );
      setSyncPreview(preview);

      const counts = summarizeNflSyncPreview(preview);
      setMessage(
        `Check complete: ${counts.willUpdate} to update · ${counts.tooRecent} too recent · ${counts.invalidKickoff} invalid kickoff · ${counts.noScoreYet} no score · ${counts.alreadyMatches} match · ${counts.conflict} conflict · ${counts.unmatched} unmatched.`
      );
    } catch (error: any) {
      console.error(error);
      setSyncPreview(null);
      setMessage(error?.message || "Could not check NFL results.");
    } finally {
      setSyncBusy(false);
    }
  }

  async function applyNflResults() {
    if (!syncPreview?.length) {
      setMessage("Run Check NFL Results first.");
      return;
    }

    const candidates = applyCandidatesFromPreview(syncPreview);
    if (!candidates.length) {
      setMessage("Nothing to apply.");
      return;
    }

    setSyncBusy(true);
    setMessage("");
    try {
      let applied = 0;
      let skippedFinal = 0;
      let skippedOther = 0;

      for (const row of candidates) {
        const ref = doc(db, "games", row.localGameId);
        const liveSnap = await getDoc(ref);
        if (!liveSnap.exists()) {
          skippedOther++;
          continue;
        }
        const data = liveSnap.data() as any;
        const liveLocal: LocalGameForSync = {
          id: liveSnap.id,
          status: data.status,
          awayScore: data.awayScore ?? null,
          homeScore: data.homeScore ?? null,
          sourceEventId: data.sourceEventId ?? null,
          startTimeMs: data.startTime?.toMillis?.() ?? 0,
        };

        const gate = revalidateApplyCandidate(liveLocal, row, Date.now());
        if (!gate.ok) {
          if (gate.reason === "became_final") skippedFinal++;
          else skippedOther++;
          continue;
        }

        await updateDoc(ref, {
          awayScore: gate.awayScore,
          homeScore: gate.homeScore,
          status: "final",
          finalizedAt: serverTimestamp(),
        });
        applied++;
      }

      setSyncPreview(null);
      await loadGames();
      setMessage(
        `Apply complete: ${applied} updated · ${skippedFinal} skipped (already final) · ${skippedOther} skipped (other).`
      );
    } catch (error: any) {
      console.error(error);
      setMessage(error?.message || "Could not apply NFL results.");
    } finally {
      setSyncBusy(false);
    }
  }

  return (
    <div className="stack">
      <div className="row">
        <h1 style={{ margin: 0 }}>Results</h1>
        <select
          className="input"
          style={{ maxWidth: 320 }}
          value={roundId}
          onChange={e => setRoundId(e.target.value)}
        >
          {rounds.map(r => (
            <option key={r.id} value={r.id}>
              {seasonMap[r.seasonId]?.year ? `${seasonMap[r.seasonId].year} · ` : ""}
              {r.name}
              {seasonMap[r.seasonId]?.mode === "test" ? " · TEST" : ""}
            </option>
          ))}
        </select>
      </div>
      <div className="muted">
        Times are shown in <strong>{browserTimeZone()}</strong>. Tied finals are excluded from
        attempts.
      </div>
      {selectedSeason?.mode === "test" && (
        <div className="card test-clock-banner">
          <strong>TEST TIME:</strong> {formatLocalKickoff(seasonNowMs(selectedSeason))} · Historical
          scores appear automatically about 4 hours after kickoff.
        </div>
      )}
      {message && <div className="card">{message}</div>}

      <div className="card stack">
        <div className="row between">
          <div>
            <h2 style={{ marginBottom: 4 }}>NFL results sync</h2>
            <div className="muted">
              Manual check from nflverse for{" "}
              <strong>
                {contextYear && contextWeek
                  ? `${contextYear} · Week ${contextWeek}`
                  : "selected week"}
              </strong>
              . Applies only completed scores at least 8 hours after kickoff. Never overwrites an
              existing final.
            </div>
          </div>
        </div>
        <div className="row">
          <button
            className="btn secondary"
            onClick={checkNflResults}
            disabled={syncBusy || !selectedRound}
          >
            {syncBusy ? "Working…" : "Check NFL Results"}
          </button>
          <button
            className="btn"
            onClick={applyNflResults}
            disabled={syncBusy || willUpdateCount === 0}
          >
            Apply Results{willUpdateCount ? ` (${willUpdateCount})` : ""}
          </button>
          {syncPreview && (
            <button
              className="btn secondary"
              onClick={() => setSyncPreview(null)}
              disabled={syncBusy}
            >
              Clear preview
            </button>
          )}
        </div>

        {syncPreview && (
          <div className="responsive-table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Game</th>
                  <th>Local</th>
                  <th>NFL</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {syncPreview.map(row => {
                  const game = games.find(g => g.id === row.localGameId);
                  const away = game ? teamMap[game.awayTeamId] : null;
                  const home = game ? teamMap[game.homeTeamId] : null;
                  const label = game
                    ? `${away?.abbreviation || game.awayTeamId} @ ${home?.abbreviation || game.homeTeamId}`
                    : row.localGameId;
                  return (
                    <tr key={row.localGameId}>
                      <td>
                        <strong>{label}</strong>
                      </td>
                      <td>
                        {row.localStatus}
                        {row.localStatus === "final"
                          ? ` · ${scoreLabel(row.localAwayScore, row.localHomeScore)}`
                          : ""}
                      </td>
                      <td>{scoreLabel(row.nflAwayScore, row.nflHomeScore)}</td>
                      <td>
                        <span
                          className={
                            row.outcome === "willUpdate"
                              ? "badge success"
                              : row.outcome === "conflict"
                                ? "badge live"
                                : "badge"
                          }
                        >
                          {outcomeLabel(row.outcome)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <table className="table">
          <thead>
            <tr>
              <th>Game</th>
              <th>Kickoff</th>
              <th>Away score</th>
              <th>Home score</th>
              <th>Result</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {games.map(game => {
              const winner = winnerTeamId(game);
              const away = teamMap[game.awayTeamId];
              const home = teamMap[game.homeTeamId];
              const historical = selectedSeason?.mode === "test" && game.historicalFinal;
              return (
                <tr key={game.id}>
                  <td>
                    <strong>{away?.name || game.awayTeamId}</strong> @{" "}
                    <strong>{home?.name || game.homeTeamId}</strong>
                  </td>
                  <td>{formatLocalKickoff(game.startTime.toMillis())}</td>
                  <td>
                    <input
                      className="input score-input"
                      type="number"
                      min={0}
                      step={1}
                      disabled={historical}
                      value={scores[game.id]?.away ?? ""}
                      onChange={e =>
                        setScores(c => ({
                          ...c,
                          [game.id]: { away: e.target.value, home: c[game.id]?.home ?? "" },
                        }))
                      }
                    />
                  </td>
                  <td>
                    <input
                      className="input score-input"
                      type="number"
                      min={0}
                      step={1}
                      disabled={historical}
                      value={scores[game.id]?.home ?? ""}
                      onChange={e =>
                        setScores(c => ({
                          ...c,
                          [game.id]: { away: c[game.id]?.away ?? "", home: e.target.value },
                        }))
                      }
                    />
                  </td>
                  <td>
                    {game.status !== "final" ? (
                      <span className="badge">Not final</span>
                    ) : winner === null ? (
                      <span className="badge">TIE</span>
                    ) : (
                      <span className="badge success">
                        {(winner ? teamMap[winner]?.abbreviation : undefined) || "Winner"}
                      </span>
                    )}
                  </td>
                  <td>
                    {historical ? (
                      <span className="badge">Historical result</span>
                    ) : (
                      <button className="btn" onClick={() => setFinal(game)}>
                        {game.status === "final" ? "Update Final" : "Set Final"}
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!games.length && <p className="muted">No games in this week.</p>}
      </div>
    </div>
  );
}
