"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { formatLocalKickoff } from "@/lib/time";
import { pickOutcome } from "@/lib/scoring";
import { authedJson } from "@/lib/authedFetch";
import { materializeGame, seasonNowMs } from "@/lib/testClock";
import { weekStandingsPicksMadeDisplay } from "@/lib/standingsScope";
import { SeasonPerformanceChart, type SeasonSeries } from "@/components/SeasonPerformanceChart";
import { WeeklyStandingsRecap } from "@/components/WeeklyStandingsRecap";
import { SeasonKickoffCard } from "@/components/SeasonKickoffCard";
import { compareStandings } from "@/lib/standingsRank";
import { formatSeasonTotalHeading } from "@/lib/seasonTotalHeading";
import {
  reviveSessionGame,
  reviveSessionRound,
  reviveSessionSeason,
  type StandingsSessionGame,
  type StandingsSessionRound,
  type StandingsSessionSeason,
  type StandingsSessionTeam,
} from "@/lib/standingsCacheSession";

export default function StandingsPage() {
  return <RequireAuth><StandingsInner /></RequireAuth>;
}

function playerLabel(profile: { displayName?: string } | null | undefined) {
  return profile?.displayName || "Player";
}

let standingsSessionInflight: { key: string; promise: Promise<any> } | null = null;

