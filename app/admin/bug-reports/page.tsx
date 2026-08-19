"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { collection, onSnapshot, orderBy, query } from "firebase/firestore";
import { RequireAuth } from "@/components/RequireAuth";
import { db } from "@/lib/firebase";

type BugReport = {
  id: string;
  summary?: string;
  details?: string;
  displayName?: string;
  email?: string;
  status?: string;
  createdAt?: any;
  sourceUrl?: string;
};

export default function AdminBugReportsPage() {
  return <RequireAuth admin><BugReportsInner /></RequireAuth>;
}

function BugReportsInner() {
  const [rows, setRows] = useState<BugReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    const q = query(collection(db, "bugReports"), orderBy("createdAt", "desc"));
    return onSnapshot(q, snap => {
      setRows(snap.docs.map(d => ({ id: d.id, ...d.data() } as BugReport)));
      setLoading(false);
      setError("");
    }, err => {
      console.error(err);
      setError(err?.message || "Could not load bug reports.");
      setLoading(false);
    });
  }, []);

  return <div className="stack">
    <div className="row between">
      <div>
        <h1 style={{ marginBottom: 4 }}>Bug reports</h1>
        <div className="muted">Reports submitted from the in-app Found a bug? form.</div>
      </div>
      <Link href="/admin" className="btn secondary">Back to Admin</Link>
    </div>

    {loading && <div className="card muted">Loading…</div>}
    {error && <div className="card account-message error">{error}</div>}
    {!loading && !error && rows.length === 0 && <div className="card muted">No bug reports.</div>}

    {rows.map(row => {
      const date = row.createdAt?.toDate?.();
      return <div className="card stack bug-report-admin-card" key={row.id}>
        <div className="row between">
          <strong>{row.summary || "Untitled report"}</strong>
          <span className="badge">{row.status || "open"}</span>
        </div>
        <div className="muted bug-report-meta">
          {row.displayName || row.email || "Player"}
          {date ? ` · ${date.toLocaleString()}` : ""}
        </div>
        {row.details && <div className="bug-report-details-text">{row.details}</div>}
        {row.sourceUrl && <div className="muted bug-report-source">From: {row.sourceUrl}</div>}
      </div>;
    })}
  </div>;
}
