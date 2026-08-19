"use client";

import Link from "next/link";
import { signOut } from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { useAuth } from "./AuthProvider";
import { APP_VERSION } from "@/lib/version";
import { useAdminMode } from "./AdminModeProvider";

export function Nav() {
  const { user, role } = useAuth();
  const { adminMode, toggleAdminMode } = useAdminMode();
  const [displayName, setDisplayName] = useState("");

  useEffect(() => {
    let active = true;

    (async () => {
      if (!user) {
        if (active) setDisplayName("");
        return;
      }

      try {
        const snap = await getDoc(doc(db, "profiles", user.uid));
        const profileName = snap.exists() ? snap.data().displayName : "";
        if (active) {
          setDisplayName(profileName || user.displayName || user.email || "Player");
        }
      } catch {
        if (active) {
          setDisplayName(user.displayName || user.email || "Player");
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [user]);

  const visibleRole = role === "admin" && adminMode ? "Admin" : "Player";

  return (
    <header className="topbar">
      <div className="nav-inner">
        <Link href="/" className="brand">Sports Challenge <span className="version-badge">{APP_VERSION}</span></Link>

        {user && (
          <>
            <Link className="nav-link" href="/picks">Picks</Link>
            <Link className="nav-link" href="/standings">Standings</Link>
            <Link className="nav-link" href="/profile">Profile</Link>

            {role === "admin" && adminMode && (
              <Link className="nav-link" href="/admin">Admin</Link>
            )}

            {role === "admin" && (
              <button
                className={adminMode ? "admin-toggle on" : "admin-toggle"}
                onClick={toggleAdminMode}
                type="button"
              >
                Admin mode {adminMode ? "ON" : "OFF"}
              </button>
            )}

            <span className="user-chip">
              <strong>{displayName || "…"}</strong>
              <span>· {visibleRole}</span>
            </span>

            <button className="btn secondary" onClick={() => signOut(auth)}>
              Sign out
            </button>
          </>
        )}

        {!user && <Link className="nav-link" href="/login">Login</Link>}
      </div>
    </header>
  );
}
