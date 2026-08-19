"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { db } from "@/lib/firebase";

type ProfileRow = {
  id: string;
  displayName?: string;
  email?: string;
  role?: "player" | "admin";
  reminderEmailEnabled?: boolean;
};

export default function PlayersPage() {
  return <RequireAuth admin><PlayersInner /></RequireAuth>;
}

function PlayersInner() {
  const { user } = useAuth();
  const [profiles, setProfiles] = useState<ProfileRow[]>([]);
  const [search, setSearch] = useState("");
  const [message, setMessage] = useState("");
  const [busyId, setBusyId] = useState("");

  async function load() {
    const snap = await getDocs(collection(db, "profiles"));
    const rows = snap.docs
      .map(d => ({ id: d.id, ...d.data() } as ProfileRow))
      .sort((a, b) =>
        String(a.displayName || a.email || "").localeCompare(
          String(b.displayName || b.email || "")
        )
      );
    setProfiles(rows);
  }

  useEffect(() => {
    load();
  }, []);

  const admins = useMemo(
    () => profiles.filter(p => p.role === "admin"),
    [profiles]
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(p =>
      `${p.displayName || ""} ${p.email || ""} ${p.role || "player"}`
        .toLowerCase()
        .includes(q)
    );
  }, [profiles, search]);

  async function changeRole(profile: ProfileRow, nextRole: "player" | "admin") {
    setMessage("");

    if (profile.id === user?.uid && nextRole === "player") {
      setMessage("You cannot remove your own Admin role here.");
      return;
    }

    if (
      profile.role === "admin" &&
      nextRole === "player" &&
      admins.length <= 1
    ) {
      setMessage("At least one administrator must remain.");
      return;
    }

    const action = nextRole === "admin" ? "make an Admin" : "remove Admin access from";
    const label = profile.displayName || profile.email || "this player";

    if (!window.confirm(`Are you sure you want to ${action} ${label}?`)) {
      return;
    }

    setBusyId(profile.id);

    try {
      await updateDoc(doc(db, "profiles", profile.id), { role: nextRole });
      setProfiles(rows =>
        rows.map(row =>
          row.id === profile.id ? { ...row, role: nextRole } : row
        )
      );
      setMessage(
        nextRole === "admin"
          ? `${label} is now an Admin.`
          : `${label} is now a Player.`
      );
    } catch (error: any) {
      console.error(error);
      setMessage(error?.message || "Role change failed.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="stack">
      <div>
        <h1>Players</h1>
        <p className="muted">
          Manage contest roles. Admin mode is still OFF by default for every Admin,
          so an Admin can participate as a normal player without seeing editing tools.
        </p>
      </div>

      {message && <div className="card">{message}</div>}

      <div className="card stack">
        <div className="row between">
          <div>
            <strong>{profiles.length} profiles</strong>
            <span className="muted"> · {admins.length} Admin{admins.length === 1 ? "" : "s"}</span>
          </div>
          <input
            className="input"
            style={{ maxWidth: 320 }}
            placeholder="Search name, email or role…"
            value={search}
            onChange={e => setSearch(e.target.value)}
          />
        </div>

        <div className="responsive-table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Role</th>
                <th>Email reminders</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(profile => {
                const role = profile.role || "player";
                const self = profile.id === user?.uid;
                const removingLastAdmin =
                  role === "admin" && admins.length <= 1;

                return (
                  <tr key={profile.id}>
                    <td>
                      <strong>{profile.displayName || "—"}</strong>
                      {self && <span className="badge" style={{ marginLeft: 8 }}>You</span>}
                    </td>
                    <td>{profile.email || "—"}</td>
                    <td>
                      <span className={role === "admin" ? "badge admin-role-badge" : "badge"}>
                        {role === "admin" ? "Admin" : "Player"}
                      </span>
                    </td>
                    <td>{profile.reminderEmailEnabled === false ? "Off" : "On"}</td>
                    <td>
                      {role === "admin" ? (
                        <button
                          className="btn secondary"
                          disabled={busyId === profile.id || self || removingLastAdmin}
                          title={
                            self
                              ? "You cannot remove your own Admin role here."
                              : removingLastAdmin
                              ? "At least one Admin must remain."
                              : "Change this Admin back to Player"
                          }
                          onClick={() => changeRole(profile, "player")}
                        >
                          Remove Admin
                        </button>
                      ) : (
                        <button
                          className="btn"
                          disabled={busyId === profile.id}
                          onClick={() => changeRole(profile, "admin")}
                        >
                          Make Admin
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="notice">
        <strong>Account creation, deletion and password-reset email are not included yet.</strong>
        <span>
          {" "}Those operations should be implemented later through a server-side Firebase Admin SDK,
          not by granting extra privileges to browser code.
        </span>
      </div>
    </div>
  );
}
