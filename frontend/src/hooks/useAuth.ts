"use client";

import { useCallback, useEffect, useState } from "react";
import type { PublicUserProfile } from "../types/game";

interface AuthResult {
  ok: boolean;
  error?: string;
}

export function useAuth(onAuthSessionChanged?: () => void) {
  const [user, setUser] = useState<PublicUserProfile | null>(null);
  const [socketToken, setSocketToken] = useState<string | null>(null);
  const [googleEnabled, setGoogleEnabled] = useState(false);
  const [authLoading, setAuthLoading] = useState(true);

  const refreshUser = useCallback(async () => {
    try {
      const res = await fetch("/api/auth/me", {
        credentials: "include",
        cache: "no-store",
      });
      if (!res.ok) {
        setUser(null);
        setSocketToken(null);
        return;
      }
      const data = (await res.json()) as {
        user: PublicUserProfile | null;
        socketToken?: string | null;
        googleEnabled?: boolean;
      };
      setUser(data.user || null);
      setSocketToken(data.socketToken ?? null);
      if (typeof data.googleEnabled === "boolean") {
        setGoogleEnabled(data.googleEnabled);
      }
    } catch {
      // Ignore transient network errors
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(
    async (username: string, password: string): Promise<AuthResult> => {
      try {
        const res = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ username, password }),
        });
        const data = (await res.json()) as {
          user?: PublicUserProfile;
          socketToken?: string | null;
          error?: string;
        };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || "Login failed." };
        }
        setUser(data.user);
        setSocketToken(data.socketToken ?? null);
        onAuthSessionChanged?.();
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while logging in." };
      }
    },
    [onAuthSessionChanged]
  );

  const signup = useCallback(
    async (username: string, displayName: string, password: string): Promise<AuthResult> => {
      try {
        const res = await fetch("/api/auth/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          credentials: "include",
          body: JSON.stringify({ username, displayName, password }),
        });
        const data = (await res.json()) as {
          user?: PublicUserProfile;
          socketToken?: string | null;
          error?: string;
        };
        if (!res.ok || !data.user) {
          return { ok: false, error: data.error || "Signup failed." };
        }
        setUser(data.user);
        setSocketToken(data.socketToken ?? null);
        onAuthSessionChanged?.();
        return { ok: true };
      } catch {
        return { ok: false, error: "Network error while creating account." };
      }
    },
    [onAuthSessionChanged]
  );

  const logout = useCallback(async () => {
    try {
      await fetch("/api/auth/logout", {
        method: "POST",
        credentials: "include",
      });
    } catch {
      // Ignore error
    } finally {
      setUser(null);
      setSocketToken(null);
      onAuthSessionChanged?.();
    }
  }, [onAuthSessionChanged]);

  const updateProfileState = useCallback((updatedUser: PublicUserProfile) => {
    setUser(updatedUser);
  }, []);

  return {
    user,
    socketToken,
    googleEnabled,
    authLoading,
    login,
    signup,
    logout,
    refreshUser,
    updateProfileState,
  };
}
