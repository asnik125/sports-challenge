"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { WeeklyStandingsRecap } from "@/components/WeeklyStandingsRecap";
import { db } from "@/lib/firebase";
import { listSeasons } from "@/lib/data";
import { materializeGame, roundState, seasonNowMs } from "@/lib/testClock";
import {
  DEFAULT_RECAP_TONE,
  RECAP_TONES,
  type RecapTone,
} from "@/lib/weeklyRecapTone";
import { assertRecapGenerationAllowed } from "@/lib/weeklyRecapFacts";
import { collection, doc, getDoc, getDocs } from "firebase/firestore";

export default function AdminWeeklyRecapPage() {
  return (
    <RequireAuth admin>
      <AdminWeeklyRecapInner />
    </RequireAuth>
  );
}

function AdminWeeklyRecapInner() {
  const { user } = useAuth();
  const [rounds, setRounds] = useState<any[]>([]);
  const [games, setGames] = useState<any[]>([]);
  const [seasons, setSeasons] = useState<any[]>([]);
  const [roundId, setRoundId] = useState("");
  const [tone, setTone] = useState<RecapTone>(DEFAULT_RECAP_TONE);
  const [draftText, setDraftText] = useState("");
  const [publishedText, setPublishedText] = useState<string | null>(null);
  const [publishedTone, setPublishedTone] = useState<string | null>(null);
  const [status, setStatus] = useState<"none" | "draft" | "published">("none");
  const [savedTone, setSavedTone] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const generateInFlight = useRef(false);

  useEffect(() => {
    (async () => {
      const [roundSnap, seasonRows, gameSnap] = await Promise.all([
        getDocs(collection(db, "rounds")),
        listSeasons(),
        getDocs(collection(db, "games")),
      ]);
      const rows = roundSnap.docs
        .map(d => ({ id: d.id, ...d.data() } as any))
        .sort((a, b) => b.seasonId.localeCompare(a.seasonId) || a.number - b.number);
      setRounds(rows);
      setSeasons(seasonRows);
      setGames(gameSnap.docs.map(d => ({ id: d.id, ...d.data() } as any)));
      if (rows[0]) setRoundId(rows[0].id);

      const params = new URLSearchParams(window.location.search);
      const fromQuery = params.get("roundId");
      if (fromQuery && rows.some(r => r.id === fromQuery)) {
        setRoundId(fromQuery);
      }
    })().catch(err => {
      console.error(err);
      setError("Could not load admin recap data.");
    });
  }, []);

  const seasonMap = useMemo(
    () => Object.fromEntries(seasons.map(s => [s.id, s])),
    [seasons]
  );
  const selectedRound = rounds.find(r => r.id === roundId);
  const selectedSeason = selectedRound ? seasonMap[selectedRound.seasonId] : null;
  const weekGames = useMemo(
    () => games.filter(g => g.roundId === roundId),
    [games, roundId]
  );
  const weekState =
    selectedRound && selectedSeason
      ? roundState(selectedRound, weekGames, selectedSeason)
      : "UPCOMING";
  const gate =
    selectedRound && selectedSeason
      ? assertRecapGenerationAllowed(selectedRound, weekGames, selectedSeason)
      : { ok: false as const, reason: "Select a week.", state: "—", nonFinalCount: 0 };
  const materialized = useMemo(
    () =>
      selectedSeason
        ? weekGames.map(g => materializeGame(g, selectedSeason))
        : weekGames,
    [weekGames, selectedSeason]
  );
  const finalCount = materialized.filter(g => g.status === "final").length;
  const canGenerate = gate.ok === true;

  async function reloadRecap(id: string) {
    if (!id) {
      setDraftText("");
      setPublishedText(null);
      setPublishedTone(null);
      setStatus("none");
      setSavedTone(null);
      return;
    }
    const snap = await getDoc(doc(db, "weeklyRecaps", id));
    if (!snap.exists()) {
      setDraftText("");
      setPublishedText(null);
      setPublishedTone(null);
      setStatus("none");
      setSavedTone(null);
      return;
    }
    const data = snap.data() || {};
    setDraftText(typeof data.draftText === "string" ? data.draftText : "");
    setPublishedText(typeof data.publishedText === "string" ? data.publishedText : null);
    setPublishedTone(typeof data.publishedTone === "string" ? data.publishedTone : null);
    setStatus(data.status === "published" ? "published" : "draft");
    setSavedTone(typeof data.tone === "string" ? data.tone : null);
    if (typeof data.tone === "string" && RECAP_TONES.includes(data.tone as RecapTone)) {
      setTone(data.tone as RecapTone);
    }
  }

  useEffect(() => {
    reloadRecap(roundId).catch(err => {
      console.error(err);
      setError("Could not load saved recap.");
    });
  }, [roundId]);

  async function generate() {
    if (!user || !canGenerate || generateInFlight.current || busy) return;
    generateInFlight.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/admin/recaps/generate", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ roundId, tone }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || "Generation failed.");
      }
      setDraftText(String(payload.draftText || ""));
      setPublishedText(
        typeof payload.publishedText === "string" ? payload.publishedText : publishedText
      );
      setStatus(payload.status === "published" ? "published" : "draft");
      setSavedTone(tone);
      setMessage(
        payload.status === "published"
          ? "Draft regenerated. Published recap is unchanged until you Publish again."
          : "Draft generated. Review it, then Publish when ready."
      );
    } catch (err: any) {
      setError(err?.message || "Generation failed.");
    } finally {
      generateInFlight.current = false;
      setBusy(false);
    }
  }

  async function publish() {
    if (!user) return;
    if (!draftText.trim()) {
      setError("Draft recap is empty. Edit or generate a recap before publishing.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const token = await user.getIdToken();
      // Persist + publish the exact edited text via Admin API (no OpenAI).
      const response = await fetch("/api/admin/recaps/publish", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ roundId, draftText }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload?.error || "Publish failed.");
      }
      const published = String(payload.publishedText || draftText.trim());
      setDraftText(published);
      setPublishedText(published);
      setPublishedTone(typeof payload.publishedTone === "string" ? payload.publishedTone : savedTone);
      setStatus("published");
      setMessage("Recap published. Players will see this text on Season standings.");
    } catch (err: any) {
      setError(err?.message || "Publish failed.");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraftEdits() {
    if (!user || status === "none") return;
    try {
      const token = await user.getIdToken();
      await fetch("/api/admin/recaps/save-draft", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ roundId, draftText }),
      });
    } catch (err) {
      console.error("Draft autosave failed:", err);
    }
  }

  return (
    <div className="stack">
      <div className="row between">
        <h1 style={{ margin: 0 }}>Weekly Recap</h1>
        <Link href="/admin" className="muted">
          ← Admin
        </Link>
      </div>
      <p className="muted">
        Generate an AI narrative from precomputed standings facts, review the draft, then publish.
        OpenAI never calculates standings or writes scores.
      </p>

      <div className="card stack">
        <label className="stack" style={{ gap: 6 }}>
          <strong>Week</strong>
          <select
            className="input"
            value={roundId}
            onChange={e => setRoundId(e.target.value)}
            disabled={busy}
          >
            {rounds.map(r => (
              <option key={r.id} value={r.id}>
                {seasonMap[r.seasonId]?.year ? `${seasonMap[r.seasonId].year} · ` : ""}
                {r.name}
                {seasonMap[r.seasonId]?.mode === "test" ? " · TEST" : ""}
              </option>
            ))}
          </select>
        </label>

        <div className="muted">
          Week state: <strong>{weekState}</strong>
          {" · "}
          Games final: <strong>{finalCount}</strong> / {weekGames.length}
          {" · "}
          Effective now:{" "}
          <strong>
            {selectedSeason ? new Date(seasonNowMs(selectedSeason)).toLocaleString() : "—"}
          </strong>
        </div>

        {!canGenerate && (
          <div className="card" style={{ background: "#fff7f0", borderColor: "#f0c9a8" }}>
            {gate.ok === false ? gate.reason : "Recap unavailable."}
          </div>
        )}

        <label className="stack" style={{ gap: 6 }}>
          <strong>Tone</strong>
          <select
            className="input"
            value={tone}
            onChange={e => setTone(e.target.value as RecapTone)}
            disabled={busy}
            style={{ maxWidth: 280 }}
          >
            <option value="serious">Serious</option>
            <option value="balanced">Balanced</option>
            <option value="playful">Playful</option>
            <option value="savage">Savage</option>
          </select>
          <span className="muted" style={{ fontSize: "0.85rem" }}>
            Tone changes writing style only. Facts and standings stay the same.
            {savedTone ? ` Current draft tone: ${savedTone}.` : ""}
          </span>
        </label>

        <div className="row">
          <button className="btn" disabled={!canGenerate || busy} onClick={generate}>
            {draftText ? "Regenerate" : "Generate"}
          </button>
          <button
            className="btn secondary"
            disabled={!draftText.trim() || busy}
            onClick={publish}
          >
            Publish
          </button>
        </div>

        {message && <div className="muted">{message}</div>}
        {error && (
          <div className="card" style={{ background: "#fff1f1", borderColor: "#e8b4b4" }}>
            {error}
          </div>
        )}
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>Draft</h2>
        <div className="muted">
          Status: <strong>{status}</strong>
          {status === "published" && draftText && publishedText && draftText !== publishedText
            ? " · Newer draft differs from published text"
            : ""}
          {" · "}
          You can edit this text before Publish. Editing does not call OpenAI.
        </div>
        <textarea
          className="input"
          rows={10}
          value={draftText}
          disabled={busy || status === "none"}
          onChange={e => setDraftText(e.target.value)}
          onBlur={() => {
            void saveDraftEdits();
          }}
          placeholder="Generate a draft, then edit it here before publishing."
        />
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>Published View Preview</h2>
        <div className="muted">
          Display-only preview of how the current draft would look on Standings → Season.
          Does not publish, write Firestore, call OpenAI, or show anything to players.
        </div>
        {draftText.trim() ? (
          <WeeklyStandingsRecap
            weekLabel={selectedRound?.name || "Weekly recap"}
            text={draftText}
            tone={savedTone || tone}
            showTone
          />
        ) : (
          <div className="muted">Generate or edit a draft to preview the published view.</div>
        )}
      </div>

      <div className="card stack">
        <h2 style={{ margin: 0 }}>Published</h2>
        <div className="muted">
          {publishedTone ? `Published tone: ${publishedTone}. ` : ""}
          Players only see this after Publish. Regenerating does not replace it automatically.
        </div>
        {publishedText ? (
          <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{publishedText}</div>
        ) : (
          <div className="muted">No published recap for this week yet.</div>
        )}
      </div>
    </div>
  );
}
