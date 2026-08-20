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

    const unsubscribeAuth = onAuthStateChanged(auth, (user) => {
      unsubscribeProfile?.();
      unsubscribeProfile = undefined;

      if (!user) {
        setState({ user: null, role: null, loading: false });
        return;
      }

      setState({ user, role: null, loading: true });

      unsubscribeProfile = onSnapshot(
        doc(db, "profiles", user.uid),
        (snap) => {
          if (!snap.exists()) {
            // Auth can succeed even if profile creation was interrupted by a
            // network/app interruption. Keep the player usable and repair the
            // missing Firestore profile in the background.
            setState({ user, role: "player", loading: false });
            ensureProfile(
              user.uid,
              user.email || "",
              user.displayName || user.email?.split("@")[0] || "Player"
            ).catch((error) => {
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
