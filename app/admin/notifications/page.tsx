"use client";

import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { RequireAuth } from "@/components/RequireAuth";
import { db } from "@/lib/firebase";
import { browserTimeZone } from "@/lib/time";

const DAYS = ["Sunday","Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"];

type Schedule = {
  enabled: boolean;
  day: string;
  time: string;
};

export default function NotificationsPage() {
  return <RequireAuth admin><NotificationsInner /></RequireAuth>;
}

function NotificationsInner() {
  const [results, setResults] = useState<Schedule>({ enabled: true, day: "Tuesday", time: "09:00" });
  const [reminder, setReminder] = useState<Schedule>({ enabled: true, day: "Thursday", time: "08:00" });
  const [timeZone, setTimeZone] = useState("America/Vancouver");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      const snap = await getDoc(doc(db, "settings", "notifications"));
      if (snap.exists()) {
        const data = snap.data();
        if (data.results) setResults({
          enabled: data.results.enabled !== false,
          day: data.results.day || "Tuesday",
          time: data.results.time || "09:00",
        });
        if (data.pickReminder) setReminder({
          enabled: data.pickReminder.enabled !== false,
          day: data.pickReminder.day || "Thursday",
          time: data.pickReminder.time || "08:00",
        });
        if (data.timeZone) setTimeZone(data.timeZone);
      } else {
        setTimeZone(browserTimeZone() || "America/Vancouver");
      }
      setLoading(false);
    })();
  }, []);

  async function save() {
    setMessage("");
    await setDoc(doc(db, "settings", "notifications"), {
      results,
      pickReminder: reminder,
      timeZone,
      updatedAt: new Date().toISOString(),
    }, { merge: true });
    setMessage("Notification schedule saved.");
  }

  if (loading) return <div className="card">Loading…</div>;

  return (
    <div className="stack">
      <div>
        <h1>Notification Schedule</h1>
        <p className="muted">
          One global schedule for the whole contest. Players only choose whether they want email reminders at all.
        </p>
      </div>

      <div className="card stack">
        <div className="row between">
          <div>
            <h2 style={{marginBottom:4}}>Weekly results</h2>
            <div className="muted">
              Sends the previous week's result, season position, and tells players the next week is open.
            </div>
          </div>
          <label className="switch-line">
            <input type="checkbox" checked={results.enabled} onChange={e=>setResults({...results,enabled:e.target.checked})}/>
            Enabled
          </label>
        </div>

        <div className="schedule-grid">
          <div>
            <label className="label">Day</label>
            <select className="input" value={results.day} onChange={e=>setResults({...results,day:e.target.value})}>
              {DAYS.map(day=><option key={day}>{day}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Time</label>
            <input className="input" type="time" value={results.time} onChange={e=>setResults({...results,time:e.target.value})}/>
          </div>
        </div>
      </div>

      <div className="card stack">
        <div className="row between">
          <div>
            <h2 style={{marginBottom:4}}>Pick reminder</h2>
            <div className="muted">
              Reminds players before the week's first games and can report how many picks are still missing.
            </div>
          </div>
          <label className="switch-line">
            <input type="checkbox" checked={reminder.enabled} onChange={e=>setReminder({...reminder,enabled:e.target.checked})}/>
            Enabled
          </label>
        </div>

        <div className="schedule-grid">
          <div>
            <label className="label">Day</label>
            <select className="input" value={reminder.day} onChange={e=>setReminder({...reminder,day:e.target.value})}>
              {DAYS.map(day=><option key={day}>{day}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Time</label>
            <input className="input" type="time" value={reminder.time} onChange={e=>setReminder({...reminder,time:e.target.value})}/>
          </div>
        </div>
      </div>

      <div className="card stack">
        <div>
          <label className="label">Schedule timezone</label>
          <input className="input" value={timeZone} onChange={e=>setTimeZone(e.target.value)} />
          <div className="muted" style={{marginTop:6}}>
            Example: America/Vancouver. The global send schedule uses this timezone; each game kickoff still displays in each player's local timezone.
          </div>
        </div>

        <div className="row">
          <button className="btn" onClick={save}>Save notification schedule</button>
          {message && <span className="muted">{message}</span>}
        </div>

        <div className="notice">
          <strong>Email delivery is not connected yet.</strong>
          <span> These settings are stored now and will be used when the scheduled email backend is enabled.</span>
        </div>
      </div>
    </div>
  );
}