function StandingsInner() {
  const { user } = useAuth();
  const [profiles,setProfiles]=useState<any[]>([]);
  const [rounds,setRounds]=useState<any[]>([]);
  const [seasons,setSeasons]=useState<any[]>([]);
  const [games,setGames]=useState<any[]>([]);
  const [teams,setTeams]=useState<any[]>([]);
  const [picks,setPicks]=useState<any[]>([]);
  const [weeks,setWeeks]=useState<any[]>([]);
  const [cacheSeasonStandings,setCacheSeasonStandings]=useState<any[]>([]);
  const [cacheChart,setCacheChart]=useState<any[]>([]);
  const [cacheError,setCacheError]=useState("");
  const [roundId,setRoundId]=useState("");
  const [seasonId,setSeasonId]=useState("");
  const [mode,setMode]=useState<"week"|"season">("week");
  const [selectedPlayerId,setSelectedPlayerId]=useState("");
  const [selectedChartPlayers,setSelectedChartPlayers]=useState<string[]>([]);
  const [playerSearch,setPlayerSearch]=useState("");
  const [loading,setLoading]=useState(true);
  const [publishedRecap,setPublishedRecap]=useState<{ text: string; weekLabel: string } | null>(null);
  const loadedSeasonRef=useRef("");

  useEffect(()=>{
    if(!user) return;
    let cancelled=false;
    (async()=>{
      try{
        if(seasonId && loadedSeasonRef.current===seasonId && weeks.length){
          const selectedWeek=weeks.find((week:any)=>week.roundId===roundId) || weeks[0];
          setGames(((selectedWeek?.games || []) as StandingsSessionGame[]).map(reviveSessionGame));
          setLoading(false);
          return;
        }
        const token=await user.getIdToken();
        const params=new URLSearchParams();
        if(seasonId) params.set("seasonId", seasonId);
        const query=params.toString();
        const key=`${user.uid}:${seasonId || "default"}`;
        if(!standingsSessionInflight || standingsSessionInflight.key!==key){
          standingsSessionInflight={
            key,
            promise: authedJson(token, `/api/standings/cache${query?`?${query}`:""}`).finally(()=>{
              if(standingsSessionInflight?.key===key) standingsSessionInflight=null;
            }),
          };
        }
        const data=await standingsSessionInflight.promise;
        if(cancelled) return;
        const seasonRows=((data?.seasons || []) as StandingsSessionSeason[]).map(reviveSessionSeason);
        const roundRows=((data?.rounds || []) as StandingsSessionRound[]).map(reviveSessionRound);
        const weekRows=Array.isArray(data?.weeks) ? data.weeks : [];
        const selectedWeek=weekRows.find((week:any)=>week.roundId===(data.roundId || roundId)) || weekRows[0];
        setProfiles(Array.isArray(data?.directory) ? data.directory : []);
        setSeasons(seasonRows);
        setRounds(roundRows);
        setTeams(Array.isArray(data?.teams) ? data.teams as StandingsSessionTeam[] : []);
        setWeeks(weekRows);
        setGames(((selectedWeek?.games || []) as StandingsSessionGame[]).map(reviveSessionGame));
        setCacheSeasonStandings(Array.isArray(data?.seasonStandings) ? data.seasonStandings : []);
        setCacheChart(Array.isArray(data?.chart) ? data.chart : []);
        setPublishedRecap(data?.publishedRecap?.text ? {
          text: data.publishedRecap.text,
          weekLabel: data.publishedRecap.weekLabel,
        } : null);
        setCacheError("");
        loadedSeasonRef.current=data?.seasonId || seasonId;
        if(data?.seasonId) setSeasonId(data.seasonId);
        if(data?.roundId && data.roundId!==roundId) setRoundId(data.roundId);
        setLoading(false);
      }catch(error:any){
        console.error("Standings cache load failed:", error);
        if(!cancelled){
          setCacheError(error?.message || "Standings cache is unavailable.");
          setLoading(false);
        }
      }
    })();
    return ()=>{ cancelled=true; };
  },[user,seasonId,roundId,weeks]);

  const seasonMap=useMemo(()=>Object.fromEntries(seasons.map(s=>[s.id,s])),[seasons]);
  const weekMap=useMemo(()=>Object.fromEntries(weeks.map(week=>[week.roundId,week])),[weeks]);

  const availableRounds=useMemo(()=>rounds.filter(round=>{
    const season=seasonMap[round.seasonId];
    if(!season) return false;
    const week=weekMap[round.id];
    if(week && !week.gamesInWeek) return false;
    if(season.mode==="test"){
      if(!season.testNow?.toMillis || !round.testOpenAt?.toMillis) return false;
      return round.testOpenAt.toMillis() <= season.testNow.toMillis();
    }
    return round.published===true;
  }).sort((a,b)=>{
    const ay=seasonMap[a.seasonId]?.year??0, by=seasonMap[b.seasonId]?.year??0;
    return by-ay || b.number-a.number;
  }),[rounds,seasonMap,weekMap]);

  const selectedRound=availableRounds.find(r=>r.id===roundId);
  const selectedSeason=seasonId?seasonMap[seasonId]:null;
  const effectiveNow=seasonNowMs(selectedSeason);
  const selectedWeek=weekMap[roundId];
  const selectedRoundRawGames=useMemo(()=>games.filter(g=>g.roundId===roundId),[games,roundId]);
  const selectedRoundState=selectedWeek?.roundState || "UPCOMING";
  const seasonTotalHeading=useMemo(()=>{
    const completed=weeks
      .filter(week=>week.weekCompleted)
      .map(week=>Number(week.weekNumber)||0);
    const highest=completed.length ? Math.max(...completed) : null;
    return formatSeasonTotalHeading(selectedSeason?.year, highest);
  },[selectedSeason,weeks]);

  useEffect(()=>{
    if(!user || !roundId || !selectedPlayerId || selectedRoundState!=="COMPLETED"){
      setPicks([]);
      return;
    }
    let cancelled=false;
    (async()=>{
      try{
        const token=await user.getIdToken();
        const data=await authedJson(
          token,
          `/api/standings/week-details?roundId=${encodeURIComponent(roundId)}&playerId=${encodeURIComponent(selectedPlayerId)}`
        );
        if(!cancelled) setPicks(Array.isArray(data?.picks) ? data.picks : []);
      }catch(error){
        console.error("Week details failed:", error);
        if(!cancelled) setPicks([]);
      }
    })();
    return ()=>{ cancelled=true; };
  },[user,roundId,selectedPlayerId,selectedRoundState]);

  const teamMap=useMemo(()=>Object.fromEntries(teams.map(t=>[t.id,t])),[teams]);
  const pickMap=useMemo(()=>Object.fromEntries(picks.map(p=>[`${p.userId}_${p.gameId}`,p])),[picks]);
  const weekPickCounts=selectedWeek?.weekPickCounts || {};
  const cacheWeekStandings=selectedWeek?.weekStandings || [];

  const standings=useMemo(()=>{
    const rows=mode==="week" ? cacheWeekStandings : cacheSeasonStandings;
    return [...rows].sort(compareStandings);
  },[mode,cacheWeekStandings,cacheSeasonStandings]);

  const seasonRankMovement=useMemo(()=>{
    return Object.fromEntries(cacheSeasonStandings.map(row=>[row.id, row.movement || 0]));
  },[cacheSeasonStandings]);

  useEffect(()=>{
    if(!standings.length){setSelectedPlayerId("");return;}
    if(!standings.some(p=>p.id===selectedPlayerId)) setSelectedPlayerId(standings[0].id);
  },[standings,selectedPlayerId]);

  useEffect(()=>{
    if(!profiles.length)return;
    setSelectedChartPlayers(current=>{
      const valid=current.filter(id=>profiles.some(p=>p.id===id));
      return valid.length ? valid : profiles.map(p=>p.id);
    });
  },[profiles]);

  const selectedPlayer=profiles.find(p=>p.id===selectedPlayerId);
  const playerWeekGames=useMemo(()=>selectedRoundRawGames
    .map(raw=>materializeGame(raw,selectedSeason))
    .sort((a,b)=>a.startTime.toMillis()-b.startTime.toMillis()),[selectedRoundRawGames,selectedSeason]);

  const seasonSeries=useMemo<SeasonSeries[]>(()=>{
    return cacheChart.filter(series=>selectedChartPlayers.includes(series.id));
  },[cacheChart,selectedChartPlayers]);

  const filteredProfiles=useMemo(()=>{
    const q=playerSearch.trim().toLowerCase();
    if(!q)return profiles;
    return profiles.filter(p=>String(p.displayName||"").toLowerCase().includes(q));
  },[profiles,playerSearch]);

  const allSelected=profiles.length>0 && selectedChartPlayers.length===profiles.length;

  function toggleAll(checked:boolean){
    setSelectedChartPlayers(checked?profiles.map(p=>p.id):[]);
  }

  function togglePlayer(id:string,checked:boolean){
    setSelectedChartPlayers(current=>checked?[...new Set([...current,id])]:current.filter(x=>x!==id));
  }

  if(loading)return <div className="card">Loading…</div>;
  if(cacheError)return <div className="card">{cacheError}</div>;
  if(!availableRounds.length)return <div className="card muted">No available weeks yet.</div>;

  return <div className="stack standings-wide">
    <div className="row">
      <h1 style={{margin:0}}>Standings</h1>
      <div className="segmented">
        <button className={mode==="week"?"segment active":"segment"} onClick={()=>setMode("week")}>Week</button>
        <button className={mode==="season"?"segment active":"segment"} onClick={()=>setMode("season")}>Season</button>
      </div>
      <select className="input" style={{maxWidth:320}} value={roundId} onChange={e=>{
        const next=availableRounds.find(round=>round.id===e.target.value);
        setRoundId(e.target.value);
        if(next?.seasonId) setSeasonId(next.seasonId);
      }}>
        {availableRounds.map(r=><option key={r.id} value={r.id}>{seasonMap[r.seasonId]?.year?`${seasonMap[r.seasonId].year} · `:""}{r.name}{seasonMap[r.seasonId]?.mode==="test"?" · TEST":""}</option>)}
      </select>
    </div>

    {selectedSeason?.mode==="test"&&<div className="card test-clock-banner"><strong>TEST TIME:</strong> {formatLocalKickoff(effectiveNow)} · Week state: <strong>{selectedRoundState}</strong></div>}

    <div className="muted scoring-rules-link">
      Need a scoring refresher? <Link href="/rules"><strong>Read the Rules</strong></Link>.
    </div>

    {mode==="week"&&<>
      <div className="card">
        <h2>{selectedSeason?.year||""} {selectedRound?.name||"Week"}</h2>
        <div className="responsive-table-wrap"><table className="table"><thead><tr><th>#</th><th>Player</th><th>Points</th><th>Correct</th><th>Wrong</th><th>Missed</th><th>Picks Made</th><th>Accuracy</th><th>Participation</th></tr></thead><tbody>
          {standings.map((row,index)=>{
            const picksMade=weekStandingsPicksMadeDisplay({
              weekCompleted: selectedRoundState==="COMPLETED",
              gamesInWeek: selectedRoundRawGames.length || selectedWeek?.gamesInWeek || 0,
              submittedPicks: weekPickCounts[row.id] ?? 0,
              scoredAttempts: row.attempts,
            });
            return <tr key={row.id}><td>{index+1}</td><td><button className="link-button" onClick={()=>setSelectedPlayerId(row.id)}><strong>{playerLabel(row)}</strong></button></td><td><strong>{row.points}</strong></td><td>{row.correct}</td><td>{row.wrong}</td><td>{row.missed}</td><td className={picksMade.showComplete?"picks-made-complete":undefined}>{picksMade.value}</td><td>{row.attempts?`${row.accuracy.toFixed(1)}%`:"—"}</td><td>{row.gamesPlayed?`${row.participation.toFixed(1)}%`:"—"}</td></tr>;
          })}
        </tbody></table></div>
      </div>

      <div className="card stack">
        <div className="row between">
          <div><h2 style={{marginBottom:4}}>Player week details</h2><div className="muted">Choose a player from the standings or from this list.</div></div>
          <select className="input" style={{maxWidth:260}} value={selectedPlayerId} onChange={e=>setSelectedPlayerId(e.target.value)}>
            {standings.map(p=><option key={p.id} value={p.id}>{playerLabel(p)}</option>)}
          </select>
        </div>

        {selectedRoundState!=="COMPLETED" ? <div className="muted">Player picks are unavailable while this week is active. They become available after the week is completed.</div> : <>
          <div><strong>{playerLabel(selectedPlayer)}</strong> · {selectedRound?.name}</div>
          <table className="table"><thead><tr><th>Game</th><th>Pick</th><th>Final</th><th>Result</th></tr></thead><tbody>
            {playerWeekGames.map(game=>{
              const away=teamMap[game.awayTeamId],home=teamMap[game.homeTeamId];
              const pick=pickMap[`${selectedPlayerId}_${game.id}`];
              const picked=pick?teamMap[pick.selectedTeamId]:null;
              const outcome=pickOutcome(game,pick?.selectedTeamId);
              return <tr key={game.id}><td>{away?.name||game.awayTeamId} @ {home?.name||game.homeTeamId}</td><td>{picked?.name||"No pick"}</td><td>{game.status==="final"?`${away?.abbreviation||"AWAY"} ${game.awayScore} — ${home?.abbreviation||"HOME"} ${game.homeScore}`:"—"}</td><td>
                {outcome==="correct"&&<span className="status-correct">✓ Correct</span>}{outcome==="wrong"&&<span className="status-wrong">✕ Wrong</span>}{outcome==="tie"&&<span className="muted">Tie — not counted</span>}{outcome==="missing"&&<span className="muted">No pick</span>}{outcome==="pending"&&<span className="muted">Pending</span>}
              </td></tr>;
            })}
          </tbody></table>
        </>}
      </div>
    </>}

    {mode==="season"&&<div className="season-dashboard">
      <div className="card season-standings-card">
        <h2>{seasonTotalHeading}</h2>
        <div className="responsive-table-wrap season-total-table-wrap"><table className="table season-total-table"><thead><tr><th>#</th><th>Player</th><th>Points</th><th>Correct</th><th>Wrong</th><th>Missed</th><th>Picks</th><th>Accuracy</th><th>Part.</th></tr></thead><tbody>
          {standings.map((row,index)=>{
            const movement=seasonRankMovement[row.id]||0;
            return <tr key={row.id}>
              <td className="rank-cell"><span>{index+1}</span>{movement>0?<span className="rank-arrow up" title={`Up ${movement} place${movement===1?"":"s"} from last week`}>▲</span>:movement<0?<span className="rank-arrow down" title={`Down ${Math.abs(movement)} place${movement===-1?"":"s"} from last week`}>▼</span>:<span className="rank-arrow neutral" title="No rank change">•</span>}</td>
              <td className="player-name-cell"><strong>{playerLabel(row)}</strong></td><td><strong>{row.points}</strong></td><td>{row.correct}</td><td>{row.wrong}</td><td>{row.missed}</td><td>{row.attempts}</td><td>{row.attempts?`${row.accuracy.toFixed(1)}%`:"—"}</td><td>{row.gamesPlayed?`${row.participation.toFixed(1)}%`:"—"}</td>
            </tr>;
          })}
        </tbody></table></div>
      </div>

      <div className="season-right-column">
        <div className="card season-performance-card stack">
          <div>
            <h2 style={{marginBottom:4}}>Season performance</h2>
            <div className="muted">18 weeks across · 0–16 correct picks vertically. The chart fills as the season progresses.</div>
          </div>

          <div className="season-chart-controls">
            <details className="player-dropdown">
              <summary>Players <span className="muted">{selectedChartPlayers.length}/{profiles.length} selected</span></summary>
              <div className="player-dropdown-menu">
                <input className="input" placeholder="Search players…" value={playerSearch} onChange={e=>setPlayerSearch(e.target.value)}/>
                <label className="chart-player-check all-check">
                  <input type="checkbox" checked={allSelected} onChange={e=>toggleAll(e.target.checked)}/>
                  <strong>All players</strong>
                </label>
                <div className="player-check-list">
                  {filteredProfiles.map((p)=><label className="chart-player-check" key={p.id}>
                    <input type="checkbox" checked={selectedChartPlayers.includes(p.id)} onChange={e=>togglePlayer(p.id,e.target.checked)}/>
                    <span className="line-swatch" style={{"--swatch-hue":String((profiles.findIndex(x=>x.id===p.id)*137.508)%360)} as React.CSSProperties}></span>
                    <span>{playerLabel(p)}</span>
                  </label>)}
                </div>
              </div>
            </details>

            <div className="season-chart-panel">
              {selectedChartPlayers.length
                ? <SeasonPerformanceChart series={seasonSeries} totalWeeks={18} maxCorrect={16}/>
                : <div className="muted chart-empty">Select at least one player to display the chart.</div>}
            </div>
          </div>

          <div className="muted">
            A completed week with no submitted picks is marked as Missed. Future weeks remain empty.
          </div>
        </div>

        {publishedRecap ? (
          <WeeklyStandingsRecap
            weekLabel={publishedRecap.weekLabel}
            text={publishedRecap.text}
          />
        ) : (
          <SeasonKickoffCard
            year={selectedSeason?.year || ""}
            playerCount={profiles.length}
          />
        )}
      </div>
    </div>}
  </div>;
}
