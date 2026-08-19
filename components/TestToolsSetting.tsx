"use client";

import { useEffect, useState } from "react";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

export function TestToolsSetting() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    return onSnapshot(
      doc(db, "settings", "app"),
      (snap) => {
        const value = snap.exists() ? snap.data().testToolsEnabled : undefined;
        setEnabled(typeof value === "boolean" ? value : null);
      },
      () => setEnabled(null)
    );
  }, []);

  async function change(next: boolean) {
    setSaving(true);
    setMessage("");
    try {
      await setDoc(doc(db, "settings", "app"), { testToolsEnabled: next }, { merge: true });
      setMessage(`Test Tools ${next ? "enabled" : "disabled"}.`);
    } catch (error: any) {
      setMessage(error?.message ?? "Could not update Test Tools setting.");
    } finally {
      setSaving(false);
    }
  }

  const effective = enabled ?? (process.env.NEXT_PUBLIC_TEST_TOOLS !== "false");

  return (
    <div className="card stack">
      <div className="row between">
        <div>
          <h2 style={{ margin: 0 }}>Test Tools</h2>
          <p className="muted" style={{ marginBottom: 0 }}>
            Controls TEST seasons and the Test Clock for all users. No redeploy is required.
          </p>
        </div>
        <button
          type="button"
          className={effective ? "btn" : "btn secondary"}
          disabled={saving}
          onClick={() => change(!effective)}
        >
          {saving ? "Saving…" : `Test Tools ${effective ? "ON" : "OFF"}`}
        </button>
      </div>
      {enabled === null && (
        <div className="muted">
          Using the legacy Vercel setting until this switch is changed once.
        </div>
      )}
      {message && <div className="muted">{message}</div>}
    </div>
  );
}
