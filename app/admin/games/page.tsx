"use client";

import { useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { auth, db } from "@/lib/firebase";
import { authedJson } from "@/lib/authedFetch";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  Timestamp,
} from "firebase/firestore";
import { listSeasons, listTeams, toTimestamp } from "@/lib/data";
import { seasonNowMs, TEST_GAME_RESULT_DELAY_MS } from "@/lib/testClock";
import { browserTimeZone, formatLocalKickoff } from "@/lib/time";
import {
  applyPreviewKickoffEdits,
  buildKickoffRevealFields,
  previewKickoffInputValue,
  previewKickoffLabel,
  validatePreviewKickoffs,
  withOriginalKickoffs,
} from "@/lib/schedulePreviewEdit";
import { ADMIN_SCHEDULE_TIME_ZONE } from "@/lib/vancouverTime";

type EditState = {
  id: string;
  awayTeamId: string;
  homeTeamId: string;
  start: string;
} | null;

type SchedulePreview = {
  source: string;
  sourceEventId: string;
  awayAbbreviation: string;
  awayName: string;
  homeAbbreviation: string;
  homeName: string;
  startTime: string;
  originalStartTime: string;
  kickoffEdited: boolean;
  awayTeamId?: string;
  homeTeamId?: string;
  matchError?: string;
  historicalFinal?: boolean;
  historicalAwayScore?: number | null;
  historicalHomeScore?: number | null;
};

export default function GamesPage() {
  return <RequireAuth admin><GamesInner /></RequireAuth>;
}

