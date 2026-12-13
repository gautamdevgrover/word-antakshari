"use client";

import { useEffect, useState } from "react";
import { DemoMatchModal } from "./DemoMatchModal";
import { FeedbackModal } from "./FeedbackModal";
import { PrivacyModal } from "./PrivacyModal";
import { RulesModal } from "./RulesModal";
import {
  ArcadeBackdrop,
  FOCUS_RING,
  GLASS_CARD,
  HeroBrand,
  TactileButton,
  cx,
} from "./WordBrand";
import type { PublicStatsSummary } from "../types/game";

interface AuthModalProps {
  onClose?: () => void;
  inviteRoomCode?: string | null;
  googleEnabled?: boolean;
  initialError?: string | null;
  onLogin: (username: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignup: (
    username: string,
    displayName: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
}

export function AuthModal({
  onClose,
  inviteRoomCode,
  googleEnabled = false,
  initialError = null,
  onLogin,
  onSignup,
}: AuthModalProps) {
  const [tab, setTab] = useState<"login" | "signup">("login");
  const [username, setUsername] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [googleRedirecting, setGoogleRedirecting] = useState(false);
  const [error, setError] = useState<string | null>(initialError);
  const [publicStats, setPublicStats] = useState<PublicStatsSummary | null>(null);
  const [showDemo, setShowDemo] = useState(false);
  const [showRules, setShowRules] = useState(false);
  const [showFeedback, setShowFeedback] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(false);

  useEffect(() => {
    if (onClose) return;
    fetch("/api/stats/public", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PublicStatsSummary | null) => {
        if (data) setPublicStats(data);
      })
      .catch(() => {});
  }, [onClose]);

  const creating = tab === "signup";

  const handleGoogleSignIn = () => {
    setError(null);
    setGoogleRedirecting(true);
    const params = new URLSearchParams();
    const currentParams = new URLSearchParams(window.location.search);
    const room = inviteRoomCode || currentParams.get("room")?.trim().toUpperCase();
    const spectate = currentParams.get("spectate")?.trim().toUpperCase();
    if (room) params.set("room", room);
    if (spectate) params.set("spectate", spectate);
    const qs = params.toString();
    window.location.href = qs ? `/api/auth/google?${qs}` : "/api/auth/google";
  };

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

      {googleEnabled && (
        <div className="mt-4">
          <button
            type="button"
            disabled={googleRedirecting || submitting}
            onClick={handleGoogleSignIn}
            className={cx(
              "flex h-12 w-full items-center justify-center gap-2.5 rounded-xl border border-white/15 bg-white px-4 text-sm font-bold text-neutral-900 shadow-md transition hover:bg-neutral-100 active:scale-[0.99] disabled:opacity-60",
              FOCUS_RING
            )}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
              />
              <path
                fill="#34A853"
                d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
              />
              <path
                fill="#FBBC05"
                d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
              />
              <path
                fill="#EA4335"
                d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
              />
            </svg>
            <span>{googleRedirecting ? "Connecting to Google…" : "Continue with Google"}</span>
          </button>

          <div className="my-3.5 flex items-center gap-3">
            <span className="h-px flex-1 bg-white/10" />
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
              or with username
            </span>
            <span className="h-px flex-1 bg-white/10" />
          </div>
        </div>
      )}

      <div className={cx("grid grid-cols-2 gap-1 rounded-2xl border border-white/10 bg-black/40 p-1", !googleEnabled && "mt-4")}>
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
        <main className="mx-auto flex min-h-dvh w-full max-w-5xl flex-col justify-between px-4 py-4 lg:px-8 lg:py-6">
          <div className="my-auto grid items-center gap-5 lg:grid-cols-[1fr_400px] lg:gap-14">
            <div className="space-y-3 lg:space-y-4">
              {publicStats && (
                <div className="flex justify-center lg:justify-start">
                  <div className="inline-flex items-center gap-2 rounded-full border border-[#2EE59D]/35 bg-[#2EE59D]/10 px-3 py-0.5 text-[11px] font-bold text-[#7BFFC8]">
                    <span className="h-2 w-2 rounded-full bg-[#2EE59D] animate-pulse" />
                    <span>
                      {Math.max(1, publicStats.onlinePlayers)} online
                      {publicStats.totalMatchesPlayed > 0
                        ? ` • ${publicStats.totalMatchesPlayed.toLocaleString()} matches played`
                        : ""}
                    </span>
                  </div>
                </div>
              )}

              <HeroBrand compact />

              <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-semibold text-white/70 lg:justify-start lg:text-[11px]">
                <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5">
                  ⚡ 11s Turns
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5">
                  👀 Live Typing
                </span>
                <span className="rounded-lg border border-white/10 bg-white/[0.04] px-2 py-0.5">
                  🎯 Daily Sprint
                </span>
              </div>

              <div className="grid grid-cols-[1fr_auto] gap-2 pt-0.5">
                <button
                  type="button"
                  onClick={() => setShowDemo(true)}
                  className={cx(
                    "inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-[#2EE59D]/45 bg-[#2EE59D]/15 px-3 text-xs font-extrabold text-[#7BFFC8] transition hover:bg-[#2EE59D]/25 active:scale-[0.98] sm:h-11 sm:text-sm",
                    FOCUS_RING
                  )}
                >
                  <span>⚡</span>
                  <span className="truncate">Try 60s Demo vs Bot</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowRules(true)}
                  className={cx(
                    "inline-flex h-10 items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/[0.05] px-3 text-xs font-bold text-white/85 transition hover:bg-white/[0.1] sm:h-11 sm:px-4",
                    FOCUS_RING
                  )}
                >
                  <span>❓</span>
                  <span>Rules</span>
                </button>
              </div>
            </div>

            <div className="flex justify-center">{card}</div>
          </div>

          <footer className="mt-8 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 border-t border-white/10 pt-4 text-[11px] text-white/45">
            <span>Built by Gautam Dev Grover</span>
            <button
              type="button"
              onClick={() => setShowRules(true)}
              className="font-semibold text-white/65 hover:text-[#7BFFC8]"
            >
              ❓ Rules
            </button>
            <button
              type="button"
              onClick={() => setShowFeedback(true)}
              className="font-semibold text-white/65 hover:text-[#7BFFC8]"
            >
              💬 Feedback
            </button>
            <button
              type="button"
              onClick={() => setShowPrivacy(true)}
              className="font-semibold text-white/65 hover:text-[#7BFFC8]"
            >
              🛡️ Privacy
            </button>
          </footer>
        </main>

        {showDemo && (
          <DemoMatchModal
            onClose={() => setShowDemo(false)}
            onPromptSignIn={() => setShowDemo(false)}
          />
        )}
        {showRules && <RulesModal onClose={() => setShowRules(false)} />}
        {showFeedback && (
          <FeedbackModal contextLabel="landing_screen" onClose={() => setShowFeedback(false)} />
        )}
        {showPrivacy && (
          <PrivacyModal
            onClose={() => setShowPrivacy(false)}
            onOpenFeedback={() => setShowFeedback(true)}
          />
        )}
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
