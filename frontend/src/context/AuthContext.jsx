import { createContext, useContext, useEffect, useState, useCallback } from "react";
import { api } from "@/lib/api";

const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setUser(me);
    } catch (e) {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const signIn = async () => {
    const { authorization_url } = await api.loginUrl();
    // Break out of any parent iframe (e.g. Emergent preview) — Google OAuth
    // refuses to run inside iframes.
    try {
      if (window.top && window.top !== window) {
        window.top.location.href = authorization_url;
        return;
      }
    } catch (e) {
      // Cross-origin parent — fall back to opening in a new window
      window.open(authorization_url, "_blank", "noopener,noreferrer");
      return;
    }
    window.location.href = authorization_url;
  };

  const signOut = async () => {
    await api.logout();
    setUser(null);
    window.location.href = "/";
  };

  return (
    <AuthCtx.Provider value={{ user, loading, signIn, signOut, refresh }}>
      {children}
    </AuthCtx.Provider>
  );
}

export const useAuth = () => useContext(AuthCtx);