function GamesInner() {
  const [teams, setTeams] = useState<any[]>([]);
  const [seasons, setSeasons] = useState<any[]>([]);
  const [rounds, setRounds] = useState<any[]>([]);
  const [roundId, setRoundId] = useState("");
  const [away, setAway] = useState("");
  const [home, setHome] = useState("");
  const [start, setStart] = useState("");
  const [games, setGames] = useState<any[]>([]);
  const [msg, setMsg] = useState("");
  const [edit, setEdit] = useState<EditState>(null);
  const [preview, setPreview] = useState<SchedulePreview[]>([]);
  const [previewEditing, setPreviewEditing] = useState(false);
  const [previewDrafts, setPreviewDrafts] = useState<Record<string, string>>({});
  const [importBusy, setImportBusy] = useState(false);

  function clearPreview() {
    setPreview([]);
    setPreviewEditing(false);
    setPreviewDrafts({});
  }

  async function loadGames(rid: string) {
    if (!rid) {
      setGames([]);
      return;
    }
    const snap = await getDocs(query(collection(db, "games"), where("roundId", "==", rid)));
    setGames(
      snap.docs
        .map((d) => ({ id: d.id, ...d.data() } as any))
        .sort((a, b) => a.startTime.toMillis() - b.startTime.toMillis())
    );
  }

  useEffect(() => {
    (async () => {
      const [teamRows, seasonRows, roundSnap] = await Promise.all([
        listTeams("nfl"),
        listSeasons(),
        getDocs(collection(db, "rounds")),
      ]);
      const rs = roundSnap.docs
        .map((d) => ({ id: d.id, ...d.data() } as any))
        .sort((a, b) => {
          const ay = seasonRows.find((s) => s.id === a.seasonId)?.year ?? 0;
          const by = seasonRows.find((s) => s.id === b.seasonId)?.year ?? 0;
          return by - ay || a.number - b.number;
        });
      setTeams(teamRows);
      setSeasons(seasonRows);
      setRounds(rs);
      if (rs[0]) setRoundId(rs[0].id);
    })();
  }, []);

  useEffect(() => {
    loadGames(roundId);
    setEdit(null);
    clearPreview();
    setMsg("");
  }, [roundId]);

  const teamMap = useMemo(() => Object.fromEntries(teams.map((t) => [t.id, t])), [teams]);
  const seasonMap = useMemo(() => Object.fromEntries(seasons.map((s) => [s.id, s])), [seasons]);
  const teamByAbbr = useMemo(
    () => Object.fromEntries(teams.map((t) => [String(t.abbreviation).toUpperCase(), t])),
    [teams]
  );

  const selectedRound = rounds.find((r) => r.id === roundId);
  const selectedSeason = selectedRound ? seasonMap[selectedRound.seasonId] : null;
  const contextYear = selectedSeason?.year ?? null;
  const contextWeek = selectedRound?.number ?? null;
  const importedGames = games.filter((g) => g.source === "espn");

  function effectiveNowForRound(rid = roundId) {
    const round = rounds.find((r) => r.id === rid);
    const season = round ? seasonMap[round.seasonId] : null;
    return seasonNowMs(season);
  }

  function teamName(id: string) {
    return teamMap[id]?.name ?? id;
  }

  function toLocalInputValue(timestamp: any) {
    const date = new Date(timestamp.toMillis());
    const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  }

  async function addGame() {
    setMsg("");
    if (!selectedRound || !away || !home || !start || away === home) {
      setMsg("Complete all fields and choose two different teams.");
      return;
    }
    const startTime = toTimestamp(start);
    const reveal = buildKickoffRevealFields(startTime.toDate().toISOString());
    if (!reveal) {
      setMsg("Choose a valid start time.");
      return;
    }
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    const gameId = `manual-${selectedRound.id}-${Date.now()}`;
    await authedJson(token, "/api/admin/games", {
      body: {
        action: "create",
        gameId,
        game: {
          leagueId: selectedRound.leagueId,
          seasonId: selectedRound.seasonId,
          roundId: selectedRound.id,
          awayTeamId: away,
          homeTeamId: home,
          startTimeMs: startTime.toMillis(),
          resultRevealAtMs: reveal.resultRevealAtMs,
          awayScore: null,
          homeScore: null,
          status: "scheduled",
          source: "manual",
        },
      },
    });
    setAway(""); setHome(""); setStart("");
    setMsg(`Game added to ${selectedRound.name}.`);
    await loadGames(selectedRound.id);
  }

  async function publish() {
    if (!selectedRound) return;
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    await authedJson(token, "/api/admin/rounds", { body: { roundId: selectedRound.id, patch: { published: true } } });
    setRounds((rows) => rows.map((r) => r.id === selectedRound.id ? { ...r, published: true } : r));
    setMsg(`${selectedRound.name} published.`);
  }

  async function unpublish() {
    if (!selectedRound) return;
    const started = games.some((game) => effectiveNowForRound() >= game.startTime.toMillis());
    if (started) {
      setMsg("This week cannot be unpublished because at least one game has already started.");
      return;
    }
    if (!window.confirm(`Unpublish ${selectedRound.name}?`)) return;
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    await authedJson(token, "/api/admin/rounds", { body: { roundId: selectedRound.id, patch: { published: false } } });
    setRounds((rows) => rows.map((r) => r.id === selectedRound.id ? { ...r, published: false } : r));
    setMsg(`${selectedRound.name} unpublished.`);
  }

  function startEdit(game: any) {
    if (effectiveNowForRound() >= game.startTime.toMillis()) {
      setMsg("This game has already started and can no longer be edited.");
      return;
    }
    setEdit({ id: game.id, awayTeamId: game.awayTeamId, homeTeamId: game.homeTeamId, start: toLocalInputValue(game.startTime) });
    setMsg("");
  }

  async function saveEdit() {
    if (!edit) return;
    if (!edit.awayTeamId || !edit.homeTeamId || !edit.start || edit.awayTeamId === edit.homeTeamId) {
      setMsg("Choose two different teams and a valid start time.");
      return;
    }
    const current = games.find((g) => g.id === edit.id);
    if (!current) return setMsg("Game not found.");
    if (effectiveNowForRound() >= current.startTime.toMillis()) {
      setMsg("This game has already started and can no longer be edited.");
      setEdit(null);
      return;
    }
    const startTime = toTimestamp(edit.start);
    const reveal = buildKickoffRevealFields(startTime.toDate().toISOString());
    if (!reveal) {
      setMsg("Choose two different teams and a valid start time.");
      return;
    }
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    await authedJson(token, "/api/admin/games", {
      body: {
        action: "edit",
        gameId: edit.id,
        game: {
          seasonId: current.seasonId,
          roundId: current.roundId,
          awayTeamId: edit.awayTeamId,
          homeTeamId: edit.homeTeamId,
          startTimeMs: startTime.toMillis(),
          resultRevealAtMs: reveal.resultRevealAtMs,
        },
      },
    });
    setEdit(null);
    setMsg("Game updated.");
    await loadGames(roundId);
  }

  async function removeGame(game: any) {
    if (effectiveNowForRound() >= game.startTime.toMillis()) {
      setMsg("This game has already started and cannot be deleted.");
      return;
    }
    if (!window.confirm(`Delete ${teamName(game.awayTeamId)} @ ${teamName(game.homeTeamId)}?`)) return;
    const token = await auth.currentUser?.getIdToken();
    if (!token) throw new Error("Not authenticated.");
    await authedJson(token, "/api/admin/games", { body: { action: "delete", gameId: game.id } });
    setMsg("Game deleted.");
    await loadGames(roundId);
  }

  async function previewSchedule() {
    if (!selectedRound || !selectedSeason || !contextYear || !contextWeek) {
      setMsg("Select a season/week first.");
      return;
    }
    setImportBusy(true); setMsg(""); clearPreview();
    try {
      const response = await fetch(`/api/nfl/schedule?year=${contextYear}&week=${contextWeek}`, { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload?.error || "Could not load NFL schedule.");
      if (Number(payload.year) !== Number(contextYear) || Number(payload.week) !== Number(contextWeek)) {
        throw new Error("Schedule provider returned a different season/week. Import was blocked.");
      }
      const matched = (payload.games || []).map((game: {
        source: string;
        sourceEventId: string;
        awayAbbreviation: string;
        awayName: string;
        homeAbbreviation: string;
        homeName: string;
        startTime: string;
        historicalFinal?: boolean;
        historicalAwayScore?: number | null;
        historicalHomeScore?: number | null;
      }) => {
        const awayTeam = teamByAbbr[game.awayAbbreviation];
        const homeTeam = teamByAbbr[game.homeAbbreviation];
        return {
          ...game,
          awayTeamId: awayTeam?.id,
          homeTeamId: homeTeam?.id,
          matchError: !awayTeam || !homeTeam
            ? `Team match failed: ${game.awayAbbreviation} / ${game.homeAbbreviation}`
            : undefined,
        };
      });
      const normalized: SchedulePreview[] = withOriginalKickoffs(matched);
      setPreview(normalized);
      if (!normalized.length) setMsg(`No NFL games found for ${contextYear} ${selectedRound.name}.`);
    } catch (error: any) {
      console.error(error);
      setMsg(error.message || "Could not preview NFL schedule.");
    } finally {
      setImportBusy(false);
    }
  }

  function beginPreviewEdit() {
    setPreviewDrafts(
      Object.fromEntries(preview.map(game => [game.sourceEventId, previewKickoffInputValue(game.startTime)]))
    );
    setPreviewEditing(true);
    setMsg("");
  }

  function cancelPreviewEdit() {
    setPreviewEditing(false);
    setPreviewDrafts({});
    setMsg("");
  }

  function savePreviewEdit() {
    const result = applyPreviewKickoffEdits(preview, previewDrafts);
    if (!result.ok) {
      setMsg(result.error);
      return;
    }
    setPreview(result.games);
    setPreviewEditing(false);
    setPreviewDrafts({});
    const editedCount = result.games.filter(game => game.kickoffEdited).length;
    setMsg(
      editedCount
        ? `Preview updated · ${editedCount} kickoff${editedCount === 1 ? "" : "s"} modified. Changes are not saved until Import.`
        : "Preview unchanged."
    );
  }

  async function importSchedule() {
    if (!selectedRound || !selectedSeason || !contextYear || !contextWeek) return;
    if (previewEditing) {
      return setMsg("Save or cancel schedule edits before importing.");
    }
    const gate = validatePreviewKickoffs(preview);
    if (!gate.ok) return setMsg(gate.error);

    setImportBusy(true); setMsg("");
    try {
      // Import uses the current in-memory preview (including Admin kickoff edits).
      // It does not refetch nflverse.
      for (const game of preview) {
        const times = buildKickoffRevealFields(game.startTime);
        if (!times) throw new Error(`Invalid kickoff for ${game.sourceEventId}.`);
        const gameId = `espn-${game.sourceEventId}`;
        const token = await auth.currentUser?.getIdToken();
        if (!token) throw new Error("Not authenticated.");
        await authedJson(token, "/api/admin/games", {
          body: {
            action: "create",
            gameId,
            game: {
              leagueId: selectedRound.leagueId,
              seasonId: selectedRound.seasonId,
              roundId: selectedRound.id,
              awayTeamId: game.awayTeamId,
              homeTeamId: game.homeTeamId,
              startTimeMs: times.startMs,
              awayScore: null,
              homeScore: null,
              status: "scheduled",
              source: game.source,
              sourceEventId: game.sourceEventId,
              sourceYear: Number(contextYear),
              sourceWeek: Number(contextWeek),
              historicalFinal: game.historicalFinal === true,
              historicalAwayScore: game.historicalAwayScore ?? null,
              historicalHomeScore: game.historicalHomeScore ?? null,
              resultRevealAtMs: times.resultRevealAtMs,
            },
          },
        });
      }

      if (selectedSeason.mode === "test" && preview.length) {
        const firstKickoff = Math.min(...preview.map((g) => new Date(g.startTime).getTime()));
        let openAt = selectedRound.number === 1 ? firstKickoff - 35 * 24 * 60 * 60 * 1000 : firstKickoff;
        if (selectedRound.number > 1) {
          const previousRound = rounds.find((r) => r.seasonId === selectedRound.seasonId && r.number === selectedRound.number - 1);
          if (previousRound) {
            const prevSnap = await getDocs(query(collection(db, "games"), where("roundId", "==", previousRound.id)));
            const previousEnds = prevSnap.docs.map((d) => {
              const g = d.data() as any;
              return g.resultRevealAt?.toMillis?.() ?? g.startTime.toMillis() + TEST_GAME_RESULT_DELAY_MS;
            });
            if (previousEnds.length) openAt = Math.max(...previousEnds);
          }
        }
        const openTimestamp = Timestamp.fromMillis(openAt);
        const token = await auth.currentUser?.getIdToken();
        if (!token) throw new Error("Not authenticated.");
        await authedJson(token, "/api/admin/rounds", {
          body: { roundId: selectedRound.id, patch: { published: false, testOpenAtMs: openAt } },
        });
        setRounds((rows) => rows.map((r) => r.id === selectedRound.id ? { ...r, testOpenAt: openTimestamp } : r));
      }

      const count = preview.length;
      const editedCount = preview.filter(game => game.kickoffEdited).length;
      clearPreview();
      await loadGames(selectedRound.id);
      setMsg(
        `✓ ${count} games imported into ${contextYear} ${selectedRound.name}` +
          (editedCount ? ` · ${editedCount} kickoff${editedCount === 1 ? "" : "s"} used Admin corrections` : "") +
          `. Re-importing this same week repairs/moves those schedule games into the correct week without duplicates.`
      );
    } catch (error: any) {
      console.error(error);
      setMsg(error.message || "NFL schedule import failed.");
    } finally {
      setImportBusy(false);
    }
  }

  const label = selectedRound && selectedSeason
    ? `${selectedSeason.year} · ${selectedRound.name}${selectedSeason.mode === "test" ? " · TEST" : ""}`
    : "Select week";

  return <div className="stack">
    <div className="row">
      <h1 style={{ margin: 0 }}>Games</h1>
      <select className="input" style={{ maxWidth: 320 }} value={roundId} onChange={(e) => setRoundId(e.target.value)}>
        {rounds.map((r) => <option key={r.id} value={r.id}>
          {seasonMap[r.seasonId]?.year ? `${seasonMap[r.seasonId].year} · ` : ""}{r.name}{seasonMap[r.seasonId]?.mode === "test" ? " · TEST" : (r.published ? " · Published" : "")}
        </option>)}
      </select>
      {selectedSeason?.mode === "test" ? <span className="badge">TEST season · visibility follows Test Clock</span>
        : selectedRound?.published ? <button className="btn secondary" onClick={unpublish}>Unpublish week</button>
        : <button className="btn secondary" onClick={publish} disabled={!selectedRound}>Publish week</button>}
    </div>

    <div className="muted">Selected context: <strong>{label}</strong>. All preview, import, manual add and game rows below belong to this exact week. Display timezone: <strong>{browserTimeZone()}</strong>.</div>
    {msg && <div className="card">{msg}</div>}

    <div className="card stack">
      <div className="row between">
        <div>
          <h2 style={{ marginBottom: 4 }}>NFL schedule</h2>
          <div className="muted">{contextYear && contextWeek ? `${contextYear} · Week ${contextWeek}` : "Select a week"}</div>
        </div>
        {importedGames.length > 0 && preview.length === 0 && <span className="badge success">✓ {importedGames.length} schedule games in this week</span>}
      </div>
      <div className="row">
        <button className="btn secondary" onClick={previewSchedule} disabled={importBusy || !selectedRound}>
          {importBusy ? "Loading…" : importedGames.length ? "Preview / repair schedule" : "Preview schedule"}
        </button>
        {preview.length > 0 && <button className="btn" onClick={importSchedule} disabled={importBusy || previewEditing}>Import {preview.length} games into {selectedRound?.name}</button>}
        {preview.length > 0 && <button className="btn secondary" onClick={clearPreview} disabled={importBusy}>Cancel preview</button>}
      </div>

      {preview.length > 0 && <div className="stack">
        <div className="row between">
          <div className="badge">PREVIEW ONLY · not saved yet · times in {ADMIN_SCHEDULE_TIME_ZONE}</div>
          {!previewEditing ? (
            <button className="btn secondary" onClick={beginPreviewEdit} disabled={importBusy}>Edit schedule</button>
          ) : (
            <div className="row">
              <button className="btn" onClick={savePreviewEdit} disabled={importBusy}>Save changes</button>
              <button className="btn secondary" onClick={cancelPreviewEdit} disabled={importBusy}>Cancel</button>
            </div>
          )}
        </div>
        <table className="table"><thead><tr><th>Away</th><th>Home</th><th>Kickoff ({ADMIN_SCHEDULE_TIME_ZONE})</th><th>Match</th></tr></thead><tbody>
          {preview.map((game) => <tr key={game.sourceEventId}>
            <td>{game.awayName}</td>
            <td>{game.homeName}</td>
            <td>
              {previewEditing ? (
                <input
                  className="input"
                  type="datetime-local"
                  value={previewDrafts[game.sourceEventId] ?? ""}
                  onChange={e => setPreviewDrafts(current => ({ ...current, [game.sourceEventId]: e.target.value }))}
                />
              ) : (
                <div className="row">
                  <span>{previewKickoffLabel(game.startTime)}</span>
                  {game.kickoffEdited && <span className="badge live">Modified</span>}
                </div>
              )}
            </td>
            <td>{game.matchError ? <span className="badge live">{game.matchError}</span> : <span className="badge success">Ready{game.historicalFinal ? ` · Final ${game.historicalAwayScore}–${game.historicalHomeScore}` : ""}</span>}</td>
          </tr>)}
        </tbody></table>
      </div>}
    </div>

    <div className="card">
      <div className="row between"><h2 style={{ margin: 0 }}>Games in {selectedRound?.name || "selected week"}</h2><span className="badge">{games.length} games</span></div>
      {!games.length && <p className="muted">No games saved in this week yet.</p>}
      {!!games.length && <table className="table"><thead><tr><th>Away</th><th>Home</th><th>Start</th><th>Status</th><th>Actions</th></tr></thead><tbody>
        {games.map((game) => {
          const locked = effectiveNowForRound() >= game.startTime.toMillis();
          const isEditing = edit?.id === game.id;
          return <tr key={game.id}>
            <td>{isEditing ? <select className="input" value={edit!.awayTeamId} onChange={(e) => setEdit({ ...edit!, awayTeamId: e.target.value })}>{teams.filter(t=>t.active).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select> : <div className="row">{teamMap[game.awayTeamId]?.logoUrl && <img src={teamMap[game.awayTeamId].logoUrl} className="logo" alt=""/>}<span>{teamName(game.awayTeamId)}</span></div>}</td>
            <td>{isEditing ? <select className="input" value={edit!.homeTeamId} onChange={(e) => setEdit({ ...edit!, homeTeamId: e.target.value })}>{teams.filter(t=>t.active).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select> : <div className="row">{teamMap[game.homeTeamId]?.logoUrl && <img src={teamMap[game.homeTeamId].logoUrl} className="logo" alt=""/>}<span>{teamName(game.homeTeamId)}</span></div>}</td>
            <td>{isEditing ? <input className="input" type="datetime-local" value={edit!.start} onChange={(e) => setEdit({ ...edit!, start: e.target.value })}/> : formatLocalKickoff(game.startTime.toMillis())}</td>
            <td>{locked ? <span className="badge live">LOCKED</span> : <span className="badge">{game.status}</span>}</td>
            <td>{isEditing ? <div className="row"><button className="btn" onClick={saveEdit}>Save</button><button className="btn secondary" onClick={()=>setEdit(null)}>Cancel</button></div> : <div className="row"><button className="btn secondary" disabled={locked} onClick={()=>startEdit(game)}>Edit</button><button className="btn danger" disabled={locked} onClick={()=>removeGame(game)}>Delete</button></div>}</td>
          </tr>;
        })}
      </tbody></table>}
    </div>

    <details className="card">
      <summary style={{ cursor: "pointer", fontWeight: 700 }}>+ Add game manually to {selectedRound?.name || "selected week"}</summary>
      <div className="game-line" style={{ marginTop: 14 }}>
        <select className="input" value={away} onChange={(e)=>setAway(e.target.value)}><option value="">Away team</option>{teams.filter(t=>t.active).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <b>VS</b>
        <select className="input" value={home} onChange={(e)=>setHome(e.target.value)}><option value="">Home team</option>{teams.filter(t=>t.active).map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select>
        <input className="input" type="datetime-local" value={start} onChange={(e)=>setStart(e.target.value)}/>
      </div>
      <div className="row" style={{ marginTop: 12 }}><button className="btn" onClick={addGame}>Add game</button><span className="muted">Manual time uses this browser's local timezone.</span></div>
    </details>
  </div>;
}
