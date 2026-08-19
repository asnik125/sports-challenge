"use client";
import { useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";

export default function SetupPage() {
  return <RequireAuth admin><SetupInner/></RequireAuth>;
}

function SetupInner() {
  const [year,setYear]=useState(2026);
  const [weeks,setWeeks]=useState(18);
  const [testMode,setTestMode]=useState(false);
  const [message,setMessage]=useState("");

  async function create() {
    setMessage("Creating…");
    await setDoc(doc(db,"leagues","nfl"),{name:"NFL",code:"NFL",sport:"American Football",active:true},{merge:true});
    const seasonId=`nfl-${year}`;
    await setDoc(doc(db,"seasons",seasonId),{
      leagueId:"nfl",
      name:`NFL ${year}`,
      year,
      active:true,
      mode:testMode ? "test" : "live",
      ...(testMode ? { testNow: null } : {})
    },{merge:true});

    for(let i=1;i<=weeks;i++){
      await setDoc(doc(db,"rounds",`${seasonId}-week-${i}`),{
        leagueId:"nfl", seasonId, name:`Week ${i}`, number:i, published:false
      },{merge:true});
    }
    setMessage(`NFL ${year} created with ${weeks} weeks${testMode ? " in TEST mode" : ""}.`);
  }

  return <div className="card stack">
    <h1>Create NFL season</h1>
    <div><label className="label">Season year</label><input className="input" type="number" value={year} onChange={e=>setYear(Number(e.target.value))}/></div>
    <div><label className="label">Weeks</label><input className="input" type="number" value={weeks} onChange={e=>setWeeks(Number(e.target.value))}/></div>
    <label className="row">
      <input type="checkbox" checked={testMode} onChange={e=>setTestMode(e.target.checked)} />
      <span><strong>Test season</strong> — uses an admin-controlled virtual clock instead of real time.</span>
    </label>
    <button className="btn" onClick={create}>Create / update season</button>
    {message && <div className="muted">{message}</div>}
  </div>
}
