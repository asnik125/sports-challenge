"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { db } from "@/lib/firebase";
import { formatLocalKickoff } from "@/lib/time";
import { pickOutcome, winnerTeamId } from "@/lib/scoring";
import { collection, doc, getDoc, getDocs, query, where } from "firebase/firestore";
import { listSeasons, listTeams } from "@/lib/data";
import { materializeGame, roundState, seasonNowMs } from "@/lib/testClock";
import {
  countableRoundIdsForSeason,
  computeStandingMetrics,
  filterSeasonStandingsGames,
  isRoundInStandings,
  weekStandingsPicksMadeDisplay,
} from "@/lib/standingsScope";
import { SeasonPerformanceChart, type SeasonSeries } from "@/components/SeasonPerformanceChart";
import { WeeklyStandingsRecap } from "@/components/WeeklyStandingsRecap";
import { SeasonKickoffCard } from "@/components/SeasonKickoffCard";
import { compareStandings } from "@/lib/standingsRank";
import {
  selectLatestPublishedRecap,
  type SeasonRecapCandidate,
} from "@/lib/seasonStandingsRecap";
import { formatSeasonTotalHeading, highestCompletedWeekNumber } from "@/lib/seasonTotalHeading";

export default function StandingsPage() {
  return <RequireAuth><StandingsInner /></RequireAuth>;
}

function playerLabel(profile: { displayName?: string } | null | undefined) {
  return profile?.displayName || "Player";
}

