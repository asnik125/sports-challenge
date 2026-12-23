"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { onAuthStateChanged, type User } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { auth, db } from "@/lib/firebase";
import { ensureProfile } from "@/lib/data";

type AuthState = {
  user: User | null;
  role: "player" | "admin" | null;
  loading: boolean;
};

const Ctx = createContext<AuthState>({ user: null, role: null, loading: true });

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [state, setState] = useState<AuthState>({
    user: null,
    role: null,
    loading: true,
  });

  useEffect(() => {
    let unsubscribeProfile: (() => void) | undefined;
    let activeUid: string | null = null;

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      unsubscribeProfile?.();
      unsubscribeProfile = undefined;
      activeUid = user?.uid ?? null;

      if (!user) {
        setState({ user: null, role: null, loading: false });
        return;
      }

      setState({ user, role: null, loading: true });

      unsubscribeProfile = onSnapshot(
        doc(db, "profiles", user.uid),
        (snap) => {
          if (activeUid !== user.uid) return;

          // Cache-only misses are not proof that the profile is absent.
          if (!snap.exists()) {
            if (snap.metadata.fromCache) return;
            setState({ user, role: "player", loading: false });
            ensureProfile(
              user,
              user.email || "",
              user.displayName || user.email?.split("@")[0] || "Player"
            ).catch((error) => {
              if (activeUid !== user.uid) return;
              console.error("Missing profile recovery failed:", error);
            });
            return;
          }

          const role = (snap.data().role ?? "player") as "player" | "admin";
          setState({ user, role, loading: false });
        },
        (error) => {
          console.error("Profile subscription failed:", error);
          setState({ user, role: "player", loading: false });
        }
      );
    });

    return () => {
      unsubscribeProfile?.();
      unsubscribeAuth();
    };
  }, []);

  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
