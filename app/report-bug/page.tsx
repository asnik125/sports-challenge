"use client";

import { FormEvent, useRef, useState } from "react";
import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { APP_VERSION } from "@/lib/version";

export default function ReportBugPage() {
  return <RequireAuth><ReportBugForm /></RequireAuth>;
}

function ReportBugForm() {
  const { user } = useAuth();
  const [summary, setSummary] = useState("");
  const [details, setDetails] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const summaryRef = useRef<HTMLInputElement>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!user || !summary.trim()) return;

    setSaving(true);
    setMessage("");
    setSubmitted(false);
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/bug-reports", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          summary: summary.trim(),
          details: details.trim(),
          sourceUrl: typeof document !== "undefined" ? document.referrer : "",
          appVersion: APP_VERSION,
          userAgent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || "Could not submit the bug report.");
      setSummary("");
      setDetails("");
      setSubmitted(true);
      setMessage("Thanks — your bug report was submitted.");
      setTimeout(() => summaryRef.current?.focus(), 0);
    } catch (error: any) {
      setMessage(error?.message || "Could not submit the bug report.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="stack" style={{ maxWidth: 760 }}>
      <div>
        <h1>Found a bug?</h1>
        <p className="muted">Tell us what happened. A short description is enough; add details if they help reproduce it.</p>
      </div>

      <form className="card stack" onSubmit={submit}>
        <label>
          <span className="label">What happened?</span>
          <input ref={summaryRef} className="input" value={summary} onChange={e => { setSummary(e.target.value); if (submitted) setSubmitted(false); }} placeholder="Example: My pick did not save" required maxLength={180}/>
        </label>
        <label>
          <span className="label">Details (optional)</span>
          <textarea className="input bug-details" value={details} onChange={e => setDetails(e.target.value)} placeholder="What were you doing? What did you expect to happen?" maxLength={2000}/>
        </label>
        <div className="row">
          <button className="btn" type="submit" disabled={saving || !summary.trim()}>{saving ? "Sending…" : "Submit bug report"}</button>
          <Link href="/picks" className="btn secondary">Back to Picks</Link>
        </div>
        {message && <div className={submitted ? "bug-success" : "muted"}>
          {message}
          {submitted && <button type="button" className="link-button bug-another-link" onClick={() => { setMessage(""); setSubmitted(false); summaryRef.current?.focus(); }}>Report another bug</button>}
        </div>}
      </form>
    </div>
  );
}