function StandingsInner() {
  const { user } = useAuth();
  const [profiles,setProfiles]=useState<any[]>([]);
  const [rounds,setRounds]=useState<any[]>([]);
  const [seasons,setSeasons]=useState<any[]>([]);
  const [games,setGames]=useState<any[]>([]);
  const [teams,setTeams]=useState<any[]>([]);
  const [picks,setPicks]=useState<any[]>([]);
  const [roundId,setRoundId]=useState("");
  const [mode,setMode]=useState<"week"|"season">("week");
  const [selectedPlayerId,setSelectedPlayerId]=useState("");
  const [selectedChartPlayers,setSelectedChartPlayers]=useState<string[]>([]);
  const [playerSearch,setPlayerSearch]=useState("");
  const [loading,setLoading]=useState(true);
  const [publishedRecap,setPublishedRecap]=useState<{ text: string; weekLabel: string } | null>(null);
  const [weekPickCounts,setWeekPickCounts]=useState<Record<string, number>>({});

  useEffect(()=>{
    if(!user) return;
    (async()=>{
    const token = await user.getIdToken();
    const [directoryResponse,roundSnap,gameSnap,teamRows,seasonRows]=await Promise.all([
      fetch("/api/players/directory", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      }),
      getDocs(collection(db,"rounds")),
      getDocs(collection(db,"games")),
      listTeams("nfl"),
      listSeasons(),
    ]);

    if (!directoryResponse.ok) {
      const result = await directoryResponse.json().catch(() => ({}));
      throw new Error(result?.error || "Could not load players.");
    }
    const directory = await directoryResponse.json();
    const profileRows=Array.isArray(directory?.players)
      ? directory.players.filter((p:any)=>p.hidden!==true)
      : [];
    const roundRows=roundSnap.docs.map(d=>({id:d.id,...d.data()} as any));
    const gameRows=gameSnap.docs.map(d=>({id:d.id,...d.data()} as any));
    const seasonById=Object.fromEntries(seasonRows.map((s:any)=>[s.id,s]));

    // IMPORTANT:
    // Firestore rules intentionally do NOT allow a player to read the whole
    // picks collection because it may contain picks for games that have not
    // started yet. A collection-wide query therefore fails with
    // "Missing or insufficient permissions".
    //
    // Read picks only game-by-game for games whose kickoff has already passed
    // according to that season's effective clock (real time or TEST time).
    const readableGames=gameRows.filter((game:any)=>{
      const season=seasonById[game.seasonId];
      return game.startTime?.toMillis && game.startTime.toMillis()<=seasonNowMs(season);
    });

    const pickSnaps=await Promise.all(
      readableGames.map((game:any)=>
        getDocs(query(collection(db,"picks"),where("gameId","==",game.id)))
      )
    );

    const pickRows=pickSnaps.flatMap(snap=>
      snap.docs.map(d=>({id:d.id,...d.data()} as any))
    );

    setProfiles(profileRows);
    setRounds(roundRows);
    setGames(gameRows);
    setPicks(pickRows);
    setTeams(teamRows);
    setSeasons(seasonRows);
    setLoading(false);
  })().catch(error=>{
    console.error("Standings load failed:",error);
    setLoading(false);
  });},[user]);

  const seasonMap=useMemo(()=>Object.fromEntries(seasons.map(s=>[s.id,s])),[seasons]);

  const availableRounds=useMemo(()=>rounds.filter(round=>{
    const season=seasonMap[round.seasonId];
    if(!season) return false;
    const roundGames=games.filter(g=>g.roundId===round.id);
    if(!roundGames.length) return false;
    return isRoundInStandings(round, season);
  }).sort((a,b)=>{
    const ay=seasonMap[a.seasonId]?.year??0, by=seasonMap[b.seasonId]?.year??0;
    return by-ay || b.number-a.number;
  }),[rounds,games,seasonMap]);

  useEffect(()=>{
    if(!availableRounds.length){setRoundId("");return;}
    if(!availableRounds.some(r=>r.id===roundId)) setRoundId(availableRounds[0].id);
  },[availableRounds,roundId]);

  const selectedRound=availableRounds.find(r=>r.id===roundId);
  const seasonId=selectedRound?.seasonId;
  const selectedSeason=seasonId?seasonMap[seasonId]:null;
  const effectiveNow=seasonNowMs(selectedSeason);
  const selectedRoundRawGames=useMemo(()=>games.filter(g=>g.roundId===roundId),[games,roundId]);
  const selectedRoundState=selectedRound&&selectedSeason?roundState(selectedRound,selectedRoundRawGames,selectedSeason):"UPCOMING";
  const seasonTotalHeading=useMemo(()=>{
    if(!seasonId || !selectedSeason) return formatSeasonTotalHeading(selectedSeason?.year, null);
    const week=highestCompletedWeekNumber(rounds, games, selectedSeason, seasonId);
    return formatSeasonTotalHeading(selectedSeason.year, week);
  },[seasonId,selectedSeason,rounds,games]);

  // Unfinished weeks: counts come from a signed-in API (Admin SDK) that returns
  // only { userId → submittedCount }. Client Firestore still cannot read others'
  // pre-kickoff picks — this does not change rules or expose selections.
  useEffect(()=>{
    if(!user || !roundId || mode!=="week" || selectedRoundState==="COMPLETED"){
      setWeekPickCounts({});
      return;
    }
    let cancelled=false;
    (async()=>{
      const token=await user.getIdToken();
      const response=await fetch(
        `/api/standings/week-pick-counts?roundId=${encodeURIComponent(roundId)}`,
        { headers:{ Authorization:`Bearer ${token}` }, cache:"no-store" }
      );
      if(!response.ok){
        console.error("Week pick counts failed:", await response.text().catch(()=> ""));
        if(!cancelled) setWeekPickCounts({});
        return;
      }
      const data=await response.json();
      if(!cancelled) setWeekPickCounts(data?.counts && typeof data.counts==="object" ? data.counts : {});
    })().catch(error=>{
      console.error("Week pick counts failed:",error);
      if(!cancelled) setWeekPickCounts({});
    });
    return ()=>{ cancelled=true; };
  },[user,roundId,mode,selectedRoundState]);

  const countableRoundIds=useMemo(()=>{
    if(!seasonId || !selectedSeason) return new Set<string>();
    return countableRoundIdsForSeason(rounds, seasonId, selectedSeason);
  },[rounds,seasonId,selectedSeason]);

  const visibleGames=useMemo(()=>{
    const scoped=mode==="week"
      ? games.filter(raw=>raw.roundId===roundId && raw.startTime.toMillis()<=effectiveNow)
      : filterSeasonStandingsGames(games, { seasonId: seasonId || "", effectiveNow, countableRoundIds });
    return scoped.map(raw=>materializeGame(raw,seasonMap[raw.seasonId]));
  },[games,mode,roundId,seasonId,effectiveNow,seasonMap,countableRoundIds]);

  const teamMap=useMemo(()=>Object.fromEntries(teams.map(t=>[t.id,t])),[teams]);
  const pickMap=useMemo(()=>Object.fromEntries(picks.map(p=>[`${p.userId}_${p.gameId}`,p])),[picks]);

  const standings=useMemo(()=>{
    return profiles.map(profile=>{
      const picksByGameId=Object.fromEntries(
        visibleGames.map(game=>{
          const pick=pickMap[`${profile.id}_${game.id}`];
          return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
        })
      );
      const metrics=computeStandingMetrics(visibleGames, picksByGameId);
      return {...profile,...metrics};
    }).sort(compareStandings);
  },[profiles,visibleGames,pickMap]);

  const seasonRankMovement=useMemo(()=>{
    if(!seasonId || !selectedSeason || !standings.length) return {} as Record<string, number>;

    const roundNumberById=Object.fromEntries(
      rounds.filter(r=>r.seasonId===seasonId).map(r=>[r.id,Number(r.number)||0])
    );
    const finalSeasonGames=filterSeasonStandingsGames(games, {
      seasonId,
      effectiveNow,
      countableRoundIds,
    })
      .map(g=>materializeGame(g,selectedSeason))
      .filter(g=>{ const winner=winnerTeamId(g); return winner!==undefined && winner!==null; });

    const latestWeek=Math.max(0,...finalSeasonGames.map(g=>roundNumberById[g.roundId]||0));
    if(latestWeek<=1) return Object.fromEntries(standings.map(row=>[row.id,0]));

    const previousGames=finalSeasonGames.filter(g=>(roundNumberById[g.roundId]||0)<latestWeek);
    const previousRows=profiles.map(profile=>{
      const picksByGameId=Object.fromEntries(
        previousGames.map(game=>{
          const pick=pickMap[`${profile.id}_${game.id}`];
          return [game.id, pick ? { selectedTeamId: pick.selectedTeamId } : undefined];
        })
      );
      const metrics=computeStandingMetrics(previousGames, picksByGameId);
      return {...profile,points:metrics.points,attempts:metrics.attempts,accuracy:metrics.accuracy};
    }).sort(compareStandings);

    const previousRank=Object.fromEntries(previousRows.map((row,index)=>[row.id,index+1]));
    return Object.fromEntries(standings.map((row,index)=>{
      const current=index+1;
      const previous=previousRank[row.id] ?? current;
      return [row.id, previous-current];
    }));
  },[seasonId,selectedSeason,standings,rounds,games,effectiveNow,profiles,pickMap,countableRoundIds]);

  useEffect(()=>{
    if(!standings.length){setSelectedPlayerId("");return;}
    if(!standings.some(p=>p.id===selectedPlayerId)) setSelectedPlayerId(standings[0].id);
  },[standings,selectedPlayerId]);

  const availableRoundKey=availableRounds.map(r=>r.id).join("|");
  const availableRoundsRef=useRef(availableRounds);
  const seasonMapRef=useRef(seasonMap);
  availableRoundsRef.current=availableRounds;
  seasonMapRef.current=seasonMap;

  useEffect(()=>{
    // Season-level recap: latest published among dropdown-visible weeks.
    // Keyed by availableRoundKey — changing the selected week alone must not
    // clear or reload the season-level published recap.
    if(!user || mode!=="season"){
      setPublishedRecap(null);
      return;
    }
    if(!availableRoundKey){
      return;
    }
    let cancelled=false;
    (async()=>{
      try{
        const roundList=availableRoundsRef.current;
        const seasons=seasonMapRef.current;
        const candidates:SeasonRecapCandidate[]=[];
        await Promise.all(
          roundList.map(async round=>{
            try{
              const snap=await getDoc(doc(db,"weeklyRecaps",round.id));
              if(!snap.exists()) return;
              const data=snap.data()||{};
              candidates.push({
                roundId: round.id,
                weekNumber: Number(round.number)||0,
                year: Number(seasons[round.seasonId]?.year)||0,
                weekLabel: round.name || (typeof data.weekNumber==="number" ? `Week ${data.weekNumber}` : `Week ${round.number}`),
                status: typeof data.status==="string" ? data.status : null,
                publishedText: typeof data.publishedText==="string" ? data.publishedText : null,
                publishedTone: typeof data.publishedTone==="string" ? data.publishedTone : null,
              });
            }catch{
              // Players cannot read draft docs; treat as absent.
            }
          })
        );
        if(cancelled) return;
        const latest=selectLatestPublishedRecap(candidates);
        if(!latest){
          setPublishedRecap(null);
          return;
        }
        setPublishedRecap({
          text: latest.text,
          weekLabel: latest.weekLabel,
        });
      }catch(error){
        console.error("Weekly recap load failed:",error);
        if(!cancelled) setPublishedRecap(null);
      }
    })();
    return ()=>{ cancelled=true; };
  },[user,mode,availableRoundKey]);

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
    if(!seasonId || !selectedSeason)return [];
    const seasonRounds=rounds.filter(r=>r.seasonId===seasonId).sort((a,b)=>a.number-b.number);

    return profiles
      .filter(profile=>selectedChartPlayers.includes(profile.id))
      .map(profile=>{
        const points=Array.from({length:18},(_,index)=>{
          const week=index+1;
          const round=seasonRounds.find(r=>r.number===week);
          if(!round) return {week,correct:null,wrong:0,missedCount:0,picksMade:0,gamesPlayed:0,accuracy:0,participation:0,missed:false,future:true};

          // Unpublished / not-yet-open weeks must not affect the chart.
          if(!isRoundInStandings(round, selectedSeason)) {
            return {week,correct:null,wrong:0,missedCount:0,picksMade:0,gamesPlayed:0,accuracy:0,participation:0,missed:false,future:true};
          }

          const rawRoundGames=games.filter(g=>g.roundId===round.id);
          if(!rawRoundGames.length) return {week,correct:null,wrong:0,missedCount:0,picksMade:0,gamesPlayed:0,accuracy:0,participation:0,missed:false,future:true};

          const state=roundState(round,rawRoundGames,selectedSeason);
          if(state!=="COMPLETED") return {week,correct:null,wrong:0,missedCount:0,picksMade:0,gamesPlayed:0,accuracy:0,participation:0,missed:false,future:true};

          const materialized=rawRoundGames.map(g=>materializeGame(g,selectedSeason));
          const scorable=materialized.filter(g=>{
            const winner=winnerTeamId(g);
            return winner!==undefined && winner!==null;
          });

          let correct=0,attempts=0;
          for(const game of scorable){
            const pick=pickMap[`${profile.id}_${game.id}`];
            if(!pick)continue;
            attempts++;
            if(pick.selectedTeamId===winnerTeamId(game))correct++;
          }

          const gamesPlayed=scorable.length;
          const wrong=attempts-correct;
          const missedCount=Math.max(0,gamesPlayed-attempts);
          const accuracy=attempts?(correct/attempts)*100:0;
          const participation=gamesPlayed?(attempts/gamesPlayed)*100:0;

          if(attempts===0) return {week,correct:null,wrong,missedCount,picksMade:attempts,gamesPlayed,accuracy,participation,missed:true,future:false};
          return {week,correct,wrong,missedCount,picksMade:attempts,gamesPlayed,accuracy,participation,missed:false,future:false};
        });

        return {
          id:profile.id,
          name:playerLabel(profile),
          points,
        };
      });
  },[seasonId,selectedSeason,rounds,games,profiles,selectedChartPlayers,pickMap]);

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
  if(!availableRounds.length)return <div className="card muted">No available weeks yet.</div>;

  return <div className="stack standings-wide">
    <div className="row">
      <h1 style={{margin:0}}>Standings</h1>
      <div className="segmented">
        <button className={mode==="week"?"segment active":"segment"} onClick={()=>setMode("week")}>Week</button>
        <button className={mode==="season"?"segment active":"segment"} onClick={()=>setMode("season")}>Season</button>
      </div>
      <select className="input" style={{maxWidth:320}} value={roundId} onChange={e=>setRoundId(e.target.value)}>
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
              gamesInWeek: selectedRoundRawGames.length,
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
