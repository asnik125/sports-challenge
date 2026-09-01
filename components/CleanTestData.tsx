"use client";

import { useEffect, useMemo, useState } from "react";
import {
  collection,
  onSnapshot,
  query,
  where,
} from "firebase/firestore";
import { auth, db } from "@/lib/firebase";

type TestSeason = {
  id: string;
  year?: number;
  name?: string;
  mode?: string;
};

export function CleanTestData() {
  const [seasons, setSeasons] = useState<TestSeason[]>([]);
  const [seasonId, setSeasonId] = useState("");
  const [cleaning, setCleaning] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const q = query(
      collection(db, "seasons"),
      where("mode", "==", "test")
    );

    return onSnapshot(
      q,
      (snapshot) => {
        const rows = snapshot.docs
          .map((doc) => ({
            id: doc.id,
            ...doc.data(),
          } as TestSeason))
          .sort((a, b) => (b.year || 0) - (a.year || 0));

        setSeasons(rows);

        setSeasonId((current) => {
          if (current && rows.some((row) => row.id === current)) {
            return current;
          }

          return rows[0]?.id || "";
        });
      },
      (error) => {
        console.error("TEST season subscription failed:", error);
      }
    );
  }, []);

  const selectedSeason = useMemo(
    () => seasons.find((season) => season.id === seasonId),
    [seasons, seasonId]
  );

  async function cleanTestData() {
    if (!seasonId || !selectedSeason) return;

    const label =
      selectedSeason.year
        ? `${selectedSeason.year} (${seasonId})`
        : seasonId;

    const confirmed = window.confirm(
      `Delete ALL data for TEST season ${label}?\n\n` +
      `This will delete its picks, games, rounds and season document.\n\n` +
      `Production seasons will NOT be deleted.`
    );

    if (!confirmed) return;

    const secondConfirmation = window.confirm(
      `Final confirmation:\n\nClean TEST season ${label}?`
    );

    if (!secondConfirmation) return;

    try {
      setCleaning(true);
      setMessage("");

      const user = auth.currentUser;

      if (!user) {
        throw new Error("Not authenticated.");
      }

      const token = await user.getIdToken();

      const response = await fetch("/api/admin/clean-test-data", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ seasonId }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result?.error || "Clean TEST data failed.");
      }

      setMessage(
        `TEST data deleted: ` +
        `${result.deleted.picks} picks, ` +
        `${result.deleted.games} games, ` +
        `${result.deleted.rounds} rounds, ` +
        `${result.deleted.seasons} season.`
      );
    } catch (error: any) {
      console.error(error);
      setMessage(error?.message || "Clean TEST data failed.");
    } finally {
      setCleaning(false);
    }
  }

  return (
    <div className="developer-control">
      <div style={{ flex: 1 }}>
        <strong>Clean TEST Data</strong>

        <div className="muted developer-control-note">
          Permanently delete picks, games and rounds for one TEST season.
          Production seasons are protected.
        </div>

        {seasons.length > 0 && (
          <select
            className="input"
            style={{ marginTop: 10, maxWidth: 260 }}
            value={seasonId}
            onChange={(event) => {
              setSeasonId(event.target.value);
              setMessage("");
            }}
            disabled={cleaning}
          >
            {seasons.map((season) => (
              <option key={season.id} value={season.id}>
                {season.year || season.id} · TEST
              </option>
            ))}
          </select>
        )}

        {seasons.length === 0 && (
          <div
            className="muted"
            style={{ marginTop: 8 }}
          >
            No TEST seasons found.
          </div>
        )}

        {message && (
          <div style={{ marginTop: 10 }}>
            {message}
          </div>
        )}
      </div>

      <button
        type="button"
        className="btn secondary"
        onClick={cleanTestData}
        disabled={cleaning || !seasonId}
      >
        {cleaning ? "Cleaning..." : "Clean"}
      </button>
    </div>
  );
}