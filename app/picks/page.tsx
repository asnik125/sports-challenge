"use client";

import { useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import {
  getUserPicks,
  listGames,
  listPublishedRounds,
  listSeasons,
  listTeams,
  savePick,
} from "@/lib/data";
import { browserTimeZone, formatLocalKickoff } from "@/lib/time";
import { pickOutcome } from "@/lib/scoring";
import { materializeGame, seasonNowMs } from "@/lib/testClock";

export default function PicksPage() {
  return <RequireAuth><PicksInner /></RequireAuth>;
}

function PicksInner() {
  const { user } = useAuth();
  const [rounds, setRounds] = useState<any[]>([]);
  const [seasons, setSeasons] = useState<any[]>([]);
  const [roundId, setRoundId] = useState("");
  const [games, setGames] = useState<any[]>([]);
  const [teams, setTeams] = useState<any[]>([]);
  const [picks, setPicks] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");
  const [, setTick] = useState(Date.now());

  useEffect(() => {
    (async () => {
      const [rs, ss, ts] = await Promise.all([
        listPublishedRounds(), listSeasons(), listTeams("nfl")
      ]);
      setRounds(rs); setSeasons(ss); setTeams(ts);
      if (rs[0]) setRoundId(rs[0].id);
    })();
  }, []);

  useEffect(() => {
    if (!roundId || !user) return;
    (async () => {
      const [gs, ps] = await Promise.all([
        listGames(roundId), getUserPicks(user.uid, roundId)
      ]);
      setGames(gs);
      setPicks(Object.fromEntries(ps.map((p:any)=>[p.gameId,p.selectedTeamId])));
    })();
  }, [roundId,user]);

  useEffect(() => {
    const timer=window.setInterval(()=>setTick(Date.now()),30000);
    return ()=>window.clearInterval(timer);
  },[]);

  const teamMap=useMemo(()=>Object.fromEntries(teams.map(t=>[t.id,t])),[teams]);
  const seasonMap=useMemo(()=>Object.fromEntries(seasons.map(s=>[s.id,s])),[seasons]);
  const selectedRound=rounds.find(r=>r.id===roundId);
  const selectedSeason=selectedRound ? seasonMap[selectedRound.seasonId] : null;
  const effectiveNow=seasonNowMs(selectedSeason);
  const selectedPickCount=games.reduce((count,game)=>count+(picks[game.id]?1:0),0);
  const missingPickCount=Math.max(0,games.length-selectedPickCount);
  const picksComplete=games.length>0 && missingPickCount===0;

  async function choose(game:any, teamId:string) {
    if(!user) return;
    if(picks[game.id] === teamId) return;

    const previousTeamId = picks[game.id];
    setMsg("");

    // Optimistic UI: show the player's choice immediately while Firestore saves
    // in the background. Security Rules still enforce week-open and kickoff locks.
    setPicks(p=>({...p,[game.id]:teamId}));

    try {
      await savePick({userId:user.uid,gameId:game.id,roundId:game.roundId,seasonId:game.seasonId,selectedTeamId:teamId});
    } catch(e:any) {
      // Roll back only if this failed request is still the visible choice. If the
      // player clicked another team meanwhile, do not overwrite the newer choice.
      setPicks(p=>{
        if(p[game.id] !== teamId) return p;
        const next = {...p};
        if(previousTeamId) next[game.id] = previousTeamId;
        else delete next[game.id];
        return next;
      });

      const code = e?.code || "";
      setMsg(code === "permission-denied"
        ? "This game is already locked or this week is not open."
        : (e?.message || "Could not save this pick."));
    }
  }

  return <div className="stack">
    <div className="row">
      <h1 style={{margin:0}}>Picks</h1>
      <select className="input" style={{maxWidth:320}} value={roundId} onChange={e=>setRoundId(e.target.value)}>
        {rounds.map(r=><option key={r.id} value={r.id}>{seasonMap[r.seasonId]?.year ? `${seasonMap[r.seasonId].year} · ` : ""}{r.name}{seasonMap[r.seasonId]?.mode==="test" ? " · TEST" : ""}</option>)}
      </select>
    </div>

    <div className="muted">
      Kickoff times are shown in your local timezone: <strong>{browserTimeZone()}</strong>.
      {selectedSeason?.mode === "test" ? <> TEST clock: <strong>{formatLocalKickoff(effectiveNow)}</strong>.</> : <> Picks lock at the same real-world moment for every player.</>}
    </div>

    {games.length>0 && <div>
      <span className={"badge "+(picksComplete?"success":"live")}>
        Picks: {selectedPickCount} / {games.length} · {picksComplete?"Complete":`${missingPickCount} missing`}
      </span>
    </div>}

    {msg && <div className="card">{msg}</div>}
    {!games.length && <div className="card muted">No available games yet.</div>}

    {games.map(rawGame=>{
      const game=materializeGame(rawGame, selectedSeason);
      const away=teamMap[game.awayTeamId], home=teamMap[game.homeTeamId];
      const locked=effectiveNow>=game.startTime.toMillis();
      const selectedTeamId=picks[game.id];
      const outcome=pickOutcome(game,selectedTeamId);

      return <div className="card stack" key={game.id}>
        <div className="row">
          <b>{formatLocalKickoff(game.startTime.toMillis())}</b>
          <span className={"badge "+(locked?"live":"")}>{locked?"LOCKED":"OPEN"}</span>
          {game.status==="final" && <span className="badge success">FINAL</span>}
        </div>

      <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) 24px minmax(0,1fr)",gap:"6px",width:"100%"}}>
        {away && <button
          className={"team-pick "+(selectedTeamId===away.id?"selected ":"")+(locked&&selectedTeamId!==away.id?"locked-unselected":"")+(locked&&selectedTeamId===away.id?"locked-selected":"")}
          disabled={locked}
          onClick={()=>choose(game,away.id)}>
          <img className="logo" src={away.logoUrl} alt=""/>
          <span><b className="team-name">{away.name}</b><br/><span className="muted">{away.abbreviation}{locked&&selectedTeamId===away.id?" · YOUR PICK ✓":""}</span></span>
        </button>}
      
        <div style={{display:"flex",alignItems:"center",justifyContent:"center",fontWeight:700,fontSize:"18px"}}>
          @
        </div>
      
        {home && <button
          className={"team-pick "+(selectedTeamId===home.id?"selected ":"")+(locked&&selectedTeamId!==home.id?"locked-unselected":"")+(locked&&selectedTeamId===home.id?"locked-selected":"")}
          disabled={locked}
          onClick={()=>choose(game,home.id)}>
          <img className="logo" src={home.logoUrl} alt=""/>
          <span><b className="team-name">{home.name}</b><br/><span className="muted">{home.abbreviation}{locked&&selectedTeamId===home.id?" · YOUR PICK ✓":""}</span></span>
        </button>}
      </div>

        {game.status==="final" && <div className="row between">
          <div className="score">{away?.abbreviation} {game.awayScore} — {home?.abbreviation} {game.homeScore}</div>
          {outcome==="correct" && <span className="badge success">YOUR PICK: CORRECT ✓</span>}
          {outcome==="wrong" && <span className="badge live">YOUR PICK: WRONG ✕</span>}
          {outcome==="tie" && <span className="badge">TIE · NOT COUNTED</span>}
          {outcome==="missing" && <span className="badge">NO PICK</span>}
        </div>}
      </div>;
    })}
  </div>;
}
