"use client";

import Link from "next/link";
import { RequireAuth } from "@/components/RequireAuth";
import { TEST_TOOLS_ENABLED } from "@/lib/features";

export default function AdminPage() {
  return (
    <RequireAuth admin>
      <div className="stack">
        <h1>Admin</h1>
        <p className="muted">
          Admin mode is active. Turn it off in the header when you return to normal play.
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

          <Link href="/admin/notifications" className="card">
            <h2>Notifications</h2>
            <p className="muted">Set the global weekly results and pick-reminder schedule.</p>
          </Link>

          <Link href="/admin/players" className="card">
            <h2>Players</h2>
            <p className="muted">View players and grant or remove Admin role.</p>
          </Link>

          {TEST_TOOLS_ENABLED && <Link href="/admin/test-clock" className="card">
            <h2>Test Clock</h2>
            <p className="muted">Move time forward or backward for TEST seasons and simulate weeks, locks and results.</p>
          </Link>}
        </div>
      </div>
    </RequireAuth>
  );
}
