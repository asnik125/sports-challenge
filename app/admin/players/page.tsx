"use client";

import { useEffect, useMemo, useState } from "react";
import { collection, doc, getDocs, updateDoc } from "firebase/firestore";
import { RequireAuth } from "@/components/RequireAuth";
import { useAuth } from "@/components/AuthProvider";
import { auth, db } from "@/lib/firebase";
import { authedJson } from "@/lib/authedFetch";

 type ProfileRow = {
  id: string;
  displayName?: string;
  email?: string;
  role?: "player" | "admin";
  reminderEmailEnabled?: boolean;
  hidden?: boolean;
  deleted?: boolean;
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
    () => profiles.filter(p => p.role === "admin" && !p.deleted),
    [profiles]
  );

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return profiles;
    return profiles.filter(p =>
      `${p.displayName || ""} ${p.email || ""} ${p.role || "player"} ${p.hidden ? "hidden" : "visible"} ${p.deleted ? "deleted" : ""}`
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
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated.");
      await authedJson(token, "/api/admin/roster", { body: { uid: profile.id, patch: { role: nextRole } } });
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

  async function toggleHidden(profile: ProfileRow) {
    if ((profile.role || "player") === "admin") {
      setMessage("Admin accounts cannot be hidden. Remove Admin access first.");
      return;
    }

    const label = profile.displayName || profile.email || "this player";
    const nextHidden = !profile.hidden;
    const verb = nextHidden ? "hide" : "show";
    if (!window.confirm(`Are you sure you want to ${verb} ${label}?`)) return;

    setBusyId(profile.id);
    setMessage("");
    try {
      const token = await auth.currentUser?.getIdToken();
      if (!token) throw new Error("Not authenticated.");
      await authedJson(token, "/api/admin/roster", { body: { uid: profile.id, patch: { hidden: nextHidden } } });
      setProfiles(rows => rows.map(row =>
        row.id === profile.id ? { ...row, hidden: nextHidden } : row
      ));
      setMessage(nextHidden
        ? `${label} is hidden from standings and player lists.`
        : `${label} is visible again.`
      );
    } catch (error: any) {
      console.error(error);
      setMessage(error?.message || "Visibility change failed.");
    } finally {
      setBusyId("");
    }
  }

  async function deletePlayer(profile: ProfileRow) {
    if ((profile.role || "player") === "admin") {
      setMessage("Remove Admin access before deleting this account.");
      return;
    }
    if (profile.id === user?.uid) {
      setMessage("You cannot delete your own account here.");
      return;
    }

    const label = profile.displayName || profile.email || "this player";
    const confirmation = window.prompt(
      `Permanent action: delete ${label} from Firebase Authentication and Sports Challenge.\n\nType DELETE to confirm.`
    );
    if (confirmation !== "DELETE") {
      if (confirmation !== null) setMessage("Delete cancelled: confirmation text did not match.");
      return;
    }

    setBusyId(profile.id);
    setMessage("");
    try {
      if (!user) throw new Error("Not signed in.");
      const token = await user.getIdToken();
      const response = await fetch(`/api/admin/players/${profile.id}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: "delete" }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error || "Delete failed.");

      setProfiles(rows => rows.filter(row => row.id !== profile.id));
      setMessage(`${label} was permanently deleted.`);
    } catch (error: any) {
      console.error(error);
      setMessage(error?.message || "Delete failed.");
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="stack">
      <div>
        <h1>Players</h1>
        <p className="muted">
          Manage roles, visibility and player accounts. Hidden players can still sign in and make picks,
          but they are excluded from standings and player-facing lists.
        </p>
      </div>

      {message && <div className="card">{message}</div>}

      <div className="card stack">
        <div className="row between">
          <div>
            <strong>{profiles.length} profiles</strong>
            <span className="muted"> · {admins.length} Admin{admins.length === 1 ? "" : "s"}</span>
            <span className="muted"> · {profiles.filter(p => p.hidden).length} hidden</span>
          </div>
          <input
            className="input"
            style={{ maxWidth: 320 }}
            placeholder="Search name, email, role or hidden…"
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
                <th>Visibility</th>
                <th>Email reminders</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visible.map(profile => {
                const role = profile.role || "player";
                const self = profile.id === user?.uid;
                const removingLastAdmin = role === "admin" && admins.length <= 1;
                const disabled = busyId === profile.id;
                const deleted = profile.deleted === true;

                return (
                  <tr key={profile.id}>
                    <td>
                      <strong>{profile.displayName || "—"}</strong>
                      {self && <span className="badge" style={{ marginLeft: 8 }}>You</span>}
                    </td>
                    <td>{deleted ? "—" : (profile.email || "—")}</td>
                    <td>
                      <span className={role === "admin" ? "badge admin-role-badge" : "badge"}>
                        {deleted ? "Deleted" : (role === "admin" ? "Admin" : "Player")}
                      </span>
                    </td>
                    <td>
                      <span className={profile.hidden ? "badge" : "badge success"}>
                        {profile.hidden ? "Hidden" : "Visible"}
                      </span>
                    </td>
                    <td>{profile.reminderEmailEnabled === false ? "Off" : "On"}</td>
                    <td>
                      <div className="row player-actions">
                        {deleted ? <span className="muted">Historical record</span> : <>
                        {role === "admin" ? (
                          <button
                            className="btn secondary"
                            disabled={disabled || self || removingLastAdmin}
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
                          <button className="btn" disabled={disabled} onClick={() => changeRole(profile, "admin")}>
                            Make Admin
                          </button>
                        )}

                        <button
                          className="btn secondary"
                          disabled={disabled || role === "admin"}
                          onClick={() => toggleHidden(profile)}
                        >
                          {profile.hidden ? "Show" : "Hide"}
                        </button>

                        <button
                          className="btn danger"
                          disabled={disabled || role === "admin" || self}
                          onClick={() => deletePlayer(profile)}
                        >
                          Delete
                        </button>
                        </>}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="notice">
        <strong>Delete is permanent.</strong>
        <span> It removes the Firebase Authentication account and Sports Challenge profile. Historical pick documents are left untouched.</span>
      </div>
    </div>
  );
}
