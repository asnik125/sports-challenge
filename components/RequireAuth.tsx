"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";
import { useAuth } from "./AuthProvider";
import { useAdminMode } from "./AdminModeProvider";

export function RequireAuth({
  children,
  admin = false,
}: {
  children: React.ReactNode;
  admin?: boolean;
}) {
  const { user, role, loading } = useAuth();
  const { adminMode } = useAdminMode();
  const router = useRouter();

  useEffect(() => {
    if (!loading && !user) router.replace("/login");
    if (!loading && admin && role !== "admin") router.replace("/");
  }, [user, role, loading, admin, router]);

  if (loading) return <div className="card">Loading…</div>;
  if (!user || (admin && role !== "admin")) return null;

  if (admin && !adminMode) {
    return (
      <div className="card">
        <h1>Admin mode is OFF</h1>
        <p className="muted">
          Turn on Admin mode in the header before making administrative changes.
        </p>
      </div>
    );
  }

  return <>{children}</>;
}
