"use client";
import { useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { auth } from "@/lib/firebase";
import { authedJson } from "@/lib/authedFetch";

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
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated.");
      await authedJson(token, "/api/admin/setup", { body: { year, weeks, testMode } });
      setMessage(`NFL ${year} created with ${weeks} weeks${testMode ? " in TEST mode" : ""}.`);
    } catch (error: any) {
      setMessage(error?.message || "Could not create season.");
    }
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
