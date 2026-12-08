"use client";

import { useState } from "react";
import {
  ArcadeBackdrop,
  FOCUS_RING,
  GLASS_CARD,
  HeroBrand,
  TactileButton,
  cx,
} from "./WordBrand";

interface AuthModalProps {
  onClose?: () => void;
  inviteRoomCode?: string | null;
  onLogin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignup: (
    username: string,
    displayName: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function AuthModal({ onClose, inviteRoomCode, onLogin, onSignup }: AuthModalProps) {
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const creating = tab === "signup";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const result =
        tab === "login"
          ? await onLogin(username.trim(), password)
          : await onSignup(username.trim(), displayName.trim(), password);
      if (!result.ok) {
        setError(result.error || "Something went wrong.");
      } else {
        onClose?.();
      }
    } finally {
      setSubmitting(false);
    }
  };

  const card = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={cx(
        GLASS_CARD,
        "w-full bg-[#0D1513]/95 p-5 text-white shadow-2xl",
        onClose
          ? "rounded-b-none rounded-t-[28px] sm:max-w-[400px] sm:rounded-[28px]"
          : "max-w-[400px]"
      )}
    >
      <div className="flex items-center justify-between">
        <h2 className="text-xl font-bold text-white">
          {creating ? "Claim your username" : "Welcome back"}
        </h2>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className={cx(
              "flex h-9 w-9 items-center justify-center rounded-full border border-white/10 text-white/60 hover:text-white",
              FOCUS_RING
            )}
          >
            ✕
          </button>
        )}
      </div>

      <p className="mt-1 text-xs text-white/55">
        {inviteRoomCode
          ? `Sign in or create an account to join Room #${inviteRoomCode}.`
          : "Sign in or create an account to play, track stats & challenge friends."}
      </p>

      <div className="mt-4 grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-black/40 p-1">
        <button
          type="button"
          aria-pressed={tab === "login"}
          onClick={() => {
            setTab("login");
            setError(null);
          }}
          className={cx(
            "h-10 rounded-xl text-sm font-bold transition",
            tab === "login" ? "bg-white/[0.11] text-white" : "text-white/50 hover:text-white",
            FOCUS_RING
          )}
        >
          Sign In
        </button>
        <button
          type="button"
          aria-pressed={tab === "signup"}
          onClick={() => {
            setTab("signup");
            setError(null);
          }}
          className={cx(
            "h-10 rounded-xl text-sm font-bold transition",
            tab === "signup" ? "bg-white/[0.11] text-white" : "text-white/50 hover:text-white",
            FOCUS_RING
          )}
        >
          Create Account
        </button>
      </div>

      <form onSubmit={handleSubmit} className="mt-4 space-y-3">
        {error && (
          <div
            role="alert"
            className="rounded-xl border border-[#FF4D67]/40 bg-[#FF4D67]/10 px-3 py-2.5 text-xs font-semibold text-[#FFB3BE]"
          >
            {error}
          </div>
        )}

        <div>
          <label htmlFor="auth-username" className="mb-1.5 block text-[13px] font-medium text-white/60">
            Username
          </label>
          <div className="flex h-12 items-center rounded-xl border border-white/10 bg-black/50 px-3 focus-within:border-[#2EE59D] focus-within:ring-2 focus-within:ring-[#2EE59D]/20">
            <span className="font-mono text-sm font-bold text-[#7BFFC8]">@</span>
            <input
              id="auth-username"
              type="text"
              required
              minLength={3}
              maxLength={16}
              placeholder="wordsmith_07"
              autoComplete="username"
              autoCapitalize="none"
              value={username}
              onChange={(e) =>
                setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))
              }
              className="h-full w-full min-w-0 bg-transparent px-1.5 text-base font-semibold text-white placeholder:text-white/25 focus:outline-none"
            />
          </div>
        </div>

        {creating && (
          <div>
            <label htmlFor="auth-name" className="mb-1.5 block text-[13px] font-medium text-white/60">
              Display name
            </label>
            <input
              id="auth-name"
              type="text"
              required
              minLength={2}
              maxLength={18}
              placeholder="Shown at the table"
              autoComplete="nickname"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="h-12 w-full rounded-xl border border-white/10 bg-black/50 px-3.5 text-base font-semibold text-white placeholder:text-white/25 focus:border-[#2EE59D] focus:outline-none focus:ring-2 focus:ring-[#2EE59D]/20"
            />
          </div>
        )}

        <div>
          <label htmlFor="auth-password" className="mb-1.5 block text-[13px] font-medium text-white/60">
            Password
          </label>
          <div className="flex h-12 items-center rounded-xl border border-white/10 bg-black/50 pl-3.5 pr-2 focus-within:border-[#2EE59D] focus-within:ring-2 focus-within:ring-[#2EE59D]/20">
            <input
              id="auth-password"
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              maxLength={72}
              placeholder="At least 6 characters"
              autoComplete={creating ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-full w-full min-w-0 bg-transparent text-base font-semibold text-white placeholder:text-white/25 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className={cx(
                "rounded px-2 py-1 text-xs font-bold text-white/50 hover:text-white",
                FOCUS_RING
              )}
            >
              {showPassword ? "Hide" : "Show"}
            </button>
          </div>
        </div>

        <TactileButton type="submit" disabled={submitting} className="mt-2">
          {submitting
            ? "Please wait…"
            : creating
            ? "Create Account"
            : "Sign In"}
        </TactileButton>
      </form>
    </div>
  );

  if (!onClose) {
    return (
      <ArcadeBackdrop>
        <main className="mx-auto flex min-h-dvh w-full max-w-4xl flex-col justify-center px-4 py-6 lg:grid lg:grid-cols-[1fr_400px] lg:items-center lg:gap-14 lg:px-8">
          <div className="mb-6 lg:mb-0">
            <HeroBrand compact />
          </div>
          <div className="flex justify-center">{card}</div>
        </main>
      </ArcadeBackdrop>
    );
  }

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
    >
      {card}
    </div>
  );
}
