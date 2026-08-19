"use client";

import { useEffect, useState } from "react";
import { doc, getDoc, setDoc } from "firebase/firestore";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { db } from "@/lib/firebase";
import { browserTimeZone } from "@/lib/time";

export default function ProfilePage() {
  return <RequireAuth><ProfileInner /></RequireAuth>;
}

function ProfileInner() {
  const { user, role } = useAuth();
  const [emailEnabled, setEmailEnabled] = useState(true);
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    (async () => {
      if (!user) return;
      const snap = await getDoc(doc(db, "profiles", user.uid));
      if (snap.exists()) {
        setEmailEnabled(snap.data().reminderEmailEnabled !== false);
      }
      setLoading(false);
    })();
  }, [user]);

  async function save() {
    if (!user) return;
    await setDoc(doc(db, "profiles", user.uid), {
      reminderEmailEnabled: emailEnabled,
      timeZone: browserTimeZone(),
    }, { merge: true });
    setSaved("Preference saved.");
  }

  return (
    <div className="stack">
      <div className="card">
        <h1>Profile</h1>
        <p><b>Name:</b> {user?.displayName || "—"}</p>
        <p><b>Email:</b> {user?.email}</p>
        <p><b>Role:</b> {role}</p>
        <p><b>Local timezone:</b> {browserTimeZone()}</p>
      </div>

      <div className="card stack">
        <div>
          <h2 style={{marginBottom:4}}>Email notifications</h2>
          <p className="muted" style={{margin:0}}>
            The administrator controls the global reminder schedule. You can opt out of email reminders here.
          </p>
        </div>

        {loading ? <div className="muted">Loading preference…</div> : <>
          <label className="setting-row">
            <input
              type="checkbox"
              checked={emailEnabled}
              onChange={e => setEmailEnabled(e.target.checked)}
            />
            <span>
              <strong>Email reminders</strong>
              <span className="muted">Receive Sports Challenge result and pick-reminder emails when email delivery is enabled.</span>
            </span>
          </label>

          <div className="row">
            <button className="btn" onClick={save}>Save</button>
            {saved && <span className="muted">{saved}</span>}
          </div>

          <div className="notice">
            <strong>Email delivery status: OFF for now.</strong>
            <span> The schedule can already be configured by Admin, but actual email sending will be connected later.</span>
          </div>
        </>}
      </div>
    </div>
  );
}
