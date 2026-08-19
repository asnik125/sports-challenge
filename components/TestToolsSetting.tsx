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
    <div className="developer-control">
      <div className="developer-control-copy">
        <strong>Test Tools</strong>
        <div className="muted developer-control-note">Enable TEST-only developer features.</div>
        <div className="developer-inline-message" aria-live="polite">
          {message || (effective ? "Test Tools enabled." : "Test Tools disabled.")}
        </div>
      </div>
      <label className="ui-toggle developer-control-toggle" aria-label="Test Tools">
        <input
          type="checkbox"
          checked={effective}
          disabled={saving}
          onChange={(event) => change(event.target.checked)}
        />
        <span className="ui-toggle-track"><span className="ui-toggle-thumb" /></span>
        <span className="ui-toggle-text">{effective ? "ON" : "OFF"}</span>
      </label>
    </div>
  );
}
