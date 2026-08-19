"use client";

import { useEffect, useMemo, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { db } from "@/lib/firebase";
import { browserTimeZone, formatLocalKickoff } from "@/lib/time";
import { winnerTeamId } from "@/lib/scoring";
import { materializeGame, seasonNowMs } from "@/lib/testClock";
import { collection, doc, getDocs, serverTimestamp, updateDoc } from "firebase/firestore";
import { listSeasons, listTeams } from "@/lib/data";

export default function ResultsPage(){return <RequireAuth admin><ResultsInner/></RequireAuth>;}

function ResultsInner(){
  const [rounds,setRounds]=useState<any[]>([]),[games,setGames]=useState<any[]>([]),[teams,setTeams]=useState<any[]>([]),[seasons,setSeasons]=useState<any[]>([]);
  const [roundId,setRoundId]=useState("");
  const [scores,setScores]=useState<Record<string,{away:string;home:string}>>({});
  const [message,setMessage]=useState("");

  useEffect(()=>{(async()=>{
    const [roundSnap,teamRows,seasonRows]=await Promise.all([getDocs(collection(db,"rounds")),listTeams("nfl"),listSeasons()]);
    const rows=roundSnap.docs.map(d=>({id:d.id,...d.data()} as any)).sort((a,b)=>b.seasonId.localeCompare(a.seasonId)||a.number-b.number);
    setRounds(rows);setTeams(teamRows);setSeasons(seasonRows);if(rows[0])setRoundId(rows[0].id);
  })();},[]);

  const seasonMap=useMemo(()=>Object.fromEntries(seasons.map(s=>[s.id,s])),[seasons]);
  const selectedRound=rounds.find(r=>r.id===roundId); const selectedSeason=selectedRound?seasonMap[selectedRound.seasonId]:null;

  async function loadGames(){
    const snap=await getDocs(collection(db,"games"));
    const raw=snap.docs.map(d=>({id:d.id,...d.data()} as any)).filter(g=>g.roundId===roundId).sort((a,b)=>a.startTime.toMillis()-b.startTime.toMillis());
    const rows=raw.map(g=>materializeGame(g,selectedSeason));
    setGames(rows);setScores(Object.fromEntries(rows.map(g=>[g.id,{away:g.awayScore===null?"":String(g.awayScore),home:g.homeScore===null?"":String(g.homeScore)}])));
  }
  useEffect(()=>{if(roundId)loadGames();},[roundId,seasons]);
  const teamMap=useMemo(()=>Object.fromEntries(teams.map(t=>[t.id,t])),[teams]);

  async function setFinal(game:any){
    const values=scores[game.id],awayScore=Number(values?.away),homeScore=Number(values?.home);
    if(values?.away===""||values?.home===""||!Number.isInteger(awayScore)||!Number.isInteger(homeScore)||awayScore<0||homeScore<0){setMessage("Enter valid non-negative whole-number scores for both teams.");return;}
    if(game.status==="final"&&!game.historicalFinal){const ok=window.confirm("This game is already final. Update the final score?");if(!ok)return;}
    await updateDoc(doc(db,"games",game.id),{awayScore,homeScore,status:"final",finalizedAt:serverTimestamp()});setMessage("Final score saved.");await loadGames();
  }

  return <div className="stack">
    <div className="row"><h1 style={{margin:0}}>Results</h1><select className="input" style={{maxWidth:320}} value={roundId} onChange={e=>setRoundId(e.target.value)}>{rounds.map(r=><option key={r.id} value={r.id}>{seasonMap[r.seasonId]?.year?`${seasonMap[r.seasonId].year} · `:""}{r.name}{seasonMap[r.seasonId]?.mode==="test"?" · TEST":""}</option>)}</select></div>
    <div className="muted">Times are shown in <strong>{browserTimeZone()}</strong>. Tied finals are excluded from attempts.</div>
    {selectedSeason?.mode==="test"&&<div className="card test-clock-banner"><strong>TEST TIME:</strong> {formatLocalKickoff(seasonNowMs(selectedSeason))} · Historical scores appear automatically about 4 hours after kickoff.</div>}
    {message&&<div className="card">{message}</div>}
    <div className="card"><table className="table"><thead><tr><th>Game</th><th>Kickoff</th><th>Away score</th><th>Home score</th><th>Result</th><th>Action</th></tr></thead><tbody>
      {games.map(game=>{const winner=winnerTeamId(game),away=teamMap[game.awayTeamId],home=teamMap[game.homeTeamId],historical=selectedSeason?.mode==="test"&&game.historicalFinal;return <tr key={game.id}>
        <td><strong>{away?.name||game.awayTeamId}</strong> @ <strong>{home?.name||game.homeTeamId}</strong></td><td>{formatLocalKickoff(game.startTime.toMillis())}</td>
        <td><input className="input score-input" type="number" min={0} step={1} disabled={historical} value={scores[game.id]?.away??""} onChange={e=>setScores(c=>({...c,[game.id]:{away:e.target.value,home:c[game.id]?.home??""}}))}/></td>
        <td><input className="input score-input" type="number" min={0} step={1} disabled={historical} value={scores[game.id]?.home??""} onChange={e=>setScores(c=>({...c,[game.id]:{away:c[game.id]?.away??"",home:e.target.value}}))}/></td>
        <td>{game.status!=="final"?<span className="badge">Not final</span>:winner===null?<span className="badge">TIE</span>:<span className="badge success">{(winner ? teamMap[winner]?.abbreviation : undefined) || "Winner"}</span>}</td>
        <td>{historical?<span className="badge">Historical result</span>:<button className="btn" onClick={()=>setFinal(game)}>{game.status==="final"?"Update Final":"Set Final"}</button>}</td>
      </tr>;})}
    </tbody></table>{!games.length&&<p className="muted">No games in this week.</p>}</div>
  </div>;
}
