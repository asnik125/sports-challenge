"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { useAuth } from "./AuthProvider";
import { useAdminMode } from "./AdminModeProvider";

function navLinkClass(pathname: string, href: string) {
  const active = pathname === href || pathname.startsWith(`${href}/`);
  return active ? "nav-link active" : "nav-link";
}

export function Nav() {
  const pathname = usePathname();
  const { user, role } = useAuth();
  const { adminMode, setAdminMode } = useAdminMode();
  const [displayName, setDisplayName] = useState("");

  useEffect(() => {
    if (!user) {
      setDisplayName("");
      return;
    }

    const unsubscribe = onSnapshot(
      doc(db, "profiles", user.uid),
      snap => {
        const profileName = snap.exists() ? snap.data().displayName : "";
        setDisplayName(profileName || user.displayName || user.email || "Player");
      },
      () => setDisplayName(user.displayName || user.email || "Player")
    );

    return unsubscribe;
  }, [user]);

  const visibleRole = role === "admin" && adminMode ? "Admin" : "Player";

  return (
    <header className="topbar">
      <div className="nav-inner">
        <div className="brand-stack">
          <Link href="/" className="brand">Sports Challenge</Link>
          {user && <Link href="/report-bug" className="bug-report-link">Found a bug?</Link>}
        </div>

        {user && (
          <>
            <Link className={navLinkClass(pathname, "/picks")} href="/picks">Picks</Link>
            <Link className={navLinkClass(pathname, "/standings")} href="/standings">Standings</Link>
            <Link className={navLinkClass(pathname, "/rules")} href="/rules">Rules</Link>
            <Link className={navLinkClass(pathname, "/profile")} href="/profile">Profile</Link>

            {role === "admin" && adminMode && (
              <Link className="nav-link" href="/admin">Admin</Link>
            )}

            {role === "admin" && (
              <label className="nav-admin-toggle" title="Switch between Player and Admin mode" aria-label="Admin mode">
                <input type="checkbox" checked={adminMode} onChange={e=>setAdminMode(e.target.checked)} />
                <span className="nav-toggle-track"><span className="nav-toggle-thumb" /></span>
                <span className="nav-toggle-state">{adminMode ? "ON" : "OFF"}</span>
              </label>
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
