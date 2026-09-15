"use client";

import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { TestToolsSetting } from "@/components/TestToolsSetting";
import { CleanTestData } from "@/components/CleanTestData";
import { useEffect, useState } from "react";
import { collection, doc, onSnapshot } from "firebase/firestore";
import { db } from "@/lib/firebase";

export default function AdminPage() {
  const [testToolsEnabled, setTestToolsEnabled] = useState(
    process.env.NEXT_PUBLIC_TEST_TOOLS !== "false"
  );
  const [bugReportCount, setBugReportCount] = useState<number | null>(null);

  useEffect(() => onSnapshot(doc(db, "settings", "app"), (snap) => {
    const value = snap.exists() ? snap.data().testToolsEnabled : undefined;
    if (typeof value === "boolean") setTestToolsEnabled(value);
  }), []);

  useEffect(() => onSnapshot(
    collection(db, "bugReports"),
    snap => setBugReportCount(snap.size),
    error => { console.error("Bug report count failed:", error); setBugReportCount(null); }
  ), []);

  return (
    <RequireAuth admin>
      <div className="stack">
        <div className="row between admin-heading-row">
          <h1 style={{ margin: 0 }}>Admin</h1>
          <Link href="/admin/bug-reports" className={bugReportCount && bugReportCount > 0 ? "bug-count-link active" : "bug-count-link"}>
            Bug reports: {bugReportCount ?? "—"}
          </Link>
        </div>
        <p className="muted">
          Admin mode is active. Turn it off in the header when you return to normal play.
        </p>
        <p className="muted" style={{ fontSize: "0.8rem", marginTop: 0 }}>
          Build: Security Update 1
        </p>

        <div className="grid grid-2">
          <Link href="/admin/teams" className="card">
            <h2>Teams</h2>
            <p className="muted">Load once, then edit logos, names and active status.</p>
          </Link>

          <Link href="/admin/setup" className="card">
            <h2>League / Season / Rounds</h2>
            <p className="muted">Create the season and its weeks.</p>
          </Link>

          <Link href="/admin/games" className="card">
            <h2>Games</h2>
            <p className="muted">Import or edit weekly matchups and kickoff times.</p>
          </Link>

          <Link href="/admin/results" className="card">
            <h2>Results</h2>
            <p className="muted">Enter final scores. Standings are calculated automatically.</p>
          </Link>

          <Link href="/admin/recap" className="card">
            <h2>Weekly Recap</h2>
            <p className="muted">Generate, review, and publish the AI weekly standings recap.</p>
          </Link>

          <Link href="/admin/notifications" className="card">
            <h2>Notifications</h2>
            <p className="muted">Set the global weekly results and pick-reminder schedule.</p>
          </Link>

          <Link href="/admin/players" className="card">
            <h2>Players</h2>
            <p className="muted">View players and grant or remove Admin role.</p>
          </Link>
        </div>

        <details className="card developer-tools-panel">
          <summary>
            <span><strong>Developer tools</strong><span className="muted developer-summary-note">TEST controls</span></span>
          </summary>
          <div className="developer-tools-body">
            <TestToolsSetting />
            <div className={testToolsEnabled ? "developer-control" : "developer-control disabled"}>
              <div>
                <strong>Test Clock</strong>
                <div className="muted developer-control-note">Move virtual time for TEST seasons.</div>
              </div>
              {testToolsEnabled
                ? <Link href="/admin/test-clock" className="developer-tool-link">Open</Link>
                : <span className="developer-tool-link disabled">Disabled</span>}
            </div>
            <CleanTestData />
          </div>
        </details>
      </div>
    </RequireAuth>
  );
}
