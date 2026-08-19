"use client";

import { useEffect } from "react";
import Link from "next/link";
import { doc, serverTimestamp, setDoc } from "firebase/firestore";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { db } from "@/lib/firebase";

export default function RulesPage() {
  return <RequireAuth><RulesInner /></RequireAuth>;
}

function RulesInner() {
  const { user } = useAuth();

  useEffect(() => {
    if (!user) return;
    // Merely showing the page once is enough. This is not an acceptance gate:
    // players can leave immediately and can always return to Rules from the nav.
    setDoc(
      doc(db, "profiles", user.uid),
      { rulesShown: true, rulesShownAt: serverTimestamp() },
      { merge: true }
    ).catch((error) => console.error("Could not record Rules view:", error));
  }, [user]);

  return (
    <div className="stack rules-page">
      <div className="card rules-hero">
        <h1>Rules & How to Play</h1>
        <p className="muted">
          Pick the winners before kickoff, earn points for correct picks, and compete across the season.
        </p>
        <div className="row">
          <Link className="btn" href="/picks">Go to Picks</Link>
          <Link className="btn secondary" href="/standings">View Standings</Link>
        </div>
      </div>

      <div className="card stack">
        <h2>1. How to make a pick</h2>
        <ol className="rules-list">
          <li>Open <strong>Picks</strong> and select any available week.</li>
          <li>Each matchup shows two teams. Click the team you think will win.</li>
          <li>Your selected team is saved as your pick for that game.</li>
          <li>You may change your pick as many times as you want <strong>until that game&apos;s kickoff</strong>.</li>
          <li>At kickoff, that individual game locks automatically and its pick can no longer be changed.</li>
        </ol>
        <p className="muted">
          Games lock individually. If one game in the week has started, later games in the same week can still be OPEN.
        </p>
      </div>

      <div className="card stack">
        <h2>2. Joining during the season</h2>
        <p>
          You can start playing at any point during the season. Simply make your picks for any games that have not started yet.
        </p>
        <p>
          Games that have already started without a pick are recorded as <strong>Missed</strong>. Missing a game or even an entire week does not prevent you from continuing to play.
        </p>
      </div>

      <div className="card stack">
        <h2>3. Scoring</h2>
        <div className="rules-score-grid">
          <div><strong>Correct pick</strong><span className="rules-points">+1 point</span></div>
          <div><strong>Wrong pick</strong><span className="rules-points">0 points</span></div>
          <div><strong>Missed game</strong><span className="rules-points">0 points</span></div>
        </div>
        <p>
          Your tournament score is your total number of <strong>Correct Picks</strong>. Missing a game does not add an extra penalty, but you lose the opportunity to earn its point.
        </p>
      </div>

      <div className="card stack">
        <h2>4. Standings</h2>
        <p>Players are ranked in this order:</p>
        <ol className="rules-list">
          <li><strong>Points</strong> — more correct picks ranks higher.</li>
          <li><strong>Picks Made</strong> — if Points are equal, the player who participated in more games ranks higher.</li>
          <li><strong>Accuracy</strong> — if both are still equal, the higher Accuracy ranks higher.</li>
        </ol>
      </div>
    </div>
  );
}
