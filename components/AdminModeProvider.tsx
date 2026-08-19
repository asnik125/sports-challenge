"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { useAuth } from "./AuthProvider";

type AdminModeState = {
  adminMode: boolean;
  setAdminMode: (value: boolean) => void;
  toggleAdminMode: () => void;
};

const Ctx = createContext<AdminModeState>({
  adminMode: false,
  setAdminMode: () => {},
  toggleAdminMode: () => {},
});

export function AdminModeProvider({ children }: { children: React.ReactNode }) {
  const { user, role } = useAuth();
  const [adminMode, setAdminMode] = useState(false);

  useEffect(() => {
    setAdminMode(false);
  }, [user?.uid]);

  useEffect(() => {
    if (role !== "admin") setAdminMode(false);
  }, [role]);

  return (
    <Ctx.Provider
      value={{
        adminMode,
        setAdminMode,
        toggleAdminMode: () => setAdminMode((value) => !value),
      }}
    >
      {children}
    </Ctx.Provider>
  );
}

export const useAdminMode = () => useContext(Ctx);
