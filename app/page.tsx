"use client";
import Link from "next/link";
import { useAuth } from "@/components/AuthProvider";

export default function HomePage() {
  const { user } = useAuth();
  return (
    <section className="hero">
      <div className="card">
        <h1>Sports Challenge</h1>
        <p className="muted">Pick winners. Lock at kickoff. Compare results with the office.</p>
        <div className="row">
          <Link className="btn" href={user ? "/picks" : "/login"}>{user ? "Make picks" : "Login / Register"}</Link>
          <Link className="btn secondary" href="/standings">Standings</Link>
        </div>
      </div>
    </section>
  );
}
